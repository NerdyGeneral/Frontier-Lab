import type { DesignDomain } from './model-design';

export type SystemsChallengeFormat = 'cost' | 'memory' | 'retention' | 'verification';
export type SystemsChallengeSuiteId = 'systems-cost-1' | 'systems-memory-1' | 'systems-retention-1' | 'systems-verification-1';
export type ModelChallengeTier = 'applied' | 'frontier' | 'horizon' | 'systems-cost' | 'systems-memory' | 'systems-retention' | 'systems-verification';
export type ModelChallengeSuiteId = 'challenge-applied-1' | 'challenge-frontier-1' | 'challenge-horizon-1' | SystemsChallengeSuiteId;
export interface ModelChallengeAdmission {
  tierId: ModelChallengeTier;
  benchmarkVersion: 1;
  modelFingerprint: string;
  /** The candidate's stored identity (`ModelVersion.identityFingerprint`) at admission. */
  identityFingerprint: string;
  baselineReportId: string;
  previousAchievementReportId: string | null;
  admittedWeek: number;
}
export interface ModelChallengeReceipt {
  admission: ModelChallengeAdmission;
  passedCases: number;
  totalCases: number;
  requiredPasses: number;
  minimumPassesPerSkill: number;
  skills: Record<DesignDomain, { passed: number; total: number }>;
  passed: boolean;
  earnedTitle: string | null;
  /** What this result earned beyond the title, as it stood when the report completed. Null for a
   * failed attempt and for tiers whose reward is what they unlock (the systems challenges). */
  reward: ModelChallengeReward | null;
}
/** The standing reward of a title-only challenge tier. */
export interface ModelChallengeReward {
  /** Public trust gained once, in the week the title is earned. */
  trustGainBps: number;
  /** Standing acquisition bonus (added to 10000 bps) on the holder's offers that serve a model with a
   * paid capability report. Only the holder's best reward applies. */
  offerValueBonusBps: number;
}

