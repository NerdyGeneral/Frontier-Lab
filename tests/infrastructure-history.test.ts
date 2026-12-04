import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { gunzipSync } from 'fflate';
import { CONTENT } from '../src/content/catalog';
import { RACK_RELOCATION_RULES } from '../src/content/wave8-relocation';
import { FACILITY_RETROFITS } from '../src/content/wave8-retrofits';
import type { GameContent, GameState } from '../src/contracts/types';
import { RESOURCE_SCALE as U } from '../src/contracts/types';
import { canonicalStateHash } from '../src/core/canonical';
import { advanceWeek, submitCommand, validateState } from '../src/core/engine';
import { deserializeState } from '../src/core/snapshot';
import { bindingLimitMessage, getComputePools, getInstalledOwnedCU } from '../src/modules/compute-pools';

// A saved rack, site, move or extension keeps what it was bought with. These tests change the
// live tables in a copy of the content (or, for module tables, for the duration of one test)
// and check that a late-game save still loads and keeps its numbers, while new purchases use
// the new numbers.

const ALPHA_2 = '1.0.0-alpha.2';
const fixtureText = (name: string) => readFileSync(join(__dirname, 'fixtures', name), 'utf8');
const envelope = (state: GameState) => JSON.stringify({ format: 'frontier-lab', schemaVersion: state.schemaVersion, contentVersion: state.contentVersion, checksum: canonicalStateHash(state), state });
function rawState(name: string): GameState {
  const data = JSON.parse(fixtureText(name));
  return (data.format === 'frontier-lab-compressed' ? JSON.parse(new TextDecoder().decode(gunzipSync(Buffer.from(data.payload, 'base64')))) : data).state;
}
function late(): GameState {
  const loaded = deserializeState(fixtureText('connected-037-paid-published.json'));
  assert.ok(loaded.ok, loaded.ok ? '' : loaded.error);
  return loaded.state;
}
const player = (state: GameState) => state.playerCompanyId;
const owned = (state: GameState, content: GameContent = CONTENT) => getComputePools(state, player(state), content).filter(pool => pool.ownership === 'owned')
  .map(pool => ({ id: pool.id, nominalCU: pool.nominalCU, capacityCU: pool.capacityCU, memoryMU: pool.memoryMU, singleRackCU: pool.singleRackCU, singleRackMemoryMU: pool.singleRackMemoryMU }));

/** Remove what the alpha.2 to alpha.3 step adds for compute, infrastructure and silicon, as an alpha.2 build wrote the save. */
function asAlpha2(state: GameState): GameState {
  const old = structuredClone(state), compute = old.slices.compute;
  for (const rack of Object.values(compute.racks) as Partial<GameState['slices']['compute']['racks'][string]>[]) {
    if (rack.chipDesignId === undefined) delete rack.usableCU;
    delete rack.memoryMU; delete rack.requiredInstallStaff;
  }
  for (const site of Object.values(compute.facilities)) {
    delete (site as { slotsCU?: number }).slotsCU;
    for (const stage of site.stages as { costCents?: number; requiredWeeks?: number; requiredStaff?: number }[]) { delete stage.costCents; delete stage.requiredWeeks; delete stage.requiredStaff; }
  }
  for (const project of Object.values(compute.rackRelocations ?? {})) {
    for (const stage of project.stages as { requiredWeeks?: number; requiredStaff?: number }[]) { delete stage.requiredWeeks; delete stage.requiredStaff; }
  }
  for (const project of Object.values(compute.facilitySpecializations ?? {})) delete (project as { effects?: unknown }).effects;
  for (const sale of Object.values(compute.hardwareSales ?? {}) as unknown as Record<string, unknown>[]) { delete sale.racks; delete sale.leadWeeks; delete sale.priceCents; delete sale.costCents; }
  old.contentVersion = ALPHA_2; old.buildVersion = ALPHA_2;
  return old;
}

/** Every infrastructure number a rack, site or stage was bought with, changed. */
function changedContent(): GameContent {
  const content = structuredClone(CONTENT) as GameContent;
  const c = content.infrastructure;
  c.rackCU = 16 * U; c.installationStaffWeeks = 2 * U; c.deliveryWeeks += 2; c.siteSlotsCU = 32 * U;
  c.stages = c.stages.map(stage => ({ ...stage, costCents: stage.costCents * 3, elapsedWeeks: stage.elapsedWeeks + 1, staffWeeks: stage.staffWeeks * 2 }));
  content.hardware = content.hardware.map(item => ({ ...item, memoryMUPerCU: item.memoryMUPerCU * 2, purchaseCentsPerCU: item.purchaseCentsPerCU + 10_000 }));
  return content;
}

