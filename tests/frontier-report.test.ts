import assert from 'node:assert/strict';
import test from 'node:test';
import { CONTENT } from '../src/content/catalog';
import { FRONTIER_EVALUATION_SUITE } from '../src/content/frontier-evaluation';
import { RESOURCE_SCALE as U } from '../src/contracts/types';
import { previewCommand, validateState } from '../src/core/engine';
import { deserializeState, serializeState } from '../src/core/snapshot';
import { calculateFrontierDimensions, getPaidFrontierReports, summarizeFrontierDimensions } from '../src/modules/frontier-evaluation';
import { advanceResearchWeek, assignResearchRole, earnResearch, queueResearchChoice } from './fixtures/customization-research';
import { createPlayerOnlyState } from './fixtures/player-only';

const WORKED_INPUTS = {
  skills: { conversation: 7000, documents: 6800, coding: 6600, reasoning: 5500, tools: 6400, longContext: 5200, multimodal: 3000 },
  verifiedBps: 5000, retentionBps: 4000, confidentErrorBps: 600, methodBonusBps: 0, controlDeltaBps: 0,
};

test('Frontier dimensions reproduce the worked report and enforce both qualification boundaries', () => {
  const dimensions = calculateFrontierDimensions(WORKED_INPUTS);
  assert.deepEqual(dimensions, [4810, 5296, 5360, 5630, 4504, 5880, 5828, 6052]);
  assert.deepEqual(summarizeFrontierDimensions(dimensions), { averageBps: 5420, qualified: false });
  assert.equal(summarizeFrontierDimensions([6500, 7300, 7300, 7300, 7300, 7300, 7300, 7300]).qualified, true);
  assert.equal(summarizeFrontierDimensions([6499, 9900, 9900, 9900, 9900, 9900, 9900, 9900]).qualified, false);
  assert.deepEqual(summarizeFrontierDimensions([7199, 7200, 7200, 7200, 7200, 7200, 7200, 7200]), { averageBps: 7199, qualified: false });
  const high = Object.fromEntries(Object.keys(WORKED_INPUTS.skills).map(domain => [domain, 10000])) as typeof WORKED_INPUTS.skills;
  assert.deepEqual(calculateFrontierDimensions({ skills: high, verifiedBps: 10000, retentionBps: 10000,
    confidentErrorBps: 0, methodBonusBps: 1200, controlDeltaBps: 1500 }), Array(8).fill(9900));
  const low = Object.fromEntries(Object.keys(WORKED_INPUTS.skills).map(domain => [domain, 0])) as typeof WORKED_INPUTS.skills;
  assert.ok(calculateFrontierDimensions({ skills: low, verifiedBps: 0, retentionBps: 0, confidentErrorBps: 10000,
    methodBonusBps: 0, controlDeltaBps: 0 }).every(score => score === 0));
});

