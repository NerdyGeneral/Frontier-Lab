'use client';

import { useId, useState } from 'react';
import { CONTENT } from '../content/catalog';
import { SANDBOX_ENVIRONMENTS, SANDBOX_RULES } from '../content/industry/sandbox-environments';
import type { SandboxReviewLevel } from '../contracts/sandbox-runs';
import { getSandboxView, previewSandboxRun } from '../modules/sandbox-runs';
import { regionalEnergyTerms } from '../content/facility-regions';
import { FAB_RULES, ROBOT_RULES, type FabTypeId } from '../content/industry/fabs';
import { slotAssignmentId } from '../contracts/fleet';
import type { OwnedFab } from '../contracts/industry';
import { formatMoney, formatUnits } from '../core/math';
import { fabBuildPlan, getFabBuildMaterials, getFabOrderQuote, getFabView } from '../modules/industry-fabs';
import { hasResearch } from '../modules/research';
import { formatWorkPoints } from '../modules/workforce-points';
import { HardwarePurchasePreview } from './hardware-purchase-preview';
import { ActionControl, Metric, Metrics } from './components';
import { ModelSlotCard } from './model-slot-card';
import { IncludeMaterialsChoice } from './order-materials';
import type { PanelProps } from './panels';
import { researchPercent as percent } from './research-era-view';
import { useStudioIndustrySelection, useStudioEntryTask } from './studio-interaction-context';
import { SystemWorkspace } from './system-workspace';
import { SupplyMaterialReading } from './supply-material-reading';
import { WorkspacePager } from './workspace-views';

const PAGE_SIZE = 6;
/** The middle review level: the default the sandbox form offered. */
const QUALIFICATION_REVIEW: SandboxReviewLevel = 2;

/** The fab automation slot's one test: run the factory sandbox on the model in this fab's slot. */
export function QualificationTest({ game, canAct, onQueue, modelId, qualified }: Pick<PanelProps, 'game' | 'canAct' | 'onQueue'> & { modelId: string | null; qualified: boolean }) {
  const environment = SANDBOX_ENVIRONMENTS.find(row => row.id === ROBOT_RULES.sandboxEnvironment)!;
  const unlocked = hasResearch(game, game.playerCompanyId, environment.requiredResearch);
  const model = modelId ? getSandboxView(game).models.find(row => row.id === modelId) : undefined;
  const payload = unlocked && model?.reportId ? { kind: 'start_sandbox_run' as const, modelId: model.id, environmentId: environment.id, reviewLevel: QUALIFICATION_REVIEW } : null;
  const preview = payload ? previewSandboxRun(game, payload) : null;
  const reason = !unlocked ? 'Complete ' + (CONTENT.research.find(row => row.id === environment.requiredResearch)?.name ?? 'the factory research') + ' to run the qualification test.'
    : !modelId ? 'Assign a model to this fab’s automation slot first.' : !model?.reportId ? 'The assigned model needs a paid evaluation before its qualification test.' : undefined;
  return <div className="fab-qualification">
    <p className="small-note">{qualified ? 'The model in this slot has passed its qualification test.' : 'A model must pass the qualification test before it can run this fab’s robots.'} Qualification needs {SANDBOX_RULES.qualifyUsefulPercent}% useful cases and no violations.</p>
    {preview && <p className="small-note">{formatMoney(preview.feeCents)} · {formatWorkPoints(preview.requiredMlStaff)} Design points · {formatUnits(preview.requiredWorkCUw)} development CUw</p>}
    <ActionControl game={game} payload={payload} label="Qualification test" taskAction="sandbox-run" canAct={canAct} onQueue={onQueue} emptyReason={reason} />
    <a href="#sandboxes-trials/sandboxes">Past test runs</a>
  </div>;
}

