import { AGENT_CHARACTER_RULES } from '../content/training-studio-character-consequences';
import { characterForecast, characterRangeBps } from './studio-character';
import { RESOURCE_SCALE as U } from '../contracts/types';
import type { GameContent, GameState, ModelVersion, Rejection, TrainingRun } from '../contracts/types';
import type { CapabilityScores, TrainingPlan, TrainingRecipe } from '../contracts/wave2-lab';
import type { ModelDesignReceipt, ModelDesignSpec } from '../contracts/model-design';
import { CUSTOM_MODEL_RECIPES } from '../contracts/model-design';
import type { PlannedTraining, TrainingOptions } from './lab-planner';
import { BASE_BEHAVIOR, DOMAINS, expectedTrainingOutcome, getCorpusEvidence, lineageId, packetOwnedBy } from './lab-planner';
import { createAdvancedTrainingReceipt } from './advanced-skills';
import { getAISystemForecastModel, getModelDesignForecast, getModelDesignForBase, modelDesignRejection, modelDesignShapeRejection, studioResearchIds } from './model-design';
import { getCompatibleComputePools, poolWorkMemoryMU } from './compute-pools';
import { modelExecutionHints } from './model-runtime';
import { canonicalEqual, canonicalStateHash } from '../core/canonical';
import { mulDiv } from '../core/math';
import { buildCustomizationBehaviorTraining, isDefaultModelCustomization } from './model-customization';
import { architectureIdentity, isNeutralStudioArchitecture, withBackboneConfidentErrors } from './studio-architecture';
import { stageKind, studioCheckpoints } from './studio-curriculum';
import { branchRejection, studioProfileDraw } from './studio-run';
import { policyEvidenceFromPackets } from './policy-training';
import { DEFAULT_STUDIO_CURRICULUM, DEFAULT_STUDIO_RUN, LEGACY_CAUTION_BPS, RED_TEAM_RULES, REINFORCE_RULES } from '../content/training-studio-curriculum';
import { createDistillationTeacher, isCoreSkill, studioCompressionTeacher } from './studio-teacher';
import { LEARNING_SCHEDULES } from '../content/training-studio-schedule';
import { runProfile } from '../content/training-studio-run';
import { studioFoundationAnchor, type StudioPrototypeOutlook } from './studio-experimental-design';
import { studioExperimentUse } from './experimental-models';
import { studioFoundationBehavior } from './studio-charter-training';

function rootModel(state: Readonly<GameState>, model: ModelVersion): ModelVersion {
  let current = model; const seen = new Set<string>();
  while (current.parentModelId && !seen.has(current.id)) {
    seen.add(current.id); const parent = state.slices.models.versions[current.parentModelId];
    if (!parent || parent.companyId !== model.companyId) break; current = parent;
  }
  return current;
}
/** The anti-reroll identity of a custom design run: its engineering choices (name and default
 * customization left out, data mix reduced), the research level and focus frozen at admission,
 * and its corpus fingerprints. Admission and saved-run validation share it. */
