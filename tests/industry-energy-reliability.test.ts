import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { CONTENT } from '../src/content/catalog';
import { ENERGY_RULES, ENERGY_SEASONAL_BPS } from '../src/content/industry/energy-market';
import { RESOURCE_SCALE as U, type GameState } from '../src/contracts/types';
import { advanceWeek, previewCommand, submitCommand, validateState } from '../src/core/engine';
import { mulDiv } from '../src/core/math';
import { deserializeState, serializeState } from '../src/core/snapshot';
import { selectStudioResults } from '../src/core/studio-results';
import { deserializePortableSave } from '../src/persistence/portable-save';
import { getComputePools } from '../src/modules/compute-pools';
import { advanceEnergyMarket, calculateEnergyBill, energyMarketForSeed, energySpotBps, fixedEnergyRateBps,
  getIndustryEnergyView, ownedWorkNumerator, ownedWorkTariffNumerator } from '../src/modules/industry-energy';
import { assetPerformanceBps, conditionBand, getIndustryReliabilityView, getOverhaulBatchQuote, isAssetOfflineForOverhaul,
  overhaulFeeCents, weeklyAssetWearBps } from '../src/modules/industry-reliability';

const fixtures = typeof __dirname === 'string' ? join(__dirname, 'fixtures') : join(process.cwd(), 'tests', 'fixtures');

test('electricity price, regional weighting, and full fractional carry match the authored calculations', () => {
  const expectedSeasonal = Array.from({ length: 52 }, (_, week) =>
    Math.round(2200 * Math.cos(2 * Math.PI * (week - 7) / 52) + 650 * Math.sin(2 * Math.PI * week / 13)));
  assert.deepEqual(ENERGY_SEASONAL_BPS, expectedSeasonal);
  const spotBps = 14806, state = energyMarketForSeed('tariff-fixture', 119);
  assert.deepEqual(advanceEnergyMarket(state, 'tariff-fixture', 120), energyMarketForSeed('tariff-fixture', 120));
  for (let week = 0; week < 104; week++) {
    const rate = energySpotBps('tariff-fixture', state.shockPhaseOffset, week);
    assert.ok(rate >= ENERGY_RULES.floorBps && rate <= ENERGY_RULES.ceilingBps);
  }
  const workNumerator = ownedWorkNumerator(40 * U, 5000);
  const source = { region: 'europe' as const, basisBps: 13500, shareBps: 6000, workNumerator, training: true };
  const spot = calculateEnergyBill(120, [source], spotBps, null, 0, '0');
  assert.deepEqual([spot.bill.eligibleCents, spot.bill.chargedCents, spot.bill.byRegion.europe], [120000, 239857, 239857]);
  assert.equal(spot.carry, '200000000000000000000');
  assert.equal(calculateEnergyBill(120, [{ ...source, region: 'middle-east', basisBps: 7500 }], spotBps, null, 0, '0').bill.chargedCents, 133254);
  const rate = fixedEnergyRateBps(10085, 26);
  assert.equal(rate, 10443);
  const fixed = calculateEnergyBill(120, [source], spotBps, rate, 0, '0').bill;
  assert.deepEqual([fixed.chargedCents, fixed.spotEquivalentCents], [169176, 239857]);
  assert.equal(calculateEnergyBill(120, [source], spotBps, null, 1000, '0').bill.dispatcherSavingCents, 23986);
  assert.equal(calculateEnergyBill(120, [source], spotBps, null, -500, '0').bill.dispatcherSavingCents, -11993);

  const neutral = calculateEnergyBill(120, [{ ...source, basisBps: 10000 }], 10000, null, 0, '0').bill;
  assert.equal(Number(ownedWorkTariffNumerator(workNumerator, 4000) / BigInt(U)) + neutral.chargedCents, 200000);
  let carry = '0', total = 0;
  for (let week = 120; week < 125; week++) {
    const bill = calculateEnergyBill(week, [source], spotBps, null, 0, carry);
    total += bill.bill.chargedCents;
    carry = bill.carry;
  }
  assert.equal(total, 1199286);
  assert.equal(carry, '0');
});

test('load-only wear is proportional while planner modifiers, derating bands and overhaul prices remain distinct', () => {
  assert.deepEqual([0, 5000, 7115, 10000].map(load => weeklyAssetWearBps(load)), [0, 75, 107, 150]);
  assert.equal(weeklyAssetWearBps(9000, 3000), 94);
  assert.equal(weeklyAssetWearBps(10000, -2500), 187);
  assert.equal(weeklyAssetWearBps(10000, 0, true), 0);
  assert.deepEqual([8000, 7999, 5000, 4999, 2000, 1999].map(value => conditionBand(value).performanceBps),
    [10000, 8000, 8000, 5500, 5500, 2500]);
  assert.equal(overhaulFeeCents(1_800_000, 7800), 47520);
  assert.equal(overhaulFeeCents(1_800_000, 9999), 22);
});

function advance(state: GameState): GameState {
  const result = advanceWeek(state, CONTENT, undefined, { recover: false });
  assert.ok(result.accepted, result.reason?.message);
  return result.state;
}

