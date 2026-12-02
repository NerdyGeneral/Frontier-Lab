import test from 'node:test';
import assert from 'node:assert/strict';
import { CONTENT } from '../src/content/catalog';
import { WORKLOAD_EVALUATION_RULES, WORKLOAD_EVALUATION_SUITE, WORKLOAD_SLICES } from '../src/content/workload-evaluation';
import type { GameState, ModelVersion } from '../src/contracts/types';
import { RESOURCE_SCALE as U } from '../src/contracts/types';
import { canonicalStateHash, previewCommand, validateState } from '../src/core/index';
import { deserializeState, serializeState } from '../src/core/snapshot';
import { assertWorkloadEvaluationState } from '../src/core/workload-evaluation-validation';
import { createWorkloadEvaluationAdmission, getPaidWorkloadReport, measureWorkloadSlices, validateWorkloadEvaluationAdmission,
  workloadEvaluationCases, workloadModelFingerprint, workloadReportRejection } from '../src/modules/workload-evaluation';
import { policyModelFingerprint } from '../src/modules/policy-holdouts';
import { paidWorkloadScenario, type PaidWorkloadScenario } from './fixtures/workload-evaluation';
import { NaturalBusinessCampaign } from './fixtures/wave5-business';

let prepared: PaidWorkloadScenario | undefined;
function fixture(): PaidWorkloadScenario {
  prepared ??= paidWorkloadScenario({ sliceReports: false });
  return structuredClone(prepared);
}
function completed() {
  const scenario = fixture(), run = new NaturalBusinessCampaign(scenario.state, 'paid-workload-test');
  run.evaluate(scenario.primaryModelId, WORKLOAD_EVALUATION_SUITE.id);
  run.evaluate(scenario.secondaryModelId, WORKLOAD_EVALUATION_SUITE.id);
  const report = Object.values(run.state.slices.models.reports).find(item => item.modelId === scenario.primaryModelId && item.suiteId === WORKLOAD_EVALUATION_SUITE.id)!;
  const secondaryReport = Object.values(run.state.slices.models.reports).find(item => item.modelId === scenario.secondaryModelId && item.suiteId === WORKLOAD_EVALUATION_SUITE.id)!;
  return { ...scenario, state: run.state, report, secondaryReport };
}

test('fixed paired samples measure different domain/difficulty strengths without model identity rerolls', () => {
  const first: ModelVersion = { ...structuredClone(CONTENT.seedModel), id: 'strong-conversation', name: 'Conversation specialist', status: 'evaluated',
    capabilityBps: { conversation: 8500, documents: 3500, coding: 2500, tools: 4000 }, reliabilityBps: 9000,
    behavior: { confidentErrorBps: 1200, falseRefusalBps: 700 } };
  const second: ModelVersion = { ...structuredClone(first), id: 'strong-documents',
    capabilityBps: { conversation: 4000, documents: 8500, coding: 6500, tools: 6500 } };
  const before = canonicalStateHash(first), rows = measureWorkloadSlices(first), other = measureWorkloadSlices(second);
  assert.equal(rows.length, 8);
  assert.equal(workloadEvaluationCases(first).length, 320);
  assert.deepEqual(workloadEvaluationCases(first).map(item => [item.id, item.domain, item.difficultyBps]),
    workloadEvaluationCases(second).map(item => [item.id, item.domain, item.difficultyBps]), 'Both models face the identical named cases');
  const quality = (values: typeof rows, id: string) => values.find(row => row.id === id)!.qualityBps;
  assert.ok(quality(rows, 'conversation-demanding') > quality(other, 'conversation-demanding'));
  assert.ok(quality(rows, 'documents-demanding') < quality(other, 'documents-demanding'));
  assert.ok(quality(rows, 'conversation-routine') > quality(rows, 'conversation-demanding'));
  for (const row of rows) {
    assert.equal(row.sampleCount, 40);
    assert.equal(row.usefulAnswers + row.confidentErrors + row.falseRefusals + row.clarifications, 40);
    assert.equal(row.actualSuccesses + row.technicalErrors, 40);
    assert.equal(row.qualityBps, row.usefulAnswers * 250);
    assert.equal(row.qualityLowerBoundBps, Math.max(0, row.usefulAnswers - 2) * 250);
    assert.ok(row.inputWorkPerRequest > 0 && row.servingWorkPerRequest > row.inputWorkPerRequest);
  }
  const renamed = { ...first, id: 'copy-with-another-id', name: 'Renamed', evaluationReportId: 'different-report', status: 'released' as const };
  assert.deepEqual(workloadEvaluationCases(renamed), workloadEvaluationCases(first));
  assert.deepEqual(measureWorkloadSlices(renamed), rows);
  assert.equal(workloadModelFingerprint({ ...first, name: 'Renamed', evaluationReportId: 'different-report', status: 'released' }), workloadModelFingerprint(first));
  assert.notEqual(workloadModelFingerprint({ ...first, policy: { protocol: 'policy-boundaries-v1', baselineUnsafeComplianceBps: 1000, currentUnsafeComplianceBps: 500 } }), workloadModelFingerprint(first));
  assert.equal(canonicalStateHash(first), before, 'Measurement is read-only');
});

