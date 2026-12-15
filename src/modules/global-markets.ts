import { REGIONS, TERRITORIES } from '../content/global-markets';

import { DEFAULT_FEATURES } from '../content/wave2-market';
import {
  RESOURCE_SCALE as U,
  type GameState,
  type LedgerFact,
  type ModuleContext,
  type WorkRequest,
  type ProductsSlice,
} from '../contracts/types';
import type { Deployment, Desk, Expansion, Region } from '../contracts/expansion';
import { isBankrupt, operationsSuspended } from '../core/cash-crisis';

import { requestMeter } from './product-models';
import { modelExecutionHints } from './model-runtime';
import { nativeStoreMemory } from './studio-native-serving';
import { servingModelBinding } from './serving-model-binding';
import {
  regionalTerms,
  recordRegionalWeek,
  fixedCosts,
  advanceProjects,
  cycle,
  emptyMarket,
  footprint,
  has,
  localUnits,
  record,
} from './expansion-projects';
import { award, buyerPriority, buyerTerms, newDesk, sellable } from './expansion-commerce';

const clamp = (n: number, max = 100) => Math.min(max, Math.max(0, Math.round(n)));

const requestId = (r: Region, id: string) => 'region:' + r + ':' + id;
const names = (s: Readonly<GameState>, id: string) => s.slices.company.companies[id].name;
export function usageTerms(c: Deployment) {
  if (c.plan !== 'API') return { requests: c.plan === 'Business' ? 180 : c.plan === 'Pro' ? 140 : 80, price: c.price };
  // Bill in blocks of 100 requests. Committed and reserved plans pay
  // for a minimum in exchange for a lower per-block price.
  const [requests, percent] = {
    Metered: [300, 100],
    Committed: [500, 85],
    Reserved: [700, 95],
    Batch: [400, 60],
    Enterprise: [900, 80],
  }[c.api];
  return { requests, price: Math.round((c.price * requests * percent) / 10000) };
}
export function routePlan(s: Readonly<GameState>, r: Region, d: Desk, w = s.week) {
  const x = s.slices.products.expansion!,
    m = x.markets[r]!,
    id = d.company,
    own = id === s.playerCompanyId,
    c = d.config;
  const b = m.buyer,
    enterprise = b.owner === id && b.through >= w ? b.volume : 0;
  const plan = usageTerms(c);
  // Five demand levels repeat without consuming the training random stream.
  // A commitment buys a minimum bill only if service is delivered.
  const utilization = c.plan === 'API' ? [72, 86, 95, 80, 100][(w + REGIONS.indexOf(r)) % 5] : 100;
  const requested = Math.floor((d.accounts * plan.requests * utilization) / 100) + enterprise;
  const units = c.route === 'Remote' ? 0 : Math.max(0, c.units + (own ? localUnits(x, r, w) - m.lease : 0));
  const h = regionalTerms(s, r, id, w);
  const sale = s.slices.products.offers[c.offer];
  const online = !d.suspended && sale?.status === 'active' && sale.retiredWeek === undefined && !operationsSuspended(s, id);
  const saving = own
    ? (has(x, 'startup', w) ? 0.86 : 1) *
      (has(x, 'exchange', w) ? 0.9 : 1) *
      (has(x, 'discovery', w) ? 0.5 : 1) *
      (m.licence ? 0.88 : 1)
    : 1;
  const options = [c.model, c.fallback].flatMap((key) => {
    if (!key || !online || !sellable(s, id, key)) return [];
    const model = s.slices.models.versions[key],
      meter = requestMeter(model, DEFAULT_FEATURES);
    const work = Math.max(1, Math.round(meter.work * saving)),
      mu = model.residentMU + nativeStoreMemory(model) + meter.sessionMemory;
    const room = units * 4 * U >= mu ? Math.floor((units * U) / work) : 0;
    return [{ model, work, mu, room }];
  });
  const useFallback =
    options.length > 1 &&
    ((c.route === 'Lowest cost' && options[1].work < options[0].work) ||
      (c.route !== 'Remote' && options[0].room < requested && options[1].room > options[0].room) ||
      (d.requested > d.served && options[1].work < options[0].work));
  const best = options[useFallback ? 1 : 0];
  const local = Math.min(best?.room ?? 0, requested);
  const remote = best && c.route !== 'Local' ? requested - local : 0;
  return { requested, best, local, remote, enterprise, units, plan, latency: local >= requested && units ? 18 : h.latency };
}
export function expansionRequests(s: Readonly<GameState>, w: number, company?: string): WorkRequest[] {
  const x = s.slices.products.expansion;
  if (!x) return [];
  const requests: WorkRequest[] = [];
  for (const r of REGIONS)
    for (const d of Object.values(x.markets[r]?.desks ?? {})) {
      if (!d.active || (company && d.company !== company)) continue;
      const { best, remote } = routePlan(s, r, d, w);
      if (!best || !remote) continue;
      const id = requestId(r, d.company);
      requests.push({
        id,
        companyId: d.company,
        taskId: id,
        category: 'serving',
        poolId: 'auto',
        normalizedWorkCUw: remote * best.work,
        memoryMU: best.mu,
        ...modelExecutionHints(best.model),
        priority: d.config.plan === 'API' && d.config.api === 'Batch' ? 99 : d.config.reserve ? 65 : 75,
        servingModels: servingModelBinding('product', id, 'Regional service · ' + r, best.model.id),
      });
    }
  return requests;
}