test('Frontier evaluation needs a paid discovery and prior exact-model baseline, preserves release proof, and validates its saved result', () => {
  let state = createPlayerOnlyState();
  const seedId = CONTENT.seedModel.id, companyId = state.playerCompanyId, packetId = CONTENT.starterData.id;
  const seedFrontier = { kind: 'evaluate_model', modelId: seedId, suiteId: FRONTIER_EVALUATION_SUITE.id } as const;
  assert.match(previewCommand(state, seedFrontier).reason?.message ?? '', /verify2/);
  state = earnResearch(['R1', 'R1A', 'R1B', 'verify2'], state);
  assert.match(previewCommand(state, seedFrontier).reason?.message ?? '', /paid capability evaluation of this exact model/);
  state = queueResearchChoice(state, { kind: 'allocate_compute', serving: 0, development: 4 * U, research: 0 }, 'frontier-eval-allocation');
  state = queueResearchChoice(state, { kind: 'evaluate_model', modelId: seedId, suiteId: 'expanded-capabilities-1' }, 'frontier-eval-seed-baseline');
  state = advanceResearchWeek(state);
  const otherBaseline = state.slices.models.reports['report-evaluation-frontier-eval-seed-baseline'];
  assert.ok(otherBaseline);
  state = assignResearchRole(state, 'data', 'frontier-eval-data-staff');
  state = queueResearchChoice(state, { kind: 'prepare_data', packetId }, 'frontier-eval-data');
  for (let i = 0; i < 6 && !state.slices.data.packets[packetId].prepared; i++) state = advanceResearchWeek(state);
  state = assignResearchRole(state, 'ml', 'frontier-eval-ml-staff');
  state = queueResearchChoice(state, { kind: 'start_training', baseModelId: seedId, packetId, recipeId: CONTENT.firstTraining.id }, 'frontier-eval-training');
  const modelId = 'model-frontier-eval-training';
  for (let i = 0; i < 6 && !state.slices.models.versions[modelId]; i++) state = advanceResearchWeek(state);
  assert.ok(state.slices.models.versions[modelId]);
  const frontier = { ...seedFrontier, modelId };
  assert.match(previewCommand(state, frontier).reason?.message ?? '', /paid capability evaluation of this exact model/);
  state = assignResearchRole(state, 'research', 'frontier-eval-research-staff');
  state = queueResearchChoice(state, { kind: 'evaluate_model', modelId, suiteId: 'expanded-capabilities-1' }, 'frontier-eval-baseline');
  for (let i = 0; i < 6 && !state.slices.models.reports['report-evaluation-frontier-eval-baseline']; i++) state = advanceResearchWeek(state);
  const baseline = state.slices.models.reports['report-evaluation-frontier-eval-baseline'];
  assert.ok(baseline);
  const evaluated = structuredClone(state.slices.models.versions[modelId]);
  assert.equal(evaluated.evaluationReportId, baseline.id);
  assert.ok(previewCommand(state, frontier).accepted);
  state = queueResearchChoice(state, frontier, 'frontier-eval-proof');
  assert.equal(previewCommand(state, frontier).reason?.code, 'ALREADY_ACTIVE');
  state = advanceResearchWeek(state);
  const runId = 'evaluation-frontier-eval-proof';
  const started = state.slices.models.evaluationRuns[runId];
  assert.equal(started.frontier?.baselineReportId, baseline.id);
  assert.equal(started.frontier.modelFingerprint, evaluated.identityFingerprint);
  assert.equal(started.requiredWork, 16 * U);
  assert.equal(started.requiredStaff, 3 * U);
  assert.deepEqual(getPaidFrontierReports(state, companyId), []);

  const changedAdmission = structuredClone(state);
  // The frozen inputs are kept as measured, not measured again on load: a value outside its scale and
  // a candidate that is not the admitted model are both refused.
  changedAdmission.slices.models.evaluationRuns[runId].frontier!.verifiedBps = 10_001;
  assert.match(validateState(changedAdmission)[0]?.message ?? '', /changed its frozen candidate or measurement inputs/);
  const changedCandidate = structuredClone(state);
  changedCandidate.slices.models.evaluationRuns[runId].frontier!.modelFingerprint += 'x';
  assert.match(validateState(changedCandidate)[0]?.message ?? '', /changed its frozen candidate or measurement inputs/);
  const changedBaseline = structuredClone(state);
  changedBaseline.slices.models.evaluationRuns[runId].frontier!.baselineReportId = otherBaseline.id;
  assert.match(validateState(changedBaseline)[0]?.message ?? '', /earlier paid capability report/);
  const reloaded = deserializeState(serializeState(state));
  assert.ok(reloaded.ok, reloaded.ok ? undefined : reloaded.error);
  state = reloaded.state;
  for (let i = 0; i < 12 && state.slices.models.evaluationRuns[runId].status !== 'complete'; i++) state = advanceResearchWeek(state);
  const done = state.slices.models.evaluationRuns[runId];
  assert.equal(done.status, 'complete');
  assert.equal(done.completedWork, 16 * U);
  assert.equal(done.completedStaff, 3 * U);
  const [report] = getPaidFrontierReports(state, companyId);
  assert.equal(report.id, done.reportId);
  assert.equal(report.frontier.eraSized, 0);
  assert.deepEqual(report.frontier.design, { parameterMillions: null, contextWindow: null, architectureIds: [] });
  assert.equal(report.cases.length, 160);
  assert.deepEqual(report.cases.slice(0, 2).map(row => row.difficultyBps), [3000, 3300]);
  assert.equal(report.cases[19].difficultyBps, 8700);
  assert.equal(report.cases[20].difficultyBps, 3000);
  assert.ok(report.cases.every((row, index) => row.passed === (report.frontier.dimensions[Math.floor(index / 20)] >= row.difficultyBps)));
  assert.deepEqual(getPaidFrontierReports(state, companyId, report.week - 1), []);
  assert.equal(report.basicChatEligible, false);
  assert.deepEqual(state.slices.models.versions[modelId], evaluated);
  assert.equal(previewCommand(state, frontier).reason?.code, 'NO_IMPROVEMENT');

  const corrupt = structuredClone(state);
  // A stored result must agree with its own average and cases.
  const dimensions = corrupt.slices.models.reports[report.id].frontier!.dimensions;
  dimensions[0] += dimensions[0] >= 5000 ? -2500 : 2500;
  assert.match(validateState(corrupt)[0]?.message ?? '', /changed its frozen dimensions/);
  const restored = deserializeState(serializeState(state));
  assert.ok(restored.ok, restored.ok ? undefined : restored.error);
  assert.deepEqual(getPaidFrontierReports(restored.state, companyId), [report]);
});
