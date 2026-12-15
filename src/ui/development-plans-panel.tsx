'use client';

import {CompanyRequest} from './headquarters';
import { useContext, useEffect, useId, useMemo, useState, type ReactNode } from 'react';
import { Check, ClipboardCheck, Database, FlaskConical, Play } from 'lucide-react';
import type { CapabilityDomain, CommandPayload, EvaluationSuiteId, GameState, TrainingProfile } from '../contracts/types';
import type { DevelopmentPlan, DevelopmentPlanArchive, DevelopmentPlanSpec, DevelopmentTrainingOrder } from '../contracts/development-plans';
import { CONTENT } from '../content/catalog';
import { EVALUATION_SUITES, TRAINING_PROFILES, TRAINING_RECIPES } from '../content/wave2-lab';
import { developmentFeeSpent, developmentPreviewState, developmentQuote, developmentFeasibility, developmentLeadOptions, developmentLeadName, developmentCapacityShare, unfinishedDevelopmentPlans, pinDevelopmentGoal } from '../modules/development-plans';
import { developmentObjectiveChallenge } from '../contracts/development-objectives';
import { DEVELOPMENT_ACTIVE_LIMIT } from '../contracts/development-plans';
import { DevelopmentProjectResult } from './development-project-result';
import { getModelDesignForBase, getModelDesignForecast, getAISystemForecastModel, withCurrentStudioTrainingOrder } from '../modules/model-design';
import { withCurrentStudioTrainingDesign } from '../modules/studio-architecture';
import { packetOwnedBy } from '../modules/lab-planner';
import { selectedTrainingPacketIds } from '../modules/dataset-availability';
import { archivedModelReason, modelAvailableForNewWork } from '../modules/model-library';
import { hasResearch } from '../modules/research';
import { formatMoney } from '../core/math';
import { ActionControl, Metric, Metrics, parseFixed, Section } from './components';
import { aiSystemChoiceSummary, aiSystemName } from './ai-system-designer';
import { ModelDesigner } from './model-designer';
import { useStudioDevelopmentSelection, useStudioTaskActions } from './studio-interaction-context';
import { isBlockedDevelopmentPlan } from './development-plan-counts';
import type { DevelopmentPlanFilter } from './development-plan-counts';
import { buildDevelopmentTrainingOrder } from './development-plan-draft';
import { customizationOptionName, foundationTrainingReference, inheritModelDesignDraft } from './model-design-draft';
import { ModelBlueprintTools } from './model-blueprint-tools';
import { useModelWorkspace } from './model-workspace-context';
import type { DelegatedTrainingDraft, DevelopmentProjectDraft, ModelBlueprint } from '../persistence/model-workspace';
import {applyModelDesignPurpose,MODEL_DESIGN_PURPOSES} from './model-design-draft';
import { DevelopmentWorkspaceHeader, DevelopmentGoalSummary } from './development-workspace';
import { recommendedDesignEvaluation } from '../core/model-evaluation-goal';
import { isCapabilitySuite } from '../modules/evaluation-classification';
import { TrainingSelectViews, TrainingTaskViews } from './training-task-views';
import { TrainingDatasetChoices } from './training-dataset-choices';
import { WorkspacePager, WorkspaceTabs } from './workspace-views';

const STAGES = [{ id: 'prepare', label: 'Prepare data', Icon: Database }, { id: 'train', label: 'Train model', Icon: FlaskConical }, { id: 'evaluate', label: 'Evaluate', Icon: ClipboardCheck }, { id: 'challenge', label: 'Paid challenge', Icon: ClipboardCheck }, { id: 'review', label: 'Your decision', Icon: Check }] as const;
interface Props { game: GameState; canAct: boolean; onQueue: (payload: CommandPayload) => void; onRun?: () => void; paused?: boolean; decisionRunActive?: boolean; blockedPlanIds?: ReadonlySet<string>; renderStages?: (plan: DevelopmentPlan) => ReactNode }

export function DevelopmentPlanLimitEditor({ plan, game, canAct, onQueue }: Props & { plan: DevelopmentPlan }) {
  const [budget, setBudget] = useState(String(plan.feeBudgetCents / 100));
  const [reserve, setReserve] = useState(String(plan.cashReserveCents / 100));
  const [deadline, setDeadline] = useState(String(plan.deadlineWeek));
  
  const [leadStaffId, setLeadStaffId] = useState(plan.leadStaffId ?? 'founder');
  const [capacityShareBps, setCapacityShareBps] = useState(developmentCapacityShare(plan));
  const feeBudgetCents = parseFixed(budget, 2), cashReserveCents = parseFixed(reserve, 2), deadlineWeek = Number(deadline);
  const revised: CommandPayload | null = feeBudgetCents !== null && cashReserveCents !== null && Number.isSafeInteger(deadlineWeek)
    ? { kind: 'revise_development_plan', planId: plan.id, feeBudgetCents, cashReserveCents, deadlineWeek, resume: false, ...({ leadStaffId, capacityShareBps }) } : null;
  return <div className="development-limit-editor"><div className="form-grid"><label>Project-fee budget ($)<input inputMode="decimal" value={budget} disabled={!canAct} onChange={e => setBudget(e.target.value)} /></label><label>Cash reserve ($)<input inputMode="decimal" value={reserve} disabled={!canAct} onChange={e => setReserve(e.target.value)} /></label><label>Deadline week<input type="number" min={Math.min(plan.deadlineWeek, game.week + 2)} max={game.week + 520} value={deadline} disabled={!canAct} onChange={e => setDeadline(e.target.value)} /></label></div>{<ProjectResponsibility game={game} canAct={canAct} leadStaffId={leadStaffId} capacityShareBps={capacityShareBps} onLead={setLeadStaffId} onShare={setCapacityShareBps} />}<p className="small-note">{plan.status === 'running' ? 'Saving limits keeps this plan running.' : 'Saving limits keeps this plan stopped. Resume it separately when you are ready.'}</p><ActionControl game={game} payload={revised} label="Save limits" canAct={canAct} onQueue={onQueue} /></div>;
}

