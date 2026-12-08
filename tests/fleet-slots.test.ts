import assert from 'node:assert/strict';
import test from 'node:test';
import { CONTENT } from '../src/content/catalog';
import { SLOT_DEFINITIONS } from '../src/content/slots';
import type { SlotAssignment, SlotReceipt } from '../src/contracts/fleet';
import { RESOURCE_SCALE as U } from '../src/contracts/types';
import { advanceWeek, previewCommand, submitCommand, validateState } from '../src/core/engine';
import { mulDiv } from '../src/core/math';
import { drawOnce } from '../src/core/random';
import { deserializeState, serializeState } from '../src/core/snapshot';
import { slotAssignmentId } from '../src/modules/fleet';
import { systemApplied } from '../src/modules/applied-research';
import { getIndustrySlot } from '../src/modules/industry-slots';
import { slotDemand } from '../src/modules/slot-math';
import { withPassiveWorkforce } from '../src/modules/workforce';
import { createPlayerOnlyState, withManualStaffing } from './fixtures/player-only';
import { NaturalBusinessCampaign } from './fixtures/wave5-business';

test('retired Maintenance Planner keeps prior Fleet evidence and releases all future operational work', () => {
  const lab = new NaturalBusinessCampaign(withPassiveWorkforce(createPlayerOnlyState()), 'fleet-retired');
  const modelId = CONTENT.seedModel.id;
  lab.queue({ kind: 'allocate_compute', serving: U, development: 2 * U, research: U });
  lab.step();
  lab.evaluate(modelId, 'basic-conversation-1');
  const game = structuredClone(lab.state), companyId = game.playerCompanyId, slotId = 'hardware.maintenance-planner' as const;
  const reportId = game.slices.models.versions[modelId].evaluationReportId!;
  const id = slotAssignmentId(companyId, slotId), commandId = 'legacy-maintenance-planner';
  const assignment: SlotAssignment = { id, companyId, slotId, siteId: null, modelId, reportId, assignedWeek: game.week,
    commandId, status: 'active', scaleCU: U / 2, oversightBps: 5000, automation: { 'overhaul-scheduling': { sinceWeek: game.week } },
    logCarry: 0, firstOutputWeek: game.week, totals: { outputUnits: 4, executedCUw: U / 4, faults: 0, incidents: 0, logUnits: 2 }, previous: null };
  const receipt: SlotReceipt = { assignmentId: id, week: game.week, modelId, fitBps: 6200, outputBps: 10500, safetyBps: 6500,
    planningBps: 6200, demandUnits: 8, requestedCUw: U / 2, executedCUw: U / 4, physicalCUw: U / 4, memoryMU: U, oversightStaff: U / 8,
    outputUnits: 4, riskMicro: 150, fault: false, logUnits: 2, logQualityBps: 6200, effects: [], bottleneck: '' };
  game.commandReceipts[commandId] = { id: commandId, week: game.week, status: 'accepted' };
  game.slices.fleet.assignments[id] = assignment;
  game.slices.fleet.receipts[id] = receipt;
  assert.deepEqual(validateState(game), []);
  assert.match(previewCommand(game, { kind: 'assign_model_slot', slotId, modelId, reportId, scaleCU: U / 2, oversightBps: 5000 }).reason?.message ?? '', /retired/i);
  assert.match(previewCommand(game, { kind: 'set_slot_automation', slotId, automationId: 'overhaul-scheduling', enabled: true }).reason?.message ?? '', /retired/i);
  assert.match(previewCommand(game, { kind: 'configure_model_slot', slotId, scaleCU: U, oversightBps: 5000 }).reason?.message ?? '', /retired/i);
  assert.match(previewCommand(game, { kind: 'set_slot_paused', slotId, paused: true }).reason?.message ?? '', /retired/i);
  assert.match(previewCommand(game, { kind: 'clear_model_slot', slotId }).summary, /Archive the retired/);
  const next = advanceWeek(game, CONTENT, undefined, { recover: false });
  assert.ok(next.accepted, next.reason?.message);
  assert.deepEqual(next.state.slices.fleet.assignments[id], assignment);
  assert.deepEqual(next.state.slices.fleet.receipts[id], receipt);
  assert.equal(next.state.slices.compute.fleets[companyId].lastOperationsWork, 0);
  assert.ok(!next.state.slices.compute.fleets[companyId].lastGrants.some(grant => grant.requestId === `slot:${id}`));
  assert.equal(slotDemand(next.state, companyId, slotId), 0);
  assert.equal(getIndustrySlot(next.state, companyId, slotId), undefined);
  const cleanup = submitCommand(next.state, { kind: 'clear_model_slot', slotId });
  assert.ok(cleanup.accepted, cleanup.reason?.message);
  const cleared = advanceWeek(cleanup.state, CONTENT, undefined, { recover: false });
  assert.ok(cleared.accepted, cleared.reason?.message);
  assert.equal(cleared.state.slices.fleet.assignments[id], undefined);
  assert.equal(cleared.state.slices.fleet.archive.find(row => row.assignmentId === id)?.outputUnits, assignment.totals.outputUnits);
});

