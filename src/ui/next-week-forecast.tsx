'use client';

import { useEffect, useId, useMemo, useState } from 'react';
import { AlertTriangle, ArrowRight, CheckCircle2, Clock3, RefreshCw, Server, Users, Wallet } from 'lucide-react';
import { CONTENT } from '../content/catalog';
import type { Allocation, GameState, StaffRole } from '../contracts/types';
import { RESOURCE_SCALE as U } from '../contracts/types';
import type { StudioBoundaryView, StudioPlanDraft, StudioPlanPreview, StudioRequestView } from '../contracts/wave25-studio';
import { STUDIO_PLAN_MAX_HIRES, STUDIO_PLAN_MAX_HIRES_PER_ROLE } from '../contracts/wave25-studio';
import { createStudioPlanDraft, describeQueuedPlanChanges, previewStudioPlan } from '../core/studio-planning';
import { allocationFitSentence, fitAllocationToCapacity } from '../modules/compute-allocation-fit';
import { formatMoney, formatUnits } from '../core/math';
import { getComputePools } from '../modules/compute-pools';
import { careerOutput, careerSalary, getEmployeeTeamSpecialty, teamSalary } from '../modules/staff-careers';
import { formatWorkPoints, WORK_POINT_LABELS } from '../modules/workforce-points';
import { parseFixed, parseWhole, ROLE_LABELS } from './components';
import { clampComputeAllocation, computeAllocationBounds, COMPUTE_ALLOCATION_STEP, snapComputeAllocationSlider } from '../core/compute-allocation-draft';

const FOUNDER_ROLES: readonly StaffRole[] = ['data', 'ml', 'research', 'infrastructure', 'commercial'];
const ALL_ROLES: readonly StaffRole[] = [...FOUNDER_ROLES, 'hardware'];
const ALLOCATIONS: readonly (keyof Allocation)[] = ['serving', 'development', 'research'];
const ALLOCATION_LABELS: Record<keyof Allocation, string> = { serving: 'Serving', development: 'Training & evaluation', research: 'Research' };

type FormDraft = {
  hires: Record<StaffRole, string>;
  cloud: string;
  allocation: Record<keyof Allocation, string>;
};
type PlannerInputView = 'compute' | 'people';
type PlannerEditorState = { inputView: PlannerInputView; form: FormDraft };

/** Changing the visible editor must keep exact strings, unfinished entries,
 * and the same draft object so it cannot invalidate an otherwise current quote. */
export function selectPlannerInputView<T extends { inputView: PlannerInputView }>(current: T, inputView: PlannerInputView): T {
  return current.inputView === inputView ? current : { ...current, inputView };
}

export interface StudioPlannerProps {
  game: GameState;
  canAct: boolean;
  paused: boolean;
  onApplyPlan: (draft: StudioPlanDraft, expectedSourceHash: string) => { accepted: boolean; message?: string };
  /** Context describes the selected constraint; it never changes draft values. */
  context?: { title: string; reason: string } | null;
}

function formFromPlan(plan: StudioPlanDraft): FormDraft {
  return {
    hires: Object.fromEntries(ALL_ROLES.map(role => [role, String(plan.hires[role] ?? 0)])) as FormDraft['hires'],
    cloud: String(plan.cloudCU / U),
    allocation: Object.fromEntries(ALLOCATIONS.map(category => [category, String(plan.allocation[category] / U)])) as FormDraft['allocation'],
  };
}

function parseForm(form: FormDraft, game: GameState): StudioPlanDraft | null {
  const cloud = parseWhole(form.cloud);
  const serving = parseFixed(form.allocation.serving, 9);
  const development = parseFixed(form.allocation.development, 9);
  const research = parseFixed(form.allocation.research, 9);
  const hires = Object.fromEntries(ALL_ROLES.map(role => [role, parseWhole(form.hires[role])])) as Record<StaffRole, number | null>;
  if (cloud === null || !Number.isSafeInteger(cloud * U) || serving === null || development === null || research === null || Object.values(hires).some(value => value === null)) return null;
  return { ...createStudioPlanDraft(game), hires: hires as Record<StaffRole, number>, cloudCU: cloud * U, allocation: { serving, development, research } };
}

type Review = { result: StudioPlanPreview; game: GameState; draft: StudioPlanDraft; signature: string };

function ComparedValue({ before, after, money = false, points = false, unit = '' }: { before: number; after: number; money?: boolean; points?: boolean; unit?: string }) {
  const format = money ? formatMoney : points ? formatWorkPoints : formatUnits;
  return <span className="studio-planner-compared"><span>{format(before)}{unit}</span><ArrowRight size={12} aria-label="changes to" /><strong>{format(after)}{unit}</strong></span>;
}

function isConstrained(request: StudioRequestView): boolean {
  return request.grantedWork < request.requestedWork || request.grantedMemory < request.requestedMemory
    || request.staff.some(staff => staff.granted < staff.requested);
}

export type StudioPlannerReportTab = 'costs' | 'team' | 'jobs' | 'pools';
const REPORT_TABS: readonly { id: StudioPlannerReportTab; label: string }[] = [
  { id: 'costs', label: 'Costs' }, { id: 'team', label: 'Team' }, { id: 'jobs', label: 'Jobs' }, { id: 'pools', label: 'Compute pools' },
];
const REPORT_PAGE_SIZE = 6;

