import type { ConsumerSessionHistory } from './wave18-sessions';
import type { CommandPayload } from './types';

export type MarketSegmentId = 'casual' | 'regular' | 'heavy' | 'professional' | 'developers' | 'business';
export type ProductKind = 'basic-chat' | 'developer-api' | 'business-docs';
export interface ProductFeatures { memory: boolean; extendedContext: boolean; deepReasoning: boolean }
export interface SegmentDefinition {
  id: MarketSegmentId; name: string; market: 'consumer' | 'developer' | 'business';
  population: number; exchanges: number; referencePriceCents: number;
  minConversationBps: number; minDocumentsBps: number; minCodingBps: number; minReliabilityBps: number;
  errorToleranceBps: number; difficultyBps: number; shoppingBps: number; churnBps: number;
  trialExchanges: number;
}
export interface MarketCarries { conversion: number; churn: number; reach: number }
export interface RivalState {
  serviceReview?: { previous: string; candidate: string; start: number; paid: number; revenue: number };
  avoid?: { modelId: string; until: number };
  lastPaid?: number;
  lastBill?: number;
  campaign?: import('./market-dynamics').RivalCampaign;
  companyId: string; style: 'frontier' | 'efficient' | 'enterprise'; interval: number;
  reserveWeeks: number; nextPlanWeek: number; lastPriceWeek: number;
  publicActivity: string; lastActionWeek: number; withdrawn: boolean;
}
export interface Wave2MarketFields {
  companyTrustBps: Record<string, number>;
  carries: Record<string, MarketCarries>;
  shopperCarry: Record<string, number>;
  rivals: Record<string, RivalState>;
  returnedNextWeek: Record<string, number>;
}
export interface SegmentUsage {
  sessionHistory?: ConsumerSessionHistory;
  segmentId: MarketSegmentId; accounts: number; requestedWork: number;
  errorBps: number; requestedExchanges: number;
}
export interface TokenMeter {
  inputTokens: number; outputTokens: number; internalTokens: number;
  inputPriceCentsPerMillion: number; outputPriceCentsPerMillion: number;
  physicalWork: number; ownedVariableCostCents: number;
  billCarryIn?: number; billCarryOut?: number;
}
/** What one week of ordinary (non-canary) serving was computed with, stored on the usage so
 * the week reconciles with its own record whatever the meters, price tables or model
 * effects say later. Every quantity is per request (one exchange) unless named otherwise.
 * A new stored input that shapes a week's customer outcome (for example a model statistic)
 * is added here, bounded in `assertUsageMeter` (src/core/wave2-market-validation.ts) and
 * filled for older saves in src/core/migrations-alpha4-markets.ts. */
export interface UsageMeter {
  /** Work of one request at the week's standard meter: trials, evidence and guardrail checks. */
  requestWork: number;
  /** Work of one paid request. Equal to `requestWork` unless retained sessions add context. */
  paidRequestWork: number;
  /** Tokens of one paid request. */
  inputTokens: number; outputTokens: number; internalTokens: number;
  /** The contract price and per-account request allowance in force that week. */
  weeklyPriceCents: number; allowance: number;
}
export type Wave2ProductCommand =
  | { kind: 'set_product_features'; productId: string; features: ProductFeatures }
  | { kind: 'upgrade_product'; productId: string; modelId: string };
export interface PlannedCommand { companyId: string; payload: CommandPayload }