function RobotProgramControls({ game, canAct, onQueue, fab }: Pick<PanelProps, 'game' | 'canAct' | 'onQueue'> & { fab: OwnedFab }) {
  const [runId, setRun] = useState<string>();
  const [termWeeks, setTerm] = useState<(typeof ROBOT_RULES.programWeeks)[number]>(4);
  const owner = game.playerCompanyId;
  const assignment = game.slices.fleet.assignments[slotAssignmentId(owner, 'fabs.automation', fab.id)];
  const runs = Object.values(game.slices.models.sandboxRuns ?? {}).filter(run => run.companyId === owner && run.modelId === assignment?.modelId
    && run.environmentId === ROBOT_RULES.sandboxEnvironment && run.result?.qualified);
  const chosen = runs.find(run => run.id === (runId ?? runs[0]?.id));
  const active = Object.values(game.slices.industry.robotPrograms).find(program => program.fabId === fab.id && ['active', 'suspended'].includes(program.status));
  return <section className="industrial-robot-program" aria-label="Robot program">
    <h4>Robot program</h4>
    {active ? <>
      <Metrics><Metric label="Status">{active.status}</Metric><Metric label="Throughput boost">{percent(active.boostBps)}</Metric>
        <Metric label="Weeks run">{active.weeksRun} / {active.termWeeks}</Metric><Metric label="Program fee paid">{formatMoney(active.feeCents)}</Metric></Metrics>
      {active.suspendedReason && <p role="status">{active.suspendedReason}</p>}
      <a href={'#sandboxes-trials/sandboxes/' + encodeURIComponent(active.sandboxRunId)}>Open exact qualification</a>
      <ActionControl game={game} canAct={canAct} onQueue={onQueue} payload={{ kind: 'cancel_robot_program', programId: active.id }} label="Cancel robot program" />
    </> : <>
      <QualificationTest game={game} canAct={canAct} onQueue={onQueue} modelId={assignment?.modelId ?? null} qualified={runs.length > 0} />
      <div className="industry-form-row"><label>Qualified factory run<select value={chosen?.id ?? ''} onChange={event => setRun(event.target.value)}>
        <option value="" disabled>Choose a qualified run</option>{runs.map(run => <option key={run.id} value={run.id}>Week {run.completedWeek} · {run.result?.usefulPercent}% useful</option>)}</select></label>
        <label>Program term<select value={termWeeks} onChange={event => setTerm(Number(event.target.value) as typeof termWeeks)}>
          {ROBOT_RULES.programWeeks.map(weeks => <option value={weeks} key={weeks}>{weeks} weeks</option>)}
        </select></label></div>
      <ActionControl game={game} canAct={canAct} onQueue={onQueue} payload={chosen ? { kind: 'start_robot_program', fabId: fab.id, sandboxRunId: chosen.id, termWeeks } : null}
        label="Start robot program" emptyReason="Assign the qualified version to this fab’s automation slot first." />
    </>}
  </section>;
}

export interface FabBatchDraft { designId: string; location: string; racks: number }

