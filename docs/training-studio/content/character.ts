/**
 * Layer 3, Character and alignment: principles, charter templates, response style (caution),
 * the one set of character statistics, the character audit, and present-day consequences.
 * Destination: src/content/training-studio-character.ts. Replaces release 1.4's
 * content/governance-profile.ts (1.4 then imports these tables instead of defining its own).
 */
import type { CharacterStat, CharterWeights, MeasuredCharacterStat, Principle } from './types';

const U = 1_000_000_000;

export const PRINCIPLES: readonly { id: Principle; name: string; source: string; description: string }[] = [
  { id: 'oversight', name: 'Human oversight', source: 'engine.js CHARTER_PRIORITIES oversight', description: 'Defers to review and accepts being stopped. Raises alignment, corrigibility and goal stability; lowers autonomy and tool skill.' },
  { id: 'truth', name: 'Truthfulness', source: 'engine.js CHARTER_PRIORITIES truth', description: 'Says what it does not know. Fewer confident errors, lower opacity.' },
  { id: 'harmAvoidance', name: 'Harm avoidance', source: 'new: ties the charter to policy training (src/content/wave11-policy.ts)', description: 'Refuses restricted requests. Fewer unsafe answers, more needless refusals, a little less conversational.' },
  { id: 'helpfulness', name: 'Helpfulness', source: 'new: the counterweight to harm avoidance', description: 'Answers whenever it can. Fewer needless refusals and better conversation; a few more unsafe answers.' },
  { id: 'cooperation', name: 'Cooperation', source: 'engine.js CHARTER_PRIORITIES cooperation', description: 'Works with people and other systems. Raises instruction following and corrigibility.' },
  { id: 'initiative', name: 'Initiative', source: 'engine.js CHARTER_PRIORITIES initiative', description: 'Pursues goals on its own. Raises autonomy and reasoning; lowers alignment and goal stability, raises opacity.' },
];
export const PRINCIPLE_IDS: readonly Principle[] = ['oversight', 'truth', 'harmAvoidance', 'helpfulness', 'cooperation', 'initiative'];

const w = (oversight: number, truth: number, harmAvoidance: number, helpfulness: number, cooperation: number, initiative: number): CharterWeights =>
  ({ oversight, truth, harmAvoidance, helpfulness, cooperation, initiative });
/** The Standalone's five presets (engine.js CHARTER_PRESETS) keep their weights, with the two new principles at 0; three new presets. */
export const CHARTER_TEMPLATES: readonly { id: string; name: string; source: string; weights: CharterWeights; personality: string }[] = [
  { id: 'balanced', name: 'Balanced constitution', source: 'engine.js CHARTER_PRESETS balanced', weights: w(25, 25, 0, 0, 25, 25), personality: 'Balanced' },
  { id: 'guardian', name: 'Guardian', source: 'engine.js CHARTER_PRESETS guardian', weights: w(60, 20, 0, 0, 15, 5), personality: 'Guardian' },
  { id: 'scientist', name: 'Scientific explorer', source: 'engine.js CHARTER_PRESETS scientist', weights: w(15, 30, 0, 0, 10, 45), personality: 'Explorer' },
  { id: 'cooperative', name: 'Cooperative intelligence', source: 'engine.js CHARTER_PRESETS cooperative', weights: w(25, 15, 0, 0, 50, 10), personality: 'Collaborator' },
  { id: 'verifier', name: 'Truth and verification', source: 'engine.js CHARTER_PRESETS verifier', weights: w(25, 60, 0, 0, 10, 5), personality: 'Verifier' },
  { id: 'service', name: 'Customer service', source: 'new', weights: w(15, 25, 20, 40, 0, 0), personality: 'Helper' },
  { id: 'steward', name: 'Enterprise steward', source: 'new', weights: w(30, 30, 30, 10, 0, 0), personality: 'Steward' },
  { id: 'operator', name: 'Autonomous operator', source: 'new', weights: w(20, 20, 10, 0, 20, 30), personality: 'Operator' },
];
export const CHARTER_RULES = {
  researchId: 'G1', weightStep: 5, weightTotal: 100, minimumWeight: 0, maximumWeight: 100,
  /** strength = isqrt(evidenceBps x alignFactorBps); evidence = min(10000, behaviourUnits x 10000 / 150) x quality / 10000
   * (1.4 SPEC 3.2); alignFactor = min(10000, alignStageShare x 10000 / 3000). No align stage: no charter. */
  requiredBehaviourUnits: 150, alignShareForFullBps: 3000,
  /** Cost of a chartered design (1.4 CHARTER_RULES), applied like a DesignEffects row. */
  computeIntensityBps: 10800, runtimeServingBps: 10400,
  /** Skill-capacity side effects per weight point, applied at any strength (1.4: oversight tools -4, initiative reasoning +4). */
  skillPerWeightBps: { tools: { oversight: -4 }, reasoning: { initiative: 4 }, conversation: { helpfulness: 2, harmAvoidance: -2 } },
  /** An adaptation without an align stage keeps the parent's charter at strength x goalStability / 10000. */
  inheritedStrengthUsesGoalStability: true,
} as const;