export function customDesignIdentity(state: Readonly<GameState>, companyId: string, base: ModelVersion, spec: ModelDesignSpec, independentFoundation: boolean,
  researchLevel: number, researchFocus: ModelDesignReceipt['researchFocus'], corpusFingerprint: string, advancedCorpusFingerprint: string,
  era?: ModelDesignReceipt['era']): string {
  const { name: _name, architecture, curriculum, character, run, ...engineeringChoices } = structuredClone(spec);
  if (engineeringChoices.customization && isDefaultModelCustomization(engineeringChoices.customization)) delete engineeringChoices.customization;
  // Studio choices join the identity only where they differ from what the design meant before the
  // studio, so every identity admitted before it is unchanged. The workspace, priority and a branch
  // change time and fee, not the result, so they stay out: the same plan cannot be run twice.
  const stages = curriculum.stages.map(({ teacherModelId, ...stage }) => teacherModelId === null ? stage : { ...stage, teacherModelId });
  const studio = {
    ...(!isNeutralStudioArchitecture(architecture, spec.customization) ? { architecture: architectureIdentity(architecture) } : {}),
    ...(!canonicalEqual(curriculum.stages, DEFAULT_STUDIO_CURRICULUM.stages) ? { stages } : {}),
    ...(curriculum.schedule !== 'even' ? { learningSchedule: curriculum.schedule } : {}),
    ...(character.cautionBps !== LEGACY_CAUTION_BPS[spec.customization?.behavior ?? 'balanced'] ? { cautionBps: character.cautionBps } : {}),
    ...(character.charter ? { charter: character.charter } : {}),
    ...(run.checkpoints !== DEFAULT_STUDIO_RUN.checkpoints ? { checkpoints: run.checkpoints } : {}),
    ...(run.profile && run.profile !== DEFAULT_STUDIO_RUN.profile ? { profile: run.profile } : {}),
    ...(run.overTraining ? { overTraining: true } : {}),
  };
  const gcd = (a: number, b: number): number => b ? gcd(b, a % b) : a;
  const divisor = Object.values(spec.dataMix).reduce((a, b) => gcd(a, b), 0) || 1;
  engineeringChoices.dataMix = Object.fromEntries(Object.entries(spec.dataMix).map(([key, value]) => [key, value / divisor])) as typeof spec.dataMix;
  return 'custom-design-' + canonicalStateHash({ companyId, lineage: spec.mode === 'foundation' ? spec.family : lineageId(state, base),
    ...(independentFoundation ? { foundationRights: 'independent' } : {}),
    spec: engineeringChoices, ...(Object.keys(studio).length ? { studio } : {}), researchLevel, ...(researchFocus ? { researchFocus } : {}),
    ...(era ? { era: eraIdentity(era) } : {}), corpus: corpusFingerprint, advancedCorpus: advancedCorpusFingerprint });
}
/** A receipt without parameter scale research hashes as it did before the scale cost existed. */
function eraIdentity(era: NonNullable<ModelDesignReceipt['era']>) {
  const { scaleCostBps, ...rest } = era;
  return scaleCostBps === 10_000 ? rest : era;
}
export function buildCustomTrainingPlan(state: Readonly<GameState>, companyId: string, options: TrainingOptions, content: GameContent, atWeek = state.week,
  foundationRights: TrainingPlan['foundationRights'] | null = 'independent', outlook: StudioPrototypeOutlook = 'actual'): PlannedTraining {
  const base = state.slices.models.versions[options.baseModelId] ?? content.seedModel;
  const spec = structuredClone(modelDesignShapeRejection(options.modelDesign) ? getModelDesignForBase(base) : options.modelDesign!);
  const packetIds = options.packetIds?.length ? options.packetIds : [options.packetId];
  const forecast = getModelDesignForecast(state, companyId, options.baseModelId, packetIds, spec, atWeek, content, outlook);
  const corpus = getCorpusEvidence(state, companyId, packetIds), foundation = spec.mode === 'foundation';
  const independentFoundation = foundation && foundationRights === 'independent' && !forecast.studio.transfer;
  const root = rootModel(state, base);
  const customization = forecast.customization ? structuredClone(forecast.customization) : undefined;
  // The backbone changes the lineage's confident errors: a new foundation starts there, and the
  // caution dial moves from there. An adaptation inherits it from its starting model.
  const confidentErrorBps = forecast.studio.architecture.confidentErrorBps;
  const foundationBehavior = studioFoundationBehavior(forecast.studio, withBackboneConfidentErrors(BASE_BEHAVIOR, confidentErrorBps));
  const entering = forecast.studio.charterTerms?.beforeBehaviorBps;
  if (customization) {
    const initial = foundation ? foundationBehavior : base.behavior ?? BASE_BEHAVIOR;
    const anchor = withBackboneConfidentErrors(foundation ? BASE_BEHAVIOR : root.behavior ?? BASE_BEHAVIOR, confidentErrorBps);
    // Caution is root-relative, but its earned curve starts in the entering charter's
    // behavior. The charter stage then moves from that multiplier to the new one.
    if (entering) {
      anchor.confidentErrorBps = mulDiv(anchor.confidentErrorBps, entering.confidentErrorBps, 10000, 'nearest');
      anchor.falseRefusalBps = mulDiv(anchor.falseRefusalBps, entering.falseRefusalBps, 10000, 'nearest');
    }
    const behaviorTraining = buildCustomizationBehaviorTraining(customization.choices, anchor,
      initial, !foundation && base.policy ? initial.falseRefusalBps : 0, spec.character.cautionBps);
    if (behaviorTraining) customization.behaviorTraining = behaviorTraining;
  }
  const receipt: ModelDesignReceipt = { spec, researchLevel: forecast.researchLevel, frontierRating: forecast.frontierRating,
    ...(forecast.researchFocus ? { researchFocus: forecast.researchFocus } : {}),
    ...(customization ? { customization } : {}),
    ...(forecast.system ? { system: structuredClone(forecast.system) } : {}),
    ...(forecast.era ? { era: structuredClone(forecast.era) } : {}),
    servingWorkBps: forecast.servingWorkBps, requiredEvidence: forecast.requiredEvidence,
    ceilings: forecast.ceilings, advancedCeilings: forecast.advancedCeilings, studio: structuredClone(forecast.studio) };
  const checkpoints = studioCheckpoints(spec.run.checkpoints, spec.curriculum.stages).map(point => ({
    ...point, overheadWork: mulDiv(point.overheadWork, receipt.era?.checkpointOverheadBps ?? 10_000, 10_000),
  }));
  const advanced = createAdvancedTrainingReceipt(state, base.id, corpus.packetIds, forecast.advancedTargets, forecast.advancedCeilings, forecast.requiredEvidence, foundation);
  const identity = customDesignIdentity(state, companyId, base, spec, independentFoundation, forecast.researchLevel, forecast.researchFocus, corpus.fingerprint, advanced.corpus.fingerprint, receipt.era);
  // The risk profile's result is fixed by the plan's result: the identity with the checkpoint
  // schedule left at its default, so changing only when versions are saved cannot re-roll it.
  const profile = runProfile(spec.run.profile), varianceBps = profile.varianceBps + LEARNING_SCHEDULES[spec.curriculum.schedule].extraVarianceBps;
  const resultIdentity = spec.run.checkpoints === DEFAULT_STUDIO_RUN.checkpoints ? identity
    : customDesignIdentity(state, companyId, base, { ...spec, run: { ...spec.run, checkpoints: DEFAULT_STUDIO_RUN.checkpoints } }, independentFoundation, forecast.researchLevel, forecast.researchFocus, corpus.fingerprint, advanced.corpus.fingerprint, receipt.era);
  const savedAdjustments = Object.fromEntries(DOMAINS.map(domain => [domain, studioProfileDraw(state.seed, resultIdentity, domain, varianceBps)])) as CapabilityScores;
  const transfer = receipt.studio.transfer;
  const foundationAnchor: CapabilityScores = foundation ? studioFoundationAnchor(transfer, transfer ? state.slices.models.versions[transfer.sourceModelId] : undefined)
    : structuredClone(base.foundationAnchor ?? root.capabilityBps);
  const { teacher } = studioCompressionTeacher(state, companyId, spec, content, atWeek);
  const plan: TrainingPlan = {
    modelDesign: receipt, advanced, inheritedCharter: null,
    ...(teacher ? { teacher: createDistillationTeacher(state, teacher.model, teacher.domain,
      isCoreSkill(teacher.domain) ? foundationAnchor[teacher.domain] : advanced.anchors[teacher.domain], content) } : {}),
    ...(independentFoundation ? { foundationRights: 'independent' as const } : {}),
    recipeName: spec.name.trim(), kind: spec.mode, profile: spec.run.profile, profileApplied: spec.run.profile !== DEFAULT_STUDIO_RUN.profile,
    family: spec.family, architecture: spec.sparsityBps || spec.system?.kind === 'experts' ? 'sparse' : 'dense', residentMU: forecast.residentMU,
    lineageId: foundation ? 'foundation-' + identity : (lineageId(state, base) ?? base.id), identity, corpus,
    targets: forecast.targets, ceilings: forecast.ceilings, savedAdjustments,
    requiredEvidence: forecast.requiredEvidence, reliabilityTargetBps: forecast.reliabilityTargetBps,
    behaviorAnchor: structuredClone(root.behavior ?? BASE_BEHAVIOR),
    behaviorTarget: structuredClone(foundation ? foundationBehavior : (base.behavior ?? BASE_BEHAVIOR)),
    preparationRequired: forecast.preparationStaff, checkpointOverheadRequired: checkpoints.reduce((sum, point) => sum + point.overheadWork, 0), checkpoints,
    methods: [...(customization?.researchIds ?? []), ...(forecast.system?.researchIds ?? []), ...studioResearchIds(spec)], foundationAnchor,
    ...(!foundation ? { parentScores: { capabilityBps: structuredClone(base.capabilityBps), reliabilityBps: base.reliabilityBps }, learnsFromParent: true as const } : {}),
    ...(!foundation && base.policy ? { inheritedPolicy: structuredClone(base.policy) } : {}),
    ...(!foundation && base.planner ? { planner: structuredClone(base.planner) } : {}),
    nominalFocusWorkCUw: forecast.workCUw, focusWorkCUw: forecast.workCUw, varianceBps, feeCents: forecast.feeCents,
  };
  const selected = state.slices.data.packets[options.packetId] ?? content.starterData;
  const evidence = { ...structuredClone(selected), companyId, name: corpus.packetIds.length > 1 ? 'Custom design training corpus' : selected.name,
    rawUnits: corpus.distinctUnits, readyUnits: corpus.distinctUnits, prepared: true,
    sourceIds: corpus.sourceIds, behaviorUnits: corpus.behaviorUnits, broadUnits: corpus.broadUnits,
    qualityBps: corpus.behaviorQualityBps || Math.max(...Object.values(corpus.qualityBps)), rights: corpus.rights,
    coverageBps: Object.fromEntries(DOMAINS.map(domain => [domain, corpus.distinctUnits ? Math.min(10000, mulDiv(corpus.relevantUnits[domain], 10000, corpus.distinctUnits * U)) : 0])) as CapabilityScores,
  };
  delete evidence.deduplication; delete evidence.feedback; delete evidence.policy; delete evidence.synthetic; delete evidence.advancedCoverageBps;
  if (corpus.packetIds.length > 1) delete evidence.operationalLog;
  const recipe: TrainingRecipe = { id: `custom-model-${spec.mode}`, name: spec.name.trim(), kind: spec.mode,
    ...(foundation ? { family: spec.family } : {}), workCUw: forecast.workCUw, feeCents: forecast.feeCents,
    preparationStaff: forecast.preparationStaff, targets: forecast.targets, relevantUnits: forecast.requiredEvidence / U,
    minimumBroadUnits: 0, reliabilityTargetBps: forecast.reliabilityTargetBps, description: 'A model calculated from your engineering choices.' };
  const planned = { plan, recipe, requiredWork: forecast.workCUw, requiredMemory: forecast.requiredMemory,
    anchorScores: structuredClone(foundationAnchor), anchorReliabilityBps: foundation ? 7000 : base.reliabilityBps, evidence };
  if (spec.character.version === 2 || receipt.studio.experimental.length) {
    const projection: TrainingRun = { id: 'character-forecast', companyId, baseModelId: base.id, packetId: options.packetId,
      outputModelId: 'character-forecast', recipeId: recipe.id, startedWeek: atWeek, requiredWork: planned.requiredWork,
      requiredMemory: planned.requiredMemory, anchorScores: planned.anchorScores, anchorReliabilityBps: planned.anchorReliabilityBps,
      evidence: planned.evidence, completedWork: 0, physicalWork: 0, status: 'running', checkpointWork: 0,
      checkpointModelId: null, lastProgress: 0, lastBottleneck: '',
      plan: { ...plan, savedAdjustments: { conversation: 0, documents: 0, coding: 0, tools: 0 } } };
    const outcome = expectedTrainingOutcome(projection, planned.requiredWork, content);
    if (spec.character.version === 2) {
      const profile = characterForecast({ ...getAISystemForecastModel(spec, forecast, outcome), ...outcome },
        { charter: receipt.studio.charter, stages: receipt.studio.stages, completedWork: planned.requiredWork, backbone: spec.architecture.backbone,
          backboneScaleBps: receipt.studio.experimental.find(use => use.researchId === 'T5')?.scaleBps });
      receipt.studio.characterForecast = profile;
      receipt.studio.characterRangeBps = characterRangeBps(profile);
      const rule = AGENT_CHARACTER_RULES.planner;
      if (!plan.planner && profile.strategy > rule.strategyThresholdBps) {
        const repeat = 10000 - mulDiv(profile.strategy - rule.strategyThresholdBps, 1, rule.divisor);
        plan.planner = { baselineRepeatBps: repeat, currentRepeatBps: repeat };
      }
    }
    if (outlook === 'nominal') for (const use of receipt.studio.experimental) {
      if (use.thresholdBps > 0 || use.researchId === 'T12') continue;
      const score = use.metric === 'reasoning' ? outcome.advancedCapabilities?.reasoning ?? 0 : outcome.capabilityBps.documents;
      use.thresholdBps = studioExperimentUse(state, companyId, use.researchId, score, atWeek)?.thresholdBps ?? 0;
    }
    if (outlook !== 'nominal' && receipt.studio.experimental.some(use => use.thresholdBps === 0 && use.researchId !== 'T12')) {
      const baseline = buildCustomTrainingPlan(state, companyId, options, content, atWeek, foundationRights, 'nominal').plan.modelDesign!.studio.experimental;
      for (const use of receipt.studio.experimental) {
        if (use.thresholdBps === 0) use.thresholdBps = baseline.find(entry => entry.researchId === use.researchId)?.thresholdBps ?? 0;
      }
    }
  }
  return planned;
}