/** Order a batch from an operating fab: design, size, destination and the materials choice. Hook-free. */
export function FabBatchOrder({ game, canAct, onQueue, fab, draft, includeMaterials, onDraft, onIncludeMaterials, previewActive = true }: Pick<PanelProps, 'game' | 'canAct' | 'onQueue'> & {
  fab: OwnedFab; draft: FabBatchDraft; includeMaterials: boolean; onDraft: (draft: FabBatchDraft) => void; onIncludeMaterials: (value: boolean) => void; previewActive?: boolean;
}) {
  const owner = game.playerCompanyId;
  const designs = Object.values(game.slices.compute.chipDesigns).filter(design => design.companyId === owner && design.status === 'validated');
  const sites = Object.values(game.slices.compute.facilities).filter(site => site.companyId === owner);
  const purchase = draft.designId ? { kind: 'order_fab_batch' as const, fabId: fab.id, ...draft, includeMaterials } : null;
  const quote = draft.designId ? getFabOrderQuote(game, { fabId: fab.id, ...draft, includeMaterials }) : null;
  const update = (patch: Partial<FabBatchDraft>) => onDraft({ ...draft, ...patch });
  return <div className="fab-order">
    <div className="industry-form-row">
      <label>Chip design<select value={draft.designId} onChange={event => update({ designId: event.target.value })}><option value="" disabled>Qualify a chip prototype</option>{draft.designId && !designs.some(row => row.id === draft.designId) && <option value={draft.designId}>Selected design unavailable</option>}{designs.map(row => <option key={row.id} value={row.id}>{row.name}</option>)}</select></label>
      <label>Batch size<select value={draft.racks} onChange={event => update({ racks: Number(event.target.value) })}>{Array.from({ length: FAB_RULES.maxRacksPerBatch }, (_, i) => <option key={i + 1} value={i + 1}>{i + 1} {i === 0 ? 'rack' : 'racks'}</option>)}</select></label>
      <label>Delivery destination<select value={draft.location} onChange={event => update({ location: event.target.value })}><option value="colocation">Colocation</option>{draft.location !== 'colocation' && !sites.some(row => row.id === draft.location) && <option value={draft.location}>Selected destination unavailable</option>}{sites.map(row => <option value={row.id} key={row.id}>{row.name}</option>)}</select></label>
    </div>
    {quote?.terms && <p className="small-note">Projected fab yield {percent(quote.terms.yieldBps)}</p>}
    {quote?.materials && <SupplyMaterialReading game={game} region={quote.materials.region} kind="substrate" quantity={quote.materials.quantity} />}
    <IncludeMaterialsChoice checked={includeMaterials} onChange={onIncludeMaterials} plan={quote?.materialsPlan} />
    <HardwarePurchasePreview game={game} payload={purchase} active={previewActive} emptyReason="Choose a qualified chip design to preview its placement." />
    <ActionControl game={game} payload={purchase} label="Order fab batch" taskAction="fab-decision" canAct={canAct} onQueue={onQueue} emptyReason="Qualify a chip prototype before ordering from a fab." />
  </div>;
}

export interface FabBuildDraft { type: FabTypeId; name: string; siteId: string }

/** Build a fab on an operating site, with the materials choice. Hook-free. */
export function FabBuildOrder({ game, canAct, onQueue, draft, includeMaterials, onDraft, onIncludeMaterials }: Pick<PanelProps, 'game' | 'canAct' | 'onQueue'> & {
  draft: FabBuildDraft; includeMaterials: boolean; onDraft: (draft: FabBuildDraft) => void; onIncludeMaterials: (value: boolean) => void;
}) {
  const owner = game.playerCompanyId, view = getFabView(game);
  const activeSites = Object.values(game.slices.compute.facilities).filter(site => site.companyId === owner && site.status === 'active');
  const type = view.types.find(item => item.id === draft.type) ?? view.types[0];
  const buildMaterials = draft.siteId ? getFabBuildMaterials(game, draft.siteId, type) : undefined;
  const buildPlan = draft.siteId ? fabBuildPlan(game, { siteId: draft.siteId, includeMaterials }, type, owner, game.week + 1).materials : undefined;
  const update = (patch: Partial<FabBuildDraft>) => onDraft({ ...draft, ...patch });
  return <div className="fab-order">
    <div className="industry-form-row"><label>Fab name<input value={draft.name} maxLength={48} onChange={event => update({ name: event.target.value })} /></label>
      <label>Fab type<select value={draft.type} onChange={event => update({ type: event.target.value as FabTypeId })}>{view.types.map(row => <option key={row.id} value={row.id} disabled={!hasResearch(game, owner, row.requiredResearch)}>{row.name}{!hasResearch(game, owner, row.requiredResearch) && ' · research needed'}</option>)}</select></label>
      <label>Build site<select value={draft.siteId} onChange={event => update({ siteId: event.target.value })}><option value="" disabled>Choose an operating site</option>{activeSites.map(row => <option key={row.id} value={row.id}>{row.name}</option>)}</select></label></div>
    <Metrics><Metric label="Construction fee">{formatMoney(type.buildCents)}</Metric><Metric label="Construction time">{type.buildWeeks} weeks minimum</Metric><Metric label="Construction work">{formatWorkPoints(type.buildStaffWeeks)} Operations points</Metric>
      <Metric label="Site space occupied">{formatUnits(FAB_RULES.siteSlotsCU[type.id])} CU</Metric><Metric label="Precisions">{type.allowedPrecisions.map(precision => precision.toUpperCase()).join(' · ')}</Metric><Metric label="Expert counts">{type.allowedExperts.join(' · ')}</Metric></Metrics>
    {buildMaterials && <SupplyMaterialReading game={game} region={buildMaterials.region} kind="kits" quantity={buildMaterials.quantity} />}
    <IncludeMaterialsChoice checked={includeMaterials} onChange={onIncludeMaterials} plan={buildPlan} />
    <ActionControl game={game} payload={draft.siteId ? { kind: 'build_fab', type: draft.type, name: draft.name, siteId: draft.siteId, includeMaterials } : null} label="Build a fab" taskAction="fab-decision" canAct={canAct} onQueue={onQueue} emptyReason="Choose an operating site you own." />
  </div>;
}

