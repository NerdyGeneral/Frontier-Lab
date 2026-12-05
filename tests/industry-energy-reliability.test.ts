import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { CONTENT } from '../src/content/catalog';
import { ENERGY_RULES, ENERGY_SEASONAL_BPS } from '../src/content/industry/energy-market';
import { RESOURCE_SCALE as U, type CommandPayload, type GameState } from '../src/contracts/types';
import { advanceWeek, previewCommand, submitCommand, validateState } from '../src/core/engine';
import { deserializeState, serializeState } from '../src/core/snapshot';
import { selectStudioResults } from '../src/core/studio-results';
import { deserializePortableSave } from '../src/persistence/portable-save';
import { getComputePools, getInfrastructureBaseCost } from '../src/modules/compute-pools';
import { fabPowerUnitsAtSite } from '../src/modules/industry-fab-capacity';
import { advanceEnergyMarket, calculateEnergyBill, energyMarketForSeed, energySpotBps, fixedEnergyRateBps,
  getIndustryEnergyView, ownedWorkNumerator, ownedWorkTariffNumerator } from '../src/modules/industry-energy';
import { assetPerformanceBps, getRackOnlineCU, isAssetOfflineForOverhaul } from '../src/modules/industry-reliability';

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

function advance(state: GameState): GameState {
  const result = advanceWeek(state, CONTENT, undefined, { recover: false });
  assert.ok(result.accepted, result.reason?.message);
  return result.state;
}

test('a genuine old owned fleet enters industrial electricity accounting without any separate maintenance fees', () => {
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
  assert.equal(state.slices.industry.condition[assetKey], undefined);
  assert.equal(state.slices.company.ledger.find(row => row.id === `${owner}:owned-fixed:${state.week}`)?.amountCents,
    getInfrastructureBaseCost(state, owner));
  assert.equal(state.slices.company.ledger.some(row => row.id.startsWith('overhaul:')), false);
});

// Exported from the released alpha.15.4 browser after an ordinary paid batch.
function loadPaidBatch() {
  const raw = readFileSync(join(fixtures, 'alpha154-paid-hardware-overhaul-batch.json'), 'utf8');
  const saved = deserializePortableSave(raw);
  assert.ok(saved.ok, saved.ok ? undefined : saved.error);
  assert.equal(saved.migratedFrom, '1.0.0-alpha.15.4');
  return saved.state;
}

test('hardware upkeep covers maintenance even when an imported condition or standing policy is still recorded', () => {
  const state = loadPaidBatch(), owner = state.playerCompanyId;
  const rack = state.slices.compute.racks['rack-expansion11-budget-command-170'];
  const assetKey = `rack:${rack.id}`;
  assert.equal(state.slices.industry.condition[assetKey].conditionBps, 0);
  assert.equal(getRackOnlineCU(state, rack), rack.usableCU);
  const pool = getComputePools(state, owner).find(row => row.id === 'owned:colocation:general');
  assert.ok(pool && pool.capacityCU > 0);
  assert.equal(pool.rackCount, 4);
  assert.equal(pool.conditionPerformanceBps, undefined);
  const savedPolicy = state.slices.industry.companies[owner];
  const withCrew = { ...state, slices: { ...state.slices, industry: { ...state.slices.industry,
    companies: { ...state.slices.industry.companies, [owner]: { ...savedPolicy, overhaulThresholdBps: 8000, maintenanceCrew: true as const } } } } };
  const actions: CommandPayload[] = [
    { kind: 'start_overhaul', assetKey },
    { kind: 'start_overhaul_batch', assetKeys: [assetKey] },
    { kind: 'set_overhaul_threshold', thresholdBps: 8000, crew: true },
  ];
  for (const action of actions) {
    const quote = previewCommand(withCrew, action);
    assert.equal(quote.accepted, false);
    assert.equal(quote.upfrontCostCents, 0);
    assert.match(quote.reason?.message ?? '', /included in weekly hardware upkeep/);
    assert.equal(submitCommand(withCrew, action).accepted, false);
  }
  const after = advance(withCrew);
  assert.deepEqual(after.slices.industry.condition[assetKey], state.slices.industry.condition[assetKey]);
  assert.deepEqual(Object.keys(after.slices.industry.overhauls), Object.keys(state.slices.industry.overhauls));
  assert.equal(after.slices.industry.companies[owner].history.at(-1)?.overhaulCents, 0);
});

