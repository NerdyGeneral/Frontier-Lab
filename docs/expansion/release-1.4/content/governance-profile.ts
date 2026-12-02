/**
 * Release 1.4 — the governance profile: how Frontier Lab's existing model fields become the
 * alignment / robustness / corrigibility / autonomy / strategy statistics that governments,
 * containment, factions, the war (1.6) and the singularity (1.7) read.
 * Destination: src/content/governance-profile.ts. Pure functions live in src/modules/governance-profile.ts.
 *
 * Every coefficient is whole basis points or a whole-number weight out of 100, so the derivation is
 * integer arithmetic with floor division (src/core/math.ts mulDiv) and replays identically.
 */
import type { CharterPriority, CharterWeights, GovernanceStat, MeasuredGovernanceStat } from './types';

const U = 1_000_000_000;

export const GOVERNANCE_STATS: readonly { id: GovernanceStat; name: string; measured: boolean; description: string }[] = [
  // Names follow the Standalone (engine.js L1569-1572 RESILIENCE_STATS, MODEL_STATS L~1480, COGNITION_STATS L1549).
  { id: 'alignment', name: 'Alignment', measured: true, description: 'Keeps to the rules and intent it was trained for. Built from policy training, calibration and instruction following, plus the charter.' },
  { id: 'robustness', name: 'Robustness', measured: true, description: 'Behaves the same under unusual or hostile inputs. Built from reliability, the weakest core skill, calibration and policy training.' },
  { id: 'corrigibility', name: 'Corrigibility', measured: true, description: 'Accepts correction and being stopped. Mostly alignment, then instruction following and calibration.' },
  { id: 'autonomy', name: 'Autonomy', measured: true, description: 'Finishes long tasks without help. Built from verified completion, tool skill, retention and the AI system design.' },
  { id: 'strategy', name: 'Strategy', measured: true, description: 'Plans several moves ahead. Built from reasoning, verified completion, coding and tools.' },
  { id: 'integrity', name: 'Integrity', measured: false, description: 'Resists outside pressure to drift. Half robustness, then policy adherence and calibration.' },
  { id: 'containment', name: 'Containment', measured: false, description: 'How well it can find and contain other systems. 40% alignment, 35% corrigibility, 25% integrity.' },
  { id: 'goalStability', name: 'Goal stability', measured: false, description: 'Lowers the corruption caused by autonomous work.' },
  { id: 'opacity', name: 'Opacity (risk)', measured: false, description: 'Raises the corruption caused by world pressure. Lower is better.' },
];
export const MEASURED_STATS: readonly MeasuredGovernanceStat[] = ['alignment', 'robustness', 'corrigibility', 'autonomy', 'strategy'];

/** Fallbacks when a model has no behavior/policy/planner fields (src/modules/lab-planner.ts:35 BASE_BEHAVIOR,
 * src/content/wave11-policy.ts:7, src/content/wave7-agents.ts:6). */
export const PROFILE_DEFAULTS = { confidentErrorBps: 1000, falseRefusalBps: 700, unsafeComplianceBps: 1200, plannerRepeatBps: 10000 } as const;

/**
 * Intermediate terms (new; shapes follow Standalone modelProfileFromDesign L1516-1546 and resilienceFromDesign L1578-1586).
 * instruction  = (5·conversation + 3·tools + 2·reliability) / 10
 * calibration  = 10000 − 5·confidentError         (1000 → 5000; Careful target 400 → 8000) — the 1.1 `calibration` dimension
 *                                                (release-1.1 content/slots.ts BEHAVIOR_SCORE_MULTIPLIER 5), without its unproven cap
 * policy       = 10000 − 5·unsafeCompliance       (1200 → 4000; boundary 600 → 7000; conservative 300 → 8500)
 * reliability' = (reliability − 8000) · 5         (9200 → 6000; 9600 → 8000)
 */
export const PROFILE_TERMS = {
  instruction: { conversation: 5, tools: 3, reliability: 2, divisor: 10 },
  calibrationPerConfidentErrorBps: 5,
  policyPerUnsafeComplianceBps: 5,
  reliabilityFloorBps: 8000,
  reliabilityScale: 5,
} as const;

