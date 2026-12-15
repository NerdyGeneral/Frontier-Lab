'use client';

import { useState, type ReactNode } from 'react';
import type { ProductOffer } from '../contracts/types';
import { validRules, PRESETS } from '../contracts/operations';
import { formatMoney, formatUnits } from '../core/math';
import { productProfit } from '../modules/product-profit';
import { outreachBlock, outreachPool, signupHold } from '../modules/customer-retention';
import { weakestServiceBps } from '../modules/tier-rules';
import { OfferComparison } from './offer-comparison';
import { ActionControl } from './components';
import type { PanelProps } from './panels';

type Props = Pick<PanelProps, 'game' | 'canAct' | 'onQueue'> & { offer: ProductOffer };
const money = (value: number | null) => value === null ? '—' : formatMoney(value);
function Figure({ title, children, loss }: { title: string; children: ReactNode; loss?: boolean }) {
  return <div className="op-figure" data-loss={loss}><span>{title}</span><strong>{children}</strong></div>;
}

export function ProfitPart({ game, offer, ...actions }: Props) {
  const row = productProfit(game, offer);
  if (!row) return <p className="small-note">Advance a week with this offer deployed to see its revenue and metered costs.</p>;
  return <section className="offer-ops" aria-label="Product profitability">
    <div className="op-heading"><h4>Week {game.week} · Product profitability</h4>
    </div>
    {offer.status === 'active' && <OfferComparison game={game} offer={offer} {...actions} payback />}
    <div className="op-figures">
      <Figure title="Est. contribution" loss={row.contribution < 0}>{money(row.contribution)}</Figure>
      <Figure title="Per billed account" loss={row.contribution < 0}>{money(row.account)}</Figure>
      <Figure title="Per CU-week used" loss={row.contribution < 0}>{money(row.perCU)}</Figure>
      <Figure title="Acquisition cost / signup">{money(row.acquisitionCost)}</Figure>
    </div>
    <div className="op-columns">
      <section><h4>From sales to contribution</h4>
        <dl className="op-ledger">{([['Gross sales',row.gross],['Service credits',-row.credits],['Compute · ' + formatUnits(row.work) + ' CUw',-row.serving],
          ['Estimated staffing',-row.staff],['Win-back campaign',-row.outreach],['Contribution',row.contribution]] as const).map(([label,n]) =>
          <div key={label}><dt>{label}</dt><dd>{money(n)}</dd></div>)}</dl>
      </section>
      <section><h4>Plan performance</h4>
        {row.rows.length ? <table className="compact-table"><thead><tr><th>Plan</th><th>Accounts</th><th>Net sales</th><th>Est. costs</th><th>Contribution</th></tr></thead>
          <tbody>{row.rows.map(r => <tr key={r.name}><th scope="row">{r.name}</th><td>{r.accounts}</td><td>{money(r.net)}</td><td>{money(r.costs)}</td>
            <td data-loss={r.contribution < 0}>{money(r.contribution)}{r.contribution < 0 && ' · loss'}</td></tr>)}</tbody></table>
          : <p>{money(row.net)} in net sales across the offer. Separate results appear when both plan meters are available.</p>}
        <p className="small-note">{row.acquired ? row.acquired + ' new paid accounts.' : 'No new paid accounts this week.'} Acquisition cost divides trial compute, outreach and sales staff by new paid accounts this week. These costs are already included.</p>
        <details><summary>How costs are divided</summary><p className="small-note">Serving costs use metered physical work. Estimated Business payroll after contract support is shared by open offers. Data payroll follows index work. Plan costs follow delivered requests weighted by model cost, or account share with no usage. Idle compute, research and other overhead stay with the lab.</p></details>
      </section>
    </div>
  </section>;
}

