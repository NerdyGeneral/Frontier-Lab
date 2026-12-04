'use client';

import { useId, useMemo, useState } from 'react';
import { CONDITION_BANDS, RELIABILITY_RULES } from '../content/industry/reliability';
import { inCashCrisis } from '../core/cash-crisis';
import { formatMoney, formatUnits } from '../core/math';
import { getIndustrySlot } from '../modules/industry-slots';
import { getIndustryReliabilityView } from '../modules/industry-reliability';
import { ActionControl, Metric, Metrics, parseFixed, Section } from './components';
import { ModelSlotCard } from './model-slot-card';
import type { PanelProps } from './panels';
import { MaintenancePlan, type ReliabilityAsset } from './reliability-maintenance-plan';
import { researchPercent as percent } from './research-era-view';
import { useStudioIndustrySelection } from './studio-interaction-context';
import { RetainedWorkbench } from './studio-workbench-context';
import { SystemWorkspace } from './system-workspace';
import { WorkspacePager, WorkspaceTabs } from './workspace-views';

const ASSETS_PER_PAGE = 6;
const RELIABILITY_VIEWS = [{ id: 'assets', label: 'Asset condition' }, { id: 'plan', label: 'Maintenance plan' },
  { id: 'policy', label: 'Automatic maintenance' }] as const;
type ReliabilityView = typeof RELIABILITY_VIEWS[number]['id'];
const FILTER_OPTIONS = [
  { id: 'all', label: 'All assets' }, { id: 'worn', label: 'Below full performance' }, { id: 'racks', label: 'Installed racks' },
  { id: 'parked', label: 'Parked racks' }, { id: 'fabs', label: 'Active fabs' }, { id: 'scheduled', label: 'Overhaul scheduled' },
] as const;
type AssetFilter = typeof FILTER_OPTIONS[number]['id'];

function assetMatches(row: ReliabilityAsset, filter: AssetFilter, query: string) {
  if (query && ![row.name, row.location, row.id].some(value => value.toLocaleLowerCase('en-US').includes(query))) return false;
  if (filter === 'worn') return row.conditionBps < CONDITION_BANDS[0].minConditionBps;
  if (filter === 'racks') return row.kind === 'rack' && row.status === 'installed';
  if (filter === 'parked') return row.status === 'parked';
  if (filter === 'fabs') return row.kind === 'fab';
  if (filter === 'scheduled') return row.overhaul?.status === 'scheduled';
  return true;
}

const assetTone = (row: ReliabilityAsset) => row.band.label === 'Failing' ? 'critical' : row.band.label === 'Good' ? 'neutral' : 'warning';

function assetCondition(row: ReliabilityAsset) {
  if (row.overhaul?.status === 'scheduled') return 'Offline Week ' + row.overhaul.offlineWeek;
  return row.status === 'parked' ? row.location + ' · Parked' : row.location;
}

