import { regionalEnergyTerms } from '../content/facility-regions';
import type { Deployment } from '../contracts/expansion';
import { WORLD_REGIONS } from '../content/industry/world-regions';
import { CYCLES, REGIONS, TERRITORIES } from '../content/global-markets';
import { ENDINGS, PROJECTS, type Expansion, type Market, type Project, type Region } from '../contracts/expansion';
import type { GameState } from '../contracts/types';
import { canonicalStateHash } from '../core/canonical';
import { isBankrupt } from '../core/cash-crisis';

export function openWorld(week: number): Expansion {
  return {
    opened: week,
    trust: 50,
    markets: {},
    assets: [],
    ore: 0,
    refined: 0,
    hardware: 0,
    lunarOre: 0,
    discoveries: 0,
    log: [],
    ending: null,
    won: 0,
  };
}
export function emptyMarket(): Market {
  return {
    desks: {},
    buyer: {
      level: 0,
      through: 0,
      loyalty: 45,
      breaches: 0,
      rate: 0,
      volume: 0,
      model: '',
      owner: '',
      exclusive: false,
      outcome: 'Pilot open',
      renewals: 0,
    },
    equity: null,
    licence: null,
    supplierUntil: 0,
    supplierSize: 0,
    supplierLog: 'No deliveries',
    lease: 0,
  };
}
export function record(x: Expansion, week: number, text: string) {
  x.log = [{ week, text }, ...x.log].slice(0, 48);
}
export function has(x: Expansion | undefined, p: Project, w: number, r?: Region) {
  return !!x?.assets.some((a) => a.project === p && a.ready <= w && !a.sold && (!r || a.region === r));
}
// Successive events are public knowledge. Derive one stable offset per
// campaign seed, without consuming any other subsystem's random stream.
let lastSeed: GameState['seed'] | undefined;
let offset = 0;
export function cycle(state: Readonly<GameState>, week = state.week) {
  const x = state.slices.products.expansion;
  const age = x ? week - x.opened : 0;
  const index = Math.floor(age / 26);
  if (state.seed !== lastSeed) {
    lastSeed = state.seed;
    offset = parseInt(canonicalStateHash([state.seed, 'economy']), 16);
  }
  const type = (offset + index) % CYCLES.length;
  const active = age >= 26 && age % 26 < 8;
  return {
    type: active ? type : -1,
    event: CYCLES[active ? type : (type + 1) % CYCLES.length],
    active,
    until: week - (age % 26) + (active ? 7 : 26),
  };
}
export function footprint(x: Expansion, id: string) {
  return REGIONS.filter((r) => x.markets[r]?.desks[id]?.active);
}
export function localUnits(x: Expansion, r: Region, w: number) {
  return (has(x, 'campus', w, r) ? 16 : 0) + (has(x, 'joint', w, r) ? 9 : 0);
}
export function assetGate(s: Readonly<GameState>, p: Project, r: Region) {
  const x = s.slices.products.expansion;
  if (!x) return 'Launch your first region.';
  const w = s.week,
    live = footprint(x, s.playerCompanyId);
  if (x.assets.some((a) => a.project === p && (!regional(p) || a.region === r))) return 'Already commissioned.';
  if (regional(p) && !live.includes(r)) return 'Launch a service here first.';
  const needs: Partial<Record<Project, Project>> = {
    plant: 'campus',
    factory: 'refinery',
    cluster: 'campus',
    backbone: 'network',
    orbital: 'backbone',
    mission: 'orbital',
    moon: 'mission',
    discovery: 'moon',
  };
  const need = needs[p];
  if (need && !has(x, need, w, p === 'plant' || p === 'factory' ? r : undefined))
    return 'Complete ' + PROJECTS[need][0] + '.';
  if (p === 'supplier' && cycle(s).type !== 4 && !x.markets[r]?.supplierUntil)
    return 'Sign a supply agreement or wait for a disruption.';
  if (p === 'network' && live.length < 3) return 'Operate in three regions.';
  if (p === 'exchange' && live.length < 2) return 'Operate in two regions.';
  if (p === 'mission' && !has(x, 'exchange', w)) return 'Complete the research exchange.';
  if (p === 'moon' && x.lunarOre < 100) return 'Collect 100 off-world ore.';
  if (p === 'discovery' && x.trust < 70) return 'Earn 70 regional service trust.';
  return '';
}
export const regional = (p: Project) => PROJECTS[p][3] === 'Industry' && p !== 'cluster' && p !== 'startup';
export const projectCost = (x: Expansion | undefined, p: Project) =>
  PROJECTS[p][1] * 100 * (x?.hardware && ['campus', 'cluster', 'orbital'].includes(p) ? 0.8 : 1);
