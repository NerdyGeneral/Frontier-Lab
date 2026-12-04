import assert from 'node:assert/strict';
import test from 'node:test';
import type { ResearchProject } from '../src/contracts/wave2-lab';
import type { MaterialRequest } from '../src/contracts/supply';
import { createInitialState } from '../src/core/engine';
import { freightTravelWeeks } from '../src/modules/industry-freight';
import { commitSupply, executeSupply, grantMaterials, materialSpotPrice } from '../src/modules/industry-supply';
import { mutableStock, supplyAvailabilityBps, supplyAvailabilityFromSpot } from '../src/modules/industry-supply-stock';

test('spot math follows the authored integer scarcity and energy loss examples', () => {
  assert.equal(materialSpotPrice('north-america', 'kits', 1_000, 10_000), 50_400);
  assert.equal(materialSpotPrice('north-america', 'kits', 600, 9_108), 69_900);
  assert.equal(supplyAvailabilityFromSpot(11_000), 10_000);
  assert.equal(supplyAvailabilityFromSpot(14_806), 9_415);
  assert.equal(supplyAvailabilityFromSpot(20_000), 9_200);
  assert.equal(freightTravelWeeks(10_000, 9_000), 2);
  assert.equal(freightTravelWeeks(30_000, 10_000), 3);
});

function activeSupplyFixture() {
  const state = createInitialState();
  state.week = 10;
  const companyId = state.playerCompanyId;
  // This direct rules fixture assumes a completed project and leaves the genuine
  // admission, payment and maturity path to the strict portable-save test.
  const project: ResearchProject = {
    id: 'research-supply-rules', companyId, researchId: 'SUP1', startedWeek: 8,
    requiredWork: 100, completedWork: 100, requiredStaff: 1, completedStaff: 1,
    role: 'commercial', status: 'complete', lastProgress: 0, lastBottleneck: '',
    completedWeek: 9, availableWeek: 10, feeCents: 3_000_000,
  };
  state.slices.research.projects[project.id] = project;
  state.slices.industry.supply = commitSupply(state, state.week)!;
  return state;
}

test('regional replenishment fills only real shelf room and records delivered units cumulatively', () => {
  const state = activeSupplyFixture();
  const supply = state.slices.industry.supply!;
  const kits = supply.markets['north-america:kits'];
  const substrate = supply.markets['north-america:substrate'];
  kits.stock -= 2;
  substrate.stock -= 2_000;
  const advanced = executeSupply(state, supply, state.week)!;
  const restockedKits = advanced.markets['north-america:kits'];
  const restockedSubstrate = advanced.markets['north-america:substrate'];
  const weeklySubstrate = Math.floor(1_400 * supplyAvailabilityBps(state, state.week) / 10_000);
  assert.equal(restockedKits.stock, kits.stock + 2);
  assert.equal(restockedKits.lastRestock, 2);
  assert.equal(restockedKits.received, 2);
  assert.equal(restockedSubstrate.stock, substrate.stock + weeklySubstrate);
  assert.equal(restockedSubstrate.received, weeklySubstrate);
  assert.equal(substrate.received, 0);
  assert.equal(executeSupply(state, advanced, state.week + 1)!.markets['north-america:kits'].lastRestock, 0);
});

test('material grants preserve priority then ID and leave rejected requests and other warehouses untouched', () => {
  const state = activeSupplyFixture();
  const supply = state.slices.industry.supply!;
  const companyId = state.playerCompanyId;
  const stock = mutableStock(supply, companyId, 'africa', 'kits');
  stock.units = stock.purchased = 6;
  const other = mutableStock(supply, companyId, 'europe', 'kits');
  other.units = other.purchased = 10;
  const request = (id: string, quantity: number, priority: number): MaterialRequest =>
    ({ id, consumerId: id, quantity, priority, companyId, kind: 'kits', region: 'africa' });

  const result = grantMaterials(state, [request('b', 4, 10), request('a', 4, 10), request('lower', 1, 20)], state.week);
  const after = result.updates?.industry?.supply;
  assert.ok(after);
  assert.deepEqual(result.materialGrants, [{ requestId: 'a', quantity: 4 }, { requestId: 'b', quantity: 0 }, { requestId: 'lower', quantity: 1 }]);
  assert.equal(after.stocks[`${companyId}:africa:kits`].units, 1);
  assert.equal(after.stocks[`${companyId}:africa:kits`].consumed, 5);
  assert.equal(after.stocks[`${companyId}:europe:kits`].units, 10);
  assert.deepEqual(after.events.map(event => event.ref), ['a', 'lower']);
  assert.equal(stock.units, 6);

  state.slices.company.companies[companyId].bankruptWeek = state.week;
  const suspended = grantMaterials(state, [request('stopped', 2, 10)], state.week);
  assert.deepEqual(suspended, { materialGrants: [{ requestId: 'stopped', quantity: 0 }] });
  assert.equal(stock.units, 6);
});
