'use client';
import { DecisionForecast } from './decision-forecast';
import { Legacy, RegionalProgress } from './studio-direction';
import { useState } from 'react';
import { ArrowUpRight, Globe2, MapPin } from 'lucide-react';
import { WORLD_REGIONS } from '../content/industry/world-regions';
import { REGIONS, STAGES, TERRITORIES } from '../content/global-markets';
import {
  PROMISES,
  type PromiseKind,
  MODES,
  PROJECTS,
  ROUTES,
  type Deployment,
  type ExpansionAction,
  type Region,
  type Project,
  type Phase,
} from '../contracts/expansion';
import { validDeployment } from '../contracts/expansion';
import { RESOURCE_SCALE as U, type GameState } from '../contracts/types';
import { formatMoney as money, formatUnits } from '../core/math';
import { reservedCash } from '../core/selectors';
import {
  fixedCosts,
  regionalTerms,
  assetGate,
  cycle,
  emptyMarket,
  footprint,
  localUnits,
  offerValue,
  openWorld,
  projectCost,
  regional,
  victories,
} from '../modules/expansion-projects';
import { auction, buyerPriority, expansionBlock, expansionQuote, sellable } from '../modules/expansion-commerce';
import { rivalProfile, usageTerms } from '../modules/global-markets';
import { companyMaterialStock } from '../modules/industry-supply-stock';
import { requestMeter } from '../modules/product-models';
import { DEFAULT_FEATURES } from '../content/wave2-market';
import { nativeStoreMemory } from '../modules/studio-native-serving';
import { ActionControl } from './components';
import type { StudioSectionScreenProps } from './studio-section-screens';
import { WorldRegionMap } from './world-map';
import { useScreenTab } from './screen-tabs';

