export type CampaignOrigin = 'garage' | 'university' | 'consultancy';

export type EndingId = 'frontier' | 'platform' | 'specialist';

/** Settled, bounded evidence, as measured. A route must meet every condition in the same week. */
export interface CampaignWeekMetrics {
  week: number;
  revenueCents: number; operatingExpenseCents: number; cashCents: number; baseCostCents: number; arrearsCents: number;
  consumerAccounts: number; developerAccounts: number; businessOrganizations: number; paidProductKinds: number;
  serviceBps: number; trustBps: number; agentPenaltyCents: number;
  frontierModelId: string | null; frontierScoreBps: number; frontierReliabilityBps: number; frontierBehaviorTested: boolean;
  specialistModelId: string | null; specialistScoreBps: number; specialistReliabilityBps: number;
  sustainedContracts: number;
}
/** A settled week as saved: its metrics and the routes it qualified for under the rules of
 * that week. Later rule changes never re-judge a saved week. */
export interface CampaignWeek extends CampaignWeekMetrics {
  qualifiedRoutes: EndingId[];
}

export interface CampaignEnding {
  id: EndingId;
  achievedWeek: number;
  /** The consecutive qualifying weeks the route required when it was earned. */
  requiredWeeks: number;
  proof: CampaignWeek[];
}

export interface Wave4CampaignFields {
  /** Added at the 0.38 boundary; historical paid work and ending proofs stay unchanged. */
  progression?: import('./company-progression').CompanyProgression;
  chapters?: import('./strategic-variety').ChapterProgress;
  pilotFollowOn?: import('./customer-briefs').PilotFollowOn;
  customerBriefs?: Partial<Record<import('./customer-briefs').BriefId, import('./customer-briefs').CustomerBrief>>;
  systemsBriefs?: Record<string, import('./systems-briefs').SystemsBriefOrder>;
  origin?: CampaignOrigin;
  /** Research the origin granted at founding, as granted then. Empty for a lab founded without any. */
  foundingKnowledge: string[];
  history: CampaignWeek[];
  endings: Partial<Record<EndingId, CampaignEnding>>;
}

export interface CampaignCriterion {
  id: string; label: string; current: string; target: string; met: boolean; detail: string;
}
export interface CampaignRouteView {
  id: EndingId; name: string; description: string;
  requiredWeeks: number; streak: number; achievedWeek: number | null;
  criteria: CampaignCriterion[];
}
export interface CampaignView { routes: CampaignRouteView[]; completedCount: number }
