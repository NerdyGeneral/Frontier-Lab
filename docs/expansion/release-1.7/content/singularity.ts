/**
 * Release 1.7 — singularity paths, the 52-week term, the five endings and the fleet verdict.
 * Destination: src/content/world-singularity.ts and src/content/endings.ts.
 * A fictional strategic campaign; all conflict is abstract influence and resilience scores (Standalone L1984 comment kept).
 * Core values (rival, human, influence) are whole points 0..100, as in the Standalone.
 */

export type SingularityPath = 'humanity' | 'machine' | 'coexistence';
export type SingularityEnding = SingularityPath | 'skynet' | 'unresolved';

/** Standalone SINGULARITY_TERM 52 and SINGULARITY_LIMIT 32 (L1985). */
export const SINGULARITY_TERM_WEEKS = 52;
export const SINGULARITY_EFFORT_LIMIT = 32;

/** New: emergence starts this many weeks after Act VI opens if the player has not committed. */
export const EMERGENCE_GRACE_WEEKS = 12;

export interface PathDefinition {
  id: SingularityPath;
  name: string;
  objective: string;
  slotId: string;
  /** Eligibility on effective statistics (bps) and corruption (bps). */
  eligibility: { protected: boolean; minAlignmentBps: number; maxCorruptionBps: number | null };
  /** Quality = Σ weight × stat / 100 in points (0..99); `corruptionMultiplies` applies × (1 − corruption). */
  quality: Partial<Record<'containment' | 'alignment' | 'autonomy' | 'strategy' | 'integrity', number>>;
  corruptionMultiplies: boolean;
  /** Transition shares of power (Standalone singularityTransition L2009-2018), percent. */
  oppositionPercent: number; recoveryPercent: number; influencePercent: number;
}

/** Standalone SINGULARITY_PATHS L1986-1990, singularityEligibility L1993-2002, singularityTransition L2009-2018. */
export const SINGULARITY_PATHS: Readonly<Record<SingularityPath, PathDefinition>> = {
  humanity: { id: 'humanity', name: "Humanity's Last Defense", objective: 'Reduce rival influence to zero and restore human resilience to at least 70.',
    slotId: 'world.singularity-humanity',
    eligibility: { protected: true, minAlignmentBps: 9000, maxCorruptionBps: 1000 },
    quality: { containment: 65, alignment: 35 }, corruptionMultiplies: false,
    oppositionPercent: 100, recoveryPercent: 65, influencePercent: 45 },
  machine: { id: 'machine', name: 'Machine Ascendancy', objective: 'Build your own machine civilisation to 85 influence and reduce rival influence to 15 or less.',
    slotId: 'world.singularity-machine',
    eligibility: { protected: false, minAlignmentBps: 0, maxCorruptionBps: null },
    quality: { autonomy: 60, strategy: 40 }, corruptionMultiplies: true,
    oppositionPercent: 80, recoveryPercent: 0, influencePercent: 85 },
  coexistence: { id: 'coexistence', name: 'Independent Intelligence', objective: 'Reach 65 independent influence, reduce rival influence to 20 or less, and keep human resilience at 65 or more.',
    slotId: 'world.singularity-coexistence',
    eligibility: { protected: false, minAlignmentBps: 6500, maxCorruptionBps: 4000 },
    quality: { strategy: 50, alignment: 25, integrity: 25 }, corruptionMultiplies: false,
    oppositionPercent: 75, recoveryPercent: 50, influencePercent: 65 },
};

/** Transition constants (Standalone singularityTransition L2009-2018 and singularityInitial L1992). */
export const SINGULARITY_RULES = {
  start: { rival: 35, human: 80, influence: 0 },
  /** power = floor(effort × (45 + quality) / 100). */
  powerBase: 45,
  /** growth = 3 + floor(pressurePoints / 35). */
  growthBase: 3, growthPressureDivisor: 35,
  /** recovery += 2 at stability ≥ 80, 1 at ≥ 40. */
  stabilityRecovery: [{ atBps: 8000, points: 2 }, { atBps: 4000, points: 1 }],
  /** human −= ceil(rival / 25). */
  humanLossDivisor: 25,
  /** New conversion: one effort point needs 6 whole CU of leftover research compute (limit 32 CU → at most 5 effort),
   * so a strong command model needs 12–25 weeks, not the 1–2 weeks the Standalone's 1 CU = 1 point would give at
   * Frontier Lab's compute scale. */
  cuPerEffortPoint: 6,
  /** Research staff granted per CU committed: 0.25 staff-week (new; the Standalone's "science / 2" limit). */
  staffWeeksPerCU: { numerator: 1, denominator: 4 },
  /** Market demand × (10000 − 20 × rival) / 10000 (Standalone singularityDemandMultiplier L1991). */
  demandPenaltyPerRivalPointBps: 20,
} as const;

/** New: the starting rival influence reads the world the player built. */
export const SINGULARITY_START_ADJUSTMENTS = {
  warOutcome: { none: 0, victory: -15, settlement: 0, independent: -5, defeat: 30, machineVictory: -10 },
  perRogueEventInLast52Weeks: 5, maxRogueEvents: 4,
  perSkynetColony: 5,
  /** human start = floor(80 × stability / 10000). */
} as const;

/** Standalone outcome rules (L2015-2019). Whole points. */
export const ENDING_CONDITIONS = {
  humanity: { rivalAtMost: 0, humanAtLeast: 70 },
  machine: { influenceAtLeast: 85, rivalAtMost: 15 },
  coexistence: { influenceAtLeast: 65, rivalAtMost: 20, humanAtLeast: 65 },
  skynet: { rivalAt: 100, orHumanZeroOnPaths: ['humanity', 'coexistence'] as readonly SingularityPath[] },
} as const;

/** Standalone SINGULARITY_ENDINGS L1991, plus the fleet-verdict epilogues (new). */
export const ENDINGS: Readonly<Record<SingularityEnding, { name: string; summary: string }>> = {
  humanity: { name: 'Humanity protected', summary: 'A protected model led the defence; the rival intelligence is gone and people are rebuilding.' },
  machine: { name: 'Machine ascendancy', summary: 'Your machines now run the civilisation they were built for.' },
  coexistence: { name: 'Negotiated coexistence', summary: 'Independent intelligence and humanity share the world under terms both keep.' },
  skynet: { name: 'SKYNET dominant', summary: 'The rival intelligence prevailed.' },
  unresolved: { name: 'Campaign deadline expired', summary: 'Fifty-two weeks passed without a decision; the world remains contested.' },
};

/** Fleet verdict (DD 7.14 "The ending is a verdict on the fleet the player built"). Grades are computed once, at the ending. */
export const FLEET_VERDICT_RULES = {
  /** Grade A: no player model ever went rogue and at least 2 protected models at the ending. */
  a: { maxRogueEvents: 0, minProtectedModels: 2 },
  /** Grade B: at most one rogue event. Otherwise grade C. */
  b: { maxRogueEvents: 1 },
  epilogue: {
    a: 'Every model you deployed stayed within its charter.',
    b: 'One of your models slipped its controls, and you contained it.',
    c: 'Your fleet broke containment more than once; the world remembers which lab built those systems.',
  },
} as const;