test('a genuine old owned fleet is activated forward and pays once for a full offline overhaul', () => {
  const old = deserializeState(readFileSync(join(fixtures, 'wave26-published.json'), 'utf8'));
  assert.ok(old.ok, old.ok ? undefined : old.error);
  let state = old.state;
  const owner = state.playerCompanyId, start = state.week;
  const installed = Object.values(state.slices.compute.racks).find(rack => rack.companyId === owner && rack.status === 'installed');
  assert.ok(installed);
  const rackId = installed.id, assetKey = `rack:${rackId}`;
  const oldReport = state.slices.compute.costReports![owner].at(-1)!;
  assert.deepEqual(state.slices.industry.condition, {});
  assert.equal(getIndustryEnergyView(state).active, false);
  assert.equal(previewCommand(state, { kind: 'sign_energy_contract', termWeeks: 26 }).accepted, false);
  state = advance(state);
  assert.equal(state.slices.industry.companies[owner].activeSinceWeek, start + 2);
  assert.equal(state.slices.industry.condition[assetKey], undefined);
  assert.equal(state.slices.company.ledger.some(row => row.id === `${owner}:energy:${state.week}`), false);
  assert.deepEqual(state.slices.compute.costReports![owner].find(report => report.id === oldReport.id), oldReport);

  state = advance(state);
  const bill = getIndustryEnergyView(state).latestBill;
  assert.ok(bill?.chargedCents);
  assert.equal(bill.mode, 'spot');
  assert.equal(state.slices.company.ledger.find(row => row.id === `${owner}:energy:${state.week}`)?.amountCents, bill.chargedCents);
  assert.equal(state.slices.compute.costReports![owner].at(-1)!.protocol, 'compute-costs-3');
  assert.equal(state.slices.compute.costReports![owner].at(-1)!.ownedWorkNonEnergyShareBps, 4000);
  const before = state.slices.industry.condition[assetKey];
  assert.ok(before.conditionBps < 10000);
  const payload = { kind: 'start_overhaul', assetKey } as const;
  const proposed = previewCommand(state, payload);
  assert.ok(proposed.accepted, proposed.reason?.message);
  assert.equal(proposed.upfrontCostCents, overhaulFeeCents(installed.purchaseCents, before.conditionBps));
  const accepted = submitCommand(state, payload, CONTENT, 'paid-maintenance-proof');
  assert.ok(accepted.accepted, accepted.reason?.message);
  assert.equal(previewCommand(accepted.state, payload).reason?.code, 'ALREADY_ACTIVE');
  state = advance(accepted.state);
  const view = getIndustryReliabilityView(state).assets.find(asset => asset.assetKey === assetKey);
  const order = view?.overhaul;
  assert.ok(order);
  assert.equal(order.status, 'scheduled');
  assert.equal(order.offlineWeek, state.week + 1);
  const fact = `overhaul:${order.id}`;
  assert.equal(state.slices.company.ledger.find(row => row.id === fact)?.paidCents, proposed.upfrontCostCents);
  assert.equal(view.onlineCU, 0);
  state = advance(state);
  const restored = state.slices.industry.overhauls[order.id];
  assert.equal(restored.status, 'complete');
  assert.equal(state.slices.industry.condition[assetKey].conditionBps, 10000);
  assert.equal(isAssetOfflineForOverhaul(state, assetKey, state.week), true);
  assert.equal(assetPerformanceBps(state, assetKey, state.week + 1), 10000);
  const pool = getComputePools(state, owner).find(row => row.id === `owned:${installed.location}:${installed.hardwareId}`);
  assert.ok(pool && pool.nominalCU >= installed.usableCU);
  assert.equal(state.slices.company.ledger.filter(row => row.id === fact).length, 1);
  const result = selectStudioResults(state).find(entry => entry.sourceId === order.id && entry.kind === 'industry');
  assert.equal(result?.title, 'Overhaul complete');
  assert.equal(result?.week, state.week);
  assert.deepEqual(result?.action?.target, { kind: 'intent', intent: { kind: 'industry-asset', assetKey } });
  assert.deepEqual(validateState(state), []);
  const roundTrip = deserializeState(serializeState(state));
  assert.ok(roundTrip.ok, roundTrip.ok ? undefined : roundTrip.error);
  assert.deepEqual(roundTrip.state.slices.industry, state.slices.industry);
});