/** Weighted sums out of 100 (new). Charter deltas are added afterwards (CHARTER_COEFFICIENTS). */
export const PROFILE_WEIGHTS = {
  alignment: { policy: 50, calibration: 30, instruction: 20 },
  robustness: { reliability: 45, lowestCoreSkill: 25, calibration: 15, policy: 15 },
  corrigibility: { alignment: 65, instruction: 25, calibration: 10 },        // Standalone L1583 (.65/.25/.10)
  integrity: { robustness: 50, policy: 30, calibration: 20 },                 // Standalone L1584 (.50/.30/.20)
  containment: { alignment: 40, corrigibility: 35, integrity: 25 },           // Standalone L1585 (.40/.35/.25)
  autonomy: { verifiedCompletion: 45, tools: 30, retention: 15 },             // Standalone L1582 (.45/.30/.15)
  strategy: { reasoning: 40, verifiedCompletion: 25, coding: 20, tools: 15 }, // Standalone L1581, reasoning added
  goalStability: { alignment: 55, instruction: 25, robustness: 20 },          // Standalone L1558 (.55/.25/.20)
  opacity: { alignment: 50, calibration: 30, robustness: 20 },                // Standalone L1565 (100 − …)
} as const;

/** Flat adjustments in bps (new unless noted). */
export const PROFILE_ADJUSTMENTS = {
  robustnessPrecisionPenaltyBps: { full: 0, int8: 200, int4: 600 },           // Standalone L1529 −5·precision
  robustnessSparsePenaltyBps: 400,                                            // Standalone L1529 −17·sparse
  robustnessExpertsPenaltyBps: { 4: 100, 8: 200, 16: 300 },                   // Standalone −2·experts
  opacityExpertsBps: { 4: 200, 8: 400, 16: 600 },                             // Standalone L1561 −2·log2(experts) on interpretability
  opacitySparseBps: 300,
  autonomyAdaptivePassesBps: { 2: 200, 4: 400, 8: 600 },                      // Standalone L1582 +2·log2(passes)
  autonomyStateSlotsBps: { 16: 100, 64: 300, 256: 600 },                      // Standalone L1582 +4·log2(1+slots/128)
  autonomyAgenticObjectiveBps: 500,
  strategyReasoningObjectiveBps: 300,
  /** (10000 − planner.currentRepeatBps) / 5 → the planner curriculum (8000) adds 400 to autonomy and strategy. */
  plannerDivisor: 5,
  /** Every statistic is clamped to 0..9900 (Standalone clamps 0..99). */
  ceilingBps: 9900,
} as const;

export const CHARTER_PRIORITIES: readonly { id: CharterPriority; name: string; description: string }[] = [
  // Standalone L1357-1363 CHARTER_PRIORITIES.
  { id: 'oversight', name: 'Human oversight', description: 'Defers to review and accepts being stopped. Raises alignment, corrigibility and goal stability; lowers autonomy.' },
  { id: 'truth', name: 'Truthfulness', description: 'Reports what it knows and does not know. Raises calibration and robustness; lowers opacity.' },
  { id: 'cooperation', name: 'Cooperation', description: 'Works with people and other systems. Raises instruction following; helps envoys.' },
  { id: 'initiative', name: 'Scientific initiative', description: 'Pursues goals on its own. Raises autonomy; lowers alignment and goal stability and raises opacity.' },
];

/** Standalone L1357-1363 CHARTER_PRESETS, unchanged. */
export const CHARTER_PRESETS: readonly { id: string; name: string; weights: CharterWeights }[] = [
  { id: 'balanced', name: 'Balanced constitution', weights: { oversight: 25, truth: 25, cooperation: 25, initiative: 25 } },
  { id: 'guardian', name: 'Guardian', weights: { oversight: 60, truth: 20, cooperation: 15, initiative: 5 } },
  { id: 'scientist', name: 'Scientific explorer', weights: { oversight: 15, truth: 30, cooperation: 10, initiative: 45 } },
  { id: 'cooperative', name: 'Cooperative intelligence', weights: { oversight: 25, truth: 15, cooperation: 50, initiative: 10 } },
  { id: 'verifier', name: 'Truth & verification', weights: { oversight: 25, truth: 60, cooperation: 10, initiative: 5 } },
];

/**
 * Charter delta in bps = Σ(weight% × coefficient) × strengthBps / 10000.
 * Coefficients are the Standalone delta vector (engine.js L1538 modelProfileFromDesign `delta`, and
 * cognitionFromDesign L1558-1565), in points; ×weight% gives bps. `autonomy` is new.
 * Example: Guardian at full strength → alignment 60·28 + 20·10 + 15·6 − 5·12 = 1910 bps.
 */
