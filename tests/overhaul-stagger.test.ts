import assert from 'node:assert/strict';
import test from 'node:test';
import { OVERHAUL_BATCH_HORIZON_WEEKS } from '../src/contracts/industry';
import type { CommandPayload, GameState, HardwareRack } from '../src/contracts/types';
import { createInitialState } from '../src/core/engine';
import { canScheduleStandingOverhaul, planOverhaulBatch } from '../src/modules/overhaul-stagger';

function rack(state: GameState, id: string, location = 'colocation', hardwareId = 'general', status: HardwareRack['status'] = 'installed') {
  state.slices.compute.racks[id] = {
    id, companyId: state.playerCompanyId, hardwareId, location, status, orderedWeek: 1, arrivalWeek: 2,
    installationStartedWeek: 2, completedInstallStaff: 1, readyWeek: 3, installedWeek: 3,
    purchaseCents: 100_000, lastBottleneck: '', usableCU: 1, memoryMU: 1, requiredInstallStaff: 1,
  };
  return `rack:${id}`;
}

function fab(state: GameState, id: string, siteId: string, paused = false) {
  state.slices.industry.fabs[id] = {
    id, companyId: state.playerCompanyId, name: 'Pilot line', type: 'pilot', siteId, paused, status: 'active', startedWeek: 1, readyWeek: 4,
    buildPaidCents: 100_000, buildFactId: `build:${id}`, buildElapsedWeeks: 4, buildWeeksRequired: 4,
    buildStaffCompleted: 1, buildStaffRequired: 1, siteSlotsCU: 1, completedRacksByDesign: {}, lastOrder: null, workCarry: 0, lastWeek: null,
  };
  return `fab:${id}`;
}

function fund(state: GameState, assetKey: string, offlineWeek: number) {
  const id = `workshop-${assetKey}`;
  state.slices.industry.overhauls[id] = {
    id, companyId: state.playerCompanyId, assetKey, orderedWeek: 20, offlineWeek,
    feeCents: 100, conditionBeforeBps: 9000, source: 'player', status: 'scheduled',
  };
}

function queue(state: GameState, id: string, payload: CommandPayload) {
  state.queuedCommands.push({ id, payload, companyId: state.playerCompanyId, issuedForWeek: state.week + 1 });
}

test('batch quote repeats funded and earlier queued windows, keeping one outage per connected pool and fab site', () => {
  const state = createInitialState(), owner = state.playerCompanyId;
  state.week = 20;
  const a = rack(state, 'a'), b = rack(state, 'b'), earlier = rack(state, 'c'), d = rack(state, 'd'), e = rack(state, 'e');
  const parked = rack(state, 'parked', 'colocation', 'general', 'parked');
  const training = rack(state, 'training', 'colocation', 'training');
  const atSite = rack(state, 'at-site', 'west');
  const existingFab = fab(state, 'first', 'west'), secondFab = fab(state, 'second', 'west');
  const pausedFab = fab(state, 'paused', 'west', true), otherFab = fab(state, 'other', 'east');
  fund(state, a, 22);
  fund(state, existingFab, 22);
  // A legacy single can intentionally share a funded outage. It does not give
  // a new batch that week, and an earlier batch consumes the next free one.
  queue(state, 'legacy-single', { kind: 'start_overhaul', assetKey: b });
  queue(state, 'earlier-batch', { kind: 'start_overhaul_batch', assetKeys: [earlier] });
  const assets = [e, secondFab, training, d, otherFab, parked, atSite, pausedFab];
  queue(state, 'current-batch', { kind: 'start_overhaul_batch', assetKeys: assets });
  queue(state, 'later-batch', { kind: 'start_overhaul_batch', assetKeys: [rack(state, 'later')] });
  const quote = planOverhaulBatch(state, owner, assets, 22, 'current-batch');
  assert.equal(quote.reason, null);
  assert.deepEqual(Object.fromEntries(quote.orders.map(row => [row.assetKey, row.offlineWeek])), {
    [d]: 24, [e]: 25, [atSite]: 22, [parked]: 22, [training]: 22, [secondFab]: 23, [pausedFab]: 22, [otherFab]: 22,
  });
  assert.deepEqual(planOverhaulBatch(state, owner, [...assets].reverse(), 22, 'current-batch'), quote);

  const applying = structuredClone(state);
  applying.week++;
  applying.queuedCommands = [];
  fund(applying, b, 22);
  fund(applying, earlier, 23);
  assert.deepEqual(planOverhaulBatch(applying, owner, assets, 22, 'current-batch'), quote);
});

test('standing maintenance uses the shared operating group and permits explicitly enabled sole or parked assets', () => {
  const state = createInitialState(), industry = state.slices.industry;
  const funded = rack(state, 'first'), peer = rack(state, 'second');
  const parked = rack(state, 'parked', 'colocation', 'general', 'parked');
  const sole = rack(state, 'sole', 'colocation', 'training');
  const firstFab = fab(state, 'first', 'west'), secondFab = fab(state, 'second', 'west');
  const pausedFab = fab(state, 'paused', 'west', true);
  fund(state, funded, 22);
  fund(state, firstFab, 22);
  assert.equal(canScheduleStandingOverhaul(state, industry, peer, 22), false);
  assert.equal(canScheduleStandingOverhaul(state, industry, secondFab, 22), false);
  assert.equal(canScheduleStandingOverhaul(state, industry, peer, 23), true);
  assert.equal(canScheduleStandingOverhaul(state, industry, secondFab, 23), true);
  assert.equal(canScheduleStandingOverhaul(state, industry, parked, 22), true);
  assert.equal(canScheduleStandingOverhaul(state, industry, pausedFab, 22), true);
  assert.equal(canScheduleStandingOverhaul(state, industry, sole, 22), true);
});

test('a batch with no available window in its horizon leaves every selection unfunded', () => {
  const state = createInitialState(), owner = state.playerCompanyId, earliestWeek = 22;
  for (let offset = 0; offset < OVERHAUL_BATCH_HORIZON_WEEKS; offset++) {
    fund(state, rack(state, `scheduled-${offset}`), earliestWeek + offset);
  }
  const parked = rack(state, 'a-parked', 'colocation', 'general', 'parked'), candidate = rack(state, 'remaining');
  const before = structuredClone(state);
  const plan = planOverhaulBatch(state, owner, [parked, candidate], earliestWeek);
  assert.deepEqual(plan.orders, []);
  assert.match(plan.reason ?? '', /cannot fit within 32 weeks/);
  assert.deepEqual(state, before);
});