test('the tightest of staff, power and cooling coverage is the bottleneck a pool names', () => {
  const full = U, staff = 'Infrastructure staff coverage limits this pool to 4 CU.';
  const power = 'The site power envelope limits active capacity. Park equipment or use another site.';
  const cooling = 'The site cooling envelope limits active capacity. Park equipment or use another site.';
  assert.equal(bindingLimitMessage(full, full, full, 4 * U), '');
  assert.equal(bindingLimitMessage(U / 2, full, full, 4 * U), staff);
  // Staff is short, but power is shorter: power is what binds, so power is named.
  assert.equal(bindingLimitMessage(9 * U / 10, U / 2, full, 4 * U), power);
  assert.equal(bindingLimitMessage(9 * U / 10, 8 * U / 10, 7 * U / 10, 4 * U), cooling);
  assert.equal(bindingLimitMessage(full, 6 * U / 10, 3 * U / 10, 4 * U), cooling);
  assert.equal(bindingLimitMessage(U / 4, U / 2, 3 * U / 10, 4 * U), staff);
  // Ties name power before cooling and cooling before staff.
  assert.equal(bindingLimitMessage(U / 2, U / 2, U / 2, 4 * U), power);
  assert.equal(bindingLimitMessage(full, U / 2, U / 2, 4 * U), power);
  assert.equal(bindingLimitMessage(U / 2, full, U / 2, 4 * U), cooling);
  assert.equal(bindingLimitMessage(U / 2, full, full, 4 * U, 4999), 'Rack condition limits this pool to 4 CU.');
  assert.equal(bindingLimitMessage(U / 2, full, full, 4 * U, 5000), staff);
});

test('an old save keeps its racks, sites and stages when the rack, hardware and construction tables change', () => {
  const state = late(), content = changedContent();
  const racks = Object.values(state.slices.compute.racks).filter(rack => rack.companyId === player(state));
  assert.ok(racks.length >= 8 && Object.keys(state.slices.compute.facilities).length > 0, 'a late company with owned racks and a site');
  assert.deepEqual(validateState(state, CONTENT), []);
  // Each existing rack fills an eight-CU slot, so the site (64 CU of slots) is full; the new
  // table's 32 CU of slots and 16-CU racks apply only to new sites and new racks.
  assert.deepEqual(validateState(state, content), [], 'the save is still valid under the changed tables');
  assert.deepEqual(owned(state, content), owned(state, CONTENT), 'existing pools keep their capacity and memory');
  assert.equal(getInstalledOwnedCU(state, player(state), content), getInstalledOwnedCU(state, player(state), CONTENT));
  for (const rack of racks) {
    assert.equal(rack.usableCU, 8 * U); assert.equal(rack.requiredInstallStaff, U);
    assert.equal(rack.memoryMU, 8 * CONTENT.hardware.find(item => item.id === rack.hardwareId)!.memoryMUPerCU);
  }
  for (const site of Object.values(state.slices.compute.facilities)) {
    assert.equal(site.slotsCU, CONTENT.infrastructure.siteSlotsCU);
    assert.ok(site.stages.every(stage => stage.paidCents === stage.costCents), 'each funded stage paid its own stored cost');
  }

  // A week under the new tables: existing racks still supply what they were bought with, and a
  // rack bought now gets the new capacity, memory, installation work and price.
  const ordered = submitCommand(state, { kind: 'order_rack', hardwareId: 'general', location: 'colocation' }, content);
  assert.equal(ordered.accepted, true, ordered.reason?.message);
  const week = advanceWeek(ordered.state, content);
  assert.equal(week.accepted, true, week.reason?.message);
  const after = week.state, bought = after.slices.compute.racks['rack-' + ordered.commandId];
  const general = content.hardware.find(item => item.id === 'general')!;
  assert.equal(bought.usableCU, 16 * U); assert.equal(bought.memoryMU, 16 * general.memoryMUPerCU);
  assert.equal(bought.requiredInstallStaff, 2 * U); assert.equal(bought.purchaseCents, 16 * general.purchaseCentsPerCU);
  assert.equal(bought.arrivalWeek, bought.orderedWeek + content.infrastructure.deliveryWeeks);
  for (const rack of racks) assert.equal(after.slices.compute.racks[rack.id].usableCU, rack.usableCU);
  assert.deepEqual(validateState(after, content), []);
});