type Props = StudioSectionScreenProps & { r: Region };
export type MarketView = (typeof views)[number];
const views = ['Map', 'Deployment', 'Customers', 'Industry', 'World & space', 'Results'] as const;
const layers = ['Demand', 'Share', 'Profit', 'Compute', 'Power', 'Rules', 'Rivals', 'Latency'] as const;
const name = (r: Region) => WORLD_REGIONS.find((a) => a.id === r)!.name;
const count = (n: number) => n.toLocaleString('en-US');
function marketView(s: GameState, r: Region) {
  const x = s.slices.products.expansion ?? openWorld(s.week),
    id = s.playerCompanyId,
    m = x.markets[r] ?? emptyMarket();
  const d = m.desks[id],
    active = d?.active,
    terms = regionalTerms(s, r),
    t = TERRITORIES[r];
  const accounts = active ? d.accounts : 0;
  const total = Object.values(m.desks).reduce((n, v) => n + v.accounts, 0);
  const others = Object.values(m.desks).filter((o) => o.active && o.company !== id);
  const assets = localUnits(x, r, s.week);
  const stats = {
    Demand: count(t.size - total) + ' open',
    Share: (total ? Math.round((100 * accounts) / total) : 0) + '%',
    Profit: money((active ? d.sales - d.costs : -fixedCosts(s, r, id)) + m.lease * 12500),
    Compute: assets - m.lease + (active ? d.config.units : 0) + ' CU',
    Power: money(terms.power),
    Rules: money(terms.compliance),
    Rivals: others.length + ' live',
    Latency: (active && d.config.route === 'Local' ? 18 : terms.latency) + ' ms',
  };
  return { stats, x, id, m, d, active, t, terms, others, assets, accounts };
}
function Do({ p, a, label, disabled }: { p: Props; a: ExpansionAction; label: string; disabled?: string }) {
  const reason = disabled || expansionBlock(p.game, a);
  if (reason) return <span className="small-note">{reason}</span>;
  return (
    <ActionControl
      game={p.game}
      canAct={p.canAct}
      onQueue={p.onQueue}
      compact
      payload={{ kind: 'expand_lab', action: a }}
      label={label}
    />
  );
}
function Figures({ rows }: { rows: [string, string | number][] }) {
  return (
    <div className="op-figures">
      {rows.map(([k, v]) => (
        <div className="op-figure" key={k}>
          <span>{k}</span>
          <strong>{v}</strong>
        </div>
      ))}
    </div>
  );
}
function Investment({ p, project }: { p: Props; project: Project }) {
  const { game: s, r } = p,
    [title, , weeks, , description] = PROJECTS[project],
    x = s.slices.products.expansion;
  const a = x?.assets.find((a) => a.project === project && (!regional(project) || a.region === r));
  const cost = projectCost(x, project),
    block = assetGate(s, project, r);
  const done = a && !a.sold && a.ready <= s.week;
  return (
    <article className="global-project">
      <div>
        <h4>{title}</h4>
        <p className="small-note">{description}</p>
      </div>
      <div>
        {a ? (
          <strong>{a.sold ? 'Sold' : done ? 'Operating' : 'Online W' + a.ready}</strong>
        ) : (
          <>
            <strong>
              {money(cost)} · {weeks}w
            </strong>
            {block ? <small>{block}</small> : <Do p={p} a={{ op: 'build', region: r, project }} label={'Fund ' + title} />}
          </>
        )}
        {done && regional(project) && (
          <details>
            <summary>Spin off</summary>
            <Do p={p} a={{ op: 'spin', region: r, project }} label={'Sell for ' + money(Math.floor(a.paid * 0.55))} />
          </details>
        )}
      </div>
    </article>
  );
}
function Projects({ p, phase }: { p: Props; phase: Phase }) {
  return (
    <>
      {(Object.keys(PROJECTS) as Project[])
        .filter((k) => PROJECTS[k][3] === phase)
        .map((k) => (
          <Investment key={k} p={p} project={k} />
        ))}
    </>
  );
}
function CampusReturn({ p }: { p: Props }) {
  const { game: s, r } = p,
    { d, terms, x, active } = marketView(s, r);
  const units = active ? Math.min(16, d.config.units) : 0,
    saving = units * terms.rent - 16 * terms.power;
  const campus = x.assets.find((a) => a.project === 'campus' && a.region === r);
  if (campus?.sold) return null;
  return (
    <div className="global-notice">
      <strong>Campus economics · 16 CU</strong>
      <p>
        Replacing {units} rented CU saves {money(units * terms.rent)} a week. Campus power costs {money(16 * terms.power)} at
        current rates.
      </p>
      {saving > 0 ? (
        <b>
          {money(saving)} net per week · {Math.ceil((campus?.paid ?? projectCost(x, 'campus')) / saving)} operating weeks to
          recover construction
        </b>
      ) : (
        <b>Current rental savings alone would not cover power.</b>
      )}
      <p>Reduce rentals in Deployment once the campus opens. Check service before committing.</p>
    </div>
  );
}
function LocalIndustry(p: Props) {
  const { game: s, r } = p,
    { x, m, assets, id, terms } = marketView(s, r);
  const [lease, set] = useState(m.lease);
  return (
    <>
      <Figures
        rows={[
          ['Local capacity', assets + ' CU'],
          ['Ore / refined', x.ore + ' / ' + x.refined],
          ['Hardware sets', x.hardware],
          ['Construction kits', companyMaterialStock(s, id, r, 'kits')],
        ]}
      />
      <div className="op-columns">
        <section>
          <h3>Regional operations</h3>
          <p>
            Each manufactured hardware set cuts the next campus, training cluster or orbital project cost by 20%. Materials
            stay optional.
          </p>
          <h4>Supplier agreement</h4>
          <p className="small-note">
            26 weeks · order every four weeks at the current spot price less the discount. Deliveries go to the regional
            warehouse. Queued orders can be withdrawn separately.
          </p>
          <div className="global-inline">
            {([4, 12] as const).map((n) => (
              <Do
                p={p}
                key={n}
                a={{ op: 'supply', region: r, units: n }}
                label={n + ' kits · ' + (n === 4 ? 10 : 20) + '% off'}
              />
            ))}
          </div>
          {m.supplierSize > 0 && (
            <>
              <p>
                {m.supplierSize} kits per order through W{m.supplierUntil}. {m.supplierLog}
              </p>
              <Do p={p} a={{ op: 'supply', region: r, units: 0 }} label="Stop future orders" />
            </>
          )}
          <h4>Lease to other labs</h4>
          <p className="small-note">
            Earn $125 per CU weekly. Each local CU costs {money(terms.power)} a week in power. Leased units leave the service
            pool.
          </p>
          <label className="line-control">
            Lease CU
            <input
              type="number"
              min={0}
              max={Math.min(16, assets)}
              value={lease}
              onChange={(e) => set(Number(e.target.value))}
            />
          </label>
          {lease !== m.lease && <Do p={p} a={{ op: 'lease', region: r, units: lease }} label="Change lease" />}
          <a href={'#world-map/' + r}>Open sites & power ↗</a>
        </section>
        <section>
          <h3>Industrial investments</h3>
          <CampusReturn p={p} />
          <Projects p={p} phase="Industry" />
        </section>
      </div>
    </>
  );
}
function RegionalCustomers(p: Props) {
  const { game: s, r } = p,
    { x, m, t, d, id, others } = marketView(s, r),
    b = m.buyer;
  const [discount, change] = useState(10),
    [promise, commit] = useState<PromiseKind>('Standard'),
    [exclusive, toggle] = useState(false),
    [premium, bump] = useState(false);
  const { offer, rival, winner } = auction(s, m, r, discount, exclusive, promise);
  return (
    <div className="op-columns">
      <section>
        <div className="op-heading">
          <h3>{t.buyer}</h3>
          <span>Trust {b.loyalty}/100</span>
        </div>
        <p>{b.outcome}</p>
        <div className="ceo-option"><strong>{buyerPriority(r)} buyer · {b.renewals} renewals</strong>
        <p>{buyerPriority(r)==='Residency'?'Keeps data in the region. Enable residency.':buyerPriority(r)==='Throughput'?'Wants predictable throughput. Reserve 2 CU and serve every request.':'Wants the original model throughout the term.'} A successful week earns 4 trust when matched or 2 otherwise. A missed guarantee costs 20.</p>
        <p>{b.owner===id?b.loyalty>=50?'Eligible for an expanded renewal.':(50-b.loyalty)+' more trust needed to expand.':'Win the pilot to build trust.'} {b.breaches?'One more breach ends this agreement.':''}</p></div>
        {b.owner === id && b.promise === 'Continuity' && d?.config.fallback && (
          <p className="bottleneck">Fallback would breach model continuity. Check capacity before switching.</p>
        )}
        {b.owner && (
          <>
            <h4>
              {STAGES[b.level]} · through Week {b.through}
            </h4>
            <p>
              {count(b.volume)} requests · {money(b.rate)} weekly · {b.breaches} missed guarantees ·{' '}
              {b.promise ?? 'Standard'}
            </p>
          </>
        )}
        <p className="small-note">
          Deliver {b.promise === 'Throughput' ? 100 : 98}% of the workload to earn the fee. Two consecutive misses end the
          term. Successful renewals open larger agreements. Bid in the last service week to retain the account.
        </p>
        <ol className="global-stages">
          {STAGES.map((stage, i) => (
            <li key={stage} data-live={b.owner === id && i === b.level}>
              {stage}
            </li>
          ))}
        </ol>
        <h4>
          Week {s.week + 1} bid · {STAGES[offer.stage]}
        </h4>
        {cycle(s, s.week + 1).type === 3 && (
          <p className="bottleneck">Recession pricing applies to this bid. The fee below includes an 18% reduction.</p>
        )}
        <label className="line-control">
          Service promise
          <select value={promise} onChange={(e) => commit(e.target.value as PromiseKind)}>
            {PROMISES.map((q) => (
              <option value={q} key={q}>
                {q}
                {q === buyerPriority(r) ? ' · preferred' : ''}
              </option>
            ))}
          </select>
        </label>
        <p className="small-note">
          {t.buyer} values {buyerPriority(r).toLowerCase()}.{' '}
          {
            {
              Standard: 'Deliver 98% each week.',
              Continuity: 'Keep the contracted model for the whole term.',
              Throughput: 'Keep two CU reserved and deliver 100% to earn payment.',
              Residency: 'Keep all requests in this region throughout the term.',
            }[promise]
          }{' '}
          {promise !== 'Standard' ? (promise === buyerPriority(r) ? '+12 bid points.' : '+3 bid points.') : ''}
        </p>
        {d?.active && (
          <p className="small-note">
            Buyer requests take priority. In Week {s.week} you served {count(d.served)} of {count(d.requested)} requests. This bid
            adds {count(Math.max(0, offer.volume - (b.owner === id ? b.volume : 0)))} to the weekly workload.
          </p>
        )}
        <p>
          {money(offer.rate)}/week for {offer.weeks} weeks · {count(offer.volume)} requests
          <br/>Full term · {money(offer.rate*offer.weeks)} before delivery costs. Each missed guarantee costs {money(offer.rate)} in lost fees.
        </p>
        <label className="line-control">
          Bid discount
          <select value={discount} onChange={(e) => change(Number(e.target.value))}>
            {[0, 10, 20].map((k) => (
              <option key={k} value={k}>
                {k}%
              </option>
            ))}
          </select>
        </label>
        {offer.stage === 4 && (
          <label>
            <input type="checkbox" checked={exclusive} onChange={(e) => toggle(e.target.checked)} /> Exclusive model and
            reserved service · +25% fee
          </label>
        )}
        <p className="small-note">
          Your score {offer.score}
          {rival
            ? ' · ' + s.slices.company.companies[rival.company].name + ' ' + rival.score
            : ' · no eligible counterbid'}.{' '}
          {winner !== offer ? 'Submitting now awards the contract to the rival.' : 'Ties favor your bid.'}
        </p>
        <Do
          p={p}
          a={{ op: 'bid', region: r, discount, exclusive, promise, quotedRate: offer.rate }}
          label={'Bid for ' + t.buyer}
        />
      </section>
      <section>
        <h3>Developer platform</h3>
        <p>
          Launch a Developer API in Offers, then select it in Deployment. Bills use blocks of 100 requests. Reserve local
          capacity to guarantee throughput or fill spare capacity with discounted batch work.
        </p>
        {d?.active && d.config.plan === 'API' && (
          <p>
            {d.config.api} · {d.accounts} developers · {money(d.sales)} last week
          </p>
        )}
        <Projects p={p} phase="Platform" />
        <h3>Local competitors</h3>
        {!others.length && <p className="small-note">No competitors have opened here yet.</p>}
        {!!others.length && (
          <label>
            <input type="checkbox" checked={premium} onChange={(e) => bump(e.target.checked)} /> Offer a 25% premium when
            negotiating
          </label>
        )}
        {others.map((other) => {
          const deal = offerValue(s, r, other.company);
          return (
            <article key={other.company}>
              <h4>{s.slices.company.companies[other.company].name}</h4>
              <p>
                {rivalProfile(other.company).label} · {other.accounts} customers · {money(other.config.price)} ·{' '}
                {other.quote}% service
              </p>
              {deal &&
                (['licence', 'equity'] as const).map((op) => (
                  <div key={op}>
                    {m[op] === other.company ? (
                      <p>{op === 'licence' ? 'Licensed architecture · 12% work saved' : '5% profit participation'}</p>
                    ) : (
                      <Do
                        p={p}
                        a={{ op, region: r, rival: other.company, premium }}
                        label={
                          (op === 'licence' ? 'License architecture' : 'Buy 5% stake') +
                          ' · ' +
                          money(Math.round(deal[op] * (premium ? 1.25 : 1)))
                        }
                      />
                    )}
                  </div>
                ))}
            </article>
          );
        })}
        <small>{footprint(x, id).length} regions in your network</small>
      </section>
    </div>
  );
}
function Launch({ p, draft, store }: { p: Props; draft?: Deployment; store: (d: Deployment) => void }) {
  const { game: s, r } = p,
    { t, id, d, x, m, active } = marketView(s, r),
    terms = regionalTerms(s, r, id, s.week + 1),
    assets = localUnits(x, r, s.week + 1);
  const offers = Object.values(s.slices.products.offers).filter(
    (o) => o.companyId === id && o.status === 'active' && !o.retiredWeek && !o.transition
  );
  const models = Object.values(s.slices.models.versions).filter((q) => sellable(s, id, q.id));
  if (!offers.length || !models.length)
    return (
      <section>
        <p>Open a live offer with an evaluated model before expanding.</p>
        <button type="button" onClick={() => p.onOpenPanel('product')}>
          Open Offers
        </button>
      </section>
    );
  const initial = offers.find((o) => o.kind === 'developer-api' && t.focus === 'API') ?? offers[0];
  const defaults = (o: typeof initial): Deployment => ({
    offer: o.id,
    model: s.slices.products.deployments[o.deploymentId].modelId,
    fallback: null,
    price: t.price,
    plan: o.kind === 'developer-api' ? 'API' : t.focus === 'API' ? 'Starter' : t.focus,
    route: 'Local',
    units: 4,
    reserve: 1,
    resident: r === 'europe',
    api: 'Metered',
    support: false,
  });
  const c = draft ?? (active ? d.config : defaults(initial)),
    edit = (changes: Partial<Deployment>) => store({ ...c, ...changes });
  const model = models.find((q) => q.id === c.model),
    api = c.plan === 'API',
    bill = usageTerms(c),
    local = c.route === 'Remote' ? 0 : c.units + assets - m.lease;
  const guaranteed = m.buyer.owner === id && m.buyer.through >= s.week + 1 ? m.buyer.volume : 0;
  const meter = model && requestMeter(model, DEFAULT_FEATURES),
    memory = model && meter ? model.residentMU + nativeStoreMemory(model) + meter.sessionMemory : 0;
  const cost = fixedCosts(s, r, id, c, s.week + 1),
    cmd = { op: 'deploy' as const, region: r, config: c },
    fee = expansionQuote(s, cmd).upfrontCostCents;
  const fits = memory <= local * 4 * U,
    capacity = meter && fits ? Math.max(0, Math.floor(((local * U) / meter.work - guaranteed) / bill.requests)) : 0;
  const reason = !validDeployment(c)
    ? 'Enter a price between $1 and $200 and whole capacity amounts up to 128 CU.'
    : undefined;
  return (
    <div className="op-columns">
      <section>
        <h3>{active ? 'Edit regional service' : 'Launch in ' + name(r)}</h3>
        <div className="global-form">
          <label>
            Product
            <select value={c.offer} onChange={(e) => store(defaults(offers.find((o) => o.id === e.target.value)!))}>
              {!offers.some((o) => o.id === c.offer) && (
                <option value={c.offer} disabled>
                  Unavailable · select another offer
                </option>
              )}
              {offers.map((o) => (
                <option key={o.id} value={o.id}>
                  {o.name}
                </option>
              ))}
            </select>
          </label>
          {api ? (
            <label>
              API terms
              <select
                value={c.api}
                onChange={(e) =>
                  edit({ api: e.target.value as Deployment['api'], reserve: e.target.value === 'Batch' ? 0 : c.reserve })
                }
              >
                {MODES.map((k) => (
                  <option key={k}>{k}</option>
                ))}
              </select>
            </label>
          ) : (
            <label>
              Plan
              <select value={c.plan} onChange={(e) => edit({ plan: e.target.value as Deployment['plan'] })}>
                {['Starter', 'Pro', 'Business'].map((k) => (
                  <option key={k}>{k}</option>
                ))}
              </select>
            </label>
          )}
          <label>
            Model
            <select value={c.model} onChange={(e) => edit({ model: e.target.value, fallback: null })}>
              {models.map((q) => (
                <option key={q.id} value={q.id}>
                  {q.name}
                </option>
              ))}
            </select>
          </label>
          <label>
            Automatic fallback
            <select value={c.fallback ?? ''} onChange={(e) => edit({ fallback: e.target.value || null })}>
              <option value="">Off</option>
              {models
                .filter((q) => q.id !== c.model)
                .map((q) => (
                  <option key={q.id} value={q.id}>
                    {q.name}
                  </option>
                ))}
            </select>
          </label>
          <label>
            {api ? '$ / 100 requests' : 'Weekly price ($)'}
            <input
              type="number"
              min={1}
              max={200}
              step={0.5}
              value={c.price / 100}
              onChange={(e) => edit({ price: Math.round(Number(e.target.value) * 100) })}
            />
          </label>
          <label>
            Routing
            <select
              value={c.route}
              onChange={(e) =>
                edit({
                  route: e.target.value as Deployment['route'],
                  resident: false,
                  ...(e.target.value === 'Remote' ? { units: 0, reserve: 0 } : {}),
                })
              }
            >
              {ROUTES.map((k) => (
                <option key={k}>{k}</option>
              ))}
            </select>
          </label>
          <label>
            Local rentals (CU)
            <input
              type="number"
              min={0}
              disabled={c.route === 'Remote'}
              max={128}
              value={c.units}
              onChange={(e) => edit({ units: Number(e.target.value) })}
            />
          </label>
          <label>
            Reserved CU
            <input
              type="number"
              disabled={c.route === 'Remote' || (api && c.api === 'Batch')}
              min={0}
              max={128}
              value={c.reserve}
              onChange={(e) => edit({ reserve: Number(e.target.value) })}
            />
          </label>
        </div>
        <label>
          <input
            type="checkbox"
            checked={c.resident}
            onChange={(e) => edit({ resident: e.target.checked, route: 'Local' })}
          />{' '}
          Local residency · keep all work in this region
        </label>
        {api && (
          <label>
            <input type="checkbox" checked={c.support} onChange={(e) => edit({ support: e.target.checked })} /> Version
            support · $125/week · reduce migration losses from 18% to 3%
          </label>
        )}
        <p className="small-note">
          Local uses dedicated capacity. Overflow sends excess to the shared fleet. Lowest cost favors the cheaper model.
          Remote uses shared compute only. Reservations protect capacity from leasing and network sharing.
        </p>
        {assets > m.lease && c.units > 0 && (
          <button
            type="button"
            className="offer-link-button"
            onClick={() => edit({ units: Math.max(0, c.units - assets + m.lease, c.reserve - assets + m.lease) })}
          >
            Replace up to {Math.min(c.units, assets - m.lease)} rented CU with owned capacity · review service first
          </button>
        )}
        {!reason && (
          <DecisionForecast
            game={s}
            offerId={c.offer}
            change={{ kind: 'expand_lab', action: cmd }}
            label="Forecast 13 weeks"
          />
        )}
        <Do p={p} a={cmd} disabled={reason} label={active ? 'Update deployment' : 'Open ' + name(r)} />
        {active && (
          <details>
            <summary>Interrupt local service</summary>
            <p>Pausing this region interrupts its customers and leaves fixed bills in place. Other regions keep serving.</p>
            <Do
              p={p}
              a={{ op: 'suspend', region: r, paused: !d.suspended }}
              label={d.suspended ? 'Restore local service' : 'Pause this region'}
            />
            <p>All regional subscribers will leave. Facilities still incur upkeep.</p>
            <Do p={p} a={{ op: 'withdraw', region: r }} label="Withdraw from market" />
          </details>
        )}
      </section>
      <section>
        <h3>Week {s.week + 1} economics</h3>
        {active && d.config.model !== c.model && (
          <p className="bottleneck">
            Changing models will cost {count(Math.ceil(d.accounts * (d.config.plan === 'API' && !c.support ? 0.18 : 0.03)))}{' '}
            existing accounts before normal departures. Check the 13-week forecast.
          </p>
        )}
        <p>{t.note}</p>
        {r==='europe'&&<a href="#opportunity/europe">Develop a model for this market <ArrowUpRight size={13} aria-hidden="true"/></a>}
        <dl className="global-costs">
          {Object.entries({
            'Entry fee': money(fee),
            '13 weeks of fixed costs incl. entry':money(fee+cost*13),
            'Cash left after entry': money(s.slices.company.companies[id].cashCents - reservedCash(s) - fee),
            'Local rent / CU': money(terms.rent),
            Compliance: money(terms.compliance),
            'Fixed weekly bills': money(cost),
            'Requests / account': count(bill.requests),
            'Full bill / account': money(bill.price),
            'Break-even accounts': bill.price ? count(Math.ceil(cost / bill.price)) : '—',
            'Primary model memory': formatUnits(memory) + ' / ' + local * 4 + ' MU',
            'Primary capacity at base cost': count(capacity) + ' accounts',
          }).map(([k, v]) => (
            <div key={k}>
              <dt>{k}</dt>
              <dd>{v}</dd>
            </div>
          ))}
        </dl>
        {!fits && c.route !== 'Remote' && (
          <p className="bottleneck">
            The primary model cannot fit locally. Increase local capacity or select a smaller model.
          </p>
        )}
        <p className="small-note">
          Includes {count(guaranteed)} priority requests. Estimate excludes shared compute, project savings and joint revenue
          splits. {terms.site ? 'Local facility discount active.' : 'Opening a local site cuts local rentals by 15%.'}
        </p>
        {api && (
          <p>
            Committed bills at least 90% of 500 requests at 15% off. Reserved bills all 700 at 5% off. Enterprise bills at
            least 85% of 900 at 20% off and unlocks bids. A service rate below 98% waives these minimums. Batch pays for
            actual use at 40% off.
          </p>
        )}
      </section>
    </div>
  );
}

