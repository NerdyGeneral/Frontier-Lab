import assert from 'node:assert/strict';
import test from 'node:test';
import { CONTENT } from '../src/content/catalog';
import { SLOT_DEFINITIONS } from '../src/content/slots';
import { technologyOf } from '../src/content/research-eras';
import type { FrontierReportReceipt } from '../src/contracts/research-eras';
import type { EvaluationReport, GameCommand, GameState, HardwareRack, ModuleContext } from '../src/contracts/types';
import { RESOURCE_SCALE as U } from '../src/contracts/types';
import type { FastFabricProject } from '../src/contracts/wave4-hardware';
import { assertEraResearchProject } from '../src/core/research-era-validation';
import { researchThroughput } from '../src/modules/era-technology-effects';
import { createResearchModule } from '../src/modules/research';
import { openResearchEra, qualifyResearchGate, researchAssistantUpgrade, researchHardwareTier } from '../src/modules/research-gates';
import { slotStaffEffectUnits } from '../src/modules/slot-math';
import { createPlayerOnlyState } from './fixtures/player-only';

const frontier = technologyOf('frontier2')!;

/** Isolate research admission and progress with exact report and rack records. The evaluation suite's own test earns its report through the engine. */
function gateFixture() {
  const state = createPlayerOnlyState(), companyId = state.playerCompanyId, model = state.slices.models.versions[CONTENT.seedModel.id];
  state.week = 10;
  state.slices.research.completedByCompany[companyId] = [...frontier.requires];
  const receipt = state.commandReceipts['frontier-gate-test'] = { id: 'frontier-gate-test', week: 8, status: 'accepted' };
  const report: EvaluationReport & { frontier: FrontierReportReceipt } = {
    id: 'frontier-gate-report', modelId: model.id, companyId, week: 9, heldOut: true, suiteId: 'frontier-capability-1',
    capabilityBps: model.capabilityBps, reliabilityBps: model.reliabilityBps, cases: [], passedCases: 0, basicChatEligible: false,
    frontier: { protocol: 1, modelFingerprint: model.identityFingerprint, averageBps: 5420, qualified: false, eraSized: 2,
      dimensions: [4810, 5296, 5360, 5630, 4504, 5880, 5828, 6052], design: { parameterMillions: 64_000, contextWindow: '64K', architectureIds: [] } },
  };
  state.slices.models.reports[report.id] = report;
  const runId = `evaluation-${receipt.id}`;
  state.slices.models.evaluationRuns[runId] = { id: runId, modelId: model.id, companyId, suiteId: report.suiteId,
    startedWeek: 8, status: 'complete', completedWeek: 9, lastProgress: 0, lastBottleneck: '',
    requiredWork: 16 * U, completedWork: 16 * U, requiredStaff: 3 * U, completedStaff: 3 * U, reportId: report.id };
  const rack: HardwareRack = { id: 'era-racks', companyId, hardwareId: 'general', location: 'colocation', status: 'installed',
    orderedWeek: 2, arrivalWeek: 3, installationStartedWeek: 4, completedInstallStaff: U, readyWeek: 5, installedWeek: 5,
    usableCU: 64 * U, memoryMU: 128 * U, purchaseCents: 1_200_000, requiredInstallStaff: U, lastBottleneck: '' };
  state.slices.compute.racks[rack.id] = rack;
  const fabric: FastFabricProject = { id: 'era-fabric', companyId, location: rack.location,
    status: 'active', paused: false, startedWeek: 5, requiredWeeks: 2, elapsedWeeks: 2, requiredStaff: U, completedStaff: U,
    requiredWorkCUw: U, completedWorkCUw: U, completedWeek: 7, readyWeek: 8, purchaseCents: 1_000_000, paymentId: 'era-fabric-payment', lastBottleneck: '' };
  state.slices.compute.fabricProjects[fabric.id] = fabric;
  return { state, companyId, model, report, rack, fabric };
}

function context(state: GameState, phase: ModuleContext['phase']): ModuleContext {
  return { content: CONTENT, phase, week: state.week, facts: [], resources: { requests: [], computeGrants: [], staffGrants: [] }, random: { draw: () => 0.5 } };
}

