import type { GameState } from '../contracts/types';
import type { CommercialServiceTerms } from '../contracts/wave3-commerce';

/** Batch D1 backfill for the 1.0.0-alpha.3 to 1.0.0-alpha.4 step: commercial contracts,
 * retrieval indexes and rival research licenses start storing the terms they were signed or
 * installed with. Every number below is a frozen copy of the alpha.3 tables (they had not
 * changed since 1.0.0-alpha.1), so this step gives the same result forever, whatever the
 * live tables say later. Fields that are already present are left alone. */

/** BUSINESS_CUSTOMERS and PRIVATE_APPLIANCE_BUYER term and SLA in alpha.3, by customer id. */
const ALPHA_3_CUSTOMER_TERMS: Readonly<Record<string, Pick<CommercialServiceTerms, 'termWeeks' | 'slaBps'>>> = {
  'aster-services': { termWeeks: 12, slaBps: 9800 },
  'northline-operations': { termWeeks: 12, slaBps: 9900 },
  'vector-studio': { termWeeks: 12, slaBps: 9800 },
  'meridian-analysis': { termWeeks: 12, slaBps: 9900 },
  'cedar-records': { termWeeks: 12, slaBps: 9900 },
};
/** COMMERCE_RULES in alpha.3. */
const ALPHA_3_COMMERCE = { slaPenaltyBps: 1000, breachServiceBps: 9000, consecutiveBreaches: 2, retrievalDataStaffPerOrganization: 100_000_000 } as const;
/** LICENSE_WEEKS (src/modules/rival-deals.ts) in alpha.3. */
const ALPHA_3_LICENSE_WEEKS = 4;

/** Fills, in place, each commercial contract's term length, SLA, SLA penalty, breach
 * threshold and breach limit; each retrieval index's data staff per organization; and each
 * rival research license's term. Safe on a state that holds none of these records. A
 * contract whose customer alpha.3 did not know is left for validation to refuse. */
export function backfillAlpha4Contracts(state: GameState): void {
  const products = state.slices.products;
  for (const contract of Object.values(products.commercialContracts ?? {})) {
    const customer = ALPHA_3_CUSTOMER_TERMS[contract.customerId];
    if (!customer) continue;
    contract.termWeeks ??= customer.termWeeks;
    contract.slaBps ??= customer.slaBps;
    contract.slaPenaltyBps ??= ALPHA_3_COMMERCE.slaPenaltyBps;
    contract.breachServiceBps ??= ALPHA_3_COMMERCE.breachServiceBps;
    contract.breachLimit ??= ALPHA_3_COMMERCE.consecutiveBreaches;
  }
  for (const installation of Object.values(products.retrievalInstalls ?? {})) {
    installation.dataStaffPerOrganization ??= ALPHA_3_COMMERCE.retrievalDataStaffPerOrganization;
  }
  for (const license of Object.values(state.slices.research.rivalLicenses ?? {})) {
    license.termWeeks ??= ALPHA_3_LICENSE_WEEKS;
  }
}