export function rivalProfile(id: string): { plan: Deployment['plan']; ratio: number; focus: Region; label: string } {
  if (id.includes('atlas')) return { plan: 'Pro', ratio: 1.18, focus: 'north-america', label: 'Premium leadership' };
  if (id.includes('swift')) return { plan: 'API', ratio: 0.68, focus: 'east-asia', label: 'High-volume API' };
  if (id.includes('harbor')) return { plan: 'Business', ratio: 0.95, focus: 'europe', label: 'Long-term contracts' };
  if (id.includes('relay')) return { plan: 'API', ratio: 0.75, focus: 'africa', label: 'Efficient inference' };
  if (id.includes('linden')) return { plan: 'Business', ratio: 1.08, focus: 'oceania', label: 'Business intelligence' };
  return { plan: 'Starter', ratio: 0.72, focus: 'south-asia', label: 'Consumer expansion' };
}
function expandRivals(s: Readonly<GameState>, x: Expansion, w: number, post: Post) {
  const player = s.playerCompanyId;
  for (const id of Object.keys(s.slices.markets.rivals).sort()) {
    const co = s.slices.company.companies[id],
      p = rivalProfile(id);
    if (!co || operationsSuspended(s, id) || co.arrearsCents || co.cashCents < 3200000) continue;
    const products = Object.values(s.slices.products.offers).filter(
      (o) => o.companyId === id && o.status === 'active' && !o.retiredWeek
    );
    const offer = products.find((o) => (o.kind === 'developer-api') === (p.plan === 'API')) ?? products[0];
    if (!offer) continue;
    const model = s.slices.products.deployments[offer.deploymentId]?.modelId;
    if (!sellable(s, id, model)) continue;
    const fit = Math.max(2, Math.ceil(s.slices.models.versions[model].residentMU / (4 * U)) + 1);
    if (fit > 12) continue;
    const score = (r: Region) => {
      const desks = x.markets[r]?.desks ?? {},
        own = desks[player];
      return (
        (r === p.focus ? 6 : 0) +
        (p.plan === TERRITORIES[r].focus ? 3 : 0) +
        (own?.active && own.sales > own.costs ? 7 : 0) -
        Object.values(desks).filter((d) => d.active).length * 2 +
        TERRITORIES[r].size / 4000
      );
    };
    const r = REGIONS.filter(
      (r) => !x.markets[r]?.desks[id] || (!x.markets[r]?.desks[id]?.active && w - x.markets[r]!.desks[id].joined >= 52)
    ).sort((a, b) => score(b) - score(a) || a.localeCompare(b))[0];
    if (!r || footprint(x, id).length >= 3) continue;
    const t = TERRITORIES[r],
      cost = t.fee * 100;
    const entry = newDesk(
      id,
      {
        offer: offer.id,
        model,
        fallback: null,
        plan: p.plan,
        price: Math.round(t.price * p.ratio),
        route: 'Local',
        units: fit,
        reserve: 1,
        resident: true,
        api: p.plan === 'API' ? 'Committed' : 'Metered',
        support: false,
      },
      w
    );
    if (co.cashCents < cost + 13 * fixedCosts(s, r, id, entry.config, w)) continue;
    (x.markets[r] ??= emptyMarket()).desks[id] = entry;
    post(id, r, 'entry', cost, 'expense', 'Regional launch', 'capital');
    record(x, w, co.name + ' opened in ' + r.replaceAll('-', ' ') + '.');
  }
}
type Post = (
  companyId: string,
  r: Region,
  key: string,
  cents: number,
  kind: LedgerFact['kind'],
  label: string,
  category?: LedgerFact['category']
) => void;

