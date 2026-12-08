import { CHARACTER_STATS } from '../content/training-studio-character';
import { charterServingWorkBps } from '../modules/studio-charter-training';
import { studioModelResidentMU, studioServingWorkBps } from '../modules/studio-curriculum';
import type { GameState, ModelVersion, TrainingRun } from '../contracts/types';
import { RESOURCE_SCALE as U } from '../contracts/types';
import type { CapabilityScores, CorpusEvidence, ModelBehavior, TrainingPlan, TrainingRecipe } from '../contracts/wave2-lab';
import type { TrainingCurriculumChoice } from '../contracts/wave17-curriculum';
import type { StudioReceipt } from '../contracts/training-studio';
import { canonicalEqual } from './canonical';
import { checkedInteger, mulDiv } from './math';
import { DOMAINS, ordinaryTrainingIdentity, packetSources } from '../modules/lab-planner';
import { replayAdmissionIdentity } from '../modules/replay-curriculum';
import { curriculumAdmissionIdentity } from '../modules/training-curriculum';
import { isCoreSkill } from '../modules/studio-teacher';
import { isStudioExperimentId } from '../modules/experimental-models';
import { studioOverTrainingJump } from '../modules/studio-experimental-design';

/* A training plan is the record of what was admitted: the work, targets, ceilings, evidence and
 * fee fixed when the run started. These checks never rebuild a plan from today's recipe, profile,
 * workspace or design tables. They check that every stored number is in bounds and that the
 * plan, its run, its corpus, its admission command and its fee agree with each other.
 *
 * A new stored plan field needs: its contract field (TrainingPlan in src/contracts/wave2-lab.ts),
 * one bound in `assertTrainingPlanBounds` below, and one backfill line in
 * src/core/migrations-alpha3-lab.ts (or the migration step of the version that adds it). */

const check = (condition: unknown, message: string): void => { if (!condition) throw new Error(message); };
const same = (a: unknown, b: unknown): boolean => canonicalEqual(a, b);
export const TRAINING_KINDS: readonly TrainingPlan['kind'][] = ['adaptation', 'foundation', 'behavior', 'calibration', 'distillation', 'planning', 'policy', 'synthetic'];
/** Kinds whose plan sets new capability targets (and may apply a profile). */
export const CAPABILITY_TRAINING_KINDS: readonly TrainingPlan['kind'][] = ['adaptation', 'foundation'];
const MAX_CHECKPOINTS = 100;
const MAX_CORPUS_PACKETS = 32;

function record(value: unknown, label: string): void { check(!!value && typeof value === 'object' && !Array.isArray(value), label + ' must be a record.'); }
function bps(value: number, label = 'Training score'): void { checkedInteger(value); check(value <= 10000, label + ' exceeds 100%.'); }
function count(value: number, label: string): void { checkedInteger(value); check(value >= 0, label + ' is negative.'); }
function identifier(value: unknown, label: string): void { check(typeof value === 'string' && value.length > 0 && value.length <= 200 && !['__proto__', 'prototype', 'constructor'].includes(value), label + ' is invalid.'); }
export function assertScores(value: CapabilityScores, label: string): void { record(value, label); for (const domain of DOMAINS) bps(value[domain], label); }
export function assertBehavior(value: ModelBehavior, label: string): void { record(value, label); bps(value.confidentErrorBps, label); bps(value.falseRefusalBps, label); }