const advice = {
  price: ['Price', 'Compare a smaller price increase or offer a lower tier.'],
  service: ['Missed requests', 'Increase serving capacity or limit new trials.'],
  quality: ['Answer quality', 'Compare evaluated replacements on the Model tab.'],
  limits: ['Usage limits', 'Raise the allowance or ease throttling.'],
  trust: ['Trust', 'Resolve outstanding service incidents.'],
  turnover: ['Other departures', 'Check competing prices and offers in Market.'],
};
export function RetentionPart({ game, offer, canAct, onQueue }: Props) {
  const m = game.slices.markets, flow = m.movements?.[offer.id], week = m.audience?.[offer.id];
  const [people, age] = m.cohorts.filter(c => c.productId === offer.id).reduce(([n, t], c) => [n+c.count, t+c.count*(c.tenure ?? 0)], [0,0]);
  const reasons = Object.entries(advice).map(([key, [label, fix]]) => ({
    label, fix, count: (flow?.reasons?.[key as keyof typeof advice] ?? 0) + (key === 'price' ? flow?.priceExits ?? 0 : 0),
  })).filter(r => r.count).sort((a,b) => b.count - a.count);
  const recent = outreachPool(game, offer.id);
  const blocked = outreachBlock(game, offer, game.week + 1);
  return <section className="offer-ops" aria-label="Customer retention">
    <h4>Week {game.week} · Customer retention</h4>
    <div className="op-figures"><Figure title="Average tenure">{people ? (age / people / 100).toFixed(1) + ' weeks' : '—'}</Figure>
      <Figure title="New paid accounts">{flow?.gained ?? 0}</Figure><Figure title="Cancellations">{flow?.lost ?? 0}</Figure>
      <Figure title="Moved to Starter">{flow?.downgraded ?? 0}</Figure></div>
    <div className="op-columns">
      <section><h4>Why people leave</h4>
        {reasons.length ? <ul className="op-reasons">{reasons.map(r => <li key={r.label}><b>{r.count} · {r.label}</b><span>{r.fix}</span></li>)}</ul>
          : <p className="small-note">{flow?.lost ? 'Check renewal conditions and service credits in Billing.' : 'No cancellations recorded this week.'}</p>}
        <p className="small-note">Price refusals before billing are counted directly. Other reasons are estimated. Longer subscriptions reduce normal turnover and the appeal of competing offers.</p>
      </section>
      <section><h4>Returning customers</h4>
        <p>{week?.won ?? 0} tried your offer after leaving a rival. {week?.switched ?? 0} of your previous cancellations tried a competitor. {week?.returned ?? 0} retried this offer.</p>
        <p className="small-note">Contact {recent} recent cancellations. Up to {Math.ceil(recent / 2)} can retry, subject to capacity and signup limits. Served returnees are 50% more likely to convert, up to 100%.</p>
        <ActionControl game={game} canAct={canAct} onQueue={onQueue} label="Run win-back campaign" compact
          emptyReason={blocked} payload={blocked ? null : { kind: 'win_back', productId: offer.id }} />
        <p className="small-note">$75 per campaign · once every four weeks · minimum 98% paid fulfillment.</p>
      </section>
    </div>
  </section>;
}