export function FabsWorkspace({ game, canAct, onQueue, previewActive = true }: Pick<PanelProps, 'game' | 'canAct' | 'onQueue'> & { previewActive?: boolean }) {
  const id = useId(), selection = useStudioIndustrySelection(), task = useStudioEntryTask(), view = getFabView(game), owner = game.playerCompanyId;
  const [seen, setSeen] = useState<number | null>(null), [problem, setProblem] = useState<string>();
  const [picked, setPicked] = useState<string>(), [page, setPage] = useState(0), [tab, setTab] = useState('overview');
  const [buildDraft, setBuildDraft] = useState<FabBuildDraft | null>(null);
  const [includeMaterials, setIncludeMaterials] = useState(true);
  const [batchDrafts, setBatchDrafts] = useState<Record<string, FabBatchDraft>>({});
  const activeSites = Object.values(game.slices.compute.facilities).filter(site => site.companyId === owner && site.status === 'active');
  const sites = Object.values(game.slices.compute.facilities).filter(site => site.companyId === owner);
  const designs = Object.values(game.slices.compute.chipDesigns).filter(design => design.companyId === owner && design.status === 'validated');
  const rows = [...view.fabs.map(fab => fab.id), ...view.batches.map(batch => batch.id)];
  if (selection?.kind === 'industry-fab' && selection.intentId !== seen) {
    const recordId = selection.batchId ?? selection.fabId;
    setSeen(selection.intentId); setPicked(recordId); setTab('overview'); setProblem(selection.unavailableReason);
    setPage(Math.max(0, Math.floor(rows.indexOf(recordId) / PAGE_SIZE)));
  }
  const effective = picked ?? (task === 'fab-decision' ? 'new' : view.fabs[0]?.id ?? 'new');
  const batch = view.batches.find(row => row.id === effective);
  const fab = view.fabs.find(row => row.id === (batch?.fabId ?? effective));
  const building = effective === 'new';
  const build = buildDraft ?? { type: 'pilot', name: 'Pilot line', siteId: activeSites[0]?.id ?? '' };
  const type = view.types.find(item => item.id === (fab?.type ?? build.type)) ?? view.types[0];
  const site = sites.find(item => item.id === fab?.siteId);
  const current = Math.min(page, Math.max(0, Math.ceil(rows.length / PAGE_SIZE) - 1));
  const visible = new Set(rows.slice(current * PAGE_SIZE, (current + 1) * PAGE_SIZE));
  const live = view.batches.filter(item => item.status === 'queued' || item.status === 'fabricating');
  const racksQueued = live.reduce((total, item) => total + item.racks, 0);
  const projectedRacks = view.fabs.reduce((total, row) => total + (row.paused || row.status !== 'active' ? 0 : row.lastWeek?.workAvailable ?? 0), 0);
  const yieldTotal = view.batches.reduce((total, row) => total + row.yieldBps, 0);
  const draft = fab ? batchDrafts[fab.id] ?? { designId: designs[0]?.id ?? '', location: 'colocation', racks: 1 } : null;
  const quote = fab && draft?.designId && !batch ? getFabOrderQuote(game, { fabId: fab.id, ...draft, includeMaterials }) : null;
  const recordTitle = building ? 'Build a fab' : batch ? 'Batch · ' + (game.slices.compute.chipDesigns[batch.designId]?.name ?? 'Custom chip') : fab?.name;
  return <SystemWorkspace id={id} label="Fabrication lines and orders" listLabel="Fabs and rack batches" selectedId={problem ? null : effective} onSelect={value => { setPicked(value); setTab('overview'); setProblem(undefined); }}
    groups={[
      { id: 'setup', items: [{ id: 'new', title: 'Build a fab', meta: 'Choose an active owned site' }] },
      { id: 'fabs', label: 'Fabrication lines', items: view.fabs.filter(row => visible.has(row.id)).map(row => ({ id: row.id, title: row.name, meta: sites.find(site => site.id === row.siteId)?.name ?? 'Owned site', badge: { label: row.paused ? 'Paused' : row.status } })) },
      { id: 'batches', label: 'Rack batches', items: view.batches.filter(row => visible.has(row.id)).map(row => ({ id: row.id, title: game.slices.compute.chipDesigns[row.designId]?.name ?? 'Custom chip', meta: row.racks + ' racks · Week ' + row.orderedWeek, badge: { label: row.status } })) },
    ]}
    listFooter={<WorkspacePager label="Fabrication records" page={current} count={rows.length} size={PAGE_SIZE} onChange={setPage} />}
    status={{ label: 'Fabrication status', items: [
      { id: 'fabs', label: 'Fabs', value: view.fabs.length + ' / ' + FAB_RULES.maxFabsPerCompany },
      { id: 'queue', label: 'Queued racks', value: racksQueued, bottleneck: !!racksQueued && !projectedRacks },
      { id: 'clear', label: 'Weeks to clear at last rate', value: !live.length ? '0' : projectedRacks ? '≈' + Math.ceil(live.reduce((total, row) => total + row.workRequired - row.workDone, 0) / projectedRacks) : 'No capacity' },
      { id: 'yield', label: 'Average recorded yield', value: view.batches.length ? percent(Math.floor(yieldTotal / view.batches.length)) : 'No orders' },
    ] }}
    placeholder={<p role="status">{problem ?? 'This fabrication record is unavailable. Choose another record.'}</p>}
    detail={!problem && (building || fab) ? {
      title: recordTitle, eyebrow: building ? type.name : site?.name ?? 'Owned fabrication',
      tabsLabel: 'Fabrication details', activeTab: tab, onTabChange: setTab,
      tabs: [
        { id: 'overview', label: 'Overview', content: building ? <>
          <FabBuildOrder game={game} canAct={canAct} onQueue={onQueue} draft={build} includeMaterials={includeMaterials} onDraft={setBuildDraft} onIncludeMaterials={setIncludeMaterials} />
        </> : batch ? <>
          <Metrics><Metric label="Batch status">{batch.status}</Metric><Metric label="Racks ordered">{batch.racks}</Metric><Metric label="Frozen yield">{percent(batch.yieldBps)}</Metric>
            <Metric label="Work complete">{Math.floor(batch.workDone * 100 / batch.workRequired)}%</Metric><Metric label="Destination">{sites.find(row => row.id === batch.location)?.name ?? 'Colocation'}</Metric>
            {batch.completedWeek !== null && <Metric label="Completed">Week {batch.completedWeek}</Metric>}</Metrics>
          {batch.substrate && <SupplyMaterialReading game={game} region={batch.substrate.region} kind="substrate" quantity={batch.substrate.units} consumedWeek={batch.orderedWeek} />}
          <a href={'#fabs/' + encodeURIComponent(batch.fabId)}>Inspect fabrication line</a>
        </> : fab ? <>
          <Metrics><Metric label="Line status">{fab.paused ? 'Paused' : fab.status}</Metric><Metric label="Queued racks at this fab">{live.filter(row => row.fabId === fab.id).reduce((total, row) => total + row.racks, 0)}</Metric>
            <Metric label="Last work used">{fab.lastWeek ? Math.floor(fab.lastWeek.workUsed / FAB_RULES.workPerRack) + ' rack equivalents' : 'No fabrication yet'}</Metric>
            {fab.status !== 'active' && <><Metric label="Construction time">{fab.buildElapsedWeeks} / {type.buildWeeks} weeks</Metric><Metric label="Construction work">{formatWorkPoints(fab.buildStaffCompleted)} / {formatWorkPoints(fab.buildStaffRequired)} Operations points</Metric></>}</Metrics>
          {fab.lastWeek?.bottleneck && <p className="bottleneck">{fab.lastWeek.bottleneck}</p>}
          {fab.materials && <SupplyMaterialReading game={game} region={regionalEnergyTerms(site?.region).worldRegion} kind="kits" quantity={fab.materials.kits} consumedWeek={fab.materials.consumedWeek} />}
          {fab.status === 'active' && draft && <FabBatchOrder game={game} canAct={canAct} onQueue={onQueue} fab={fab} draft={draft} includeMaterials={includeMaterials}
            onDraft={next => setBatchDrafts(previous => ({ ...previous, [fab.id]: next }))} onIncludeMaterials={setIncludeMaterials} previewActive={previewActive && tab === 'overview'} />}
        </> : null },
        { id: 'slot', label: 'Model slot', hidden: !fab || !!batch, content: fab && <>
          <ModelSlotCard {...{ game, canAct, onQueue }} slotId="fabs.yield-controller" scopeId={fab.id} />
          <ModelSlotCard {...{ game, canAct, onQueue }} slotId="fabs.automation" scopeId={fab.id} />
          <RobotProgramControls key={fab.id} {...{ game, canAct, onQueue, fab }} />
        </> },
        { id: 'economics', label: 'Economics', content: <Metrics>
          <Metric label="Weekly upkeep">{formatMoney(type.upkeepCentsPerWeek)}</Metric><Metric label="Energy share">50% of fab upkeep</Metric>
          {batch && <><Metric label="Fabrication paid">{formatMoney(batch.paidCents)}</Metric><Metric label="Unit / foundry reference">{formatMoney(batch.unitCents)} / {formatMoney(batch.referenceUnitCents)}</Metric><Metric label="Setup fee">{formatMoney(batch.setupCents)}</Metric></>}
          {quote?.terms && <><Metric label="Unit / foundry reference">{formatMoney(quote.terms.unitCents)} / {formatMoney(quote.terms.referenceUnitCents)}</Metric><Metric label="Setup fee">{formatMoney(quote.terms.setupCents)}</Metric></>}
        </Metrics> },
        { id: 'history', label: 'History', content: !fab ? <p>Once a fab is ordered, its dates and batch records appear here.</p> : <ul className="industry-history">
          <li><strong>Week {fab.startedWeek}</strong><span>Construction funded</span></li>
          {fab.readyWeek !== null && <li><strong>Week {fab.readyWeek}</strong><span>Fabrication line commissioned</span></li>}
          {view.programs.filter(row => row.fabId === fab.id).map(row => <li key={row.id}><strong>Week {row.startWeek}</strong><span>Robot program · {row.status}</span></li>)}
          {view.batches.filter(row => row.fabId === fab.id && (!batch || row.id === batch.id)).slice(0, 8).map(row => <li key={row.id}><strong>Week {row.completedWeek ?? row.orderedWeek}</strong><a href={'#fabs/' + encodeURIComponent(fab.id) + '/batch/' + encodeURIComponent(row.id)}>{row.racks} racks · {row.status}</a></li>)}
        </ul> },
      ],
      action: tab !== 'overview' ? null : batch && (batch.status === 'queued' || batch.status === 'fabricating') ? <ActionControl game={game} payload={{ kind: 'cancel_fab_batch', batchId: batch.id }} label="Cancel fab batch" canAct={canAct} onQueue={onQueue} />
        : fab && !batch ? <ActionControl game={game} payload={{ kind: 'set_fab_paused', fabId: fab.id, paused: !fab.paused }} label={fab.paused ? 'Resume fab' : 'Pause fab'} canAct={canAct} onQueue={onQueue} compact /> : null,
    } : null} />;
}