/** Admission and saved-run validation share the same evidence requirements. */
export function customSystemEvidenceRejection(spec: NonNullable<TrainingOptions['modelDesign']>, plan: TrainingPlan): Rejection | undefined {
  const relevant = { ...plan.corpus.relevantUnits, ...plan.advanced!.corpus.relevantUnits };
  const supported = (domain: keyof typeof relevant) => spec.dataMix[domain] > 0 && relevant[domain] > 0;
  if (spec.architecture.backbone === 'neuro-symbolic' && !supported('tools'))
    return { code: 'NOT_READY', message: 'Neuro-symbolic training needs a positive tool-use weight and prepared tool examples.' };
  const system = spec.system; if (!system) return;
  if (system.kind === 'experts' && !supported(system.specialization))
    return { code: 'NOT_READY', message: 'Give the expert specialty a positive data weight and matching prepared examples before training its expert bank.' };
  if (system.kind === 'stateful' && !supported('documents') && !supported('longContext'))
    return { code: 'NOT_READY', message: 'Stateful training needs a positive document or long-context weight and matching prepared evidence.' };
  if (system.kind === 'adaptive' && !supported('reasoning'))
    return { code: 'NOT_READY', message: 'Adaptive reasoning needs a positive reasoning weight and prepared reasoning examples.' };
  if (system.kind === 'adaptive' && system.verifier === 'independent' && (plan.corpus.behaviorUnits < 100 || !supported('tools')))
    return { code: 'NOT_READY', message: 'Train the independent checker with at least 100 reviewed behavior cases plus a positive tool-use weight and prepared tool examples.' };
}