export function AutomationPart({ game, canAct, onQueue, plans }: Omit<Props,'offer'> & { plans: () => void }) {
  const saved = game.slices.products.operatingRules, fleet = game.slices.compute.fleets[game.playerCompanyId];
  const [rent,setRent] = useState(saved?.rent ?? false), [release,setRelease] = useState(saved?.release ?? false);
  const [floor,setFloor]=useState(String(saved?.serviceFloor??98));
  const [evaluations,setEvaluations]=useState(saved?.evaluations??false);
  const [protect,setProtect] = useState(saved?.protect ?? false), [cap,setCap] = useState(String(saved?.ceilingCU ?? 32));
  const [cash,setCash] = useState(String((saved?.reserveCents ?? 500000)/100));
  const [key,pick]=useState<keyof typeof PRESETS>(saved?.preset??'balanced');
  const preset=PRESETS[key];
  const rules = rent || release || protect ? { preset:key, serviceFloor:Number(floor), rent, release, protect, evaluations:evaluations&&rent&&release, ceilingCU: Number(cap), reserveCents: Math.round(Number(cash)*100) } : null;
  const invalid = rules && (!cash || !validRules(rules));
  const unchanged = Number(floor)===(saved?.serviceFloor??98) && (saved?.evaluations??false)===(evaluations&&rent&&release) && (saved?.rent ?? false) === rent && (saved?.release ?? false) === release && (saved?.protect ?? false) === protect
    && (!rules || saved && key===(saved.preset??'balanced') && rules.reserveCents === saved.reserveCents && rules.ceilingCU === saved.ceilingCU);
  const offers=Object.values(game.slices.products.offers).filter(p=>p.companyId===game.playerCompanyId && p.status==='active');
  const paid=offers.map(p=>game.slices.products.lastUsage[p.id]).filter(u=>u?.paidAccounts);
  const held=offers.filter(p=>signupHold(game,p));
  const queued = game.queuedCommands.find(c => c.companyId === game.playerCompanyId && c.id.startsWith('capacity-rule-'));
  return <section className="offer-ops" aria-label="Operating rules">
    <div className="op-heading"><h4>Lab-wide operating rules</h4><span>{saved ? 'Monitoring all public offers' : 'Manual control'}</span></div>
    <div className="op-columns">
      <section><h4>Capacity and service</h4>
        <fieldset disabled={!canAct} className="op-rules">
          <div className="offer-choices" role="group" aria-label="Operating preset">{(Object.keys(PRESETS) as (keyof typeof PRESETS)[]).map(id=>
            <button key={id} aria-pressed={id===key} type="button" onClick={()=>{pick(id);setRent(true);setRelease(true);setProtect(true);}}>{PRESETS[id].label}</button>)}</div>
          <p className="small-note">Compare extra rent with {key==='growth'?13:key==='conservative'?4:8} weeks of projected billing from new subscribers. Paid demand comes first.</p>
          <label><input type="checkbox" checked={rent} onChange={e=>setRent(e.target.checked)}/> Use idle capacity before renting for service or profitable intake</label>
          <label><input type="checkbox" checked={release} onChange={e=>setRelease(e.target.checked)}/> Return unused rentals after {preset.wait} weeks of spare capacity</label>
          <label><input type="checkbox" checked={protect} onChange={e=>setProtect(e.target.checked)}/> Hold new trials on offers below the service floor</label>
          <label>Paid service floor (%)<input type="number" min="90" max="100" value={floor} onChange={e=>setFloor(e.target.value)}/></label>
          <label><input type="checkbox" disabled={!rent||!release} checked={rent&&release&&evaluations} onChange={e=>setEvaluations(e.target.checked)}/> Temporarily assign 1 idle or rented CU to stalled evaluations. Requires rental and return rules. Paid service takes priority.</label>
          <div className="op-inputs"><label>Rental ceiling (CU)<input type="number" min="1" max="128" value={cap} onChange={e=>setCap(e.target.value)} /></label>
            <label>Cash reserve ($)<input type="number" min="0" max="10000000" value={cash} onChange={e=>setCash(e.target.value)} /></label></div>
        </fieldset>
        <ActionControl compact game={game} canAct={canAct} onQueue={onQueue} label={rules || !saved ? 'Save operating rules' : 'Disable operating rules'}
          payload={invalid || unchanged ? null : { kind:'set_operating_rules', rules }}
          emptyReason={invalid ? 'Use 90–100% service, 1–128 CU and a reserve up to $10 million.' : 'Change a rule to schedule an update.'}/>
      </section>
      <section><h4>Capacity decision</h4>
        {saved?.baselineCU !== undefined && <p>Rental savings vs keeping {formatUnits(saved.baselineCU)} CU since activation · <strong>{formatMoney(saved.rentSavedCents??0)}</strong> · excludes changes in sales.</p>}
        <p>{!queued && saved?.note.startsWith('Queued') ? 'Capacity plan withdrawn. Demand will be checked again next week.' : saved?.note ?? 'Rentals, serving allocations and signups remain under your control.'}</p>
        <p>{formatUnits(fleet.cloudCU)} CU rented · {formatUnits(fleet.allocation.serving)} CU serving · {paid.length ? (Math.min(...paid.map(u=>weakestServiceBps(u)))/100).toFixed(1) + '% weakest paid plan' : 'No paid usage'}</p>
        {queued && <p className="bottleneck">A capacity plan is in the queue. Withdraw it there to override the next change.</p>}
        {held.length>0 && <p className="bottleneck">{held.map(p=>p.name).join(', ')} · Trials held until paid service recovers. Your manual cap stays in place.</p>}
        <p className="small-note">The forecast allows for one intake and memory. New rentals must leave the reserve after known bills. Other spending can still draw on that cash. Training and research allocations stay intact.</p>
        <button type="button" className="offer-link-button" onClick={plans}>Review product plans and fallback →</button>
      </section>
    </div>
  </section>;
}
