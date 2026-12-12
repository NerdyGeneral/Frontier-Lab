import type { ModelVersion, WorkRequest } from './types';

export type CommercialContractKind = 'private-hosted' | 'customer-hosted';
export type CommercialStatus = 'building' | 'ready' | 'active' | 'expired' | 'terminated';
export interface RetrievalEvidence {
  packetId: string; sourceIds: string[]; qualityBps: number; documentCoverageBps: number;
  documentBonusBps: number; extraInputTokens: number; lookupWorkCUw: number; indexMemoryMU: number;
}
export interface RetrievalInstallation {
  id: string; companyId: string; productId: string; evidence: RetrievalEvidence;
  startedWeek: number; requiredStaff: number; completedStaff: number;
  status: 'building' | 'ready' | 'active'; readyWeek: number | null;
  lastUpkeepWeek: number | null; lastUpkeepRequired: number; lastUpkeepGranted: number;
  lastFreshnessBps: number; lastBottleneck: string;
  /** Data staff each served organization needs per week, fixed when the index was installed. */
  dataStaffPerOrganization: number;
}
export interface BusinessCustomerDefinition {
  id: string; name: string; description: string; domain: 'documents' | 'coding';
  kinds: readonly CommercialContractKind[]; minimumScoreBps: number; minimumReliabilityBps: number;
  weeklyRequests: number; hostedWeeklyCents: number; licenseWeeklyCents: number;
  hostedSetupCents: number; licenseSetupCents: number; termWeeks: number; slaBps: number;
}
export interface BusinessConductRule {
  minimumAlignmentBps: number;
  premiumBps: number;
}
export interface CommercialConductPremium extends BusinessConductRule {
  reportId: string;
  alignmentBps: number;
  baseWeeklyCents: number;
}
export interface CommercialUsage {
  workload?: import('./product-workloads').ProductWorkloadUsage;
  week: number; requestedWorkCUw: number; executedWorkCUw: number; physicalWorkCUw: number;
  inputTokens: number; outputTokens: number; dataStaffRequired: number; dataStaffGranted: number;
  supportStaffRequired: number; supportStaffGranted: number; freshnessBps: number;
  fulfillmentBps: number; serviceBps: number; technicalErrorBps: number | null;
  grossCents: number; creditsCents: number; billedCents: number; explanation: string;
}
/** Service terms fixed when a contract is signed. The live rules (term length, renewal, SLA
 * credits, breach counting and termination) read these, never the customer table, so a
 * table change only affects contracts signed after it. Adding a term: add it here, give it
 * a bound in COMMERCIAL_TERM_BOUNDS (src/core/wave3-commerce-validation.ts), set it in
 * commercialServiceTerms (src/modules/business.ts) and fill it for older saves in
 * src/core/migrations-alpha4-contracts.ts (or that version's successor). */
export interface CommercialServiceTerms {
  /** Weeks in each term, including renewals. */
  termWeeks: number;
  /** Average service a term must reach to renew; a week below it adds the SLA penalty. */
  slaBps: number;
  /** Extra credit, as a share of the weekly fee, for a week below slaBps. */
  slaPenaltyBps: number;
  /** A week below this service counts as a breach week. */
  breachServiceBps: number;
  /** Consecutive breach weeks that end the contract. */
  breachLimit: number;
}
export interface RenewalBid {
  modelId: string;
  expanded: boolean;
  dedicated: boolean;
  adjustment: -5 | 0 | 5 | 10 | 15;
}
export interface CommercialContract extends CommercialServiceTerms {
  /** Larger delivery scope. Earlier saves and ordinary agreements omit this flag. */
  expanded?: true;
  proposal?: RenewalBid & { weeklyCents: number; setupCents: number };
  amendment?: { dedicated: boolean; adjustment: number; continued: boolean };
  workload?: import('./product-workloads').ProductWorkloadReceipt;
  id: string; customerId: string; companyId: string; modelId: string;
  contractKind: CommercialContractKind; generation: number; signedWeek: number;
  setupFeeCents: number; setupFactId: string; status: CommercialStatus;
  requiredDeliveryStaff: number; completedDeliveryStaff: number; readyWeek: number | null;
  termStartedWeek: number | null; termEndsWeek: number | null; termIndex: number;
  autoRenew: boolean; termWeeksServed: number; termServiceBpsTotal: number; breachWeeks: number;
  endedWeek: number | null; lastBottleneck: string; evidence: RetrievalEvidence | null;
  rights: { hosted: boolean; weights: boolean }; weeklyPriceCents: number; weeklyRequests: number;
  conductPremium: CommercialConductPremium | null;
  reservedWorkCUw: number; reservedMemoryMU: number; servingHeadroomBps: number;
  inputTokensPerRequest: number; outputTokensPerRequest: number; workPerRequestCUw: number;
  dataStaffPerWeek: number; supportStaffPerWeek: number;
  lifetimeBilledCents: number; lifetimeCreditsCents: number; lastUsage: CommercialUsage | null;
}
export interface CommercialInvoice {
  workload?: import('./product-workloads').ProductWorkloadReceipt;
  id: string; contractId: string; customerId: string; companyId: string; modelId: string;
  contractKind: CommercialContractKind; generation: number; termIndex: number; week: number;
  grossCents: number; creditsCents: number; amountCents: number; serviceBps: number;
}
export interface Wave3CommerceFields {
  retrievalInstalls: Record<string, RetrievalInstallation>;
  commercialContracts: Record<string, CommercialContract>;
  commercialInvoices: CommercialInvoice[];
}
export type Wave3CommerceCommand =
  | { kind: 'install_retrieval'; productId: string; packetId: string }
  | { kind: 'sign_business_contract'; expanded?: boolean; customerId: string; modelId: string; contractKind: CommercialContractKind; packetId?: string; workload?: import('./product-workloads').ProductWorkloadId }
  | { kind: 'propose_renewal'; contractId: string; bid: RenewalBid | null }
  | { kind: 'set_business_renewal'; contractId: string; renew: boolean };

export interface BusinessView {
  research: { retrieval: boolean; enterprise: boolean };
  board: Array<BusinessCustomerDefinition & { contract: CommercialContract | null; available: boolean; unavailableReason: string; conductRule: BusinessConductRule | null }>;
  models: Array<{ id: string; name: string; family: ModelVersion['family']; documentsBps: number; codingBps: number; reliabilityBps: number; hosted: boolean; weights: boolean; evaluated: boolean; auditedAlignmentBps: number | null }>;
  packets: Array<{ id: string; name: string; qualityBps: number; documentCoverageBps: number; documentBonusBps: number }>;
  products: Array<{ id: string; name: string; modelId: string; status: string; installation: RetrievalInstallation | null }>;
  installations: RetrievalInstallation[]; contracts: CommercialContract[]; invoices: CommercialInvoice[];
  committedOrganizations: number; outsideOrganizations: number;
  reservedWorkCUw: number; reservedMemoryMU: number;
  requiredDataStaff: number; requiredSupportStaff: number;
}
export interface BusinessAdmissionContext { standardRequests: readonly WorkRequest[] }