test('lowering collection limits in the tables does not invalidate a save that holds more', () => {
  const state = late(), content = structuredClone(CONTENT) as GameContent;
  content.infrastructure.maxRacksPerCompany = 2; content.infrastructure.maxFacilitiesPerCompany = 1;
  assert.ok(Object.values(state.slices.compute.racks).filter(rack => rack.companyId === player(state)).length > 2);
  assert.deepEqual(validateState(state, content), []);
});

test('a rack move and a site extension keep their stored fee and requirements when those tables change', () => {
  const state = late();
  const relocations = Object.values(state.slices.compute.rackRelocations ?? {}), retrofits = Object.values(state.slices.compute.facilityRetrofits ?? {});
  assert.ok(relocations.length > 0 && retrofits.length > 0, 'the save holds paid moves and site extensions');
  const rules = RACK_RELOCATION_RULES as unknown as { feeCents: number; stages: { elapsedWeeks: number; staffWeeks: number }[] };
  const retrofitTable = FACILITY_RETROFITS as unknown as { purchaseCents: number; requiredWeeks: number; requiredStaff: number }[];
  const saved = { fee: rules.feeCents, stages: rules.stages.map(stage => ({ ...stage })), retrofits: retrofitTable.map(item => ({ ...item })) };
  try {
    rules.feeCents = saved.fee * 2; rules.stages[0].elapsedWeeks += 2; rules.stages[2].staffWeeks *= 2;
    for (const item of retrofitTable) { item.purchaseCents += 250_000; item.requiredWeeks += 1; item.requiredStaff *= 2; }
    assert.deepEqual(validateState(state), [], 'paid moves and extensions are history');
    for (const project of relocations) {
      assert.equal(project.paidCents, saved.fee);
      assert.deepEqual(project.stages.map(stage => [stage.requiredWeeks, stage.requiredStaff]), saved.stages.map(stage => [stage.elapsedWeeks, stage.staffWeeks]));
    }
    // A move paid now is charged today's fee and keeps today's stage requirements.
    const rack = Object.values(state.slices.compute.racks).find(item => item.companyId === player(state) && item.status === 'installed' && item.location !== 'colocation'
      && relocations.filter(project => project.rackId === item.id).length < RACK_RELOCATION_RULES.maximumMovesPerRack)!;
    const moved = submitCommand(state, { kind: 'start_rack_relocation', rackId: rack.id, destination: 'colocation' });
    assert.equal(moved.accepted, true, moved.reason?.message);
    const week = advanceWeek(moved.state);
    assert.equal(week.accepted, true, week.reason?.message);
    const project = week.state.slices.compute.rackRelocations!['rack-relocation:' + moved.commandId];
    assert.equal(project.paidCents, saved.fee * 2);
    assert.deepEqual(project.stages.map(stage => [stage.requiredWeeks, stage.requiredStaff]), rules.stages.map(stage => [stage.elapsedWeeks, stage.staffWeeks]));
    assert.equal(week.state.slices.company.ledger.find(entry => entry.id === project.paymentId)?.amountCents, saved.fee * 2);
  } finally {
    rules.feeCents = saved.fee; rules.stages.forEach((stage, index) => Object.assign(stage, saved.stages[index]));
    retrofitTable.forEach((item, index) => Object.assign(item, saved.retrofits[index]));
  }
});

test('an alpha.2 save is backfilled with what its racks, sites and moves were bought with, the same way every time', () => {
  const current = late(), old = asAlpha2(current);
  const first = deserializeState(envelope(old)), second = deserializeState(envelope(old));
  assert.ok(first.ok, first.ok ? '' : first.error);
  assert.equal(first.migratedFrom, ALPHA_2);
  assert.deepEqual(first.state.slices.compute, current.slices.compute, 'the backfill gives what the alpha.2 tables gave');
  assert.deepEqual(validateState(first.state), []);
  assert.deepEqual(second, first);

  // The alpha.1 fixture itself predates the fields and comes back with the same values.
  const raw = rawState('connected-037-paid-published.json');
  assert.ok(Object.values(raw.slices.compute.racks).every(rack => !Object.hasOwn(rack, 'memoryMU') && !Object.hasOwn(rack, 'requiredInstallStaff')));
  assert.ok(Object.values(raw.slices.compute.facilities).every(site => !Object.hasOwn(site, 'slotsCU')));
  for (const rack of Object.values(current.slices.compute.racks)) {
    assert.equal(rack.usableCU, rack.chipDesignId ? raw.slices.compute.racks[rack.id].usableCU : 8 * U);
  }
});