function PreventiveMaintenance({ game, canAct, onQueue, reliability }: Pick<PanelProps, 'game' | 'canAct' | 'onQueue'> & {
  reliability: ReturnType<typeof getIndustryReliabilityView>;
}) {
  const [threshold, setThreshold] = useState<string>();
  const [useCrew, setUseCrew] = useState<boolean>();
  const planner = getIndustrySlot(game, game.playerCompanyId, 'hardware.maintenance-planner');
  const qualified = planner?.funded && planner.planningBps >= 6000 && !!planner.assignment.automation['overhaul-scheduling'];
  const savedThreshold = reliability.thresholdBps;
  const savedMode = savedThreshold === null ? 'Off' : reliability.crewEnabled ? 'Maintenance crew' : qualified ? 'Maintenance Planner' : 'Waiting for planner';
  const standardThreshold = String(CONDITION_BANDS[0].minConditionBps / 100);
  const thresholdValue = threshold ?? (savedThreshold === null ? standardThreshold : String(savedThreshold / 100));
  const crew = useCrew ?? (reliability.crewEnabled || savedThreshold === null);
  const draft = thresholdValue === '' ? null : parseFixed(thresholdValue, 2);
  const valid = thresholdValue === '' || draft !== null && draft >= RELIABILITY_RULES.minimumThresholdBps && draft <= RELIABILITY_RULES.maximumThresholdBps;
  const below = savedThreshold === null ? 0 : reliability.assets.filter(row => row.conditionBps < savedThreshold).length;
  const weeklyStarts = qualified ? RELIABILITY_RULES.plannerOverhaulsPerWeek : RELIABILITY_RULES.crewOverhaulsPerWeek;
  const actionLabel = thresholdValue === '' ? 'Turn off automatic maintenance' : savedThreshold === null ? 'Enable automatic maintenance' : 'Save automatic maintenance';
  return <section className="reliability-policy" aria-label="Standing overhaul settings">
    <h3>Automatic overhauls</h3>
    <p>A maintenance crew can schedule paid overhauls as assets wear, without a model assignment.</p>
    <Metrics><Metric label="Standing threshold">{savedThreshold === null ? 'Off' : percent(savedThreshold)}</Metric>
      <Metric label="Scheduling">{savedMode}</Metric><Metric label="Assets below threshold">{below}</Metric>
      <Metric label="Overhaul spend · 12 weeks">{formatMoney(reliability.overhaulSpendCents)}</Metric></Metrics>
    <div className="industry-form-row reliability-filters">
      <label>Standing overhaul threshold (%)<input type="number" min={RELIABILITY_RULES.minimumThresholdBps / 100} max={RELIABILITY_RULES.maximumThresholdBps / 100} step="0.01" value={thresholdValue} placeholder="Off" onChange={event => setThreshold(event.target.value)} /></label>
      <label className="reliability-checkbox"><input type="checkbox" checked={crew} onChange={event => setUseCrew(event.target.checked)} />Use a maintenance crew</label>
    </div>
    <p>A funded Maintenance Planner can reduce wear. Its overhaul automation allows it to schedule work and raise the weekly limit.</p>
    {!crew && !qualified && thresholdValue !== '' && <p role="status" className="small-note">Planner scheduling needs a funded model with at least 60% Planning and overhaul scheduling enabled.</p>}
    {!reliability.active && <p role="status" className="small-note">Automatic scheduling starts when industrial operations activate. Eligible hardware can be overhauled from Maintenance plan now.</p>}
    {savedThreshold !== null && inCashCrisis(game, game.playerCompanyId) && <p role="status" className="small-note">Automatic overhauls pause while bills are unpaid. <a href="#business/loans">Open cash recovery</a>.</p>}
    <p className="small-note">{(crew || qualified) && <>Up to {weeklyStarts} overhauls can be scheduled per week. </>}Standing overhauls leave {RELIABILITY_RULES.overhaulRunwayWeeks} weeks of known bills in reserve and stagger outages across shared compute pools and fab sites. A lone asset still goes offline for one week.</p>
    <div className="industry-record-links"><button type="button" onClick={() => setThreshold(standardThreshold)} disabled={!canAct}>Set {standardThreshold}% threshold</button>
      <button type="button" onClick={() => setThreshold('')} disabled={!canAct || thresholdValue === ''}>Clear threshold</button>
      <a href="#fleet/hardware.maintenance-planner">Open Maintenance Planner slot</a></div>
    <ActionControl game={game} canAct={canAct} onQueue={onQueue} payload={valid ? { kind: 'set_overhaul_threshold', thresholdBps: draft, ...(draft !== null && crew ? { crew: true } : {}) } : null}
      label={actionLabel} taskAction="reliability-decision" emptyReason="Enter a percentage from 20 to 90, or clear the field." />
  </section>;
}