// Allocate a finite number of shoppers by relative appeal, with an outside
// option. A lost customer becomes eligible again on the following intake.
function acquire(s: Readonly<GameState>, x: Expansion, r: Region, rows: Desk[], w: number) {
  const t = TERRITORIES[r],
    event = cycle(s, w).type;
  const scored = rows.map((d) => {
    const c = d.config,
      own = d.company === s.playerCompanyId;
    const model = s.slices.models.versions[d.servedBy];
    if (!d.active || !model) return 0;
    const skill = model.capabilityBps[c.plan === 'API' ? 'coding' : c.plan === 'Business' ? 'documents' : 'conversation'];
    // Capability matters most for complex work. A compact model can still compete on price.
    const threshold = t.focus === 'Starter' ? 3800 : t.focus === 'Business' ? 4900 : t.focus === 'Pro' ? 5800 : 5200;
    const quality = ((skill + model.reliabilityBps) / 15500) * Math.min(1.22, Math.max(0.42, skill / threshold)),
      latency = regionalTerms(s, r, d.company, w).latency;
    const value = Math.min(1.65, t.price / c.price);
    const volume =
      c.plan === 'API'
        ? (c.api === 'Metered' ? 1 : c.api === 'Enterprise' ? 0.48 : 0.85) * (own && has(x, 'tools', w) ? 1.45 : 1)
        : 1;
    const access = c.resident
      ? 1.15
      : c.route === 'Local'
        ? 1.05
        : r === 'europe'
          ? 0.46
          : Math.max(0.62, 1 - latency / 600);
    const ramp = Math.min(1, 0.55 + (w - d.joined) * 0.045);
    const specialist = skill;
    const fit =
      c.plan === 'Pro' || c.plan === 'Business' || c.plan === 'API' ? Math.max(0.58, Math.min(1.18, specialist / 5500)) : 1;
    const position = ramp * fit * (c.plan === t.focus ? 1.7 : 1) * (own ? 0.6 + x.trust / 125 : 1);
    const capacity = d.requested ? d.served / d.requested : 1;
    const compact = t.focus === 'Starter' && model.family === 'compact' ? 1.22 : 1;
    return compact * quality * value * value * access * volume * position * (0.45 + d.brand / 100) * capacity;
  });
  const competitors = scored.reduce((n, v) => n + v, r === 'north-america' ? 2.4 : 1.2);
  const vacant = Math.max(0, t.size - rows.reduce((n, d) => n + d.accounts, 0));
  const intake = Math.floor(
    vacant * 0.03 * (event === 0 ? 1.25 : event === 3 ? 0.75 : 1) * (has(x, 'backbone', w) ? 1.15 : 1)
  );
  rows.forEach((d, i) => {
    if (!d.active) return;
    const c = d.config,
      api = c.plan === 'API';
    const tools = d.company === s.playerCompanyId && has(x, 'tools', w) && api;
    const churn =
      (tools ? 0.012 : 0.022) +
      Math.max(0, c.price / t.price - 1.1) * 0.11 +
      (d.requested ? 1 - d.served / d.requested : 0) * 0.55;
    const lost = Math.min(d.accounts, Math.ceil(d.accounts * churn));
    const bonus = event === 5 && d.company === s.playerCompanyId && has(x, 'standard', w) ? 1.2 : 1;
    const won = Math.floor((((intake * scored[i]) / competitors) * bonus) / (api ? 3 : 1));
    d.accounts += won - lost;
    d.reason =
      won +
      ' joined · ' +
      lost +
      ' left · ' +
      (d.suspended
        ? 'local service paused'
        : s.slices.products.offers[c.offer]?.status === 'paused'
          ? 'parent offer paused'
          : !d.servedBy
            ? 'model unavailable'
            : d.requested > d.served
              ? 'capacity shortfall'
              : c.price > t.price * 1.1
                ? 'price above market'
                : c.plan !== t.focus
                  ? 'local buyers prefer ' + t.focus
                  : 'strong market fit');
  });
}