test('data curator uses the exact capability report, serving budget, and data grants', () => {
  const state = withPassiveWorkforce(createPlayerOnlyState());
  const companyId = state.playerCompanyId;
  state.slices.company.companies[companyId].cashCents = 100_000_000;
  const lab = new NaturalBusinessCampaign(state, 'fleet-slot');
  const payload = {
    kind: 'assign_model_slot' as const, slotId: 'data-curator' as const,
    modelId: CONTENT.seedModel.id, reportId: 'pending', scaleCU: U / 2, oversightBps: 5000,
  };
  assert.match(previewCommand(lab.state, payload).reason?.message ?? '', /R2A/);
  lab.queue({ kind: 'allocate_compute', serving: U, development: 2 * U, research: U });
  lab.step();
  lab.evaluate(payload.modelId, 'basic-conversation-1');
  payload.reportId = lab.state.slices.models.versions[payload.modelId].evaluationReportId!;
  lab.discover('R1').discover('R2').discover('R2A');
  assert.match(previewCommand(lab.state, payload).reason?.message ?? '', /Activate Deduplication/);
  lab.queue({ kind: 'start_system_rollout', method: 'deduplication' });
  lab.until(current => systemApplied(current, companyId, 'deduplication'), 10, 'deduplication rollout');
  assert.match(previewCommand(lab.state, { ...payload, reportId: 'other-version' }).reason?.message ?? '', /exact model version/);
  assert.equal(previewCommand(lab.state, { ...payload, oversightBps: 0 }).reason?.code, 'INVALID_ALLOCATION');
  assert.equal(previewCommand(lab.state, { ...payload, scaleCU: U / 2 + 1 }).reason?.code, 'INVALID_ALLOCATION');

  const first = lab.queue(payload);
  assert.equal(previewCommand(lab.state, { kind: 'clear_model_slot', slotId: payload.slotId }).reason?.code, 'ALREADY_ACTIVE');
  lab.step();
  const id = slotAssignmentId(companyId, payload.slotId);
  const assignment = (): SlotAssignment => lab.state.slices.fleet.assignments[id];
  const receipt = () => lab.state.slices.fleet.receipts[id];
  assert.equal(assignment().commandId, first);
  assert.equal(assignment().reportId, payload.reportId);
  assert.equal(receipt().demandUnits, 0);
  assert.equal(receipt().logUnits, 0);
  assert.match(receipt().bottleneck, /No eligible work/);
  assert.equal(previewCommand(lab.state, payload).reason?.code, 'NO_IMPROVEMENT');

  lab.hire('ml');
  lab.queue({ kind: 'prepare_data', packetId: CONTENT.starterData.id });
  const faultKey = `fleet:slot-fault:${id}:${lab.week + 1}`;
  const clearSeed = Array.from({ length: 100 }, (_, number) => `confirmed-slot-output-${number}`)
    .find(seed => drawOnce(seed, faultKey) >= 0.5);
  assert.ok(clearSeed);
  lab.state.seed = clearSeed;
  const beforeExecution = structuredClone(lab.state);
  lab.step();
  assert.ok(receipt().requestedCUw > 0);
  assert.ok(receipt().executedCUw > 0);
  assert.ok(receipt().oversightStaff > 0);
  assert.equal(lab.fleet.lastOperationsWork, receipt().physicalCUw);
  assert.equal(receipt().week, lab.week);
  assert.equal(receipt().fault, false);
  // alpha.16: AI staff may exceed a quarter of the human grant (up to the slot's cap), so all model output is used.
  const effect = receipt().effects[0], human = 20 * U / 16;
  assert.deepEqual(receipt().effects, [{ kind: 'data-staff', jobId: Object.keys(lab.state.slices.data.preparationJobs)[0], staffWeeks: receipt().outputUnits }]);
  assert.ok(effect.kind === 'data-staff' && effect.staffWeeks > 5 * U / 16
    && effect.staffWeeks <= mulDiv(human, SLOT_DEFINITIONS['data-curator'].demandCapBps, 10000));
  assert.equal(Object.values(lab.state.slices.data.preparationJobs)[0].completedStaff, human + receipt().outputUnits);
  const logs = lab.state.slices.data.operationalLogs[companyId].documents!;
  assert.deepEqual(logs, { units: receipt().logUnits, qualityUnits: receipt().logUnits * receipt().logQualityBps, lastWeek: lab.week });
  assert.ok(receipt().riskMicro > 0);
  const understaffed = withManualStaffing(structuredClone(beforeExecution));
  delete understaffed.slices.company.lastStaff[companyId].founderOutput;
  for (const member of Object.values(understaffed.slices.company.staff)) member.assignedFte = 0;
  const blocked = advanceWeek(understaffed);
  assert.ok(blocked.accepted, blocked.reason?.message);
  const blockedReceipt = blocked.state.slices.fleet.receipts[id];
  assert.ok(blockedReceipt.requestedCUw > 0);
  assert.deepEqual([blockedReceipt.oversightStaff, blockedReceipt.executedCUw, blockedReceipt.logUnits], [0, 0, 0]);
  assert.match(blockedReceipt.bottleneck, /supervision/);

  const faultWeek = structuredClone(beforeExecution), threshold = receipt().riskMicro / 1_000_000;
  const faultSeed = Array.from({ length: 400 }, (_, number) => `confirmed-slot-fault-${number}`)
    .find(seed => drawOnce(seed, faultKey) < threshold);
  assert.ok(faultSeed);
  faultWeek.seed = faultSeed;
  const discarded = advanceWeek(faultWeek);
  assert.ok(discarded.accepted, discarded.reason?.message);
  const fault = discarded.state.slices.fleet.receipts[id];
  assert.ok(fault.fault);
  assert.deepEqual([fault.outputUnits, fault.logUnits, fault.effects], [0, 0, []]);
  assert.equal(discarded.state.slices.fleet.assignments[id].logCarry, beforeExecution.slices.fleet.assignments[id].logCarry);
  const save = deserializeState(serializeState(lab.state));
  assert.ok(save.ok);
  assert.deepEqual(save.state.slices.fleet, lab.state.slices.fleet);
  assert.deepEqual(advanceWeek(save.state), advanceWeek(lab.state));

  const forged = structuredClone(lab.state);
  forged.slices.fleet.receipts[id].executedCUw = receipt().requestedCUw + 1;
  assert.match(validateState(forged)[0]?.message ?? '', /Fleet receipt quantities/);

  lab.queue({ kind: 'set_slot_paused', slotId: payload.slotId, paused: true });
  lab.step();
  assert.equal(assignment().status, 'paused');
  assert.equal(receipt().executedCUw, 0);
  assert.equal(lab.fleet.lastOperationsWork, 0);
  lab.queue({ kind: 'configure_model_slot', slotId: payload.slotId, scaleCU: U / 4, oversightBps: 7500 });
  lab.step();
  assert.equal(assignment().scaleCU, U / 4);
  assert.equal(assignment().oversightBps, 7500);
  assert.equal(assignment().status, 'paused');

  lab.evaluate(payload.modelId, 'expanded-capabilities-1');
  const expanded = Object.values(lab.state.slices.models.reports).find(report =>
    report.modelId === payload.modelId && report.suiteId === 'expanded-capabilities-1')!;
  const replacement = { ...payload, reportId: expanded.id };
  assert.match(previewCommand(lab.state, replacement).summary, /Replaces/);
  lab.queue(replacement);
  lab.step();
  assert.equal(assignment().status, 'active');
  assert.equal(assignment().previous?.reportId, payload.reportId);
  assert.equal(lab.state.slices.fleet.archive[0].assignmentId, id);
  assert.equal(lab.state.slices.fleet.archive[0].modelId, payload.modelId);
  assert.equal(assignment().totals.executedCUw, 0);

  lab.queue({ kind: 'clear_model_slot', slotId: payload.slotId });
  lab.step();
  assert.equal(assignment(), undefined);
  assert.equal(receipt(), undefined);
  assert.equal(lab.state.slices.fleet.archive.length, 2);
  assert.deepEqual(validateState(lab.state), []);
});