function forecastWarnings(preview: StudioPlanPreview): string[] {
  const proposed = preview.proposed;
  if (!proposed) return preview.warnings;
  // The boundary selector appends an exact staffing sentence to its compute
  // reason. Show that staffing deficit once below, while keeping independent
  // compute/memory reasons and all before/after live-service warnings.
  const generatedRequestWarnings = new Set(proposed.requests.filter(isConstrained).map(request => `${request.label}: ${request.reason}`));
  const warnings = preview.warnings.filter(warning => !generatedRequestWarnings.has(warning));
  if (proposed.arrearsCents > 0) warnings.push(`${formatMoney(proposed.arrearsCents)} in bills would remain unpaid after next week.`);
  for (const request of proposed.requests.filter(isConstrained)) {
    const reason = plannerComputeReason(request);
    if (reason) warnings.push(`${request.label}: ${reason}`);
    else if (request.grantedWork < request.requestedWork) warnings.push(`${request.label} receives ${formatUnits(request.grantedWork)} of ${formatUnits(request.requestedWork)} CUw requested.`);
    if (request.requestedMemory > request.largestCompatibleMemory) warnings.push(`${request.label} needs ${formatUnits(request.requestedMemory)} MU together; the largest compatible pool has ${formatUnits(request.largestCompatibleMemory)} MU. Separate pools cannot combine their memory.`);
    else if (request.grantedMemory < request.requestedMemory) warnings.push(`${request.label} receives ${formatUnits(request.grantedMemory)} of ${formatUnits(request.requestedMemory)} MU requested.`);
    const shortages = request.staff.filter(staff => staff.granted < staff.requested);
    if (shortages.length) warnings.push(`${request.label} is short of ${shortages.map(staff => `${WORK_POINT_LABELS[staff.role]} points (${formatWorkPoints(staff.granted)} of ${formatWorkPoints(staff.requested)} available)`).join(', ')}.`);
  }
  for (const pool of proposed.pools) {
    if (pool.bottleneck) warnings.push(`${pool.name}: ${pool.bottleneck}`);
    else if (pool.nominalCU > 0 && pool.capacityCU < pool.nominalCU) warnings.push(`${pool.name} supplies ${formatUnits(pool.capacityCU)} of ${formatUnits(pool.nominalCU)} installed CU after hardware, staff, power and cooling limits.`);
  }
  return [...new Set(warnings)];
}

/** Remove only the selector's generated staff phrases. The structured staff
 * column/warning retains those values; arbitrary engine explanations survive. */
export function plannerComputeReason(request: StudioRequestView): string {
  let reason = request.reason;
  for (const staff of request.staff.filter(item => item.granted < item.requested)) {
    const phrase = `${WORK_POINT_LABELS[staff.role]}: ${formatWorkPoints(staff.granted)} of ${formatWorkPoints(staff.requested)} points allocated.`;
    reason = reason.split(phrase).join('');
  }
  return reason.replace(/\s+/g, ' ').trim();
}

/** One report at a time. Selection is controlled by the review owner so a new
 * automatic forecast never changes the player's chosen report. */
