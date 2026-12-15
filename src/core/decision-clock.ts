import type { GameContent, GameState } from '../contracts/types';
import { CONTENT } from '../content/catalog';
import { REGIONS,TERRITORIES } from '../content/global-markets';
import { BUSINESS_BY_ID } from '../content/wave3-commerce';
import { ASSURANCE_BY_ID } from '../content/wave13-assurance';
import { getKnownWeeklyBaseCost } from './selectors';
import { getMarketOpportunityView } from '../modules/market-opportunities';
import { BANKRUPT_MESSAGE, isBankrupt } from './cash-crisis';
import { EXPANSION_DECISION_RULES } from './expansion-decision-rules';
import { RESEARCH_ERA_DECISION_RULES } from './research-era-decision-rules';
import { INDUSTRY_DECISION_RULES } from './industry-decision-rules';
import { WORLD_DECISION_RULES, worldLawStartGuard } from './world-decision-rules';
import { getStudioView } from './studio';
import { getStudioJourney } from './studio-journey';

import {weakestServiceBps} from '../modules/tier-rules';
export interface DecisionClockPolicy {
  mode?:'decision'|'project'|'quarter'|'managed';
  projectId?:string;
  cashReserveCents: number;
  maxWeeks: number;
  projects: boolean;
  research: boolean;
  deadlines: boolean;
  opportunities: boolean;
  service: boolean;
  incidents: boolean;
  world: boolean;
}
export const DEFAULT_DECISION_CLOCK_POLICY: DecisionClockPolicy = {
  cashReserveCents: 500_000, maxWeeks: 24,
  projects: true, research: true, deadlines: true, opportunities: true, service: true, incidents: true, world: true,
};
export interface DecisionStop { reason: string; target: string }

/** This guard uses known bills and queued cash, not speculative future revenue.
 * Metered work and completed installations can add cost, so the settled week is
 * checked again afterward. Pending bill increases count; savings wait until applied. */
export function decisionCashGuard(state: GameState, policy: DecisionClockPolicy, content: GameContent = CONTENT): DecisionStop | null {
  const company = state.slices.company.companies[state.playerCompanyId];
  const reserved = state.queuedCommands.filter(c => c.companyId === state.playerCompanyId).reduce((n, c) => n + (c.reservedCents ?? 0), 0);
  if (isBankrupt(company)) return { reason: BANKRUPT_MESSAGE, target: '#save' };
  if (company.arrearsCents) return { reason: 'Your company is in a cash crisis. Clear the unpaid bills, by cutting costs or borrowing, before running ahead.', target: '#business/loans' };
  if (company.cashCents - reserved - getKnownWeeklyBaseCost(state, content) < policy.cashReserveCents)
    return { reason: 'Queued spending and current or scheduled higher bills could cross your cash reserve. Pending savings count after they apply. Review the budget or adjust the decision-run reserve.', target: '#business' };
  return null;
}

type Work = { companyId: string; status: string; availableWeek?: number | null };
function newlyCompleted(before: Record<string, Work>, after: Record<string, Work>, owner: string, previousWeek: number, week: number, ignored = new Set<string>()): string | undefined {
  return Object.keys(after).find(id => {
    const next = after[id], previous = before[id];
    const available = next.status === 'complete' && (next.availableWeek ?? 0) <= week;
    const wasAvailable = previous?.status === 'complete' && (previous.availableWeek ?? 0) <= previousWeek;
    return next.companyId === owner && available && !wasAvailable && !ignored.has(id);
  });
}

export function decisionStartGuard(state: GameState, policy: DecisionClockPolicy, content: GameContent = CONTENT): DecisionStop | null {
  const cash = decisionCashGuard(state, policy, content);
  if (cash) return cash;
  const authority=managementLimit(state,policy);
  if(authority)return authority;
  const blocked = Object.values(state.slices.models.developmentPlans ?? {}).find(p => p.status === 'blocked');
  if (blocked) return { reason: `${blocked.name}: ${blocked.message}`, target: '#development-plans' };
  const due = policy.deadlines && deadlineEntries(state).find(p => p.week <= state.week + 1);
  if (due) return { reason: `${due.label} is due in Week ${due.week}. Review delivery, then use Next week when ready.`, target: due.target };
  return (policy.world ? worldLawStartGuard(state) : null) ?? (policy.projects ? idleOpeningDecision(state, content) : null);
}