export function recordRegionalWeek(x: Expansion, id: string, week: number) {
  const desks = footprint(x, id).map((r) => x.markets[r]!.desks[id]);
  const sum = (f: (d: import('../contracts/expansion').Desk) => number) => desks.reduce((a, d) => a + f(d), 0);
  const row = {
    week,
    regions: desks.length,
    accounts: sum((d) => d.accounts),
    revenue: sum((d) => d.sales),
    costs: sum((d) => d.costs),
    requested: sum((d) => d.requested),
    served: sum((d) => d.served),
    trust: x.trust,
    buyers: footprint(x, id).filter((r) => {
      const b = x.markets[r]!.buyer;
      return b.owner === id && b.through >= week;
    }).length,
    affordable: sum((d) =>
      d.config.price <= 1000 && d.served > 0 && d.served * 100 >= d.requested * 98 && d.config.plan !== 'API'
        ? d.accounts
        : 0
    ),
  };
  x.history = [...(x.history ?? []), row].slice(-52);
  if (row.affordable >= 2000 && row.regions >= 4 && accessWeeks(x) === 4) {
    const prev = x.history.at(-5);
    if (!prev || prev.affordable < 2000 || prev.regions < 4)
      record(x, week, 'Access for all is ready. Review company endings.');
  }
}
export function accessWeeks(x: Expansion) {
  let good = 0;
  for (const h of (x.history ?? []).slice(-4).reverse()) {
    if (h.regions < 4 || h.affordable < 2000) break;
    good++;
  }
  return good;
}
export function victories(s: Readonly<GameState>) {
  const x = s.slices.products.expansion ?? openWorld(s.week),
    id = s.playerCompanyId;
  const active = footprint(x, id);
  const affordable = active.reduce((n, r) => {
    const d = x.markets[r]!.desks[id];
    return (
      n +
      (d.config.plan !== 'API' && d.config.price <= 1000 && d.served > 0 && d.served * 100 >= d.requested * 98
        ? d.accounts
        : 0)
    );
  }, 0);
  const deals = active.filter((r) => {
    const c = x.markets[r]!.buyer;
    return c.owner === id && c.level === 4 && c.through >= s.week;
  }).length;
  const cu = REGIONS.reduce((n, r) => n + localUnits(x, r, s.week), 0);
  return [
    {
      name: ENDINGS[0],
      progress:
        affordable +
        ' / 2,000 subscribers at $10 or less with ≥98% service · ' +
        active.length +
        ' / 4 regions · ' +
        accessWeeks(x) +
        ' / 4 consecutive weeks',
      ready: affordable >= 2000 && active.length >= 4 && accessWeeks(x) >= 4,
    },
    {
      name: ENDINGS[1],
      progress: deals + ' / 2 strategic partnerships · ' + x.trust + ' / 85 trust',
      ready: deals >= 2 && x.trust >= 85,
    },
    {
      name: ENDINGS[2],
      progress: cu + ' / 64 campus and joint CU · planetary network',
      ready: cu >= 64 && has(x, 'network', s.week),
    },
    {
      name: ENDINGS[3],
      progress: x.discoveries + ' / 3 discoveries · complete the science institute',
      ready: x.discoveries >= 3 && has(x, 'discovery', s.week),
    },
  ];
}
export function advanceProjects(s: Readonly<GameState>, x: Expansion, week: number) {
  for (const a of x.assets) {
    if (a.ready === week && !a.sold) {
      record(x, week, PROJECTS[a.project][0] + ' online in ' + WORLD_REGIONS.find((r) => r.id === a.region)!.name + '.');
      if (a.project === 'mission' || a.project === 'discovery') x.discoveries++;
    }
    if (a.ready > week || a.sold) continue;
    if (a.project === 'refinery') x.ore = Math.min(1000, x.ore + 12);
    if (a.project === 'factory' && x.refined >= 80 && x.hardware < 12) {
      x.refined -= 80;
      x.hardware++;
    }
    if (a.project === 'mission') x.lunarOre = Math.min(500, x.lunarOre + 10);
    if (a.project === 'moon' && x.lunarOre >= 10) {
      x.lunarOre -= 10;
      if ((week - a.ready) % 13 === 0) x.discoveries = Math.min(1000, x.discoveries + 1);
    }
  }
  if (x.ore >= 8 && x.refined < 2000) {
    x.ore -= 8;
    x.refined += 4;
  }
  const phase = cycle(s, week);
  if (phase.active && phase.until === week + 7) record(x, week, phase.event.join(' · '));
}
export function offerValue(s: Readonly<GameState>, r: Region, id: string) {
  const rival = s.slices.company.companies[id];
  if (!rival || isBankrupt(rival) || id === s.playerCompanyId) return null;
  const expected = Math.max(0, rival.lastWeek.revenueCents - rival.lastWeek.operatingExpenseCents);
  return {
    equity: Math.max(2500000, Math.round(rival.cashCents / 20 + expected * 5)),
    licence: Math.max(1200000, TERRITORIES[r].fee * 200),
    accepts: rival.cashCents < 5000000 || expected < 200000,
  };
}

