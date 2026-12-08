import type { GameState, LedgerFact } from '../contracts/types';
import type { CompromiseSalesBill, CompromiseSalesProduct, IntegrityCase } from '../contracts/world';
import { integrityCaseId, integrityPacketId, INTEGRITY_CASE_CATALOG_ID } from '../modules/world-integrity-cases';
import { containmentSnapshotKey } from '../modules/world-model-availability';
import { canonicalEqual } from './canonical';

// Structural limits for saved containment history. A record keeps what was paid and measured when
// it happened, so these are generous bounds that no rebalance of the containment tables would cross,
// not today's rules.
/** Longest offline restoration any version may have scheduled. */
export const MAX_RESTORE_OFFLINE_WEEKS = 26;
/** Longest accord, partnership or membership term any version may have granted. */
export const MAX_WORLD_TERM_WEEKS = 104;
/** Largest behaviour sample one integrity case may hold. */
const MAX_INTEGRITY_CASE_UNITS = 1_000_000;
/** Most product exposures one compromise sales record may keep. */
const MAX_COMPROMISE_SALES_PRODUCTS = 64;

const count = (value: unknown, maximum = Number.MAX_SAFE_INTEGER, minimum = 0) =>
  typeof value === 'number' && Number.isSafeInteger(value) && value >= minimum && value <= maximum;

