'use client';

import { useState } from 'react';
import type { Allocation, CommandPayload, GameState, GameView } from '../contracts/types';
import { RESOURCE_SCALE, SCORE_SCALE } from '../contracts/types';
import { CONTENT } from '../content/catalog';
import { formatMoney, formatUnits } from '../core/index';
import { getComputePools } from '../modules/compute-pools';
import { allocationFitSentence, fitAllocationToCapacity, projectQueuedCompute } from '../modules/compute-allocation-fit';
import { ActionControl, Metric, Metrics, parseFixed, parseWhole, Section } from './components';
import { useStudioStaffingSelection, useStudioTaskActions, useStudioEntryTask } from './studio-interaction-context';
import { applyStudioStaffingSelection, createStaffingDraft, StudioStaffingForm } from './studio-staffing';
import { StudioDecisionLayout } from './studio-decision-layout';
import { clampComputeAllocation, computeAllocationBounds, COMPUTE_ALLOCATION_STEP, snapComputeAllocationSlider } from '../core/compute-allocation-draft';
import { WorkspacePager, WorkspaceTabs } from './workspace-views';

export interface PanelProps {
  game: GameState; view: GameView; canAct: boolean; onQueue: (payload: CommandPayload) => void;
}
const CATEGORIES: readonly (keyof Allocation)[] = ['serving', 'development', 'research'];
const score = (value: number) => String(value / SCORE_SCALE);
const unitsInput = (value: number) => String(value / RESOURCE_SCALE);
const WORKLOAD_LABELS: Record<keyof Allocation, string> = { serving: 'Serving', development: 'Training & evaluation', research: 'Research' };
const WORKLOAD_HELP: Record<keyof Allocation, string> = {
  serving: 'Runs live products and answers customer requests.',
  development: 'Trains model versions and runs their evaluations.',
  research: 'Powers research projects and experiments.',
};

export { CompanyFinanceWorkspace as BusinessPanel } from './finance-workspace';

export function PeoplePanel({ game, view, canAct, onQueue }: PanelProps) {
  const selection = useStudioStaffingSelection();
  const [staffing, setStaffing] = useState(createStaffingDraft);
  const [consumedSelection, setConsumedSelection] = useState<number | null>(null);
  if (selection && consumedSelection !== selection.intentId) {
    setConsumedSelection(selection.intentId);
    setStaffing(current => applyStudioStaffingSelection(current, selection));
  }
  return <Section title="People" id="people"><StudioStaffingForm game={game} view={view} canAct={canAct} onQueue={onQueue} draft={staffing} onChange={setStaffing} /></Section>;
}

export { DataPanel, LabPanel, ModelsPanel, ResearchPanel } from './lab-panels';
export { InfrastructurePanel } from './infrastructure-panel';