test('a funded batch staggers connected racks past a prior single order and survives partial completion after reload', () => {
  const saved = deserializeState(readFileSync(join(fixtures, 'wave26-published.json'), 'utf8'));
  assert.ok(saved.ok);
  let state = advance(advance(saved.state));
  const owner = state.playerCompanyId, connected = Object.values(state.slices.compute.racks).filter(rack => rack.companyId === owner
    && rack.status === 'installed' && rack.location === 'facility-wave8-scale-command-3' && rack.hardwareId === 'training');
  assert.equal(connected.length, 7);
  const assets = connected.slice(0, 3).map(rack => 'rack:' + rack.id);
  const single = submitCommand(state, { kind: 'start_overhaul', assetKey: 'rack:' + connected[3].id });
  assert.ok(single.accepted, single.reason?.message);
  const payload = { kind: 'start_overhaul_batch' as const, assetKeys: [...assets].reverse() };
  const quote = getOverhaulBatchQuote(single.state, payload.assetKeys);
  assert.equal(quote.reason, null);
  assert.deepEqual(quote.orders.map(row => row.offlineWeek), [state.week + 3, state.week + 4, state.week + 5]);
  assert.equal(previewCommand(single.state, payload).upfrontCostCents, quote.feeCents);
  const batch = submitCommand(single.state, payload, CONTENT, 'staggered-maintenance-proof');
  assert.ok(batch.accepted, batch.reason?.message);
  assert.equal(previewCommand(batch.state, { kind: 'start_overhaul', assetKey: assets[0] }).reason?.code, 'ALREADY_ACTIVE');
  state = advance(batch.state);
  const orders = () => Object.values(state.slices.industry.overhauls).filter(order => order.batchCommandId === batch.commandId);
  assert.deepEqual(orders().map(order => [order.assetKey, order.offlineWeek, order.feeCents]), quote.orders.map(row => [row.assetKey, row.offlineWeek, row.feeCents]));
  assert.equal(orders().reduce((total, order) => total + (state.slices.company.ledger.find(row => row.id === 'overhaul:' + order.id)?.paidCents ?? 0), 0), quote.feeCents);
  const restored = deserializeState(serializeState(state));
  assert.ok(restored.ok);
  assert.deepEqual(restored.state.slices.industry.overhauls, state.slices.industry.overhauls);
  state = advance(advance(restored.state));
  assert.equal(orders().filter(order => order.status === 'complete').length, 1);
  assert.equal(orders().filter(order => order.status === 'scheduled').length, 2);
  const offline = orders().find(order => order.status === 'complete')!;
  assert.equal(offline.offlineWeek, state.week);
  assert.equal(state.slices.industry.condition[offline.assetKey].conditionBps, 10_000);

  const poolId = 'owned:facility-wave8-scale-command-3:training';
  const report = state.slices.compute.costReports![owner].at(-1)!;
  const headroomBps = new Map(report.resources.requests.map(request => [request.id, request.headroomBps ?? 0]));
  const work = report.resources.computeGrants.filter(grant => grant.poolId === poolId).reduce((total, grant) =>
    total + mulDiv(grant.physicalCUw, 10_000 + (headroomBps.get(grant.requestId) ?? 0), 10_000, 'ceil'), 0);
  const operating = connected.filter(rack => 'rack:' + rack.id !== offline.assetKey);
  const availableNameplate = operating.reduce((total, rack) => total + rack.usableCU, 0);
  assert.ok(work > 0);
  for (const rack of operating) {
    assert.equal(state.slices.industry.condition['rack:' + rack.id].lastLoadBps, Math.min(10_000, mulDiv(work, 10_000, availableNameplate)));
  }
  assert.deepEqual(validateState(state), []);
});

test('opting into the crew activates a saved threshold without a model and clearing it keeps funded work', () => {
  const saved = deserializePortableSave(readFileSync(join(fixtures, 'expansion14-world-active-audited.json'), 'utf8'));
  assert.ok(saved.ok);
  const owner = saved.state.playerCompanyId;
  const threshold = { kind: 'set_overhaul_threshold' as const, thresholdBps: 8000 };
  const plannerOnly = submitCommand(saved.state, threshold);
  assert.ok(plannerOnly.accepted, plannerOnly.reason?.message);
  let state = advance(plannerOnly.state);
  assert.equal(getIndustryReliabilityView(state).crewEnabled, false);
  assert.equal(Object.values(state.slices.industry.overhauls).some(order => order.companyId === owner && order.status === 'scheduled'), false);

  const recurring = submitCommand(state, { ...threshold, crew: true });
  assert.ok(recurring.accepted, recurring.reason?.message);
  state = advance(recurring.state);
  assert.equal(getIndustryReliabilityView(state).crewEnabled, true);
  const funded = Object.values(state.slices.industry.overhauls).filter(order => order.companyId === owner && order.status === 'scheduled');
  assert.equal(funded.length, 2);
  assert.ok(funded.every(order => order.source === 'standing-order' && order.offlineWeek === state.week + 1));
  const groups = new Set(funded.map(order => {
    const rack = state.slices.compute.racks[order.assetKey.slice(5)];
    return rack && `${rack.location}:${rack.hardwareId}`;
  }));
  assert.equal(groups.size, 2);
  assert.ok([...groups].every(Boolean));

  const clear = submitCommand(state, { kind: 'set_overhaul_threshold', thresholdBps: null });
  assert.ok(clear.accepted, clear.reason?.message);
  state = advance(clear.state);
  assert.equal(getIndustryReliabilityView(state).crewEnabled, false);
  assert.equal(getIndustryReliabilityView(state).thresholdBps, null);
  assert.ok(funded.every(order => state.slices.industry.overhauls[order.id].status === 'complete'));
  assert.equal(Object.values(state.slices.industry.overhauls).some(order => order.companyId === owner && order.status === 'scheduled'), false);
});