function idleOpeningDecision(state: GameState, content: GameContent): DecisionStop | null {
  const owner = state.playerCompanyId;
  if (state.slices.company.companies[owner].earnedRevenueCents > 0
    || state.queuedCommands.some(command => command.companyId === owner)
    || Object.values(state.slices.company.staff).some(staff => staff.companyId === owner && staff.readyWeek > state.week)) return null;
  const studio = getStudioView(state, content);
  if (studio.projects.some(project => project.status === 'working' || project.queuePhase === 'ready')) return null;
  const journey = getStudioJourney(state, {}, studio.projects);
  const autoEvaluation = journey.candidateId ? state.slices.models.autoEvaluations?.[journey.candidateId] : undefined;
  if (journey.stage === 'evaluate' && autoEvaluation?.status === 'active' && !autoEvaluation.lastSkipReason
    && state.slices.compute.fleets[owner].allocation.development > 0) return null;
  if (!['ready', 'blocked', 'choose'].includes(journey.status)) return null;
  return { reason: `${journey.title}. Choose your next action before running ahead.`, target: journey.primary.action.kind === 'resources' ? '#capacity' : '#' + studio.nextAction.targetPanel };
}
function deadlineEntries(state: GameState): Array<{ id: string; week: number; label: string; target: string; incident?: true }> {
  const plans = Object.values(state.slices.models.developmentPlans ?? {}).filter(p => p.companyId === state.playerCompanyId && !['review', 'cancelled'].includes(p.status));
  const chosenWindows = new Set(Object.values(state.slices.campaign.systemsBriefs ?? {}).map(order => order.terms.windowIndex));
  return [
    ...plans.map(p => ({ id: p.id, week: p.deadlineWeek, label: p.name, target: '#development-plans' })),
    ...plans.flatMap(plan => {
      const objective = plan.objective;
      // Keep immutable expired goals inspectable without trapping the clock on
      // an acceptance window that no next-week command can still meet.
      return objective?.kind === 'renewable-brief' && objective.terms.acceptUntilWeek > state.week && !chosenWindows.has(objective.terms.windowIndex)
        ? [{ id: plan.id + ':offer', week: objective.terms.acceptUntilWeek, label: `${plan.name}: ${objective.terms.client} offer acceptance`, target: '#development-plans' }] : [];
    }),
    ...Object.values(state.slices.campaign.customerBriefs ?? {}).filter(p => p.status === 'active').map(p => ({ id: p.id, week: p.deadlineWeek, label: 'Customer commission', target: '#customer-briefs' })),
    ...Object.values(state.slices.campaign.systemsBriefs ?? {}).filter(p => p.status === 'active').map(p => ({ id: p.id, week: p.deadlineWeek, label: p.terms.client, target: '#customer-briefs' })),
    ...Object.values(state.slices.fleet.incidents).filter(item => item.companyId === state.playerCompanyId && item.status === 'open'
      && item.respondByWeek > state.week).map(item => ({ id: item.id, week: item.respondByWeek, label: 'An incident response', target: '#public-trust/' + encodeURIComponent(item.id), incident: true as const })),
  ];
}

export function decisionRunPreview(state: GameState, policy: DecisionClockPolicy): string {
  const deadlines = deadlineEntries(state).filter(p => p.week >= state.week).sort((a, b) => a.week - b.week);
  const until = policy.deadlines && deadlines.length ? Math.min(state.week + policy.maxWeeks, Math.max(state.week, deadlines[0].week - 1)) : state.week + policy.maxWeeks;
  return `Runs at your selected speed, for up to ${Math.max(0, until - state.week)} weeks. Stops when an enabled decision needs attention. Weekly bills and work continue normally.`;
}

/* Next decision stop rules.
 *
 * `nextDecisionStop` asks each rule in order and returns the first stop. A rule
 * is data: an id, an order, the policy switch that enables it, and a pure check
 * of one committed week (`state` is the week just settled, `context.before` the
 * week before it). Rules observe committed engine transitions only. They never
 * skip work, issue a command, invent evidence, or simulate a different outcome
 * from Next week.
 *
 * A system adds rules by exporting its own `readonly DecisionStopRule[]` and
 * listing it in `DECISION_STOP_RULES` below. The registry is assembled once, at
 * module load, from static arrays, so the order is fixed and visible in one
 * place. Use an order between the neighbours the new rule must follow and
 * precede; the duration limit is always last. */

