import type { GameContent, GameState, ModelVersion, TrainingRun } from '../contracts/types';
import { isActiveLabJob } from '../contracts/wave1';
import { RESOURCE_SCALE as U } from '../contracts/types';
import type { ModelDesignSpec } from '../contracts/model-design';
import type { TrainingPlan } from '../contracts/wave2-lab';
import { isCustomTrainingRecipe } from '../modules/model-design-training';
import { DESIGN_DOMAINS, MODEL_DESIGN_FAMILIES } from '../modules/model-design';
import type { EraDesignReceipt } from '../contracts/research-eras';
import { assertStudioTeacher } from './studio-teacher-validation';
import { studioModelExperimentForOutput } from '../modules/studio-model-lineage';
import { ordinaryCharterDesignAt, studioFoundationBehavior, studioTrainedDesignAt } from '../modules/studio-charter-training';
import { withBackboneConfidentErrors } from '../modules/studio-architecture';
import { inheritStudioCharter } from '../modules/studio-character';
import { studioFoundationAnchor } from '../modules/studio-experimental-design';
import { studioCheckpoints, topWeightedSkill } from '../modules/studio-curriculum';
import { BASE_BEHAVIOR, DOMAINS } from '../modules/lab-planner';
import { hasResearch } from '../modules/research';
import { canonicalEqual } from './canonical';
import { checkedInteger, mulDiv } from './math';
import { assertFrozenCorpus, assertStudioCharacterBounds, assertTrainingAdmissionAndFee, assertTrainingPlanBounds } from './training-plan-validation';

const check = (condition: unknown, message: string): void => { if (!condition) throw new Error(message); };
const isRecord = (value: unknown): value is Record<string, unknown> => !!value && typeof value === 'object' && !Array.isArray(value);
const int = (value: unknown, minimum: number, maximum: number) => typeof value === 'number' && Number.isSafeInteger(value) && value >= minimum && value <= maximum;
/** Largest saved design numbers any version may have admitted; generous structural bounds. */
const MAX_DESIGN_MILLIONS = 1_000_000_000, MAX_DESIGN_BUDGET_CUW = 1_000_000 * U;

/** The structure of a saved design. Which layer, head, context, stage, charter, slot and pass
 * options may be chosen is an admission rule (modelDesignShapeRejection): it ran when the run was
 * accepted and is not run again, so a rebalanced option list cannot reject a saved run. */
function savedDesignShape(spec: ModelDesignSpec | undefined): boolean {
  if (!isRecord(spec)) return false;
  const keys = ['architecture', 'character', 'computeBudgetCUw', 'curriculum', 'dataMix', 'family', 'mode', 'name', 'parameterMillions', 'run', 'sparsityBps',
    ...(Object.hasOwn(spec, 'customization') ? ['customization'] : []), ...(Object.hasOwn(spec, 'system') ? ['system'] : [])];
  const dataMix = spec.dataMix as unknown;
  return Object.keys(spec).sort().join() === keys.sort().join() && typeof spec.name === 'string' && spec.name.trim().length > 0 && spec.name.length <= 160
    && ['foundation', 'adaptation'].includes(spec.mode) && Object.hasOwn(MODEL_DESIGN_FAMILIES, spec.family)
    && int(spec.parameterMillions, 1, MAX_DESIGN_MILLIONS) && int(spec.sparsityBps, 0, 10_000) && int(spec.computeBudgetCUw, 1, MAX_DESIGN_BUDGET_CUW)
    && isRecord(dataMix) && Object.keys(dataMix).sort().join() === [...DESIGN_DOMAINS].sort().join() && Object.values(dataMix).every(value => int(value, 0, 10_000))
    && Object.values(dataMix).some(value => (value as number) > 0)
    && isRecord(spec.architecture) && isRecord(spec.character) && isRecord(spec.run) && isRecord(spec.curriculum)
    && Array.isArray(spec.curriculum.stages) && spec.curriculum.stages.length > 0 && spec.curriculum.stages.every(isRecord)
    && (spec.customization === undefined || isRecord(spec.customization)) && (spec.system === undefined || isRecord(spec.system));
}
/** A saved era receipt holds the effects that were in force at admission; today's era tables are not consulted. */
function savedEraReceipt(era: EraDesignReceipt | undefined): boolean {
  if (era === undefined) return true;
  return isRecord(era) && era.version === 1 && Array.isArray(era.researchIds) && era.researchIds.every(id => typeof id === 'string' && id.length > 0 && id.length <= 160)
    && new Set(era.researchIds).size === era.researchIds.length
    && Object.entries(era).every(([key, value]) => key === 'version' || key === 'researchIds' || int(value, -1_000_000, 1_000_000));
}
const same = (a: unknown, b: unknown): boolean => canonicalEqual(a, b);
function rootModel(state: GameState, model: ModelVersion): ModelVersion {
  let current = model; const seen = new Set<string>();
  while (current.parentModelId && !seen.has(current.id)) { seen.add(current.id); const parent = state.slices.models.versions[current.parentModelId]; if (!parent) break; current = parent; }
  return current;
}