export function regionalTerms(s: Readonly<GameState>, r: Region, id = s.playerCompanyId, w = s.week) {
  const x = s.slices.products.expansion,
    own = id === s.playerCompanyId,
    z = WORLD_REGIONS.find((q) => q.id === r)!;
  const active = (k: Parameters<typeof has>[1]) => own && has(x, k, w);
  const site = Object.values(s.slices.compute.facilities).some(
    (f) => f.companyId === id && f.status === 'active' && regionalEnergyTerms(f.region).worldRegion === r
  );
  const event = cycle(s, w).type;
  const rent = Math.round(((20000 * z.overheadBps) / 10000) * (site ? 0.85 : 1) * (event === 4 ? 1.25 : 1));
  const power = Math.round(
    ((4400 * z.energyBasisBps) / 10000) * (event === 1 ? 1.6 : 1) * (own && has(x, 'plant', w, r) ? 0.6 : 1)
  );
  const latency = Math.round(
    ((95 * 10000) / z.networkBps) * (own && has(x, 'grid', w, r) ? 0.5 : 1) * (active('backbone') ? 0.6 : 1)
  );
  const compliance = Math.round(TERRITORIES[r].rules * 100 * (event === 2 ? 2 : 1) * (active('standard') ? 0.5 : 1));
  return { rent, power, latency, compliance, site, event };
}
export function fixedCosts(s: Readonly<GameState>, r: Region, id: string, c?: Deployment, w = s.week) {
  const x = s.slices.products.expansion,
    h = regionalTerms(s, r, id, w),
    own = id === s.playerCompanyId;
  const assets = own && x ? localUnits(x, r, w) : 0;
  return (c ? h.compliance + h.rent * c.units + (c.support ? 12500 : 0) : 0) + assets * h.power;
}
export function regionalBills(s: Readonly<GameState>, id: string, w: number) {
  const x = s.slices.products.expansion;
  if (!x) return 0;
  return REGIONS.reduce((sum, r) => {
    const d = x.markets[r]?.desks[id];
    return sum + fixedCosts(s, r, id, d?.active ? d.config : undefined, w);
  }, 0);
}
