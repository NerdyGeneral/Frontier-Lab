'use client';

import { useId, useState } from 'react';
import { ArrowRight } from 'lucide-react';
import type { Allocation, StaffRole } from '../contracts/types';
import type { StudioBoundaryView, StudioPlanPreview, StudioRequestView } from '../contracts/wave25-studio';
import { formatMoney, formatUnits } from '../core/math';
import { formatWorkPoints, WORK_POINT_LABELS } from '../modules/workforce-points';

/* The next-week forecast the Capacity screen shows before a compute change is confirmed:
 * the real weekly boundary run once on a private copy, with and without the change. */

const ALL_ROLES: readonly StaffRole[] = ['data', 'ml', 'research', 'infrastructure', 'commercial', 'hardware'];
const ALLOCATION_LABELS: Record<keyof Allocation, string> = { serving: 'Serving', development: 'Training & evaluation', research: 'Research' };

function ComparedValue({ before, after, money = false, points = false, unit = '' }: { before: number; after: number; money?: boolean; points?: boolean; unit?: string }) {
  const format = money ? formatMoney : points ? formatWorkPoints : formatUnits;
  return <span className="studio-planner-compared"><span>{format(before)}{unit}</span><ArrowRight size={12} aria-label="changes to" /><strong>{format(after)}{unit}</strong></span>;
}

function isConstrained(request: StudioRequestView): boolean {
  return request.grantedWork < request.requestedWork || request.grantedMemory < request.requestedMemory
    || request.staff.some(staff => staff.granted < staff.requested);
}

export type NextWeekReportTab = 'costs' | 'team' | 'jobs' | 'pools';
const REPORT_TABS: readonly { id: NextWeekReportTab; label: string }[] = [
  { id: 'costs', label: 'Costs' }, { id: 'team', label: 'Team' }, { id: 'jobs', label: 'Jobs' }, { id: 'pools', label: 'Compute pools' },
];
const REPORT_PAGE_SIZE = 6;

/** Everything in a next-week forecast that needs attention, each said once. */
export function nextWeekWarnings(preview: StudioPlanPreview): string[] {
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
export function NextWeekReports({ baseline, proposed, tab, onTabChange }: {
  baseline: StudioBoundaryView; proposed: StudioBoundaryView; tab: NextWeekReportTab; onTabChange: (tab: NextWeekReportTab) => void;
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
      {tab === 'pools' && <><h4>Connected compute pools</h4><p className="studio-planner-note">{proposed.pools.some(pool => pool.linkedMemoryMU)
        ? 'Linked fast-fabric pools share memory for training, evaluation and research. Serving, and every job in cloud or unlinked pools, must fit in one pool.'
        : 'Each job must fit in one compatible pool. Separate pools cannot combine their memory.'}</p><div className="table-scroll"><table className="resource-plan-table"><caption>Next-week hardware capacity</caption><thead><tr><th scope="col">Pool</th><th scope="col">Usable CU<br />Current / new</th><th scope="col">Memory</th><th scope="col">Coverage</th></tr></thead><tbody>{proposed.pools.slice(selectedPoolPage * REPORT_PAGE_SIZE, (selectedPoolPage + 1) * REPORT_PAGE_SIZE).map(pool => {
        const before = baseline.pools.find(item => item.id === pool.id);
        return <tr key={pool.id}><th scope="row">{pool.name}<small>{pool.ownership === 'cloud' ? 'Cloud' : 'Owned'} · {formatUnits(pool.nominalCU)} nominal CU</small></th><td><ComparedValue before={before?.capacityCU ?? 0} after={pool.capacityCU} /><small>{pool.bottleneck}</small></td><td>{formatUnits(pool.memoryMU)} MU{!!pool.linkedMemoryMU && <small>+{formatUnits(pool.linkedMemoryMU)} MU linked</small>}</td><td>{pool.ownership === 'owned' ? <><span className="resource-plan-staff-fact">Staff {Number((pool.staffCoverageBps / 100).toFixed(1))}%</span><span className="resource-plan-staff-fact">Power {Number((pool.powerCoverageBps / 100).toFixed(1))}%</span><span className="resource-plan-staff-fact">Cooling {Number((pool.coolingCoverageBps / 100).toFixed(1))}%</span></> : 'Included in rental'}</td></tr>;
      })}</tbody></table></div>{pagination('pools', selectedPoolPage, poolsLastPage, proposed.pools.length, setPoolPage)}<p className="studio-planner-note">Usable capacity depends on ready racks, staff, power and cooling. Parked racks and equipment awaiting installation cannot work.</p></>}
    </div>
  </section>;
}
