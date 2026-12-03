import type { DesignDomain } from './model-design';

export const STUDIO_QUIRK_IDS = ['sycophancy', 'tool-overreach', 'hidden-talent', 'context-drift', 'reward-shortcut', 'brittle-refusals'] as const;
export type StudioQuirkId = typeof STUDIO_QUIRK_IDS[number];
export const STUDIO_QUIRK_REVEAL_SOURCES = ['character-audit', 'probe', 'customers', 'capability-report'] as const;
export type StudioQuirkRevealSource = typeof STUDIO_QUIRK_REVEAL_SOURCES[number];
export interface StudioQuirkEffects {
  falseRefusalBps: number; confidentErrorBps: number; overreachBps: number; retentionBps: number; adversarialUnsafeBps: number;
  skillDeltaBps: number; corrigibilityDeltaBps: number; verifiedDeltaBps: number; strategyDeltaBps: number;
}
export interface StudioQuirkReveal {
  by: StudioQuirkRevealSource;
  week: number;
  modelId: string;
  reportId: string | null;
  paidExchanges: number;
  minimumExchanges: number;
}
/** The active trait and its effects are fixed when the model is created. Discovery only adds a receipt. */
export interface StudioQuirkReceipt {
  id: StudioQuirkId;
  originModelId: string;
  originFingerprint: string;
  chanceBps: number;
  skill: DesignDomain | null;
  effects: StudioQuirkEffects;
  revealSources: StudioQuirkRevealSource[];
  customerDiscovery: { minimumExchanges: number; chanceBps: number } | null;
  reveal: StudioQuirkReveal | null;
}