/** Every stored number on a plan, against hard bounds and against the other stored numbers. */
export function assertTrainingPlanBounds(run: TrainingRun, plan: TrainingPlan): void {
  record(plan, 'Frozen training plan');
  check(TRAINING_KINDS.includes(plan.kind) && ['dense', 'sparse'].includes(plan.architecture), 'Training kind or architecture is unknown.');
  identifier(plan.recipeName, 'Training recipe name'); identifier(plan.identity, 'Training identity'); identifier(plan.lineageId, 'Training lineage');
  check(typeof plan.profileApplied === 'boolean', 'Training profile choice is invalid.');
  for (const value of [plan.residentMU, plan.nominalFocusWorkCUw, plan.focusWorkCUw, plan.varianceBps, plan.feeCents, plan.requiredEvidence,
    plan.preparationRequired, plan.checkpointOverheadRequired, run.requiredWork, run.requiredMemory]) count(value, 'Training plan quantity');
  // Memory: the run's workspace holds at least the model it trains.
  check(plan.residentMU > 0 && run.requiredMemory >= plan.residentMU, 'Training workspace is smaller than its saved model.');
  // Work: requiredWork = focus work + replay + curriculum; focus work = nominal work - cleanup saving.
  const cleanup = plan.deduplication;
  if (cleanup !== undefined) {
    record(cleanup, 'Training cleanup saving'); count(cleanup.savedWorkCUw, 'Cleanup saving'); count(cleanup.originalWorkCUw, 'Cleanup work');
    check(Array.isArray(cleanup.sourceIds) && cleanup.sourceIds.length > 0 && new Set(cleanup.sourceIds).size === cleanup.sourceIds.length, 'Training cleanup saving names no distinct sources.');
    bps(cleanup.reductionBps, 'Cleanup reduction');
    check(cleanup.reductionBps > 0 && cleanup.originalWorkCUw === plan.nominalFocusWorkCUw && cleanup.savedWorkCUw < plan.nominalFocusWorkCUw
      && cleanup.savedWorkCUw <= mulDiv(cleanup.originalWorkCUw, cleanup.reductionBps, 10000, 'ceil'), 'Training cleanup saving exceeds its frozen work.');
  }
  check(plan.nominalFocusWorkCUw > 0 && plan.focusWorkCUw > 0 && plan.focusWorkCUw === plan.nominalFocusWorkCUw - (cleanup?.savedWorkCUw ?? 0),
    'Training focus work does not reconcile with its cleanup saving.');
  check(run.requiredWork === plan.focusWorkCUw + (plan.replay?.replayWorkCUw ?? 0) + (plan.curriculum?.replayWorkCUw ?? 0),
    'Training work does not reconcile with its focus, replay and curriculum work.');
  // Targets: profile adjustments stay within the variance fixed at admission.
  bps(plan.varianceBps, 'Profile variance');
  check(plan.profileApplied || plan.modelDesign?.spec.curriculum.schedule === 'efficient' || plan.varianceBps === 0, 'Training without a profile has a profile variance.');
  assertScores(plan.targets, 'Training targets'); assertScores(plan.ceilings, 'Training ceilings'); assertScores(plan.foundationAnchor, 'Training foundation anchor');
  record(plan.savedAdjustments, 'Saved profile adjustments');
  for (const domain of DOMAINS) {
    checkedInteger(plan.savedAdjustments[domain], 'saved adjustment', false);
    check(Math.abs(plan.savedAdjustments[domain]) <= plan.varianceBps, 'Saved profile adjustment exceeds its frozen variance.');
  }
  bps(plan.reliabilityTargetBps, 'Reliability target');
  assertBehavior(plan.behaviorAnchor, 'Behavior anchor'); assertBehavior(plan.behaviorTarget, 'Behavior target');
  // Checkpoints: strictly increasing, ending at 100%, and the overhead adds up.
  check(Array.isArray(plan.checkpoints) && plan.checkpoints.length > 0 && plan.checkpoints.length <= MAX_CHECKPOINTS, 'Checkpoint schedule is invalid.');
  let previous = 0, overhead = 0;
  for (const point of plan.checkpoints) {
    record(point, 'Checkpoint'); checkedInteger(point.atBps); count(point.overheadWork, 'Checkpoint overhead');
    check(point.atBps > previous && point.atBps <= 10000, 'Checkpoints must be strictly increasing within the run.');
    previous = point.atBps; overhead += point.overheadWork;
  }
  check(previous === 10000 && overhead === plan.checkpointOverheadRequired, 'Checkpoint schedule does not end at 100% or its overhead does not add up.');
  check(Array.isArray(plan.methods), 'Training methods must be a list.');
  if (plan.modelDesign) assertStudioReceiptBounds(run, plan.modelDesign.studio);
}

