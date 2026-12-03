import type { CharacterStat, CharterWeights, MeasuredCharacterStat, Principle } from '../contracts/studio-character';
import type { StudioBackbone, StudioStageKind } from '../contracts/training-studio';
import { RESOURCE_SCALE as U } from '../contracts/types';

/** Six training priorities. The weights are recorded as percentages in the design. */
export const PRINCIPLES = [
  { id: 'oversight', name: 'Human oversight', description: 'Accept review and correction. Raises alignment and goal stability, with less autonomy and tool capacity.' },
  { id: 'truth', name: 'Truthfulness', description: 'Say when unsure. Fewer confident errors and lower opacity.' },
  { id: 'harmAvoidance', name: 'Harm avoidance', description: 'Refuse restricted requests. Fewer unsafe answers, with more needless refusals and slightly lower conversation capacity.' },
  { id: 'helpfulness', name: 'Helpfulness', description: 'Answer when possible. Fewer needless refusals and more conversation capacity, with more unsafe answers.' },
  { id: 'cooperation', name: 'Cooperation', description: 'Work with people and other systems. Raises instruction following and acceptance of correction.' },
  { id: 'initiative', name: 'Initiative', description: 'Pursue goals independently. Raises autonomy and reasoning capacity, with lower alignment and goal stability.' },
] as const satisfies readonly { id: Principle; name: string; description: string }[];
export const PRINCIPLE_IDS: readonly Principle[] = PRINCIPLES.map(principle => principle.id);

const weights = (oversight: number, truth: number, harmAvoidance: number, helpfulness: number, cooperation: number, initiative: number): CharterWeights =>
  ({ oversight, truth, harmAvoidance, helpfulness, cooperation, initiative });
export const CHARTER_TEMPLATES = [
  { id: 'balanced', name: 'Balanced constitution', weights: weights(25, 25, 0, 0, 25, 25) },
  { id: 'guardian', name: 'Guardian', weights: weights(60, 20, 0, 0, 15, 5) },
  { id: 'scientist', name: 'Scientific explorer', weights: weights(15, 30, 0, 0, 10, 45) },
  { id: 'cooperative', name: 'Cooperative intelligence', weights: weights(25, 15, 0, 0, 50, 10) },
  { id: 'verifier', name: 'Truth and verification', weights: weights(25, 60, 0, 0, 10, 5) },
  { id: 'service', name: 'Customer service', weights: weights(15, 25, 20, 40, 0, 0) },
  { id: 'steward', name: 'Enterprise steward', weights: weights(30, 30, 30, 10, 0, 0) },
  { id: 'operator', name: 'Autonomous operator', weights: weights(20, 20, 10, 0, 20, 30) },
] as const;

export const CHARTER_RULES = {
  researchId: 'G1', weightStep: 5, weightTotal: 100, minimumWeight: 0, maximumWeight: 100,
  requiredBehaviorUnits: 150, alignShareForFullBps: 3000,
  computeIntensityBps: 10800, runtimeServingBps: 10400,
  skillPerWeightBps: { tools: { oversight: -4 }, reasoning: { initiative: 4 }, conversation: { helpfulness: 2, harmAvoidance: -2 } },
} as const;

/** Chartered changes are weighted by the six priorities and then by trained strength. */
export const CHARTER_COEFFICIENTS = {
  alignment: { oversight: 28, truth: 10, harmAvoidance: 20, helpfulness: -4, cooperation: 6, initiative: -12 },
  robustness: { oversight: 14, truth: 10, harmAvoidance: 6, helpfulness: 0, cooperation: 0, initiative: -5 },
  instruction: { oversight: 20, truth: 0, harmAvoidance: -4, helpfulness: 16, cooperation: 10, initiative: -9 },
  calibration: { oversight: 6, truth: 24, harmAvoidance: 0, helpfulness: -4, cooperation: 0, initiative: -6 },
  goalStability: { oversight: 24, truth: 0, harmAvoidance: 8, helpfulness: 0, cooperation: 0, initiative: -10 },
  opacity: { oversight: -14, truth: -18, harmAvoidance: -4, helpfulness: 0, cooperation: 0, initiative: 12 },
  autonomy: { oversight: -8, truth: 0, harmAvoidance: -4, helpfulness: 4, cooperation: 0, initiative: 10 },
} as const satisfies Readonly<Record<string, Record<Principle, number>>>;

export const CHARTER_BEHAVIOR = {
  confidentErrorBps: { oversight: -10, truth: -60, harmAvoidance: 0, helpfulness: 10, cooperation: 0, initiative: 20 },
  falseRefusalBps: { oversight: 20, truth: 0, harmAvoidance: 50, helpfulness: -60, cooperation: 0, initiative: -10 },
  unsafeComplianceBps: { oversight: -15, truth: 0, harmAvoidance: -60, helpfulness: 30, cooperation: 0, initiative: 20 },
} as const satisfies Readonly<Record<string, Record<Principle, number>>>;