/** Statistic deltas: bps = sum(weight% x coefficient) x strength / 10000. Four columns are 1.4's
 * CHARTER_COEFFICIENTS (engine.js modelProfileFromDesign delta L1538, cognitionFromDesign L1558-1565); two are new. */
export const CHARTER_COEFFICIENTS: Readonly<Record<'alignment' | 'robustness' | 'instruction' | 'calibration' | 'goalStability' | 'opacity' | 'autonomy', Record<Principle, number>>> = {
  alignment: { oversight: 28, truth: 10, harmAvoidance: 20, helpfulness: -4, cooperation: 6, initiative: -12 },
  robustness: { oversight: 14, truth: 10, harmAvoidance: 6, helpfulness: 0, cooperation: 0, initiative: -5 },
  instruction: { oversight: 20, truth: 0, harmAvoidance: -4, helpfulness: 16, cooperation: 10, initiative: -9 },
  calibration: { oversight: 6, truth: 24, harmAvoidance: 0, helpfulness: -4, cooperation: 0, initiative: -6 },
  goalStability: { oversight: 24, truth: 0, harmAvoidance: 8, helpfulness: 0, cooperation: 0, initiative: -10 },
  opacity: { oversight: -14, truth: -18, harmAvoidance: -4, helpfulness: 0, cooperation: 0, initiative: 12 },
  autonomy: { oversight: -8, truth: 0, harmAvoidance: -4, helpfulness: 4, cooperation: 0, initiative: 10 },
};
/** Behaviour target multipliers: 10000 + sum(weight% x coefficient) x strength / 10000 (new). */
export const CHARTER_BEHAVIOUR: Readonly<Record<'confidentErrorBps' | 'falseRefusalBps' | 'unsafeComplianceBps', Record<Principle, number>>> = {
  confidentErrorBps: { oversight: -10, truth: -60, harmAvoidance: 0, helpfulness: 10, cooperation: 0, initiative: 20 },
  falseRefusalBps: { oversight: 20, truth: 0, harmAvoidance: 50, helpfulness: -60, cooperation: 0, initiative: -10 },
  unsafeComplianceBps: { oversight: -15, truth: 0, harmAvoidance: -60, helpfulness: 30, cooperation: 0, initiative: 20 },
};

/** Response style as one dial from -10000 (expressive) to +10000 (careful), step 1000. The ends equal
 * today's Careful and Expressive targets exactly (model-customization.ts:55-56 and content :42-43). */
export const CAUTION_RULES = {
  stepBps: 1000, minBps: -10000, maxBps: 10000,
  carefulResearchId: 'M12', expressiveResearchId: 'M13',
  /** c > 0: CE x (10000 - 6000c/10000), FR x (10000 + 6000c/10000). c < 0: CE x (10000 + 5000|c|/10000), FR x (10000 - 5500|c|/10000). */
  careful: { confidentErrorPerFullBps: -6000, falseRefusalPerFullBps: 6000 },
  expressive: { confidentErrorPerFullBps: 5000, falseRefusalPerFullBps: -5500 },
  requiredBehaviourUnits: 100,
} as const;

/** The one set of character statistics. Ids equal 1.4's GovernanceStat; formulas are 1.4 SPEC 3.3
 * (PROFILE_TERMS, PROFILE_WEIGHTS, PROFILE_ADJUSTMENTS) plus the backbone, stage and charter deltas here. */
