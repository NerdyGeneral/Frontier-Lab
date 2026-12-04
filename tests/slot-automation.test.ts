import assert from 'node:assert/strict';
import test from 'node:test';
import { CONTENT } from '../src/content/catalog';
import { RESOURCE_SCALE as U } from '../src/contracts/types';
import { createInitialState, previewCommand } from '../src/core/engine';
import { getKnownWeeklyBaseCost } from '../src/core/selectors';
import { advanceSlotAutomation, assertSlotAutomationLog } from '../src/modules/slot-automation';

function automationFixture(planningBps = 10_000) {
  const state = createInitialState(), companyId = state.playerCompanyId, slotId = 'data-curator';
  const assignmentId = companyId + ':' + slotId, modelId = CONTENT.seedModel.id;
  const payload = { kind: 'prepare_data' as const, packetId: CONTENT.starterData.id };
  const preview = previewCommand(state, payload);
  assert.ok(preview.accepted, preview.reason?.message);
  const { upfrontCostCents, weeklyCostDeltaCents, summary } = preview;
  const quote = { upfrontCostCents, weeklyCostDeltaCents, summary };
  state.slices.fleet.assignments[assignmentId] = {
    id: assignmentId, companyId, slotId, siteId: null, modelId, reportId: 'fixture', assignedWeek: 0,
    commandId: 'fixture', status: 'active', scaleCU: U / 2, oversightBps: 5000, firstOutputWeek: 0,
    logCarry: 0, previous: null, totals: { outputUnits: 1, executedCUw: U / 4, faults: 0, incidents: 0, logUnits: 0 },
    automation: { 'auto-prepare-data': { sinceWeek: 0, maxFeeCents: quote.upfrontCostCents } },
  };
  state.slices.fleet.receipts[assignmentId] = {
    assignmentId, week: 0, modelId, fitBps: 5500, outputBps: 7500, safetyBps: 7500, planningBps,
    demandUnits: 1, requestedCUw: U / 4, executedCUw: U / 4, physicalCUw: U / 4, memoryMU: U,
    oversightStaff: U / 10, outputUnits: 1, riskMicro: 0, fault: false, logUnits: 0,
    logQualityBps: 6500, effects: [], bottleneck: '',
  };
  return { state, assignmentId, payload, quote };
}

test('a funded Fleet automation reserves the normal command and records it once', () => {
  const { state, payload, quote } = automationFixture();
  let admissions = 0;
  const admit: Parameters<typeof advanceSlotAutomation>[2] = command => {
    admissions++;
    assert.deepEqual(command.payload, payload);
    assert.equal(command.issuedForWeek, state.week + 1);
    return { quote };
  };
  advanceSlotAutomation(state, CONTENT, admit);
  advanceSlotAutomation(state, CONTENT, admit);
  assert.equal(admissions, 1);
  assert.equal(state.queuedCommands[0].reservedCents, quote.upfrontCostCents);
  assert.equal(state.slices.fleet.automationLog[0].commandId, state.queuedCommands[0].id);
  assertSlotAutomationLog(state);
});

test('Fleet data preparation skips archived or pending-archive datasets and selects a usable alternative', () => {
  const { state, payload, quote } = automationFixture();
  const original = state.slices.data.packets[payload.packetId];
  const alternative = { ...original, id: 'z-available-corpus' };
  original.archived = true;
  state.slices.data.packets[alternative.id] = alternative;
  advanceSlotAutomation(state, CONTENT, command => {
    assert.deepEqual(command.payload, { ...payload, packetId: alternative.id });
    return { quote };
  });
  assert.equal(state.queuedCommands.length, 1);
  delete original.archived;
  state.queuedCommands.push({ id: 'queued-archive', companyId: state.playerCompanyId, issuedForWeek: state.week + 1,
    payload: { kind: 'set_dataset_archived', packetId: original.id, archived: true } });
  advanceSlotAutomation(state, CONTENT, () => assert.fail('No other usable dataset should be proposed.'));
  assert.equal(state.queuedCommands.length, 2);
});

test('Fleet automation respects the operating reserve and drops an unqualified replacement', () => {
  const reserve = automationFixture();
  const budget = getKnownWeeklyBaseCost(reserve.state) * 4;
  reserve.state.slices.company.companies[reserve.state.playerCompanyId].cashCents = budget + reserve.quote.upfrontCostCents - 1;
  advanceSlotAutomation(reserve.state, CONTENT, () => ({ quote: reserve.quote }));
  assert.equal(reserve.state.queuedCommands.length, 0);
  assert.match(reserve.state.slices.fleet.automationLog[0].message, /operating cash reserve/);
  const unqualified = automationFixture(3_999);
  advanceSlotAutomation(unqualified.state, CONTENT, () => assert.fail('Unqualified model reached command admission.'));
  assert.deepEqual(unqualified.state.slices.fleet.assignments[unqualified.assignmentId].automation, {});
  assert.equal(unqualified.state.slices.fleet.automationLog[0].outcome, 'blocked');
  assertSlotAutomationLog(unqualified.state);
});
