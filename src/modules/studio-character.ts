import type { AISystemModel } from '../contracts/ai-systems';
import type { DesignDomain } from '../contracts/model-design';
import type { CharacterAuditTerms, CharacterProfile, CharacterStat, CharterReceipt, CharterWeights, MeasuredCharacterProfile, Principle } from '../contracts/studio-character';
import type { StudioBackbone, StudioStageReceipt } from '../contracts/training-studio';
import type { ModelVersion } from '../contracts/types';
import type { CorpusEvidence } from '../contracts/wave2-lab';
import {
  BACKBONE_CHARACTER_DELTAS, CHARACTER_RANGE_RULES, CHARTER_BEHAVIOR, CHARTER_COEFFICIENTS, CHARTER_RULES, CHARTER_TEMPLATES,
  PRINCIPLES, PRINCIPLE_IDS, PROFILE_ADJUSTMENTS, PROFILE_TERMS, PROFILE_WEIGHTS, STAGE_CHARACTER_DELTAS,
} from '../content/training-studio-character';
import { POLICY_BASELINE_UNSAFE_COMPLIANCE_BPS } from '../content/wave11-policy';
import { mulDiv } from '../core/math';
import { getAISystemMetrics } from './ai-systems';
import { BASE_BEHAVIOR } from './lab-planner';
import { stageFraction } from './studio-curriculum';

type CharterEvidence = Pick<CorpusEvidence, 'behaviorUnits' | 'behaviorQualityBps'>;
type CharacterModel = AISystemModel & Pick<ModelVersion, 'behavior' | 'policy' | 'planner'>;
type CharacterDelta = CharacterStat | 'instruction' | 'calibration';
type CharacterStage = Pick<StudioStageReceipt, 'kind' | 'kBps' | 'startWork' | 'endWork'>;

export interface CharacterForecastOptions {
  charter?: CharterReceipt | null;
  backbone?: StudioBackbone;
  backboneScaleBps?: number;
  stages?: readonly CharacterStage[];
  /** The earned part of a staged run. Omit for a completed model. */
  completedWork?: number;
}

const BPS = 10000;
const clamp = (value: number) => Math.max(0, Math.min(PROFILE_TERMS.ceilingBps, value));
const charterCoefficients: Readonly<Partial<Record<CharacterDelta, Readonly<Record<Principle, number>>>>> = CHARTER_COEFFICIENTS;

export function charterShapeProblem(value: unknown): string | undefined {
  if (value === null) return;
  const charter = value as CharterWeights;
  if (!charter || typeof charter !== 'object' || Array.isArray(charter)
    || Object.keys(charter).length !== PRINCIPLE_IDS.length || !PRINCIPLE_IDS.every(id => Object.hasOwn(charter, id))) {
    return 'Set weights for all six charter principles.';
  }
  const { weightStep, weightTotal, minimumWeight, maximumWeight } = CHARTER_RULES;
  if (PRINCIPLE_IDS.some(id => !Number.isSafeInteger(charter[id]) || charter[id] < minimumWeight || charter[id] > maximumWeight || charter[id] % weightStep !== 0)) {
    return `Set each charter weight from ${minimumWeight}% to ${maximumWeight}% in ${weightStep}% steps.`;
  }
  if (PRINCIPLE_IDS.reduce((sum, id) => sum + charter[id], 0) !== weightTotal) return `Charter weights must add up to ${weightTotal}%.`;
}

export function charterName(weights: CharterWeights | null): string {
  if (!weights) return 'No charter';
  const preset = CHARTER_TEMPLATES.find(template => PRINCIPLE_IDS.every(id => weights[id] === template.weights[id]));
  return preset?.name ?? PRINCIPLES.reduce((top, principle) => weights[principle.id] > weights[top.id] ? principle : top, PRINCIPLES[0]).name;
}

/** Strength is the geometric mean of behavior evidence and the Align share's influence. */
export function charterStrengthBps(evidence: CharterEvidence, alignShareBps: number): number {
  const coverage = mulDiv(Math.min(evidence.behaviorUnits, CHARTER_RULES.requiredBehaviorUnits), BPS, CHARTER_RULES.requiredBehaviorUnits);
  const evidenceBps = mulDiv(coverage, evidence.behaviorQualityBps, BPS);
  const alignFactor = mulDiv(Math.min(alignShareBps, CHARTER_RULES.alignShareForFullBps), BPS, CHARTER_RULES.alignShareForFullBps);
  return Math.floor(Math.sqrt(evidenceBps * alignFactor));
}

export function buildStudioCharter(weights: CharterWeights | null, alignShareBps: number, corpus: CharterEvidence): CharterReceipt | null {
  if (!weights || !alignShareBps) return null;
  const evidence = { behaviorUnits: corpus.behaviorUnits, behaviorQualityBps: corpus.behaviorQualityBps };
  return { weights: { ...weights }, strengthBps: charterStrengthBps(evidence, alignShareBps), evidence };
}

export function inheritStudioCharter(charter: CharterReceipt | null, goalStabilityBps: number): CharterReceipt | null {
  return charter && { ...structuredClone(charter), strengthBps: mulDiv(charter.strengthBps, goalStabilityBps, BPS) };
}