function PlanCard({ plan, game, canAct, onQueue, onRun, paused, decisionRunActive, renderStages }: Props & { plan: DevelopmentPlan }) {
  const finished = plan.status === 'review' || plan.status === 'cancelled';
  const stages = STAGES.filter(item => item.id !== 'challenge' || !!developmentObjectiveChallenge(plan.objective));
  const stage = stages.findIndex(item => item.id === plan.stage);
  const report = plan.reportId ? game.slices.models.reports[plan.reportId] : null;
  const savedDesign = plan.training.modelDesign;
  return <article className={'development-plan-card status-' + plan.status} aria-label={plan.name}>
    <header><div><span className="strategy-eyebrow">DEVELOPMENT PLAN · {plan.status === 'review' ? 'READY FOR YOUR DECISION' : plan.status.toUpperCase()}</span><h3>{plan.name}</h3></div><span className="development-deadline">Week {plan.deadlineWeek}<small>deadline</small></span></header>
    <p className={plan.status === 'blocked' ? 'callout warning' : 'development-plan-message'} role={plan.status === 'blocked' ? 'status' : undefined}>{plan.message}</p>
    {!finished && <div className="strategy-actions development-plan-main-actions">
      {plan.status === 'running' && onRun && !renderStages && <button type="button" className="primary-action" onClick={onRun} disabled={!canAct || paused === false}><Play size={15} />{decisionRunActive ? 'Running until a decision' : paused === false ? 'Continuous play is running' : 'Run until a decision'}</button>}
      <ActionControl game={game} payload={{ kind: 'set_development_plan_paused', planId: plan.id, paused: plan.status === 'running' }} label={plan.status === 'running' ? 'Pause plan' : 'Resume plan'} canAct={canAct} onQueue={onQueue} compact />
      <ActionControl game={game} payload={{ kind: 'cancel_development_plan', planId: plan.id }} label="Stop plan · keep outputs" canAct={canAct} onQueue={onQueue} compact />
    </div>}
    <TrainingTaskViews label={'Project views for ' + plan.name} items={[
      { id: 'overview', label: 'Overview', content: <>
    {savedDesign && !report && <p className="small-note"><strong>Saved model design: {savedDesign.name}.</strong>{' '}{savedDesign.parameterMillions / 1000}B parameters · {savedDesign.sparsityBps / 100}% sparse{savedDesign.system && <> · {aiSystemName(savedDesign.system)} · {aiSystemChoiceSummary(savedDesign.system)}</>}
      {savedDesign.customization && <> · {customizationOptionName('attention', savedDesign.customization.attention)} · {customizationOptionName('contextWindow', savedDesign.customization.contextWindow)} · {customizationOptionName('precision', savedDesign.customization.precision)} · {customizationOptionName('objective', savedDesign.customization.objective)} · {customizationOptionName('behavior', savedDesign.customization.behavior)}</>}.</p>}
    <Metrics><Metric label="Project fees">{formatMoney(developmentFeeSpent(game, plan))}<small> of {formatMoney(plan.feeBudgetCents)}</small></Metric><Metric label="Cash reserve">{formatMoney(plan.cashReserveCents)}</Metric><Metric label="Test">{EVALUATION_SUITES.find(s => s.id === plan.suiteId)?.name ?? plan.suiteId}</Metric></Metrics>
    <p className="small-note"><strong>Responsible: {developmentLeadName(game, plan)}</strong> · {developmentCapacityShare(plan) / 100}% of each available development resource. Shared lab capacity remains authoritative.</p>
    <p className="small-note">The fee limit covers preparation and training setup. Rent, salaries and metered compute continue separately. Cash-reserve checks include known weekly base costs; market revenue and variable costs can change.</p>
      </> },
      { id: 'work', label: 'Work & target', content: <>
        <ol className="development-stages" aria-label="Development stages">{stages.map((item, index) => <li key={item.id} className={index < stage || plan.status === 'review' ? 'is-complete' : index === stage ? 'is-current' : ''} aria-current={index === stage ? 'step' : undefined}><item.Icon size={17} /><span>{item.label}</span></li>)}</ol>
        {plan.objective && <DevelopmentGoalSummary game={game} goal={plan.objective} compact />}{renderStages?.(plan)}
      </> },
      ...(!finished ? [{ id: 'limits', label: 'Edit limits', content: <DevelopmentPlanLimitEditor key={[plan.id, plan.feeBudgetCents, plan.cashReserveCents, plan.deadlineWeek, plan.leadStaffId, plan.capacityShareBps].join(':')} plan={plan} game={game} canAct={canAct} onQueue={onQueue} /> }] : []),
      ...(report ? [{ id: 'output', label: 'Saved result', content: <DevelopmentProjectResult plan={plan} game={game} canAct={canAct} onQueue={onQueue} /> }] : []),
    ]} />
  </article>;
}

// The counts live in a small module so the Studio shell can show them without
// loading this panel's code; they are re-exported here for existing callers.
export { developmentPlanCounts } from './development-plan-counts';
export type { DevelopmentPlanFilter } from './development-plan-counts';

function DevelopmentPlanArchiveHistory({ game, archive }: { game: GameState; archive: DevelopmentPlanArchive[] }) {
  const actions = useStudioTaskActions();
  const [page, setPage] = useState(0);
  if (!archive.length) return null;
  const current = Math.min(page, Math.max(0, Math.ceil(archive.length / 4) - 1));
  return <section className="development-archive" aria-label="Archived project history"><h3>Archived project history{archive.length > 1 ? ` · ${archive.length}` : ''}</h3><p className="small-note">Paid models, reports and work receipts remain available.</p><ol>{archive.slice(current * 4, (current + 1) * 4).map(item => {
    const report = [item.challengeReportId, item.reportId].map(id => id ? game.slices.models.reports[id] : undefined)
      .find(candidate => candidate && candidate.companyId === game.playerCompanyId && candidate.modelId === item.modelId);
    const model = item.modelId ? game.slices.models.versions[item.modelId] : undefined;
    return <li key={item.id}><strong>{item.name}</strong> · Week {item.createdWeek}–{item.endedWeek} · {item.status === 'review' ? 'Completed' : 'Stopped'} · {formatMoney(item.feeSpentCents)} in fees{' '}
      {report && actions?.reviewReport ? <button type="button" className="training-text-action" onClick={() => actions.reviewReport?.(report.id)}>{report.id === item.challengeReportId ? 'Review saved challenge report' : 'Review saved evaluation'}</button>
        : model?.companyId === game.playerCompanyId && actions ? <button type="button" className="training-text-action" onClick={() => actions.evaluateModel(model.id)}>Review saved model</button>
        : (item.reportId || item.modelId) && <a href="#models">Review models and reports</a>}
    </li>;
  })}</ol><WorkspacePager label="Archived projects" page={current} count={archive.length} size={4} onChange={setPage} /></section>;
}

