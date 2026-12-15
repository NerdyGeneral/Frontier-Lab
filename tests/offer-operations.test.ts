import { planRivals } from '../src/modules/rivals';
import { serviceFit } from '../src/modules/service-fit';
import test from 'node:test';
import assert from 'node:assert/strict';
import { CONTENT } from '../src/content/catalog';
import { RESOURCE_SCALE as U } from '../src/contracts/types';
import { previewCommand, withdrawQueuedCommand } from '../src/core/engine';
import { deserializeState, serializeState } from '../src/core/snapshot';
import { assertWave2MarketState } from '../src/core/wave2-market-validation';
import { outreachPool, signupsOpen } from '../src/modules/customer-retention';
import { productProfit } from '../src/modules/product-profit';
import { NaturalBusinessCampaign } from './fixtures/wave5-business';

const rules = { rent: true, release: true, protect: true, reserveCents: 500000, ceilingCU: 16 };
const automatic = (lab: NaturalBusinessCampaign) => lab.state.queuedCommands.find(q => q.id.startsWith('capacity-rule-'));
function opening() {
  const lab = new NaturalBusinessCampaign();
  const packetId = CONTENT.starterData.id;
  lab.queue({ kind: 'prepare_data', packetId });
  lab.queue({ kind: 'allocate_compute', serving: 0, development: 4 * U, research: 0 });
  lab.until(state => state.slices.data.packets[packetId].prepared, 5);
  const modelId = lab.train({ baseModelId: CONTENT.seedModel.id, packetId });
  lab.evaluate(modelId, 'basic-conversation-1');
  lab.queue({ kind: 'deploy_product', modelId, priceCents: 1200, allowance: 100 });
  lab.queue({ kind: 'allocate_compute', serving: 4 * U, development: 0, research: 0 });
  lab.until(() => lab.offers().some(p => p.status === 'active'), 8);
  return lab;
}
const initial = opening().state;
const start = () => new NaturalBusinessCampaign(initial, 'operations');

test('capacity changes use the normal queue, survive reload and can be withdrawn without immediate spending', () => {
  const lab = start();
  assert.equal(previewCommand(lab.state, { kind: 'set_operating_rules', rules: { ...rules, ceilingCU: 0 } }).accepted, false);
  lab.queue({ kind: 'set_operating_rules', rules });
  lab.until(() => !!automatic(lab), 12);
  const queued = automatic(lab)!;
  assert.equal(queued.payload.kind, 'apply_studio_plan');
  assert.equal(lab.state.slices.products.operatingRules?.quiet, 0);
  const copy = deserializeState(serializeState(lab.state));
  assert.ok(copy.ok, copy.ok ? '' : copy.error);
  assert.deepEqual(copy.state.queuedCommands, lab.state.queuedCommands);
  const removed = withdrawQueuedCommand(copy.state, queued.id);
  assert.ok(removed.accepted, removed.reason?.message);
  const branch = new NaturalBusinessCampaign(removed.state, 'override');
  assert.equal(automatic(branch), undefined);
  assert.equal(branch.cash, lab.cash);
  branch.queue({ kind: 'set_operating_rules', rules: null });
  branch.step(3);
  assert.equal(branch.fleet.cloudCU, 4 * U);
  assert.equal(branch.state.slices.products.operatingRules, undefined);
  lab.step();
  assert.ok(lab.fleet.cloudCU < 4 * U);
  lab.until(() => lab.fleet.cloudCU > 4 * U, 40);
  assert.ok(lab.fleet.cloudCU <= rules.ceilingCU * U);
});