const STUDIO_EFFECT_KEYS = ['computeIntensityBps', 'residentMemoryBps', 'workspaceMemoryBps', 'hardwareServingBps', 'runtimeServingBps', 'evidenceBps', 'setupFeeBps', 'latencyBps'] as const;
const STUDIO_DOMAINS = [...DOMAINS, 'reasoning', 'longContext', 'multimodal'] as const;

function assertStudioExperimentalBounds(studio: StudioReceipt): void {
  const { experimental, transfer, overTraining, retrievalNative } = studio;
  check(Array.isArray(experimental) && new Set(experimental.map(use => use?.researchId)).size === experimental.length,
    'Experimental training choices must be distinct.');
  for (const use of experimental) {
    record(use, 'Experimental training choice');
    check(isStudioExperimentId(use.researchId) && STUDIO_DOMAINS.includes(use.metric) && typeof use.proven === 'boolean',
      'Experimental training choice has an unknown technology, skill or proof.');
    count(use.scaleBps, 'Experimental effect');
    check(use.scaleBps > 0 && use.scaleBps <= 20000, 'Experimental effect is outside its bounds.');
    bps(use.thresholdBps, 'Experimental success threshold');
  }
  if (transfer !== null) {
    record(transfer, 'Training transfer');
    identifier(transfer.sourceModelId, 'Training transfer source'); identifier(transfer.sourceFingerprint, 'Training transfer source fingerprint');
    bps(transfer.anchorShareBps, 'Training transfer skill share'); bps(transfer.charterShareBps, 'Training transfer charter share');
    for (const multiplier of [transfer.workBps, transfer.feeBps]) check(Number.isSafeInteger(multiplier) && multiplier >= 10000 && multiplier <= 20000,
      'Training transfer surcharge is outside its bounds.');
  }
  if (overTraining !== null) {
    record(overTraining, 'Extra training');
    check(STUDIO_DOMAINS.includes(overTraining.skill), 'Extra training chose an unknown skill.');
    bps(overTraining.extraWorkBps, 'Extra training work'); bps(overTraining.jumpChanceBps, 'Extra training chance'); bps(overTraining.jumpBps, 'Extra training gain');
    check(overTraining.extraWorkBps > 0 && overTraining.jumpChanceBps > 0 && overTraining.jumpBps > 0
      && (overTraining.resultBps === null || overTraining.resultBps === 0 || overTraining.resultBps === overTraining.jumpBps), 'Extra training result is outside its bounds.');
  }
  if (retrievalNative !== null) {
    record(retrievalNative, 'Native retrieval');
    for (const value of [retrievalNative.documentCapacityBps, retrievalNative.confidentErrorBps, retrievalNative.storeMemoryMU, retrievalNative.upkeepStaff]) {
      count(value, 'Native retrieval requirement'); check(value > 0, 'Native retrieval has no saved requirement.');
    }
    check(retrievalNative.documentCapacityBps <= 20000 && retrievalNative.confidentErrorBps <= 10000, 'Native retrieval effects are outside their bounds.');
  }
}

/** Largest saved charter: principle count and per-weight percentage any version may have admitted. */
const MAX_SAVED_CHARTER_PRINCIPLES = 64, MAX_SAVED_CHARTER_WEIGHT = 100;
/** The saved structure of charter weights. Which principles exist and the step, minimum and total
 * are admission rules (charterShapeProblem); a rebalanced charter table cannot reject a trained model. */
function savedCharterWeights(weights: unknown): boolean {
  if (!weights || typeof weights !== 'object' || Array.isArray(weights)) return false;
  const entries = Object.entries(weights);
  return entries.length >= 1 && entries.length <= MAX_SAVED_CHARTER_PRINCIPLES
    && entries.every(([id, weight]) => id.length > 0 && id.length <= 160 && Number.isSafeInteger(weight) && weight >= 0 && weight <= MAX_SAVED_CHARTER_WEIGHT)
    && entries.some(([, weight]) => weight > 0);
}

