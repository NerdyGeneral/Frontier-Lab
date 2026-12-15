'use client';

import { useEffect, useId, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { AlertTriangle, ArrowRight, CheckCircle2, Info, Users } from 'lucide-react';
import { CONTENT } from '../content/catalog';
import type { Allocation, GameState } from '../contracts/types';
import { RESOURCE_SCALE as U } from '../contracts/types';
import type { StudioPlanPreview } from '../contracts/wave25-studio';
import { canonicalStateHash } from '../core/canonical';
import { selectCapacityPlan, selectCapacityStatus, selectCapacityWithdrawal } from '../core/capacity-plan';
import type { CapacityStatus } from '../core/capacity-plan';
import { clampComputeAllocation, computeAllocationBounds, COMPUTE_ALLOCATION_CATEGORIES, COMPUTE_ALLOCATION_STEP } from '../core/compute-allocation-draft';
import { formatMoney, formatUnits } from '../core/math';
import { previewStudioPlan } from '../core/studio-planning';
import type { StudioPanelId, StudioTaskId } from '../core/studio-tasks';
import { allocationTotal } from '../modules/compute-allocation-fit';
import { getComputePools } from '../modules/compute-pools';
import { formatWorkPoints } from '../modules/workforce-points';
import { CloudSalesSection } from './capacity-cloud-sales-section';
import { CapacityCostsSection } from './capacity-costs-section';
import { CapacityForecastSection } from './capacity-forecast-section';
import { parseFixed, parseWhole } from './components';
import { getGameSectionVisibility } from './guide-links';
import { NextWeekReports, nextWeekWarnings } from './next-week-forecast';
import type { NextWeekReportTab } from './next-week-forecast';
import {EvaluationRecovery} from './decision-forecast';
import { AutomationPart } from './offer-operations';
import { ScreenTabs, screenPanel, useScreenTab } from './screen-tabs';
import { useTabForHashLinks } from './screen-tab-links';
import { useStudioCommandFlow, useStudioEntryTask, useStudioLaunchSelection, useStudioTaskActions } from './studio-interaction-context';
import { getStudioPanelLock } from './studio-navigation';
import type { StudioSectionScreenProps } from './studio-section-screens';

/** The parts of the Capacity screen. Each is one tab and keeps its own anchor id; the old
 * panel ids that this screen replaced open the matching tab. */
export type CapacityPart = 'automation' | 'now' | 'change' | 'staff' | 'forecast' | 'costs' | 'sell';
export const CAPACITY_PART_IDS: Readonly<Record<CapacityPart, string>> = {
  automation:'capacity-automation', now: 'compute', change: 'capacity-change', staff: 'capacity-staff', forecast: 'capacity-forecast', costs: 'compute-costs', sell: 'cloud-sales',
};
/** The row of tabs, left to right. `title` is the part's full heading, read out by screen readers. */
export const CAPACITY_TABS: readonly { id: CapacityPart; label: string; title: string }[] = [
  { id: 'now', label: 'Now and next week', title: 'Now and next week' },
  { id: 'change', label: 'Change capacity', title: 'Change capacity and allocation' },
  { id:'automation',label:'Automation',title:'Operating rules' },
  { id: 'forecast', label: 'Forecast', title: 'Forecast' },
  { id: 'costs', label: 'Costs', title: 'Costs' },
  { id: 'sell', label: 'Sell spare capacity', title: 'Sell spare capacity' },
  { id: 'staff', label: 'Operations staff', title: 'Operations staff' },
];

const TASK_PARTS: Partial<Record<StudioTaskId, CapacityPart>> = {
  'allocate-compute': 'change', 'rent-compute': 'change', 'compute-decision': 'change', 'plan-week': 'change',
  'cloud-sale': 'sell', 'compute-cost-decision': 'costs', 'forecast-decision': 'forecast',
};

/** Which tab an old panel id, deep link or entry task opens. Plain navigation opens the first. */
export function capacityPartFor(requestedPanel: StudioPanelId | null, task: StudioTaskId | null = null): CapacityPart {
  const fromTask = task ? TASK_PARTS[task] : undefined;
  if (fromTask) return fromTask;
  switch (requestedPanel) {
    case 'capacity': return 'change';
    case 'capacity-forecast': return 'forecast';
    case 'compute-costs': return 'costs';
    case 'cloud-sales': return 'sell';
    default: return 'now';
  }
}

const LABELS: Record<keyof Allocation, string> = { serving: 'Serving customers', development: 'Training & evaluation', research: 'Research' };
const HELP: Record<keyof Allocation, string> = {
  serving: 'Live products, signed contracts and cloud customers.',
  development: 'Trains model versions, runs evaluations and installs upgrades.',
  research: 'Discoveries and experiments.',
};

function AllocationBar({ totalCU, allocation, label }: { totalCU: number; allocation: Allocation; label: string }) {
  const scale = Math.max(totalCU, allocationTotal(allocation), 1);
  const idle = Math.max(0, totalCU - allocationTotal(allocation));
  const parts = [...COMPUTE_ALLOCATION_CATEGORIES.map(category => ({ id: category, cu: allocation[category] })), { id: 'idle', cu: idle }];
  return <div className="capacity-bar" role="img" aria-label={label + ': ' + parts.filter(part => part.cu > 0).map(part => formatUnits(part.cu) + ' CU ' + (part.id === 'idle' ? 'not allocated' : LABELS[part.id as keyof Allocation].toLowerCase())).join(', ')}>
    {parts.map(part => part.cu > 0 && <span key={part.id} className={'capacity-bar-' + part.id} style={{ width: (part.cu / scale * 100) + '%' }} />)}
  </div>;
}

function AllocationLegend({ allocation, idleCU, soldAsCloudCU = 0 }: { allocation: Allocation; idleCU: number; soldAsCloudCU?: number }) {
  return <ul className="capacity-legend">
    {COMPUTE_ALLOCATION_CATEGORIES.map(category => <li key={category}><span className={'capacity-swatch capacity-bar-' + category} aria-hidden="true" />{LABELS[category]}<strong>{formatUnits(allocation[category])} CU</strong>
      {category === 'serving' && soldAsCloudCU > 0 && <small>{formatUnits(soldAsCloudCU)} CU of it sold to cloud customers</small>}</li>)}
    <li><span className="capacity-swatch capacity-bar-idle" aria-hidden="true" />Not allocated<strong>{formatUnits(idleCU)} CU</strong></li>
  </ul>;
}

/** Status strip: what there is, where it goes, what it costs, what changes next week and
 * the one limit that binds. Read-only. */
function CapacityNow({ status, week, onHireOperations, onOpenPanel }: { status: CapacityStatus; week: number; onHireOperations: () => void; onOpenPanel: (panel: StudioPanelId) => void }) {
  const next = status.next;
  const allocationChanges = COMPUTE_ALLOCATION_CATEGORIES.filter(category => next.allocation[category] !== status.allocation[category]);
  return <>
    <div className="capacity-tiles">
      <section className="capacity-tile" aria-label="Compute you have">
        <h4>Compute you have</h4>
        <p className="capacity-figure">{formatUnits(status.usableCU)} CU<small>usable this week</small></p>
        <ul className="capacity-sources">{status.sources.map(source => <li key={source.id}><span>{source.label}</span><strong>{formatUnits(source.usableCU)} CU</strong>
          {source.usableCU < source.installedCU && <small>{formatUnits(source.installedCU)} installed, {formatUnits(source.installedCU - source.usableCU)} cannot run</small>}</li>)}</ul>
      </section>
      <section className="capacity-tile capacity-tile-wide" aria-label="Where it goes">
        <h4>Where it goes</h4>
        <AllocationBar totalCU={status.totalCU} allocation={status.allocation} label="This week’s allocation" />
        <AllocationLegend allocation={status.allocation} idleCU={status.idleCU} soldAsCloudCU={status.soldAsCloudCU} />
      </section>
      <section className="capacity-tile" aria-label="Weekly cost">
        <h4>Weekly cost</h4>
        <p className="capacity-figure">{formatMoney(status.weeklyRentCents + status.weeklyOwnedUpkeepCents)}<small>a week, before GPU use</small></p>
        <ul className="capacity-sources"><li><span>Cloud rent</span><strong>{formatMoney(status.weeklyRentCents)}</strong></li>
          {status.weeklyOwnedUpkeepCents > 0 && <li><span>Owned hardware upkeep</span><strong>{formatMoney(status.weeklyOwnedUpkeepCents)}</strong></li>}</ul>
      </section>
      <section className="capacity-tile" aria-label={'Week ' + (week + 1)}>
        <h4>Week {week + 1}</h4>
        {next.changed ? <ul className="capacity-sources">
          {next.cloudCU !== status.sources[0].installedCU && <li><span>Rented cloud</span><strong>{formatUnits(status.sources[0].installedCU)} <ArrowRight size={12} aria-label="changes to" /> {formatUnits(next.cloudCU)} CU</strong></li>}
          {allocationChanges.map(category => <li key={category}><span>{LABELS[category]}</span><strong>{formatUnits(status.allocation[category])} <ArrowRight size={12} aria-label="changes to" /> {formatUnits(next.allocation[category])} CU</strong></li>)}
          {next.weeklyRentCents !== status.weeklyRentCents && <li><span>Cloud rent</span><strong>{formatMoney(next.weeklyRentCents)} / week</strong></li>}
        </ul> : <p className="small-note">No compute changes are queued. Next week looks like this week.</p>}
      </section>
    </div>
    <div className={'capacity-limit capacity-limit-' + status.limit.kind} role="status">
      {status.limit.kind === 'none' || status.limit.kind === 'unallocated' ? <CheckCircle2 size={17} aria-hidden="true" /> : <AlertTriangle size={17} aria-hidden="true" />}
      <p><strong>{status.limit.kind === 'none' || status.limit.kind === 'unallocated' ? 'Nothing limits you now. ' : 'What limits you now: '}</strong>{status.limit.kind === 'none' || status.limit.kind === 'unallocated' ? status.limit.sentence.replace(/^Nothing is short[.:] ?/, '').replace(/^./, letter => letter.toUpperCase()) : status.limit.sentence}</p>
      {status.limit.kind === 'operations' && <button type="button" onClick={onHireOperations}><Users size={14} aria-hidden="true" />Hire operations staff in Team</button>}
      {status.limit.kind === 'site' && <button type="button" onClick={() => onOpenPanel('infrastructure')}>Open Sites &amp; power</button>}
    </div>
  </>;
}

/** Text that the player may be part-way through typing stays as typed until it parses. */
function UnitField({ id, label, value, decimals, max, step, disabled, describedBy, onCommit }: {
  id: string; label: string; value: number; decimals: number; max?: number; step: number; disabled: boolean; describedBy?: string; onCommit: (units: number) => void;
}) {
  const shown = String(value / U);
  const [text, setText] = useState<string | null>(null);
  return <span className="unit-input"><input id={id} aria-label={label} aria-describedby={describedBy} type="number" min="0" max={max === undefined ? undefined : max / U} step={step} inputMode={decimals ? 'decimal' : 'numeric'}
    value={text ?? shown} disabled={disabled}
    onChange={event => {
      const raw = event.target.value;
      const parsed = decimals ? parseFixed(raw, 9) : (() => { const whole = parseWhole(raw); return whole === null || !Number.isSafeInteger(whole * U) ? null : whole * U; })();
      setText(raw);
      if (parsed !== null) onCommit(parsed);
    }}
    onBlur={() => setText(null)} /><span>CU</span></span>;
}

type Outcome = { tone: 'success' | 'error'; message: string } | null;

/** Rent and allocate in one control group. The engine's fit is shown before confirming and
 * one confirmation queues the whole change, replacing what was queued before. */
export function CapacityChange({ game, canAct, paused, onApplyPlan, onWithdraw }: Pick<StudioSectionScreenProps, 'game' | 'canAct' | 'paused' | 'onApplyPlan' | 'onWithdraw'>) {
  const flow = useStudioCommandFlow();
  const id = useId();
  const [edit, setEdit] = useState<{ cloudCU?: number; allocation?: Allocation; invalid?: boolean }>({});
  const [outcome, setOutcome] = useState<Outcome>(null);
  const [reportTab, setReportTab] = useState<NextWeekReportTab>('costs');
  const view = useMemo(() => selectCapacityPlan(game, { ...(edit.cloudCU === undefined ? {} : { cloudCU: edit.cloudCU }), ...(edit.allocation ? { allocation: edit.allocation } : {}) }, CONTENT), [game, edit.cloudCU, edit.allocation]);
  const withdrawal = useMemo(() => selectCapacityWithdrawal(game, CONTENT), [game]);
  const fleet = game.slices.compute.fleets[game.playerCompanyId];
  const total = view.proposed.totalCU, shown = view.proposed.allocation;
  const affected: string[] = [];
  function warn(category: keyof Allocation, title: string) {
    if (shown[category] >= view.current.allocation[category]) return;
    affected.push(title + (shown[category] === 0 ? ' will have no compute.' : ' may slow down as capacity falls to ' + formatUnits(shown[category]) + ' CU.'));
  }
  for (const job of Object.values(game.slices.research.projects)) {
    if (job.companyId === game.playerCompanyId && job.status === 'running' && job.completedWork < job.requiredWork)
      warn('research', CONTENT.research.find(item => item.id === job.researchId)?.name ?? 'Research');
  }
  for (const run of Object.values(game.slices.models.trainingRuns)) {
    if (run.companyId === game.playerCompanyId && run.status === 'running' && run.completedWork < run.requiredWork)
      warn('development', 'Training from ' + (game.slices.models.versions[run.baseModelId]?.name ?? run.id));
  }
  for (const run of Object.values(game.slices.models.evaluationRuns)) {
    if (run.companyId === game.playerCompanyId && run.status === 'running' && run.completedWork < run.requiredWork)
      warn('development', 'Evaluation of ' + (game.slices.models.versions[run.modelId]?.name ?? run.id));
  }
  const bounds = computeAllocationBounds(total, shown);
  const idleCU = Math.max(0, total - allocationTotal(shown));
  const effectiveWeek = game.week + 1;
  const queuedCompute = view.queued.changed;
  const ownedCU = view.ownedCU;
  const maxCloudCU = CONTENT.firstSale.maxCloudCU;
  const rentDelta = view.weeklyRentAfterCents - view.weeklyRentBeforeCents;

  // The real weekly boundary, run once on a private copy, only while paused.
  const [forecast, setForecast] = useState<{ preview: StudioPlanPreview; key: string } | null>(null);
  const planKey = view.plan ? JSON.stringify([view.plan.cloudCU, view.plan.allocation]) : '';
  useEffect(() => {
    if (!view.plan || !paused) return;
    let cancelled = false;
    const plan = view.plan, key = planKey, state = game;
    const timer = window.setTimeout(() => {
      try { const preview = previewStudioPlan(state, plan, CONTENT); if (!cancelled) setForecast({ preview, key }); } catch { if (!cancelled) setForecast(null); }
    }, 200);
    return () => { cancelled = true; window.clearTimeout(timer); };
  }, [view.plan, planKey, paused, game]);
  const currentForecast = forecast && forecast.key === planKey && view.plan ? forecast.preview : null;

  function setCloud(cloudCU: number) { setOutcome(null); setEdit(current => ({ ...current, cloudCU: Math.max(0, Math.min(maxCloudCU, cloudCU)) })); }
  function setAllocation(category: keyof Allocation, value: number) {
    setOutcome(null);
    setEdit(current => ({ ...current, allocation: { ...shown, [category]: clampComputeAllocation(total, shown, category, value) } }));
  }
  function reset() { setEdit({}); setOutcome(null); }

  function confirm() {
    if (!view.plan || !onApplyPlan || !canAct) return;
    flow?.pause();
    const result = onApplyPlan(view.plan, canonicalStateHash(game));
    if (result.accepted) { setEdit({}); setOutcome({ tone: 'success', message: `Scheduled for Week ${effectiveWeek}. The new capacity and allocation apply when the week starts.` }); }
    else setOutcome({ tone: 'error', message: result.message ?? 'This change could not be scheduled.' });
  }

  function withdraw() {
    if (!withdrawal || !canAct) return;
    flow?.pause();
    if (withdrawal.kind === 'withdraw' && onWithdraw) { for (const commandId of withdrawal.commandIds) onWithdraw(commandId); setEdit({}); setOutcome({ tone: 'success', message: 'Queued compute changes withdrawn. Next week keeps this week’s capacity.' }); }
    else if (withdrawal.kind === 'replan' && onApplyPlan) {
      const result = onApplyPlan(withdrawal.plan, canonicalStateHash(game));
      if (result.accepted) { setEdit({}); setOutcome({ tone: 'success', message: 'Queued compute changes withdrawn. Your queued staff changes stay scheduled.' }); }
      else setOutcome({ tone: 'error', message: result.message ?? 'The queued changes could not be withdrawn.' });
    }
  }

  const services = currentForecast?.proposed?.requests.filter(request => request.liveServing) ?? [];
  const coveredServices = services.filter(request => request.grantedWork >= request.requestedWork).length;
  const warnings = currentForecast ? nextWeekWarnings(currentForecast) : [];
  const canConfirm = !!onApplyPlan && canAct && view.valid && view.changed && !!view.plan;
  const rows: { label: string; before: string; after: string; changed: boolean }[] = [
    { label: 'Rented cloud', before: formatUnits(view.current.cloudCU) + ' CU', after: formatUnits(view.proposed.cloudCU) + ' CU', changed: view.current.cloudCU !== view.proposed.cloudCU },
    ...(ownedCU ? [{ label: 'Owned hardware', before: formatUnits(ownedCU) + ' CU', after: formatUnits(ownedCU) + ' CU', changed: false }] : []),
    ...COMPUTE_ALLOCATION_CATEGORIES.map(category => ({ label: LABELS[category], before: formatUnits(view.current.allocation[category]) + ' CU', after: formatUnits(shown[category]) + ' CU', changed: view.current.allocation[category] !== shown[category] })),
    { label: 'Not allocated', before: formatUnits(Math.max(0, view.current.totalCU - allocationTotal(view.current.allocation))) + ' CU', after: formatUnits(idleCU) + ' CU', changed: false },
    { label: 'Cloud rent a week', before: formatMoney(view.current.cloudCU * CONTENT.opening.rentCentsPerCUWeek / U), after: formatMoney(view.weeklyRentAfterCents), changed: view.current.cloudCU !== view.proposed.cloudCU },
  ];

  return <div className="capacity-change" aria-busy={false}>
    {queuedCompute && <div className="capacity-queued" role="note">
      <Info size={16} aria-hidden="true" />
      <div><p><strong>Week {effectiveWeek} already has changes queued.</strong> These controls start from them; confirming replaces them with this one change. Queued hires and staff changes stay scheduled.</p>
        <ul>{view.queuedChanges.map((change, index) => <li key={index}>{change}</li>)}</ul></div>
      {withdrawal && <button type="button" onClick={withdraw} disabled={!canAct || (withdrawal.kind === 'withdraw' ? !onWithdraw : !onApplyPlan)}>Withdraw queued compute changes</button>}
    </div>}
    <div className="capacity-change-layout">
      <div className="capacity-change-controls">
        <fieldset className="capacity-fieldset"><legend>Rented cloud capacity</legend>
          <div className="capacity-rent-row">
            <button type="button" aria-label="Rent 1 CU less" disabled={!canAct || view.proposed.cloudCU < U} onClick={() => setCloud(view.proposed.cloudCU - U)}>−</button>
            <UnitField id={id + '-cloud'} label="Rented cloud capacity next week" value={view.proposed.cloudCU} decimals={0} max={maxCloudCU} step={1} disabled={!canAct} describedBy={id + '-cloud-help'} onCommit={setCloud} />
            <button type="button" aria-label="Rent 1 CU more" disabled={!canAct || view.proposed.cloudCU + U > maxCloudCU} onClick={() => setCloud(view.proposed.cloudCU + U)}>+</button>
            {idleCU >= U && view.proposed.cloudCU >= U && <button type="button" className="capacity-quick" disabled={!canAct} onClick={() => setCloud(view.proposed.cloudCU - Math.min(view.proposed.cloudCU, Math.floor(idleCU / U) * U))}>Release the {formatUnits(Math.min(view.proposed.cloudCU, Math.floor(idleCU / U) * U))} CU nothing uses</button>}
          </div>
          <p className="small-note" id={id + '-cloud-help'}>{formatMoney(CONTENT.opening.rentCentsPerCUWeek)} per CU a week, paid even when idle.{ownedCU > 0 ? ` Your ${formatUnits(ownedCU)} CU of owned hardware adds to this; buy racks in Sites & power.` : ''} Lowering it shrinks allocations for you: development and research first, serving last.</p>
        </fieldset>
        <fieldset className="capacity-fieldset"><legend>How next week’s {formatUnits(total)} CU is split</legend>
          <AllocationBar totalCU={total} allocation={shown} label="Next week’s allocation" />
          <div className="capacity-allocation-rows">{COMPUTE_ALLOCATION_CATEGORIES.map(category => {
            const helpId = id + '-' + category + '-help', max = bounds.maximumCU[category];
            return <div className="capacity-allocation-row" key={category}>
              <div className="capacity-allocation-head">
                <label htmlFor={id + '-' + category + '-slider'}><span className={'capacity-swatch capacity-bar-' + category} aria-hidden="true" />{LABELS[category]}</label>
                <UnitField id={id + '-' + category} label={LABELS[category] + ' CU next week'} value={shown[category]} decimals={2} max={max} step={0.25} disabled={!canAct} describedBy={helpId} onCommit={value => setAllocation(category, value)} />
              </div>
              <input id={id + '-' + category + '-slider'} type="range" min="0" max={max / U} step={COMPUTE_ALLOCATION_STEP / U} value={Math.min(shown[category], max) / U} disabled={!canAct || max === 0}
                aria-valuetext={formatUnits(shown[category]) + ' CU'} aria-describedby={helpId} onChange={event => setAllocation(category, Math.round(Number(event.target.value) * U))} />
              <p className="small-note" id={helpId}>{HELP[category]} Now {formatUnits(view.current.allocation[category])} CU.{view.autoReduced[category] > 0 ? ` Cut by ${formatUnits(view.autoReduced[category])} CU to fit.` : ''}</p>
            </div>;
          })}</div>
          <p className="small-note">{bounds.freeCU > 0 ? `${formatUnits(bounds.freeCU)} CU is free to give to any use.` : 'Every CU is allocated. Lower one use to give more to another.'}</p>
        </fieldset>
      </div>
      <section className="capacity-change-result" aria-label={'Week ' + effectiveWeek + ' with this change'}>
        <h4>Week {effectiveWeek} with this change</h4>
        <div className="table-scroll"><table className="compact-table capacity-compare"><caption className="visually-hidden">This week compared with next week</caption>
          <thead><tr><th scope="col">Compute</th><th scope="col">This week</th><th scope="col">Week {effectiveWeek}</th></tr></thead>
          <tbody>{rows.map(row => <tr key={row.label} data-changed={row.changed || undefined}><th scope="row">{row.label}</th><td>{row.before}</td><td><strong>{row.after}</strong></td></tr>)}</tbody></table></div>
        {affected.length > 0 && <ul className="capacity-warnings" aria-label="Affected projects">{affected.map((message, i) => <li key={i}>{message}</li>)}</ul>}
        {view.autoReduction && <p className="capacity-fit-note" role="status"><Info size={15} aria-hidden="true" />{view.autoReduction}</p>}
        {view.contractShortfallCU > 0 && <p className="bottleneck">Signed contracts need about {formatUnits(view.contractedServingCU)} CU of serving; this leaves them {formatUnits(view.contractShortfallCU)} CU short.</p>}
        {view.changed && rentDelta !== 0 && <p className="capacity-cost-change">Cloud rent {rentDelta > 0 ? 'rises' : 'falls'} by <strong>{formatMoney(Math.abs(rentDelta))}</strong> a week, to {formatMoney(view.weeklyRentAfterCents)}. Known weekly bills: {formatMoney(view.weeklyCostAfterCents)}.</p>}
        {view.changed && rentDelta === 0 && <p className="capacity-cost-change">Moving compute between uses costs nothing; the weekly bill stays {formatMoney(view.weeklyRentAfterCents)} in rent.</p>}
        {!view.valid && view.reason && <p className="error-message" role="alert">{view.reason}</p>}
        {view.changed && view.valid && (paused ? currentForecast ? <div className="capacity-forecast-summary">
          <p><strong>Cash after Week {effectiveWeek}:</strong> {currentForecast.proposed ? formatMoney(currentForecast.proposed.cashCents) : 'unavailable'}{services.length ? ` · Live services covered: ${coveredServices} of ${services.length}` : ''}</p>
          {warnings.length > 0 && <ul className="capacity-warnings">{warnings.map((warning, index) => <li key={index}>{warning}</li>)}</ul>}
          {currentForecast.baseline && currentForecast.proposed && <details className="inline-details capacity-detail"><summary>Full forecast for Week {effectiveWeek}: costs, team, jobs and pools</summary>
            <NextWeekReports baseline={currentForecast.baseline} proposed={currentForecast.proposed} tab={reportTab} onTabChange={setReportTab} /></details>}
        </div> : <p className="small-note" role="status">Working out next week’s cash and service…</p>
          : <p className="small-note">Pause to see next week’s cash and service forecast. You can confirm without it.</p>)}
        <div className="capacity-confirm">
          <button type="button" className="studio-primary" onClick={confirm} disabled={!canConfirm}>{view.changed ? 'Confirm for Week ' + effectiveWeek : 'No change to confirm'}</button>
          {(edit.cloudCU !== undefined || edit.allocation) && <button type="button" onClick={reset}>Start over</button>}
        </div>
        {!onApplyPlan && <p className="small-note">Open this screen in the lab to confirm changes.</p>}
        {outcome && <p className={outcome.tone === 'success' ? 'capacity-outcome' : 'error-message'} role={outcome.tone === 'success' ? 'status' : 'alert'}>{outcome.message}</p>}
        {fleet.lastBottleneck && <p className="small-note">Last week: {fleet.lastBottleneck}</p>}
      </section>
    </div>
  </div>;
}

/** Operations staff run owned hardware: this is what caps owned capacity when it binds. */
function OperationsStaff({ status, onHire }: { status: CapacityStatus; onHire: () => void }) {
  const ops = status.operations!;
  const role = CONTENT.staff.find(item => item.id === 'infrastructure');
  return <div className="capacity-staff">
    <p>Owned racks need <strong>{formatWorkPoints(ops.requiredPoints)} Operations points</strong> a week to run; your team supplies <strong>{formatWorkPoints(ops.availablePoints)}</strong> (founder included). {ops.coveredCU < ops.ownedCU
      ? <>Operations staff cover <strong>{formatUnits(ops.coveredCU)} of {formatUnits(ops.ownedCU)} CU</strong>: one more operations hire covers {formatUnits(ops.perHireCU)} CU more{role ? ` for ${formatMoney(role.weeklyCents)} a week` : ''}.</>
      : <>That covers all {formatUnits(ops.ownedCU)} CU of owned hardware.</>}</p>
    <p className="small-note">Rented cloud needs no operations staff. Hiring and team output live in Team.</p>
    <button type="button" onClick={onHire}><Users size={14} aria-hidden="true" />{ops.coveredCU < ops.ownedCU ? 'Hire operations staff in Team' : 'Open Team'}</button>
  </div>;
}

function HardwareDetails({ game }: { game: GameState }) {
  const pools = getComputePools(game, game.playerCompanyId, CONTENT);
  const fleet = game.slices.compute.fleets[game.playerCompanyId];
  const pct = (bps: number) => Number((bps / 100).toFixed(1)) + '%';
  return <>
    <details className="inline-details capacity-detail"><summary>Hardware groups: {pools.length} connected pool{pools.length === 1 ? '' : 's'}, {formatUnits(fleet.occupiedMemoryMU)} of {formatUnits(fleet.memoryMU)} MU memory in use</summary>
      <div className="table-scroll"><table className="compact-table"><caption className="visually-hidden">Connected hardware pools</caption>
        <thead><tr><th scope="col">Pool</th><th scope="col">Usable / installed</th><th scope="col">Memory</th><th scope="col">Limits</th></tr></thead>
        <tbody>{pools.map(pool => <tr key={pool.id}><th scope="row">{pool.name}<small className="table-subline">{pool.ownership === 'cloud' ? 'Rented' : 'Owned'} · training {pool.trainingBps / 10000}× · serving {pool.servingBps / 10000}×</small></th>
          <td>{formatUnits(pool.capacityCU)} / {formatUnits(pool.nominalCU)} CU</td><td>{formatUnits(pool.memoryMU)} MU{!!pool.linkedMemoryMU && <small className="table-subline">+{formatUnits(pool.linkedMemoryMU)} MU linked</small>}</td>
          <td>{pool.ownership === 'owned' ? `Staff ${pct(pool.staffCoverageBps)} · power ${pct(pool.powerCoverageBps)} · cooling ${pct(pool.coolingCoverageBps)}` : 'Included in rent'}{pool.bottleneck && <small className="table-subline">{pool.bottleneck}</small>}</td></tr>)}</tbody></table></div>
      <p className="small-note">{pools.some(pool => pool.linkedMemoryMU)
        ? 'Your pools behind fast fabric are linked: training, evaluation and research can borrow free memory across them. Serving, and every job in the cloud or in a pool without fast fabric, must fit in one pool.'
        : 'A job must fit in one connected pool: memory from different sites, cloud rentals or hardware types cannot be combined. For bigger jobs, add racks of the same hardware at the same site, rent more cloud, or research Linked memory pools to join your pools behind fast fabric.'}</p>
    </details>
    <details className="inline-details capacity-detail"><summary>Last week’s work: {fleet.lastGrants.length} request{fleet.lastGrants.length === 1 ? '' : 's'}, {formatUnits(allocationTotal(fleet.lastWork))} CUw done</summary>
      {fleet.lastGrants.length ? <div className="table-scroll"><table className="compact-table"><caption className="visually-hidden">Work requests last week</caption>
        <thead><tr><th scope="col">Got / asked</th><th scope="col">Outcome</th></tr></thead>
        <tbody>{fleet.lastGrants.map(grant => <tr key={grant.requestId}><td>{formatUnits(grant.grantedWork)} / {formatUnits(grant.requestedWork)} CUw</td><td>{grant.reason || 'Covered'}</td></tr>)}</tbody></table></div>
        : <p className="small-note">No work has used compute yet.</p>}
      <p className="small-note"><strong>CU</strong> is capacity, <strong>CUw</strong> is one CU working for one week, <strong>MU</strong> is memory. Serving keeps spare capacity ready, but you pay GPU use only for work done.</p>
    </details>
  </>;
}

/** Operations → Capacity: one row of tabs. Status now and next week, the one form that rents and
 * allocates compute, then the forecast, costs, cloud sales and the operations staff who run owned hardware. */
export function CapacityScreen({ game, automation, view, canAct, onQueue, paused, requestedPanel, intent, requestId, onOpenPanel, onApplyPlan, onWithdraw }: StudioSectionScreenProps) {
  const entryTask = useStudioEntryTask() as StudioTaskId | null;
  const actions = useStudioTaskActions();
  const launch = useStudioLaunchSelection();
  const status = useMemo(() => selectCapacityStatus(game, CONTENT), [game]);
  const sections = getGameSectionVisibility(game, view);
  const reportsLock = getStudioPanelLock('capacity-forecast', sections), salesLock = getStudioPanelLock('cloud-sales', sections);
  const rootRef = useRef<HTMLDivElement>(null);
  const intentTask = intent?.kind === 'task' ? intent.task : null;
  const part = automation ? 'automation' : capacityPartFor(requestedPanel, intentTask ?? entryTask);
  const hireOperations = () => actions?.hireStaff ? actions.hireStaff('infrastructure', status.limit.kind === 'operations' ? status.limit.sentence : undefined) : onOpenPanel('people');
  // A panel id, deep link or task opens its tab, also when the same one is asked for again.
  const tabs = CAPACITY_TABS.filter(item => item.id !== 'staff' || status.operations);
  const [chosen, setTab] = useScreenTab<CapacityPart>(part, requestId + ':' + part);
  const tab = tabs.some(item => item.id === chosen) ? chosen : 'now';
  useTabForHashLinks(rootRef, id => tabs.find(item => CAPACITY_PART_IDS[item.id] === id)?.id ?? null, setTab);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const frame = window.requestAnimationFrame(() => {
      // The screen opens at its heading, with the row of tabs and the requested part under it.
      rootRef.current?.scrollIntoView({ block: 'start', behavior: 'auto' });
      rootRef.current?.querySelector<HTMLElement>('#' + CAPACITY_PART_IDS[part])?.focus({ preventScroll: true });
    });
    return () => window.cancelAnimationFrame(frame);
  }, [part, requestId]);

  /** One tab of the screen. Its heading repeats the tab, so only screen readers get it. */
  const part_ = (key: CapacityPart, children: ReactNode) =>
    <section className="capacity-part" {...screenPanel(CAPACITY_PART_IDS[key], tab === key)} tabIndex={-1} data-capacity-part={key} data-requested={part === key || undefined}>
      <h3 className="visually-hidden" id={CAPACITY_PART_IDS[key] + '-title'}>{CAPACITY_TABS.find(item => item.id === key)!.title}</h3>{children}</section>;

  return <div className="capacity-screen" ref={rootRef}>
    <header className="capacity-screen-heading"><h2>Capacity</h2><p>How much compute you have, where it goes, and what changes next week. Rent and allocate here; everything else that uses compute links back to this page.</p></header>
    <ScreenTabs label="Capacity" className="capacity-tabs" tabs={tabs} value={tab} onChange={setTab} panelId={id => CAPACITY_PART_IDS[id]} />
    {part_('now', <><CapacityNow status={status} week={game.week} onHireOperations={hireOperations} onOpenPanel={onOpenPanel} /><HardwareDetails game={game} /></>)}
    {part_('change', <><EvaluationRecovery game={game} canAct={canAct} onQueue={onQueue}/>{launch?.offerDraft && <div className="studio-journey-actions"><button type="button" className="studio-surface-button" onClick={() => onOpenPanel('product')}>Back to Basic Chat draft</button></div>}
      <CapacityChange game={game} canAct={canAct} paused={paused} onApplyPlan={onApplyPlan} onWithdraw={onWithdraw} /></>)}
    {part_('automation', tab==='automation' && <AutomationPart key={JSON.stringify(game.slices.products.operatingRules??null)} game={game} canAct={canAct} onQueue={onQueue} plans={()=>onOpenPanel('product')} />)}
    {part_('forecast', reportsLock ? <p className="planned-note">{reportsLock}</p> : <CapacityForecastSection game={game} canAct={canAct} onQueue={onQueue} />)}
    {part_('costs', reportsLock ? <p className="planned-note">{reportsLock}</p> : <CapacityCostsSection game={game} canAct={canAct} onQueue={onQueue} />)}
    {part_('sell', salesLock ? <p className="planned-note">{salesLock}</p> : <CloudSalesSection game={game} canAct={canAct} onQueue={onQueue} />)}
    {status.operations && part_('staff', <OperationsStaff status={status} onHire={hireOperations} />)}
  </div>;
}