/** The Work queue owns project status; this list deliberately contains no builder. */
export function DevelopmentPlanList({ filter, ...props }: Props & { filter?: DevelopmentPlanFilter }) {
  const { game } = props;
  const [selectedIds, setSelectedIds] = useState<Record<string, string>>({});
  const [pages, setPages] = useState<Record<string, number>>({});
  const [visited, setVisited] = useState<string[]>([]);
  const plans = Object.values(game.slices.models.developmentPlans ?? {}).filter(plan => plan.companyId === game.playerCompanyId)
    .sort((a, b) => (b.completedWeek ?? b.decisionWeek ?? b.createdWeek) - (a.completedWeek ?? a.decisionWeek ?? a.createdWeek) || a.id.localeCompare(b.id));
  const queued = !filter || filter === 'active' ? game.queuedCommands.filter(command => command.companyId === game.playerCompanyId && command.payload.kind === 'start_development_plan') : [];
  const visible = plans.filter(plan => !filter || (filter === 'active' ? plan.status !== 'review' && plan.status !== 'cancelled'
    : filter === 'blocked' ? isBlockedDevelopmentPlan(plan, props.blockedPlanIds) : plan.status === 'review' || plan.status === 'cancelled'));
  const archive = !filter || filter === 'complete' ? Object.values(game.slices.models.developmentPlanArchive ?? {}).filter(plan => plan.companyId === game.playerCompanyId)
    .sort((a, b) => b.endedWeek - a.endedWeek || a.id.localeCompare(b.id)) : [];
  const entries = [
    ...queued.flatMap(command => command.payload.kind === 'start_development_plan' ? [{ id: 'queued:' + command.id, name: command.payload.name, detail: 'Scheduled · Week ' + command.issuedForWeek }] : []),
    ...visible.map(plan => ({ id: 'plan:' + plan.id, name: plan.name, detail: plan.status === 'review' ? 'Ready for your decision' : plan.status === 'cancelled' ? 'Stopped' : plan.status === 'blocked' ? 'Needs attention' : plan.status })),
    ...archive.map(plan => ({ id: 'archive:' + plan.id, name: plan.name, detail: (plan.status === 'review' ? 'Completed' : 'Stopped') + ' · Week ' + plan.endedWeek })),
  ];
  const key = filter ?? 'all', prev = selectedIds[key];
  const follow = prev?.replace(/^queued:/,'plan:development-').replace(/^plan:/,filter==='complete'?'archive:':'plan:');
  const selectedId = entries.find(row=>row.id===prev || row.id===follow)?.id ?? entries[0]?.id;
  if (prev !== selectedId && selectedId) setSelectedIds(previous => ({ ...previous, [key]: selectedId }));
  const selected = entries.find(item => item.id === selectedId);
  const selectedPlan = selected && plans.find(plan => 'plan:' + plan.id === selected.id);
  if (selectedPlan && !visited.includes(selectedPlan.id)) setVisited(previous => [...previous, selectedPlan.id]);
  const page = Math.min(pages[key] ?? 0, Math.max(0, Math.ceil(entries.length / 4) - 1));
  const queuedSelection = selected && queued.find(command => 'queued:' + command.id === selected.id);
  const archivedSelection = selected && archive.find(plan => 'archive:' + plan.id === selected.id);
  return <div className="development-plan-list development-plan-queue" aria-label="Development plans">
    <div className="training-queue-layout" hidden={!entries.length}><div className="training-queue-index">
      <div role="group" aria-label="Choose a development project">{entries.slice(page * 4, (page + 1) * 4).map(entry => <button type="button" key={entry.id} aria-pressed={entry.id === selectedId}
        onClick={() => setSelectedIds(previous => ({ ...previous, [key]: entry.id }))}><strong>{entry.name}</strong><span>{entry.detail}</span></button>)}</div>
      <WorkspacePager label="Development projects" page={page} count={entries.length} size={4} onChange={next => setPages(previous => ({ ...previous, [key]: next }))} />
    </div><div className="training-queue-detail">
    {!selected && <p className="small-note" role="status">The selected project has moved out of this view. Choose another project to inspect it.</p>}
    {queuedSelection?.payload.kind === 'start_development_plan' && (() => { const command = queuedSelection; if (command.payload.kind !== 'start_development_plan') return null; return <article className="development-plan-card status-queued" aria-label={command.payload.name}>
      <header><div><span className="strategy-eyebrow">DEVELOPMENT PLAN · SCHEDULED</span><h3>{command.payload.name}</h3></div><span className="development-deadline">Week {command.issuedForWeek}<small>starts</small></span></header>
      <p>The project starts when the lab advances. Its preparation, training and evaluation will use the saved design and limits.</p>
      <Metrics><Metric label="Project-fee budget">{formatMoney(command.payload.feeBudgetCents)}</Metric><Metric label="Cash reserve">{formatMoney(command.payload.cashReserveCents)}</Metric><Metric label="Deadline">Week {command.payload.deadlineWeek}</Metric></Metrics>
      {command.payload.objective && <DevelopmentGoalSummary game={game} goal={command.payload.objective} compact />}
    </article>; })()}
    {plans.filter(plan => visited.includes(plan.id) || plan.id === selectedPlan?.id).map(plan => <div key={plan.id} className="development-retained-plan" hidden={plan.id !== selectedPlan?.id}><PlanCard {...props} plan={plan} /></div>)}
    {archivedSelection && <DevelopmentPlanArchiveHistory game={game} archive={[archivedSelection]} />}
    </div></div>
    {!visible.length && !queued.length && !archive.length && <p className="small-note">{filter === 'blocked' ? 'No development plans need a limit or resource fix.' : filter === 'complete' ? 'Completed development plans will appear here.' : 'No development plans are scheduled or running.'}</p>}
  </div>;
}