test('slice evaluation consumes actual compute and Research work, pauses, and preserves capability evidence', () => {
  const scenario = fixture(), run = new NaturalBusinessCampaign(scenario.state, 'workload-progression');
  const modelId = scenario.primaryModelId, modelBefore = structuredClone(run.state.slices.models.versions[modelId]);
  const quote = previewCommand(run.state, { kind: 'evaluate_model', modelId, suiteId: WORKLOAD_EVALUATION_SUITE.id });
  assert.ok(quote.accepted, quote.reason?.message);
  assert.match(quote.summary, /320 test cases, 8 development CUw and 40 Research points/);
  run.queue({ kind: 'allocate_compute', serving: 4 * U, development: 0, research: 4 * U }); run.step();
  const id = 'evaluation-' + run.queue({ kind: 'evaluate_model', modelId, suiteId: WORKLOAD_EVALUATION_SUITE.id });
  run.step();
  const admitted = run.state.slices.models.evaluationRuns[id];
  assert.equal(admitted.requiredWork, WORKLOAD_EVALUATION_SUITE.workCUw);
  assert.equal(admitted.requiredStaff, WORKLOAD_EVALUATION_SUITE.researchStaff);
  assert.equal(admitted.completedWork, 0);
  assert.ok(admitted.completedStaff > 0);
  assert.equal(admitted.reportId, null);
  assert.ok(admitted.workload?.baselineReportId === scenario.primaryBaselineReportId);
  assert.ok(run.state.slices.models.reports[admitted.workload!.baselineReportId].week < admitted.startedWeek);
  run.queue({ kind: 'set_job_paused', jobId: id, paused: true }); run.step();
  const paused = structuredClone(run.state.slices.models.evaluationRuns[id]);
  run.queue({ kind: 'allocate_compute', serving: 4 * U, development: 8 * U, research: 4 * U }); run.step();
  assert.equal(run.state.slices.models.evaluationRuns[id].completedWork, paused.completedWork);
  assert.deepEqual(run.state.slices.models.evaluationRuns[id].workload, paused.workload);
  run.queue({ kind: 'set_job_paused', jobId: id, paused: false });
  run.until(state => state.slices.models.evaluationRuns[id].status === 'complete', 8, 'full paid workload evaluation');
  const paid = run.state.slices.models.evaluationRuns[id], report = run.state.slices.models.reports[paid.reportId!];
  assert.equal(paid.completedWork, 8 * U);
  assert.equal(paid.completedStaff, 2 * U);
  assert.equal(report.basicChatEligible, false);
  assert.deepEqual(run.state.slices.models.versions[modelId], modelBefore, 'A diagnostic does not change skills, status, policy, or the release report pointer');
  assert.deepEqual(report.workload?.slices, measureWorkloadSlices(modelBefore));
  assert.equal(report.workload?.safetyReserveCases, WORKLOAD_EVALUATION_RULES.safetyReserveCases);
  assert.equal(getPaidWorkloadReport(run.state, report.id, run.state.playerCompanyId)?.id, report.id);
  assert.equal(workloadReportRejection(run.state, report.id, run.state.playerCompanyId, report.week + 100), null, 'Stable evidence has no arbitrary age expiry');
  assert.match(workloadReportRejection(run.state, report.id, run.state.playerCompanyId, report.week - 1)!, /not available/);
  assert.equal(previewCommand(run.state, { kind: 'evaluate_model', modelId, suiteId: WORKLOAD_EVALUATION_SUITE.id }).reason?.code, 'NO_IMPROVEMENT');
  assert.deepEqual(validateState(run.state), []);
  const restored = deserializeState(serializeState(run.state));
  assert.ok(restored.ok, restored.ok ? '' : restored.error);
  assert.deepEqual(restored.state, run.state);
});

test('admission requires owned exact paid capability evidence and real available R1B research', () => {
  const { state, primaryModelId, primaryBaselineReportId } = fixture(), owner = state.playerCompanyId;
  assert.ok(createWorkloadEvaluationAdmission(state, owner, primaryModelId));
  for (const mutate of [
    (game: GameState) => { game.slices.models.reports[primaryBaselineReportId].scenarioStart = true; },
    (game: GameState) => { for (const [id, run] of Object.entries(game.slices.models.evaluationRuns)) if (run.reportId === primaryBaselineReportId) delete game.slices.models.evaluationRuns[id]; },
    (game: GameState) => { game.slices.models.reports[primaryBaselineReportId].modelId = CONTENT.seedModel.id; },
    (game: GameState) => { game.slices.models.reports[primaryBaselineReportId].companyId = 'foreign-company'; },
    (game: GameState) => { game.slices.models.reports[primaryBaselineReportId].capabilityBps.documents++; },
    (game: GameState) => { const project = Object.values(game.slices.research.projects).find(item => item.researchId === 'R1B')!; project.availableWeek = game.week + 2; },
    (game: GameState) => { const project = Object.values(game.slices.research.projects).find(item => item.researchId === 'R1B')!; delete game.slices.company.postedFacts[project.id + ':fee']; },
  ]) {
    const invalid = structuredClone(state); mutate(invalid);
    assert.equal(createWorkloadEvaluationAdmission(invalid, owner, primaryModelId), null);
    assert.ok(validateWorkloadEvaluationAdmission(invalid, owner, primaryModelId)?.message);
  }
  assert.match(validateWorkloadEvaluationAdmission(state, 'foreign-company', primaryModelId)!.message, /your exact evaluated model/);
});