export function ReliabilityPanel({ game, canAct, onQueue }: PanelProps) {
  const id = useId(), selection = useStudioIndustrySelection();
  const view = useMemo(() => getIndustryReliabilityView(game), [game]);
  const [workspace, setWorkspace] = useState<ReliabilityView>('assets');
  const [assetKey, setAsset] = useState<string>(), [tab, setTab] = useState('overview'), [page, setPage] = useState(0);
  const [seen, setSeen] = useState<number | null>(null), [problem, setProblem] = useState<string>();
  const [filter, setFilter] = useState<AssetFilter>('all'), [query, setQuery] = useState('');
  const account = game.slices.industry.companies[game.playerCompanyId];
  if (selection?.kind === 'industry-asset' && selection.intentId !== seen) {
    setSeen(selection.intentId); setAsset(selection.assetKey); setProblem(selection.unavailableReason); setWorkspace('assets');
    setTab('overview'); setFilter('all'); setQuery('');
    setPage(Math.max(0, Math.floor(view.assets.findIndex(asset => asset.assetKey === selection.assetKey) / ASSETS_PER_PAGE)));
  }
  const matching = view.assets.filter(item => assetMatches(item, filter, query.trim().toLocaleLowerCase('en-US')));
  const selected = assetKey ? view.assets.find(asset => asset.assetKey === assetKey) : matching[0];
  const current = Math.min(page, Math.max(0, Math.ceil(matching.length / ASSETS_PER_PAGE) - 1));
  const asset = !problem ? selected : undefined;
  const failing = view.assets.filter(row => row.band.label === 'Failing').length;
  const scheduled = view.assets.filter(row => row.overhaul?.status === 'scheduled').length;
  return <Section id="reliability" title="Hardware reliability" className="industry-workspace reliability-workspace">
    <WorkspaceTabs id={id + '-views'} label="Reliability views" value={workspace} onChange={setWorkspace} items={RELIABILITY_VIEWS} />
    <div id={id + '-views-panel-assets'} role="tabpanel" aria-labelledby={id + '-views-tab-assets'} hidden={workspace !== 'assets'}>
      <RetainedWorkbench epoch={0} active={workspace === 'assets'}>
        <SystemWorkspace id={id} label="Hardware condition and maintenance" listLabel="Installed racks and active fabs"
          toolbar={<div className="industry-form-row reliability-filters">
            <label>Search assets<input type="search" value={query} onChange={event => { setQuery(event.target.value); setPage(0); }} /></label>
            <label>Asset view<select value={filter} onChange={event => { setFilter(event.target.value as AssetFilter); setPage(0); }}>
              {FILTER_OPTIONS.map(option => <option key={option.id} value={option.id}>{option.label}</option>)}
            </select></label>
          </div>}
          selectedId={asset?.assetKey ?? null} onSelect={value => { setAsset(value); setTab('overview'); setProblem(undefined); }}
          groups={[{ id: 'assets', items: matching.slice(current * ASSETS_PER_PAGE, (current + 1) * ASSETS_PER_PAGE).map(row => ({
            id: row.assetKey, title: row.name, meta: <>{percent(row.conditionBps)} condition · {assetCondition(row)}<span className="reliability-row-id">{row.id}</span></>, badge: { label: row.band.label, tone: assetTone(row) },
          })) }]}
          empty={view.assets.length ? <p role="status">No assets match these filters.</p> : <p>No installed or parked racks or active fabs. <a href="#infrastructure">Open Racks &amp; facilities</a>.</p>}
          listFooter={<WorkspacePager label="Condition records" page={current} count={matching.length} size={ASSETS_PER_PAGE} onChange={setPage} />}
          status={{ label: 'Hardware status', items: [
            { id: 'capacity', label: 'Next week online / nameplate', value: formatUnits(view.onlineCU) + ' / ' + formatUnits(view.nominalCU) + ' CU' },
            { id: 'wear', label: 'Below full performance', value: view.below80 },
            { id: 'failing', label: 'Failing assets', value: failing, tone: failing ? 'critical' : 'neutral', bottleneck: failing > 0 },
            { id: 'scheduled', label: 'Scheduled overhauls', value: scheduled },
          ] }}
          placeholder={<p role="status">{problem ?? (assetKey ? 'This hardware is no longer installed. Choose another asset.' : 'Choose an asset to assess its condition.')}</p>}
          detail={asset ? { title: asset.name, eyebrow: asset.kind === 'rack' ? 'Owned rack' : 'Owned fab', badge: { label: asset.band.label, tone: assetTone(asset) },
            tabsLabel: 'Reliability details', activeTab: tab, onTabChange: setTab,
            tabs: [
              { id: 'overview', label: 'Overview', content: <>
                {!matching.some(row => row.assetKey === asset.assetKey) && <p className="small-note" role="status">The selected asset is outside this filter.</p>}
                <p className="small-note reliability-asset-id">{asset.location} · <code>{asset.id}</code></p>
                <Metrics><Metric label="Condition">{percent(asset.conditionBps)}</Metric><Metric label="Performance next week">{percent(asset.performanceBps)}</Metric>
                  <Metric label="Wear last week">{percent(asset.wearBps)}</Metric><Metric label="Load last week">{percent(asset.loadBps)}</Metric>
                  <Metric label="Time to next condition band">{asset.weeksToNextBand === null ? 'No estimate' : asset.weeksToNextBand + ' weeks at last week’s wear'}</Metric>
                  {asset.kind === 'rack' && <Metric label="Online / nameplate capacity">{formatUnits(asset.onlineCU)} / {formatUnits(asset.nominalCU)} CU</Metric>}</Metrics>
                <p className="small-note">Operating load wears hardware. Idle and parked equipment keep their condition.</p>
                {asset.overhaul?.status === 'scheduled' && <p role="status">Offline in Week {asset.overhaul.offlineWeek} for overhaul.</p>}
                <div className="industry-record-links">
                  {asset.kind === 'fab' && <a href={'#fabs/' + encodeURIComponent(asset.id)}>Review fab queue</a>}
                  <button type="button" onClick={() => setWorkspace('plan')}>Open maintenance plan</button>
                </div>
              </> },
              { id: 'slot', label: 'Model slot', content: <RetainedWorkbench epoch={0} active={workspace === 'assets' && tab === 'slot'}>
                <ModelSlotCard {...{ game, canAct, onQueue }} slotId="hardware.maintenance-planner" />
              </RetainedWorkbench> },
              { id: 'economics', label: 'Economics', content: <Metrics><Metric label="Overhaul now">{formatMoney(asset.feeCents)}</Metric><Metric label="Overhaul in next condition band">{asset.nextBandFeeCents === null ? 'No estimate' : formatMoney(asset.nextBandFeeCents)}</Metric>
                <Metric label="Reference hardware cost">{formatMoney(asset.priceCents)}</Metric></Metrics> },
              { id: 'history', label: 'History', content: <>
                {asset.overhaul && <p>{asset.overhaul.status === 'complete' ? 'Overhauled' : 'Overhaul planned for'} Week {asset.overhaul.offlineWeek} · {formatMoney(asset.overhaul.feeCents)}</p>}
                {account?.history.length ? <ul className="industry-history">{account.history.slice().reverse().map(row => <li key={row.week}><strong>Week {row.week}</strong><span>{formatMoney(row.overhaulCents)} maintenance · {formatUnits(row.derateLostCU)} CU lost to wear</span></li>)}</ul> : <p>No industrial operating weeks yet.</p>}
              </> },
            ],
            action: tab === 'overview' ? <ActionControl game={game} payload={{ kind: 'start_overhaul', assetKey: asset.assetKey }} label="Overhaul" taskAction="reliability-decision" canAct={canAct} onQueue={onQueue} /> : null,
          } : null} />
      </RetainedWorkbench>
    </div>
    <div id={id + '-views-panel-plan'} role="tabpanel" aria-labelledby={id + '-views-tab-plan'} hidden={workspace !== 'plan'}>
      <RetainedWorkbench epoch={0} active={workspace === 'plan'}><MaintenancePlan {...{ game, canAct, onQueue }} assets={view.assets} /></RetainedWorkbench>
    </div>
    <div id={id + '-views-panel-policy'} role="tabpanel" aria-labelledby={id + '-views-tab-policy'} hidden={workspace !== 'policy'}>
      <RetainedWorkbench epoch={0} active={workspace === 'policy'}><PreventiveMaintenance {...{ game, canAct, onQueue }} reliability={view} /></RetainedWorkbench>
    </div>
  </Section>;
}
