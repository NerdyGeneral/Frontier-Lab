import { CONTENT } from '../content/catalog';
import { RESOURCE_SCALE as U, type GameState, type ProductOffer } from '../contracts/types';
import { mulDiv } from '../core/math';
import { careerSalary, getEmployeeTeamSpecialty } from './staff-careers';
import { signupsOpen } from './customer-retention';
import { requestMeter } from './product-models';
import { DEFAULT_FEATURES } from '../content/wave2-market';

export function servingCost(state: Readonly<GameState>, id: string) {
  const bill = state.slices.compute.modelServingCosts;
  if (!bill || bill.companyId !== state.playerCompanyId || bill.week !== state.week) return null;
  const rows = bill.lines.filter(row => row.sourceId === id);
  return { cents: rows.reduce((n,r) => n + r.totalCents, 0), work: rows.reduce((n,r) => n + r.physicalCUw, 0) };
}

/** Payroll is paid once by the company. Allocate only the estimated portion
 * of staffed Business and Data time used on the offer. Never post another bill. */
export function staffCost(state: Readonly<GameState>, role: 'commercial' | 'data', used: number) {
  const company = state.slices.company, id = state.playerCompanyId;
  const capacity = company.lastStaff[id]?.capacity[role] ?? 0;
  if (!used || !capacity) return 0;
  const salary = CONTENT.staff.find(s => s.id === role)!.weeklyCents;
  const pay = Object.values(company.staff).filter(m => m.companyId === id && m.role === role && m.readyWeek <= state.week)
    .reduce((sum, m) => sum + careerSalary(m, salary, getEmployeeTeamSpecialty(state, m)), 0);
  return mulDiv(pay, Math.min(used, capacity), capacity);
}

export function productProfit(state: Readonly<GameState>, offer: ProductOffer) {
  const { products, markets, company } = state.slices, id = offer.companyId, u = products.lastUsage[offer.id];
  const costs = servingCost(state, offer.id);
  if (!costs || u?.week !== state.week) return null;
  const open = Object.values(products.offers).filter(p => p.companyId === id && p.status === 'active' && p.retiredWeek === undefined && signupsOpen(state, p));
  const support = Object.values(products.commercialContracts).reduce((sum, c) => sum +
    (c.companyId === id && c.lastUsage?.week === state.week ? c.lastUsage.supportStaffGranted : 0), 0);
  const available = Math.max(0, (company.lastStaff[id]?.granted.commercial ?? 0) - support);
  const acquisition = open.some(p => p.id === offer.id) ? staffCost(state,'commercial', Math.floor(available / open.length)) : 0;
  const index = products.retrievalInstalls?.[offer.id];
  const staff = acquisition + staffCost(state,'data', index?.lastUpkeepWeek === state.week ? index.lastUpkeepGranted : 0);
  const outreach = company.ledger.reduce((sum, f) => sum + (f.week === state.week && f.sourceId === offer.id && f.id.startsWith('win-back:') ? f.amountCents : 0), 0);
  const total = costs.cents + staff + outreach, contribution = u.billedCents - total;
  const trialCost = u.executedWork ? mulDiv(costs.cents, u.trialExecutedWork, u.executedWork) : 0;
  const gained = markets.movements?.[offer.id]?.gained ?? 0;
  const plans = u.plans;
  const rows: { name: string; accounts: number; net: number; costs: number; contribution: number }[] = [];
  if (plans) {
    const work = (tier: typeof plans.pro) => tier.served * requestMeter(state.slices.models.versions[tier.modelId], offer.features ?? DEFAULT_FEATURES).work;
    const starter = work(plans.starter), sum = starter + work(plans.pro);
    const share = sum ? mulDiv(total, starter, sum) : u.paidAccounts ? mulDiv(total, plans.starter.accounts, u.paidAccounts) : 0;
    for (const [name, tier, amount] of [['Starter',plans.starter,share], ['Pro',plans.pro,total-share]] as const) {
      if (tier.accounts) rows.push({ name, accounts: tier.accounts, net: tier.billedCents, costs: amount, contribution: tier.billedCents - amount });
    }
  }
  return { gross: u.grossBillCents, net: u.billedCents, credits: u.creditsCents, serving: costs.cents, work: costs.work, staff, outreach, total, contribution,
    account: u.paidAccounts ? Math.round(contribution / u.paidAccounts) : null,
    perCU: costs.work ? Math.round(contribution / (costs.work / U)) : null, rows,
    acquired: gained, acquisitionCost: gained ? Math.round((acquisition + trialCost + outreach) / gained) : null };
}