test('a Frontier research project pins the paid report, waits when hardware is lost and opens era 3 after settlement', () => {
  const { state, companyId, report, rack, fabric } = gateFixture();
  const engine = createResearchModule(CONTENT);
  const command: GameCommand = { id: 'industrial-milestone', companyId, issuedForWeek: state.week,
    payload: { kind: 'start_research', researchId: frontier.id } };
  const admission = () => engine.validateCommand!(state, command, CONTENT);
  assert.equal(openResearchEra(state, companyId), 2);
  assert.match(engine.validateCommand!(state, { ...command, payload: { kind: 'start_research', researchId: 'arch3' } }, CONTENT)?.message ?? '', /Open era 3/);
  report.frontier.eraSized = 1;
  assert.match(admission()?.message ?? '', /era-2-sized/);
  report.frontier.eraSized = 2;
  report.frontier.averageBps = 3999;
  assert.match(admission()?.message ?? '', /averaging at least 40/);
  report.frontier.averageBps = 5420;
  report.frontier.modelFingerprint = 'different-exact-model';
  assert.match(admission()?.message ?? '', /Frontier capability report/);
  report.frontier.modelFingerprint = state.slices.models.versions[report.modelId].identityFingerprint;
  rack.usableCU = 64 * U - 1;
  assert.match(admission()?.message ?? '', /hardware tier H2/);
  rack.usableCU = 64 * U;
  fabric.status = 'ready';
  assert.equal(researchHardwareTier(state, companyId), null);
  fabric.status = 'active';
  assert.deepEqual(researchHardwareTier(state, companyId), { tier: 'H2', location: 'colocation', capacityCU: 64 * U });
  assert.equal(admission(), undefined);

  const admissionResult = engine.applyCommand!(state, command, CONTENT);
  state.slices.research = admissionResult.updates!.research!;
  const projectId = `research-${command.id}`, project = state.slices.research.projects[projectId];
  assert.deepEqual(project.eraGate, { reportId: report.id, averageBps: 5420, thresholdBps: 4000, eraSized: 2, tier: 'H2', tierLocation: 'colocation', tierCU: 64 * U });
  assert.equal(admissionResult.facts?.[0].amountCents, frontier.feeCents);
  assert.equal(project.staffFactorBps, 8333);
  assert.doesNotThrow(() => assertEraResearchProject(state, project, frontier));
  assert.throws(() => assertEraResearchProject(state, { ...project, eraGate: { ...project.eraGate!, averageBps: 9999 } }, frontier), /exact frontier evidence/);

  rack.status = 'parked';
  assert.equal(engine.handlers.reserve!(state, context(state, 'reserve')).workRequests?.length, 0);
  state.slices.research = engine.handlers.execute!(state, context(state, 'execute')).updates!.research!;
  const waiting = state.slices.research.projects[projectId];
  assert.equal(waiting.completedWork, 0);
  assert.match(waiting.lastBottleneck, /Hardware tier H2 lost/);
  waiting.completedWork = waiting.requiredWork;
  waiting.completedStaff = waiting.requiredStaff;
  state.slices.research = engine.handlers.resolve!(state, context(state, 'resolve')).updates!.research!;
  assert.equal(state.slices.research.projects[projectId].status, 'running');

  rack.status = 'installed';
  state.slices.research = engine.handlers.resolve!(state, context(state, 'resolve')).updates!.research!;
  assert.deepEqual(state.slices.research.projects[projectId].eraGate, project.eraGate);
  assert.equal(openResearchEra(state, companyId), 2);
  state.week++;
  state.slices.research = engine.handlers.commit!(state, context(state, 'commit')).updates!.research!;
  rack.status = 'parked';
  assert.equal(researchHardwareTier(state, companyId), null);
  assert.equal(openResearchEra(state, companyId), 3);
});

test('research throughput stacks and a qualifying exact model raises the Fleet assistant cap', () => {
  const { state, companyId, model, report } = gateFixture();
  const assistant = SLOT_DEFINITIONS['research-assistant'];
  assert.equal(researchAssistantUpgrade(state, companyId, model.id, state.week), null);
  state.slices.research.completedByCompany[companyId].push('frontier2', 'auto3');
  assert.deepEqual(researchThroughput(state, companyId), { researchStaffBps: 6943, trialWorkBps: 10_000, trialNoiseBps: 10_000 });
  assert.equal(researchAssistantUpgrade(state, companyId, 'other-model', state.week), null);
  const upgrade = researchAssistantUpgrade(state, companyId, model.id, state.week);
  // alpha.16: the upgrade adds its bonus to the AI-staff cap instead of replacing it.
  assert.equal(upgrade?.capBps, assistant.demandCapBps + 4000);
  assert.equal(slotStaffEffectUnits(assistant, 10 * U, U, 10 * U), Math.floor(assistant.demandCapBps * U / 10_000));
  assert.equal(slotStaffEffectUnits(assistant, 10 * U, U, 10 * U, upgrade.capBps), Math.floor(upgrade.capBps * U / 10_000));
  report.frontier.dimensions[6] = 5499;
  assert.equal(researchAssistantUpgrade(state, companyId, model.id, state.week), null);
  report.frontier.eraSized = 0;
  const gate = qualifyResearchGate(state, companyId, 'auto3');
  assert.equal(gate.reason, null);
  assert.equal(gate.proof?.eraSized, 0);
});