export function DevelopmentPlansPanel(props: Props) {
  const { game, canAct, onQueue } = props;
  const owner = game.playerCompanyId;
  const workspace = useModelWorkspace();
  const selection = useStudioDevelopmentSelection();
  const actions = useStudioTaskActions();
  const [restoredDraftEpoch, setRestoredDraftEpoch] = useState(-1);
  const draftReady = !workspace || (workspace.ready && restoredDraftEpoch === workspace.epoch);
  const [appliedIntent, setAppliedIntent] = useState<number | null>(null);
  const [importedTraining, setImportedTraining] = useState<DevelopmentTrainingOrder | null>(null);
  const models = Object.values(game.slices.models.versions).filter(model => model.companyId === owner);
  const packets = Object.values(game.slices.data.packets).filter(packet => packetOwnedBy(packet, owner, owner) && packet.rawUnits);
  const [name, setName] = useState('Next model release');
  const [baseId, setBaseId] = useState(models[0]?.id ?? '');
  const [foundationReferenceId, setFoundationReferenceId] = useState<string | null>(null);
  const [selected, setSelected] = useState<string[]>(() => {
    const first = packets.find(packet => !packet.archived);
    return first ? [first.id] : [];
  });
  const [method, setMethod] = useState(CONTENT.firstTraining.id);
  const recipe = TRAINING_RECIPES.find(item => item.id === method);
  const [profile, setProfile] = useState<TrainingProfile>('balanced');
  const [teacherId, setTeacherId] = useState('');
  const [teacherDomain, setTeacherDomain] = useState<CapabilityDomain>('conversation');
  const [design, setDesign] = useState(() => getModelDesignForBase(models[0] ?? CONTENT.seedModel));
  const foundation = method === 'custom' ? design.mode === 'foundation' : recipe?.kind === 'foundation';
  const base = foundation ? foundationTrainingReference(game, foundationReferenceId) : models.find(model => model.id === baseId);
  const [suiteId, setSuiteId] = useState<EvaluationSuiteId>('basic-conversation-1');
  const [budget, setBudget] = useState('5000');
  const [reserve, setReserve] = useState('5000');
  const [duration, setDuration] = useState('32');
  const workspaceId = useId();
  const [workspacePage, setWorkspacePage] = useState<'plan' | 'queue' | 'history'>(() => unfinishedDevelopmentPlans(game).length ? 'queue' : Object.values(game.slices.models.developmentPlans ?? {}).some(plan => plan.companyId === owner && plan.status === 'review') ? 'history' : 'plan');
  const [leadStaffId, setLeadStaffId] = useState('founder');
  const [capacityShareBps, setCapacityShareBps] = useState(10000);
  
  if (workspace?.ready && restoredDraftEpoch !== workspace.epoch) {
    const saved = workspace.delegated;
    if (saved) {
      setFoundationReferenceId((saved.method === 'custom' ? saved.design.mode === 'foundation'
        : TRAINING_RECIPES.some(item => item.id === saved.method && item.kind === 'foundation')) ? saved.baseId : null);
      setName(saved.name); setBaseId(saved.baseId); setSelected([...saved.selected]); setMethod(saved.method); setProfile(saved.profile);
      setTeacherId(saved.teacherId); setTeacherDomain(saved.teacherDomain); setDesign(structuredClone(saved.design)); setSuiteId(saved.suiteId);
      setBudget(saved.budget); setReserve(saved.reserve); setDuration(saved.duration); setLeadStaffId(saved.leadStaffId ?? 'founder'); setCapacityShareBps(saved.capacityShareBps ?? 10000); setImportedTraining(saved.importedTraining && structuredClone(saved.importedTraining));
    }
    setRestoredDraftEpoch(workspace.epoch);
  }
  const loadBlueprint = (blueprint: ModelBlueprint, project?: DevelopmentProjectDraft) => {
    const order = structuredClone(blueprint.training);
    if (project && Object.hasOwn(project, 'objective')) workspace?.setDevelopmentGoal(project.objective ?? null);
    else if (blueprint.objective) workspace?.setDevelopmentGoal(blueprint.objective);
    setName(project?.name ?? blueprint.name); setBaseId(order.baseModelId); setSelected(order.packetIds ?? [order.packetId]);
    setMethod(order.modelDesign ? 'custom' : order.recipeId ?? CONTENT.firstTraining.id); setProfile(order.profile ?? 'balanced');
    if (order.modelDesign) setDesign(structuredClone(order.modelDesign));
    setTeacherId(order.teacherModelId ?? ''); setTeacherDomain(order.teacherDomain ?? 'conversation');
    setSuiteId(project?.suiteId ?? blueprint.suiteId ?? recommendedDesignEvaluation(order).suiteId); setImportedTraining(order);
    if (project) {
      setBudget(project.budget); setReserve(project.reserve); setDuration(project.duration);
      setLeadStaffId(project.leadStaffId ?? 'founder'); setCapacityShareBps(project.capacityShareBps ?? 10000);
    }
  };
  if (draftReady && selection && selection.intentId !== appliedIntent) { loadBlueprint(selection.blueprint, selection.project); setWorkspacePage('plan'); setAppliedIntent(selection.intentId); }
  const savedDraftText = JSON.stringify({ name, baseId: importedTraining?.baseModelId ?? (foundation ? base?.id ?? '' : baseId), selected, method, profile, teacherId, teacherDomain, design, suiteId,
    budget, reserve, duration, importedTraining, ...({ leadStaffId, capacityShareBps }) } satisfies DelegatedTrainingDraft);
  useEffect(() => {
    if (workspace?.ready && restoredDraftEpoch === workspace.epoch) workspace.setDraft('delegated', JSON.parse(savedDraftText) as DelegatedTrainingDraft);
  }, [savedDraftText, workspace?.ready, workspace?.epoch, workspace?.setDraft, restoredDraftEpoch]);
  const active = unfinishedDevelopmentPlans(game);
  const [tracked,track]=useState('');
  const pendingPlan=game.queuedCommands.find(c=>c.companyId===owner&&c.payload.kind==='start_development_plan');
  const followed=game.slices.models.developmentPlans?.['development-'+tracked];
  useEffect(()=>{
    if(pendingPlan){track(pendingPlan.id);setWorkspacePage('queue');}
    else if(followed?.status==='review')setWorkspacePage('history');
  },[pendingPlan?.id,followed?.status]);
  const rivals=Object.values(game.slices.products.offers).filter(o=>o.companyId!==owner&&o.status==='active'&&o.publicModelId);
  const rival=rivals.sort((a,b)=>(game.slices.models.versions[b.publicModelId!]?.capabilityBps.conversation??0)-(game.slices.models.versions[a.publicModelId!]?.capabilityBps.conversation??0))[0];
  const rivalModel=rival&&game.slices.models.versions[rival.publicModelId!];
  const opportunities=[
    {title:'Win a document contract',purpose:'analyst',detail:'Target 55 documents and 90 reliability. Research Retrieval Systems before offering private service.'},
    {title:'Lower serving costs',purpose:'support',detail:'Target INT8 weights and a standard context. Compare actual memory and serving costs before replacement.'},
    ...(rivalModel?[{title:'Beat '+game.slices.company.companies[rival.companyId].name,purpose:'balanced',detail:'Beat '+rivalModel.capabilityBps.conversation/100+' conversation at '+rivalModel.reliabilityBps/100+' reliability.'}]:[]),
    {title:'Enter Europe',purpose:'support',detail:'Build a careful model, deploy it locally and review residency before bidding.'},
    {title:'Launch a developer API',purpose:'coding',detail:'Target 50 coding and 80 reliability. Review model rights and serving capacity.'}
  ];
  const request=useContext(CompanyRequest);
  const fromOpportunity=request?.key.startsWith('opportunity/')&&request.week===game.week?request.key.slice(12):'';
  const [target,setTarget]=useState(()=>Math.max(0,opportunities.findIndex(o=>o.title.startsWith(({margin:'Lower',leader:'Beat',europe:'Enter',api:'Launch'} as Record<string,string>)[fromOpportunity]??'Win'))));
  const [priorRequest,remember]=useState<typeof request>(null);
  if(request && request!==priorRequest){
    remember(request);
    if(fromOpportunity){
      setWorkspacePage('plan');
      setTarget(Math.max(0,opportunities.findIndex(o=>o.title.startsWith(({margin:'Lower',leader:'Beat',europe:'Enter',api:'Launch'} as Record<string,string>)[fromOpportunity]??'Win'))));
    }
  }
  const opportunity=opportunities[target]??opportunities[0];
  function prepareGoal(){
    const purpose=MODEL_DESIGN_PURPOSES.find(p=>p.id===opportunity.purpose)!;
    workspace?.setDevelopmentGoal({kind:'purpose',id:purpose.id});
    setName(opportunity.title.slice(0,60));setImportedTraining(null);
    const draft=applyModelDesignPurpose(getModelDesignForBase(base??CONTENT.seedModel),purpose,base);
    setDesign(draft);setMethod('custom');setSuiteId('basic-conversation-1');
  }
  const developmentGoal = workspace?.developmentGoal;
  const objective = useMemo(() => pinDevelopmentGoal(game, developmentGoal), [game, developmentGoal]);
  const objectiveChallenge = developmentObjectiveChallenge(objective);
  useEffect(() => { if (objectiveChallenge && !isCapabilitySuite(suiteId)) setSuiteId('basic-conversation-1'); }, [objectiveChallenge, suiteId]);
  const feeBudgetCents = parseFixed(budget, 2), cashReserveCents = parseFixed(reserve, 2), weeks = Number(duration);
  const currentDesign = useMemo(() => withCurrentStudioTrainingDesign(design), [design]);
  const training = useMemo(() => importedTraining ? withCurrentStudioTrainingOrder(importedTraining)
    : buildDevelopmentTrainingOrder({ base, packetIds: selected, method, profile, design: currentDesign, teacherModelId: teacherId, teacherDomain }),
  [importedTraining, base, selected, method, profile, currentDesign, teacherId, teacherDomain]);
  const spec = useMemo<DevelopmentPlanSpec | null>(() => training && feeBudgetCents !== null && cashReserveCents !== null && Number.isSafeInteger(weeks)
    ? { name, training, suiteId, feeBudgetCents, cashReserveCents, deadlineWeek: game.week + weeks, ...(objective ? { objective } : {}), leadStaffId, capacityShareBps } : null,
  [name, training, suiteId, feeBudgetCents, cashReserveCents, game.week, weeks, objective, leadStaffId, capacityShareBps]);
  const preview = useMemo(() => { try { return spec ? developmentQuote(game, spec, CONTENT) : null; } catch { return null; } }, [game, spec]);
  const prepared = useMemo(() => method === 'custom' && spec ? developmentPreviewState(game, spec) : game, [method, game, spec]);
  const feasibility = useMemo(() => { try { return spec ? developmentFeasibility(game, spec, CONTENT) : null; } catch { return null; } }, [game, spec]);
  const delegatedForecast = training?.modelDesign && preview ? getAISystemForecastModel(training.modelDesign,
    getModelDesignForecast(prepared, owner, training.baseModelId, training.packetIds ?? [training.packetId], training.modelDesign),
    { capabilityBps: preview.training.capabilityRange.minimum, advancedCapabilities: preview.training.advancedCapabilityRange?.minimum, reliabilityBps: preview.training.reliabilityRange.minimum }) : undefined;
  const evaluationAdvice = training ? recommendedDesignEvaluation(training) : null;
  const suggestedSuite = EVALUATION_SUITES.find(s => s.id === evaluationAdvice?.suiteId);
  const evaluationResearch = suggestedSuite?.requiredResearch && !hasResearch(game, owner, suggestedSuite.requiredResearch)
    ? CONTENT.research.find(node => node.id === suggestedSuite.requiredResearch) : undefined;
  const editCurrentTraining = draftReady && actions?.editTraining && training ? () => actions.editTraining?.({ id: 'delegated-design', name, training, suiteId }, {
    name, suiteId, budget, reserve, duration, ...({ leadStaffId, capacityShareBps }), objective: workspace?.developmentGoal ?? null,
  }) : undefined;
  const queuedPlan = game.queuedCommands.some(command => command.companyId === owner && command.payload.kind === 'start_development_plan');
  const hasArchivedSource = importedTraining && selectedTrainingPacketIds(importedTraining).some(id => game.slices.data.packets[id]?.archived);
  const importedFoundation = importedTraining?.modelDesign?.mode === 'foundation'
    || TRAINING_RECIPES.some(item => item.id === importedTraining?.recipeId && item.kind === 'foundation');
  const selectableModels = models.filter(model => model.id === baseId || modelAvailableForNewWork(game, owner, model.id));
  const importedSummary = importedTraining && <section className="development-imported-design" aria-label="Training design from workbench">
    <h4>{importedTraining.modelDesign?.name || TRAINING_RECIPES.find(r => r.id === importedTraining.recipeId)?.name || 'Training plan'}</h4>
    <p className="small-note">{importedFoundation ? 'Scores compared with' : 'Starting model'} <strong>{game.slices.models.versions[importedTraining.baseModelId]?.name || 'Unavailable model'}</strong>. Training data {(importedTraining.packetIds ?? [importedTraining.packetId]).map(id => game.slices.data.packets[id]?.name || 'Unavailable data').join(', ')}.</p>
    {importedTraining.modelDesign?.architecture.transferFromModelId && <p className="small-note">Transfers skills from {game.slices.models.versions[importedTraining.modelDesign.architecture.transferFromModelId]?.name ?? 'an unavailable source'}.</p>}
    {importedTraining.modelDesign && <p className="small-note">{importedTraining.modelDesign.mode === 'foundation' ? 'New foundation' : 'Continued training'} · {importedTraining.modelDesign.parameterMillions / 1000}B parameters · {importedTraining.modelDesign.sparsityBps / 100}% sparse · {(importedTraining.modelDesign.computeBudgetCUw / 1e9).toFixed(1)} CUw budget.</p>}
    {importedTraining.modelDesign?.system && <p className="small-note"><strong>{aiSystemName(importedTraining.modelDesign.system)}</strong> · {aiSystemChoiceSummary(importedTraining.modelDesign.system)}</p>}
    <p className="small-note">Workspace, checkpoints, replay and curriculum choices remain in this saved training plan.</p>
    {hasArchivedSource && <p className="small-note" role="status">This draft uses archived data. Restore the data in Datasets or replace it in the training workbench.</p>}
    {editCurrentTraining && <button type="button" onClick={editCurrentTraining}>Edit this training design</button>}
  </section>;
  return <Section title="Develop a model · delegated" id="development-plans" className="development-plans-panel development-desktop-workspace">
    <WorkspaceTabs id={workspaceId} label="Delegated development views" value={workspacePage} onChange={setWorkspacePage} items={[
      { id: 'plan', label: 'Plan a model' }, { id: 'queue', label: 'Work queue' }, { id: 'history', label: 'Saved results' },
    ]} />
    <div className="development-retained-page" id={workspaceId + '-panel-plan'} role="tabpanel" aria-labelledby={workspaceId + '-tab-plan'} hidden={workspacePage !== 'plan'}>
      {fromOpportunity&&<div className="ceo-option"><strong>{opportunity.title}</strong><p>{opportunity.detail}</p>
        <button type="button" disabled={!draftReady||!canAct} onClick={prepareGoal}>Use suggested design</button> · Replaces the draft. Review the research requirements and costs before scheduling.</div>}
      <div className="development-schedule-row">
        <div><strong>{name || 'New development plan'}</strong><p className="small-note">{preview ? <>{formatMoney(preview.totalFeeCents)} setup · {(preview.training.workCUw / 1e9).toFixed(2)} training CUw · deadline week {spec?.deadlineWeek}</> : 'Choose the design, sources and limits for this project.'}</p></div>
        <ActionControl game={game} payload={spec ? { kind: 'start_development_plan', ...spec } : null} label="Schedule development plan" canAct={canAct} onQueue={onQueue} emptyReason="Choose a model, data, budget and deadline." taskAction="development-plan" />
      </div>
      {queuedPlan && props.onRun && <div className="development-run-next"><span>Your plan is scheduled.</span><button type="button" className="primary-action" disabled={!canAct || props.paused === false} onClick={props.onRun}><Play size={16} aria-hidden="true" />{props.decisionRunActive ? 'Running until a decision' : props.paused === false ? 'Continuous play is running' : 'Run until a decision'}</button></div>}
      <TrainingTaskViews label="Development plan setup" items={[
        { id: 'setup', label: 'Setup', content: <TrainingSelectViews label="Project setup" items={[
          { id: 'details', label: 'Project details', content: <>
            <div className="form-grid"><label>Project name<input value={name} maxLength={60} disabled={!canAct} onChange={e => setName(e.target.value)} /></label>{!importedTraining && !foundation && <label>{recipe?.kind === 'distillation' ? 'Student model' : 'Starting model'}<select value={baseId} disabled={!canAct} onChange={e => { setBaseId(e.target.value); const model = models.find(m => m.id === e.target.value); if (model) setDesign(current => inheritModelDesignDraft(current, model)); }}>{!base && <option value={baseId}>Unavailable starting model</option>}{selectableModels.map(model => <option key={model.id} value={model.id} disabled={!!archivedModelReason(game, owner, model.id)}>{model.name}{archivedModelReason(game, owner, model.id) ? ' · unavailable' : ''}</option>)}</select></label>}</div>
            {importedTraining ? importedSummary : <>
              <label className="development-method">Training method<select value={method} disabled={!canAct} onChange={e => setMethod(e.target.value)}><option value="custom">Design a custom model</option>{TRAINING_RECIPES.filter(item => !item.id.startsWith('custom-model-')).map(recipe => <option key={recipe.id} value={recipe.id} disabled={!!recipe.requiredResearch && !hasResearch(game, owner, recipe.requiredResearch)}>{recipe.name}{recipe.requiredResearch && !hasResearch(game, owner, recipe.requiredResearch) ? ' · requires ' + (CONTENT.research.find(node => node.id === recipe.requiredResearch)?.name ?? recipe.requiredResearch) : ''}</option>)}</select></label>
              {method !== 'custom' && <><p className="small-note">{recipe?.description}</p>{(recipe?.kind === 'adaptation' || recipe?.kind === 'foundation') && <label className="development-method">Training approach<select value={profile} disabled={!canAct} onChange={e => setProfile(e.target.value as TrainingProfile)}>{Object.entries(TRAINING_PROFILES).map(([id, item]) => <option key={id} value={id}>{item.name}</option>)}</select><span className="small-note">{TRAINING_PROFILES[profile].description}</span></label>}</>}
              {recipe?.kind === 'distillation' && <div className="form-grid"><label>Teacher model<select value={teacherId} disabled={!canAct} onChange={e => setTeacherId(e.target.value)}><option value="">Choose a tested teacher</option>{models.filter(model => model.id !== base?.id && (model.id === teacherId || modelAvailableForNewWork(game, owner, model.id))).map(model => <option key={model.id} value={model.id} disabled={!!archivedModelReason(game, owner, model.id)}>{model.name}{archivedModelReason(game, owner, model.id) ? ' · unavailable' : ''}</option>)}</select></label><label>Skill to distill<select value={teacherDomain} disabled={!canAct} onChange={e => setTeacherDomain(e.target.value as CapabilityDomain)}>{(['conversation', 'documents', 'coding', 'tools'] as const).map(domain => <option key={domain} value={domain}>{domain[0].toUpperCase() + domain.slice(1)}</option>)}</select></label></div>}
            </>}
          </> },
          { id: 'goal', label: 'Objective & workbench', content: <><section className="ceo-option">
            <label className="ceo-select">Commercial opportunity<select value={target} onChange={e=>setTarget(Number(e.target.value))}>{opportunities.map((o,i)=><option key={o.title} value={i}>{o.title}</option>)}</select></label>
            <p>{opportunity.detail}</p><button type="button" disabled={!draftReady||!canAct} onClick={prepareGoal}>Use suggested design</button>
            <p>Replaces the draft design and objective. Review required research, data, budget and deadline before scheduling.</p></section>
            <DevelopmentWorkspaceHeader game={game} mode="delegated" canAct={canAct} onManual={editCurrentTraining} /></> },
          { id: 'blueprints', label: 'Saved blueprints', content: <ModelBlueprintTools training={training} suiteId={suiteId} canAct={canAct} onLoad={loadBlueprint} /> },
        ]} /> },
        { id: 'data', label: 'Data', content: importedTraining ? <><p className="small-note">The imported training design retains its exact sources. Open its design to edit them in the workbench.</p>{importedSummary}</> : <>
          <p className="small-note">Selected raw sources are prepared automatically. Owned prepared sources are reused.</p>
          <TrainingDatasetChoices packets={packets} selected={selected} canAct={canAct} label="Training sources" onChange={setSelected} describe={packet => `${packet.prepared ? 'Ready to use' : 'Needs preparation'} · Quality ${packet.qualityBps / 100}% · ${packet.rawUnits.toLocaleString()} units`} />
          {recipe?.kind === 'synthetic' && <p className="callout">Select exactly one accepted, audited synthetic dataset. It retains its reviewed target skill; the student must differ from its teacher.</p>}
          <a href="#data">Browse all datasets and skill coverage</a>
        </> },
        { id: 'design', label: 'Design', content: importedTraining ? importedSummary : method === 'custom' && base
          ? <ModelDesigner game={prepared} baseModelId={base.id} packetIds={selected} value={currentDesign} onChange={setDesign} canAct={canAct} showForecast={false} />
          : <div className="development-guided-design"><h3>{recipe?.name || 'Choose a training method'}</h3><p>{recipe?.description}</p><p className="small-note">{foundation ? 'The foundation uses the project’s prepared data to train a new model.' : 'The selected method uses the starting model and sources in this project.'} Review the expected resources and target in Forecast.</p>{editCurrentTraining && <button type="button" onClick={editCurrentTraining}>Edit training in the workbench</button>}</div> },
        { id: 'limits', label: 'Limits & test', content: <>
          <div className="form-grid"><label>Final evaluation<select value={suiteId} disabled={!canAct} onChange={e => setSuiteId(e.target.value as EvaluationSuiteId)}>{EVALUATION_SUITES.filter(s => ['basic-conversation-1', 'expanded-capabilities-1', 'advanced-capabilities-1', 'behavior-cases-1'].includes(s.id)).map(s => <option key={s.id} value={s.id} disabled={!!objectiveChallenge && !isCapabilitySuite(s.id) || !!s.requiredResearch && !hasResearch(game, owner, s.requiredResearch)}>{s.name}{objectiveChallenge && !isCapabilitySuite(s.id) ? ' · separate diagnostic after the project' : ''}{s.requiredResearch && !hasResearch(game, owner, s.requiredResearch) ? ' · requires ' + (CONTENT.research.find(node => node.id === s.requiredResearch)?.name ?? s.requiredResearch) : ''}</option>)}</select></label><label>Finish within (weeks)<input type="number" min="3" max="520" value={duration} disabled={!canAct} onChange={e => setDuration(e.target.value)} /></label><label>Project-fee budget ($)<input inputMode="decimal" value={budget} disabled={!canAct} onChange={e => setBudget(e.target.value)} /></label><label>Keep cash reserve ($)<input inputMode="decimal" value={reserve} disabled={!canAct} onChange={e => setReserve(e.target.value)} /></label></div>
          {<ProjectResponsibility game={game} canAct={canAct} leadStaffId={leadStaffId} capacityShareBps={capacityShareBps} onLead={setLeadStaffId} onShare={setCapacityShareBps} />}
          {active.length > 0 && active.length < DEVELOPMENT_ACTIVE_LIMIT && <button type="button" disabled={!canAct} onClick={() => { const availableLead = developmentLeadOptions(game).find(lead => !active.some(plan => (plan.leadStaffId ?? 'founder') === lead.id)); setLeadStaffId(availableLead?.id ?? 'founder'); setCapacityShareBps(Math.max(1000, 10000 - active.reduce((sum, plan) => sum + developmentCapacityShare(plan), 0))); }}>Use an available lead and share</button>}
          {evaluationAdvice && (!objectiveChallenge || isCapabilitySuite(evaluationAdvice.suiteId)) && <div className="development-evaluation-advice"><p><strong>Recommended: {suggestedSuite?.name}.</strong> {evaluationAdvice.reason}</p>
            {evaluationResearch && <p>Unlock {evaluationResearch.name} to use this test. {actions?.openResearch && <button type="button" className="training-text-action" onClick={() => actions.openResearch?.(evaluationResearch.id)}>View research</button>}</p>}
            {suiteId !== evaluationAdvice.suiteId && <button type="button" disabled={!canAct || !!evaluationResearch} onClick={() => setSuiteId(evaluationAdvice.suiteId)}>Use {suggestedSuite?.name}</button>}
          </div>}
          {objectiveChallenge && <p className="small-note">The saved objective adds its paid systems challenge after this capability baseline.</p>}
        </> },
        { id: 'forecast', label: 'Forecast', content: <TrainingSelectViews label="Project forecast" items={[
          { id: 'resources', label: 'Costs & timing', content: <>
            {preview ? <div className="development-forecast"><Metrics><Metric label="Expected setup fees">{formatMoney(preview.totalFeeCents)}</Metric><Metric label="Training work">{(preview.training.workCUw / 1e9).toFixed(2)} CUw</Metric><Metric label="Training memory">{(preview.training.memoryMU / 1e9).toFixed(2)} MU</Metric><Metric label="Current base bills">{formatMoney(preview.weeklyBaseCostCents)} / week</Metric></Metrics></div> : <p className="small-note">Choose valid training sources and limits to forecast this project.</p>}
            {feasibility && <section className="development-feasibility" aria-label="Project feasibility"><Metrics><Metric label="Planning duration">{feasibility.nominalWeeks === null ? 'Capacity needed' : `${feasibility.nominalWeeks}–${feasibility.cautiousWeeks} weeks`}</Metric><Metric label="Operating cost estimate">{feasibility.operatingLowCents === null || feasibility.operatingHighCents === null ? 'Capacity needed' : `${formatMoney(feasibility.operatingLowCents)}–${formatMoney(feasibility.operatingHighCents)}`}</Metric></Metrics><p className="small-note">Setup fees are separate. The range uses current team shares, base bills and estimated metered work. Revenue, competing jobs, hardware and future changes can alter it.{feasibility.includesChallenge ? ' The paid systems challenge is included.' : ''}</p></section>}
            <p className="small-note">Every stage pays normal simulation costs and rechecks prerequisites. <a href="#compute">Review staff and compute capacity</a>.</p>
          </> },
          { id: 'target', label: 'Target & constraints', content: <>
            {delegatedForecast && <DevelopmentGoalSummary game={prepared} projected model={delegatedForecast} compact />}
            {feasibility?.issues.length ? <ul className="development-feasibility-issues">{feasibility.issues.map((issue, index) => <li key={index}>{issue}</li>)}</ul> : <p className="small-note">{feasibility ? 'No current feasibility issue was found. The plan stops for review after its baseline and any objective challenge.' : 'Complete the design and limits to check its target and constraints.'}</p>}
          </> },
        ]} /> },
      ]} />
    </div>
    <div className="development-retained-page" id={workspaceId + '-panel-queue'} role="tabpanel" aria-labelledby={workspaceId + '-tab-queue'} hidden={workspacePage !== 'queue'}><DevelopmentPlanList {...props} filter="active" /></div>
    <div className="development-retained-page" id={workspaceId + '-panel-history'} role="tabpanel" aria-labelledby={workspaceId + '-tab-history'} hidden={workspacePage !== 'history'}><DevelopmentPlanList {...props} filter="complete" /></div>
  </Section>;
}