export function ComputePanel({ game, view, canAct, onQueue }: PanelProps) {
  const actions = useStudioTaskActions();
  const taskMode = useStudioEntryTask();
  const focused = !!actions || taskMode === 'allocate-compute' || taskMode === 'rent-compute';
  const fleet = game.slices.compute.fleets[game.playerCompanyId];
  const pools = getComputePools(game, game.playerCompanyId, CONTENT);
  const ownedPools = pools.filter(pool => pool.ownership === 'owned');
  const [draft, setDraft] = useState(() => ({ serving: unitsInput(fleet.allocation.serving), development: unitsInput(fleet.allocation.development), research: unitsInput(fleet.allocation.research) }));
  const [cloud, setCloud] = useState(unitsInput(fleet.cloudCU));
  type ComputeView = 'plan' | 'allocate' | 'rent' | 'usage' | 'hardware' | 'units';
  const [workspaceView, setWorkspaceView] = useState<ComputeView>(taskMode === 'rent-compute' ? 'rent' : focused ? 'allocate' : 'plan');
  const focusedAllocation = focused && workspaceView === 'allocate';
  const focusedRental = focused && workspaceView === 'rent';
  const [requestedGrantPage, setGrantPage] = useState(0), [requestedPoolPage, setPoolPage] = useState(0);
  const [lastTaskMode, setLastTaskMode] = useState(taskMode);
  if (taskMode !== lastTaskMode) {
    setLastTaskMode(taskMode);
    if (taskMode === 'allocate-compute' || taskMode === 'rent-compute') setWorkspaceView(taskMode === 'rent-compute' ? 'rent' : 'allocate');
  }
  const chooseView = (next: ComputeView) => {
    setWorkspaceView(next);
    if (next === 'allocate' || next === 'rent') actions?.openTask?.(next === 'allocate' ? 'allocate-compute' : 'rent-compute');
  };
  const grantPage = Math.min(requestedGrantPage, Math.max(0, Math.ceil(fleet.lastGrants.length / 3) - 1));
  const poolPage = Math.min(requestedPoolPage, Math.max(0, pools.length - 1));
  const selectedPool = pools[poolPage];
  const parsedCloud = parseWhole(cloud);
  const serving = parseFixed(draft.serving, 9);
  const development = parseFixed(draft.development, 9);
  const research = parseFixed(draft.research, 9);
  const draftAllocation: Allocation = { serving: serving ?? 0, development: development ?? 0, research: research ?? 0 };
  // Includes a rental change already queued for next week; allocation changes apply first.
  const queuedCompute = projectQueuedCompute(game, game.playerCompanyId);
  const totalCapacity = Math.max(fleet.cloudCU, queuedCompute.cloudCU) + fleet.ownedCU;
  const allocationBounds = computeAllocationBounds(totalCapacity, draftAllocation);
  const validDraft = serving !== null && development !== null && research !== null;
  const unchangedAllocation = validDraft && CATEGORIES.every(category => draftAllocation[category] === fleet.allocation[category]);
  const setAllocation = (category: keyof Allocation, value: number) => setDraft(current => {
    const next = unitsInput(value);
    return current[category] === next ? current : { ...current, [category]: next };
  });
  const payload: CommandPayload | null = serving === null || development === null || research === null ? null : { kind: 'allocate_compute', serving, development, research };
  const rentalPayload: CommandPayload | null = parsedCloud === null || !Number.isSafeInteger(parsedCloud * RESOURCE_SCALE) ? null : { kind: 'set_cloud_capacity', cu: parsedCloud * RESOURCE_SCALE };
  const capacity = <Metrics><Metric label="Rented capacity">{formatUnits(fleet.cloudCU)} CU</Metric>{ownedPools.length > 0 && <Metric label="Usable owned capacity">{formatUnits(ownedPools.reduce((sum, pool) => sum + pool.capacityCU, 0))} CU</Metric>}<Metric label="Memory occupied / total">{formatUnits(view.memoryInUse)} / {formatUnits(fleet.memoryMU)} MU</Metric><Metric label="Weekly cloud bill">{formatMoney(view.cloudRentCents)}</Metric></Metrics>;
  const currentWork = <table className="compact-table allocation-table"><caption>Capacity and actual work</caption><thead><tr><th>Workload</th><th>Allocated CU</th><th>Last CUw</th></tr></thead><tbody>{CATEGORIES.map(category => <tr key={category}><td className="capitalize">{category}</td><td>{formatUnits(fleet.allocation[category])}</td><td>{formatUnits(fleet.lastWork[category])}{category === 'serving' && fleet.lastOperationsWork > 0 && <small>{' · ' + formatUnits(fleet.lastOperationsWork)} CUw for model slots</small>}</td></tr>)}</tbody></table>;
  return <Section title="Compute" id="compute" className="compute-workspace">
    <WorkspaceTabs id="compute-workspace" label="Compute workspace" value={workspaceView} onChange={chooseView} items={[...(focused ? [{ id: 'allocate' as const, label: 'Allocate compute' }, { id: 'rent' as const, label: 'Rent or release' }] : [{ id: 'plan' as const, label: 'Plan compute' }]), { id: 'usage', label: 'Last week’s use' }, { id: 'hardware', label: 'Hardware groups' }, { id: 'units', label: 'Units & billing' }]} />
    {fleet.lastBottleneck && <p className="bottleneck compute-current-bottleneck" role="status">{fleet.lastBottleneck}</p>}
    <div hidden={focused || workspaceView !== 'plan'}>{capacity}{currentWork}</div>
    <section id={'compute-workspace-panel-' + (focused ? 'allocate' : 'plan')} role="tabpanel" aria-labelledby={'compute-workspace-tab-' + (focused ? 'allocate' : 'plan')} className="studio-compute-choice" aria-label="Compute allocation" hidden={focused ? workspaceView !== 'allocate' : workspaceView !== 'plan'}>
      <StudioDecisionLayout focused={focusedAllocation} summary={<><h3>Apply for Week {game.week + 1}</h3>
        <Metrics><Metric label="Weekly cloud bill · unchanged">{formatMoney(view.cloudRentCents)}</Metric>{ownedPools.length > 0 && <Metric label="Installed / usable capacity">{formatUnits(totalCapacity)} / {formatUnits(pools.reduce((sum, pool) => sum + pool.capacityCU, 0))} CU</Metric>}</Metrics>
        <ActionControl game={game} payload={payload} label="Apply allocation" taskAction="allocate-compute" canAct={canAct} onQueue={onQueue} extraDisabled={unchangedAllocation} emptyReason="Enter a valid amount for every workload." />
        {unchangedAllocation && <p className="small-note">Already in use. Change an amount to apply a new split.</p>}
        <p className="small-note">Schedules this split without advancing time or renting more GPUs.</p></>} summaryLabel="Live compute allocation summary">
      <div className="compute-allocation-total" data-over-capacity={allocationBounds.excessCU > 0 || undefined} role="status" aria-live="polite" aria-atomic="true">
        <p>{validDraft ? <><strong>{formatUnits(allocationBounds.totalCU)} / {formatUnits(totalCapacity)} CU</strong> allocated · <strong>{formatUnits(allocationBounds.freeCU)} CU</strong> free</> : 'Enter an amount for every workload.'}</p>
        <p className="small-note">{allocationBounds.excessCU > 0 ? allocationFitSentence(draftAllocation, fitAllocationToCapacity(draftAllocation, totalCapacity), totalCapacity) : allocationBounds.freeCU === 0 ? 'Lower one workload to make room for another.' : 'Unassigned capacity stays idle.'}</p>
      </div>
      <div className="compute-allocation-controls">{CATEGORIES.map(category => {
        const maximumCU = allocationBounds.maximumCU[category];
        const sliderValue = Math.min(draftAllocation[category], maximumCU);
        const helperId = 'allocate-' + category + '-help';
        return <div className="compute-allocation-row" key={category}>
          <div className="compute-allocation-heading"><label htmlFor={'allocate-' + category + '-slider'}>{WORKLOAD_LABELS[category]}<span className="compute-allocation-current">Now {formatUnits(fleet.allocation[category])} CU</span></label><span className="unit-input"><input id={'allocate-' + category} aria-label={WORKLOAD_LABELS[category] + ' exact CU'} aria-describedby={helperId} type="number" min="0" max={unitsInput(maximumCU)} step="0.25" inputMode="decimal" value={draft[category]} disabled={!canAct} onChange={event => {
            const raw = event.target.value, parsed = parseFixed(raw, 9);
            const bounded = parsed === null ? null : clampComputeAllocation(totalCapacity, draftAllocation, category, parsed);
            setDraft(current => ({ ...current, [category]: parsed === null || parsed === bounded ? raw : unitsInput(bounded!) }));
          }} /><span>CU</span></span></div>
          <p className="small-note" id={helperId}>{WORKLOAD_HELP[category]}</p>
          <div className="compute-allocation-slider-track"><span aria-hidden="true">0</span><input id={'allocate-' + category + '-slider'} type="range" min="0" max={unitsInput(maximumCU)} step="any" value={unitsInput(sliderValue)} aria-label={WORKLOAD_LABELS[category] + ' allocation'} aria-valuetext={unitsInput(sliderValue) + ' CU'} aria-describedby={helperId} disabled={!canAct || maximumCU === 0} onChange={event => setAllocation(category, snapComputeAllocationSlider(totalCapacity, draftAllocation, category, Number(event.target.value) * RESOURCE_SCALE))} onKeyDown={event => {
            const delta = event.key === 'ArrowRight' || event.key === 'ArrowUp' ? COMPUTE_ALLOCATION_STEP : event.key === 'ArrowLeft' || event.key === 'ArrowDown' ? -COMPUTE_ALLOCATION_STEP : null;
            const requested = event.key === 'Home' ? 0 : event.key === 'End' ? maximumCU : delta === null ? null : sliderValue + delta;
            if (requested !== null) { event.preventDefault(); setAllocation(category, clampComputeAllocation(totalCapacity, draftAllocation, category, requested)); }
          }} /><span aria-hidden="true">{formatUnits(maximumCU)} CU</span></div>
        </div>;
      })}</div>
      </StudioDecisionLayout>
    </section>
    <section id="compute-workspace-panel-rent" role={focused ? 'tabpanel' : undefined} aria-labelledby={focused ? 'compute-workspace-tab-rent' : undefined} className="studio-compute-choice" aria-label="Cloud capacity" hidden={focused ? workspaceView !== 'rent' : workspaceView !== 'plan'}>
      <StudioDecisionLayout focused={focusedRental} summary={<><h3>Cost and requirements</h3><div hidden={!focusedRental}>{capacity}</div><ActionControl game={game} payload={rentalPayload} label="Change cloud capacity" taskAction="rent-compute" canAct={canAct} onQueue={onQueue} extraDisabled={parsedCloud !== null && parsedCloud * RESOURCE_SCALE === fleet.cloudCU} /><p className="small-note">Allocate extra capacity after renting. Releasing capacity lowers development and research first, then serving, automatically; the preview shows the exact amounts. Running models still need their memory.</p></>} summaryLabel="Cloud rental cost and requirements">
      <h3>Set total rented capacity</h3>
      <p className="small-note">Enter the total cloud capacity you want next week. A higher total rents more; a lower total releases capacity.</p>
      <label className="line-control" htmlFor="cloud-total">Total rented CU<input id="cloud-total" type="number" min="0" max={CONTENT.firstSale.maxCloudCU / RESOURCE_SCALE} step="1" value={cloud} disabled={!canAct} onChange={event => setCloud(event.target.value)} /></label>
      <p className="small-note">Weekly commitment. Applying does not advance time.</p>
      </StudioDecisionLayout>
    </section>
    <section id="compute-workspace-panel-usage" role="tabpanel" aria-labelledby="compute-workspace-tab-usage" hidden={workspaceView !== 'usage'} tabIndex={0}>
      <div className="compute-report-layout">
        <section className="compute-report-card"><h3>Capacity and actual work</h3>{capacity}<div className="table-scroll">{currentWork}</div><p className="small-note">Serving reserves some spare capacity, but you pay usage costs only for work performed. Training and tests also need free memory.</p></section>
        <section className="compute-report-card"><h3>Work requests · Week {game.week}</h3>
          <WorkspacePager label="Compute work requests" page={grantPage} count={fleet.lastGrants.length} size={3} onChange={setGrantPage} />
          {fleet.lastGrants.length ? <ul className="compute-grant-list">{fleet.lastGrants.slice(grantPage * 3, grantPage * 3 + 3).map(grant => <li key={grant.requestId} data-compute-request={grant.requestId}><strong>{formatUnits(grant.grantedWork)} / {formatUnits(grant.requestedWork)} CUw</strong><p className="small-note">{grant.reason}</p></li>)}</ul> : <p className="small-note">No work has used resources yet.</p>}
        </section>
      </div>
    </section>
    <section id="compute-workspace-panel-hardware" role="tabpanel" aria-labelledby="compute-workspace-tab-hardware" hidden={workspaceView !== 'hardware'} tabIndex={0}>
      <WorkspacePager label="Hardware groups" page={poolPage} count={pools.length} size={1} onChange={setPoolPage} />
      <div className="compute-report-layout">
        {selectedPool ? <section className="compute-report-card" data-compute-pool={selectedPool.id}><h3>{selectedPool.name}</h3><Metrics><Metric label="Nominal / usable">{formatUnits(selectedPool.nominalCU)} / {formatUnits(selectedPool.capacityCU)} CU</Metric><Metric label="Usable memory">{formatUnits(selectedPool.memoryMU)} MU</Metric><Metric label="Training / serving efficiency">{selectedPool.trainingBps / 10000}× / {selectedPool.servingBps / 10000}×</Metric>{selectedPool.ownership === 'owned' && <><Metric label="Staff coverage">{score(selectedPool.staffCoverageBps)}%</Metric><Metric label="Power / cooling coverage">{score(selectedPool.powerCoverageBps)}% / {score(selectedPool.coolingCoverageBps)}%</Metric></>}</Metrics>{selectedPool.bottleneck && <p className="bottleneck" role="status">{selectedPool.bottleneck}</p>}</section> : <p className="small-note">No compute group is available.</p>}
        <section className="compute-report-card"><h3>Connected memory and capacity</h3><p className="small-note">Each job must fit in one connected group of GPUs. Memory from different sites, cloud rentals or hardware types cannot be combined.</p><p className="small-note">Training across racks needs network links; sparse models need compatible hardware and fast fabric.</p><p className="small-note">Owned hardware may supply less than its installed capacity when staff, power, or cooling is limited.</p></section>
      </div>
    </section>
    <section id="compute-workspace-panel-units" role="tabpanel" aria-labelledby="compute-workspace-tab-units" hidden={workspaceView !== 'units'} tabIndex={0}>
      <div className="compute-report-layout"><section className="compute-report-card"><h3>Compute units</h3><dl className="compute-unit-guide"><div><dt>CU · capacity</dt><dd>How much compute is available to allocate.</dd></div><div><dt>CUw · work</dt><dd>One CU working for one game week supplies one CUw of physical work.</dd></div><div><dt>MU · memory</dt><dd>How much model and working memory one connected group can hold.</dd></div></dl></section><section className="compute-report-card"><h3>What you pay for</h3><p className="small-note">General cloud rent includes energy. Owned GPUs have separate purchase, operating, and workload costs.</p><p className="small-note">Reallocating existing compute does not change your rental bill. Renting or releasing cloud capacity changes the weekly commitment.</p><p className="small-note">CU, CUw, and MU are fictional game units.</p></section></div>
    </section>
  </Section>;
}

export { ProductPanel, DeveloperApiPanel, MarketPanel } from './product-panels';