/** The policy switches a rule can belong to; `always` rules cannot be turned off. */
export type DecisionStopPolicyKey = 'projects' | 'research' | 'deadlines' | 'opportunities' | 'service' | 'incidents' | 'world';
export interface DecisionStopContext {
  /** The state before the committed week. */
  before: GameState;
  /** The week the decision run started, for duration limits. */
  startedWeek: number;
}
export interface DecisionStopRule {
  id: string;
  /** Lower runs first. Orders are unique across the registry. */
  order: number;
  policy: DecisionStopPolicyKey | 'always';
  check: (state: GameState, content: GameContent, policy: DecisionClockPolicy, context: DecisionStopContext) => DecisionStop | null;
}

const playerCompany = (state: GameState) => state.slices.company.companies[state.playerCompanyId];

// A delegated plan owns its intermediate handoffs. Its completion or blocked
// state is the decision; stopping at every internal job defeats delegation.
function delegatedJobs(state: GameState): Set<string> {
  return new Set(Object.values(state.slices.models.developmentPlans ?? {}).filter(p => p.status === 'running')
    .flatMap(p => p.steps.flatMap(s => ['preparation-', 'training-', 'evaluation-'].map(prefix => prefix + s.commandId))));
}

function projectStage(id: string, order: number, label: string, target: string, jobs: (state: GameState) => Record<string, Work>): DecisionStopRule {
  return { id, order, policy: 'projects', check: (state, _content, _policy, { before }) =>
    newlyCompleted(jobs(before), jobs(state), state.playerCompanyId, before.week, state.week, delegatedJobs(state))
      ? { reason: label + ' Review the result and choose the next step.', target } : null };
}

