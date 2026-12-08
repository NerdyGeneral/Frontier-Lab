import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { gunzipSync } from 'node:zlib';
import { CONTENT } from '../src/content/catalog';
import type { GameState, ModelVersion, PlannedCommand } from '../src/contracts/types';
import { canonicalStateHash } from '../src/core/canonical';
import { advanceWeek, validateState } from '../src/core/engine';
import { createDefaultModules } from '../src/core/foundation-modules';
import { getAISystemMetrics } from '../src/modules/ai-systems';
import { developmentObjectiveProofId } from '../src/modules/development-projects';
import { getTrainingPreview, type TrainingPreview } from '../src/modules/lab-planner';
import { getMeasuredCharacterAudit } from '../src/modules/studio-character-test';
import { getTrueCharacterProfile } from '../src/modules/studio-quirks';
import { getStageForecast, getTrainingCurve, getTrainingRunProgress, type TrainingRunProgress } from '../src/modules/training-insights';
import { getPaidWorkloadReport, workloadModelFingerprint } from '../src/modules/workload-evaluation';
import { deserializePortableSave, serializePortableSave } from '../src/persistence/portable-save';
import { assertOnlyOwnedElectricityBillingDiffers, researchWithoutEmptyLegacyAssistants, withoutExpansionIncidentDraws, withoutExpansionIndustryActivation } from './fixtures/research-assistant-preservation';

const fixtures = join(__dirname, 'fixtures');

/** Compare every value in the prior save while allowing the migration to add fields. */
function originalFields(current: unknown, original: unknown): unknown {
  if (Array.isArray(current) && Array.isArray(original)) {
    return current.map((value, index) => originalFields(value, original[index]));
  }
  if (current === null || original === null || typeof current !== 'object' || typeof original !== 'object'
    || Array.isArray(current) || Array.isArray(original)) return current;
  const record = current as Record<string, unknown>;
  return Object.fromEntries(Object.entries(original).map(([key, oldValue]) => [key, originalFields(record[key], oldValue)]));
}

function modelNumbers(model: ModelVersion) {
  const studio = model.modelDesign?.studio;
  return {
    identityFingerprint: model.identityFingerprint, capabilityBps: model.capabilityBps,
    advancedCapabilities: model.advancedCapabilities ?? null, reliabilityBps: model.reliabilityBps, behavior: model.behavior ?? null,
    policy: model.policy ?? null, planner: model.planner ?? null, residentMU: model.residentMU, metrics: getAISystemMetrics(model),
    charter: studio?.charter ?? null, charterTerms: studio?.charterTerms ?? null, characterForecast: studio?.characterForecast ?? null,
    characterRangeBps: studio?.characterRangeBps ?? null, quirk: model.studioQuirk ?? null, trueCharacter: getTrueCharacterProfile(model),
  };
}

function completedResult(state: GameState, id: string) {
  const run = state.slices.models.trainingRuns[id];
  assert.equal(run.status, 'complete');
  return {
    completedWeek: run.completedWeek, identity: run.plan!.identity,
    model: canonicalStateHash(modelNumbers(state.slices.models.versions[run.outputModelId])),
    checkpoints: run.checkpointModelIds!.map(checkpoint => canonicalStateHash(modelNumbers(state.slices.models.versions[checkpoint]))),
  };
}

