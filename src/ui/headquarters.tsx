'use client';
import {createContext,useState,type ReactNode} from 'react';
import { Activity,ChevronDown,FlaskConical,Globe2,Landmark,Server,Trophy,Users } from 'lucide-react';
import type { GameState } from '../contracts/types';
import type {StudioProject} from '../core/studio';
import type {StudioPanelId} from '../core/studio-tasks';
import { REGIONS } from '../content/global-markets';
import type {Region} from '../contracts/expansion';
import {formatMoney} from '../core/math';

export const CompanyRequest=createContext<{key:string;week:number}|null>(null);
export function Performance({game:g,children}:{game:GameState;children:ReactNode}){
  const id=g.playerCompanyId, week=g.slices.company.companies[id].lastWeek, accounts=g.slices.markets.cohorts;
  const paid=accounts.reduce((n,a)=>n+(a.companyId===id?a.count:0),0);
  const total=accounts.reduce((n,a)=>n+a.count,0), net=week.revenueCents-week.operatingExpenseCents;
  return <details className="hq-performance"><summary title="Show weekly team output">
    <div><span>Weekly revenue</span><strong>{formatMoney(week.revenueCents)}</strong></div>
    <div><span>Operating profit</span><strong data-net={Math.sign(net)}>{formatMoney(net)}</strong></div>
    <div><span>Public subscribers</span><strong>{paid.toLocaleString('en-US')}</strong></div>
    <div><span>Market share</span><strong>{total?(100*paid/total).toFixed(1)+'%':'—'}</strong></div><ChevronDown size={16}/>
  </summary>{children}</details>;
}
export function OfficeActivity({game:g,go,markets,discoveries}:{
  game:GameState;go:(panel:StudioPanelId)=>void;markets:(region:Region)=>void;discoveries:()=>void
}){
  const id=g.playerCompanyId,{company,compute,products,research}=g.slices;
  const regions=REGIONS.filter(r=>products.expansion?.markets[r]?.desks[id]?.active);
  const subscribers=g.slices.markets.cohorts.reduce((n,c)=>n+(c.companyId===id?c.count:0),0);
  const live=Object.values(products.offers).filter(p=>p.companyId===id&&p.status==='active');
  const sites=Object.values(compute.facilities).filter(f=>f.companyId===id&&f.status==='active').length;
  const leader=products.strategy?.milestones?.some(m=>m.id==='leader');
  const n=company.companies[id].activeStaff;
  if(!live.length&&!sites&&!n&&!research.completed.length&&!regions.length&&!leader)return null;
  const regionalNames=regions.map(r=>r.replaceAll('-',' ')).join(', ');
  return <nav className="hq-office" aria-label="Company footprint">
    {leader&&<button title="Market leadership earned · Review rivals" onClick={()=>go('market')}><Landmark size={15}/> HQ</button>}
    {n>0&&<button title="Active staff · Open team" onClick={()=>go('people')}><Users size={15}/>{n}</button>}
    {live.length>0&&<button title={live.length+' live offers · Open products'} onClick={()=>go('product')}><Activity size={15}/>{subscribers.toLocaleString('en-US')} subscribers</button>}
    {research.completed.length>0&&<button title="Discoveries · Open research" onClick={discoveries}><FlaskConical size={15}/>{research.completed.length}</button>}
    {sites>0&&<button title="Online data centers · Open sites" onClick={()=>go('sites')}><Server size={15}/>{sites}</button>}
    {regions.length>0&&<button title={'Open regional desks · '+regionalNames} onClick={()=>markets(regions[0])}><Globe2 size={15}/>{regions.length}</button>}
  </nav>;
}
export function WorkProgress({projects,inspect}:{projects:StudioProject[];inspect:(p:StudioProject)=>void}){
  const active=projects.filter(p=>p.status!=='complete'&&!p.cancelledWeek);
  if(!active.length)return null;
  return <section className="hq-work"><h3>In progress · {active.length}</h3>{active.slice(0,4).map(p=>
    <button key={p.id} onClick={()=>inspect(p)} title={p.bottleneck||p.detail}><span>{p.title}</span><b>{Math.floor(p.progressBps/100)}%</b>
      <progress max={10000} value={p.progressBps}/></button>)}</section>;
}
export function MilestoneNews({game,go}:{game:GameState;go:(dest:'product'|'lab-projects'|'business')=>void}){
  const [dismissed,hide]=useState(0);
  const news=game.slices.products.strategy?.milestones?.filter(m=>!m.imported&&m.week===game.week)??[];
  if(!news.length||dismissed===game.week)return null;
  const story=news.find(m=>m.id==='sale')??news[0];
  return <section className="hq-news" role="status"><Trophy size={23}/><div><strong>{story.id==='sale'?'You made your first sale!':story.title}</strong>
    <p>{story.detail}</p>{news.length>1&&<small>{news.filter(n=>n!==story).map(n=>n.title).join(' · ')}</small>}</div>
    <div><button onClick={()=>go(story.id==='sale'?'product':'business')}>{story.id==='sale'?'Grow subscriptions':'Review finances'}</button>
      {story.id==='sale'&&<button onClick={()=>go('lab-projects')}>Improve model</button>}
      <button onClick={()=>hide(game.week)}>Continue</button></div></section>;
}
