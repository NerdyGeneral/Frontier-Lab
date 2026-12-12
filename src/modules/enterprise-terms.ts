import type { BusinessCustomerDefinition, CommercialContract, CommercialContractKind } from '../contracts/wave3-commerce';
import { COMMERCE_RULES } from '../content/wave3-commerce';
import { canonicalStateHash } from '../core/canonical';
import { mulDiv } from '../core/math';

/** Prices and requirements for a new agreement, before workload and audit premiums.
 * Each customer still occupies one organization, regardless of the number of teams. */
export function enterpriseTerms(customer: BusinessCustomerDefinition, kind: CommercialContractKind, expanded = false, nativeUpkeep = 0) {
  const hosted = kind === 'private-hosted';
  const price = hosted ? customer.hostedWeeklyCents : customer.licenseWeeklyCents;
  return {
    minimumScoreBps: customer.minimumScoreBps + (expanded ? 500 : 0),
    minimumReliabilityBps: Math.max(customer.minimumReliabilityBps, expanded ? 9200 : 0),
    weeklyPriceCents: expanded ? mulDiv(price, hosted ? 22 : 20, 10) : price,
    setupFeeCents: (hosted ? customer.hostedSetupCents : customer.licenseSetupCents) * (expanded ? 3 : 1),
    weeklyRequests: hosted ? customer.weeklyRequests * (expanded ? 3 : 1) : 0,
    requiredDeliveryStaff: (hosted ? COMMERCE_RULES.privateDeploymentStaff : COMMERCE_RULES.licenseDeliveryStaff) * (expanded ? 2 : 1),
    supportStaffPerWeek: COMMERCE_RULES.supportStaffPerOrganization * (expanded ? 2 : 1),
    dataStaffPerWeek: hosted ? COMMERCE_RULES.retrievalDataStaffPerOrganization * (expanded ? 3 : 1) + nativeUpkeep : 0,
    slaBps: Math.max(customer.slaBps, expanded ? 9950 : 0),
  };
}

/** Check the agreement against what was accepted, even after a board rebalance. */
export function amendmentProofId(c: CommercialContract) {
  return 'renewal:' + c.companyId + ':' + c.id + ':' + c.generation + ':' + canonicalStateHash({
    change: c.amendment, terms: expansionProofId(c), signedWeek: c.signedWeek,
  });
}

export function expansionProofId(c: CommercialContract) {
  const { modelId, contractKind, weeklyPriceCents, setupFeeCents, requiredDeliveryStaff, weeklyRequests,
    reservedWorkCUw, reservedMemoryMU, servingHeadroomBps, dataStaffPerWeek, supportStaffPerWeek,
    termWeeks, slaBps, slaPenaltyBps, breachServiceBps, breachLimit } = c;
  return 'business-expanded:' + c.companyId + ':' + c.id + ':' + c.generation + ':' + canonicalStateHash({
    modelId, contractKind, weeklyPriceCents, setupFeeCents, requiredDeliveryStaff, weeklyRequests,
    reservedWorkCUw, reservedMemoryMU, servingHeadroomBps, dataStaffPerWeek, supportStaffPerWeek,
    termWeeks, slaBps, slaPenaltyBps, breachServiceBps, breachLimit,
  });
}
