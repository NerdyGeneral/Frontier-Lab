import { amendmentProofId, expansionProofId } from '../modules/enterprise-terms';
import { assertProductWorkloadReceipt, isProductWorkloadId } from '../modules/product-workloads';
import type { CommercialContract, CommercialServiceTerms, RetrievalEvidence } from '../contracts/wave3-commerce';
import type { ProductWorkloadUsage } from '../contracts/product-workloads';
import type { GameContent, GameState } from '../contracts/types';
import { RESOURCE_SCALE as U } from '../contracts/types';
import { BUSINESS_BY_ID } from '../content/wave3-commerce';
import { PRIVATE_APPLIANCE_BUYER } from '../content/wave27-appliance';
import { isKnownOrRetired } from '../content/retired-ids';
import { businessConductPrice, businessCredits, commercialConductProofId, commercialOrganizationCount, commercialWorkloadProofId, getModelCommerceRights, modelHasCommercialEvaluation, retrievalEvidence } from '../modules/business';
import { getMeasuredCharacterAudit } from '../modules/studio-character-test';
import { productRuntimeActive } from '../modules/product-runtime-availability';
import { manualModelOffline } from '../modules/world-model-availability';
import { canonicalEqual } from './canonical';
import { checkedAdd, checkedInteger, mulDiv } from './math';

const check = (condition: unknown, message: string): void => { if (!condition) throw new Error(message); };
const same = (a: unknown, b: unknown) => canonicalEqual(a, b);
const live = (contract: CommercialContract) => ['building', 'ready', 'active'].includes(contract.status);
const proportion = (granted: number, required: number) => required ? Math.min(10000, mulDiv(granted, 10000, required)) : 10000;
function record(value: unknown, name: string): void { check(!!value && typeof value === 'object' && !Array.isArray(value), name + ' must be a record.'); }
function id(value: unknown): void { check(typeof value === 'string' && value.length > 0 && value.length <= 160 && !['__proto__', 'prototype', 'constructor'].includes(value), 'Commercial identifier is invalid.'); }
function note(value: unknown): void { check(typeof value === 'string' && value.length <= 2000 && !/[\u0000-\u001f\u007f]/.test(value), 'Commercial explanation is invalid.'); }
function bps(value: number): void { checkedInteger(value); check(value <= 10000, 'Commercial percentage exceeds 100%.'); }

/* Saved records keep the terms they were signed or installed with. These are hard limits on
 * what any build could have written, not today's balance numbers. */
const LIMITS = {
  /** Retained invoices (the live rule keeps far fewer). */
  invoices: 10_000,
  /** Business organizations committed, customers, trials and returns together. */
  businessOrganizations: 1_000_000,
  /** Data staff per organization for a retrieval index, and per week for a contract. */
  staffPerOrganization: 100 * U,
} as const;

/** Bounds for each stored service term: [lowest, highest]. A new term in
 * CommercialServiceTerms must be given its bounds here (the type requires it). */
export const COMMERCIAL_TERM_BOUNDS: Readonly<Record<keyof CommercialServiceTerms, readonly [number, number]>> = {
  termWeeks: [1, 520],
  slaBps: [0, 10000],
  slaPenaltyBps: [0, 10000],
  breachServiceBps: [0, 10000],
  breachLimit: [1, 520],
};

/** Checks every stored service term of a contract against its bounds. */
export function assertCommercialServiceTerms(contract: CommercialServiceTerms): void {
  for (const [term, [lowest, highest]] of Object.entries(COMMERCIAL_TERM_BOUNDS) as [keyof CommercialServiceTerms, readonly [number, number]][]) {
    const value = contract[term]; checkedInteger(value);
    check(value >= lowest && value <= highest, `Commercial term ${term} is outside its bounds.`);
  }
}

