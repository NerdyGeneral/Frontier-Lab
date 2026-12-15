import assert from 'node:assert/strict';
import test from 'node:test';
import { CONTENT } from '../src/content/catalog';
import {RESOURCE_SCALE as U,type GameState,type CommandPayload} from '../src/contracts/types';
import {advanceWeek,createInitialState,submitCommand,withdrawQueuedCommand} from '../src/core/engine';
import {deserializeState,serializeState} from '../src/core/snapshot';
import {needsAttention,released} from '../src/modules/attention';
import {queuedFleet,returnRisk} from '../src/modules/capacity-protection';
import {DEFAULT_DECISION_CLOCK_POLICY as policy,decisionProjects,decisionStartGuard,nextDecisionStop,runPolicy} from '../src/core/decision-clock';
import {meetsGoal} from '../src/modules/company-strategy';

function tick(s:GameState){
  const r=advanceWeek(s,CONTENT,undefined,{recover:false});assert.ok(r.accepted,r.reason?.message);return r.state;
}
function order(s:GameState,p:CommandPayload){
  const r=submitCommand(s,p);assert.ok(r.accepted,r.reason?.message);return r.state;
}
function opening(checkPlan=false){
  let s=createInitialState(CONTENT,'garage',{housekeepingOn:true});
  const packetId=CONTENT.starterData.id;
  s=order(s,{kind:'allocate_compute',development:2*U,serving:0,research:0});
  s=order(s,{kind:'prepare_data',packetId});
  s=tick(tick(s));
  s=order(s,{kind:'start_development_plan',name:'First product',training:{kind:'start_training',packetId,baseModelId:CONTENT.seedModel.id,recipeId:CONTENT.firstTraining.id},suiteId:'basic-conversation-1',feeBudgetCents:1000000,cashReserveCents:500000,deadlineWeek:34});
  const until={...policy,mode:'project' as const,projectId:decisionProjects(s)[0]?.id,cashReserveCents:0};
  for(let i=0;i<8;i++){
    const before=s;
    s=tick(s);
    if(checkPlan){
      assert.ok(until.projectId?.startsWith('development-'));
      assert.ok(decisionProjects(before).some(row=>row.id===until.projectId));
      const stop=nextDecisionStop(before,s,runPolicy(before,until),2);
      if(i<7)assert.equal(stop,null);
      else assert.equal(stop?.target,'#development-plans');
    }
  }
  const plan=Object.values(s.slices.models.developmentPlans!)[0];
  assert.equal(plan.status,'review');
  return {s,plan};
}
test('until complete follows the entire delegated plan across the handoff to evaluation',()=>{opening(true);});
test('a single launch order owns its idle reservation and first billing creates one lasting milestone',()=>{
  const {s,plan}=opening();
  const id=s.playerCompanyId;
  assert.ok(needsAttention(s).some(i=>i.report===plan.reportId));
  const queued=order(s,{kind:'deploy_product',idleCU:2,modelId:plan.modelId!,priceCents:1200,allowance:100});
  const command=queued.queuedCommands.find(c=>c.companyId===id)!;
  assert.equal(queuedFleet(queued).slices.compute.fleets[id].allocation.serving,2*U);
  const cancelled=withdrawQueuedCommand(queued,command.id);
  assert.ok(cancelled.accepted);
  assert.equal(tick(cancelled.state).slices.compute.fleets[id].allocation.serving,0);
  assert.ok(released(queued,plan.modelId));
  let live=tick(tick(queued));
  const f=live.slices.compute.fleets[id];
  assert.deepEqual(f.allocation,{serving:2*U,development:2*U,research:0});
  assert.equal(f.cloudCU,4*U);
  assert.ok(!needsAttention(live).some(i=>i.report===plan.reportId));
  live=tick(tick(live));
  const r=deserializeState(serializeState(live));
  assert.ok(r.ok);
  const sale=r.state.slices.products.strategy!.milestones!.find(m=>m.id==='sale');
  assert.equal(sale?.week,14);
  assert.equal(r.state.slices.models.developmentPlans![plan.id].releaseReviewed,true);
  const replaced=structuredClone(r.state);
  // A replacement removes the original deployment from the live registry.
  for(const [key,row] of Object.entries(replaced.slices.products.deployments))
    if(row.modelId===plan.modelId)delete replaced.slices.products.deployments[key];
  assert.equal(released(replaced,plan.modelId),true);
  assert.match(sale!.detail,/\$108/);
  assert.equal(tick(r.state).slices.products.strategy!.milestones!.filter(m=>m.id==='sale').length,1);
});
test('unsafe pending rental returns settle without lost service, even on import',()=>{
  const {s,plan}=opening();
  let live=order(s,{kind:'deploy_product',idleCU:2,modelId:plan.modelId!,priceCents:1200,allowance:100});
  for(let i=0;i<6;i++)live=tick(live);
  const id=live.playerCompanyId;
  const held=tick(live);
  const pending=order(live,{kind:'apply_studio_plan',commands:[{kind:'allocate_compute',development:0,serving:U,research:0},{kind:'set_cloud_capacity',cu:U}]});
  const c=pending.queuedCommands.find(q=>q.companyId===id)!;
  c.id='capacity-rule-'+pending.nextId++;
  const saved=deserializeState(serializeState(pending));
  assert.ok(saved.ok);
  assert.ok(returnRisk(saved.state,c,CONTENT));
  const protectedWeek=tick(saved.state);
  assert.equal(protectedWeek.commandReceipts[c.id].status,'rejected');
  assert.equal(protectedWeek.slices.compute.fleets[id].cloudCU,4*U);
  assert.deepEqual(protectedWeek.slices.products.lastUsage,held.slices.products.lastUsage);
});
test('targeted runs keep safety limits, roll at quarter boundaries and retain an opening forecast',()=>{
  let s=createInitialState();
  const q={...policy,mode:'quarter' as const,deadlines:false,maxWeeks:1,cashReserveCents:0};
  for(let i=0;i<12;i++)s=tick(s);
  assert.equal(runPolicy(s,q).maxWeeks,1);
  assert.equal(runPolicy(s,q).deadlines,true);
  const closed=tick(s);
  assert.match(nextDecisionStop(s,closed,runPolicy(s,q),12)!.reason,/Quarter closed/);
  const record=closed.slices.products.strategy!.history[0];
  assert.equal(typeof record.runRate,'number');
  assert.equal(meetsGoal({...record,goal:'regions',regions:1}),true);
  assert.equal(meetsGoal({...record,goal:'lean',openingRent:10,closingRent:8,serviceWeeks:0}),false);
});

