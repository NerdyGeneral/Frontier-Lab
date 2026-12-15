import {WORLD_REGIONS} from '../content/industry/world-regions';
import { REGIONS,TERRITORIES } from '../content/global-markets';
import { victories } from './expansion-projects';
import type { GameState, ProductOffer } from '../contracts/types';
import type { StudioPanelId } from '../core/studio-tasks';
import { formatMoney } from '../core/math';
import { getKnownWeeklyBaseCost, reservedCash } from '../core/selectors';
import { BUSINESS_BY_ID } from '../content/wave3-commerce';
import { productProfit } from './product-profit';
import { serviceFit } from './service-fit';
import { weakestServiceBps } from './tier-rules';
import { rememberFor } from '../core/canonical';

import {CONTENT} from '../content/catalog';
import {returnRisk} from './capacity-protection';
export function released(s:GameState,modelId?:string){
  return !!modelId && (Object.values(s.slices.models.developmentPlans??{}).some(p=>p.modelId===modelId && p.releaseReviewed)
    || Object.values(s.slices.products.deployments).some(d=>d.companyId===s.playerCompanyId&&d.modelId===modelId)
    || s.queuedCommands.some(c=>c.companyId===s.playerCompanyId&&(c.payload.kind==='deploy_product'||c.payload.kind==='upgrade_product')&&c.payload.modelId===modelId));
}
export interface Attention { command?:string; report?:string; priority:number; title:string; detail:string; panel:StudioPanelId; site?:string; job?:string; incident?:string; due?:number; marketView?:'Customers'|'Deployment'|'World & space'; offer?:string; region?:import('../contracts/expansion').Region }
export function needsAttention(s:GameState):Attention[]{
  return rememberFor(s,'attention',()=>{
    const rows:Attention[]=[], id=s.playerCompanyId, {products,company,models}=s.slices;
    let offer:string|undefined;
    const add=(priority:number,title:string,detail:string,panel:StudioPanelId)=>rows.push({priority,title,detail,panel,...(offer?{offer}:{})});
    const cash=company.companies[id].cashCents, base=getKnownWeeklyBaseCost(s);
    const free=cash-reservedCash(s);
    if(company.companies[id].arrearsCents || free<base*3 && (reservedCash(s)>0 || company.companies[id].lastWeek.revenueCents<base))
      add(1,'Runway at risk',formatMoney(free)+' after commitments. Known weekly bills are '+formatMoney(base)+'.','business');
    for (const site of Object.values(s.slices.compute.facilities)) {
      if (site.companyId === id && site.autoBuild?.blocked)
        rows.push({ priority:2, panel:'sites', site:site.id, title:site.name+' · Auto-build on hold', detail:site.autoBuild.blocked });
    }
    for(const cmd of s.queuedCommands){
      const risk=returnRisk(s,cmd,CONTENT);
      if(risk)rows.push({priority:1,command:cmd.id,title:'Rental return threatens service', detail:risk+' Keep existing rentals or review capacity.',panel:'capacity'});
    }
    for(const project of Object.values(s.slices.research.projects)){
      if(project.companyId!==id||project.status!=='running')continue;
      const idle=project.requiredWork>project.completedWork&&!s.slices.compute.fleets[id].allocation.research;
      if(idle||(!project.lastProgress && project.lastBottleneck))
        rows.push({priority:2,title:'Research stalled · '+(CONTENT.research.find(d=>d.id===project.researchId)?.name??project.researchId),
          detail:idle?'No research compute assigned. Assign at least 1 CU to make progress.':project.lastBottleneck, panel:idle?'capacity':'research'});
    }
    for(const plan of Object.values(models.developmentPlans??{})){
      if(plan.companyId===id&&plan.status==='review'&&!released(s,plan.modelId))rows.push({priority:2,panel:'development-plans',title:plan.name+' · review ready',detail:plan.message,report:plan.reportId});
    }
    const rules=products.operatingRules;
    if(rules && /ceiling|reserve protect|cash reserve/i.test(rules.note)) add(2,'Automation limit reached',rules.note,'capacity');
    const check=(p:ProductOffer, modelId:string)=>{
      if (!models.versions[modelId] || !products.deployments[p.deploymentId]) return;
      const fit=serviceFit(s,p,modelId);
      if(!fit.fits) rows.push({priority:1,offer:p.id,title:p.name+' upgrade at risk',detail:fit.requiredMU>fit.memory?'The new model needs more memory in one compatible pool.':'Too little serving compute for the selected model.',panel:p.kind==='developer-api'?'developer-api':'product'});
    };
    for(const q of s.queuedCommands){
      if(q.companyId!==id) continue;
      const cmd=q.payload;
      if(cmd.kind==='upgrade_product' && products.offers[cmd.productId])check(products.offers[cmd.productId],cmd.modelId);
      if(cmd.kind==='start_release_rehearsal' && products.offers[cmd.productId])check(products.offers[cmd.productId],cmd.candidateModelId);
    }
    const all=Object.values(products.offers);
    for(const p of all){
      if (p.companyId!==id || p.retiredWeek || p.status!=='active') continue;
      const panel=p.kind==='basic-chat'?'product':p.kind==='developer-api'?'developer-api':'business-commitments';
      offer=p.id;
      const u=products.lastUsage[p.id], net=productProfit(s,p);
      if (p.transition?.hold) add(2,p.name+' migration waiting',p.transition.hold,panel);
      if (u?.paidAccounts && weakestServiceBps(u)<(rules?.serviceFloor??98)*100) add(1,p.name+' is short on service',(weakestServiceBps(u)/100).toFixed(1)+'% on the weakest paid plan. Check compute and memory.',panel);
      else if(u?.trialRequestedWork && u.trialExecutedWork<u.trialRequestedWork) add(3,p.name+' has a trial backlog','Some trial requests could not be served this week.',panel);
      if (u?.paidAccounts && net && net.contribution<0) add(2,p.name+' is losing money',formatMoney(net.contribution)+' estimated contribution this week.',panel);
      const key=p.kind==='basic-chat'?'conversation':p.kind==='developer-api'?'coding':'documents';
      const current=models.versions[p.publicModelId??''];
      const threat=all.find(o=>{
        if(o.companyId===id || o.kind!==p.kind || o.status!=='active' || company.companies[o.companyId].bankruptWeek) return false;
        const m=models.versions[o.publicModelId??''], released=products.deployments[o.deploymentId]?.readyWeek;
        return !!current && !!m && !!released && released>s.week-4 && m.capabilityBps[key]>current.capabilityBps[key] && m.reliabilityBps>=current.reliabilityBps;
      });
      const cut=all.find(o=>o.companyId!==id && o.kind===p.kind && o.status==='active' && !company.companies[o.companyId].bankruptWeek
        && o.lastPriceCutWeek!==undefined && o.lastPriceCutWeek>s.week-4);
      if(cut)add(4,company.companies[cut.companyId].name+' cut '+cut.name+' pricing'+(cut.cutPercent?' by '+cut.cutPercent+'%':''),formatMoney(products.contracts[cut.contractId].weeklyPriceCents)+' weekly reference price. '+(s.slices.markets.audience?.[p.id]?.switched??0)+' former subscribers tried rivals this week. Compare a response for '+p.name+'.',panel);
      if(threat)add(4,company.companies[threat.companyId].name+' moved ahead','A recent release beats '+p.name+' on '+key+' with comparable or better reliability.',panel);
    }
    offer=undefined;
    const x=products.expansion;
    if(x){
      const paused=new Set<string>();
      for(const region of REGIONS){
        const m=x.markets[region],d=m?.desks[id];
        if(!m||!d?.active)continue;
        const b=m.buyer, buyer=TERRITORIES[region].buyer;
        if(b.owner===id&&b.through>=s.week&&b.through<=s.week+2)rows.push({priority:b.through===s.week?1:2,title:buyer+' renewal',
          detail:'Service through Week '+b.through+'. Review the next bid.',region,due:b.through,marketView:'Customers',panel:'customer-briefs'});
        if(products.offers[d.config.offer]?.status==='paused'){
          if(!paused.has(d.config.offer))rows.push({priority:1,title:products.offers[d.config.offer].name+' is paused',detail:'Linked regional services stopped. Resume the offer to restore service. Fixed bills continue.',region,panel:'customer-briefs',marketView:'Deployment'});
          paused.add(d.config.offer);continue;
        }
        if(d.suspended)continue;
        if(d.requested>d.served||d.lossWeeks>=3)rows.push({priority:d.requested>d.served?1:2,title:WORLD_REGIONS.find(t=>t.id===region)!.name+' · '+(d.requested>d.served?(d.requested-d.served).toLocaleString('en-US')+' requests missed':'operating loss'),
          detail:d.reason+' · '+formatMoney(d.sales-d.costs)+' before shared compute.',region,panel:'customer-briefs',marketView:'Deployment'});
      }
      if(!x.ending&&victories(s).some(v=>v.ready))rows.push({priority:2,title:'Company ending available',detail:'Choose your legacy or keep growing.',panel:'customer-briefs',region:'north-america',marketView:'World & space'});
    }
    for(const a of Object.values(products.commercialContracts)){
      if(a.companyId===id && a.status==='active' && a.termEndsWeek && a.termEndsWeek<=s.week+4 && !a.proposal)
        add(a.autoRenew?3:1,BUSINESS_BY_ID[a.customerId].name+' renewal','Week '+a.termEndsWeek+' · '+(a.autoRenew?'Auto-renew enabled. Review pricing.':'The agreement will end unless renewed.'),'business-commitments');
    }
    for(const r of Object.values(models.trainingRuns)){
      if(r.companyId===id && r.status==='running' && !r.lastProgress && r.lastBottleneck)
        rows.push({priority:2,title:'Training stalled',detail:r.lastBottleneck,panel:'lab-projects',job:r.id});
    }
    for (const incident of Object.values(s.slices.fleet.incidents)){
      if(incident.companyId===id&&incident.status==='open')rows.push({priority:1,title:'Incident · '+incident.type.replaceAll('-',' '),
        incident:incident.id,panel:'public-trust',due:incident.respondByWeek,
        detail:'Respond by Week '+incident.respondByWeek+'. Review investigation and compensation options.'});
    }
    const groups=new Map<string,number[]>();
    for(const e of Object.values(models.evaluationRuns)){
      if(e.companyId!==id||e.status!=='running'||e.lastProgress||!e.lastBottleneck)continue;
      const dates=groups.get(e.lastBottleneck)??[];
      dates.push(e.startedWeek);groups.set(e.lastBottleneck,dates);
    }
    for(const [reason,dates] of groups)add(2,dates.length+' evaluation'+(dates.length===1?'':'s')+' stalled',
      'Waiting up to '+(s.week-Math.min(...dates)+1)+' weeks. '+reason,/staff|people|work points/i.test(reason)?'people':'capacity');
    return rows.sort((a,b)=>a.priority-b.priority||(a.due??Infinity)-(b.due??Infinity));
  });
}
