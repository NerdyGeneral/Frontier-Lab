import { GOALS, POSITIONS, type CompanyStrategy, type Goal, type Position, type Report } from '../contracts/strategy';
import type { GameState, ProductOffer, GameContent, GameCommand, Rejection } from '../contracts/types';
import { RESOURCE_SCALE as U } from '../contracts/types';
import { productRetirementObligationReason } from './product-workloads';
import { weakestServiceBps } from './tier-rules';
import { commercialCapacityRequests } from './business';
import { pilotFollowOnRequests } from './pilot-follow-on';
import { standardServingRequests } from './products';
import { createComputeModule } from './compute';
import { CONTENT } from '../content/catalog';
import { SEGMENT_BY_ID } from '../content/wave2-market';
import { offerEligible } from './markets';
import { productRuntimeActive } from './product-runtime-availability';

export const FUND = 2500000;
export const positionLabels:Record<Position,string> = {
  general:'General market', affordability:'Affordability', capability:'Capability', reliability:'Reliability', privacy:'Privacy', efficiency:'Efficiency',
};
export const promises: Record<Position,string> = {
  general:'All eligible audiences receive normal conversion.',
  affordability:'Price at or below the segment reference bill.',
  capability:'Score at least 70% on the customer’s task.',
  reliability:'Reach 95% model reliability and 99% paid service.',
  privacy:'Keep memory and stored conversation history off.',
  efficiency:'Use at most 0.0004 CU-weeks per request.',
};
export const goals: Record<Goal,string> = {
  growth:'Grow paid accounts by 10% or 10 accounts, whichever is higher',
  service:'Serve 99% of every paid plan for 12 weeks',
  enterprise:'Deliver at least 99% service on a signed agreement for 10 weeks',
  profit:'Earn a 25% operating margin on at least $25,000 sales',
};
export function defaults(): CompanyStrategy { return {position:'general',goal:'growth',history:[]}; }
export function strategyReach(s:Readonly<GameState>,id:string,week:number) {
  const policy=s.slices.products.strategy;
  return id!==s.playerCompanyId || !policy ? 10000 : 10000 + ((policy.rewardUntil??0)>=week?1000:0) + ((policy.outreachUntil??0)>=week?2500:0);
}
export function meetsGoal(q:Report) {
  switch(q.goal){
    case 'growth':return q.paid-q.openingPaid>=Math.max(10,Math.ceil(q.openingPaid/10));
    case 'profit':return q.revenue>=2500000 && q.operating*4>=q.revenue;
    case 'enterprise':return q.businessWeeks>=10;
    case 'service':return q.serviceWeeks>=12;
  }
}
export function validateStrategyCommand(state:Readonly<GameState>, command:GameCommand):Rejection|undefined {
  const {companyId, payload:p}=command, products=state.slices.products;
  const block=(message:string):Rejection=>({code:'NOT_READY',message});
  if (companyId!==state.playerCompanyId) return block('Choose your own lab.');
  if (state.queuedCommands.some(c=>c.id!==command.id && c.payload.kind===p.kind && (p.kind!=='set_market_strategy'||c.payload.kind!=='set_market_strategy'||c.payload.productId===p.productId))) return block('A change is already scheduled.');
  if (p.kind==='set_market_strategy') {
    if(p.productId!==undefined){
      const offer=products.offers[p.productId];
      if(!offer||offer.companyId!==companyId||offer.status!=='active'||offer.kind==='business-docs'||offer.retiredWeek)return block('Choose a live subscription or API.');
    }
    if (!GOALS.includes(p.goal) || !POSITIONS.includes(p.position)) return block('Select a market and objective.');
  } else if (p.kind==='fund_distribution') {
    if ((products.strategy?.outreachUntil??0)>=command.issuedForWeek) return block('A distribution campaign is running.');
    if (state.slices.company.companies[companyId].earnedRevenueCents<10000000) return block('Earn $100,000 in revenue first.');
  } else if (p.kind==='schedule_transition') {
    const source=products.offers[p.productId], end=p.to && products.offers[p.to];
    if (!source || source.companyId!==companyId || source.kind==='business-docs' || source.retiredWeek) return block('Choose a live Chat or API product.');
    if (!p.weeks) return source.transition ? undefined : block('No retirement is scheduled.');
    if (source.transition || source.status!=='active' || Object.values(products.offers).some(x=>x.transition?.to===source.id)) return block('Choose an active offer without a pending migration.');
    if (p.to!==null && (!end || end.companyId!==companyId || end.kind!==source.kind || end.id===p.productId || end.status!=='active' || end.transition))
      return block('Choose another live offer of the same type.');
    if (end) {
      const a=products.contracts[source.contractId], b=products.contracts[end.contractId];
      if (b.weeklyPriceCents>a.weeklyPriceCents || b.allowance<a.allowance) return block('Match or improve the current price and allowance on the destination first.');
    }
    const conflict=state.queuedCommands.some(c=>c.id!==command.id && 'productId' in c.payload && c.payload.productId===source.id);
    if (conflict) return block('Settle other changes to this offer before scheduling a transition.');
  }
}
function moveBlock(s:GameState, source:ProductOffer, to:ProductOffer|undefined, content:GameContent) {
  const {products,markets}=s.slices, schedule=source.transition!;
  const obligation=productRetirementObligationReason(s,source.id);
  if (obligation) return obligation;
  if (markets.trials.some(t=>t.productId===source.id)) return 'Waiting for current trials.';
  if (source.status!=='active') return 'Waiting for active service.';
  if (!schedule.to) return;
  if (!to || to.status!=='active' || to.transition || !productRuntimeActive(s,to)) return 'The destination needs active service.';
  const contract=products.contracts[to.contractId];
  if(contract.weeklyPriceCents>schedule.price || contract.allowance<schedule.allowance) return 'Restore the destination price and allowance.';
  const moved=markets.cohorts.filter(c=>c.productId===source.id);
  if (moved.some(c=>!offerEligible(s,to,SEGMENT_BY_ID[c.segmentId??'regular'],content))) return 'The destination model must qualify for every remaining segment.';
  const cohorts=markets.cohorts.map((c,i)=>{
    if(c.productId!==source.id) return c;
    const next={...c, id:'move-'+s.week+'-'+i+'-'+source.id, productId:to.id, contractId:to.contractId, activeWeek:s.week+1};
    delete next.sessionHistory;
    return next;
  });
  const view={...s,slices:{...s.slices,markets:{...markets,cohorts},products:{...products,offers:{...products.offers,[source.id]:{...source,status:'paused' as const}}}}};
  const tick=s.week+1, requests=standardServingRequests(view,content,tick,s.playerCompanyId).concat(commercialCapacityRequests(view,s.playerCompanyId),pilotFollowOnRequests(view,tick));
  const grants=createComputeModule(content).grantResources!(view,{phase:'reserve',week:tick,content,facts:[],random:{draw:()=>0},
    resources:{requests,staffGrants:[],computeGrants:[]}}).computeGrants??[];
  if(requests.some(r=>{const g=grants.find(x=>x.requestId===r.id);return !g || g.hardwareEffectiveCUw<r.normalizedWorkCUw || g.memoryMU<r.memoryMU;}))
    return 'Reserve enough serving capacity and connected memory for the combined workload.';
  markets.cohorts=cohorts;
}
export function settleTransitions(state:GameState,content:GameContent,announce:(text:string)=>void){
  const {products,markets}=state.slices;
  for(const source of Object.values(products.offers)){
    const schedule=source.transition;
    if (!schedule || schedule.due>state.week) continue;
    const to=schedule.to ? products.offers[schedule.to] : undefined;
    const count=markets.cohorts.filter(c=>c.productId===source.id).reduce((n,c)=>n+c.count,0);
    const blocked=moveBlock(state,source,to,content);
    if(blocked){
      if(schedule.hold!==blocked) announce(source.name+' remains live. '+blocked);
      schedule.hold=blocked; continue;
    }
    if(!to) {
      for(const c of markets.cohorts.filter(c=>c.productId===source.id)){
        const key=c.segmentId??'regular';
        markets.returnedNextWeek[key]=(markets.returnedNextWeek[key]??0)+c.count;
      }
      markets.cohorts=markets.cohorts.filter(c=>c.productId!==source.id);
      if(source.kind==='basic-chat') markets.payingConsumers-=count;
      markets.lastLost+=count;
    }
    source.status='paused'; source.retiredWeek=state.week; delete source.transition;
    products.activeIds=products.activeIds.filter(id=>id!==source.id);
    announce(source.name+' retired. '+count+(to?' paid accounts moved to '+to.name+'.':' subscriptions ended.'));
  }
}
function shares(s:Readonly<GameState>) {
  const result:Record<string,number>={};
  for (const c of s.slices.markets.cohorts) result[c.companyId]=(result[c.companyId]??0)+c.count;
  return result;
}
export function recordQuarter(before:GameState,state:GameState,announce:(s:string)=>void){
  const {products,company,markets,research}=state.slices, id=state.playerCompanyId, c=company.companies[id], week=state.week;
  if ((!markets.opportunityCalendar && !products.strategy) || c.bankruptWeek) return;
  const policy=products.strategy??=defaults();
  const q=policy.current??={from:week,to:week,goal:policy.goal,revenue:0,operating:0,openingCash:before.slices.company.companies[id].cashCents,
    closingCash:0,openingPaid:shares(before)[id]??0,paid:0,newPaid:0,exits:0,serviceWeeks:0,businessWeeks:0,research:0,discoveries:0,shares:{},eligible:!!policy.enrolled && (week-1)%13===0,earned:false,events:[]};
  q.to=week; q.closingCash=c.cashCents; q.shares=shares(state); q.paid=q.shares[id]??0;
  q.revenue+=c.lastWeek.revenueCents; q.operating+=c.lastWeek.revenueCents-c.lastWeek.operatingExpenseCents;
  q.newPaid+=markets.lastGained; q.exits+=markets.lastLost;
  const usage=Object.values(products.lastUsage).filter(u=>u.week===week && u.paidAccounts && products.offers[u.productId]?.companyId===id);
  if(usage.length && usage.every(u=>weakestServiceBps(u)>=9900)) q.serviceWeeks++;
  if(Object.values(products.commercialContracts).some(a=>a.companyId===id && a.lastUsage?.week===week && a.lastUsage.serviceBps>=9900 && a.lastUsage.billedCents)) q.businessWeeks++;
  q.research+=Math.ceil(state.slices.compute.fleets[id].lastWork.research/U*CONTENT.opening.rentCentsPerCUWeek);
  q.discoveries+=Object.values(research.projects).filter(r=>r.companyId===id && r.completedWeek===week).length;
  const note=(message:string)=>{q.events.push('W'+week+' · '+message); if(q.events.length>10) q.events.shift();};
  for (const p of Object.values(products.offers)){
    const old=before.slices.products.offers[p.id];
    if(!old || !p.publicModelId) continue;
    const oldPrice=before.slices.products.contracts[old.contractId].weeklyPriceCents, price=products.contracts[p.contractId].weeklyPriceCents;
    if(price<oldPrice) {
      p.lastPriceCutWeek=week;
      const answering=Object.values(before.slices.products.offers).some(o=>o.kind===p.kind && o.companyId!==p.companyId &&
        o.status==='active' && o.lastPriceCutWeek!==undefined && o.lastPriceCutWeek>=week-4);
      note((answering?'Price war · ':'')+company.companies[p.companyId].name+' cut the price of '+p.name+' by '+Math.round(100*(oldPrice-price)/oldPrice)+'%.');
    }
    if(p.companyId!==id){
      if(p.publicModelId!==old.publicModelId) note(company.companies[p.companyId].name+' released '+state.slices.models.versions[p.publicModelId].name+'.');
    } else {
      const flow=markets.audience?.[p.id];
      if(flow?.switched) note(flow.switched+' former '+p.name+(flow.switched===1?' subscriber':' subscribers')+' tried a competitor.');
      if(flow?.won) note(p.name+' attracted '+flow.won+' former rival '+(flow.won===1?'account':'accounts')+' for trials.');
    }
  }
  if(week%13!==0)return;
  q.earned=q.eligible && week-q.from===12 && meetsGoal(q);
  if(q.earned)policy.rewardUntil=week+13;
  policy.history=[q,...policy.history].slice(0,8);
  delete policy.current;
  if(policy.enrolled) announce('Quarter ended. '+(q.earned?'Objective earned 10% extra reach for 13 weeks. ':'')+'Review the company report.');
}
