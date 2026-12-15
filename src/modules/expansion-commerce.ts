import { REGIONS, STAGES, TERRITORIES } from '../content/global-markets';
import {
  PROJECTS,
  type Deployment,
  type Desk,
  type ExpansionAction,
  type Market,
  type PromiseKind,
  type Region,
} from '../contracts/expansion';
import type { CommandQuote, DomainResult, GameCommand, GameState, LedgerFact, Rejection } from '../contracts/types';
import {
  fixedCosts,
  assetGate,
  cycle,
  emptyMarket,
  footprint,
  has,
  localUnits,
  offerValue,
  openWorld,
  projectCost,
  record,
  regional,
  victories,
} from './expansion-projects';
import { commercialReleaseRejection } from './commercial-models';
import { modelAvailableForNewWork } from './model-library';
import { supplyActiveSinceWeek } from './industry-supply-stock';
import { operationsSuspended } from '../core/cash-crisis';

export function sellable(s: Readonly<GameState>, company: string, id: string) {
  const model = s.slices.models.versions[id];
  return (
    !!model &&
    model.status !== 'checkpoint' &&
    modelAvailableForNewWork(s, company, id) &&
    !commercialReleaseRejection(s, id)
  );
}
export function newDesk(company: string, config: Deployment, week: number): Desk {
  return {
    company,
    config,
    active: true,
    joined: week,
    accounts: 0,
    brand: 10,
    lossWeeks: 0,
    served: 0,
    requested: 0,
    sales: 0,
    costs: 0,
    net: 0,
    customerRevenue: 0,
    servedBy: '',
    reason: 'Opening',
    switched: 0,
    quote: 0,
  };
}
export const buyerPriority = (r: Region): PromiseKind =>
  r === 'europe' || r === 'middle-east'
    ? 'Residency'
    : r === 'east-asia' || r === 'south-asia' || r === 'africa'
      ? 'Throughput'
      : 'Continuity';