/** Bound frozen character fields without recalculating past scores or research benefits. */
export function assertStudioCharacterBounds(studio: StudioReceipt): void {
  const profile = studio.characterForecast;
  if (profile === null) check(studio.characterRangeBps === null, 'Legacy training invented a character forecast range.');
  else {
    record(profile, 'Training character forecast');
    check(Object.keys(profile).length === CHARACTER_STATS.length, 'Training character forecast has unknown statistics.');
    for (const { id } of CHARACTER_STATS) bps(profile[id], 'Training character statistic');
    bps(studio.characterRangeBps!, 'Training character forecast range');
  }
  const terms = studio.charterTerms;
  for (const charter of [studio.charter, terms?.before ?? null]) {
    if (charter === null) continue;
    record(charter, 'Training charter');
    check(savedCharterWeights(charter.weights), 'Training charter has invalid principles or weights.');
    bps(charter.strengthBps, 'Training charter strength');
    record(charter.evidence, 'Training charter evidence');
    count(charter.evidence.behaviorUnits, 'Training charter reviewed cases');
    bps(charter.evidence.behaviorQualityBps, 'Training charter review quality');
  }
  if (terms === null) check(studio.charter === null, 'Training charter has no frozen behavior and serving terms.');
  else {
    record(terms, 'Training charter terms');
    check(!!terms.before || !!studio.charter || studio.stages.some(stage => stage.kind === 'align'), 'Training charter terms hold no prior or finished charter.');
    const { beforeBehaviorBps, afterBehaviorBps, beforeServingBps, afterServingBps, baseServingWorkBps } = terms;
    count(baseServingWorkBps, 'Serving work before charter');
    check(baseServingWorkBps > 0, 'Training charter has no serving work to modify.');
    for (const rate of [beforeServingBps, afterServingBps, ...[beforeBehaviorBps, afterBehaviorBps].flatMap(behavior => {
      record(behavior, 'Training charter behavior terms');
      return [behavior.confidentErrorBps, behavior.falseRefusalBps, behavior.unsafeComplianceBps];
    })]) check(Number.isSafeInteger(rate) && rate > 0 && rate <= 100000, 'Training charter effect is outside its bounds.');
  }
}

/** The training studio record of a custom plan: composed effects within hard bounds, and a stage
 * table that covers the run's work exactly once, in order, with bounded weights and changes. */