/** The rules that shipped before the registry, in their original order. */
export const CORE_DECISION_STOP_RULES: readonly DecisionStopRule[] = [
  { id: 'bankrupt', order: 100, policy: 'always', check: state => isBankrupt(playerCompany(state)) ? { reason: BANKRUPT_MESSAGE, target: '#save' } : null },
  { id: 'cash-crisis', order: 200, policy: 'always', check: state => {
    const company = playerCompany(state);
    return company.arrearsCents ? { reason: `Cash crisis: bills are unpaid. You have until the end of Week ${company.crisis?.deadlineWeek ?? state.week} to clear them.`, target: '#business/loans' } : null;
  } },
  { id: 'cash-reserve', order: 300, policy: 'always', check: (state, _content, policy) => playerCompany(state).cashCents < policy.cashReserveCents
    ? { reason: 'Cash reached your decision-run reserve. Review company spending.', target: '#business' } : null },
  { id: 'development-plan', order: 400, policy: 'always', check: (state, _content, _policy, { before }) => {
    const plan = Object.values(state.slices.models.developmentPlans ?? {}).find(p => ['review', 'blocked'].includes(p.status) && before.slices.models.developmentPlans?.[p.id]?.status !== p.status);
    return plan ? { reason: `${plan.name}: ${plan.message}`, target: '#development-plans' } : null;
  } },
  { id: 'systems-brief-finished', order: 500, policy: 'always', check: (state, _content, _policy, { before }) => {
    const brief = Object.values(state.slices.campaign.systemsBriefs ?? {}).find(p => p.status !== 'active' && before.slices.campaign.systemsBriefs?.[p.id]?.status === 'active');
    return brief ? { reason: `${brief.terms.client}: ${brief.feedback}`, target: '#customer-briefs' } : null;
  } },
  { id: 'customer-brief-finished', order: 600, policy: 'always', check: (state, _content, _policy, { before }) => {
    const brief = Object.values(state.slices.campaign.customerBriefs ?? {}).find(p => p.status !== 'active' && before.slices.campaign.customerBriefs?.[p.id]?.status === 'active');
    return brief ? { reason: brief.feedback, target: '#customer-briefs' } : null;
  } },
  { id: 'research-experiment', order: 700, policy: 'research', check: (state, _content, _policy, { before }) => {
    const experiment = newlyCompleted(before.slices.campaign.progression?.experiments ?? {}, state.slices.campaign.progression?.experiments ?? {}, state.playerCompanyId, before.week, state.week);
    return experiment ? { reason: 'A research experiment finished. Review its exact-model evidence and the next program stage.', target: '#research-experiment/' + encodeURIComponent(experiment) } : null;
  } },
  { id: 'architecture-research', order: 800, policy: 'research', check: (state, _content, _policy, { before }) =>
    newlyCompleted(before.slices.research.modelResearch ?? {}, state.slices.research.modelResearch ?? {}, state.playerCompanyId, before.week, state.week)
      ? { reason: 'Architecture research is ready to use. Review the new design options before continuing.', target: '#architecture-research' } : null },
  { id: 'discovery', order: 900, policy: 'research', check: (state, _content, _policy, { before }) =>
    newlyCompleted(before.slices.research.projects, state.slices.research.projects, state.playerCompanyId, before.week, state.week)
      ? { reason: 'Research is ready to use. Review the new design options before continuing.', target: '#research' } : null },
  projectStage('data-preparation', 1000, 'Data preparation finished.', '#data', state => state.slices.data.preparationJobs),
  projectStage('training-run', 1100, 'A model training run finished.', '#models', state => state.slices.models.trainingRuns),
  projectStage('evaluation-run', 1200, 'A model evaluation finished.', '#models', state => state.slices.models.evaluationRuns),
  { id: 'deadline', order: 1300, policy: 'deadlines', check: (state, _content, _policy, { before }) => {
    const deadline = deadlineEntries(state).find(p => !p.incident && p.week > before.week && p.week <= state.week + 1);
    for(const r of REGIONS){
      const b=state.slices.products.expansion?.markets[r]?.buyer;
      if(b?.owner===state.playerCompanyId&&b.through===state.week)
        return {reason:TERRITORIES[r].buyer+' finishes service this week. Bid for the next term before advancing.',target:'#global-markets/'+r};
    }
    const renewal = Object.values(state.slices.products.commercialContracts).find(c => c.companyId === state.playerCompanyId
      && c.status === 'active' && !c.autoRenew && !c.proposal && c.termEndsWeek === state.week + 4);
    if (!deadline && renewal) return { reason: BUSINESS_BY_ID[renewal.customerId].name + ' ends in four weeks. Review renewal terms or let the contract expire.', target: '#business-commitments' };
    return deadline ? { reason: `${deadline.label} is due in Week ${deadline.week}. Review delivery before advancing.`, target: deadline.target } : null;
  } },
  { id: 'product-service', order: 1400, policy: 'service', check: (state, _content, _policy, { before }) => {
    for (const u of Object.values(state.slices.products.lastUsage)) {
      if (u.week !== state.week || !u.plans || state.slices.products.offers[u.productId]?.companyId !== state.playerCompanyId) continue;
      for (const id of ['starter', 'pro'] as const) {
        const tier = u.plans[id], previous = before.slices.products.lastUsage[u.productId]?.plans?.[id];
        if (tier.accounts && tier.fulfillmentBps < 9500 && (!previous?.accounts || previous.fulfillmentBps >= 9500)) {
          const name = state.slices.products.offers[u.productId].name;
          return { reason: `${name} ${id === 'starter' ? 'Starter' : 'Pro'} delivered ${Math.floor(tier.fulfillmentBps / 100)}% of included requests. Review capacity and plan limits.`, target: '#capacity-forecast' };
        }
      }
    }
    const service = Object.values(state.slices.products.lastUsage).find(u => u.week === state.week && !u.plans && u.paidAccounts > 0 && u.fulfillmentBps < 9500
      && state.slices.products.offers[u.productId]?.companyId === state.playerCompanyId
      && (before.slices.products.lastUsage[u.productId]?.fulfillmentBps ?? 10000) >= 9500);
    return service ? { reason: `${state.slices.products.offers[service.productId].name} delivered less than 95% of paid demand. Review capacity.`, target: '#capacity-forecast' } : null;
  } },
  { id: 'business-service', order: 1500, policy: 'service', check: (state, _content, _policy, { before }) => {
    for(const r of REGIONS){
      const current=state.slices.products.expansion?.markets[r]?.desks[state.playerCompanyId];
      const previous=before.slices.products.expansion?.markets[r]?.desks[state.playerCompanyId];
      if(current?.active&&current.quote<95&&(previous?.quote??100)>=95)
        return {reason:'Regional service fell to '+current.quote+'% in '+r.replaceAll('-',' ')+'.',target:'#global-markets/'+r};
    }
    const followOn = state.slices.campaign.pilotFollowOn, delivery = followOn?.deliveries.at(-1);
    if (delivery?.week === state.week && delivery.paidCents === 0 && before.slices.campaign.pilotFollowOn?.deliveries.at(-1)?.paidCents !== 0)
      return { reason: 'Alder & Finch missed its weekly service commitment. Review the signed model and serving capacity.', target: '#customer-briefs' };
    const business = Object.values(state.slices.products.commercialContracts).find(contract => contract.companyId === state.playerCompanyId
      && contract.lastUsage?.week === state.week && contract.lastUsage.grossCents > 0 && contract.lastUsage.serviceBps < 9500
      && (before.slices.products.commercialContracts[contract.id]?.lastUsage?.serviceBps ?? 10000) >= 9500);
    return business ? { reason: `${BUSINESS_BY_ID[business.customerId].name} ${business.contractKind === 'customer-hosted' ? 'support' : 'private service'} fell below 95%. Review the customer commitment, staffing and capacity.`, target: '#business-commitments' } : null;
  } },
  { id: 'assured-service', order: 1600, policy: 'service', check: (state, _content, _policy, { before }) => {
    const assured = Object.values(state.slices.products.assuranceContracts ?? {}).find(contract => contract.companyId === state.playerCompanyId
      && contract.lastUsage?.week === state.week && contract.lastUsage.grossCents > 0 && contract.lastUsage.serviceBps < 9500
      && (before.slices.products.assuranceContracts?.[contract.id]?.lastUsage?.serviceBps ?? 10000) >= 9500);
    return assured ? { reason: `${ASSURANCE_BY_ID[assured.buyerId].name} assured API service fell below 95%. Review its support, qualification and reserved capacity.`, target: '#developer-api' } : null;
  } },
  { id: 'achievement', order: 1700, policy: 'opportunities', check: (state, _content, _policy, { before }) => {
    const progression = state.slices.campaign.progression;
    const achievement = progression && (Object.entries(progression.chapters).some(([id, track]) => track?.achievement
      && !before.slices.campaign.progression?.chapters[id as keyof typeof progression.chapters]?.achievement)
      || Object.keys(progression.ambitions).some(id => !before.slices.campaign.progression?.ambitions[id as keyof typeof progression.ambitions]));
    return achievement ? { reason: 'Your company earned a chapter or ambition. Review its lasting benefits and choose the next direction.', target: '#campaign' } : null;
  } },
  { id: 'market-opportunity', order: 1800, policy: 'opportunities', check: (state, _content, _policy, { before }) => {
    const oldWindow = getMarketOpportunityView(before), nextWindow = getMarketOpportunityView(state);
    return (nextWindow.active && nextWindow.active.instanceId !== oldWindow.active?.instanceId)
      || (nextWindow.upcoming && nextWindow.upcoming.instanceId !== oldWindow.upcoming?.instanceId)
      ? { reason: describeWindow(nextWindow.active ?? nextWindow.upcoming!), target: '#market' } : null;
  } },
  { id: 'commission-window', order: 1900, policy: 'opportunities', check: state => state.week % 12 === 0 && playerCompany(state).earnedRevenueCents > 0
    ? { reason: 'The next customer commission window is ready to plan. Review the new offers.', target: '#customer-briefs' } : null },
  { id: 'run-duration', order: 10_000, policy: 'always', check: (state, _content, policy, { startedWeek }) => state.week - startedWeek >= policy.maxWeeks
    ? { reason: `Completed ${policy.maxWeeks} weeks without another selected stop. Review the company before continuing.`, target: '#lab-projects' } : null },
];