test('an imported paid fab and rack batch runs once on its original dates and retains each receipt', () => {
  let state = loadPaidBatch();
  const owner = state.playerCompanyId;
  const orders = Object.values(state.slices.industry.overhauls);
  assert.equal(state.week, 464);
  assert.deepEqual(orders.map(order => order.offlineWeek), [465, 465, 466, 465]);
  assert.equal(orders.every(order => order.status === 'scheduled'), true);
  const paidFacts = orders.map(order => ({ id: `overhaul:${order.id}`, amount: order.feeCents }));
  for (const fact of paidFacts) {
    assert.equal(state.slices.company.ledger.find(row => row.id === fact.id)?.paidCents, fact.amount);
  }
  const fabOrder = orders.find(order => order.assetKey.startsWith('fab:'))!;
  const fabId = fabOrder.assetKey.slice(4);
  assert.equal(state.slices.industry.condition[fabOrder.assetKey].conditionBps, 2100);
  assert.equal(assetPerformanceBps(state, fabOrder.assetKey), 10_000);
  const template = Object.values(state.slices.industry.fabBatches).find(batch => batch.fabId === fabId)!;
  const submitted = submitCommand(state, { kind: 'order_fab_batch', fabId, designId: template.designId, racks: 1, location: template.location });
  assert.ok(submitted.accepted, submitted.reason?.message);
  const newBatchId = 'chip-batch-' + submitted.commandId;
  state = submitted.state;
  for (const week of [465, 466, 467]) {
    state = advance(state);
    assert.equal(state.week, week);
    let offlineRackCu = 0;
    for (const scheduled of orders) {
      const order = state.slices.industry.overhauls[scheduled.id];
      const due = scheduled.offlineWeek === week;
      assert.deepEqual(order, { ...scheduled, status: scheduled.offlineWeek <= week ? 'complete' : 'scheduled' });
      assert.equal(isAssetOfflineForOverhaul(state, order.assetKey), due);
      assert.equal(assetPerformanceBps(state, order.assetKey), due ? 0 : 10000);
      if (due && order.assetKey.startsWith('rack:')) {
        const rack = state.slices.compute.racks[order.assetKey.slice(5)];
        offlineRackCu += rack.usableCU;
        assert.equal(getRackOnlineCU(state, rack), 0);
      }
    }
    assert.equal(state.slices.industry.companies[owner].history.at(-1)?.derateLostCU, offlineRackCu);
    assert.equal(state.slices.industry.fabs[fabId].lastWeek?.conditionPerformanceBps, week === 465 ? 0 : 10000);
    const batch = state.slices.industry.fabBatches[newBatchId];
    if (week === 465) {
      assert.equal(batch.workDone, 0);
      assert.equal(fabPowerUnitsAtSite(state, template.location), 0);
    } else {
      assert.equal(batch.completedWeek, 466);
      assert.equal(batch.workDone, batch.workRequired);
    }
    const pool = getComputePools(state, owner).find(row => row.id === 'owned:colocation:general');
    assert.equal(pool?.rackCount, week <= 466 ? 3 : 4);
  }
  for (const order of orders) {
    const result = selectStudioResults(state).find(entry => entry.sourceId === order.id && entry.kind === 'industry');
    assert.equal(result?.title, 'Overhaul complete');
    assert.equal(result?.week, order.offlineWeek);
    assert.deepEqual(result?.action?.target, { kind: 'intent', intent: { kind: 'industry-asset', assetKey: order.assetKey } });
  }
  for (let week = 0; week < 6; week++) state = advance(state);
  for (const fact of paidFacts) {
    assert.equal(state.slices.company.postedFacts[fact.id], true);
    assert.equal(state.slices.company.ledger.filter(row => row.id === fact.id).length, 1);
  }
  assert.deepEqual(Object.keys(state.slices.industry.overhauls), orders.map(order => order.id));
  assert.deepEqual(validateState(state), []);
  const roundTrip = deserializeState(serializeState(state));
  assert.ok(roundTrip.ok, roundTrip.ok ? undefined : roundTrip.error);
  assert.deepEqual(roundTrip.state.slices.industry, state.slices.industry);
});