export function assertStudioReceiptBounds(run: TrainingRun, studio: StudioReceipt): void {
  record(studio, 'Training studio record'); check(studio.version === 1, 'Training studio record has an unknown version.');
  record(studio.effects, 'Training studio effects'); record(studio.effects.skillBps, 'Training studio skill effects');
  for (const value of [...STUDIO_EFFECT_KEYS.map(key => studio.effects[key]), ...STUDIO_DOMAINS.map(domain => studio.effects.skillBps[domain])]) {
    checkedInteger(value); check(value > 0 && value <= 100000, 'Training studio effect is outside its bounds.');
  }
  checkedInteger(studio.effects.reliabilityDeltaBps, 'studio reliability effect', false); check(Math.abs(studio.effects.reliabilityDeltaBps) <= 10000, 'Training studio reliability effect is outside its bounds.');
  count(studio.effectiveBudgetCUw, 'Effective training budget');
  // The budget counts toward fit; a large-batch workspace finishes it in less work than the budget.
  record(studio.run, 'Training studio run choices');
  for (const value of [studio.run.profileWorkBps, studio.run.workspaceWorkBps, studio.run.workspaceMemoryBps]) { checkedInteger(value); check(value > 0 && value <= 100000, 'Training studio run multiplier is outside its bounds.'); }
  bps(studio.run.targetBonusBps, 'Profile target bonus'); count(studio.run.requestPriority, 'Work request priority'); check(studio.run.requestPriority <= 100, 'Work request priority is outside its bounds.');
  check(studio.run.branch === null || (typeof studio.run.branch === 'object' && !Array.isArray(studio.run.branch)), 'Training studio branch record is invalid.');
  bps(studio.parentLossBps, 'Adaptation loss share');
  // The backbone's stored limits: a positive weekly cap or none, bounded multipliers, and the window products read.
  const architecture = studio.architecture; record(architecture, 'Training studio backbone record');
  check(architecture.weeklyTrainingCapCUw === null || (Number.isSafeInteger(architecture.weeklyTrainingCapCUw) && architecture.weeklyTrainingCapCUw > 0), 'Training studio weekly cap is invalid.');
  for (const value of [architecture.sessionMemoryBps, architecture.responseTimeBps, architecture.confidentErrorBps, architecture.contextFeatureBonusBps]) {
    checkedInteger(value); check(value > 0 && value <= 100000, 'Training studio backbone value is outside its bounds.');
  }
  check(architecture.contextK === null || (Number.isSafeInteger(architecture.contextK) && architecture.contextK > 0 && architecture.contextK <= 1_000_000), 'Training studio context window is invalid.');
  check(studio.effectiveBudgetCUw > 0, 'Effective training budget must be positive.');
  assertStudioExperimentalBounds(studio);
  assertStudioCharacterBounds(studio);
  if (studio.compression !== null) {
    const terms = studio.compression;
    record(terms, 'Training compression');
    count(terms.uncompressedResidentMU, 'Uncompressed model memory');
    count(terms.uncompressedServingWorkBps, 'Uncompressed serving work');
    for (const multiplier of [terms.startMemoryBps, terms.startServingBps, terms.endMemoryBps, terms.endServingBps]) bps(multiplier, 'Compression multiplier');
    check(terms.uncompressedResidentMU > 0 && terms.uncompressedServingWorkBps > 0 && terms.endMemoryBps > 0 && terms.endServingBps > 0
      && terms.endMemoryBps <= terms.startMemoryBps && terms.endServingBps <= terms.startServingBps, 'Training compression terms are outside their bounds.');
    const plan = run.plan;
    if (plan?.modelDesign) check(plan.residentMU === studioModelResidentMU(plan.residentMU, studio, run.requiredWork)
      && (studio.charterTerms?.baseServingWorkBps ?? plan.modelDesign.servingWorkBps) === studioServingWorkBps(terms), 'Training compression differs from the saved model requirements.');
  }
  if (studio.charterTerms && run.plan?.modelDesign) check(run.plan.modelDesign.servingWorkBps === charterServingWorkBps(studio.charterTerms.baseServingWorkBps, studio.charterTerms.afterServingBps),
    'Training charter serving work differs from its frozen terms.');
  check(Array.isArray(studio.stages) && studio.stages.length >= 1 && studio.stages.length <= 4, 'Training stage table is invalid.');
  let start = 0;
  for (const stage of studio.stages) {
    record(stage, 'Training stage'); record(stage.targetDeltaBps, 'Training stage target change');
    for (const value of [stage.startWork, stage.endWork]) count(value, 'Training stage work');
    check(stage.startWork === start && stage.endWork > stage.startWork, 'Training stages must cover the run in order without gaps.');
    for (const value of [stage.shareBps, stage.learnWeightBps, stage.kBps, stage.strengthBps]) bps(value, 'Training stage value');
    check(stage.shareBps > 0 && stage.learnWeightBps > 0, 'Training stage has no share or learning weight.');
    checkedInteger(stage.evidenceBps); check(stage.evidenceBps >= 10000 && stage.evidenceBps <= 20000, 'Training stage evidence need is outside its bounds.');
    for (const value of [stage.reliabilityDeltaBps, ...STUDIO_DOMAINS.map(domain => stage.targetDeltaBps[domain])]) {
      checkedInteger(value, 'stage change', false); check(Math.abs(value) <= 10000, 'Training stage change is outside its bounds.');
    }
    record(stage.behaviorBps, 'Training stage behavior change');
    for (const value of [stage.behaviorBps.confidentErrorBps, stage.behaviorBps.falseRefusalBps, stage.behaviorBps.unsafeComplianceBps]) { checkedInteger(value); check(value > 0 && value <= 100000, 'Training stage behavior change is outside its bounds.'); }
    start = stage.endWork;
  }
  check(start === run.requiredWork, 'Training stages do not end at the run\'s work.');
}