test('one research CU returns on completion, manual allocation takes ownership, stalled jobs surface',()=>{
  const {s,plan}=opening();
  let live=order(s,{kind:'deploy_product',idleCU:2,modelId:plan.modelId!,priceCents:1200,allowance:100});
  const id=s.playerCompanyId;
  for(let i=0;i<4;i++)live=tick(live);
  const research={kind:'start_research',researchId:'R1'} as const;
  assert.equal(submitCommand(live,{...research,idleCU:1}).accepted,false);
  const stalled=tick(order(live,research));
  assert.ok(needsAttention(stalled).some(i=>i.title.startsWith('Research stalled')));
  const idle=tick(order(live,{kind:'allocate_compute',serving:2*U,research:0,development:U}));
  const started=tick(order(idle,{...research,idleCU:1}));
  assert.equal(started.slices.compute.fleets[id].allocation.research,U);
  const saved=deserializeState(serializeState(started));
  assert.ok(saved.ok);
  let managed=saved.state;
  let manual=order(started,{kind:'allocate_compute',serving:2*U,research:U,development:0});
  for(let i=0;i<5;i++){managed=tick(managed);manual=tick(manual);}
  assert.equal(managed.slices.compute.fleets[id].allocation.research,0);
  assert.equal(manual.slices.compute.fleets[id].allocation.research,U);
  assert.equal(managed.slices.compute.fleets[id].allocation.serving,2*U);
});

test('product objectives survive a save without resetting the company goal or inventing history on upgrade',()=>{
  const {s,plan}=opening();
  let live=order(s,{kind:'deploy_product',idleCU:2,modelId:plan.modelId!,priceCents:1200,allowance:100});
  for(let i=0;i<6;i++)live=tick(live);
  const offer=Object.values(live.slices.products.offers).find(o=>o.companyId===live.playerCompanyId)!;
  const strategy=live.slices.products.strategy!;
  assert.ok(strategy.history[0].launches);
  delete strategy.current!.runRate;
  delete strategy.milestones;
  const next=tick(order(live,{kind:'set_market_strategy',productId:offer.id,directive:'enterprise',position:'reliability',goal:'profit'}));
  const saved=deserializeState(serializeState(next));
  assert.ok(saved.ok);
  const products=saved.state.slices.products;
  assert.equal(products.offers[offer.id].directive,'enterprise');
  assert.equal(products.strategy!.goal,strategy.goal);
  assert.equal(products.strategy!.current!.runRate,undefined);
  assert.ok(!products.strategy!.milestones!.some(m=>m.id==='sale'));
  assert.match(decisionStartGuard(saved.state,{...policy,mode:'managed',cashReserveCents:0})!.reason,/capacity rules/);
});