function paidTerms(state: GameState, businessId: string, assuranceId: string) {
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

interface PriorRelease {
  modelId: string; workloadReportId: string; workloadFingerprint: string; model: ReturnType<typeof modelNumbers>;
  activeId: string; projectId: string; projectProof: string; queuedId: string; businessId: string; assuranceId: string;
  probeId: string; probeReportId: string; probeEvidenceHash: string;
  conductPrice: number; assuranceTerms: NonNullable<GameState['slices']['products']['assuranceContracts']>[string]['characterRequirements'];
  activePreview: [TrainingRunProgress['now'], TrainingRunProgress['final']];
  activeCurveHash: string; activeStageHash: string; queuedCurveHash: string;
  queuedPreview: Pick<TrainingPreview, 'workCUw' | 'memoryMU' | 'preparationStaff' | 'feeCents' | 'checkpointOverheadWork'
    | 'varianceBps' | 'capabilityRange' | 'reliabilityRange' | 'advancedCapabilityRange' | 'behavior'>;
  payments: ReturnType<typeof paidTerms>[];
  activeResult: ReturnType<typeof completedResult>;
  queuedResult: ReturnType<typeof completedResult>;
  delegatedResult: ReturnType<typeof completedResult>;
}

test('an actual alpha.8 lab keeps charters, quirks, paid contracts and unfinished work when upgraded', () => {
  // The released alpha.8 engine (5e76526) continued the earned Sentinel browser fixture through
  // ordinary commands and wrote this portable save and the results of its next weeks.
  const text = readFileSync(join(fixtures, 'training-studio-alpha8-portable.json'), 'utf8');
  const envelope = JSON.parse(text);
  const original = JSON.parse(gunzipSync(Buffer.from(envelope.snapshot.payload, 'base64')).toString('utf8')).state as GameState;
  const expected = JSON.parse(readFileSync(join(fixtures, 'training-studio-alpha8-expected.json'), 'utf8')) as PriorRelease;
  const loaded = deserializePortableSave(text);
  assert.ok(loaded.ok, loaded.ok ? undefined : loaded.error);
  assert.equal(loaded.migratedFrom, '1.0.0-alpha.8');
  const blueprint = loaded.workspace?.blueprints[0];
  assert.ok(blueprint?.training.modelDesign?.character.charter);
  assert.deepEqual(originalFields(loaded.workspace, envelope.workspace), envelope.workspace);
  let state = loaded.state;
  const priorResearch = researchWithoutEmptyLegacyAssistants(original, state);
  for (const key of Object.keys(original.slices) as (keyof GameState['slices'])[]) {
    const prior = key === 'research' ? priorResearch : original.slices[key];
    assert.deepEqual(originalFields(state.slices[key], prior), prior, key);
  }
  assert.deepEqual(originalFields(state.queuedCommands, original.queuedCommands), original.queuedCommands);

  const owner = state.playerCompanyId;
  const model = state.slices.models.versions[expected.modelId];
  assert.ok(model.modelDesign?.studio.charter && model.studioQuirk?.reveal);
  assert.deepEqual(modelNumbers(model), expected.model);
  assert.ok(getMeasuredCharacterAudit(state, model.id));
  assert.equal(workloadModelFingerprint(model), expected.workloadFingerprint);
  assert.equal(getPaidWorkloadReport(state, expected.workloadReportId, owner)?.workload.modelFingerprint, expected.workloadFingerprint);
  const project = state.slices.models.developmentPlans![expected.projectId];
  assert.equal(developmentObjectiveProofId(project), expected.projectProof);
  assert.equal(state.slices.company.postedFacts[expected.projectProof], true);

  const active = state.slices.models.trainingRuns[expected.activeId];
  assert.ok(active.completedWork > 0 && active.completedWork < active.requiredWork);
  const progress = getTrainingRunProgress(state, active.id, CONTENT);
  assert.ok(progress);
  assert.deepEqual([progress.now, progress.final], expected.activePreview);
  assert.equal(canonicalStateHash(progress.curve), expected.activeCurveHash);
  const staged = getStageForecast(state, owner, { baseModelId: active.baseModelId, packetId: active.packetId,
    packetIds: active.plan!.corpus.packetIds, recipeId: active.recipeId, modelDesign: active.plan!.modelDesign!.spec }, CONTENT);
  assert.ok(staged);
  assert.equal(canonicalStateHash(staged.stages.map(({ startWork, endWork, feeCents, after }) => ({
    startWork, endWork, feeCents, skills: after.skills, reliabilityBps: after.reliabilityBps, behavior: after.behavior, unsafeComplianceBps: after.unsafeComplianceBps,
  }))), expected.activeStageHash);
  const queued = state.queuedCommands.find(command => command.id === expected.queuedId);
  assert.ok(queued?.payload.kind === 'start_training' && queued.payload.modelDesign);
  const { workCUw, memoryMU, preparationStaff, feeCents, checkpointOverheadWork, varianceBps, capabilityRange, reliabilityRange, advancedCapabilityRange, behavior } =
    getTrainingPreview(state, owner, queued.payload, CONTENT);
  assert.deepEqual({ workCUw, memoryMU, preparationStaff, feeCents, checkpointOverheadWork, varianceBps,
    capabilityRange, reliabilityRange, advancedCapabilityRange, behavior }, expected.queuedPreview);
  assert.equal(canonicalStateHash(getTrainingCurve(state, owner, queued.payload, CONTENT)), expected.queuedCurveHash);

  const business = state.slices.products.commercialContracts[expected.businessId];
  assert.ok(business.conductPremium);
  assert.equal(business.weeklyPriceCents, expected.conductPrice);
  assert.ok(expected.assuranceTerms);
  assert.deepEqual(state.slices.products.assuranceContracts![expected.assuranceId].characterRequirements, expected.assuranceTerms);
  assert.deepEqual(paidTerms(state, expected.businessId, expected.assuranceId), expected.payments[0]);
  // The same alpha.8 build recorded these rival choices while writing the cash oracle.
  // Replay them through normal command admission alongside the saved Studio work.
  const rivalPlans = JSON.parse(readFileSync(join(fixtures, 'training-studio-alpha8-rival-plans.json'), 'utf8')) as Partial<Record<number, PlannedCommand[]>>;
  const currentRules = withoutExpansionIncidentDraws(createDefaultModules(CONTENT)).map(module => module.id === 'markets'
    ? { ...module, handlers: { ...module.handlers, plan: (snapshot: Readonly<GameState>) => ({ commands: rivalPlans[snapshot.week] ?? [] }) } } : module);
  // Expansion 1.3 bills owned electricity separately once the upgraded lab reaches Industry: a future weekly bill,
  // checked against the same weeks without it. The alpha.8 oracle is compared without that activation.
  const historicalModules = withoutExpansionIndustryActivation(currentRules);
  assertOnlyOwnedElectricityBillingDiffers(state, historicalModules, currentRules, expected.payments.length - 1);
  for (const payment of expected.payments.slice(1)) {
    const tick = advanceWeek(state, CONTENT, historicalModules, { recover: false });
    assert.ok(tick.accepted, tick.reason?.message);
    state = tick.state;
    assert.deepEqual(paidTerms(state, expected.businessId, expected.assuranceId), payment);
  }
  assert.equal(state.commandReceipts[queued.id]?.status, 'accepted');
  assert.equal(state.slices.models.evaluationRuns[expected.probeId].reportId, expected.probeReportId);
  assert.equal(canonicalStateHash(state.slices.models.characterTests[expected.probeId]), expected.probeEvidenceHash);
  const finished = state.slices.models.developmentPlans![project.id];
  assert.equal(finished.status, 'review');
  const delegatedId = 'training-' + finished.steps.find(step => step.key === 'train')!.commandId;
  const runs = [[active.id, expected.activeResult], ['training-' + queued.id, expected.queuedResult], [delegatedId, expected.delegatedResult]] as const;
  for (const [id, result] of runs) assert.deepEqual(completedResult(state, id), result);
  assert.deepEqual(validateState(state), []);
  const reloaded = deserializePortableSave(serializePortableSave(state, loaded.workspace!, CONTENT));
  assert.ok(reloaded.ok, reloaded.ok ? undefined : reloaded.error);
  for (const [id, result] of runs) assert.deepEqual(completedResult(reloaded.state, id), result);
});