test('a cash reserve or a rental ceiling blocks expansion without blocking manual allocations', () => {
  for (const limits of [{ reserveCents: 1000000000 }, { ceilingCU: 4 }]) {
    const lab = start();
    lab.queue({ kind: 'allocate_compute', serving: U, development: 2 * U, research: U });
    lab.queue({ kind: 'set_operating_rules', rules: { ...rules, ...limits, release: false } });
    lab.step(15);
    assert.equal(lab.fleet.cloudCU, 4 * U);
    assert.equal(lab.fleet.allocation.development, 2 * U);
    assert.equal(lab.fleet.allocation.research, U);
    assert.equal(automatic(lab), undefined);
    assert.match(lab.state.slices.products.operatingRules!.note, /reserve|ceiling/);
  }
});

test('service protection suspends and recovers trial intake without overwriting the signup cap', () => {
  const lab = start();
  lab.step(8);
  const productId = lab.offers()[0].id;
  lab.queue({ kind: 'set_offer_access', productId, trialLimit: 5, starter: null });
  lab.queue({ kind: 'set_operating_rules', rules: { ...rules, rent: false, release: false } });
  lab.queue({ kind: 'allocate_compute', serving: 0, development: 4 * U, research: 0 });
  lab.step();
  assert.equal(signupsOpen(lab.state, lab.offers()[0]), false);
  assert.equal(lab.offers()[0].trialLimit, 5);
  assert.equal(previewCommand(lab.state, {kind:'win_back', productId}).accepted, false);
  lab.queue({ kind: 'allocate_compute', serving: 4 * U, research: 0, development: 0 });
  lab.step();
  assert.equal(signupsOpen(lab.state, lab.offers()[0]), true);
  assert.equal(lab.offers()[0].trialLimit, 5);
});

test('outreach uses real exits, one paid campaign, capped trials and a four-week cooldown', () => {
  const lab = start(), productId = lab.offers()[0].id;
  const command = { kind: 'win_back', productId } as const;
  assert.equal(previewCommand(lab.state, command).accepted, false);
  lab.until(() => outreachPool(lab.state, productId) > 0, 18);
  const before = outreachPool(lab.state, productId);
  assert.equal(before, lab.state.slices.markets.movements![productId].lost);
  lab.queue({ kind: 'set_offer_access', productId, trialLimit: 4, starter: null });
  lab.queue(command);
  assert.equal(previewCommand(lab.state, command).accepted, false);
  lab.step();
  const { markets } = lab.state.slices, trials = markets.trials.filter(t => t.productId === productId && t.createdWeek === lab.week);
  const count = trials.filter(t => t.winBack).reduce((n,t) => n + t.count, 0);
  assert.ok(count > 0 && count <= Math.ceil(before / 2));
  assert.equal(count, markets.audience![productId].returned);
  assert.ok(trials.reduce((n,t) => n+t.count, 0) <= 4);
  const bill = productProfit(lab.state, lab.offers()[0])!;
  assert.equal(bill.outreach, 7500);
  assert.equal(bill.contribution, bill.gross - bill.credits - bill.serving - bill.staff - 7500);
  assert.ok(markets.cohorts.some(c => c.productId === productId && c.tenure));
  assert.equal(previewCommand(lab.state, command).accepted, false);
  const copy = deserializeState(serializeState(lab.state));
  assert.ok(copy.ok, copy.ok ? '' : copy.error);
  const invalid = structuredClone(lab.state);
  invalid.slices.markets.audience![productId].departures.casual = 1000000;
  assert.throws(() => assertWave2MarketState(invalid, CONTENT));
  lab.step();
  assert.equal(productProfit(lab.state, lab.offers()[0])!.outreach, 0);
  assert.equal(lab.state.slices.markets.trials.some(t => t.winBack), false);
});