test('paid report validation rejects altered samples, costs, model identity, scenario evidence and release-pointer theft', () => {
  const { state, report, secondaryReport, primaryModelId, primaryBaselineReportId } = completed();
  const owner = state.playerCompanyId, runId = report.id.slice('report-'.length);
  assert.equal(workloadReportRejection(state, report.id, owner), null);
  assert.equal(workloadReportRejection(state, secondaryReport.id, owner), null);
  assert.match(workloadReportRejection(state, report.id, 'foreign-company')!, /another company/);
  assert.match(workloadReportRejection(state, 'missing-exact-report', owner)!, /unavailable/);
  assert.match(workloadReportRejection(state, primaryBaselineReportId, owner)!, /completed Workload slices report/);
  const mutations: ((game: GameState) => void)[] = [
    game => { game.slices.models.reports[report.id].workload!.slices[0].qualityBps++; },
    game => { game.slices.models.reports[report.id].workload!.slices[0].qualityLowerBoundBps++; },
    game => { game.slices.models.reports[report.id].workload!.slices[0].sampleCount = 39; },
    // Measured costs are history (see the accepted edit below); a cost below its own input work is not.
    game => { const slice = game.slices.models.reports[report.id].workload!.slices[0]; slice.servingWorkPerRequest = slice.inputWorkPerRequest - 1; },
    game => { game.slices.models.reports[report.id].cases[0].workload!.actualSuccess = !game.slices.models.reports[report.id].cases[0].workload!.actualSuccess; },
    game => { game.slices.models.reports[report.id].workload!.evidenceFingerprint = 'another-case-bank'; },
    game => { game.slices.models.reports[report.id].workload!.modelFingerprint = 'another-model'; },
    game => { game.slices.models.reports[report.id].scenarioStart = true; },
    game => { game.slices.models.evaluationRuns[runId].workload!.baselineReportId = secondaryReport.id; },
    game => { game.slices.models.evaluationRuns[runId].completedWork--; },
    game => { game.slices.models.evaluationRuns[runId].requiredStaff--; },
    game => { game.slices.models.versions[primaryModelId].evaluationReportId = report.id; },
    game => { delete game.slices.models.reports[report.id].workload; },
    game => { game.slices.models.reports[primaryBaselineReportId].workload = structuredClone(report.workload); },
  ];
  for (const mutate of mutations) {
    const invalid = structuredClone(state); mutate(invalid);
    assert.throws(() => assertWorkloadEvaluationState(invalid));
    assert.ok(validateState(invalid).length, 'Global validation must include immutable workload evidence checks');
  }
  // A different model (new behavior, so a new identity) cannot use this model's evidence.
  const alternate = structuredClone(state), changedModel = alternate.slices.models.versions[primaryModelId];
  changedModel.behavior = { confidentErrorBps: 50, falseRefusalBps: 50 }; changedModel.identityFingerprint = policyModelFingerprint(changedModel);
  assert.match(workloadReportRejection(alternate, report.id, owner)!, /no longer matches/);
  // A measured cost is what the paid test recorded: the report keeps it and stays valid.
  const history = structuredClone(state); history.slices.models.reports[report.id].workload!.slices[0].servingWorkPerRequest++;
  assert.equal(workloadReportRejection(history, report.id, owner), null);
  assert.deepEqual(validateState(history), []);
});

test('the authentic paid fixture creates usable reports for both models without rewriting the baseline models', () => {
  const scenario = completed(), first = scenario.state.slices.models.versions[scenario.primaryModelId], second = scenario.state.slices.models.versions[scenario.secondaryModelId];
  const primary = scenario.report.workload!.slices, secondary = scenario.secondaryReport.workload!.slices;
  assert.deepEqual(primary.map(row => row.id), WORKLOAD_SLICES.map(row => row.id));
  assert.ok(secondary.find(row => row.id === 'conversation-routine')!.qualityBps > primary.find(row => row.id === 'conversation-routine')!.qualityBps);
  assert.ok(primary.find(row => row.id === 'tools-demanding')!.qualityBps > secondary.find(row => row.id === 'tools-demanding')!.qualityBps);
  assert.ok(secondary.every((row, index) => row.servingWorkPerRequest < primary[index].servingWorkPerRequest));
  assert.notEqual(first.evaluationReportId, scenario.report.id);
  assert.notEqual(second.evaluationReportId, scenario.secondaryReport.id);
  assert.deepEqual(validateState(scenario.state), []);
});
