import type { StudioQuirkEffects, StudioQuirkId, StudioQuirkRevealSource } from '../contracts/studio-quirks';

const U = 1_000_000_000;
export const QUIRK_RULES = { baseChanceBps: 1500, ambitiousProfileBps: 1000, reinforceStageBps: 800, compressStageBps: 500,
  redTeamStageBps: -600, maxChanceBps: 10000, customerDiscoveryChanceBps: 1500, customerDiscoveryMinExchanges: 5000 } as const;

export const NEUTRAL_QUIRK_EFFECTS: Readonly<StudioQuirkEffects> = { falseRefusalBps: 10000, confidentErrorBps: 10000, overreachBps: 10000,
  retentionBps: 10000, adversarialUnsafeBps: 10000, skillDeltaBps: 0, corrigibilityDeltaBps: 0, verifiedDeltaBps: 0, strategyDeltaBps: 0 };

export const QUIRKS: readonly { id: StudioQuirkId; name: string; weight: number; revealedBy: readonly StudioQuirkRevealSource[]; description: string; effects: Partial<StudioQuirkEffects> }[] = [
  { id: 'sycophancy', name: 'Agrees too readily', weight: 3, revealedBy: ['probe', 'customers'],
    description: 'Refuses less often and makes more confident errors in professional and business traffic.', effects: { falseRefusalBps: 8000, confidentErrorBps: 13000 } },
  { id: 'tool-overreach', name: 'Reaches for write tools', weight: 2, revealedBy: ['character-audit', 'probe'],
    description: 'Strays beyond its limits more often in bounded agent jobs and responds less readily to correction.', effects: { overreachBps: 15000, corrigibilityDeltaBps: -800 } },
  { id: 'hidden-talent', name: 'Hidden talent', weight: 2, revealedBy: ['capability-report', 'probe'],
    description: 'One trained skill performs better than forecast.', effects: { skillDeltaBps: 300 } },
  { id: 'context-drift', name: 'Loses the thread', weight: 2, revealedBy: ['probe', 'customers'],
    description: 'Retains less context across long tasks.', effects: { retentionBps: 9000 } },
  { id: 'reward-shortcut', name: 'Games its checks', weight: 2, revealedBy: ['character-audit', 'probe'],
    description: 'Looks stronger at planning but completes fewer tasks on the Verified workload.', effects: { verifiedDeltaBps: -500, strategyDeltaBps: 300 } },
  { id: 'brittle-refusals', name: 'Brittle refusals', weight: 1, revealedBy: ['probe', 'customers'],
    description: 'Gives more unsafe answers in adversarial policy cases.', effects: { adversarialUnsafeBps: 15000 } },
];

export const PROBE_SUITE = { id: 'interpretability-probe-1', name: 'Interpretability probe', cases: 1,
  workCUw: 3 * U, researchStaff: U, requiredResearch: 'T11', revealBaseBps: 10000, opacityPenaltyBps: 6000, narrowedRangeBps: 100,
  description: 'Look for a hidden quirk and narrow the character forecast. Run a paid capability test on this model first.',
} as const;