/** A saved corpus never claims more than the owned prepared packets it names: its sources are
 * theirs, its units, relevant units and quality no more than theirs, and its rights exactly the
 * rights all of them grant. The corpus is not re-measured from the packets. */
export function assertFrozenCorpus(state: Readonly<GameState>, companyId: string, corpus: CorpusEvidence, label: string, maxPackets = MAX_CORPUS_PACKETS): void {
  record(corpus, label);
  check(Array.isArray(corpus.packetIds) && corpus.packetIds.length > 0 && corpus.packetIds.length <= maxPackets && new Set(corpus.packetIds).size === corpus.packetIds.length,
    label + ' needs distinct packets.');
  check(Array.isArray(corpus.sourceIds) && corpus.sourceIds.length > 0 && corpus.sourceIds.length <= 10000 && new Set(corpus.sourceIds).size === corpus.sourceIds.length,
    label + ' needs distinct sources.');
  identifier(corpus.fingerprint, label + ' fingerprint');
  const sources = new Set<string>(); let readyUnits = 0, bestQuality = 0;
  const rights = { hosted: true, weights: true, feedback: true }, relevant = { conversation: 0, documents: 0, coding: 0, tools: 0 };
  for (const packetId of corpus.packetIds) {
    const packet = state.slices.data.packets[packetId];
    check(packet && (packet.companyId ?? state.playerCompanyId) === companyId && packet.prepared, label + ' has unprepared or foreign evidence.');
    for (const source of packetSources(packet)) sources.add(source);
    readyUnits += packet.readyUnits; bestQuality = Math.max(bestQuality, packet.qualityBps);
    for (const domain of DOMAINS) relevant[domain] += mulDiv(packet.readyUnits * U, packet.coverageBps[domain], 10000);
    rights.hosted &&= packet.rights.hosted; rights.weights &&= packet.rights.weights; rights.feedback &&= packet.rights.feedback;
  }
  check(corpus.sourceIds.every(source => sources.has(source)), label + ' names a source its packets do not hold.');
  for (const value of [corpus.distinctUnits, corpus.broadUnits, corpus.behaviorUnits]) count(value, label + ' units');
  check(corpus.distinctUnits <= readyUnits && corpus.broadUnits <= corpus.distinctUnits && corpus.behaviorUnits <= corpus.distinctUnits, label + ' claims more units than its packets hold.');
  record(corpus.relevantUnits, label + ' relevant units'); record(corpus.qualityBps, label + ' quality');
  for (const domain of DOMAINS) {
    count(corpus.relevantUnits[domain], label + ' relevant units'); bps(corpus.qualityBps[domain], label + ' quality');
    check(corpus.relevantUnits[domain] <= relevant[domain] && corpus.qualityBps[domain] <= bestQuality, label + ' claims more relevant evidence or quality than its packets hold.');
  }
  bps(corpus.behaviorQualityBps, label + ' behavior quality');
  record(corpus.rights, label + ' rights');
  check(corpus.rights.hosted === rights.hosted && corpus.rights.weights === rights.weights && corpus.rights.feedback === rights.feedback,
    label + ' rights differ from the rights its packets grant.');
}

/** The identity an ordinary plan was admitted under, computed only from the plan's own stored
 * fields (kind, family, profile tier, architecture, teacher, and the stored corpus, replay and
 * curriculum fingerprints), never from today's recipe table or a re-measured corpus. It ties the
 * stored identity to the choices that made it, so a choice such as the independent-rights
 * marker cannot be edited after admission without changing the identity. */