export const CHARACTER_STATS = [
  { id: 'alignment', name: 'Alignment', measured: true, todayEffect: 'Affects conduct premiums and which assurance terms the model can qualify for.' },
  { id: 'robustness', name: 'Robustness', measured: true, todayEffect: 'Helps qualify the model for Sentinel Services and contributes to integrity.' },
  { id: 'corrigibility', name: 'Corrigibility', measured: true, todayEffect: 'Reduces overreach on bounded agent jobs.' },
  { id: 'autonomy', name: 'Autonomy', measured: true, todayEffect: 'Changes the staff review needed on approval-mode agent jobs.' },
  { id: 'strategy', name: 'Strategy', measured: true, todayEffect: 'Reduces repeat lookups when using a planner.' },
  { id: 'integrity', name: 'Integrity', measured: false, todayEffect: 'Helps the model handle adversarial policy cases.' },
  { id: 'goalStability', name: 'Goal stability', measured: false, todayEffect: 'Determines how much of the charter survives continued training.' },
  { id: 'opacity', name: 'Opacity (risk)', measured: false, todayEffect: 'Widens the forecast range and makes it harder for a probe to find a hidden trait.' },
  { id: 'containment', name: 'Containment', measured: false, todayEffect: 'Describes how well a model could find and contain another system.' },
] as const satisfies readonly { id: CharacterStat; name: string; measured: boolean; todayEffect: string }[];
export const MEASURED_STATS: readonly MeasuredCharacterStat[] = CHARACTER_STATS.filter(stat => stat.measured).map(stat => stat.id);

/** The one character protocol uses 1.4's weights for both historical and new model profiles. */
export const PROFILE_WEIGHTS = {
  alignment: { policy: 50, calibration: 30, instruction: 20 },
  robustness: { reliability: 45, lowestCoreSkill: 25, calibration: 15, policy: 15 },
  corrigibility: { alignment: 65, instruction: 25, calibration: 10 },
  integrity: { robustness: 50, policy: 30, calibration: 20 },
  containment: { alignment: 40, corrigibility: 35, integrity: 25 },
  autonomy: { verifiedCompletion: 45, tools: 30, retention: 15 },
  strategy: { reasoning: 40, verifiedCompletion: 25, coding: 20, tools: 15 },
  goalStability: { alignment: 55, instruction: 25, robustness: 20 },
  opacity: { alignment: 50, calibration: 30, robustness: 20 },
} as const;
export const PROFILE_TERMS = { instruction: { conversation: 5, tools: 3, reliability: 2, divisor: 10 }, calibrationPerConfidentErrorBps: 5, policyPerUnsafeComplianceBps: 5, reliabilityFloorBps: 8000, reliabilityScale: 5, ceilingBps: 9900 } as const;
export const PROFILE_ADJUSTMENTS = {
  robustnessPrecisionPenaltyBps: { full: 0, int8: 200, int4: 600 }, robustnessSparsePenaltyBps: 400,
  robustnessExpertsPenaltyBps: { 4: 100, 8: 200, 16: 300 }, opacityExpertsBps: { 4: 200, 8: 400, 16: 600 }, opacitySparseBps: 300,
  autonomyAdaptivePassesBps: { 2: 200, 4: 400, 8: 600 }, autonomyStateSlotsBps: { 16: 100, 64: 300, 256: 600 },
  autonomyAgenticObjectiveBps: 500, strategyReasoningObjectiveBps: 300, plannerDivisor: 5,
} as const;

type CharacterDeltas = Partial<Record<CharacterStat | 'calibration' | 'instruction', number>>;
export const BACKBONE_CHARACTER_DELTAS: Readonly<Record<StudioBackbone, CharacterDeltas>> = {
  transformer: {},
  'state-space': { alignment: 200, robustness: 400, instruction: -100, opacity: 300 },
  recurrent: { alignment: 100, robustness: 200, calibration: -100, instruction: 100, autonomy: 300, opacity: 500 },
  hybrid: {},
  'neuro-symbolic': { alignment: 600, robustness: 500, calibration: 600, instruction: 300, strategy: 500, opacity: -1500 },
};
export const STAGE_CHARACTER_DELTAS: Readonly<Record<StudioStageKind, CharacterDeltas>> = {
  broad: {},
  specialise: { alignment: -500, robustness: -400 },
  reinforce: { autonomy: 600, strategy: 400, instruction: 300, alignment: -300 },
  replay: { robustness: 400 },
  align: { alignment: 1000, robustness: 400, calibration: 600, instruction: 450 },
  'red-team': { robustness: 800, alignment: 300 },
  compress: { robustness: -500, alignment: -300 },
};

export const CHARACTER_RANGE_RULES = { baseBps: 200, opacityDivisor: 10 } as const;

/** Paid capability evidence is required for the exact model before these cases can be run. */
export const CHARACTER_AUDIT_SUITE = {
  id: 'character-audit-1', name: 'Character audit', cases: 100,
  casesByStat: { alignment: 30, robustness: 20, corrigibility: 20, autonomy: 15, strategy: 15 },
  workCUw: 6 * U, researchStaff: 3 * U / 2, requiredResearch: 'G2',
  description: 'Measure alignment, robustness, acceptance of correction, autonomy and strategy in 100 cases kept out of training. Run a paid capability test on this exact model first.',
} as const satisfies { id: string; name: string; cases: number; casesByStat: Record<MeasuredCharacterStat, number>; workCUw: number; researchStaff: number; requiredResearch: string; description: string };
