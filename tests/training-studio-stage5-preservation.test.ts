import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { gunzipSync } from 'node:zlib';
import { CONTENT } from '../src/content/catalog';
import type { GameState, ModelVersion } from '../src/contracts/types';
import { canonicalStateHash } from '../src/core/canonical';
import { assertDevelopmentPlansState } from '../src/core/development-plan-validation';
import { advanceWeek, validateState } from '../src/core/engine';
import { createDefaultModules } from '../src/core/foundation-modules';
import { getAISystemMetrics } from '../src/modules/ai-systems';
import { developmentObjectiveProofId } from '../src/modules/development-projects';
import { getTrainingPreview, type TrainingPreview } from '../src/modules/lab-planner';
import { getStageForecast, getTrainingCurve, getTrainingRunProgress, type TrainingRunProgress } from '../src/modules/training-insights';
import { getPaidWorkloadReport, workloadModelFingerprint } from '../src/modules/workload-evaluation';
import { deserializePortableSave, serializePortableSave } from '../src/persistence/portable-save';
import { assertOnlyOwnedElectricityBillingDiffers, researchWithoutEmptyLegacyAssistants, withoutExpansionIncidentDraws, withoutExpansionIndustryActivation } from './fixtures/research-assistant-preservation';

const fixtures = join(__dirname, 'fixtures');

/** Compare all fields written by the prior release, including nested saved evidence and terms.
 * Stage 5 may add fields but every value already in the snapshot must survive. */
function fieldsFromOriginal(actual: unknown, original: unknown): unknown {
  if (Array.isArray(actual) && Array.isArray(original)) return actual.map((value, index) => fieldsFromOriginal(value, original[index]));
  if (actual === null || original === null || typeof actual !== 'object' || typeof original !== 'object'
    || Array.isArray(actual) || Array.isArray(original)) return actual;
  const current = actual as Record<string, unknown>;
  return Object.fromEntries(Object.entries(original).map(([key, value]) => [key, fieldsFromOriginal(current[key], value)]));
}

function modelNumbers(model: ModelVersion) {
  return {
    capabilityBps: model.capabilityBps, advancedCapabilities: model.advancedCapabilities ?? null, reliabilityBps: model.reliabilityBps,
    behavior: model.behavior ?? null, policy: model.policy ?? null, planner: model.planner ?? null,
    residentMU: model.residentMU, metrics: getAISystemMetrics(model),
  };
}

function completedResult(state: GameState, id: string) {
  const run = state.slices.models.trainingRuns[id];
  assert.equal(run.status, 'complete');
  return {
    completedWeek: run.completedWeek, identity: run.plan!.identity,
    model: modelNumbers(state.slices.models.versions[run.outputModelId]),
    checkpoints: run.checkpointModelIds!.map(checkpoint => modelNumbers(state.slices.models.versions[checkpoint])),
  };
}

function paymentTerms(state: GameState, businessId: string, assuranceId: string) {
  const business = state.slices.products.commercialContracts[businessId];
  const assurance = state.slices.products.assuranceContracts![assuranceId];
  const company = state.slices.company.companies[state.playerCompanyId];
  return {
    week: state.week, cash: company.cashCents, arrears: company.arrearsCents,
    business: { termIndex: business.termIndex, status: business.status, gross: business.lastUsage?.grossCents ?? null,
      credits: business.lifetimeCreditsCents, billed: business.lifetimeBilledCents },
    assurance: { status: assurance.status, termWeeksServed: assurance.termWeeksServed,
      billed: assurance.lifetimeBilledCents, credits: assurance.lifetimeCreditsCents },
  };
}