function workloadUsage(usage: ProductWorkloadUsage): void {
  record(usage, 'Commercial workload outcome');
  check(usage.version === 1 && isProductWorkloadId(usage.id), 'Commercial workload outcome is invalid.');
  for (const value of [usage.retentionBps, usage.verifiedCompletionBps, usage.latencyBps, usage.routingQualityBps, usage.memoryMU]) checkedInteger(value);
  bps(usage.fitBps);
}

/** A business customer named by a saved record: on today's board, the appliance buyer, or retired. */
const knownCustomer = (customerId: string): boolean => isKnownOrRetired('buyers', customerId, Object.keys(BUSINESS_BY_ID));

/** Frozen business promises, finite buyers, physical execution, delivery work and posted invoice proofs. */
export function assertWave3CommerceState(state: GameState, content: GameContent): void {
  const { products, company, models } = state.slices;
  record(products.retrievalInstalls, 'Retrieval installations'); record(products.commercialContracts, 'Commercial contracts');
  check(Array.isArray(products.commercialInvoices) && products.commercialInvoices.length <= LIMITS.invoices, 'Commercial invoice history is missing or unbounded.');
  check(Object.keys(products.retrievalInstalls).length <= Object.keys(products.offers).length, 'Retrieval indexes outnumber their products.');
  const past = (week: number) => { checkedInteger(week); check(week <= state.week, 'Commercial activity comes from a future week.'); };
  const ownCompany = (companyId: string) => check(Object.hasOwn(company.companies, companyId), 'Commercial record has an unknown company.');
  // Looked up once: every posted workload proof, and the ledger by fact id.
  const workloadFacts = Object.keys(company.postedFacts).filter(id => id.startsWith('business-workload:'));
  const expansionFacts = Object.keys(company.postedFacts).filter(id => id.startsWith('business-expanded:'));
  const conductFacts = Object.keys(company.postedFacts).filter(id => id.startsWith('business-conduct:'));
  const workloadProofsOf = (companyId: string, contractId: string, generation: number) => {
    const prefix = `business-workload:${companyId}:${contractId}:${generation}:`;
    return workloadFacts.filter(id => id.startsWith(prefix));
  };
  const ledger = new Map(company.ledger.map(entry => [entry.id, entry]));
  const evidence = (snapshot: RetrievalEvidence, companyId: string) => {
    record(snapshot, 'Retrieval evidence'); id(snapshot.packetId);
    check(Array.isArray(snapshot.sourceIds) && snapshot.sourceIds.length > 0 && snapshot.sourceIds.length <= 10000, 'Retrieval evidence has no bounded source identities.');
    snapshot.sourceIds.forEach(id); check(new Set(snapshot.sourceIds).size === snapshot.sourceIds.length, 'Retrieval sources are duplicated.');
    bps(snapshot.qualityBps); bps(snapshot.documentCoverageBps); bps(snapshot.documentBonusBps);
    for (const value of [snapshot.extraInputTokens, snapshot.lookupWorkCUw, snapshot.indexMemoryMU]) checkedInteger(value);
    // The quality benefit and lookup costs are what the index was built with; the packet
    // identity, sources, quality and coverage must still be the prepared packet's.
    const packet = retrievalEvidence(state, snapshot.packetId, companyId);
    check(packet && same(snapshot.sourceIds, packet.sourceIds) && snapshot.qualityBps === packet.qualityBps && snapshot.documentCoverageBps === packet.documentCoverageBps
      && snapshot.documentBonusBps <= mulDiv(snapshot.qualityBps, snapshot.documentCoverageBps, 10000), 'Retrieval evidence, rights, quality or coverage differ from its immutable prepared packet.');
  };
  for (const [key, installation] of Object.entries(products.retrievalInstalls)) {
    record(installation, 'Retrieval installation');
    check(key === installation.productId && installation.id === 'retrieval:' + key, 'Retrieval identity differs from its product.'); ownCompany(installation.companyId);
    const product = products.offers[key];
    check(product && product.companyId === installation.companyId && product.kind === 'business-docs', 'Retrieval index is attached to a foreign or incompatible product.');
    // R6 (and R12 for a contract) were admission rules, checked when the command was accepted.
    evidence(installation.evidence, installation.companyId); past(installation.startedWeek); note(installation.lastBottleneck);
    checkedInteger(installation.completedStaff); checkedInteger(installation.requiredStaff); checkedInteger(installation.dataStaffPerOrganization);
    check(installation.requiredStaff > 0 && installation.completedStaff <= installation.requiredStaff, 'Retrieval rollout exceeded its installation work.');
    check(installation.dataStaffPerOrganization > 0 && installation.dataStaffPerOrganization <= LIMITS.staffPerOrganization, 'Retrieval upkeep rate is invalid.');
    check(['building', 'ready', 'active'].includes(installation.status), 'Unknown retrieval installation status.');
    if (installation.status === 'building') check(installation.readyWeek === null && installation.completedStaff < installation.requiredStaff, 'Unfinished retrieval is already complete or scheduled.');
    else {
      checkedInteger(installation.readyWeek!);
      check(installation.completedStaff === installation.requiredStaff && installation.readyWeek! >= installation.startedWeek + Math.ceil(installation.requiredStaff / U), 'Retrieval activated before its real installation work.');
      check(installation.status === 'ready' ? installation.readyWeek === state.week + 1 : installation.readyWeek! <= state.week, 'Retrieval activation boundary is invalid.');
    }
    for (const number of [installation.lastUpkeepRequired, installation.lastUpkeepGranted]) checkedInteger(number);
    bps(installation.lastFreshnessBps); check(installation.lastUpkeepGranted <= installation.lastUpkeepRequired, 'Retrieval upkeep exceeds its requested staff.');
    if (installation.lastUpkeepWeek === null) check(installation.lastUpkeepRequired === 0 && installation.lastUpkeepGranted === 0 && installation.lastFreshnessBps === 0 && installation.status !== 'active', 'Unserved retrieval created freshness or upkeep.');
    else {
      past(installation.lastUpkeepWeek); check(installation.status === 'active' && installation.lastUpkeepWeek === state.week && installation.lastUpkeepWeek >= installation.readyWeek!, 'Retrieval upkeep occurred outside its active service week.');
      check(installation.lastUpkeepRequired % installation.dataStaffPerOrganization === 0, 'Retrieval upkeep does not correspond to whole organizations.');
      const usage = products.lastUsage[key];
      check(usage && usage.week === state.week, 'An active index has no corresponding product usage.');
      const active = productRuntimeActive(state, product);
      const required = active ? (usage.paidAccounts + usage.trialAccounts) * installation.dataStaffPerOrganization : 0;
      check(installation.lastUpkeepRequired === required && installation.lastFreshnessBps === (active ? proportion(installation.lastUpkeepGranted, required) : 0), 'Retrieval quality is disconnected from actual organization upkeep.');
    }
  }

  for (const [key, contract] of Object.entries(products.commercialContracts)) {
    record(contract, 'Commercial contract');
    if (contract.customerId === PRIVATE_APPLIANCE_BUYER.id) check(products.privateApplianceOrders?.[PRIVATE_APPLIANCE_BUYER.id]?.contractId === key, 'Cedar Records requires its paid, qualified appliance order.');
    check(typeof contract.customerId === 'string' && knownCustomer(contract.customerId) && key === 'business:' + contract.customerId && contract.id === key
      && ['private-hosted', 'customer-hosted'].includes(contract.contractKind), 'Commercial contract has an unknown, duplicate or incompatible customer.');
    ownCompany(contract.companyId); id(contract.modelId); id(contract.setupFactId); note(contract.lastBottleneck); past(contract.signedWeek);
    const model = models.versions[contract.modelId], hosted = contract.contractKind === 'private-hosted';
    const workloadProofs = workloadProofsOf(contract.companyId, contract.id, contract.generation);
    check(workloadProofs.length === (contract.workload ? 1 : 0), 'Private workload promise was removed or duplicated after acceptance.');
    if (contract.workload) {
      assertProductWorkloadReceipt(contract.workload, state); check(contract.workload.selectedWeek === contract.signedWeek, 'Private workload changed after its accepted contract.');
      // Whether the model met the promise was an admission rule; the posted proof binds the
      // accepted workload, model and premium price.
      check(company.postedFacts[commercialWorkloadProofId(contract)] === true, 'Private workload or premium fee lost its qualified, fixed acceptance proof.');
    }
    const scopePrefix = `business-expanded:${contract.companyId}:${contract.id}:${contract.generation}:`;
    const proofs = expansionFacts.filter(id => id.startsWith(scopePrefix));
    check(contract.expanded === undefined ? proofs.length === 0
      : contract.expanded === true && proofs.length === 1 && company.postedFacts[expansionProofId(contract)] === true,
      'Company-wide delivery terms differ from the signed agreement.');
    const bid = contract.proposal;
    if (bid !== undefined) {
      check(contract.status === 'active' && contract.autoRenew && contract.companyId === state.playerCompanyId && !!bid
        && typeof bid.expanded === 'boolean' && typeof bid.dedicated === 'boolean' && [-5,0,5,10,15].includes(bid.adjustment)
        && models.versions[bid.modelId]?.companyId === contract.companyId, 'Invalid renewal offer.');
      checkedInteger(bid.weeklyCents); checkedInteger(bid.setupCents);
    }
    const change = contract.amendment;
    if (change !== undefined) check(!!change && contract.generation > 1 && typeof change.dedicated === 'boolean'
      && typeof change.continued === 'boolean' && [-5,0,5,10,15].includes(change.adjustment)
      && company.postedFacts[amendmentProofId(contract)] === true, 'Amended terms changed after renewal.');
    const conduct = contract.conductPremium;
    const conductPrefix = `business-conduct:${contract.companyId}:${contract.id}:${contract.generation}:`;
    check(conduct !== undefined && conductFacts.filter(id => id.startsWith(conductPrefix)).length === (conduct ? 1 : 0),
      'The signed conduct premium is missing or duplicated.');
    if (conduct) {
      record(conduct, 'Conduct premium');
      check(Object.keys(conduct).sort().join() === 'alignmentBps,baseWeeklyCents,minimumAlignmentBps,premiumBps,reportId', 'Conduct premium shape is invalid.');
      id(conduct.reportId); bps(conduct.alignmentBps); bps(conduct.minimumAlignmentBps); bps(conduct.premiumBps); checkedInteger(conduct.baseWeeklyCents);
      const audit = getMeasuredCharacterAudit(state, contract.modelId, contract.signedWeek);
      check(conduct.premiumBps > 0 && conduct.alignmentBps >= conduct.minimumAlignmentBps && audit?.reportId === conduct.reportId
        && audit.alignment === conduct.alignmentBps && company.postedFacts[commercialConductProofId(contract)] === true
        && contract.weeklyPriceCents === businessConductPrice(conduct.baseWeeklyCents, conduct, conduct.alignmentBps),
      'Conduct premium changed its paid audit, qualification or signed weekly price.');
    }
    // The customer's quality gate was checked when the contract was signed.
    check(model && model.companyId === contract.companyId && modelHasCommercialEvaluation(state, contract.modelId), 'Commercial delivery lost its evaluated fixed model.');
    record(contract.rights, 'Commercial rights'); check(same(contract.rights, getModelCommerceRights(state, contract.modelId, content)) && (hosted ? contract.rights.hosted : contract.rights.weights), 'Commercial rights do not permit this frozen model’s hosted use or weight distribution.');
    for (const number of [contract.generation, contract.setupFeeCents, contract.requiredDeliveryStaff, contract.completedDeliveryStaff, contract.termIndex,
      contract.termWeeksServed, contract.termServiceBpsTotal, contract.breachWeeks, contract.weeklyPriceCents, contract.weeklyRequests,
      contract.reservedWorkCUw, contract.reservedMemoryMU, contract.servingHeadroomBps, contract.inputTokensPerRequest, contract.outputTokensPerRequest,
      contract.workPerRequestCUw, contract.dataStaffPerWeek, contract.supportStaffPerWeek, contract.lifetimeBilledCents, contract.lifetimeCreditsCents]) checkedInteger(number);
    assertCommercialServiceTerms(contract);
    check(contract.generation > 0 && contract.generation <= state.week + 1, 'Commercial contract generation is invalid.');
    check(contract.setupFactId.startsWith('business-setup:') && company.postedFacts[contract.setupFactId], 'Commercial delivery has no posted setup expense.');
    // The setup fee and weekly price are what was signed; the ledger and invoices must agree with them.
    check(contract.setupFeeCents >= 0 && contract.weeklyPriceCents >= 0, 'Commercial setup cost or fixed weekly fee is invalid.');
    const setup = ledger.get(contract.setupFactId);
    if (setup) check(setup.companyId === contract.companyId && setup.sourceId === contract.id && setup.kind === 'expense' && setup.category === 'operating' && setup.amountCents === contract.setupFeeCents && setup.week === contract.signedWeek, 'Commercial setup proof differs from its expense ledger.');
    check((change?.continued ? contract.requiredDeliveryStaff === 0 && contract.setupFeeCents === 0 && contract.readyWeek === contract.signedWeek : contract.requiredDeliveryStaff > 0) && contract.completedDeliveryStaff <= contract.requiredDeliveryStaff
      && contract.supportStaffPerWeek <= LIMITS.staffPerOrganization && contract.dataStaffPerWeek <= LIMITS.staffPerOrganization, 'Commercial delivery or support workload was changed.');
    if (hosted) {
      evidence(contract.evidence!, contract.companyId);
      // The fixed workload is what was signed: it must be internally consistent and hold the
      // model and index it serves.
      bps(contract.servingHeadroomBps);
      check(contract.weeklyRequests > 0 && contract.inputTokensPerRequest >= contract.evidence!.extraInputTokens && contract.outputTokensPerRequest > 0
        && contract.workPerRequestCUw >= contract.evidence!.lookupWorkCUw && contract.workPerRequestCUw > 0
        && contract.reservedWorkCUw === checkedInteger(contract.weeklyRequests * contract.workPerRequestCUw)
        && contract.reservedMemoryMU >= checkedAdd(model.residentMU, contract.evidence!.indexMemoryMU), 'Private service invented capacity or omitted its fixed workload, index, memory, upkeep or headroom.');
    } else check(contract.evidence === null && [contract.weeklyRequests, contract.inputTokensPerRequest, contract.outputTokensPerRequest,
      contract.workPerRequestCUw, contract.reservedWorkCUw, contract.reservedMemoryMU, contract.servingHeadroomBps, contract.dataStaffPerWeek].every(value => value === 0), 'A customer-hosted weight license created company inference capacity, work or a retrieval index.');
    check(['building', 'ready', 'active', 'expired', 'terminated'].includes(contract.status) && typeof contract.autoRenew === 'boolean', 'Unknown commercial status or renewal choice.');
    if (contract.status === 'building') check(contract.readyWeek === null && contract.completedDeliveryStaff < contract.requiredDeliveryStaff, 'An unfinished commercial delivery is already available.');
    else {
      checkedInteger(contract.readyWeek!); check(contract.completedDeliveryStaff === contract.requiredDeliveryStaff
        && contract.readyWeek! >= contract.signedWeek + Math.ceil(contract.requiredDeliveryStaff / U), 'Commercial model delivery skipped real ML work.');
      check(contract.status === 'ready' ? contract.readyWeek === state.week + 1 : contract.readyWeek! <= state.week, 'Commercial delivery activates at the wrong boundary.');
    }
    if (contract.status === 'building' || contract.status === 'ready') {
      check(contract.termStartedWeek === null && contract.termEndsWeek === null && contract.termIndex === 0 && contract.termWeeksServed === 0
        && contract.termServiceBpsTotal === 0 && contract.breachWeeks === 0 && contract.lastUsage === null && contract.endedWeek === null, 'Undelivered commercial work created a term, service or invoice.');
    } else {
      checkedInteger(contract.termStartedWeek!); checkedInteger(contract.termEndsWeek!);
      check(contract.termIndex > 0 && contract.termStartedWeek === contract.readyWeek! + (contract.termIndex - 1) * contract.termWeeks
        && contract.termStartedWeek! <= state.week && contract.termEndsWeek === contract.termStartedWeek! + contract.termWeeks, 'Commercial term did not last its fixed term boundary.');
      check(contract.termWeeksServed > 0 && contract.termWeeksServed <= contract.termWeeks && contract.termServiceBpsTotal <= contract.termWeeksServed * 10000, 'Commercial term service totals are invalid.');
      if (contract.status === 'active') check(contract.endedWeek === null && contract.termEndsWeek! > state.week && contract.breachWeeks < contract.breachLimit, 'Active commercial agreement expired or exceeded its breach limit.');
      else {
        past(contract.endedWeek!); check(contract.endedWeek! >= contract.termStartedWeek!, 'Commercial agreement ended before activation.');
        if (contract.status === 'expired') check(contract.endedWeek === contract.termEndsWeek && contract.termWeeksServed === contract.termWeeks, 'A commercial term expired before all its delivered weeks.');
        else check(contract.breachWeeks === contract.breachLimit && contract.endedWeek! < contract.termEndsWeek!, 'Commercial termination did not follow its real service breaches.');
      }
    }
    if (contract.lastUsage !== null) {
      const usage = contract.lastUsage; record(usage, 'Commercial usage'); past(usage.week); note(usage.explanation);
      // The measured outcome is history: it must belong to the accepted promise and be in bounds.
      const workload = usage.workload;
      if (workload) workloadUsage(workload);
      check(!!workload === !!contract.workload && (!workload || workload.id === contract.workload!.id), 'Private workload outcomes differ from the accepted model and promise.');
      check(contract.termStartedWeek !== null && usage.week >= contract.termStartedWeek && usage.week < contract.termEndsWeek!
        && contract.termWeeksServed === usage.week - contract.termStartedWeek + 1, 'Commercial usage has a missing, extra or out-of-term service week.');
      if (contract.status === 'active') check(usage.week === state.week, 'Active commercial service has no current execution.');
      if (contract.status === 'expired') check(usage.week === contract.endedWeek! - 1, 'Expired service continued beyond its term.');
      if (contract.status === 'terminated') check(usage.week === contract.endedWeek, 'Terminated service continued beyond its breach week.');
      for (const number of [usage.requestedWorkCUw, usage.executedWorkCUw, usage.physicalWorkCUw, usage.inputTokens, usage.outputTokens,
        usage.dataStaffRequired, usage.dataStaffGranted, usage.supportStaffRequired, usage.supportStaffGranted, usage.grossCents, usage.creditsCents, usage.billedCents]) checkedInteger(number);
      for (const number of [usage.freshnessBps, usage.fulfillmentBps, usage.serviceBps]) bps(number);
      check(usage.requestedWorkCUw === contract.reservedWorkCUw && usage.executedWorkCUw <= usage.requestedWorkCUw
        && usage.dataStaffRequired === contract.dataStaffPerWeek && usage.supportStaffRequired === contract.supportStaffPerWeek
        && usage.dataStaffGranted <= usage.dataStaffRequired && usage.supportStaffGranted <= usage.supportStaffRequired, 'Commercial service exceeded actual requested work or staff.');
      check(usage.fulfillmentBps === (hosted ? proportion(usage.executedWorkCUw, usage.requestedWorkCUw) : 10000)
        && usage.freshnessBps === proportion(usage.dataStaffGranted, usage.dataStaffRequired)
        && usage.serviceBps === Math.min(usage.fulfillmentBps, usage.freshnessBps, proportion(usage.supportStaffGranted, usage.supportStaffRequired), workload?.fitBps ?? 10000), 'Commercial SLA service is disconnected from executed work, data, support or its operating promise.');
      check(usage.grossCents === contract.weeklyPriceCents && usage.creditsCents === businessCredits(usage.grossCents, usage.serviceBps, contract.slaBps, contract.slaPenaltyBps)
        && usage.billedCents + usage.creditsCents === usage.grossCents, 'Commercial credits or revenue differ from actual delivered service.');
      if (hosted) {
        bps(usage.technicalErrorBps!);
        check(usage.inputTokens === mulDiv(usage.executedWorkCUw, contract.inputTokensPerRequest, contract.workPerRequestCUw)
          && usage.outputTokens === mulDiv(usage.executedWorkCUw, contract.outputTokensPerRequest, contract.workPerRequestCUw)
          && (usage.executedWorkCUw > 0 || usage.physicalWorkCUw === 0), 'Private tokens or GPU costs were created without real execution.');
        if (usage.week === state.week) {
          const grant = state.slices.compute.fleets[contract.companyId].lastGrants.find(grant => grant.requestId === 'business-serve:' + contract.id);
          check(manualModelOffline(state, contract.modelId)
            ? !grant && usage.executedWorkCUw === 0 && usage.dataStaffGranted === 0 && usage.supportStaffGranted === 0
            : grant && grant.requestedWork === contract.reservedWorkCUw && grant.grantedWork === usage.executedWorkCUw,
          'Private usage has no matching shared compute grant.');
        }
      } else check(usage.technicalErrorBps === null && [usage.requestedWorkCUw, usage.executedWorkCUw, usage.physicalWorkCUw, usage.inputTokens, usage.outputTokens].every(value => value === 0), 'Customer-hosted license claimed company inference, tokens or model-answer observations.');
    }
  }

  const invoiceIds = new Set<string>();
  for (const invoice of products.commercialInvoices) {
    record(invoice, 'Commercial invoice'); id(invoice.id); id(invoice.contractId); id(invoice.modelId); ownCompany(invoice.companyId); past(invoice.week);
    const current = products.commercialContracts[invoice.contractId];
    if (invoice.workload) {
      assertProductWorkloadReceipt(invoice.workload, state); check(invoice.workload.selectedWeek <= invoice.week, 'Invoice workload was chosen after delivery.');
      check(company.postedFacts[commercialWorkloadProofId({ id: invoice.contractId, companyId: invoice.companyId, modelId: invoice.modelId,
        generation: invoice.generation, workload: invoice.workload, weeklyPriceCents: invoice.grossCents })] === true, 'Invoice changed its frozen premium-workload agreement.');
    }
    check((workloadProofsOf(invoice.companyId, invoice.contractId, invoice.generation).length > 0) === !!invoice.workload, 'Invoice dropped its accepted customer workload.');
    check(typeof invoice.customerId === 'string' && knownCustomer(invoice.customerId) && invoice.contractId === 'business:' + invoice.customerId && current
      && ['private-hosted', 'customer-hosted'].includes(invoice.contractKind) && models.versions[invoice.modelId]?.companyId === invoice.companyId, 'Commercial invoice lost its finite buyer, model or company.');
    for (const number of [invoice.generation, invoice.termIndex, invoice.grossCents, invoice.creditsCents, invoice.amountCents]) checkedInteger(number); bps(invoice.serviceBps);
    check(invoice.generation > 0 && invoice.generation <= current.generation && invoice.termIndex > 0
      && invoice.id === `business-invoice:${invoice.contractId}:${invoice.generation}:${invoice.week}`
      && !invoiceIds.has(invoice.id) && company.postedFacts[invoice.id], 'Commercial invoice is duplicated, fabricated or unposted.'); invoiceIds.add(invoice.id);
    // An invoice reconciles its own fee and credits. An earlier generation's contract terms
    // were replaced when the customer signed again, so only the current generation is
    // compared with the contract's stored price and SLA.
    check(invoice.grossCents >= 0 && invoice.creditsCents <= invoice.grossCents && invoice.creditsCents + invoice.amountCents === invoice.grossCents, 'Commercial invoice does not reconcile its fixed fee and SLA credits.');
    if (invoice.generation === current.generation) {
      check(invoice.grossCents === current.weeklyPriceCents && invoice.creditsCents === businessCredits(invoice.grossCents, invoice.serviceBps, current.slaBps, current.slaPenaltyBps),
        'Commercial invoice does not reconcile its contract’s fixed fee and SLA credits.');
      check(same(invoice.workload ?? null, current.workload ?? null), 'Invoice changed the accepted customer workload.');
      check(invoice.companyId === current.companyId && invoice.modelId === current.modelId && invoice.contractKind === current.contractKind
        && invoice.termIndex <= current.termIndex && invoice.week >= current.readyWeek! + (invoice.termIndex - 1) * current.termWeeks
        && invoice.week < current.readyWeek! + invoice.termIndex * current.termWeeks, 'Invoice changed its fixed model, license mode, owner or term.');
      if (current.lastUsage?.week === invoice.week) check(invoice.amountCents === current.lastUsage.billedCents && invoice.creditsCents === current.lastUsage.creditsCents && invoice.serviceBps === current.lastUsage.serviceBps, 'Commercial invoice differs from its executed service.');
    }
    const entry = ledger.get(invoice.id);
    if (entry) check(entry.companyId === invoice.companyId && entry.sourceId === invoice.contractId && entry.kind === 'receipt' && entry.category === 'revenue' && entry.amountCents === invoice.amountCents && entry.week === invoice.week, 'Commercial invoice and company financial ledger disagree.');
  }
  for (const contract of Object.values(products.commercialContracts)) {
    const currentInvoices = products.commercialInvoices.filter(invoice => invoice.contractId === contract.id && invoice.generation === contract.generation);
    const billed = currentInvoices.reduce((sum, invoice) => checkedAdd(sum, invoice.amountCents), 0), credits = currentInvoices.reduce((sum, invoice) => checkedAdd(sum, invoice.creditsCents), 0);
    check(contract.lifetimeBilledCents >= billed && contract.lifetimeCreditsCents >= credits, 'Commercial lifetime totals lost posted invoices.');
    if (live(contract) || contract.endedWeek === state.week) {
      const termInvoices = currentInvoices.filter(invoice => invoice.termIndex === contract.termIndex);
      check(termInvoices.length === contract.termWeeksServed && termInvoices.reduce((sum, invoice) => sum + invoice.serviceBps, 0) === contract.termServiceBpsTotal, 'A live commercial term lost or fabricated its bounded invoice proofs.');
    }
  }
  // The finite organization pool is an admission rule (outsideBusinessOrganizations); a save
  // only has to stay within a hard maximum, so a smaller pool later never breaks it.
  const markets = state.slices.markets, business = (rows: readonly { segmentId?: string; count: number }[]) => rows.filter(row => row.segmentId === 'business').reduce((n, row) => checkedAdd(n, row.count), 0);
  const claimed = checkedAdd(checkedAdd(business(markets.cohorts), business(markets.trials)), checkedAdd(markets.returnedNextWeek.business ?? 0, commercialOrganizationCount(state)));
  check(claimed <= LIMITS.businessOrganizations, 'Commercial commitments and existing business cohorts exceed the finite organization pool.');
}