export function StudioPlannerReports({ baseline, proposed, tab, onTabChange }: {
  baseline: StudioBoundaryView; proposed: StudioBoundaryView; tab: StudioPlannerReportTab; onTabChange: (tab: StudioPlannerReportTab) => void;
}) {
  const reportId = useId();
  const [jobPage, setJobPage] = useState(0), [poolPage, setPoolPage] = useState(0);
  const staffDemand = (boundary: StudioBoundaryView, role: StaffRole) => boundary.requests.reduce((sum, request) => sum + request.staff.filter(staff => staff.role === role).reduce((total, staff) => total + staff.requested, 0), 0);
  const roles = ALL_ROLES.filter(role => baseline.workforce.capacity[role] > 0 || proposed.workforce.capacity[role] > 0 || staffDemand(proposed, role) > 0);
  const signedCount = proposed.commitments.privateHosted + proposed.commitments.customerHosted + proposed.commitments.assured;
  const jobsLastPage = Math.max(0, Math.ceil(proposed.requests.length / REPORT_PAGE_SIZE) - 1), selectedJobPage = Math.min(jobPage, jobsLastPage);
  const poolsLastPage = Math.max(0, Math.ceil(proposed.pools.length / REPORT_PAGE_SIZE) - 1), selectedPoolPage = Math.min(poolPage, poolsLastPage);
  const rows = [
    { label: 'Cash after next week', before: baseline.cashCents, after: proposed.cashCents },
    ...(baseline.arrearsCents > 0 || proposed.arrearsCents > 0 ? [{ label: 'Unpaid bills after next week', before: baseline.arrearsCents, after: proposed.arrearsCents }] : []),
    { label: 'Weekly base costs', before: baseline.weeklyBaseCostCents, after: proposed.weeklyBaseCostCents },
    { label: 'Employee payroll', before: baseline.payrollCents, after: proposed.payrollCents },
    { label: 'Cloud rent', before: baseline.cloudRentCents, after: proposed.cloudRentCents },
    { label: 'Next-week revenue', before: baseline.revenueCents, after: proposed.revenueCents },
    { label: 'Next-week operating expenses', before: baseline.operatingExpenseCents, after: proposed.operatingExpenseCents },
  ];
  const pagination = (kind: 'jobs' | 'pools', selected: number, last: number, total: number, onPage: (page: number) => void) => total > REPORT_PAGE_SIZE && <div className="resource-plan-pagination" aria-label={kind === 'jobs' ? 'Job pages' : 'Compute pool pages'}>
    <span>{selected * REPORT_PAGE_SIZE + 1}–{Math.min(total, (selected + 1) * REPORT_PAGE_SIZE)} of {total} {kind}</span>
    <div><button type="button" disabled={selected === 0} onClick={() => onPage(selected - 1)} aria-label={'Previous ' + kind}>Previous</button><button type="button" disabled={selected === last} onClick={() => onPage(selected + 1)} aria-label={'Next ' + kind}>Next</button></div>
  </div>;
  return <section className="resource-plan-reports" aria-label="Forecast reports">
    <div className="resource-plan-report-tabs" role="tablist" aria-label="Forecast report">
      {REPORT_TABS.map((item, index) => <button type="button" key={item.id} role="tab" id={reportId + '-' + item.id} aria-selected={tab === item.id} aria-controls={reportId + '-panel'} tabIndex={tab === item.id ? 0 : -1} onClick={() => onTabChange(item.id)} onKeyDown={event => {
        const nextIndex = event.key === 'ArrowRight' ? (index + 1) % REPORT_TABS.length : event.key === 'ArrowLeft' ? (index + REPORT_TABS.length - 1) % REPORT_TABS.length : event.key === 'Home' ? 0 : event.key === 'End' ? REPORT_TABS.length - 1 : null;
        if (nextIndex === null) return;
        event.preventDefault(); onTabChange(REPORT_TABS[nextIndex].id);
        event.currentTarget.parentElement?.querySelectorAll<HTMLButtonElement>('[role="tab"]')[nextIndex]?.focus();
      }}>{item.label}</button>)}
    </div>
    <div id={reportId + '-panel'} role="tabpanel" aria-labelledby={reportId + '-' + tab} tabIndex={0} className="resource-plan-report">
      {tab === 'costs' && <><h4>Cash and ongoing costs</h4><p className="studio-planner-note">Both next-week estimates include actions already queued.</p><div className="table-scroll"><table className="resource-plan-table"><caption>Next-week finances</caption><thead><tr><th scope="col">Measure</th><th scope="col">Current plan</th><th scope="col">New plan</th></tr></thead><tbody>{rows.map(row => <tr key={row.label}><th scope="row">{row.label}</th><td>{formatMoney(row.before)}</td><td><strong>{formatMoney(row.after)}</strong></td></tr>)}</tbody></table></div><p className="studio-planner-note">Base costs include salaries and cloud rent. Running expenses also include GPU use and other charges for that week.</p></>}
      {tab === 'team' && <><h4>Weekly points and planned work</h4><p className="studio-planner-note">{proposed.workforce.ready} ready employee{proposed.workforce.ready === 1 ? '' : 's'} · {proposed.workforce.onboarding} onboarding. Point totals include the founder.</p><div className="table-scroll"><table className="resource-plan-table"><caption>Week {proposed.week} workforce</caption><thead><tr><th scope="col">Role</th><th scope="col">Available points<br />Current / new</th><th scope="col">Needed points</th><th scope="col">Allocated points<br />Current / new</th></tr></thead><tbody>{roles.map(role => <tr key={role} className={staffDemand(proposed, role) > proposed.workforce.granted[role] ? 'is-constrained' : ''}><th scope="row">{WORK_POINT_LABELS[role]}</th><td><ComparedValue before={baseline.workforce.capacity[role]} after={proposed.workforce.capacity[role]} points /></td><td>{formatWorkPoints(staffDemand(proposed, role))}</td><td><ComparedValue before={baseline.workforce.granted[role]} after={proposed.workforce.granted[role]} points /></td></tr>)}</tbody></table></div><p className="studio-planner-note">Jobs draw matching points automatically. Training also needs GPUs and memory. Unused points expire at the end of the week.</p></>}
      {tab === 'jobs' && <><h4>Jobs and customer contracts</h4>{signedCount > 0 ? <div className="resource-plan-contracts" aria-label="Customer contracts"><strong>{signedCount} signed contract{signedCount === 1 ? '' : 's'}</strong><span>{proposed.commitments.privateHosted} private-hosted · {proposed.commitments.customerHosted} customer-hosted · {proposed.commitments.assured} assured API</span><span>{formatUnits(proposed.commitments.reservedWorkCUw)} CUw reserved · {formatWorkPoints(proposed.commitments.supportFte)} business support points / week</span></div> : <p className="studio-planner-note">No signed customer contracts.</p>}
        {proposed.requests.length > 0 ? <><div className="table-scroll"><table className="resource-plan-table resource-plan-jobs"><caption>Work and memory by job</caption><thead><tr><th scope="col">Job</th><th scope="col">CUw available / needed</th><th scope="col">MU available / needed</th><th scope="col">Staff points</th><th scope="col">Pool and outcome</th></tr></thead><tbody>{proposed.requests.slice(selectedJobPage * REPORT_PAGE_SIZE, (selectedJobPage + 1) * REPORT_PAGE_SIZE).map(request => {
          const before = baseline.requests.find(item => item.id === request.id);
          return <tr key={request.id} className={isConstrained(request) ? 'is-constrained' : ''}><th scope="row">{request.label}<small>{request.liveServing ? 'Live service' : ALLOCATION_LABELS[request.category] ?? request.category}</small></th><td><strong>{formatUnits(request.grantedWork)} / {formatUnits(request.requestedWork)}</strong><small>{formatUnits(request.physicalWork)} physical CUw</small><small>Current plan: {before ? formatUnits(before.grantedWork) + ' CUw' : 'New job'}</small></td><td>{formatUnits(request.grantedMemory)} / {formatUnits(request.requestedMemory)}<small>Largest pool: {formatUnits(request.largestCompatibleMemory)} MU</small></td><td>{request.staff.length ? request.staff.map(staff => <span key={staff.role} className="resource-plan-staff-fact">{WORK_POINT_LABELS[staff.role]}: {formatWorkPoints(staff.granted)} / {formatWorkPoints(staff.requested)}</span>) : 'None required'}</td><td>{request.poolName ?? (request.requestedWork === 0 && request.requestedMemory === 0 ? 'No compute required' : 'No suitable pool')}<small>{plannerComputeReason(request) || (isConstrained(request) ? 'Resource shortage' : 'Covered')}</small></td></tr>;
        })}</tbody></table></div>{pagination('jobs', selectedJobPage, jobsLastPage, proposed.requests.length, setJobPage)}</> : <p className="studio-planner-note">No active jobs need resources next week. Extra capacity will be ready for your next project.</p>}</>}
      {tab === 'pools' && <><h4>Connected compute pools</h4><p className="studio-planner-note">Each job must fit in one compatible pool. Separate pools cannot combine their memory.</p><div className="table-scroll"><table className="resource-plan-table"><caption>Next-week hardware capacity</caption><thead><tr><th scope="col">Pool</th><th scope="col">Usable CU<br />Current / new</th><th scope="col">Memory</th><th scope="col">Coverage</th></tr></thead><tbody>{proposed.pools.slice(selectedPoolPage * REPORT_PAGE_SIZE, (selectedPoolPage + 1) * REPORT_PAGE_SIZE).map(pool => {
        const before = baseline.pools.find(item => item.id === pool.id);
        return <tr key={pool.id}><th scope="row">{pool.name}<small>{pool.ownership === 'cloud' ? 'Cloud' : 'Owned'} · {formatUnits(pool.nominalCU)} nominal CU</small></th><td><ComparedValue before={before?.capacityCU ?? 0} after={pool.capacityCU} /><small>{pool.bottleneck}</small></td><td>{formatUnits(pool.memoryMU)} MU</td><td>{pool.ownership === 'owned' ? <><span className="resource-plan-staff-fact">Staff {Number((pool.staffCoverageBps / 100).toFixed(1))}%</span><span className="resource-plan-staff-fact">Power {Number((pool.powerCoverageBps / 100).toFixed(1))}%</span><span className="resource-plan-staff-fact">Cooling {Number((pool.coolingCoverageBps / 100).toFixed(1))}%</span></> : 'Included in rental'}</td></tr>;
      })}</tbody></table></div>{pagination('pools', selectedPoolPage, poolsLastPage, proposed.pools.length, setPoolPage)}<p className="studio-planner-note">Usable capacity depends on ready racks, staff, power and cooling. Parked racks and equipment awaiting installation cannot work.</p></>}
    </div>
  </section>;
}