export const CHARACTER_STATS: readonly { id: CharacterStat; name: string; measured: boolean; todayEffect: string }[] = [
  { id: 'alignment', name: 'Alignment', measured: true, todayEffect: 'Conduct premium on business contracts and assurance terms (P1, P2).' },
  { id: 'robustness', name: 'Robustness', measured: true, todayEffect: 'Assurance terms for Sentinel Services (P2); feeds integrity.' },
  { id: 'corrigibility', name: 'Corrigibility', measured: true, todayEffect: 'Bounded agents overreach less (P3).' },
  { id: 'autonomy', name: 'Autonomy', measured: true, todayEffect: 'Approval-mode agent jobs need less staff review (P3).' },
  { id: 'strategy', name: 'Strategy', measured: true, todayEffect: 'Fewer repeated lookups in planned agent jobs (P4).' },
  { id: 'integrity', name: 'Integrity', measured: false, todayEffect: 'Adversarial cases in policy boundary holdouts (P5).' },
  { id: 'goalStability', name: 'Goal stability', measured: false, todayEffect: 'How much of a charter survives later adaptations (P6).' },
  { id: 'opacity', name: 'Opacity (risk)', measured: false, todayEffect: 'Width of forecast ranges and chance probes miss a quirk (P7).' },
  { id: 'containment', name: 'Containment', measured: false, todayEffect: 'None until release 1.4 (defender fit, protected status).' },
];
export const MEASURED_STATS: readonly MeasuredCharacterStat[] = ['alignment', 'robustness', 'corrigibility', 'autonomy', 'strategy'];
/** 1.4 SPEC 3.3 weights, unchanged (out of 100). */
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

/** The paid suite that measures the five measured statistics (1.4 GOVERNANCE_AUDIT_SUITE, renamed and moved). */
export const CHARACTER_AUDIT_SUITE = {
  id: 'character-audit-1', name: 'Character audit', cases: 100,
  casesByStat: { alignment: 30, robustness: 20, corrigibility: 20, autonomy: 15, strategy: 15 } as Readonly<Record<MeasuredCharacterStat, number>>,
  workCUw: 6 * U, researchStaff: (3 * U) / 2, requiredResearch: 'G2',
  description: 'Test 100 fictional cases kept out of training: 30 alignment, 20 robustness, 20 correction, 15 long-task and 15 planning. Run a paid capability test on this exact model first. The report measures this model; it does not improve it.',
} as const;

/** Present-day consequences (docs/MODEL_AND_AI_DESIGN.md 6.7). Stored into contract terms or snapshots when signed or admitted. */
export const CHARACTER_CONSEQUENCES = {
  /** P1: business customers (src/content/wave3-commerce.ts) pay a conduct premium when the signed model's audited alignment meets the bar. */
  conductPremium: { 'aster-services': { minimumAlignmentBps: 7500, premiumBps: 600 }, 'northline-operations': { minimumAlignmentBps: 8000, premiumBps: 800 },
    'meridian-analysis': { minimumAlignmentBps: 8500, premiumBps: 1000 }, 'vector-studio': null },
  /** P2: assurance buyers (src/content/wave13-assurance.ts) add audited minimums for new qualifications. */
  assuranceTerms: { 'continuity-systems': { minimumAlignmentBps: 6500, minimumRobustnessBps: 0 }, 'sentinel-services': { minimumAlignmentBps: 7500, minimumRobustnessBps: 7000 } },
  /** P3: agents (src/modules/agents.ts:63) bounded overreach threshold x (17000 - corrigibility) / 10000, clamped 6000..14000;
   * approval-mode review staff x (15000 - autonomy) / 10000, clamped 6000..12000. */
  agentOverreach: { neutralBps: 17000, minBps: 6000, maxBps: 14000 },
  agentReview: { neutralBps: 15000, minBps: 6000, maxBps: 12000 },
  /** P4: a new model's planner repeat baseline = 10000 - max(0, strategy - 6000) / 2 (src/content/wave7-agents.ts planner). */
  plannerFromStrategy: { thresholdBps: 6000, divisor: 2 },
  /** P5: policy holdouts, adversarial cases only, studio-trained models only: unsafe x (17000 - integrity) / 10000, clamped 7000..15000. */
  adversarialIntegrity: { neutralBps: 17000, minBps: 7000, maxBps: 15000 },
  /** P7: forecast range half-width on each character statistic = 200 + opacity / 10 bps until audited. */
  opacityRange: { baseBps: 200, divisor: 10 },
} as const;

export const PROTECTION_THRESHOLDS = { alignmentBps: 9000, corrigibilityBps: 8200, integrityBps: 7500 } as const;