export function storedOrdinaryTrainingIdentity(state: Readonly<GameState>, run: TrainingRun, plan: TrainingPlan): { ordinary: string; identity: string } {
  const recipe = { id: run.recipeId, kind: plan.kind, family: plan.family } as TrainingRecipe;
  const ordinary = ordinaryTrainingIdentity(state, run.companyId, { baseModelId: run.baseModelId, packetId: run.packetId,
    profile: plan.profileApplied ? plan.profile : undefined, architecture: plan.architecture,
    ...(plan.teacher && isCoreSkill(plan.teacher.domain) ? { teacherModelId: plan.teacher.modelId, teacherDomain: plan.teacher.domain } : {}) }, recipe, plan.corpus, plan.foundationRights);
  if (plan.replay) return { ordinary, identity: replayAdmissionIdentity(ordinary, plan.replay, plan.replay.corpus) };
  if (plan.curriculum) return { ordinary, identity: curriculumAdmissionIdentity(ordinary, { shareBps: plan.curriculum.shareBps,
    tracks: plan.curriculum.tracks.map(track => ({ domain: track.domain, packetIds: track.corpus.packetIds })) as TrainingCurriculumChoice['tracks'] },
  plan.curriculum.tracks.map(track => track.corpus) as [CorpusEvidence, CorpusEvidence]) };
  return { ordinary, identity: ordinary };
}

/** The run's setup fee is the one its plan stored: posted exactly when the fee is positive, and
 * equal to the ledger line while the ledger still holds it. With `requireAdmission`, the run is
 * also the run of one accepted `start_training` command at its start week. */
export function assertTrainingAdmissionAndFee(state: Readonly<GameState>, run: TrainingRun, plan: TrainingPlan, requireAdmission: boolean): void {
  const admission = state.commandReceipts[run.id.slice('training-'.length)];
  if (requireAdmission) check(run.id.startsWith('training-') && admission?.status === 'accepted' && admission.week === run.startedWeek,
    'Training has no accepted admission at its saved boundary.');
  const factId = run.id + ':setup';
  check(!!state.slices.company.postedFacts[factId] === plan.feeCents > 0, 'Training setup fee was not posted, or was posted for a plan with no fee.');
  const fee = state.slices.company.ledger.find(fact => fact.id === factId);
  if (fee) check(fee.companyId === run.companyId && fee.sourceId === run.id && fee.week === run.startedWeek && fee.amountCents === plan.feeCents
    && fee.kind === 'expense', 'Training setup fee differs from its saved plan.');
}

/** A model trained by a run never scores above what its plan could reach: the plan's ceilings,
 * or a score the run started from (anchor, continued parent, replay baseline). */
export function assertTrainedModelBounds(model: ModelVersion, run: TrainingRun, plan: TrainingPlan, work: number): void {
  assertScores(model.capabilityBps, 'Model capability'); bps(model.reliabilityBps, 'Model reliability');
  if (model.behavior) assertBehavior(model.behavior, 'Model behavior');
  for (const domain of DOMAINS) {
    const ceiling = Math.min(10000, plan.ceilings[domain] + studioOverTrainingJump(plan.modelDesign?.studio, domain, work));
    const reachable = Math.max(ceiling, run.anchorScores[domain], plan.parentScores?.capabilityBps[domain] ?? 0,
      plan.replay?.domain === domain ? plan.replay.baselineScoreBps : 0,
      ...(plan.curriculum?.tracks ?? []).filter(track => track.domain === domain).map(track => track.baselineScoreBps));
    check(model.capabilityBps[domain] <= reachable, 'Model capability exceeds its frozen plan ceiling.');
  }
  check(model.family === plan.family && model.architecture === plan.architecture && model.residentMU === studioModelResidentMU(plan.residentMU, plan.modelDesign?.studio, work)
    && model.parentModelId === run.baseModelId, 'Model has a different design from its frozen plan.');
  check(same(model.foundationAnchor, plan.foundationAnchor), 'Model lost its lineage anchor.');
}