/** A custom design run keeps the plan, work, fee and targets computed for it at admission. The
 * design forecast and its research and evidence gates are admission rules; they are not re-run
 * against a saved run. The plan is checked for shape, bounds and agreement with its base model,
 * its corpus, its admission command and its posted fee. */
export function assertCustomTrainingRun(state: GameState, run: TrainingRun, content: GameContent, identities: Set<string>): void {
  const plan = run.plan, spec = plan?.modelDesign?.spec;
  check(plan && spec && isCustomTrainingRecipe(run.recipeId) && savedDesignShape(spec), 'Custom training needs a valid immutable model design.');
  check(plan!.inheritedCharter === null, 'Custom training recorded an ordinary charter inheritance.');
  assertTrainingPlanBounds(run, plan!);
  check(plan!.foundationRights === undefined || (plan!.kind === 'foundation' && plan!.foundationRights === 'independent'), 'Only a new foundation can start an independent rights lineage.');
  const base = state.slices.models.versions[run.baseModelId], foundation = spec!.mode === 'foundation';
  check(base && base.companyId === run.companyId && state.slices.data.packets[run.packetId]?.companyId === run.companyId, 'Custom training has no base model or primary evidence of its own.');
  check(run.recipeId === `custom-model-${spec!.mode}` && plan!.kind === spec!.mode && plan!.family === spec!.family && plan!.profile === spec!.run.profile
    && plan!.profileApplied === (spec!.run.profile !== 'balanced') && plan!.deduplication === undefined && plan!.replay === undefined && plan!.curriculum === undefined && plan!.adapter === undefined
    && plan!.synthetic === undefined && plan!.policy === undefined && plan!.workspace === undefined,
  'Custom training changed its design mode or added an ordinary training method.');
  assertStudioPlan(state, run, spec!, plan!);
  assertStudioTeacher(state, run, content);
  check(plan!.recipeName === spec!.name.trim() && same(plan!.ceilings, plan!.modelDesign!.ceilings) && plan!.requiredEvidence === plan!.modelDesign!.requiredEvidence
    && DOMAINS.every(domain => plan!.targets[domain] <= plan!.ceilings[domain]), 'Custom model targets exceed the ceilings of their saved design.');
  for (const method of plan!.methods) check(typeof method === 'string' && hasResearch(state, run.companyId, method), 'Custom training applied unavailable research.');
  assertFrozenCorpus(state, run.companyId, plan!.corpus, 'Custom training corpus');
  check(plan!.corpus.packetIds.includes(run.packetId) && plan!.corpus.rights.hosted, 'Custom training corpus has no primary evidence or hosted rights.');
  check(run.evidence.companyId === run.companyId && same(run.evidence.sourceIds, plan!.corpus.sourceIds) && run.evidence.readyUnits === plan!.corpus.distinctUnits
    && run.evidence.rawUnits === plan!.corpus.distinctUnits && same(run.evidence.rights, plan!.corpus.rights), 'Custom training changed its paid evidence.');
  const root = rootModel(state, base);
  // A new foundation starts from the untrained behavior with its saved backbone's confident errors.
  check(same(plan!.behaviorAnchor, root.behavior ?? BASE_BEHAVIOR) && same(plan!.behaviorTarget, foundation
    ? studioFoundationBehavior(plan!.modelDesign!.studio, withBackboneConfidentErrors(BASE_BEHAVIOR, plan!.modelDesign!.studio.architecture.confidentErrorBps)) : base.behavior ?? BASE_BEHAVIOR),
    'Custom training changed its behavior anchor.');
  if (!foundation) {
    check(same(plan!.foundationAnchor, base.foundationAnchor ?? root.capabilityBps), 'Custom training compounded a previous gain into its saved anchor.');
    check(same(plan!.parentScores, { capabilityBps: base.capabilityBps, reliabilityBps: base.reliabilityBps }) && run.anchorReliabilityBps === base.reliabilityBps,
      'Custom adaptation changed its parent scores.');
    check(same(plan!.inheritedPolicy ?? null, base.policy ?? null) && (same(plan!.planner ?? null, base.planner ?? null) || !base.planner && !!plan!.modelDesign!.studio.characterForecast), 'Custom adaptation changed its inherited policy or planner.');
  } else {
    check(plan!.parentScores === undefined && plan!.inheritedPolicy === undefined && (plan!.planner === undefined || !!plan!.modelDesign!.studio.characterForecast), 'A custom foundation retained earlier gains.');
    checkedInteger(run.anchorReliabilityBps); check(run.anchorReliabilityBps <= 10000, 'Custom reliability anchor exceeds 100%.');
  }
  check(same(run.anchorScores, plan!.foundationAnchor), 'Custom training changed its saved anchor.');
  check(plan!.lineageId === (foundation ? 'foundation-' + plan!.identity : (base.trainingRunId ? state.slices.models.trainingRuns[base.trainingRunId]?.plan?.lineageId ?? root.id : base.id)),
    'Custom training lineage anchor changed.');
  // The identity and the era receipt were computed at admission and are stored. They are not
  // computed again: their inputs include today's studio defaults and era effects, which a
  // rebalance may change. The identity stays unique below, so a design still cannot be rerolled.
  const receipt = plan!.modelDesign!;
  check(savedEraReceipt(receipt.era), 'Custom design changed its admitted era technologies or exceeded the earned family limit.');
  check(plan!.advanced && typeof plan!.identity === 'string' && plan!.identity.startsWith('custom-design-') && plan!.identity.length <= 160,
    'Custom model targets, architecture, evidence or research changed after admission.');
  checkedInteger(receipt.researchLevel); checkedInteger(receipt.frontierRating); checkedInteger(receipt.servingWorkBps); checkedInteger(receipt.requiredEvidence);
  check(receipt.researchLevel >= 0 && receipt.servingWorkBps > 0 && receipt.requiredEvidence > 0, 'Custom design receipt is outside its bounds.');
  if (run.status !== 'cancelled') {
    check(!identities.has(plan!.identity), 'An identical custom design was repeated to reroll its outcome.'); identities.add(plan!.identity);
  }
  assertTrainingAdmissionAndFee(state, run, plan!, true);
  check(plan!.feeCents > 0, 'Custom design setup fee was not posted.');
  const prep = run.preparationCompleted ?? 0; checkedInteger(prep);
  check(prep <= plan!.preparationRequired && (prep === plan!.preparationRequired || run.completedWork === 0), 'Custom training began before architecture preparation finished.');
  check(run.completedWork <= run.requiredWork, 'Custom training progress exceeds its frozen requirement.');
  const overheadDone = run.checkpointOverheadCompleted ?? 0; checkedInteger(overheadDone);
  check(overheadDone <= plan!.checkpointOverheadRequired, 'Custom training invented checkpoint work.');
  const checkpointIds = run.checkpointModelIds ?? [];
  check(new Set(checkpointIds).size === checkpointIds.length && checkpointIds.every(id => state.slices.models.versions[id]?.trainingRunId === run.id), 'Custom training checkpoint identity is invalid.');
  for (const point of plan!.checkpoints) {
    const work = mulDiv(run.requiredWork, point.atBps, 10000, 'ceil');
    const id = point.atBps === 10000 ? run.outputModelId : 'checkpoint-' + run.id + (point.atBps === 5000 ? '' : '-' + point.atBps);
    const model = state.slices.models.versions[id];
    if (!model) continue;
    const expected = studioTrainedDesignAt(plan!.modelDesign!, work);
    if (model.modelDesign) assertStudioCharacterBounds(model.modelDesign.studio);
    const saved = (point.atBps < 10000 || !!expected.studio.overTraining?.resultBps) && expected.studio.characterForecast && model.modelDesign ? {
      ...model.modelDesign, studio: { ...model.modelDesign.studio, characterForecast: expected.studio.characterForecast, characterRangeBps: expected.studio.characterRangeBps },
    } : model.modelDesign;
    check(work <= run.completedWork && same(saved, expected), 'Custom checkpoint changed its engineering design or earned work.');
    if (expected.studio.characterForecast) check(!!model.modelDesign!.studio.characterForecast, 'Custom checkpoint lost its character forecast.');
  }
  if (run.status === 'complete') check(prep === plan!.preparationRequired && run.completedWork === run.requiredWork, 'Completed custom training skipped architecture work.');
}
/** The training studio parts of a custom plan agree with its saved design: the stage table holds
 * the design's stages, the checkpoints follow its schedule, and the plan's targets are the stage
 * changes added to a score within 0-100. Checked against the saved design only. */