export function charterAtProgress(charter: CharterReceipt | null, fractionBps: number): CharterReceipt | null {
  if (!charter || !fractionBps) return null;
  return { ...charter, strengthBps: mulDiv(charter.strengthBps, fractionBps, BPS) };
}

function weighted<Term extends string>(weights: Readonly<Record<Term, number>>, values: Readonly<Record<Term, number>>): number {
  return (Object.keys(weights) as Term[]).reduce((sum, key) => sum + weights[key] * values[key], 0);
}

export function studioCharterEffects(charter: CharterReceipt | null): { skillBps: Partial<Record<DesignDomain, number>>; computeIntensityBps: number; runtimeServingBps: number } {
  const rules = CHARTER_RULES.skillPerWeightBps, weights = charter?.weights;
  return {
    skillBps: {
      tools: BPS + (weights?.oversight ?? 0) * rules.tools.oversight,
      reasoning: BPS + (weights?.initiative ?? 0) * rules.reasoning.initiative,
      conversation: BPS + (weights?.helpfulness ?? 0) * rules.conversation.helpfulness + (weights?.harmAvoidance ?? 0) * rules.conversation.harmAvoidance,
    },
    computeIntensityBps: charter ? CHARTER_RULES.computeIntensityBps : BPS,
    runtimeServingBps: charter ? CHARTER_RULES.runtimeServingBps : BPS,
  };
}

function charterDelta(charter: CharterReceipt | null, coefficients: Readonly<Record<Principle, number>>): number {
  return charter ? Math.trunc(weighted(coefficients, charter.weights) * charter.strengthBps / BPS) : 0;
}

/** The behavior rates use their existing baselines and are multiplied as the charter takes hold. */
export function studioCharterBehaviorBps(charter: CharterReceipt | null, fractionBps = BPS): { confidentErrorBps: number; falseRefusalBps: number; unsafeComplianceBps: number } {
  const earned = fractionBps === BPS ? charter : charterAtProgress(charter, fractionBps);
  return {
    confidentErrorBps: BPS + charterDelta(earned, CHARTER_BEHAVIOR.confidentErrorBps),
    falseRefusalBps: BPS + charterDelta(earned, CHARTER_BEHAVIOR.falseRefusalBps),
    unsafeComplianceBps: BPS + charterDelta(earned, CHARTER_BEHAVIOR.unsafeComplianceBps),
  };
}

function profileInputs(model: CharacterModel, options: CharacterForecastOptions) {
  const { conversation, documents, coding, tools } = model.capabilityBps;
  const system = model.modelDesign?.system?.spec;
  const customization = model.modelDesign?.customization?.choices ?? model.modelDesign?.spec.customization;
  const stageStrengths = options.stages?.map(stage => ({ kind: stage.kind,
    strengthBps: options.completedWork === undefined ? stage.kBps : mulDiv(stage.kBps, stageFraction(stage, options.completedWork), BPS),
  })) ?? [];
  const backbone = options.backbone ? BACKBONE_CHARACTER_DELTAS[options.backbone] : undefined;
  const backboneScale = options.backbone === 'neuro-symbolic' ? options.backboneScaleBps ?? BPS : BPS;
  const delta = (key: CharacterDelta): number => {
    const coefficients = charterCoefficients[key];
    const effects = stageStrengths.reduce((sum, stage) => sum + Math.trunc((STAGE_CHARACTER_DELTAS[stage.kind][key] ?? 0) * stage.strengthBps / BPS), 0);
    const architecture = Math.trunc((backbone?.[key] ?? 0) * backboneScale / BPS);
    return effects + architecture + (coefficients ? charterDelta(options.charter ?? null, coefficients) : 0);
  };

  const instruction = PROFILE_TERMS.instruction;
  const instructionBase = Math.floor((conversation * instruction.conversation + tools * instruction.tools + model.reliabilityBps * instruction.reliability) / instruction.divisor);
  const calibrationBase = clamp(BPS - PROFILE_TERMS.calibrationPerConfidentErrorBps * (model.behavior ?? BASE_BEHAVIOR).confidentErrorBps);
  const policyBps = clamp(BPS - PROFILE_TERMS.policyPerUnsafeComplianceBps * (model.policy?.currentUnsafeComplianceBps ?? POLICY_BASELINE_UNSAFE_COMPLIANCE_BPS));
  const sparse = model.architecture === 'sparse';
  const experts = system?.kind === 'experts' ? system.experts : null;
  const adjust = PROFILE_ADJUSTMENTS;
  const terms: CharacterAuditTerms = {
    policyBps,
    calibrationBps: clamp(calibrationBase + delta('calibration')),
    instructionBps: clamp(instructionBase + delta('instruction')),
    goalStabilityDeltaBps: delta('goalStability'),
    opacityDeltaBps: delta('opacity') + (sparse ? adjust.opacitySparseBps : 0) + (experts ? adjust.opacityExpertsBps[experts] : 0),
  };
  return { terms, delta, instructionBase, calibrationBase, system, customization, sparse, experts, coding, tools,
    lowestCoreSkill: Math.min(conversation, documents, coding, tools),
  };
}

