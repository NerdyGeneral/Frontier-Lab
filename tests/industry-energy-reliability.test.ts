import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { CONTENT } from '../src/content/catalog';
import { ENERGY_RULES, ENERGY_SEASONAL_BPS } from '../src/content/industry/energy-market';
import { RESOURCE_SCALE as U, type GameState } from '../src/contracts/types';
import { advanceWeek, previewCommand, submitCommand, validateState } from '../src/core/engine';
import { deserializeState, serializeState } from '../src/core/snapshot';
import { selectStudioResults } from '../src/core/studio-results';
import { getComputePools } from '../src/modules/compute-pools';
import { advanceEnergyMarket, calculateEnergyBill, energyMarketForSeed, energySpotBps, fixedEnergyRateBps,
  getIndustryEnergyView, ownedWorkNumerator, ownedWorkTariffNumerator } from '../src/modules/industry-energy';
import { assetPerformanceBps, conditionBand, getIndustryReliabilityView, isAssetOfflineForOverhaul,
  overhaulFeeCents, weeklyAssetWearBps } from '../src/modules/industry-reliability';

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

test('condition wear, thresholds, penalties and overhaul fees use the authored worked example', () => {
  assert.deepEqual([0, 5000, 10000].map(load => weeklyAssetWearBps(load)), [100, 200, 300]);
  assert.equal(weeklyAssetWearBps(9000, 3000), 140);
  assert.equal(weeklyAssetWearBps(10000, -2500), 375);
  assert.equal(weeklyAssetWearBps(10000, 0, true), 100);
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
  const fixtures = typeof __dirname === 'string' ? join(__dirname, 'fixtures') : join(process.cwd(), 'tests', 'fixtures');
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