/** Joins per-system rule lists into one ordered registry. Duplicate ids or
 * orders are programming errors, so they fail at module load. */
export function assembleDecisionStopRules(...groups: readonly (readonly DecisionStopRule[])[]): readonly DecisionStopRule[] {
  const rules = groups.flat();
  for (const [index, rule] of rules.entries()) {
    const clash = rules.findIndex(other => other.id === rule.id || other.order === rule.order);
    if (clash !== index) throw new Error(`Decision stop rule ${rule.id} repeats the id or order of ${rules[clash].id}.`);
  }
  return Object.freeze([...rules].sort((a, b) => a.order - b.order));
}

/** Every stop rule, in evaluation order. Add a system's rules here as another argument. */
export const DECISION_STOP_RULES: readonly DecisionStopRule[] = assembleDecisionStopRules(CORE_DECISION_STOP_RULES, EXPANSION_DECISION_RULES, RESEARCH_ERA_DECISION_RULES, INDUSTRY_DECISION_RULES, WORLD_DECISION_RULES);

/** A delegated plan keeps its identity while work moves between the individual
 * data, training and evaluation jobs, including the week before the first job. */
export function decisionProjects(state:GameState, content:GameContent=CONTENT){
  const id=state.playerCompanyId;
  const plans=Object.values(state.slices.models.developmentPlans??{})
    .filter(p=>p.companyId===id && p.status==='running')
    .map(p=>({id:p.id,title:p.name+' · Entire plan'}));
  for(const c of state.queuedCommands){
    if(c.companyId===id && c.payload.kind==='start_development_plan')
      plans.push({id:'development-'+c.id,title:c.payload.name+' · Entire plan'});
  }
  return [...plans,...getStudioView(state,content).projects.filter(p=>p.status!=='complete'&&!p.cancelledWeek&&p.queuePhase!=='paused')];
}

