'use client';
import { useState } from 'react';
import type { ProductOffer, GameState } from '../contracts/types';
import type { PanelProps } from './panels';
import { SEGMENT_BY_ID } from '../content/wave2-market';
import { productProfit } from '../modules/product-profit';
import { formatMoney } from '../core/math';
import { ActionControl } from './components';

export function Lifecycle({game,offer,canAct,onQueue}:Pick<PanelProps,'game'|'canAct'|'onQueue'> & {offer:ProductOffer}){
  const [to,choose]=useState(''), [weeks,setWeeks]=useState<4|8|13>(8);
  const {products,markets}=game.slices;
  const options=Object.values(products.offers).filter(p=>p.companyId===offer.companyId && p.kind===offer.kind && p.id!==offer.id && p.status==='active' && !p.transition);
  const notice=offer.transition, terms=products.contracts[offer.contractId];
  const count=markets.cohorts.filter(c=>c.productId===offer.id).reduce((n,c)=>n+c.count,0);
  const [confirmed,confirm]=useState(false);
  return <section className="offer-ops" aria-label="Offer lifecycle"><div className="op-columns">
    <section><h4>{notice?'Retirement scheduled':'Wind down '+offer.name}</h4>
      <p>{count} paid accounts · {formatMoney(terms.weeklyPriceCents)} / week{offer.kind==='developer-api'?' per 600 requests':''} · {terms.allowance} included</p>
      {notice ? <>
        <p>After Week {notice.due}, {notice.to?'move to '+products.offers[notice.to]?.name:'end remaining subscriptions'}. {notice.hold}</p>
        <ActionControl compact game={game} canAct={canAct} onQueue={onQueue} label="Cancel retirement" payload={{kind:'schedule_transition',productId:offer.id,to:null,weeks:0}}/>
      </> : <>
        <fieldset className="op-rules" disabled={!canAct}>
          <label>After notice<select value={to} onChange={e=>{choose(e.target.value);confirm(false);}}><option value="">End subscriptions</option>
            {options.map(p=><option key={p.id} value={p.id}>Move to {p.name}</option>)}</select></label>
          <label>Notice<select value={weeks} onChange={e=>setWeeks(Number(e.target.value) as 4|8|13)}>{[4,8,13].map(n=><option key={n} value={n}>{n} weeks</option>)}</select></label>
          {!to && <label><input type="checkbox" checked={confirmed} onChange={e=>confirm(e.target.checked)}/>End all remaining subscriptions after notice</label>}
        </fieldset>
        <ActionControl compact game={game} canAct={canAct} onQueue={onQueue} label={to?'Schedule migration':'Schedule retirement'}
          payload={to||confirmed?{kind:'schedule_transition',productId:offer.id,to:to||null,weeks}:null} emptyReason="Choose a destination or confirm that subscriptions will end."/>
      </>}
    </section>
    <section><h4>Grandfather existing customers</h4>
      <p>New trials close as soon as the notice starts. Customers keep their current prices and allowances through Week {notice?.due??game.week+weeks}. Cancel the notice before it ends to restore the signup policy.</p>
      <p>Migration preserves tenure and existing Starter terms. The other offer must match or improve the main price and allowance and serve all segments. Session history resets on transfer.</p>
      <p className="small-note">Open trials, service commitments or insufficient capacity delay the change. When complete, the old offer moves to the archive with its invoices.</p>
    </section>
  </div></section>;
}

export function Cohorts({game,offer}:{game:GameState;offer:ProductOffer}){
  const {markets,products}=game.slices, profit=productProfit(game,offer), usage=products.lastUsage[offer.id];
  const active=markets.cohorts.filter(c=>c.productId===offer.id);
  const groups=new Set([...active.map(c=>c.segmentId??'regular'),...(usage?.segments??[]).map(s=>s.segmentId)]);
  const rows=[...groups].map(id=>{
    const people=active.filter(c=>(c.segmentId??'regular')===id), n=people.reduce((a,c)=>a+c.count,0);
    const tenure=people.reduce((a,c)=>a+(c.tenure??0)*c.count,0)/Math.max(1,n)/100;
    const segment=usage?.segments?.find(x=>x.segmentId===id);
    const billed=segment?.accounts??0, plan=usage?.plans;
    const starter=id==='casual'?plan?.starter.accounts??0:0;
    const sales=plan ? Math.round((plan.pro.billedCents*(billed-starter))/Math.max(1,plan.pro.accounts))+(starter?plan.starter.billedCents:0)
      : Math.round((profit?.net??0)*billed/Math.max(1,usage?.paidAccounts??0));
    const costs=Math.round((profit?.total??0)*(usage?.paidRequestedWork?(segment?.requestedWork??0)/usage.paidRequestedWork:billed/Math.max(1,usage?.paidAccounts??0)));
    return {id,n,billed,tenure,net:sales-costs, requests:segment?.requestedExchanges??0};
  });
  return <section className="offer-ops" aria-label="Cohort economics">
    <h4>Subscriber groups · Week {game.week}</h4>
    {!rows.length?<p>No paying customers yet.</p>:<table className="compact-table"><thead><tr>
      {['Segment','Remaining','Billed','Avg. tenure','Requests','Lost','Est. contribution'].map(t=><th key={t}>{t}</th>)}
    </tr></thead><tbody>{rows.map(r=><tr key={r.id}><th scope="row">{SEGMENT_BY_ID[r.id].name}</th><td>{r.n}</td><td>{r.billed}</td>
      <td>{r.tenure.toFixed(1)} weeks</td><td>{r.requests.toLocaleString()}</td><td>{markets.audience?.[offer.id]?.departures[r.id]??0}</td>
      <td data-loss={r.net<0}>{profit?formatMoney(r.net):'—'}</td></tr>)}</tbody></table>}
    <p className="small-note">Billed accounts reflect this week. Remaining accounts include new conversions. Tenure tracks time with the service up to 52 weeks. Estimated contribution splits plan sales by billed accounts and costs by requested work.</p>
  </section>;
}