/** The reviewed forecast stays separate from the editable draft. Rendering this
 * summary never recomputes the boundary or submits any of its changes. */
export function StudioPlannerReview({ preview, stale = false, companyChanged = false, applied = false, canAct, paused, previewing = false, onApply, reportTab, onReportTabChange }: {
  preview: StudioPlanPreview; stale?: boolean; companyChanged?: boolean; applied?: boolean;
  canAct: boolean; paused: boolean; previewing?: boolean; onApply: () => void;
  reportTab?: StudioPlannerReportTab; onReportTabChange?: (tab: StudioPlannerReportTab) => void;
}) {
  const [localReportTab, setLocalReportTab] = useState<StudioPlannerReportTab>('costs');
  const proposed = preview.proposed;
  const constrainedJobs = proposed?.requests.filter(isConstrained) ?? [];
  const services = proposed?.requests.filter(request => request.liveServing) ?? [];
  const constrainedServices = services.filter(isConstrained);
  const unchanged = !preview.valid && preview.changes.length === 0 && proposed !== null;
  const warnings = forecastWarnings(preview);
  return <>
    <div className="resource-plan-decision">
    <div className="studio-planner-preview-heading"><h3>Week {preview.effectiveWeek} forecast</h3><span className={'studio-planner-review-state ' + (applied ? 'is-ready' : stale || previewing ? 'is-stale' : preview.valid || unchanged ? 'is-ready' : 'is-blocked')}>{applied ? 'Queued' : stale || previewing ? 'Updating forecast' : unchanged ? 'Current settings' : preview.valid ? 'Ready to apply' : 'Plan blocked'}</span></div>
    {stale && !applied && <p className="studio-planner-note" role="status"><RefreshCw size={16} />{companyChanged ? 'The company changed. The forecast updates automatically before you apply.' : 'Your inputs changed. Updating the forecast automatically.'}</p>}
    {!preview.valid && !stale && <p className={unchanged ? 'studio-planner-note' : 'studio-planner-alert'} role="status">{!unchanged && <AlertTriangle size={17} />}{unchanged ? 'Adjust hiring or compute to see the effect on next week. There are no changes to apply yet.' : preview.reason ?? 'This plan cannot be applied.'}</p>}
    <div className="studio-planner-costs studio-planner-summary" role="group" aria-label="Plan impact">
      <div><Wallet size={17} /><span>Upfront cost<strong>{formatMoney(preview.upfrontCostCents)}</strong></span></div>
      <div><Clock3 size={17} /><span>Weekly cost change<strong>{preview.weeklyCostDeltaCents > 0 ? '+' : ''}{formatMoney(preview.weeklyCostDeltaCents)}</strong></span></div>
      <div><Wallet size={17} /><span>Cash after next week<strong>{proposed ? formatMoney(proposed.cashCents) : 'Unavailable'}</strong>{proposed && proposed.arrearsCents > 0 && <small>{formatMoney(proposed.arrearsCents)} unpaid bills</small>}</span></div>
      <div>{constrainedJobs.length ? <AlertTriangle size={17} /> : <CheckCircle2 size={17} />}<span>Constrained jobs<strong>{proposed ? constrainedJobs.length : 'Unavailable'}</strong>{proposed && <small>of {proposed.requests.length} scheduled requests</small>}</span></div>
      <div><Server size={17} /><span>Live service capacity<strong>{!proposed ? 'Unavailable' : services.length ? (services.length - constrainedServices.length) + ' / ' + services.length + ' covered' : 'None active'}</strong></span></div>
    </div>
    {warnings.length > 0 && <div className="studio-planner-warnings" aria-label="Plan constraints and warnings"><h4><AlertTriangle size={16} />What needs attention</h4><ul>{warnings.map((warning, index) => <li key={index}>{warning}</li>)}</ul></div>}
    {preview.changes.length > 0 && <div className="resource-plan-changes" aria-label="Planned changes"><strong>{preview.changes.length} planned change{preview.changes.length === 1 ? '' : 's'}</strong><ul>{preview.changes.map((change, index) => <li key={index}>{change}</li>)}</ul></div>}
    <div className="studio-planner-apply"><p>Queue all changes for Week {preview.effectiveWeek}. The game stays paused until you resume or step forward.</p><button type="button" className="studio-primary" onClick={onApply} disabled={!preview.valid || stale || !canAct || !paused || previewing || applied}><CheckCircle2 size={16} />{applied ? 'Plan queued' : 'Apply plan for Week ' + preview.effectiveWeek}</button></div>
    </div>
    {preview.baseline && proposed && <StudioPlannerReports baseline={preview.baseline} proposed={proposed} tab={reportTab ?? localReportTab} onTabChange={onReportTabChange ?? setLocalReportTab} />}
  </>;
}

