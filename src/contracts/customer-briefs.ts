import type { CapabilityDomain } from './wave2-lab';
import type { AdvancedDomain } from './advanced-skills';

export const SPECIALIST_BRIEF_IDS = ['compact-efficiency', 'visual-documents', 'long-context-review', 'support-at-scale'] as const;
export type SpecialistBriefId = typeof SPECIALIST_BRIEF_IDS[number];
export const OPTIONAL_BRIEF_IDS = ['launch-window', 'lean-service', 'research-sprint', 'model-acceptance', ...SPECIALIST_BRIEF_IDS] as const;
export type OptionalBriefId = typeof OPTIONAL_BRIEF_IDS[number];
export type BriefId = OptionalBriefId | 'consultancy-pilot';
export type CustomerBriefCommand = { kind: 'accept_customer_brief'; briefId: OptionalBriefId };

/** A specialist client's measured requirements, copied onto the brief when it is signed. */
export interface SpecialistBriefRequirements {
  minimumScores: Partial<Record<CapabilityDomain | AdvancedDomain, number>>;
  reliabilityBps: number;
  residentMU: number;
  workPerThousandCUw: number;
  requestsPerWeek: number;
  extendedContext: boolean;
  falseRefusalBps?: number;
  confidentErrorBps?: number;
}

export interface BriefBinding {
  targetId: string | null;
  contractGeneration: number;
  baselineCostCents: number;
  /** New commissions retain the selected model's paid reports and delivered client weeks. */
  specialist?: {
    version: 1;
    capabilityReportId: string;
    advancedReportId: string | null;
    deliveryWeeks: number[];
    /** The client's requirements and workload as signed. */
    requirements: SpecialistBriefRequirements;
    /** Hash of the selected model, its reports and its client workload at signing. Every
     * delivery proof posted for this brief ends with it. */
    proofIdentity: string;
  };
}

export interface PilotFollowOn {
  productId: string;
  modelId: string;
  commandId: string;
  signedWeek: number;
  endsWeek: number;
  terms: { requests: number; weeklyFeeCents: number; minimumServiceBps: number; weeks: number };
  deliveries: { week: number; served: number; paidCents: number }[];
}

export interface CustomerBrief extends BriefBinding {
  pilotModelId?: string;
  id: BriefId;
  status: 'active' | 'completed' | 'expired';
  startedWeek: number;
  deadlineWeek: number;
  finishedWeek: number | null;
  qualifyingWeeks: number;
  /** Delivery fee the client agreed to pay when the brief was accepted. */
  feeCents: number;
  /** Consecutive qualifying weeks the client asked for when the brief was accepted. */
  requiredWeeks: number;
  feedback: string;
}
