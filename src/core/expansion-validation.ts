import { REGIONS, TERRITORIES } from '../content/global-markets';
import { validDeployment, PROMISES, PROJECTS, ENDINGS, type Expansion } from '../contracts/expansion';
import type { GameState } from '../contracts/types';
import { regional } from '../modules/expansion-projects';

export function assertExpansion(s: GameState, x: Expansion) {
  function check(ok: unknown) {
    if (!ok) throw new Error('Invalid regional market, project or customer history.');
  }
  const int = (v: number, max = Number.MAX_SAFE_INTEGER) => Number.isSafeInteger(v) && v >= 0 && v <= max;
  const company = (id: string) => typeof id === 'string' && Object.hasOwn(s.slices.company.companies, id);
  check(
    x &&
      int(x.opened, s.week) &&
      int(x.trust, 100) &&
      int(x.ore, 1000) &&
      int(x.refined, 2004) &&
      int(x.hardware, 12) &&
      int(x.lunarOre, 500) &&
      int(x.discoveries, 1001) &&
      int(x.won, s.week) &&
      (x.ending === null ? !x.won : ENDINGS.includes(x.ending) && x.won >= x.opened)
  );
  check(
    Array.isArray(x.assets) &&
      x.assets.length <= 8 * Object.keys(PROJECTS).length &&
      Array.isArray(x.log) &&
      x.log.length <= 48
  );
  if (x.history !== undefined) {
    check(Array.isArray(x.history) && x.history.length <= 52);
    x.history.forEach((h, i) =>
      check(
        int(h.week, s.week) &&
          (!i || h.week === x.history![i - 1].week + 1) &&
          int(h.accounts) &&
          int(h.affordable, h.accounts) &&
          int(h.regions, 8) &&
          int(h.buyers, 8) &&
          int(h.revenue) &&
          int(h.costs) &&
          int(h.requested) &&
          int(h.served, h.requested) &&
          int(h.trust, 100)
      )
    );
  }
  const keys = new Set<string>();
  for (const a of x.assets) {
    check(
      REGIONS.includes(a.region) &&
        Object.hasOwn(PROJECTS, a.project) &&
        int(a.ready, s.week + 26) &&
        int(a.paid) &&
        typeof a.sold === 'boolean'
    );
    const key = a.project + (regional(a.project) ? a.region : '');
    check(!keys.has(key) && [80, 100].some((n) => n * PROJECTS[a.project][1] === a.paid));
    keys.add(key);
  }
  for (const row of x.log) check(int(row.week, s.week) && typeof row.text === 'string');
  check(
    x.markets &&
      typeof x.markets === 'object' &&
      !Array.isArray(x.markets) &&
      Object.keys(x.markets).every((k) => REGIONS.some((r) => r === k))
  );
  const equity = new Set<string>();
  for (const r of REGIONS) {
    const m = x.markets[r];
    if (m === undefined) continue;
    check(
      m &&
        m.desks &&
        typeof m.desks === 'object' &&
        !Array.isArray(m.desks) &&
        int(m.lease, 16) &&
        [0, 4, 12].includes(m.supplierSize) &&
        int(m.supplierUntil, s.week + 25) &&
        typeof m.supplierLog === 'string'
    );
    for (const id of [m.equity, m.licence]) check(id === null || (company(id) && id !== s.playerCompanyId));
    if (m.equity) {
      check(!equity.has(m.equity));
      equity.add(m.equity);
    }
    const b = m.buyer;
    check(
      b &&
        (b.promise === undefined || PROMISES.includes(b.promise)) &&
        int(b.level, 4) &&
        int(b.through, s.week + 52) &&
        int(b.loyalty, 100) &&
        int(b.volume, 10000) &&
        int(b.breaches, 2) &&
        int(b.rate, 600000) &&
        int(b.renewals) &&
        typeof b.outcome === 'string' &&
        typeof b.exclusive === 'boolean' &&
        (b.owner === '' ||
          (company(b.owner) && m.desks[b.owner] && s.slices.models.versions[b.model]?.companyId === b.owner))
    );
    let total = 0;
    for (const [companyId, d] of Object.entries(m.desks)) {
      check(
        company(companyId) &&
          companyId === d.company &&
          validDeployment(d.config) &&
          int(d.accounts) &&
          int(d.brand, 100) &&
          int(d.joined, s.week) &&
          int(d.lossWeeks) &&
          int(d.sales) &&
          int(d.costs) &&
          Number.isSafeInteger(d.net) &&
          int(d.requested) &&
          int(d.served, d.requested) &&
          int(d.customerRevenue) &&
          int(d.switched) &&
          int(d.quote, 100) &&
          (d.suspended === undefined || typeof d.suspended === 'boolean') &&
          typeof d.active === 'boolean' &&
          typeof d.reason === 'string' &&
          typeof d.servedBy === 'string'
      );
      check(
        s.slices.products.offers[d.config.offer]?.companyId === companyId &&
          s.slices.models.versions[d.config.model]?.companyId === companyId &&
          (!d.config.fallback || s.slices.models.versions[d.config.fallback]?.companyId === companyId)
      );
      total += d.accounts;
    }
    check(total <= TERRITORIES[r].size);
  }
}
