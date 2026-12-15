'use client';
import { useState } from 'react';
import { Trophy, ArrowUpRight } from 'lucide-react';
import type { GameState } from '../contracts/types';
import type { StudioPanelId } from '../core/studio-tasks';
import { formatMoney } from '../core/math';
import { getKnownWeeklyBaseCost } from '../core/selectors';
import { footprint, victories } from '../modules/expansion-projects';

import type { Region } from '../contracts/expansion';
import type { MarketView } from './global-markets';

export function RegionalProgress({ game: s, from, to }: { game: GameState; from: number; to: number }) {
  const rows = s.slices.products.expansion?.history?.filter((h) => h.week >= from && h.week <= to) ?? [];
  const end = rows.at(-1);
  if (!end) return null;
  const peak = Math.max(1, ...rows.map((h) => h.accounts));
  const sales = rows.reduce((v, h) => v + h.revenue - h.costs, 0);
  const missed = rows.reduce((v, h) => v + h.requested - h.served, 0);
  const baseline = s.slices.products.expansion?.history?.find((h) => h.week === rows[0].week - 1);
  return (
    <section className="market-trend">
      <div className="op-heading">
        <strong>{end.accounts.toLocaleString('en-US')} regional accounts</strong>
        <small>
          W{rows[0].week}–{end.week}
        </small>
      </div>
      <div
        className="regional-bars"
        role="img"
        aria-label={'Regional accounts from ' + rows[0].accounts + ' to ' + end.accounts}
      >
        {rows.map((h) => (
          <span
            key={h.week}
            title={'W' + h.week + ' · ' + h.accounts + ' accounts · ' + formatMoney(h.revenue - h.costs)}
            data-gap={h.served < h.requested}
            style={{ height: Math.max(4, (h.accounts * 100) / peak) + '%' }}
          />
        ))}
      </div>
      <p>
        {baseline && <>Net {end.accounts - baseline.accounts} · </>}
        {end.buyers} active buyers · {end.regions} regions · {missed.toLocaleString('en-US')} missed requests
      </p>
      <p>{formatMoney(sales)} service margin before leases, shared costs and investment</p>
    </section>
  );
}

export function Legacy({ game: s }: { game: GameState }) {
  const x = s.slices.products.expansion;
  if (!x?.ending) return null;
  const story = {
    'Access for all': 'Affordable, dependable service reached thousands of subscribers.',
    'Trusted partner': 'Major buyers put their most important work in your hands.',
    'Compute backbone': 'Your campuses form a planetary computing network.',
    'Scientific frontier': 'Your institute turned off-world computing into scientific discovery.',
  };
  return (
    <section className="legacy-award" role="status">
      <Trophy size={25} />
      <small>Company legacy · W{x.won}</small>
      <h3>{x.ending}</h3>
      <p>{story[x.ending]}</p>
      <small>Legacy recorded. Your lab can keep growing.</small>
    </section>
  );
}
export function LegacyGoals({ game }: { game: GameState }) {
  if (game.slices.products.expansion?.ending) return <Legacy game={game} />;
  return (
    <details className="legacy-goals">
      <summary>Company endings · {victories(game).filter((v) => v.ready).length} of 4 available</summary>
      {victories(game).map((v) => (
        <p key={v.name}>
          <strong>
            {v.name}
            {v.ready ? ' ✓' : ''}
          </strong>{' '}
          · {v.progress}
        </p>
      ))}
      <a href="#global-markets/north-america">Open Regions</a> and select World &amp; space to choose a legacy.
    </details>
  );
}
export function StudioDirection({
  game: s,
  onOpen,
  onMarkets,
}: {
  game: GameState;
  onOpen: (p: StudioPanelId) => void;
  onMarkets: (r?: Region, v?: MarketView) => void;
}) {
  const id = s.playerCompanyId,
    x = s.slices.products.expansion,
    regions = x ? footprint(x, id) : [],
    first = regions[0] ?? 'north-america';
  const company = s.slices.company.companies[id],
    bills = getKnownWeeklyBaseCost(s);
  const assets = x?.assets.filter((a) => !a.sold && a.ready <= s.week) ?? [];
  const paths = [
    {
      label: 'Grow subscriptions',
      detail: 'Compare acquisition and service before changing plans.',
      action: 'Review offers',
      go: () => onOpen('product'),
    },
    {
      label: 'Expand regionally',
      detail: regions.length
        ? 'Check missed service and local contribution before opening another market.'
        : 'Compare local demand, prices and infrastructure.',
      action: regions.length ? 'Compare markets' : 'Explore regions',
      go: () => onMarkets(first, regions.length ? 'Results' : 'Map'),
    },
    {
      label: 'Win a buyer',
      detail: 'Bid for recurring revenue or renew an existing service promise.',
      action: 'Review buyers',
      go: () => onMarkets(first, 'Customers'),
    },
    {
      label: 'Invest in capacity',
      detail: 'Compare the operating return on owned capacity with current rent.',
      action: 'Compare infrastructure',
      go: () => onMarkets(first, 'Industry'),
    },
    {
      label: 'Choose a legacy',
      detail:
        victories(s).filter((v) => v.ready).length +
        ' of four endings available. Check your progress and choose when ready.',
      action: 'Review endings',
      go: () => onMarkets(first, 'World & space'),
    },
  ];
  const [focus, set] = useState(regions.length ? 1 : 0),
    goal = paths[focus];
  return (
    <div className="company-direction">
      <Legacy game={s} />
      <label className="studio-eyebrow">
        STRATEGIC FOCUS
        <select value={focus} onChange={(e) => set(Number(e.target.value))}>
          {paths.map((p, i) => (
            <option key={i} value={i}>
              {p.label}
            </option>
          ))}
        </select>
      </label>
      <p>{goal.detail}</p>
      <button className="studio-primary" type="button" onClick={goal.go}>
        {goal.action}
        <ArrowUpRight size={15} />
      </button>
      <div className="regional-milestones" aria-label="Regional expansion">
        {Array.from({ length: 8 }, (_, i) => (
          <span key={i} data-earned={regions.length > i} />
        ))}
      </div>
      <small>
        {regions.length} of 8 markets · {assets.length} investments online
      </small>
      <p>
        Revenue this week {formatMoney(company.lastWeek.revenueCents)} · Base bills {formatMoney(bills)}
      </p>
    </div>
  );
}
