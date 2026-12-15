'use client';

import {RegionalProgress} from './studio-direction';
import { useState } from 'react';
import { GOALS, POSITIONS, type Goal, type Position, type Report } from '../contracts/strategy';
import { defaults, goals, positionLabels, promises, FUND } from '../modules/company-strategy';
import { formatMoney as money } from '../core/math';
import { ActionControl } from './components';
import type { PanelProps } from './panels';

type Props = Pick<PanelProps,'game'|'canAct'|'onQueue'>;
function progress(q:Report){
  switch(q.goal){
    case 'release':return (q.launches??0)+' launches';
    case 'regions':return (q.regions??0)+' entries';
    case 'deal':return (q.deals??0)+' agreements';
    case 'scale':return (q.paid-q.openingPaid)+' of 500 net additions';
    case 'lean':return (q.openingRent?Math.round(100*(1-(q.closingRent??0)/q.openingRent)):0)+'% reduction · '+q.serviceWeeks+' service weeks';
    case 'service': return q.serviceWeeks+' of 12 weeks';
    case 'enterprise': return q.businessWeeks+' of 10 weeks';
    case 'profit': return (q.revenue?Math.round(q.operating*100/q.revenue):0)+'% margin on '+money(q.revenue);
    case 'growth': return (q.paid-q.openingPaid)+' of '+Math.max(10,Math.ceil(q.openingPaid/10))+' net additions';
  }
}
export function CompanyReport({game,canAct,onQueue}:Props){
  const policy=game.slices.products.strategy??defaults();
  const [position,choose]=useState<Position>(policy.position);
  const [goal,target]=useState<Goal>(policy.goal);
  const [end,select]=useState(0);
  const reports=policy.current?[policy.current,...policy.history]:policy.history;
  const q=reports.find(r=>r.to===end)??reports[0], previous=q&&reports[reports.indexOf(q)+1];
  const total=q&&Object.values(q.shares).reduce((n,k)=>n+k,0);
  const forecasts=game.slices.markets.reviews?.filter(row=>row.weeks===13&&q&&row.start+1<=q.to&&row.start+13>=q.from)??[];
  const setup={game,canAct,onQueue,compact:true};
  return <div className="offer-ops company-report">
    {policy.milestones?.length?<details className="offer-more"><summary>Company history · {policy.milestones.length} {policy.milestones.length===1?'milestone':'milestones'}</summary>
      {policy.milestones.map(m=><article key={m.id}><strong>Week {m.week} · {m.title}</strong><p>{m.detail}</p></article>)}</details>:null}
    <div className="op-heading"><h3>Quarterly report</h3>
      {q && <select aria-label="Reporting period" value={q===reports[0]?0:q.to} onChange={e=>select(Number(e.target.value))}>
        {reports.map((r,i)=><option key={r.to} value={i?r.to:0}>Weeks {r.from}–{r.to} · {r===policy.current?'In progress':'Closed'}</option>)}
      </select>}
    </div>
    {!q ? <p>{game.slices.markets.opportunityCalendar?"Reporting begins next week.":"Set a strategy to start reporting on this legacy save."} Each quarter closes every 13 weeks.</p>:<>
      <div className="op-figures">{[
        ['Revenue',money(q.revenue)],['Operating profit',money(q.operating)],['Cash change',money(q.closingCash-q.openingCash)],['Public subscribers',q.paid.toLocaleString('en-US')]
      ].map(([title,value])=><div className="op-figure" key={title}><span>{title}</span><strong>{value}</strong></div>)}</div>
      {q.runRate!==undefined && <div className="ceo-option"><strong>Opening forecast · {money(q.runRate)} operating profit</strong>
        <p>Based on the week before this quarter. {q===policy.current?'Progress to date':'Final result'} · {money(q.operating)} ({money(q.operating-Math.round(q.runRate*(q.to-q.from+1)/13))} vs pace).</p>
        <p>{q.exits>q.newPaid?'Losses exceeded acquisition. Review retention and service.':q.serviceWeeks<q.to-q.from+1&&q.openingPaid?'Check weeks below 99% paid service.':q.operating<0?'Operating costs exceed revenue. Review rentals and payroll.':'Net additions '+(q.paid-q.openingPaid)+' · operating costs '+money(q.revenue-q.operating)+'.'}</p>
      </div>}
      {forecasts.map(row=><details key={row.commandId} className="offer-more"><summary>Saved forecast · {game.slices.products.offers[row.offerId]?.name??'Offer'} · W{row.start+1}–{row.start+13}</summary>
      <p>Expected {row.projected.accounts} accounts and {money(row.projected.profit)} lab operating profit. Through Week {row.through} · {row.actual.accounts} accounts and {money(row.actual.profit)} profit.</p>
      {row.through===row.start+13?<p>Difference · {row.actual.accounts-row.projected.accounts} accounts · {money(row.actual.profit-row.projected.profit)} operating profit · {row.actual.trials-row.projected.trials} trials.</p>:<p>In progress. Later decisions can change results.</p>}</details>)}
      <RegionalProgress game={game} from={q.from} to={q.to}/>
      <div className="op-columns"><section>
        <h4>Public subscriptions</h4>
        <p>{q.newPaid} joined · {q.exits} left · {q.paid-q.openingPaid} net change</p>
        {Object.entries(q.shares).sort((a,b)=>b[1]-a[1]).map(([id,n])=>
          <div key={id} className="market-share" data-player={id===game.playerCompanyId}>
            <span>{game.slices.company.companies[id].name}</span><meter value={n} max={total||1}/><strong>{n} · {Math.round(100*n/(total||1))}%</strong>
          </div>)}
        <h4>Research investment</h4>
        <p>{q.discoveries} projects completed · {money(q.research)} of compute at rental rates.</p>
        {previous&&<p className="small-note">Previous period ({previous.to-previous.from+1} weeks) · {money(previous.operating)} operating profit on {money(previous.revenue)} sales, {money(previous.research)} of research compute. Other decisions also affect profit.</p>}
      </section><section>
        <h4>{q.earned?'Objective achieved · +10% reach':q.eligible?'Quarter objective':'Progress only · no reward this period'}</h4>
        <p>{goals[q.goal]} · {progress(q)}</p>
        <h4>Competitive activity</h4>
        {!q.events.length?<p>No price cuts, major releases or switches recorded.</p>:<ul>{Object.entries(q.events.slice().reverse().reduce<Record<string,number>>((counts,event)=>{
          const text=event.replace(/^W(?:eek )?\d+\s*[·:–-]?\s*/,'');
          counts[text]=(counts[text]??0)+1;return counts;
        },{})).map(([event,n])=><li key={event}>{event}{n>1?' ×'+n:''}</li>)}</ul>}
      </section></div>
    </>}
    <div className="op-columns"><section>
      <h4>Market strategy · {positionLabels[policy.position]}</h4>
      <label>Position<select value={position} onChange={e=>choose(e.target.value as Position)}>{POSITIONS.map(k=><option key={k} value={k}>{positionLabels[k]}</option>)}</select></label>
      <p>{promises[position]} {position!=='general'&&'Each segment that qualifies gets 8% stronger conversion. Missing the promise costs 12%.'}</p>
      <label>Next full quarter<select value={goal} onChange={e=>target(e.target.value as Goal)}>{GOALS.map(k=><option key={k} value={k}>{goals[k]}</option>)}</select></label>
      <p className="small-note">Enroll before a quarter begins to earn 10% extra reach for the following 13 weeks. {policy.enrolled?'Enrolled · '+policy.goal:'No objective selected.'}</p>
      <ActionControl {...setup} label="Set strategy" extraDisabled={policy.enrolled&&position===policy.position&&goal===policy.goal} payload={{kind:'set_market_strategy',position,goal}}/>
    </section><section>
      <h4>Distribution</h4>
      <p>Invest {money(FUND)} for 25% more public reach over 26 weeks. This brings more shoppers to your products. Check serving capacity and signup limits before investing.</p>
      {(policy.rewardUntil??0)>game.week&&<p>Objective reward through Week {policy.rewardUntil} · +10%</p>}
      {(policy.outreachUntil??0)>game.week?<p>Distribution funded through Week {policy.outreachUntil} · +25%</p>:
        <ActionControl {...setup} label="Fund distribution" payload={{kind:'fund_distribution'}}/>}
      <p className="small-note">Reliable, efficient API models also improve conversion on high-volume plans with at least 600 included requests.</p>
    </section></div>
  </div>;
}