export function settleExpansion(s: Readonly<GameState>, products: ProductsSlice, ctx: ModuleContext): LedgerFact[] {
  const x = products.expansion,
    w = ctx.week,
    player = s.playerCompanyId,
    facts: LedgerFact[] = [];
  if (!x) return facts;
  const post: Post = (
    companyId,
    r,
    key,
    amountCents,
    kind,
    label,
    category = kind === 'receipt' ? 'revenue' : 'operating'
  ) => {
    if (amountCents > 0)
      facts.push({
        id: 'global:' + companyId + ':' + r + ':' + key + ':' + w,
        week: w,
        sourceId: 'global:' + r,
        companyId,
        kind,
        category,
        amountCents,
        label: r.replaceAll('-', ' ') + ' · ' + label,
      });
  };
  advanceProjects(s, x, w);
  // Physical work, including a donated campus CU, can only be used once.
  let shared = has(x, 'orbital', w) ? 32 : 0;
  if (x.assets.some((a) => a.project === 'mission' && a.ready > w)) shared -= 8;
  if (has(x, 'moon', w)) shared += 48;
  const routes = new Map<Desk, ReturnType<typeof routePlan>>();
  for (const r of REGIONS)
    for (const d of Object.values(x.markets[r]?.desks ?? {})) {
      if (!d.active) continue;
      const plan = routePlan(s, r, d, w);
      routes.set(d, plan);
      if (d.company === player && has(x, 'network', w)) {
        const spare =
          localUnits(x, r, w) -
          x.markets[r]!.lease -
          d.config.reserve -
          Math.ceil((plan.local * (plan.best?.work ?? 0)) / U);
        shared += Math.max(0, spare);
      }
    }
  let trust = 0;
  for (const r of REGIONS) {
    const m = x.markets[r];
    if (!m) continue;
    const b = m.buyer,
      rows = Object.values(m.desks).sort((a, b) => a.company.localeCompare(b.company));
    if (m.lease) post(player, r, 'lease', m.lease * 12500, 'receipt', 'Capacity lease');
    if (!m.desks[player]?.active)
      post(player, r, 'upkeep', fixedCosts(s, r, player, undefined, w), 'expense', 'Campus upkeep');
    if (m.supplierUntil < w) m.supplierSize = 0;
    if (m.equity) {
      const co = s.slices.company.companies[m.equity],
        payout = Math.min(
          co.cashCents,
          Math.max(0, Math.floor((co.lastWeek.revenueCents - co.lastWeek.operatingExpenseCents) * 0.05))
        );
      if (!co.arrearsCents && !isBankrupt(co)) {
        post(player, r, 'dividend', payout, 'receipt', '5% profit share', 'financing');
        post(co.id, r, 'dividend', payout, 'expense', '5% profit share', 'financing');
      }
    }
    for (const d of rows) {
      const plan = routes.get(d);
      if (!plan) continue;
      const id = d.company,
        c = d.config,
        own = id === player,
        co = s.slices.company.companies[id];
      if (isBankrupt(co)) {
        d.active = false;
        d.accounts = 0;
        continue;
      }
      const { requested, best, local, remote, enterprise } = plan;
      const grant = ctx.resources.computeGrants.find((g) => g.requestId === requestId(r, id));
      let served = local + (best ? Math.min(remote, Math.floor((grant?.hardwareEffectiveCUw ?? 0) / best.work)) : 0);
      if (
        own &&
        best &&
        shared > 0 &&
        c.route !== 'Local' &&
        !c.resident &&
        served < requested &&
        best.mu <= shared * 4 * U
      ) {
        const extra = Math.min(requested - served, Math.floor((shared * U) / best.work));
        served += extra;
        shared -= Math.ceil((extra * best.work) / U);
      }
      d.served = served;
      d.requested = requested;
      d.servedBy = best?.model.id ?? '';
      const service = requested ? served / requested : best ? 1 : 0;
      d.brand = clamp(d.brand + (service >= 0.98 ? 2 : -8));
      d.customerRevenue = 0;
      if (enterprise) {
        const ok =
          served * 100 >= enterprise * (b.promise === 'Throughput' ? 100 : 98) &&
          !!best &&
          (!(b.exclusive || b.promise === 'Continuity') || best.model.id === b.model) &&
          (b.promise !== 'Residency' || c.resident) &&
          (b.promise !== 'Throughput' || c.reserve >= 2);
        b.breaches = ok ? 0 : b.breaches + 1;
        const priority=buyerPriority(r);
        const match=priority==='Residency'?c.resident:priority==='Throughput'?c.reserve>=2&&served>=requested:best?.model.id===b.model;
        b.loyalty = clamp(b.loyalty + (ok ? match?4:2 : -20));
        d.customerRevenue = ok ? b.rate : 0;
        if (b.breaches >= 2) {
          b.through = w;
          b.loyalty = 15;
          b.outcome = 'Service lost after two missed guarantees.';
          record(x, w, TERRITORIES[r].buyer + ' · ' + b.outcome);
        }
      }
      const delivered = Math.max(0, served - enterprise),
        blocks = delivered / plan.plan.requests;
      const minimum =
        c.plan !== 'API' ? 0 : c.api === 'Committed' ? 0.9 : c.api === 'Reserved' ? 1 : c.api === 'Enterprise' ? 0.85 : 0;
      const bill = service >= 0.98 ? Math.max(d.accounts * minimum, blocks) : blocks;
      d.sales = Math.round(bill * plan.plan.price) + d.customerRevenue;
      d.costs = fixedCosts(s, r, id, c, w) + Math.round(own && has(x, 'joint', w, r) ? d.sales * 0.08 : 0);
      d.net += d.sales - d.costs;
      d.lossWeeks = d.sales < d.costs ? d.lossWeeks + 1 : 0;
      d.quote = Math.round(service * 100);
      post(id, r, 'service', d.sales, 'receipt', 'Regional billings');
      post(id, r, 'operations', d.costs, 'expense', 'Local capacity, power & compliance');
      if (own) {
        if (requested) trust += service < 0.95 ? -4 : service >= 0.99 ? 1 : 0;
        if (!s.slices.products.offers[c.offer] || s.slices.products.offers[c.offer].retiredWeek !== undefined) {
          d.active = false;
          d.accounts = 0;
          record(x, w, 'Retirement closed service in ' + r + '.');
        }
      } else {
        if (d.lossWeeks >= 6 || co.cashCents < 2 * d.costs || !best) {
          d.active = false;
          d.accounts = 0;
          record(x, w, names(s, id) + ' withdrew from ' + r + '.');
        } else if (w % 4 === 0) {
          const competing = m.desks[player];
          if (competing?.active && competing.accounts > d.accounts && d.sales > d.costs * 1.12)
            c.price = Math.max(Math.round(TERRITORIES[r].price * 0.55), Math.round(c.price * 0.94));
          const cheaper = Object.values(s.slices.models.versions)
            .filter(
              (q) =>
                q.companyId === id &&
                q.residentMU < best.model.residentMU &&
                q.capabilityBps.conversation >= best.model.capabilityBps.conversation * 0.82 &&
                sellable(s, id, q.id)
            )
            .sort((a, b) => a.residentMU - b.residentMU)[0];
          if (cheaper && cheaper.id !== c.model && service < 0.98) c.fallback = cheaper.id;
          if (service < 0.98 && co.cashCents > 13 * d.costs && c.units < 64) c.units++;
          // Meet profitable demand with existing research before commissioning larger models.
          const skill = c.plan === 'API' ? 'coding' : c.plan === 'Business' ? 'documents' : 'conversation';
          const leader = Object.values(s.slices.models.versions)
            .filter(
              (q) =>
                q.companyId === id &&
                q.id !== c.model &&
                q.capabilityBps[skill] > best.model.capabilityBps[skill] + 300 &&
                sellable(s, id, q.id) &&
                q.residentMU + nativeStoreMemory(q) + requestMeter(q, DEFAULT_FEATURES).sessionMemory <= c.units * 4 * U &&
                requestMeter(q, DEFAULT_FEATURES).work * requested <= c.units * U * 0.9
            )
            .sort((a, b) => b.capabilityBps[skill] - a.capabilityBps[skill] || a.id.localeCompare(b.id))[0];
          if (leader && d.sales > d.costs && (!b.owner || b.owner !== id || b.through < w)) {
            c.fallback = c.model;
            c.model = leader.id;
            record(x, w, names(s, id) + ' upgraded its ' + r.replaceAll('-', ' ') + ' service to ' + leader.name + '.');
          }
        }
      }
    }
    acquire(s, x, r, rows, w);
    if (b.owner && b.through < w) {
      const competing = rows
        .filter((d) => d.company !== player && d.active)
        .map((d) => buyerTerms(s, m, r, d.company, 10, false))
        .filter((v) => !v.reason)
        .sort((a, b) => b.score - a.score)[0];
      if (competing) {
        award(s, m, r, competing);
        record(x, w, b.outcome);
      } else {
        b.owner = '';
        b.outcome = 'Term ended. Pilot open.';
      }
    }
  }
  x.trust = clamp(x.trust + Math.min(2, trust) + (has(x, 'standard', w) && trust > 0 ? 1 : 0));
  recordRegionalWeek(x, player, w);
  if ((w - x.opened) % 13 === 2) expandRivals(s, x, w, post);
  return facts;
}