/** Observe committed engine transitions only. This never skips work, issues a
 * command, invents evidence, or simulates a different outcome from Next week. */
export function nextDecisionStop(before: GameState, after: GameState, policy: DecisionClockPolicy, startedWeek: number,
  content: GameContent = CONTENT, rules: readonly DecisionStopRule[] = DECISION_STOP_RULES): DecisionStop | null {
  const context: DecisionStopContext = { before, startedWeek };
  const targeted=policy.mode && policy.mode!=='decision';
  const limit=managementLimit(after,policy);
  if(limit)return limit;
  for (const rule of rules) {
    if (targeted && ['opportunities','projects','research'].includes(rule.policy)) continue;
    if (rule.policy !== 'always' && !policy[rule.policy]) continue;
    if (targeted && rule.id==='run-duration') continue;
    const stop = rule.check(after, content, policy, context);
    if (stop) return stop;
  }
  if(policy.mode==='quarter' && after.week%13===0){
    const q=after.slices.products.strategy?.history[0];
    return {reason:'Quarter closed in Week '+after.week+(q?' · '+q.paid+' subscribers · '+(q.earned?'objective met':'review progress'):'')+'.',target:'#business/strategy'};
  }
  if(policy.mode==='project' && policy.projectId?.startsWith('development-')){
    const plan=after.slices.models.developmentPlans?.[policy.projectId];
    if(plan?.status!=='running')return {
      reason:plan?plan.name+' · '+plan.message:'The delegated plan could not start. Review its order and limits.',
      target:'#development-plans'
    };
  } else if(policy.mode==='project'){
    const job=getStudioView(after,content).projects.find(p=>p.id===policy.projectId);
    if(!job||job.status==='complete'||job.status==='blocked'||job.status==='waiting')
      return {reason:job?job.title+' · '+job.status+'. '+(job.bottleneck||job.detail):'Selected project has left the active queue.',target:'#lab-projects'};
  }
  if (targeted) {
    const duration=rules.find(rule=>rule.id==='run-duration');
    if (duration) return duration.check(after,content,policy,context);
  }
  return null;
}

function describeWindow(w:NonNullable<ReturnType<typeof getMarketOpportunityView>['active']>){
  return w.name+' · Weeks '+w.startsWeek+'–'+w.endsWeek+' · '+Math.round(w.demandMultiplierBps/100-100)+'% more shopping demand. Review capacity.';
}
function managementLimit(s:GameState,p:DecisionClockPolicy):DecisionStop|null{
  if(!p.mode || p.mode==='decision')return null;
  const rules=s.slices.products.operatingRules;
  if(p.mode==='managed' && !rules)return {reason:'Set capacity rules and a cash reserve before starting managed operation.',target:'#capacity'};
  if(rules && /ceiling reached|rental ceiling|reserve protects|cash reserve protected/i.test(rules.note))return {reason:rules.note,target:'#capacity'};
  const floor=rules?.serviceFloor??95;
  for (const u of Object.values(s.slices.products.lastUsage)){
    const o=s.slices.products.offers[u.productId];
    if(o?.companyId===s.playerCompanyId && o.status==='active' && u.week===s.week && u.paidAccounts && weakestServiceBps(u)<floor*100)
      return {reason:o.name+' fell below '+floor+'% paid service. Review capacity before continuing.',target:'#capacity'};
  }
  return null;
}
export function runPolicy(s:GameState,p:DecisionClockPolicy):DecisionClockPolicy{
  if(!p.mode||p.mode==='decision')return p;
  return {...p,service:true,deadlines:true,incidents:true,world:true,
    cashReserveCents:Math.max(p.cashReserveCents,s.slices.products.operatingRules?.reserveCents??0),
    maxWeeks:p.mode==='quarter'?13-s.week%13:p.maxWeeks};
}