function PortfolioForecast({ p }: { p: Props }) {
  const { game: s } = p;
  const changes = REGIONS.flatMap((r) => {
    const { d, active } = marketView(s, r);
    if (
      !active ||
      d.suspended ||
      d.served >= d.requested ||
      d.config.route === 'Remote' ||
      d.config.units >= 128 ||
      s.slices.products.offers[d.config.offer]?.status !== 'active'
    )
      return [];
    const action = { op: 'deploy' as const, region: r, config: { ...d.config, units: d.config.units + 1 } };
    if (
      expansionBlock(s, action) ||
      s.queuedCommands.some((q) => q.payload.kind === 'expand_lab' && q.payload.action.region === r)
    )
      return [];
    return [
      { rent: regionalTerms(s, r, s.playerCompanyId, s.week + 1).rent, change: { kind: 'expand_lab' as const, action } },
    ];
  });
  if (!changes.length) return null;
  return (
    <details className="legacy-goals">
      <summary>
        Test +1 local CU in {changes.length} short {changes.length === 1 ? 'market' : 'markets'} ·{' '}
        {money(changes.reduce((v, t) => v + t.rent, 0))} extra next week
      </summary>
      <p>Compare the whole group with today’s plan. Open each deployment to review or queue an individual change.</p>
      <p>{changes.map((v) => name(v.change.action.region)).join(' · ')}</p>
      <DecisionForecast
        game={s}
        change={changes[0].change}
        additional={changes.slice(1).map((v) => v.change)}
        offerId={changes[0].change.action.config.offer}
        label="Compare regional capacity"
      />
    </details>
  );
}
export function GlobalMarkets(props: StudioSectionScreenProps) {
  const { game: s, requestId } = props;
  const [r, pick] = useScreenTab<Region>(props.region ?? 'north-america', requestId);
  const [view, show] = useScreenTab<(typeof views)[number]>(props.marketView ?? 'Map', requestId);
  const [order, sort] = useState('Service gap');
  const [layer, setLayer] = useState<(typeof layers)[number]>('Demand');
  const [drafts, set] = useState<Partial<Record<Region, Deployment>>>({});
  const p = { ...props, r },
    { x, m, t, d, id, stats, terms, active, others, accounts } = marketView(s, r);
  const event = cycle(s),
    live = footprint(x, id);
  const overlay = Object.fromEntries(REGIONS.map((key) => [key, marketView(s, key).stats[layer]]));
  const flows = s.slices.company.ledger.filter((f) => f.week === s.week && f.companyId === id && f.id.startsWith('global:'));
  const contribution = flows.reduce((n, f) => n + (f.kind === 'receipt' ? 1 : -1) * f.amountCents, 0);
  const pending = s.queuedCommands.find((c) => c.payload.kind === 'expand_lab' && c.payload.action.region === r);
  return (
    <div className="global-desk offer-ops">
      <header className="global-head">
        <div>
          <Globe2 size={23} />
          <h3>Global markets</h3>
          <span>{live.length} / 8 regions</span>
        </div>
        <div>
          <span>
            Regional service trust <b>{x.trust}</b>
          </span>
          <span>
            Regional cash flow <b data-loss={contribution < 0}>{money(contribution)}</b>
          </span>
        </div>
      </header>
      <div className="global-inline">
        <div role="group" aria-label="Regional activity" className="offer-choices">
          {views.map((k) => (
            <button key={k} type="button" aria-pressed={k === view} onClick={() => show(k)}>
              {k}
            </button>
          ))}
        </div>
        <label className="global-picker">
          <MapPin size={15} />
          <select aria-label="Selected region" value={r} onChange={(e) => pick(e.target.value as Region)}>
            {REGIONS.map((key) => (
              <option key={key} value={key}>
                {name(key)}
              </option>
            ))}
          </select>
        </label>
      </div>
      {pending && (
        <p className="global-notice">
          Decision queued for Week {pending.issuedForWeek}.{' '}
          {props.onWithdraw && (
            <button
              type="button"
              className="offer-link-button"
              disabled={!props.canAct}
              onClick={() => props.onWithdraw?.(pending.id)}
            >
              Withdraw
            </button>
          )}
        </p>
      )}
      {s.slices.products.expansion && (
        <p className="global-notice">
          <strong>
            {event.active ? 'Through W' : 'From W'}
            {event.until} · {event.event[0]}
          </strong>{' '}
          {event.event[1]}
        </p>
      )}
      {active && (view === 'Map' || view === 'Deployment') && (
        <div className="global-inline">
          {d.suspended && (
            <>
              <strong>Local service suspended</strong>
              <Do p={p} a={{ op: 'suspend', region: r, paused: false }} label="Restore local service" />
            </>
          )}
          {s.slices.products.offers[d.config.offer]?.status === 'paused' && (
            <>
              <strong>Parent offer paused · {s.slices.products.offers[d.config.offer].name}</strong>
              <ActionControl
                game={s}
                canAct={props.canAct}
                onQueue={props.onQueue}
                compact
                payload={{ kind: 'set_product_paused', productId: d.config.offer, paused: false }}
                label="Resume parent offer"
              />
            </>
          )}
        </div>
      )}
      {view === 'Map' && (
        <>
          <div className="global-map-row">
            <div className="global-map">
              <div className="global-inline">
                <h4>Regional outlook</h4>
                <div className="offer-choices" role="group" aria-label="Map overlay">
                  {layers.map((k) => (
                    <button key={k} type="button" aria-pressed={k === layer} onClick={() => setLayer(k)}>
                      {k}
                    </button>
                  ))}
                </div>
              </div>
              <WorldRegionMap game={s} region={r} onSelect={pick} overlay={overlay} access={{}} compact />
              <p className="small-note">
                {
                  {
                    Demand: 'Unclaimed accounts out of the finite regional market.',
                    Share: 'Your share of paying accounts in each market.',
                    Profit: 'Weekly regional sales and leases less fixed local costs. Shared compute is billed to the lab.',
                    Compute: 'Dedicated local CU after leases.',
                    Power: 'Weekly campus power per CU.',
                    Rules: 'Weekly compliance cost for an active service.',
                    Rivals: 'Competing regional deployments.',
                    Latency: 'Estimated network round trip.',
                  }[layer]
                }
              </p>
            </div>
            <section>
              <div className="op-heading">
                <h3>{name(r)}</h3>
                <span>
                  {active
                    ? d.suspended
                      ? 'Suspended'
                      : s.slices.products.offers[d.config.offer]?.status === 'paused'
                        ? 'Offer paused'
                        : 'Live'
                    : 'Available'}
                </span>
              </div>
              <p>{t.note}</p>
        {r==='europe'&&<a href="#opportunity/europe">Develop a model for this market <ArrowUpRight size={13} aria-hidden="true"/></a>}
              <dl className="global-costs">
                {Object.entries({
                  'Potential accounts': count(t.size),
                  'Preferred plan': t.focus,
                  'Reference price': money(t.price),
                  'Local rent / CU': money(terms.rent),
                  'Serving capacity': stats.Compute,
                  Customers: count(accounts),
                  'Regional contribution': stats.Profit,
                }).map(([k, v]) => (
                  <div key={k}>
                    <dt>{k}</dt>
                    <dd>{v}</dd>
                  </div>
                ))}
              </dl>
              {active && (
                <p className="small-note">
                  {d.reason} · {d.quote}% served · brand {d.brand}/100
                </p>
              )}
              {active &&
                !d.suspended &&
                s.slices.products.offers[d.config.offer]?.status !== 'paused' &&
                d.requested > d.served && (
                  <p className="bottleneck">
                    {count(d.requested - d.served)} unserved requests. Check local CU, memory and fallback.
                  </p>
                )}
              <button className="studio-primary" type="button" onClick={() => show('Deployment')}>
                {active ? 'Manage deployment' : 'Plan expansion'} <ArrowUpRight size={14} />
              </button>
            </section>
          </div>
          <div className="global-inline">
            <button type="button" className="offer-link-button" onClick={() => show('Customers')}>
              {t.buyer} · {m.buyer.outcome} ↗
            </button>
            <span>
              {others.map((o) => s.slices.company.companies[o.company].name).join(' · ') || 'No competing deployments'}
            </span>
            <a href={'#world-map/' + r}>Sites & power ↗</a>
          </div>
        </>
      )}
      {view === 'Deployment' && <Launch p={p} draft={drafts[r]} store={(v) => set((old) => ({ ...old, [r]: v }))} />}
      {view === 'Customers' && <RegionalCustomers {...p} key={r} />}
      {view === 'Industry' && <LocalIndustry {...p} key={r} />}
      {view === 'World & space' && (
        <>
          <Figures
            rows={[
              ['Regional service trust', x.trust + '/100'],
              ['Hardware sets', x.hardware],
              ['Off-world ore', x.lunarOre],
              ['Discoveries', x.discoveries],
            ]}
          />
          <div className="op-columns">
            <section>
              <h3>Connected world</h3>
              <Projects p={p} phase="World" />
            </section>
            <section>
              <h3>Beyond Earth</h3>
              <Projects p={p} phase="Space" />
            </section>
          </div>
          <h3>Company endings</h3>
          {x.ending ? (
            <Legacy game={s} />
          ) : (
            <div className="op-columns">
              {victories(s).map((row) => (
                <section key={row.name}>
                  <h4>{row.name}</h4>
                  <p>{row.progress}</p>
                  {row.ready && <Do p={p} a={{ op: 'finish', region: r, ending: row.name }} label={'Choose ' + row.name} />}
                </section>
              ))}
            </div>
          )}
        </>
      )}
      {view === 'Results' && (
        <>
          <div className="global-inline">
            <h3>Regional operating results · Week {s.week}</h3>
            <label>
              Sort by{' '}
              <select value={order} onChange={(e) => sort(e.target.value)}>
                {['Service gap', 'Renewal', 'Contribution', 'Accounts'].map((k) => (
                  <option key={k}>{k}</option>
                ))}
              </select>
            </label>
          </div>
          <PortfolioForecast p={p} />
          <RegionalProgress game={s} from={s.week - 12} to={s.week} />
          <div className="table-scroll">
            <table className="compact-table">
              <thead>
                <tr>
                  {['Market', 'Accounts', 'Renewal', 'Service gap', 'Sales', 'Costs', 'Contribution', 'All weeks'].map(
                    (k) => (
                      <th key={k}>{k}</th>
                    )
                  )}
                </tr>
              </thead>
              <tbody>
                {[...REGIONS]
                  .sort((a, b) => {
                    const rank = (region: Region) => {
                      const { m, d, active, accounts } = marketView(s, region);
                      return !active
                        ? Infinity
                        : order === 'Service gap'
                          ? d.served - d.requested
                          : order === 'Renewal'
                            ? m.buyer.owner === id
                              ? m.buyer.through
                              : 1e9
                            : order === 'Accounts'
                              ? -accounts
                              : d.costs - d.sales - m.lease * 12500;
                    };
                    return rank(a) - rank(b);
                  })
                  .map((key) => {
                    const { d, active, accounts, stats, m: market } = marketView(s, key);
                    return (
                      <tr key={key}>
                        <td>
                          <button
                            type="button"
                            className="offer-link-button"
                            onClick={() => {
                              pick(key);
                              show('Deployment');
                            }}
                          >
                            {name(key)}
                          </button>
                        </td>
                        <td>{accounts}</td>
                        <td>
                          {market.buyer.owner === id ? (
                            <button
                              type="button"
                              className="offer-link-button"
                              onClick={() => {
                                pick(key);
                                show('Customers');
                              }}
                            >
                              W{market.buyer.through}
                            </button>
                          ) : (
                            '—'
                          )}
                        </td>
                        <td title={active ? (s.slices.models.versions[d.servedBy]?.name ?? 'Offline') : ''}>
                          {active ? count(d.requested - d.served) + ' · ' + d.quote + '% served' : '—'}
                        </td>
                        <td>{money(active ? d.sales : 0)}</td>
                        <td>{money(active ? d.costs : fixedCosts(s, key, id))}</td>
                        <td>{stats.Profit}</td>
                        <td>{money(d?.net ?? 0)}</td>
                      </tr>
                    );
                  })}
              </tbody>
            </table>
          </div>
          <p className="small-note">
            Sales include completed buyer service. Contribution adds local leases. All weeks counts service sales less
            operating bills since launch. Shared compute and capital purchases appear in Finance.
          </p>
          <div className="op-columns">
            <section>
              <h3>Cash movements</h3>
              {!flows.length && <p>No regional bills yet.</p>}
              {flows.map((f) => (
                <div key={f.id} className="global-inline">
                  <span>{f.label}</span>
                  <strong data-loss={f.kind === 'expense'}>{money(f.amountCents * (f.kind === 'expense' ? -1 : 1))}</strong>
                </div>
              ))}
            </section>
            <section>
              <h3>Market news</h3>
              {!x.log.length && <p>Launch a region to start tracking competitors.</p>}
              {x.log.slice(0, 16).map((row, i) => (
                <p key={i}>
                  W{row.week} · {row.text}
                </p>
              ))}
            </section>
          </div>
        </>
      )}
    </div>
  );
}