test('a migration closes intake, locks the old terms and moves live accounts after notice', () => {
  const lab=start();
  const source=lab.offers()[0];
  lab.queue({kind:'deploy_product',name:'Next Chat',modelId:source.publicModelId!,priceCents:1100,allowance:100});
  lab.queue({kind:'set_cloud_capacity',cu:16*U});
  lab.queue({kind:'allocate_compute',serving:16*U,development:0,research:0});
  lab.until(()=>lab.offers().filter(p=>p.status==='active').length===2,8);
  const to=lab.offers().find(p=>p.id!==source.id)!;
  lab.step(3);
  lab.queue({kind:'schedule_transition',productId:source.id,to:to.id,weeks:4});
  lab.step();
  const active=lab.state.slices.products.offers[source.id];
  assert.equal(signupsOpen(lab.state,active),false);
  assert.equal(previewCommand(lab.state,{kind:'set_product_terms',productId:source.id,priceCents:1350,allowance:100}).accepted,false);
  const resume=deserializeState(serializeState(lab.state));
  assert.ok(resume.ok,resume.ok?'':resume.error);
  assert.ok(lab.state.slices.markets.cohorts.some(c=>c.productId===source.id));
  lab.step(3);
  const {products,markets}=lab.state.slices;
  assert.equal(products.offers[source.id].retiredWeek,lab.week,products.offers[source.id].transition?.hold);
  assert.ok(markets.cohorts.every(c=>c.productId!==source.id));
  assert.ok(markets.cohorts.some(c=>c.productId===to.id && c.id.startsWith('move-')));
  assert.ok(deserializeState(serializeState(lab.state)).ok);
});

test('a notice can be withdrawn or end subscriptions with the old product archived',()=>{
  const lab=start(), productId=lab.offers()[0].id;
  const order={kind:'schedule_transition',productId,to:null,weeks:4} as const;
  lab.queue(order); lab.step();
  lab.queue({...order,weeks:0}); lab.step();
  assert.ok(signupsOpen(lab.state,lab.offers()[0]));
  lab.step(2);
  lab.queue(order); lab.step(4);
  assert.equal(lab.offers()[0].retiredWeek,lab.week);
  assert.ok(lab.state.slices.markets.cohorts.every(c=>c.productId!==productId));
  assert.ok(deserializeState(serializeState(lab.state)).ok);
});

test('reports pay objectives on full quarters only and distribution is billed once',()=>{
  const lab=start();
  lab.autoCapacity=true;
  lab.queue({kind:'set_market_strategy',position:'affordability',goal:'service'});
  lab.until(()=>!!lab.state.slices.products.strategy?.history.some(r=>r.goal==='service'&&r.eligible),26);
  const policy=lab.state.slices.products.strategy!;
  const q=policy.history[0];
  assert.equal(q.to-q.from,12);
  assert.equal(q.earned,true,JSON.stringify(q));
  assert.equal(policy.rewardUntil,lab.week+13);
  lab.until(()=>lab.company.earnedRevenueCents>=10000000&&lab.cash>=3000000,140);
  lab.queue({kind:'fund_distribution'}); lab.step();
  assert.equal(lab.state.slices.products.strategy?.outreachUntil,lab.week+25);
  assert.equal(previewCommand(lab.state,{kind:'fund_distribution'}).accepted,false);
  assert.ok(lab.state.slices.company.ledger.some(f=>f.id.startsWith('distribution:')&&f.amountCents===2500000));
  assert.ok(deserializeState(serializeState(lab.state)).ok);
  const broken=structuredClone(lab.state);
  broken.slices.products.strategy!.history[0].serviceWeeks=15;
  assert.throws(()=>assertWave2MarketState(broken,CONTENT),/quarterly/);
});