function assertStudioPlan(state: GameState, run: TrainingRun, spec: ModelDesignSpec, plan: TrainingPlan): void {
  const studio = plan.modelDesign!.studio, { stages, charter, charterTerms, characterForecast, transfer, overTraining } = studio, runReceipt = studio.run;
  const priorStudio = spec.mode === 'adaptation' ? state.slices.models.versions[run.baseModelId]?.modelDesign?.studio : undefined;
  const source = transfer ? state.slices.models.versions[transfer.sourceModelId] : undefined;
  const sourceCharter = source?.modelDesign?.studio.charter;
  const transferredCharter = transfer && sourceCharter ? inheritStudioCharter(sourceCharter, transfer.charterShareBps) : null;
  const priorCharter = priorStudio?.charter ?? transferredCharter;
  check(!!transfer === !!spec.architecture.transferFromModelId && !!studio.retrievalNative === spec.architecture.retrievalNative && !!overTraining === spec.run.overTraining,
    'Custom training changed its experimental design choices.');
  if (transfer) {
    check(spec.mode === 'foundation' && plan.foundationRights === undefined && transfer.sourceModelId === spec.architecture.transferFromModelId
      && source?.companyId === run.companyId && !source.runtimeVariant && source.identityFingerprint === transfer.sourceFingerprint
      && (source.modelDesign?.spec.architecture.backbone ?? 'transformer') !== spec.architecture.backbone, 'Custom training changed its transfer source.');
    check(same(plan.foundationAnchor, studioFoundationAnchor(transfer, source)), 'Transferred foundation skills disagree with the saved transfer.');
  }
  if (overTraining) check(overTraining.skill === topWeightedSkill(spec.dataMix)
    && (run.status === 'complete' ? overTraining.resultBps === 0 || overTraining.resultBps === overTraining.jumpBps : overTraining.resultBps === null),
  'Extra training changed its saved top skill or resolved before completion.');
  const inheritedUses = priorStudio?.experimental ?? source?.modelDesign?.studio.experimental ?? [];
  const expectedUses = new Set(inheritedUses.map(use => use.researchId));
  if (spec.architecture.backbone === 'neuro-symbolic') expectedUses.add('T5');
  if (spec.architecture.retrievalNative) expectedUses.add('T16');
  check(studio.experimental.length === expectedUses.size && studio.experimental.every(use => expectedUses.has(use.researchId)),
    'Custom training lost its experimental design dependencies.');
  if (spec.architecture.backbone === 'neuro-symbolic') check(spec.dataMix.tools > 0 && plan.corpus.relevantUnits.tools > 0,
    'Neuro-symbolic training was admitted without prepared tools evidence.');
  const align = stages.some(stage => stage.kind === 'align');
  check((spec.character.version === 2) === !!characterForecast, 'Custom training forecast differs from its saved character design version.');
  if (spec.character.version === 1) check(charter === null && charterTerms === null, 'Legacy custom training invented a charter.');
  else {
    check(same(charterTerms?.before ?? null, priorCharter), 'Custom training changed the charter it started with.');
    if (charterTerms) {
      const neutralBehavior = { confidentErrorBps: 10000, falseRefusalBps: 10000, unsafeComplianceBps: 10000 };
      if (!transferredCharter) check(same(charterTerms.beforeBehaviorBps, priorStudio?.charterTerms?.afterBehaviorBps ?? neutralBehavior)
        && charterTerms.beforeServingBps === (priorStudio?.charterTerms?.afterServingBps ?? 10000),
      'Custom training changed its starting charter effects.');
      if (!charter) check(same(charterTerms.afterBehaviorBps, neutralBehavior) && charterTerms.afterServingBps === 10000,
        'Custom training retained effects without a charter.');
    }
    if (spec.character.charter) check(align && charter && same(charter.weights, spec.character.charter)
      && charter.evidence.behaviorUnits === plan.corpus.behaviorUnits && charter.evidence.behaviorQualityBps === plan.corpus.behaviorQualityBps,
    'Custom training changed the charter it trained or its reviewed evidence.');
    else if (transferredCharter) check(same(charter, transferredCharter) && charterTerms
      && same(charterTerms.beforeBehaviorBps, charterTerms.afterBehaviorBps) && charterTerms.beforeServingBps === charterTerms.afterServingBps,
    'Transferred charter differs from its frozen source and share.');
    else if (priorCharter && !align) check(charter && same(charter.weights, priorCharter.weights)
      && same(charter.evidence, priorCharter.evidence) && charter.strengthBps <= priorCharter.strengthBps, 'Custom training changed the charter it inherited.');
    else check(charter === null, 'Custom training invented a charter without choosing one.');
    if (plan.planner) check(Number.isSafeInteger(plan.planner.baselineRepeatBps) && Number.isSafeInteger(plan.planner.currentRepeatBps)
      && plan.planner.currentRepeatBps >= 0 && plan.planner.currentRepeatBps <= plan.planner.baselineRepeatBps && plan.planner.baselineRepeatBps <= 10000,
    'Custom training planner is outside its bounds.');
  }
  check(stages.length === spec.curriculum.stages.length && stages.every((stage, index) => same({ kind: stage.kind, shareBps: stage.shareBps, focus: stage.focus, strengthBps: stage.strengthBps, teacherModelId: stage.teacherModelId },
    spec.curriculum.stages[index])), 'Custom training stages differ from its saved design.');
  const efficient = spec.curriculum.schedule === 'efficient';
  check(plan.modelDesign!.studio.effectiveBudgetCUw <= spec.computeBudgetCUw * (efficient ? 2 : 1), 'Custom training counts more compute toward fit than its budget allows.');
  const compression = plan.modelDesign!.studio.compression;
  const inherited = spec.mode === 'adaptation' ? state.slices.models.versions[run.baseModelId]?.modelDesign?.studio.compression : null;
  const compresses = stages.some(stage => stage.kind === 'compress');
  check(!!compression === (compresses || !!inherited), 'Custom training compression differs from its design or starting model.');
  if (compression) {
    check(compression.startMemoryBps === (inherited?.endMemoryBps ?? 10000) && compression.startServingBps === (inherited?.endServingBps ?? 10000),
      'Custom training lost its starting compression.');
    if (!compresses) check(compression.startMemoryBps === compression.endMemoryBps && compression.startServingBps === compression.endServingBps, 'Training without compression changed its inherited compression.');
  }
  let cumulative = 0;
  for (const [index, stage] of stages.entries()) {
    cumulative += stage.shareBps;
    check(stage.endWork === mulDiv(run.requiredWork, cumulative, 10000, 'ceil'), 'Custom training stage boundary differs from its saved share.');
    if (stage.kind === 'reinforce') {
      check(plan.corpus.behaviorUnits > 0 && (spec.dataMix.tools > 0 && plan.corpus.relevantUnits.tools > 0
        || spec.dataMix.reasoning > 0 && (plan.advanced?.corpus.relevantUnits.reasoning ?? 0) > 0), 'Reinforce was admitted without task examples and reviewed behavior evidence.');
    }
    if (stage.kind !== 'reinforce' || spec.system?.kind === 'adaptive' && spec.system.verifier === 'independent' || stages.some(item => item.kind === 'red-team'))
      check(stage.behaviorBps.confidentErrorBps === 10000, 'Custom training added a confident-error penalty without unchecked Reinforce.');
    else check(stage.behaviorBps.confidentErrorBps >= 10000, 'Unchecked Reinforce lowered confident errors.');
    if (stage.kind !== 'specialise') check(stage.evidenceBps === 10000, 'Only a specialize stage changes the evidence a skill needs.');
    check(index > 0 || (stage.kind === 'broad' && stage.reliabilityDeltaBps === 0 && Object.values(stage.targetDeltaBps).every(value => value === 0)), 'Broad training changes no finished target.');
  }
  const total = (domain: keyof typeof stages[number]['targetDeltaBps']) => stages.reduce((sum, stage) => sum + stage.targetDeltaBps[domain], 0);
  for (const domain of DOMAINS) check(plan.targets[domain] - total(domain) >= 0 && plan.targets[domain] - total(domain) <= 10000, 'Custom training stage changes exceed its targets.');
  check(plan.reliabilityTargetBps - stages.reduce((sum, stage) => sum + stage.reliabilityDeltaBps, 0) >= 0, 'Custom training stage changes exceed its reliability target.');
  const staged = spec.run.checkpoints === 'stage-ends' && stages.length > 1, every10 = spec.run.checkpoints === 'every-10';
  const expected = every10 ? Array.from({ length: 10 }, (_, index) => (index + 1) * 1000)
    : staged ? stages.map((_, index) => stages.slice(0, index + 1).reduce((sum, stage) => sum + stage.shareBps, 0)) : [5000, 10000];
  check(same(plan.checkpoints.map(point => point.atBps), expected), 'Custom training checkpoints differ from its saved schedule.');
  // Only stage-end checkpoints after the first, before the end, and 10% checkpoints other than 50%
  // and 100%, carry a bounded overhead.
  check(plan.checkpoints.every((point, index) => point.overheadWork <= U && (point.overheadWork === 0 || (staged && index > 0 && point.atBps < 10000)
    || (every10 && point.atBps !== 5000 && point.atBps !== 10000))), 'Custom training checkpoint overhead is outside its schedule.');
  const era = plan.modelDesign!.era;
  if (era) {
    const baseCheckpoints = studioCheckpoints(spec.run.checkpoints, spec.curriculum.stages);
    check(plan.checkpoints.every((point, index) => point.overheadWork === mulDiv(baseCheckpoints[index].overheadWork, era.checkpointOverheadBps, 10000)),
      'Custom training changed the saved era checkpoint cost.');
  }
  // The backbone record names the window the design saved, when it names one.
  const architecture = plan.modelDesign!.studio.architecture;
  check(architecture.contextK === null || architecture.contextK === spec.architecture.contextK, 'Custom training context window differs from its saved design.');
  // Run layer: the work is the budget times the saved profile and workspace multipliers; a balanced
  // profile has no target bonus or variance; a rushed run is still granted after serving and deployments.
  let requiredWork = mulDiv(mulDiv(spec.computeBudgetCUw, runReceipt.profileWorkBps, 10000, 'ceil'), runReceipt.workspaceWorkBps, 10000, 'ceil');
  if (transfer) requiredWork = mulDiv(requiredWork, transfer.workBps, 10000, 'ceil');
  if (overTraining) requiredWork = mulDiv(requiredWork, 10000 + overTraining.extraWorkBps, 10000, 'ceil');
  check(run.requiredWork === requiredWork,
    'Custom training work differs from its budget and saved run choices.');
  if (spec.run.profile === 'balanced') check(runReceipt.profileWorkBps === 10000 && runReceipt.targetBonusBps === 0 && (efficient || plan.varianceBps === 0), 'A balanced custom run gained a profile change.');
  if (spec.run.workspace === 'standard') check(runReceipt.workspaceWorkBps === 10000 && runReceipt.workspaceMemoryBps === 10000, 'A standard workspace changed work or memory.');
  if (spec.run.priority === 'rush') check(runReceipt.requestPriority > 10, 'A rushed run went ahead of serving or deployments.');
  else check(runReceipt.requestPriority >= 30, 'A run at normal priority went ahead of evaluations or data preparation.');
  if (spec.run.priority === 'rush' && isActiveLabJob(run.status))
    check(Object.values(state.slices.models.trainingRuns).filter(other => other.companyId === run.companyId && isActiveLabJob(other.status) && other.plan?.modelDesign?.spec.run.priority === 'rush').length <= 1,
      'More than one unfinished run of a company is rushed.');
  // A branch continues a saved checkpoint of a custom run of the same company, on that run's datasets,
  // and pays its saved share of the full setup fee.
  const branch = runReceipt.branch;
  check(!!branch === spec.run.branch, 'Custom training branch record differs from its saved design.');
  if (branch) {
    const checkpoint = state.slices.models.versions[branch.checkpointModelId], source = checkpoint?.trainingRunId ? state.slices.models.trainingRuns[checkpoint.trainingRunId] : undefined;
    check(spec.mode === 'adaptation' && run.baseModelId === branch.checkpointModelId && checkpoint && source?.plan?.modelDesign && source.companyId === run.companyId
      && checkpoint.id !== source.outputModelId && same([...source.plan.corpus.packetIds].sort(), [...plan.corpus.packetIds].sort()), 'A branch does not continue a saved checkpoint of its own run on the same datasets.');
    for (const value of [branch.remainingShareBps, branch.feeShareBps, branch.fullFeeCents]) checkedInteger(value);
    check(branch.remainingShareBps > 0 && branch.remainingShareBps < 10000 && branch.feeShareBps >= branch.remainingShareBps && branch.feeShareBps <= 10000
      && plan.feeCents === mulDiv(branch.fullFeeCents, branch.feeShareBps, 10000, 'nearest'), 'A branch fee differs from its saved share of the full fee.');
  }
}
export function assertModelDesignInheritance(state: GameState): void {
  for (const model of Object.values(state.slices.models.versions)) {
    if (studioModelExperimentForOutput(state, model.id)?.status === 'complete') continue;
    if (model.family === 'edge' || model.family === 'frontier') check(model.modelDesign && (model.trainingRunId || model.runtimeVariant), 'Edge and frontier models require a paid researched design.');
    const parent = model.runtimeVariant ? state.slices.models.versions[model.runtimeVariant.sourceModelId] : model.parentModelId ? state.slices.models.versions[model.parentModelId] : undefined;
    const run = model.trainingRunId ? state.slices.models.trainingRuns[model.trainingRunId] : undefined;
    // Versions from a custom run are checked against their own checkpoint in assertCustomTrainingRun.
    if (run?.plan?.modelDesign && !model.runtimeVariant) continue;
    const expected = model.runtimeVariant || (run && run.plan?.kind !== 'foundation' && run.plan?.kind !== 'distillation') ? parent?.modelDesign : undefined;
    if (expected && run?.plan?.inheritedCharter && !model.runtimeVariant) {
      const point = run.plan.checkpoints.find(checkpoint => model.id === (checkpoint.atBps === 10000 ? run.outputModelId
        : 'checkpoint-' + run.id + (checkpoint.atBps === 5000 ? '' : '-' + checkpoint.atBps)));
      const studio = model.modelDesign?.studio;
      check(point && studio?.characterForecast, 'Ordinary charter continuation has no saved checkpoint or character.');
      assertStudioCharacterBounds(studio!);
      const receipt = ordinaryCharterDesignAt(expected, run.plan.inheritedCharter, mulDiv(run.requiredWork, point!.atBps, 10000, 'ceil'), run.requiredWork);
      receipt.studio.characterForecast = studio!.characterForecast;
      receipt.studio.characterRangeBps = studio!.characterRangeBps;
      check(same(model.modelDesign, receipt), 'Ordinary charter continuation changed its frozen design or charter.');
    } else check(same(model.modelDesign ?? null, expected ?? null), 'Model engineering choices differ from its paid design or parent.');
  }
}