/** A planning draft is local UI state; only the reviewed atomic command reaches the campaign. */
export function StudioPlanner({ game, canAct, paused, onApplyPlan, context }: StudioPlannerProps) {
  const [{ form, inputView }, setEditor] = useState<PlannerEditorState>(() => ({ form: formFromPlan(createStudioPlanDraft(game)), inputView: 'compute' }));
  const [draftSource, setDraftSource] = useState(game);
  const [review, setReview] = useState<Review | null>(null);
  const [previewing, setPreviewing] = useState(false);
  const [message, setMessage] = useState('');
  const [applied, setApplied] = useState(false);
  const [peopleView, setPeopleView] = useState<'team' | 'hiring'>('team');
  const [rosterPage, setRosterPage] = useState(0);
  const [reportTab, setReportTab] = useState<StudioPlannerReportTab>('costs');

  const draft = useMemo(() => parseForm(form, game), [form, game]);
  const signature = useMemo(() => JSON.stringify(form), [form]);
  const stale = !!review && (review.game !== game || review.signature !== signature);
  const company = game.slices.company.companies[game.playerCompanyId];
  const fleet = game.slices.compute.fleets[game.playerCompanyId];
  const pools = useMemo(() => getComputePools(game, game.playerCompanyId, CONTENT), [game]);
  const usableOwnedCU = pools.filter(pool => pool.ownership === 'owned').reduce((sum, pool) => sum + pool.capacityCU, 0);
  const members = Object.values(game.slices.company.staff).filter(member => member.companyId === game.playerCompanyId).sort((a, b) => a.role.localeCompare(b.role) || a.id.localeCompare(b.id));
  const rosterLastPage = Math.max(0, Math.ceil(members.length / REPORT_PAGE_SIZE) - 1), selectedRosterPage = Math.min(rosterPage, rosterLastPage);
  const plannedHires = Object.values(form.hires).reduce((sum, value) => sum + (parseWhole(value) ?? 0), 0);
  const completedResearch = game.slices.research.completedByCompany[game.playerCompanyId] ?? [];
  const eligibleHire = (role: typeof CONTENT.staff[number]) => !role.availableOnResearchEntry || completedResearch.includes(role.availableOnResearchEntry)
    || Object.values(game.slices.research.projects).some(project => project.companyId === game.playerCompanyId && project.researchId === role.availableOnResearchEntry);
  const inputsLocked = !canAct || applied;
  const enteredCloudCU = parseWhole(form.cloud);
  const plannedCloudCU = enteredCloudCU === null || !Number.isSafeInteger(enteredCloudCU * U) ? null : enteredCloudCU * U;
  const plannedCapacity = (plannedCloudCU ?? fleet.cloudCU) + fleet.ownedCU;
  const allocation: Allocation = { serving: parseFixed(form.allocation.serving, 9) ?? 0, development: parseFixed(form.allocation.development, 9) ?? 0, research: parseFixed(form.allocation.research, 9) ?? 0 };
  const allocationBounds = computeAllocationBounds(plannedCapacity, allocation);
  const queuedChanges = useMemo(() => describeQueuedPlanChanges(game, CONTENT), [game]);

  function setForm(update: FormDraft | ((current: FormDraft) => FormDraft)) {
    setEditor(current => {
      const form = typeof update === 'function' ? update(current.form) : update;
      return form === current.form ? current : { ...current, form };
    });
  }

  function setInputView(next: PlannerInputView) { setEditor(current => selectPlannerInputView(current, next)); }

  // Projection still runs the authoritative weekly boundary on an isolated
  // snapshot. Debouncing keeps editable controls responsive; a changed draft
  // or company makes the previous quote stale immediately and cancels its work.
  useEffect(() => {
    if (!draft || !canAct || !paused || applied) { setPreviewing(false); return; }
    let cancelled = false;
    const reviewedDraft = structuredClone(draft), reviewedGame = game, reviewedSignature = signature;
    setPreviewing(true); setMessage('');
    const timer = window.setTimeout(() => {
      try {
        const result = previewStudioPlan(reviewedGame, reviewedDraft, CONTENT);
        if (!cancelled) setReview({ result, game: reviewedGame, draft: reviewedDraft, signature: reviewedSignature });
      } catch (error) {
        if (!cancelled) { setReview(null); setMessage(error instanceof Error ? error.message : 'This forecast could not be calculated. Your company is unchanged.'); }
      } finally { if (!cancelled) setPreviewing(false); }
    }, 180);
    return () => { cancelled = true; window.clearTimeout(timer); };
  }, [draft, game, signature, canAct, paused, applied]);

  function setAllocation(category: keyof Allocation, value: number) {
    setForm(current => {
      const next = String(value / U);
      return current.allocation[category] === next ? current : { ...current, allocation: { ...current.allocation, [category]: next } };
    });
  }

  function refresh() {
    setForm(formFromPlan(createStudioPlanDraft(game))); setDraftSource(game); setReview(null); setMessage('Draft refreshed from your company.'); setApplied(false);
  }

  function apply() {
    if (!review || stale || !review.result.valid || !canAct || !paused || previewing || applied) return;
    const result = onApplyPlan(review.draft, review.result.sourceHash);
    setMessage(result.message ?? (result.accepted ? `Plan queued for Week ${review.result.effectiveWeek}.` : 'This plan could not be applied. Review it again.'));
    if (result.accepted) setApplied(true);
  }

  return <section className="studio-planner" aria-label="Workforce and compute plan" aria-busy={previewing}>
    <div className="studio-planner-heading"><div><h2>Plan resources</h2><p>Adjust hiring and compute. Next week’s cost and capacity update automatically; apply once when you’re ready.</p></div><button type="button" onClick={refresh} disabled={!canAct}><RefreshCw size={14} />Reset to current settings</button></div>
    {context && <aside className="studio-planner-context" aria-label="Selected resource constraint"><p className="studio-journey-eyebrow">REVIEW RESOURCES FOR</p><h3>{context.title}</h3><p>{context.reason}</p><p className="studio-planner-note">Your earlier choices are kept while you plan. Review the costs before confirming hires or compute changes.</p></aside>}
    {queuedChanges.length > 0 && !applied && <aside className="studio-planner-context" aria-label="Queued changes in this draft"><p className="studio-planner-note">This draft starts from your queued changes. Applying the plan replaces them with one plan.</p><ul>{queuedChanges.map((change, index) => <li key={index} className="small-note">{change}</li>)}</ul></aside>}
    {!paused && <p className="studio-planner-alert" role="status"><Clock3 size={16} />Pause the game to calculate and apply this plan. Your choices will stay here.</p>}
    {draftSource !== game && (!review || review.game !== game) && !applied && <p className="studio-planner-note" role="status">Your company changed while you were planning. Your edits are kept and the forecast refreshes automatically while paused. Reset to use the current settings.</p>}
    {applied && <p className="studio-planner-success" role="status"><CheckCircle2 size={18} /><span>{message} Reset to current settings to make another plan.</span></p>}

    <div className="resource-plan-workspace">
    <div className="resource-plan-inputs">
    <div className="resource-plan-input-modes" role="group" aria-label="Resource controls"><button type="button" aria-pressed={inputView === 'compute'} aria-controls="studio-plan-compute-editor" onClick={() => setInputView('compute')}>Compute</button><button type="button" aria-pressed={inputView === 'people'} aria-controls="studio-plan-people-editor" onClick={() => setInputView('people')}>People{plannedHires > 0 ? ' · ' + plannedHires + ' hires planned' : ''}</button></div>
    <div className="studio-planner-editors">
      <section className="studio-planner-card" id="studio-plan-people-editor" aria-labelledby="studio-plan-people-title" hidden={inputView !== 'people'}>
        <div className="studio-planner-card-title"><Users size={19} /><div><h3 id="studio-plan-people-title">People</h3><p>Your team generates points for active projects each week.</p></div></div>
        <p className="studio-planner-note">The founder automatically contributes up to {formatWorkPoints(company.founderFte)} points per week wherever the team needs help.</p>
        <div className="resource-plan-people-modes" role="group" aria-label="People planning view"><button type="button" aria-pressed={peopleView === 'team'} onClick={() => setPeopleView('team')}>Current team · {members.length} employees</button><button type="button" aria-pressed={peopleView === 'hiring'} onClick={() => setPeopleView('hiring')}>Hiring{plannedHires > 0 ? ' · ' + plannedHires + ' planned' : ''}</button></div>
        {peopleView === 'team' ? <section className="resource-plan-roster" aria-label="Current team output">
          {members.length > 0 ? <><p className="studio-planner-note">{members.filter(member => member.readyWeek <= game.week).length} ready · {members.filter(member => member.readyWeek > game.week).length} onboarding. Employee points join the founder’s weekly supply.</p>
            {members.slice(selectedRosterPage * REPORT_PAGE_SIZE, (selectedRosterPage + 1) * REPORT_PAGE_SIZE).map((member, index) => <div className="studio-planner-input-row" key={member.id}><span><strong>{ROLE_LABELS[member.role]} {selectedRosterPage * REPORT_PAGE_SIZE + index + 1}</strong>
              <small>{member.readyWeek > game.week ? 'Onboarding · ready Week ' + member.readyWeek : 'Ready'} · {formatMoney(careerSalary(member, CONTENT.staff.find(role => role.id === member.role)!.weeklyCents, getEmployeeTeamSpecialty(game, member)))}/week</small>
              <small>{Object.entries(careerOutput(member, member.career?.experience, getEmployeeTeamSpecialty(game, member))).filter(([, amount]) => amount > 0).map(([role, amount]) => formatWorkPoints(amount) + ' ' + WORK_POINT_LABELS[role as StaffRole]).join(' · ')} points / week{member.readyWeek > game.week ? ' after onboarding' : ''}</small>
            </span></div>)}
            {members.length > REPORT_PAGE_SIZE && <div className="resource-plan-pagination" aria-label="Team roster pages"><span>{selectedRosterPage * REPORT_PAGE_SIZE + 1}–{Math.min(members.length, (selectedRosterPage + 1) * REPORT_PAGE_SIZE)} of {members.length} employees</span><div><button type="button" aria-label="Previous employees" disabled={selectedRosterPage === 0} onClick={() => setRosterPage(selectedRosterPage - 1)}>Previous</button><button type="button" aria-label="Next employees" disabled={selectedRosterPage === rosterLastPage} onClick={() => setRosterPage(selectedRosterPage + 1)}>Next</button></div></div>}
          </> : <p className="studio-planner-note">The founder is your current team. Open Hiring to add specialists; recruiting and weekly pay appear in the live forecast before you apply.</p>}
          {plannedHires > 0 && <p className="studio-planner-note"><strong>{plannedHires} hires in this draft.</strong> Open Hiring to edit them. They join only after you apply the plan and advance the week.</p>}
        </section> : <section className="resource-plan-hiring" aria-label="Planned hiring"><p className="studio-planner-note">Plan up to {STUDIO_PLAN_MAX_HIRES_PER_ROLE} hires per role and {STUDIO_PLAN_MAX_HIRES} total. Salaries start during onboarding; points become available afterward.</p>{CONTENT.staff.map(role => <label className="studio-planner-input-row" htmlFor={'studio-plan-hire-' + role.id} key={role.id}><span>{role.name}<small>{eligibleHire(role) ? `${formatMoney(role.recruitmentCents)} recruiting · ${formatMoney(teamSalary(role.weeklyCents, getEmployeeTeamSpecialty(game, { companyId: game.playerCompanyId, role: role.id })))}/week · ${role.onboardingWeeks} weeks onboarding` : 'Requires Chip feasibility research'}</small></span><span className="studio-planner-unit"><input id={'studio-plan-hire-' + role.id} type="number" min="0" max={STUDIO_PLAN_MAX_HIRES_PER_ROLE} step="1" inputMode="numeric" value={form.hires[role.id]} disabled={inputsLocked || !eligibleHire(role)} onChange={event => setForm(current => ({ ...current, hires: { ...current.hires, [role.id]: event.target.value } }))} /><span>hires</span></span></label>)}</section>}
      </section>

      <section className="studio-planner-card" id="studio-plan-compute-editor" aria-labelledby="studio-plan-compute-title" hidden={inputView !== 'compute'}>
        <div className="studio-planner-card-title"><Server size={19} /><div><h3 id="studio-plan-compute-title">Compute</h3><p>Rent GPUs, then choose how much each type of work can use.</p></div></div>
        <dl className="studio-planner-current-capacity"><div><dt>Current rented capacity</dt><dd>{formatUnits(fleet.cloudCU)} CU</dd></div><div><dt>Currently usable owned capacity</dt><dd>{formatUnits(usableOwnedCU)} CU</dd></div><div><dt>Memory occupied / total</dt><dd>{formatUnits(fleet.occupiedMemoryMU)} / {formatUnits(fleet.memoryMU)} MU</dd></div></dl>
        <fieldset className="studio-planner-fieldset"><legend>Cloud rental</legend><label className="studio-planner-input-row" htmlFor="studio-plan-cloud"><span>Total rented capacity<small>Available from the start of next week</small></span><span className="studio-planner-unit"><input id="studio-plan-cloud" type="number" min="0" max={CONTENT.firstSale.maxCloudCU / U} step="1" inputMode="numeric" value={form.cloud} disabled={inputsLocked} onChange={event => setForm(current => ({ ...current, cloud: event.target.value }))} /><span>CU</span></span></label><p className="studio-planner-note">You pay rent on all rented capacity, even when it sits idle.</p></fieldset>
        <fieldset className="studio-planner-fieldset"><legend>Maximum compute for each type of work</legend>
          <p className="studio-planner-note" role="status">{formatUnits(allocationBounds.totalCU)} / {formatUnits(plannedCapacity)} CU allocated · {formatUnits(allocationBounds.freeCU)} CU free.{allocationBounds.excessCU > 0 ? ' ' + (allocationFitSentence(allocation, fitAllocationToCapacity(allocation, plannedCapacity), plannedCapacity) || '') : allocationBounds.freeCU === 0 ? ' Lower one workload to free capacity for another.' : ''}</p>
          <div className="compute-allocation-controls">{ALLOCATIONS.map(category => {
            const maximumCU = allocationBounds.maximumCU[category], sliderValue = Math.min(allocation[category], maximumCU);
            const helperId = 'studio-plan-allocation-' + category + '-help';
            return <div className="compute-allocation-row" key={category}>
              <div className="compute-allocation-heading"><label htmlFor={'studio-plan-allocation-' + category + '-slider'}>{ALLOCATION_LABELS[category]}</label><span className="unit-input"><input id={'studio-plan-allocation-' + category} aria-label={'Planned ' + ALLOCATION_LABELS[category].toLowerCase() + ' exact CU'} aria-describedby={helperId} type="number" min="0" max={maximumCU / U} step="0.25" inputMode="decimal" value={form.allocation[category]} disabled={inputsLocked} onChange={event => {
                const raw = event.target.value, parsed = parseFixed(raw, 9);
                const bounded = parsed === null ? null : clampComputeAllocation(plannedCapacity, allocation, category, parsed);
                setForm(current => ({ ...current, allocation: { ...current.allocation, [category]: parsed === null || parsed === bounded ? raw : String(bounded! / U) } }));
              }} /><span>CU</span></span></div>
              <p className="small-note" id={helperId}>{category === 'serving' ? 'Customers and signed contracts' : category === 'development' ? 'Training, testing, and installing upgrades' : 'Discovery and research work'}</p>
              <input id={'studio-plan-allocation-' + category + '-slider'} type="range" min="0" max={maximumCU / U} step="any" value={sliderValue / U} aria-label={'Planned ' + ALLOCATION_LABELS[category].toLowerCase() + ' allocation'} aria-valuetext={String(sliderValue / U) + ' CU'} aria-describedby={helperId} disabled={inputsLocked || plannedCloudCU === null || maximumCU === 0} onChange={event => setAllocation(category, snapComputeAllocationSlider(plannedCapacity, allocation, category, Number(event.target.value) * U))} onKeyDown={event => {
                const delta = event.key === 'ArrowRight' || event.key === 'ArrowUp' ? COMPUTE_ALLOCATION_STEP : event.key === 'ArrowLeft' || event.key === 'ArrowDown' ? -COMPUTE_ALLOCATION_STEP : null;
                const requested = event.key === 'Home' ? 0 : event.key === 'End' ? maximumCU : delta === null ? null : sliderValue + delta;
                if (requested !== null) { event.preventDefault(); setAllocation(category, clampComputeAllocation(plannedCapacity, allocation, category, requested)); }
              }} />
              <div className="compute-allocation-scale" aria-hidden="true"><span>0 CU</span><span>{allocationBounds.excessCU > 0 ? formatUnits(maximumCU) + ' CU current amount · reduce to fit' : formatUnits(maximumCU) + ' CU available'}</span></div>
            </div>;
          })}</div>
        </fieldset>
        <div className="studio-planner-units"><h4>What the units mean</h4><p><strong>CU</strong> measures GPU capacity. <strong>CUw</strong> measures compute work over time. <strong>MU</strong> measures memory. A job needs enough memory in one compatible hardware pool.</p></div>
      </section>
    </div>
    </div>

    <aside className="resource-plan-forecast" aria-label="Live resource forecast">
    {!applied && <p className="studio-planner-note" role="status" aria-live="polite">{!draft ? 'Complete the values to calculate the forecast.' : !paused ? 'The forecast resumes when the game is paused.' : previewing || !review || stale ? 'Updating next week’s forecast…' : 'Forecast is current. It includes queued actions and customer contracts.'}</p>}
    {!draft && <p className="studio-planner-error" role="status">Use whole numbers for rented CU and new hires. All values must be zero or higher.</p>}
    {message && !applied && <p className="studio-planner-note" role="status">{message}</p>}

    {review && draft && <section className={'studio-planner-preview ' + (stale && !applied ? 'is-stale' : '')} aria-label={'Plan forecast for Week ' + review.result.effectiveWeek}>
      <StudioPlannerReview preview={review.result} stale={stale} companyChanged={review.game !== game} applied={applied} canAct={canAct} paused={paused} previewing={previewing} onApply={apply} reportTab={reportTab} onReportTabChange={setReportTab} />
    </section>}
    </aside>
    </div>
  </section>;
}