type PriorRelease = {
  modelId: string; workloadReportId: string; workloadFingerprint: string; model: ReturnType<typeof modelNumbers>;
  activeId: string; projectId: string; projectProof: string; queuedId: string; businessId: string; assureId: string;
  progress: [TrainingRunProgress['now'], TrainingRunProgress['final']];
  activeCurveHash: string; activeStageHash: string; queuedCurveHash: string;
  queuedPreview: Pick<TrainingPreview, 'workCUw' | 'memoryMU' | 'preparationStaff' | 'feeCents' | 'checkpointOverheadWork'
    | 'varianceBps' | 'capabilityRange' | 'reliabilityRange' | 'advancedCapabilityRange' | 'behavior'>;
  payments: ReturnType<typeof paymentTerms>[];
  activeResult: ReturnType<typeof completedResult>;
  queuedResult: ReturnType<typeof completedResult>;
  delegatedResult: ReturnType<typeof completedResult>;
};

test('an actual alpha.7 lab keeps paid evidence, training forecasts, authorizations and existing payments after upgrading', () => {
  // The released alpha.7 engine (c7ed8a4) wrote and continued this browser save. It contains
  // paid ordinary business and assurance, and custom designs already completed, running,
  // delegated and queued. The old release produced the expected numbers without Stage 5.
  const text = readFileSync(join(fixtures, 'training-studio-alpha7-portable.json'), 'utf8');
  const old = JSON.parse(gunzipSync(Buffer.from(JSON.parse(text).snapshot.payload, 'base64')).toString('utf8')).state as GameState;
  const expected = JSON.parse(readFileSync(join(fixtures, 'training-studio-alpha7-expected.json'), 'utf8')) as PriorRelease;
  const loaded = deserializePortableSave(text);
  assert.ok(loaded.ok, loaded.ok ? undefined : loaded.error);
  assert.equal(loaded.migratedFrom, '1.0.0-alpha.7');
  const priorResearch = researchWithoutEmptyLegacyAssistants(old, loaded.state);
  for (const key of Object.keys(old.slices) as (keyof GameState['slices'])[]) {
    const prior = key === 'research' ? priorResearch : old.slices[key];
    assert.deepEqual(fieldsFromOriginal(loaded.state.slices[key], prior), prior, key);
  }
  assert.deepEqual(fieldsFromOriginal(loaded.state.queuedCommands, old.queuedCommands), old.queuedCommands);
  assert.ok(loaded.workspace?.blueprints[0]?.training.modelDesign);
  assert.equal(loaded.workspace.blueprints[0].training.modelDesign.character.charter, null);
  let state = loaded.state;
  const owner = state.playerCompanyId;

  const model = state.slices.models.versions[expected.modelId];
  assert.deepEqual(modelNumbers(model), expected.model);
  assert.equal(model.modelDesign?.studio.characterForecast, null);
  assert.equal(model.studioQuirk, null);
  assert.equal(workloadModelFingerprint(model), expected.workloadFingerprint);
  const report = getPaidWorkloadReport(state, expected.workloadReportId, owner);
  assert.equal(report?.workload.modelFingerprint, expected.workloadFingerprint);
  const project = state.slices.models.developmentPlans![expected.projectId];
  assert.equal(developmentObjectiveProofId(project), expected.projectProof);
  assert.equal(state.slices.company.postedFacts[expected.projectProof], true);
  assert.equal(project.training.modelDesign?.character.version, 1);
  const changed = structuredClone(state);
  changed.slices.models.developmentPlans![project.id].training.modelDesign!.curriculum.schedule = 'late';
  assert.throws(() => assertDevelopmentPlansState(changed), /the authorized objective or design changed/);

  const active = state.slices.models.trainingRuns[expected.activeId];
  assert.ok(active.completedWork > 0 && active.completedWork < active.requiredWork);
  assert.equal(active.plan?.modelDesign?.studio.characterForecast, null);
  const progress = getTrainingRunProgress(state, active.id, CONTENT);
  assert.ok(progress);
  assert.deepEqual([progress.now, progress.final], expected.progress);
  assert.equal(canonicalStateHash(progress.curve), expected.activeCurveHash);
  const stages = getStageForecast(state, owner, { baseModelId: active.baseModelId, packetId: active.packetId,
    packetIds: active.plan!.corpus.packetIds, recipeId: active.recipeId, modelDesign: active.plan!.modelDesign!.spec }, CONTENT);
  assert.ok(stages);
  assert.equal(canonicalStateHash(stages.stages.map(({ startWork, endWork, feeCents, after }) => ({ startWork, endWork, feeCents, after }))), expected.activeStageHash);

  const queued = state.queuedCommands.find(command => command.id === expected.queuedId);
  assert.ok(queued?.payload.kind === 'start_training' && queued.payload.modelDesign);
  assert.equal(queued.payload.modelDesign.character.version, 1);
  const { workCUw, memoryMU, preparationStaff, feeCents, checkpointOverheadWork, varianceBps, capabilityRange, reliabilityRange, advancedCapabilityRange, behavior } =
    getTrainingPreview(state, owner, queued.payload, CONTENT);
  assert.deepEqual({ workCUw, memoryMU, preparationStaff, feeCents, checkpointOverheadWork, varianceBps,
    capabilityRange, reliabilityRange, advancedCapabilityRange, behavior }, expected.queuedPreview);
  assert.equal(canonicalStateHash(getTrainingCurve(state, owner, queued.payload, CONTENT)), expected.queuedCurveHash);

  assert.equal(state.slices.products.commercialContracts[expected.businessId].conductPremium, null);
  const assurance = state.slices.products.assuranceContracts![expected.assureId];
  assert.equal(assurance.characterRequirements, null);
  for (const qualification of assurance.qualifications) assert.deepEqual(qualification.characterAudits, []);
  // Match the original alpha.7 replay with fresh rival choices paused. Previously
  // queued commands and the market still run in both versions.
  const currentRules = withoutExpansionIncidentDraws(createDefaultModules(CONTENT)).map(module => module.id === 'markets'
    ? { ...module, handlers: { ...module.handlers, plan: () => ({}) } } : module);
  // Expansion 1.3 bills owned electricity separately once the upgraded lab reaches Industry: a future weekly bill,
  // checked against the same weeks without it. The alpha.7 oracle is compared without that activation.
  const withoutNewRivalPlans = withoutExpansionIndustryActivation(currentRules);
  assertOnlyOwnedElectricityBillingDiffers(state, withoutNewRivalPlans, currentRules, expected.payments.length - 1);
  assert.deepEqual(paymentTerms(state, expected.businessId, expected.assureId), expected.payments[0]);
  for (const payment of expected.payments.slice(1)) {
    const tick = advanceWeek(state, CONTENT, withoutNewRivalPlans, { recover: false });
    assert.ok(tick.accepted, tick.reason?.message);
    state = tick.state;
    assert.deepEqual(paymentTerms(state, expected.businessId, expected.assureId), payment);
  }
  assert.equal(state.commandReceipts[queued.id]?.status, 'accepted');
  const finished = state.slices.models.developmentPlans![project.id];
  assert.equal(finished.status, 'review');
  const delegatedId = 'training-' + finished.steps.find(step => step.key === 'train')!.commandId;
  const runs = [[active.id, expected.activeResult], ['training-' + queued.id, expected.queuedResult], [delegatedId, expected.delegatedResult]] as const;
  for (const [id, result] of runs) {
    assert.deepEqual(completedResult(state, id), result);
    const run = state.slices.models.trainingRuns[id];
    assert.equal(run.plan?.modelDesign?.studio.characterForecast, null);
    assert.equal(state.slices.models.versions[run.outputModelId].studioQuirk, null);
  }
  assert.deepEqual(validateState(state), []);
  const reloaded = deserializePortableSave(serializePortableSave(state, loaded.workspace, CONTENT));
  assert.ok(reloaded.ok, reloaded.ok ? undefined : reloaded.error);
  for (const [id, result] of runs) assert.deepEqual(completedResult(reloaded.state, id), result);
});