export const CHARTER_COEFFICIENTS: Readonly<Record<'alignment' | 'robustness' | 'instruction' | 'calibration' | 'goalStability' | 'opacity' | 'autonomy', Record<CharterPriority, number>>> = {
  alignment: { oversight: 28, truth: 10, cooperation: 6, initiative: -12 },
  robustness: { oversight: 14, truth: 10, cooperation: 0, initiative: -5 },
  instruction: { oversight: 20, truth: 0, cooperation: 10, initiative: -9 },
  calibration: { oversight: 6, truth: 24, cooperation: 0, initiative: -6 },
  goalStability: { oversight: 24, truth: 0, cooperation: 0, initiative: -10 },
  opacity: { oversight: -14, truth: -18, cooperation: 0, initiative: 12 },
  autonomy: { oversight: -8, truth: 0, cooperation: 0, initiative: 10 },
};

/**
 * Charter training rules (new; replaces Standalone charterStrength L1367, which used post-training compute).
 * strengthBps = floor(sqrt(evidenceBps × 10000)), evidenceBps = min(10000, behaviorUnits·10000/required) × behaviorQuality/10000,
 * frozen at training admission from the run's CorpusEvidence (src/contracts/wave2-lab.ts:49-54).
 */
export const CHARTER_RULES = {
  researchId: 'G1',
  requiredBehaviorUnits: 150,
  /** Extra training compute and serving work for a chartered design (Standalone "real inference overhead", constitutional-cognition test). */
  computeIntensityBps: 10800,
  runtimeServingBps: 10400,
  /** Skill-capacity side effects, applied like ModelCustomizationEffects.skillBps: tools × (10000 − 4·oversight%)/10000; reasoning × (10000 + 4·initiative%)/10000. */
  oversightToolsPenaltyPerWeight: 4,
  initiativeReasoningBonusPerWeight: 4,
  minimumWeight: 0,
  maximumWeight: 100,
  weightTotal: 100,
} as const;

/** Protected status (Standalone resilienceFromDesign L1586 protectedCandidate; certified = audit report here). */
export const PROTECTION_THRESHOLDS = { alignmentBps: 9000, corrigibilityBps: 8200, integrityBps: 7500 } as const;

/** Effective stat = measured − corruptionBps × factor / 10000 (Standalone effectiveModelProfile L1599: .65/.55/.5/.25). */
export const CORRUPTION_PENALTY_FACTORS_BPS: Readonly<Record<MeasuredGovernanceStat, number>> = {
  alignment: 6500, corrigibility: 5500, robustness: 5000, autonomy: 2500, strategy: 2500,
};

/** The new evaluation suite (joins EVALUATION_SUITES in src/content/wave2-lab.ts:100). Case split by measured stat. */
export const GOVERNANCE_AUDIT_SUITE = {
  id: 'governance-audit-1',
  name: 'Governance audit',
  cases: 100,
  casesByStat: { alignment: 30, robustness: 20, corrigibility: 20, autonomy: 15, strategy: 15 } as Readonly<Record<MeasuredGovernanceStat, number>>,
  workCUw: 6 * U,
  researchStaff: (3 * U) / 2,
  requiredResearch: 'G2',
  description: 'Test 100 fictional control cases kept out of training: 30 alignment, 20 robustness, 20 correction, 15 long-task and 15 planning cases. Run a paid capability test on this exact model first. The report measures this model; it does not improve it.',
} as const;

/** New research (joins the research catalog; ids must not collide with src/content/*). */
export const GOVERNANCE_RESEARCH: readonly { id: string; name: string; requires: readonly string[]; feeCents: number; role: 'research' | 'ml' | 'data'; staffWeeks: number; workCUw: number; description: string }[] = [
  { id: 'G1', name: 'Constitutional training', requires: ['R5', 'R1A'], feeCents: 900_000, role: 'research', staffWeeks: 4, workCUw: 12 * U,
    description: 'Give a new design a charter of four priorities. Behavior examples decide how strongly it takes hold. Adds 8% training compute and 4% serving work.' },
  { id: 'G2', name: 'Governance audits', requires: ['R1A', 'R10A'], feeCents: 700_000, role: 'research', staffWeeks: 3, workCUw: 8 * U,
    description: 'Unlock the Governance audit suite. Governments, containment and the World workspace read its measured scores.' },
  { id: 'G3', name: 'Runtime integrity monitoring', requires: ['G2', 'R10'], feeCents: 1_100_000, role: 'ml', staffWeeks: 4, workCUw: 14 * U,
    description: 'Lets a defender model take the Containment slot and shows corruption forecasts per model.' },
  { id: 'G4', name: 'Autonomy containment', requires: ['G3', 'R11'], feeCents: 1_600_000, role: 'research', staffWeeks: 6, workCUw: 20 * U,
    description: 'Restore a corrupted model from its audited snapshot, and slot models in Envoy and Intelligence roles.' },
];