/** Reinforce needs prepared examples of the tasks that it rewards. */
export function customReinforceEvidenceRejection(spec: ModelDesignSpec, plan: TrainingPlan): Rejection | undefined {
  if (!spec.curriculum.stages.some(stage => stage.kind === 'reinforce')) return;
  const { tools, reasoning } = spec.dataMix;
  if (plan.corpus.behaviorUnits < REINFORCE_RULES.requiredBehaviorUnits
    || !(tools > 0 && plan.corpus.relevantUnits.tools > 0 || reasoning > 0 && (plan.advanced?.corpus.relevantUnits.reasoning ?? 0) > 0)) {
    return { code: 'NOT_READY', message: `Reinforce needs a positive reasoning or tool-use weight with prepared examples, plus ${REINFORCE_RULES.requiredBehaviorUnits} reviewed behavior cases.` };
  }
}

export function validateCustomTrainingOptions(state: Readonly<GameState>, companyId: string, options: TrainingOptions, content: GameContent, commandId?: string): Rejection | undefined {
  const spec = options.modelDesign;
  const shape = modelDesignShapeRejection(spec); if (shape) return shape;
  if (options.recipeId !== `custom-model-${spec!.mode}`) return { code: 'INVALID_COMMAND', message: 'The custom model design and its training mode must match.' };
  if (options.profile !== undefined || options.workspace !== undefined || options.replay !== undefined || options.curriculum !== undefined
    || options.asAdapter || options.automatedCheckpoints || options.teacherModelId !== undefined || options.teacherDomain !== undefined
    || options.continueFromParent !== undefined || options.architecture !== undefined) return { code: 'INVALID_COMMAND', message: 'The custom design already sets architecture, compute and skill balance. Use the design controls for this run.' };
  const invalid = modelDesignRejection(state, companyId, options.baseModelId, spec!, state.week, content); if (invalid) return invalid;
  const ids = options.packetIds?.length ? options.packetIds : [options.packetId];
  if (!ids.includes(options.packetId) || new Set(ids).size !== ids.length || ids.length > 32) return { code: 'INVALID_COMMAND', message: 'Choose up to 32 distinct datasets including the primary dataset.' };
  if (ids.some(id => { const p = state.slices.data.packets[id]; return !p || !p.prepared || !p.readyUnits || !packetOwnedBy(p, companyId, state.playerCompanyId); })) return { code: 'NOT_READY', message: 'Prepare each selected dataset before training this design.' };
  const planned = buildCustomTrainingPlan(state, companyId, options, content);
  if (spec!.customization && spec!.customization.behavior !== 'balanced' && planned.plan.corpus.behaviorUnits < 100)
    return { code: 'NOT_READY', message: 'Choose at least 100 reviewed behavior cases before training a careful or expressive model.' };
  const reinforce = customReinforceEvidenceRejection(spec!, planned.plan); if (reinforce) return reinforce;
  const align = spec!.curriculum.stages.find(stage => stage.kind === 'align');
  if (align && planned.plan.corpus.behaviorUnits < 100) return { code: 'NOT_READY', message: `Choose at least 100 reviewed behavior cases before training an ${stageKind('align')!.name} stage.` };
  if (spec!.curriculum.stages.some(stage => stage.kind === 'red-team')
    && policyEvidenceFromPackets(planned.plan.corpus.packetIds.map(id => state.slices.data.packets[id])).distinctPairs < RED_TEAM_RULES.requiredPolicyPairs)
    return { code: 'NOT_READY', message: `Choose prepared Policy contrast pairs with at least ${RED_TEAM_RULES.requiredPolicyPairs} distinct pairs before training a Red-team stage.` };
  if (spec!.run.branch) {
    const branch = branchRejection(state, companyId, options.baseModelId, ids, id => (state.slices.research.completedByCompany[companyId] ?? []).includes(id), commandId);
    if (branch) return { code: 'NOT_READY', message: branch };
  }
  const system = spec!.system;
  const systemEvidence = customSystemEvidenceRejection(spec!, planned.plan); if (systemEvidence) return systemEvidence;
  const objective = spec!.customization?.objective;
  const objectiveDomains = objective === 'reasoning' ? ['reasoning'] : objective === 'agentic' ? ['tools', 'coding'] : objective === 'grounded' ? ['documents', 'longContext'] : objective === 'multimodal' ? ['multimodal'] : [];
  if (objectiveDomains.length && !objectiveDomains.some(domain => spec!.dataMix[domain as keyof NonNullable<typeof spec>['dataMix']] > 0
    && ((planned.plan.corpus.relevantUnits as Record<string, number>)[domain] ?? (planned.plan.advanced!.corpus.relevantUnits as Record<string, number>)[domain] ?? 0) > 0))
    return { code: 'NOT_READY', message: 'Give the selected training objective a positive data weight and prepared examples for its target skill.' };
  const focusedCore = DOMAINS.some(d => spec!.dataMix[d] > 0 && planned.plan.corpus.relevantUnits[d] > 0);
  const focusedAdvanced = Object.entries(planned.plan.advanced!.corpus.relevantUnits).some(([d, value]) => spec!.dataMix[d as keyof NonNullable<typeof spec>['dataMix']] > 0 && value > 0);
  if (!focusedCore && !focusedAdvanced) return { code: 'NOT_READY', message: 'Your selected data has no examples for the skills receiving training weight. Add suitable data or change the mix.' };
  if ((spec!.sparsityBps || system?.kind === 'experts') && !getCompatibleComputePools(state, companyId,
    modelExecutionHints({ architecture: 'sparse', family: planned.plan.family, modelDesign: planned.plan.modelDesign }, 'training'), content)
    .some(pool => pool.capacityCU >= 16 * U && poolWorkMemoryMU(pool) >= planned.requiredMemory)) return { code: 'MISSING_MEMORY', message: `This sparse design needs compatible fast fabric, at least 16 CU, and ${planned.requiredMemory / U} MU of workspace in one pool or across linked pools.` };
}
export function isCustomTrainingRecipe(recipeId: string): boolean { return (CUSTOM_MODEL_RECIPES as readonly string[]).includes(recipeId); }
