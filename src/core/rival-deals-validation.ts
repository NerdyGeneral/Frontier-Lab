import type { GameContent, GameState, LedgerFact } from '../contracts/types';
import { checkedInteger } from './math';
import { isKnownOrRetired } from '../content/retired-ids';
import { rivalLicenseFactIds, rivalRackFactIds } from '../modules/rival-deals';

const check = (condition: unknown, message: string) => { if (!condition) throw new Error(message); };
/** Longest license term any build could have sold, in weeks. */
const MAXIMUM_LICENSE_WEEKS = 520;

export function assertRivalDealsState(state: GameState, content: GameContent) {
  const { company, compute, markets, research } = state.slices;
  
  const sales = compute.rivalRackSales, licenses = research.rivalLicenses;
  for (const deals of [sales, licenses]) if (deals !== undefined) {
    check(deals !== null && typeof deals === 'object' && !Array.isArray(deals), 'Rival deal records are invalid for this build.');
  }
  const seenCommands = new Set<string>();
  const admission = (commandId: string, week: number) => {
    checkedInteger(week, 'Rival deal week');
    const receipt = state.commandReceipts[commandId];
    check(typeof commandId === 'string' && !seenCommands.has(commandId) && week > 0 && week <= state.week
      && receipt?.status === 'accepted' && receipt.week === week, 'Rival deal has no matching accepted command.');
    seenCommands.add(commandId);
  };
  const settlement = (id: string, companyId: string, sourceId: string, week: number, amount: number, kind: LedgerFact['kind'], category: LedgerFact['category']) => {
    const entry = company.ledger.find(fact => fact.id === id);
    check(company.postedFacts[id] === true, 'Rival deal is missing a payment.');
    if (entry) check(entry.companyId === companyId && entry.sourceId === sourceId && entry.week === week && entry.amountCents === amount
      && entry.kind === kind && entry.category === category && entry.paidCents === amount && entry.unpaidCents === 0, 'Rival deal payment does not match its terms.');
  };
  for (const [rackId, sale] of Object.entries(sales ?? {})) {
    const rack = compute.racks[rackId];
    check(sale && sale.settled === true && sale.rackId === rackId && sale.sellerId === state.playerCompanyId && Object.hasOwn(markets.rivals, sale.buyerId)
      && rack?.companyId === sale.buyerId && rack.location === 'colocation' && rack.arrivalWeek < sale.shippedWeek
      && (rack.installationStartedWeek === null || rack.installationStartedWeek > sale.shippedWeek)
      && (sale.originalLocation === 'colocation' || compute.facilities[sale.originalLocation]?.companyId === sale.sellerId)
      // The price is what was agreed; it is a resale, so never above what the rack cost.
      && Number.isSafeInteger(sale.priceCents) && sale.priceCents > 0 && sale.priceCents <= rack.purchaseCents
      && !compute.fleets[sale.sellerId].deliveredEquipmentIds.includes(rackId), 'A rival rack sale does not match a delivered rack transfer.');
    admission(sale.commandId, sale.shippedWeek);
    const { payment, receipt } = rivalRackFactIds(sale);
    settlement(payment, sale.buyerId, rackId, sale.shippedWeek, sale.priceCents, 'expense', 'capital');
    settlement(receipt, sale.sellerId, rackId, sale.shippedWeek, sale.priceCents, 'receipt', 'revenue');
  }
  for (const [projectId, license] of Object.entries(licenses ?? {})) {
    const project = research.projects[projectId];
    check(license && project && isKnownOrRetired('research', project.researchId, content.research.map(item => item.id)) && license.projectId === projectId && license.researchId === project.researchId
      && license.sellerId === state.playerCompanyId && Object.hasOwn(markets.rivals, license.buyerId) && license.buyerId === project.companyId
      && project.startedWeek <= license.startedWeek && (project.completedWeek === undefined || project.completedWeek >= license.startedWeek)
      // The royalty and term are what the license was sold with.
      && (research.completedByCompany[license.sellerId] ?? []).includes(license.researchId) && Number.isSafeInteger(license.royaltyCents) && license.royaltyCents > 0
      && Number.isSafeInteger(license.termWeeks) && license.termWeeks > 0 && license.termWeeks <= MAXIMUM_LICENSE_WEEKS
      && Array.isArray(license.payments) && license.payments.length <= license.termWeeks, 'Rival research license does not match a funded project and discovery.');
    admission(license.commandId, license.startedWeek);
    let priorWeek = license.startedWeek - 1, computeBonus = 0, staffBonus = 0;
    for (const payment of license.payments) {
      const { week } = payment;
      checkedInteger(week, 'Royalty week');
      checkedInteger(payment.computeBonus, 'Licensed research work');
      checkedInteger(payment.staffBonus, 'Licensed research points');
      check(week > priorWeek && week < license.startedWeek + license.termWeeks && week <= (project.completedWeek ?? state.week)
        && (payment.computeBonus > 0 || payment.staffBonus > 0), 'A rival research royalty has no paid work or falls outside its term.');
      priorWeek = week;
      computeBonus += payment.computeBonus;
      staffBonus += payment.staffBonus;
      const ids = rivalLicenseFactIds(license, week);
      settlement(ids.payment, license.buyerId, projectId, week, license.royaltyCents, 'expense', 'operating');
      settlement(ids.receipt, license.sellerId, projectId, week, license.royaltyCents, 'receipt', 'revenue');
    }
    // A license at most adds half of the buyer's own work, so a third of the project's progress.
    check(computeBonus <= Math.floor(project.completedWork / 3) && staffBonus <= Math.floor(project.completedStaff / 3),
      'Licensed progress exceeds half of the buyer’s own research work.');
  }
}