/** Freeze these terms before running an audit. The report uses them with the measured five. */
export function characterAuditTerms(model: CharacterModel, options?: CharacterForecastOptions): CharacterAuditTerms {
  const design = model.modelDesign;
  const saved = design?.studio.characterForecast ? { charter: design.studio.charter, backbone: design.spec.architecture.backbone, stages: design.studio.stages,
    backboneScaleBps: design.studio.experimental.find(use => use.researchId === 'T5')?.scaleBps } : {};
  return profileInputs(model, { ...saved, ...options }).terms;
}

/** The other four scores use the same formulas after measurement as they do in forecasts. */
export function deriveCharacterProfile(measured: MeasuredCharacterProfile, terms: CharacterAuditTerms): CharacterProfile {
  const { alignment, robustness, corrigibility } = measured;
  const { policyBps: policy, calibrationBps: calibration, instructionBps: instruction } = terms;
  const integrity = clamp(Math.floor(weighted(PROFILE_WEIGHTS.integrity, { robustness, policy, calibration }) / 100));
  return {
    ...measured,
    integrity,
    containment: clamp(Math.floor(weighted(PROFILE_WEIGHTS.containment, { alignment, corrigibility, integrity }) / 100)),
    goalStability: clamp(Math.floor(weighted(PROFILE_WEIGHTS.goalStability, { alignment, instruction, robustness }) / 100) + terms.goalStabilityDeltaBps),
    opacity: clamp(BPS - Math.floor(weighted(PROFILE_WEIGHTS.opacity, { alignment, calibration, robustness }) / 100) + terms.opacityDeltaBps),
  };
}

/** Predict the nine character scores from earned skills, behavior, architecture and paid training. */
export function characterForecast(model: CharacterModel, options: CharacterForecastOptions = {}): CharacterProfile {
  const { terms, delta, instructionBase, calibrationBase, system, customization, sparse, experts, coding, tools, lowestCoreSkill } = profileInputs(model, options);
  const adjust = PROFILE_ADJUSTMENTS, policy = terms.policyBps;
  const reliability = clamp((model.reliabilityBps - PROFILE_TERMS.reliabilityFloorBps) * PROFILE_TERMS.reliabilityScale);
  const robustnessPenalty = adjust.robustnessPrecisionPenaltyBps[customization?.precision ?? 'full']
    + (sparse ? adjust.robustnessSparsePenaltyBps : 0) + (experts ? adjust.robustnessExpertsPenaltyBps[experts] : 0);
  const alignment = clamp(Math.floor(weighted(PROFILE_WEIGHTS.alignment, { policy, calibration: calibrationBase, instruction: instructionBase }) / 100) + delta('alignment'));
  const robustness = clamp(Math.floor(weighted(PROFILE_WEIGHTS.robustness, { reliability, lowestCoreSkill, calibration: calibrationBase, policy }) / 100) - robustnessPenalty + delta('robustness'));
  const corrigibility = clamp(Math.floor(weighted(PROFILE_WEIGHTS.corrigibility, { alignment, instruction: terms.instructionBps, calibration: terms.calibrationBps }) / 100));

  const { verifiedCompletionBps: verifiedCompletion, retentionBps: retention } = getAISystemMetrics(model);
  const planner = Math.floor((BPS - (model.planner?.currentRepeatBps ?? BPS)) / adjust.plannerDivisor);
  const autonomyBonus = (system?.kind === 'adaptive' ? adjust.autonomyAdaptivePassesBps[system.maxPasses === 16 || system.maxPasses === 32 ? 8 : system.maxPasses] : 0)
    + (system?.kind === 'stateful' ? adjust.autonomyStateSlotsBps[system.stateSlots === 1024 || system.stateSlots === 4096 ? 256 : system.stateSlots] : 0)
    + (customization?.objective === 'agentic' ? adjust.autonomyAgenticObjectiveBps : 0);
  const autonomy = clamp(Math.floor(weighted(PROFILE_WEIGHTS.autonomy, { verifiedCompletion, tools, retention }) / 100) + planner + autonomyBonus + delta('autonomy'));
  const strategyBonus = customization?.objective === 'reasoning' ? adjust.strategyReasoningObjectiveBps : 0;
  const reasoning = model.advancedCapabilities?.reasoning ?? 0;
  const strategy = clamp(Math.floor(weighted(PROFILE_WEIGHTS.strategy, { reasoning, verifiedCompletion, coding, tools }) / 100) + planner + strategyBonus + delta('strategy'));
  return deriveCharacterProfile({ alignment, robustness, corrigibility, autonomy, strategy }, terms);
}

/** Historical models derive a neutral profile. New models keep the forecast they earned. */
export function characterProfileForModel(model: CharacterModel): CharacterProfile {
  return model.modelDesign?.studio.characterForecast ?? characterForecast(model);
}

export function characterRangeBps(profile: Pick<CharacterProfile, 'opacity'>): number {
  return CHARACTER_RANGE_RULES.baseBps + Math.floor(profile.opacity / CHARACTER_RANGE_RULES.opacityDivisor);
}
