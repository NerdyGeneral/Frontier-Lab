import type { ChapterId } from './strategic-variety';

export type CompanyWorldId = 'responsive-market' | 'local-market' | 'continuity-market' | 'verification-market';
export type ResearchProgramId = 'efficient-systems' | 'persistent-systems' | 'verified-systems';
export type CompanyAmbitionId = 'efficient-provider' | 'private-provider' | 'verified-provider' | 'silicon-supplier';

export type ResearchProgramCommand =
  | { kind: 'start_research_experiment'; programId: ResearchProgramId; modelId: string }
  | { kind: 'cancel_research_experiment'; experimentId: string };

/** A paid, immutable experiment protocol. Old model and benchmark receipts are never rewritten. */
export interface ResearchExperimentTerms {
  version: 1;
  stage: number;
  worldId: CompanyWorldId;
  origin: 'garage' | 'university' | 'consultancy';
  chapterIds: ChapterId[];
  feeCents: number;
  requiredWork: number;
  requiredStaff: number;
  concurrentSessions: number;
  minimumQualityBps: number;
  minimumReliabilityBps: number;
  maximumServingMicroCUw: number;
  maximumMemoryMU: number;
  maximumLatencyBps: number;
  minimumRetentionBps: number;
  minimumVerifiedBps: number;
}
export interface ResearchExperimentGrant {
  week: number;
  work: number;
  physicalWork: number;
  staff: number;
}
export interface ResearchExperiment {
  id: string;
  commandId: string;
  programId: ResearchProgramId;
  companyId: string;
  modelId: string;
  modelFingerprint: string;
  baselineReportId: string;
  startedWeek: number;
  terms: ResearchExperimentTerms;
  completedWork: number;
  physicalWork: number;
  completedStaff: number;
  grants: ResearchExperimentGrant[];
  status: 'running' | 'complete' | 'cancelled';
  cancellation?: { commandId: string; week: number };
  completedWeek: number | null;
  availableWeek: number | null;
  passed: boolean | null;
  lastBottleneck: string;
}
export interface CompanyChapterProof {
  week: number;
  sourceKind: 'product' | 'contract' | 'commission';
  sourceId: string;
  modelId: string;
  reportIds: string[];
  billedCents: number;
  fulfillmentBps: number;
  revenueCents: number;
  operatingExpenseCents: number;
  efficient: boolean;
  efficiencyReason: string;
  efficiencyInstallationId: string | null;
  secondaryModelId: string | null;
}
export interface CompanyChapterTrack {
  /** The consecutive weeks this streak needs, fixed when the streak starts. */
  requiredWeeks: number;
  progress: CompanyChapterProof[];
  achievement: { earnedWeek: number; proof: CompanyChapterProof[] } | null;
}
/** A settled week's ambition metrics, as measured. */
export interface CompanyAmbitionWeekMetrics {
  week: number;
  revenueCents: number;
  operatingExpenseCents: number;
  cashCents: number;
  baseCostCents: number;
  arrearsCents: number;
  serviceBps: number;
  efficientBilledCents: number;
  privateBilledCents: number;
  verifiedBilledCents: number;
  hardwareDeliveries: number;
  hardwareRevenueCents: number;
  hardwareCostCents: number;
  programLevels: Record<ResearchProgramId, number>;
}
/** A settled week as saved: its metrics and the ambitions it qualified for under the rules
 * of that week. Later rule changes never re-judge a saved week. */
export interface CompanyAmbitionWeek extends CompanyAmbitionWeekMetrics {
  qualifiedAmbitions: CompanyAmbitionId[];
}
export interface CompanyAmbitionAchievement {
  earnedWeek: number;
  /** The consecutive qualifying weeks the ambition required when it was earned. */
  requiredWeeks: number;
  proof: CompanyAmbitionWeek[];
}
export interface CompanyProgression {
  version: 1;
  activatedWeek: number;
  worldId: CompanyWorldId;
  chapters: Partial<Record<ChapterId, CompanyChapterTrack>>;
  experiments: Record<string, ResearchExperiment>;
  ambitionHistory: CompanyAmbitionWeek[];
  ambitions: Partial<Record<CompanyAmbitionId, CompanyAmbitionAchievement>>;
}