test('an expensive candidate cannot fit and a live failed launch triggers a paid rollback',()=>{
  const s=structuredClone(initial), id='rival-atlas';
  const {markets,products,models}=s.slices;
  const offer=products.offers[id+'-product'], deployment=products.deployments[offer.deploymentId];
  const original=deployment.modelId;
  const candidate='oversize-model';
  models.versions[candidate]={...models.versions[original],id:candidate,residentMU:120*U};
  const fit=serviceFit(s,offer,candidate);
  assert.ok(!fit.fits && fit.memory<fit.requiredMU);
  // Inject a bad live rollout for the planning phase only.
  deployment.modelId=candidate;
  offer.publicModelId=candidate;
  products.lastUsage[offer.id].fulfillmentBps=0;
  markets.rivals[id].serviceReview={previous:original,candidate,start:s.week-1,paid:100,revenue:100000};
  s.queuedCommands=s.queuedCommands.filter(c=>c.companyId!==id);
  const next=planRivals(s,{week:s.week,phase:'plan',content:CONTENT,facts:[],resources:{requests:[],staffGrants:[],computeGrants:[]},random:{draw:()=>0}});
  const rollback=next.commands?.find(c=>c.companyId===id);
  assert.deepEqual(rollback?.payload,{kind:'upgrade_product',productId:offer.id,modelId:original});
  assert.equal(next.updates?.markets?.rivals[id].avoid?.modelId,candidate);
  assert.equal(deployment.modelId,candidate,'Recovery must pass through the normal command queue');
});

test('player discounts enter the quarter report and profitable rivals can counter once',()=>{
  const lab=start(), p=lab.offers()[0];
  lab.queue({kind:'set_product_terms',productId:p.id,priceCents:700,allowance:100});
  lab.step();
  const s=structuredClone(lab.state), id='rival-atlas';
  assert.equal(s.slices.products.offers[p.id].lastPriceCutWeek,s.week);
  assert.ok(s.slices.products.strategy?.current?.events.some(e=>e.includes('cut the price')));
  const rival=s.slices.markets.rivals[id], offer=s.slices.products.offers[id+'-product'];
  s.queuedCommands=s.queuedCommands.filter(c=>c.companyId!==id);
  rival.nextPlanWeek=s.week;
  rival.lastPriceWeek=0;
  const u=s.slices.products.lastUsage[offer.id];
  u.fulfillmentBps=10000;
  s.slices.company.companies[id].lastWeek.revenueCents=u.billedCents=3000000;
  const f=s.slices.compute.fleets[id];
  f.cloudCU=40*U; f.allocation={serving:30*U,research:3*U,development:7*U};
  const next=planRivals(s,{week:s.week,phase:'plan',content:CONTENT,facts:[],resources:{requests:[],staffGrants:[],computeGrants:[]},random:{draw:()=>0}});
  const response=next.commands?.find(c=>c.companyId===id)?.payload;
  assert.ok(response?.kind==='set_product_terms',JSON.stringify(response));
  assert.ok(response.priceCents<s.slices.products.contracts[offer.contractId].weeklyPriceCents);
  assert.equal(next.updates?.markets?.rivals[id].lastPriceWeek,s.week);
});

test('temporary evaluation capacity uses the normal queue and is returned on completion',()=>{
 const lab=start(),modelId=lab.state.slices.products.deployments[lab.offers()[0].deploymentId].modelId;
 lab.queue({kind:'allocate_compute',serving:2*U,development:0,research:2*U});
 lab.discover('R1');
 lab.queue({kind:'allocate_compute',serving:4*U,development:0,research:0});
 lab.queue({kind:'evaluate_model',modelId,suiteId:'expanded-capabilities-1'});
 lab.queue({kind:'set_operating_rules',rules:{...rules,evaluations:true}});
 lab.until(()=>!!lab.state.slices.products.operatingRules?.evaluationLoan,6);
 assert.equal(lab.fleet.allocation.development,0);
 const saved=deserializeState(serializeState(lab.state));assert.ok(saved.ok,saved.ok?'':saved.error);
 const continued=new NaturalBusinessCampaign(saved.state,'assisted');
 continued.step();
 assert.equal(continued.fleet.allocation.development,U);
 continued.until(s=>Object.values(s.slices.models.reports).some(r=>r.modelId===modelId&&r.suiteId==='expanded-capabilities-1'),25);
 continued.step();
 assert.equal(continued.fleet.allocation.development,0);
 assert.equal(continued.state.slices.products.operatingRules?.evaluationLoan,undefined);
});