export function buyerTerms(
  s: Readonly<GameState>,
  m: Market,
  r: Region,
  company: string,
  discount: number,
  exclusive: boolean,
  promise: PromiseKind = 'Standard',
  effective = s.week
) {
  const b = m.buyer,
    d = m.desks[company],
    model = s.slices.models.versions[d?.config.model];
  const stage = b.owner === company && b.loyalty >= 50 ? Math.min(4, b.level + 1) : 0;
  const volume = [500, 2000, 4000, 7000, 10000][stage];
  const weeks = [4, 13, 26, 39, 52][stage];
  const phase = cycle(s, effective);
  const rate = Math.round(
    (55000 + volume * 32) *
      (1 - discount / 100) *
      (exclusive ? 1.25 : 1) *
      (phase.type === 3 ? 0.82 : 1) *
      (r === 'middle-east' ? 1.25 : 1)
  );
  const loyalty = b.owner === company ? b.loyalty : 40;
  const score = Math.floor(
    (model?.capabilityBps.documents ?? 0) / 200 +
      loyalty / 2 +
      discount +
      (exclusive ? 6 : 0) +
      (promise === buyerPriority(r) ? 12 : promise !== 'Standard' ? 3 : 0) +
      (d?.config.resident ? 7 : 0) -
      (d?.requested && d.served < d.requested * 0.95 ? 20 : 0)
  );
  const x = s.slices.products.expansion;
  const reason =
    !d?.active || d.suspended || !model
      ? 'Launch here first.'
      : !sellable(s, company, model.id) || s.slices.products.offers[d.config.offer]?.status !== 'active'
        ? 'Restore active service before bidding.'
        : b.through >= effective
          ? 'Bidding opens in the final service week.'
          : promise === 'Throughput' && d.config.reserve < 2
            ? 'Reserve at least 2 local CU for guaranteed throughput.'
            : promise === 'Residency' && !d.config.resident
              ? 'Enable local residency first.'
              : exclusive && stage < 4
                ? 'Exclusivity is available at the strategic stage.'
                : stage >= 3 && (!x || footprint(x, company).length < 2)
                  ? 'Regional agreements require a second territory.'
                  : (r === 'europe' || (phase.type === 2 && !has(x, 'standard', effective))) && !d.config.resident
                    ? 'The buyer requires local residency.'
                    : model.capabilityBps.documents < 1200 + stage * 500
                      ? 'Choose a model with documents ≥ ' +
                        (12 + stage * 5) +
                        ' before bidding. Current score ' +
                        (model.capabilityBps.documents / 100).toFixed(1) +
                        '.'
                      : d.config.plan === 'API' && d.config.api !== 'Enterprise'
                        ? 'Select the Enterprise API agreement.'
                        : '';
  return { stage, volume, weeks, rate, score, reason, exclusive, company, promise };
}
export function auction(
  s: Readonly<GameState>,
  m: Market,
  r: Region,
  discount: number,
  exclusive: boolean,
  promise: PromiseKind = 'Standard',
  effective = s.week + 1
) {
  const offer = buyerTerms(s, m, r, s.playerCompanyId, discount, exclusive, promise, effective);
  const rival = Object.keys(m.desks)
    .filter((id) => id !== s.playerCompanyId && !operationsSuspended(s, id))
    .map((id) => buyerTerms(s, m, r, id, id.includes('harbor') ? 20 : 10, false, 'Standard', effective))
    .filter((row) => !row.reason)
    .sort((a, b) => b.score - a.score || a.company.localeCompare(b.company))[0];
  return { offer, rival, winner: rival && rival.score > offer.score ? rival : offer };
}
export function award(s: Readonly<GameState>, m: Market, r: Region, bid: ReturnType<typeof buyerTerms>) {
  const b = m.buyer,
    d = m.desks[bid.company],
    renew = b.owner === bid.company;
  Object.assign(b, {
    owner: bid.company,
    loyalty: renew ? b.loyalty : 45,
    breaches: 0,
    through: s.week + bid.weeks - 1,
    rate: bid.rate,
    volume: bid.volume,
    level: bid.stage,
    model: d.config.model,
    exclusive: bid.exclusive,
    promise: bid.promise,
    renewals: renew ? b.renewals + 1 : 0,
    outcome:
      TERRITORIES[r].buyer +
      ' awarded ' +
      STAGES[bid.stage].toLowerCase() +
      ' to ' +
      s.slices.company.companies[bid.company].name +
      '.',
  });
}
export function expansionBlock(s: Readonly<GameState>, a: ExpansionAction, effective = s.week + 1) {
  const x = s.slices.products.expansion,
    r = a.region,
    m = x?.markets[r],
    id = s.playerCompanyId,
    d = m?.desks[id],
    b = m?.buyer;
  switch (a.op) {
    case 'deploy': {
      const c = a.config,
        p = s.slices.products.offers[c.offer];
      if (!p || p.companyId !== id || p.retiredWeek !== undefined || p.status !== 'active' || p.transition)
        return 'Choose a live offer without a retirement notice.';
      if ((c.plan === 'API') !== (p.kind === 'developer-api')) return 'API plans need a live Developer API product.';
      if (!sellable(s, id, c.model) || (c.fallback && !sellable(s, id, c.fallback)))
        return 'Choose evaluated, commercially available models.';
      const units = c.units + (x ? localUnits(x, r, effective) : 0) - (m?.lease ?? 0);
      if ((c.route === 'Local' || c.resident) && units <= 0) return 'Rent at least one local CU or commission a campus.';
      if (c.reserve > units || (c.plan === 'API' && c.api === 'Reserved' && !c.reserve))
        return 'Reserved throughput needs dedicated local CU.';
      if (c.plan === 'API' && c.api === 'Batch' && c.reserve) return 'Batch runs on spare capacity only.';
      if (b?.owner === id && b.through >= effective) {
        if (b.promise === 'Residency' && !c.resident) return 'Keep residency for the signed term.';
        if (b.promise === 'Throughput' && c.reserve < 2) return 'Keep 2 reserved CU for the signed term.';
        if (b.promise === 'Continuity' && c.model !== b.model) return 'Keep the signed model until renewal.';
      }
      if (b?.owner === id && b.through >= effective && b.exclusive && (!c.reserve || c.model !== b.model))
        return 'The exclusive term requires reserved capacity and its signed model.';
      return '';
    }
    case 'suspend':
      return !d?.active
        ? 'Open this market first.'
        : a.paused === !!d.suspended
          ? 'Service is already in that state.'
          : a.paused && b?.owner === id && b.through >= effective
            ? 'Finish the signed agreement before suspending this market.'
            : '';
    case 'withdraw':
      return !d?.active
        ? 'No active deployment.'
        : b?.owner === id && b.through >= effective
          ? 'Finish the customer agreement first.'
          : '';
    case 'bid':
      return !m
        ? 'Open a market.'
        : buyerTerms(s, m, r, id, a.discount, a.exclusive, a.promise, effective).reason ||
            (a.quotedRate !== undefined &&
            buyerTerms(s, m, r, id, a.discount, a.exclusive, a.promise, effective).rate !== a.quotedRate
              ? 'Terms have changed. Review the new bid.'
              : '') ||
            (a.exclusive && !d?.config.reserve ? 'Reserve local capacity before promising exclusive service.' : '');
    case 'build':
      return assetGate(s, a.project, r);
    case 'spin':
      return !x || !regional(a.project) || !has(x, a.project, s.week, r)
        ? 'Choose an operating regional division.'
        : d?.active || m?.lease || m?.supplierSize
          ? 'Wind down service, leases and orders before sale.'
          : '';
    case 'supply':
      return !x || !m
        ? 'Open this market first.'
        : a.units && supplyActiveSinceWeek(s, id) === null
          ? 'Complete Regional supply markets (SUP1) first.'
          : '';
    case 'lease':
      return !x ||
        !m ||
        a.units > localUnits(x, r, s.week) ||
        a.units + (d?.active ? d.config.reserve : 0) > localUnits(x, r, s.week) + (d?.config.units ?? 0)
        ? 'Lease only unreserved campus capacity.'
        : '';
    case 'finish':
      return x?.ending
        ? 'Already concluded.'
        : victories(s).find((v) => v.name === a.ending)?.ready
          ? ''
          : 'Meet the ending requirements.';
    case 'equity':
    case 'licence': {
      const deal = offerValue(s, r, a.rival);
      if (!m || !deal || !m.desks[a.rival]?.active) return 'Choose a competing operator.';
      if (a.op === 'equity' && REGIONS.some((k) => x?.markets[k]?.equity === a.rival))
        return 'You already hold 5% of this rival.';
      if (m[a.op]) return 'This agreement is already in place.';
      return deal.accepts || a.premium ? '' : 'The rival requests a premium. Offer 25% more or wait.';
    }
  }
}
export function validateExpansion(s: Readonly<GameState>, cmd: GameCommand): Rejection | undefined {
  if (cmd.payload.kind !== 'expand_lab') return;
  const a = cmd.payload.action;
  if (cmd.companyId !== s.playerCompanyId)
    return { code: 'INVALID_COMMAND', message: 'Only the lab owner can make this investment.' };
  if (
    s.queuedCommands.some((q) => q.id !== cmd.id && q.payload.kind === 'expand_lab' && q.payload.action.region === a.region)
  )
    return { code: 'NOT_READY', message: 'Finish or withdraw the pending decision for this region.' };
  const message = expansionBlock(s, a, cmd.issuedForWeek);
  if (message) return { code: 'NOT_READY', message };
}
export function expansionQuote(s: Readonly<GameState>, a: ExpansionAction, w = s.week + 1): CommandQuote {
  const x = s.slices.products.expansion,
    r = a.region,
    m = x?.markets[r],
    d = m?.desks[s.playerCompanyId];
  const deal = a.op === 'licence' || a.op === 'equity' ? offerValue(s, r, a.rival) : null;
  const cost =
    a.op === 'deploy' && !d?.active
      ? TERRITORIES[r].fee * 100
      : a.op === 'build'
        ? projectCost(x, a.project)
        : (a.op === 'licence' || a.op === 'equity') && deal
          ? Math.round(deal[a.op] * (a.premium ? 1.25 : 1))
          : 0;
  return {
    upfrontCostCents: cost,
    weeklyCostDeltaCents:
      a.op === 'deploy'
        ? fixedCosts(s, r, s.playerCompanyId, a.config, w) -
          fixedCosts(s, r, s.playerCompanyId, d?.active ? d.config : undefined, w)
        : 0,
    summary:
      a.op === 'build'
        ? PROJECTS[a.project][4]
        : a.op === 'withdraw'
          ? 'End regional service and release local rentals. Remaining accounts leave.'
          : a.op === 'spin'
            ? 'Sell this division permanently for 55% of its original cost.'
            : 'Changes settle next week. Actual demand, service and regional bills determine profit.',
  };
}
export function applyExpansion(s: Readonly<GameState>, cmd: GameCommand, a: ExpansionAction): DomainResult {
  const x = structuredClone(s.slices.products.expansion ?? openWorld(s.week)),
    r = a.region,
    m = (x.markets[r] ??= emptyMarket());
  const id = s.playerCompanyId,
    d = m.desks[id],
    w = s.week;
  const facts: LedgerFact[] = [],
    cost = expansionQuote(s, a, w).upfrontCostCents;
  const charge = (companyId: string, kind: LedgerFact['kind'], amountCents: number, label: string) => {
    if (amountCents)
      facts.push({
        id: 'investment:' + cmd.id + ':' + kind,
        sourceId: cmd.id,
        week: w,
        companyId,
        amountCents,
        label,
        kind,
        category: 'capital',
      });
  };
  const title =
    a.op === 'build' || a.op === 'spin'
      ? PROJECTS[a.project][0]
      : a.op === 'deploy'
        ? 'Regional launch'
        : 'Corporate ' + a.op;
  charge(id, 'expense', cost, title);
  let note = '';
  switch (a.op) {
    case 'deploy': {
      const row = d?.active ? d : newDesk(id, a.config, w);
      if (d?.active && a.config.model !== d.config.model) {
        const churn = Math.ceil(d.accounts * (d.config.plan === 'API' && !a.config.support ? 0.18 : 0.03));
        row.accounts -= churn;
        row.switched = churn;
        if (m.buyer.owner === id) m.buyer.loyalty = Math.max(0, m.buyer.loyalty - (a.config.support ? 2 : 10));
        note = churn + ' accounts left during the model change.';
      }
      row.config = structuredClone(a.config);
      m.desks[id] = row;
      break;
    }
    case 'suspend':
      d.suspended = a.paused;
      note = a.paused ? 'Local service suspended. Fixed bills continue.' : 'Local service restored.';
      break;
    case 'withdraw':
      d.active = false;
      d.accounts = 0;
      break;
    case 'bid':
      award(s, m, r, auction(s, m, r, a.discount, a.exclusive, a.promise, w).winner);
      note = m.buyer.outcome;
      break;
    case 'build': {
      const terms = PROJECTS[a.project];
      if (cost < terms[1] * 100) x.hardware--;
      if (a.project === 'moon') x.lunarOre -= 100;
      x.assets.push({ region: r, project: a.project, ready: w + terms[2], paid: cost, sold: false });
      break;
    }
    case 'spin': {
      const asset = x.assets.find((p) => p.project === a.project && p.region === r && !p.sold)!;
      asset.sold = true;
      charge(id, 'receipt', Math.floor(asset.paid * 0.55), 'Division sale');
      break;
    }
    case 'supply':
      m.supplierSize = a.units;
      m.supplierUntil = a.units ? w + 25 : 0;
      break;
    case 'lease':
      m.lease = a.units;
      break;
    case 'equity':
    case 'licence':
      m[a.op] = a.rival;
      charge(a.rival, 'receipt', cost, title);
      break;
    case 'finish':
      x.ending = a.ending;
      x.won = w;
      note = 'Company ending · ' + x.ending + '. Sandbox play continues.';
      break;
  }
  const message = note || title + ' · ' + r.replaceAll('-', ' ') + '.';
  record(x, w, message);
  return {
    updates: { products: { ...s.slices.products, expansion: x } },
    facts,
    messages: [{ companyId: id, category: 'market', message }],
  };
}