function ProjectResponsibility({ game, canAct, leadStaffId, capacityShareBps, onLead, onShare }: {
  game: GameState; canAct: boolean; leadStaffId: string; capacityShareBps: number; onLead: (id: string) => void; onShare: (share: number) => void;
}) {
  const leads = developmentLeadOptions(game);
  return <section className="development-responsibility" aria-label="Project responsibility"><div className="form-grid">
    <label>Responsible lead<select value={leadStaffId} disabled={!canAct} onChange={event => onLead(event.target.value)}>{!leads.some(lead => lead.id === leadStaffId) && <option value={leadStaffId}>Unavailable lead · reassign</option>}{leads.map(lead => <option key={lead.id} value={lead.id}>{lead.name}</option>)}</select></label>
    <label>Team and compute share<select value={capacityShareBps} disabled={!canAct} onChange={event => onShare(Number(event.target.value))}>{Array.from({ length: 19 }, (_, index) => 1000 + index * 500).map(share => <option key={share} value={share}>{share / 100}%</option>)}</select></label>
  </div><p className="small-note">Each lead owns one unfinished project. A ready Senior data, model or research specialist can lead another. Shares cap actual weekly staff and compute requests and must total at most 100%; they do not create capacity. Paused projects keep their reserved share until you edit or stop them.</p></section>;
}