function check(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

function assertCompromiseSalesBill(state: GameState, row: IntegrityCase, product: CompromiseSalesProduct, bill: CompromiseSalesBill): void {
  const products = state.slices.products;
  const factId = `invoice:${product.productId}:${bill.week}`;
  const invoice = products.invoices.find(item => item.id === factId);
  const fact = state.slices.company.ledger.find(item => item.id === factId);
  const usage = products.lastUsage[product.productId];
  const usesExactBill = usage?.week === bill.week && usage.paidAccounts > 0 && usage.billedCents === bill.amountCents;
  const matchesInvoice = invoice === undefined || invoice.companyId === row.companyId && invoice.productId === product.productId
    && invoice.contractId === product.contractId && invoice.week === bill.week && invoice.accounts > 0 && invoice.amountCents === bill.amountCents;
  const matchesFact = fact === undefined || fact.companyId === row.companyId && fact.sourceId === product.contractId && fact.week === bill.week
    && fact.kind === 'receipt' && fact.category === 'revenue' && fact.amountCents === bill.amountCents;
  const pruned = bill.week < state.week && products.invoices.length > 0 && products.invoices.every(item => item.week >= bill.week);
  check(count(bill.week, row.week) && count(bill.amountCents) && matchesInvoice && matchesFact && (invoice || fact || usesExactBill || pruned),
    'Compromise sales evidence must agree with the exact recorded product bill.');
}

function assertCompromiseSalesImpact(state: GameState, row: IntegrityCase): void {
  const sales = row.salesImpact;
  if (sales === undefined) return;
  const { models, products } = state.slices;
  const affectedKey = containmentSnapshotKey(models.versions[row.modelId]);
  const allowedRoles = new Set(['primary', 'routed-secondary', 'canary-incumbent', 'canary-candidate']);
  check(sales && row.companyId === state.playerCompanyId && Array.isArray(sales.products)
    && count(sales.productCount, Object.keys(products.offers).length, 1) && count(sales.products.length, Math.min(sales.productCount, MAX_COMPROMISE_SALES_PRODUCTS), 1)
    && new Set(sales.products.map(product => product.productId)).size === sales.products.length,
    'Compromise sales evidence must retain bounded, unique products.');
  for (const product of sales.products) {
    const offer = products.offers[product.productId];
    check(offer?.companyId === row.companyId && offer.createdWeek <= row.week && offer.contractId === product.contractId
      && typeof product.productName === 'string' && product.productName.length > 0 && count(product.marketAccessBps, 10000)
      && typeof product.servicePaused === 'boolean' && Array.isArray(product.bindings) && count(product.bindings.length, 3, 1)
      && new Set(product.bindings.map(binding => binding.role)).size === product.bindings.length,
      'Compromise sales product exposure must retain exact company and billing identity.');
    check(product.bindings.some(binding => binding.affected) && product.bindings.every(binding => {
      const model = models.versions[binding.modelId];
      if (model?.companyId !== row.companyId || !allowedRoles.has(binding.role) || typeof binding.sourceId !== 'string' || !binding.sourceId
        || typeof binding.serving !== 'boolean' || product.servicePaused && binding.serving
        || binding.affected !== (containmentSnapshotKey(model) === affectedKey)) return false;
      const isHistorical = row.week < state.week;
      if (binding.role === 'primary') {
        const deployment = products.deployments[binding.sourceId];
        return deployment ? deployment.productId === product.productId && deployment.modelId === binding.modelId : isHistorical;
      }
      if (binding.role === 'routed-secondary') {
        return binding.sourceId === `${product.productId}:routing`
          && (isHistorical || products.efficiencyInstalls?.[binding.sourceId]?.secondaryModelId === binding.modelId);
      }
      const canary = products.canaryReleases?.[binding.sourceId];
      return canary ? canary.productId === product.productId && canary.availableWeek <= row.week
        && (binding.role === 'canary-incumbent' ? canary.sourceModelId : canary.candidateModelId) === binding.modelId : isHistorical;
    }), 'Compromise sales evidence must include the exact compromised serving snapshot.');
    if (product.latestBill !== null) assertCompromiseSalesBill(state, row, product, product.latestBill);
    if (product.previousBill !== null) {
      check(product.latestBill && product.previousBill.week < product.latestBill.week, 'Compromise sales evidence requires distinct ordered bill weeks.');
      assertCompromiseSalesBill(state, row, product, product.previousBill);
    }
  }
}

export function assertContainmentEvidence(state: GameState): void {
  const { world, models, data, company } = state.slices, { containment } = world;
  const cases = new Map(containment.integrityCases.map(row => [row.id, row]));
  const packets = Object.values(data.packets).filter(packet => packet.catalogId === INTEGRITY_CASE_CATALOG_ID || packet.integrityCase !== undefined);
  const accepted = (commandId: string, week: number) => state.commandReceipts[commandId]?.status === 'accepted' && state.commandReceipts[commandId].week === week;
  const charged = (factId: string, owner: string, sourceId: string, week: number, amountCents: number, kind: LedgerFact['kind']) => {
    const fact = company.ledger.find(row => row.id === factId);
    return company.postedFacts[factId] === true && (!fact || fact.companyId === owner && fact.sourceId === sourceId && fact.week === week
      && fact.amountCents === amountCents && fact.kind === kind && fact.category === (kind === 'expense' ? 'operating' : 'financing'));
  };
  check(world.pressureBps === (containment.threat?.strength ?? 0) * 100, 'World pressure must match the active containment threat.');
  if (world.unlockedWeek === null) {
    check(!packets.length && !cases.size && !Object.keys(containment.restoring).length && !Object.keys(world.defense.partnerships).length
      && !Object.keys(world.factions.channels).length && !Object.keys(world.factions.accords).length,
    'Containment evidence cannot predate Act IV.');
    return;
  }
  for (const key of Object.keys(containment.corruptionBps)) {
    check(models.versions[key] && key === containmentSnapshotKey(models.versions[key]), 'Corruption must use the canonical model snapshot.');
  }
  for (const [key, restored] of Object.entries(containment.restoring)) {
    const owner = models.versions[key]?.companyId, start = restored.startedWeek;
    check(owner && key === containmentSnapshotKey(models.versions[key]) && containment.corruptionBps[key] > 0 && count(start, state.week, world.unlockedWeek)
      && count(restored.untilWeek, start + MAX_RESTORE_OFFLINE_WEEKS, start + 1) && accepted(restored.commandId, start) && count(restored.feePaidCents)
      && charged('world-restore:' + restored.commandId, owner, key, start, restored.feePaidCents, 'expense'),
    'Restoration must retain the paid admission for its exact offline snapshot.');
  }
  const caseIds = new Set<string>();
  for (const row of containment.integrityCases) {
    check(!caseIds.has(row.id) && row.id === integrityCaseId(row.companyId, row.modelId, row.week)
      && row.week >= world.unlockedWeek && count(row.behaviorUnits, MAX_INTEGRITY_CASE_UNITS, 1) && count(row.qualityBps, 10_000, 1)
      && models.versions[row.modelId]?.companyId === row.companyId, 'Integrity case has an invalid event identity or data receipt.');
    assertCompromiseSalesImpact(state, row);
    caseIds.add(row.id);
    if (row.week === state.week) {
      const snapshot = containmentSnapshotKey(models.versions[row.modelId]);
      check(row.mintedPacketId === null && containment.last?.week === row.week
        && containment.last.changes.some(change => change.modelKey === snapshot && change.companyId === row.companyId && change.rogue),
      'New integrity cases require a rogue crossing before the next Lab boundary.');
    } else {
      const id = integrityPacketId(row.id);
      check(row.mintedPacketId === id && data.packets[id]?.integrityCase?.caseId === row.id, 'Integrity case must be written back to its exact Lab packet.');
    }
  }
  for (const packet of packets) {
    const proof = packet.integrityCase;
    check(proof && packet.catalogId === INTEGRITY_CASE_CATALOG_ID && packet.companyId && models.versions[proof.modelId]?.companyId === packet.companyId
      && count(proof.week, state.week - 1, world.unlockedWeek) && count(proof.behaviorUnits, MAX_INTEGRITY_CASE_UNITS, 1)
      && count(proof.qualityBps, 10_000, 1)
      && proof.caseId === integrityCaseId(packet.companyId, proof.modelId, proof.week), 'Integrity dataset lost its exact model and event lineage.');
    const id = integrityPacketId(proof.caseId), row = cases.get(proof.caseId);
    if (row) check(row.mintedPacketId === id && row.behaviorUnits === proof.behaviorUnits && row.qualityBps === proof.qualityBps,
      'Integrity dataset differs from its recorded cases.');
    check(packet.rawUnits === proof.behaviorUnits && packet.behaviorUnits === proof.behaviorUnits && packet.broadUnits === 0
      && canonicalEqual(packet.sourceIds, [proof.caseId]) && canonicalEqual(packet.rights, { hosted: true, weights: true, feedback: false })
      && Object.values(packet.coverageBps).every(value => value === 0) && packet.advancedCoverageBps === undefined,
    'Integrity dataset changed its frozen units, domain coverage or licence.');
    if (packet.parentPacketId) check(canonicalEqual(data.packets[packet.parentPacketId]?.integrityCase, proof), 'Integrity data revision has no matching provenance.');
    else check(packet.id === id && packet.prepared && packet.readyUnits === proof.behaviorUnits && packet.qualityBps === proof.qualityBps,
      'Original integrity data has a changed identity or preparedness.');
  }
  for (const row of Object.values(world.factions.channels)) check(accepted(row.commandId, row.openedWeek) && row.openedWeek >= world.unlockedWeek,
    'An envoy channel must retain its accepted admission.');
  for (const row of Object.values(world.factions.accords)) check(accepted(row.commandId, row.startedWeek) && row.startedWeek >= world.unlockedWeek
    && row.untilWeek >= state.week && count(row.lastReviewWeek, state.week, row.startedWeek) && row.untilWeek - row.startedWeek <= MAX_WORLD_TERM_WEEKS,
  'An envoy accord must retain its accepted admission and fixed term.');
  for (const [key, row] of Object.entries(world.defense.partnerships)) {
    check(accepted(row.commandId, row.startedWeek) && row.startedWeek >= world.unlockedWeek && row.untilWeek >= state.week
      && row.untilWeek - row.startedWeek <= MAX_WORLD_TERM_WEEKS && count(row.grantCents, Number.MAX_SAFE_INTEGER, 1)
      && charged('world-defence-paid:' + row.commandId, row.funderId, key, row.startedWeek, row.grantCents, 'expense')
      && charged('world-defence-received:' + row.commandId, row.partnerId, key, row.startedWeek, row.grantCents, 'receipt'),
    'Defence partnership must retain its balanced, paid programme grant.');
  }
  for (const programme of Object.values(world.defense.programmes)) {
    const weekly = programme.last;
    if (weekly === null) continue;
    check(count(weekly.week, state.week, world.unlockedWeek) && count(weekly.budgetCU, 64)
      && count(weekly.defenceCU, weekly.budgetCU) && count(weekly.developmentCU, weekly.budgetCU - weekly.defenceCU)
      && count(weekly.aid) && count(weekly.costCents), 'Defence programme work or aid exceeds its weekly budget.');
    if (weekly.costCents > 0) check(programme.companyId !== state.playerCompanyId && charged(`${programme.companyId}:world-defence:${weekly.week}`,
      programme.companyId, programme.companyId, weekly.week, weekly.costCents, 'expense'), 'Defence programme aid is missing its paid operations.');
  }
}
