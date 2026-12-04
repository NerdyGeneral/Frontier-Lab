'use client';

import { useId, useState } from 'react';
import { RELIABILITY_RULES } from '../content/industry/reliability';
import { formatMoney, formatUnits } from '../core/math';
import { getIndustrySlot } from '../modules/industry-slots';
import { getIndustryReliabilityView } from '../modules/industry-reliability';
import { ActionControl, Metric, Metrics, parseFixed, Section } from './components';
import { ModelSlotCard } from './model-slot-card';
import type { PanelProps } from './panels';
import { researchPercent as percent } from './research-era-view';
import { useStudioIndustrySelection } from './studio-interaction-context';
import { SystemWorkspace } from './system-workspace';
import { WorkspacePager } from './workspace-views';

const ASSETS_PER_PAGE = 6;

export function ReliabilityPanel({ game, canAct, onQueue }: PanelProps) {
  const id = useId(), selection = useStudioIndustrySelection();
  const view = getIndustryReliabilityView(game);
  const [assetKey, setAsset] = useState<string>(), [tab, setTab] = useState('overview'), [page, setPage] = useState(0);
  const [seen, setSeen] = useState<number | null>(null), [problem, setProblem] = useState<string>();
  const [threshold, setThreshold] = useState<string>();
  const account = game.slices.industry.companies[game.playerCompanyId];
  if (selection?.kind === 'industry-asset' && selection.intentId !== seen) {
    setSeen(selection.intentId); setAsset(selection.assetKey); setProblem(selection.unavailableReason); setTab('overview');
    setPage(Math.max(0, Math.floor(view.assets.findIndex(asset => asset.assetKey === selection.assetKey) / ASSETS_PER_PAGE)));
  }
  const selected = assetKey ? view.assets.find(asset => asset.assetKey === assetKey) : view.assets[0];
  const current = Math.min(page, Math.max(0, Math.ceil(view.assets.length / ASSETS_PER_PAGE) - 1));
  const thresholdValue = threshold ?? (view.thresholdBps == null ? '' : String(view.thresholdBps / 100));
  const draft = thresholdValue === '' ? null : parseFixed(thresholdValue, 2);
  const valid = thresholdValue === '' || draft !== null && draft >= RELIABILITY_RULES.minimumThresholdBps && draft <= RELIABILITY_RULES.maximumThresholdBps;
  const asset = !problem ? selected : undefined;
  const planner = getIndustrySlot(game, game.playerCompanyId, 'hardware.maintenance-planner');
  const canSchedule = planner?.funded && planner.planningBps >= 6000 && !!planner.assignment.automation['overhaul-scheduling'];
  const status = (view.assets[0]?.conditionBps ?? 10_000) < 5000 ? 'Degraded hardware' : view.assets[0]?.overhaul?.status === 'scheduled' ? 'Overhaul scheduled' : 'No critical conditions';
  return <Section id="reliability" title="Hardware reliability" className="industry-workspace">
    <SystemWorkspace id={id} label="Hardware condition and maintenance" listLabel="Installed racks and active fabs"
      selectedId={asset?.assetKey ?? null} onSelect={value => { setAsset(value); setTab('overview'); setProblem(undefined); }}
      groups={[{ id: 'assets', items: view.assets.slice(current * ASSETS_PER_PAGE, (current + 1) * ASSETS_PER_PAGE).map(row => ({
        id: row.assetKey, title: row.name, meta: percent(row.conditionBps) + ' condition', badge: { label: row.band.label, tone: row.conditionBps < 5000 ? 'warning' : 'neutral' },
      })) }]}
      empty={<p>No installed racks or active fabs. <a href="#infrastructure">Open Racks & facilities</a>.</p>}
      listFooter={<WorkspacePager label="Condition records" page={current} count={view.assets.length} size={ASSETS_PER_PAGE} onChange={setPage} />}
      status={{ label: 'Hardware status', items: [
        { id: 'capacity', label: 'Online / nameplate', value: formatUnits(view.onlineCU) + ' / ' + formatUnits(view.nominalCU) + ' CU' },
        { id: 'wear', label: 'Assets below 80%', value: view.below80, bottleneck: status === 'Degraded hardware', tone: status === 'Degraded hardware' ? 'warning' : 'neutral' },
        { id: 'spend', label: 'Overhaul spend · 12 weeks', value: formatMoney(view.overhaulSpendCents) },
        { id: 'threshold', label: 'Standing threshold', value: view.thresholdBps == null ? 'Off' : percent(view.thresholdBps) },
      ] }}
      placeholder={<p role="status">{problem ?? (assetKey ? 'This hardware is no longer installed. Choose another asset.' : 'Install hardware to assess its condition.')}</p>}
      detail={asset ? { title: asset.name, eyebrow: asset.kind === 'rack' ? 'Owned rack' : 'Owned fab', badge: { label: asset.band.label, tone: asset.conditionBps < 5000 ? 'warning' : 'neutral' },
        tabsLabel: 'Reliability details', activeTab: tab, onTabChange: setTab,
        tabs: [
          { id: 'overview', label: 'Overview', content: <>
            <Metrics><Metric label="Condition">{percent(asset.conditionBps)}</Metric><Metric label="Performance next week">{percent(asset.performanceBps)}</Metric>
              <Metric label="Wear last week">{percent(asset.wearBps)}</Metric><Metric label="Load last week">{percent(asset.loadBps)}</Metric>
              <Metric label="Time to next condition band">{asset.weeksToNextBand === null ? 'No estimate' : asset.weeksToNextBand + ' weeks at last week’s wear'}</Metric>
              {asset.kind === 'rack' && <Metric label="Online / nameplate capacity">{formatUnits(asset.onlineCU)} / {formatUnits(asset.nominalCU)} CU</Metric>}</Metrics>
            {asset.overhaul?.status === 'scheduled' && <p role="status">Offline in Week {asset.overhaul.offlineWeek} for overhaul.</p>}
            {asset.kind === 'fab' && <a href={'#fabs/' + encodeURIComponent(asset.id)}>Review fab queue</a>}
          </> },
          { id: 'slot', label: 'Model slot', content: <>
            <ModelSlotCard {...{ game, canAct, onQueue }} slotId="hardware.maintenance-planner" />
            <label className="line-control">Standing overhaul threshold (%)<input type="number" min={RELIABILITY_RULES.minimumThresholdBps / 100} max={RELIABILITY_RULES.maximumThresholdBps / 100} step="1" value={thresholdValue} placeholder="Off" onChange={event => setThreshold(event.target.value)} /></label>
            {view.thresholdBps !== null && !canSchedule && <p role="status">Waiting for a qualified maintenance planner.</p>}
            <p className="small-note">A qualified maintenance planner can schedule overhauls below this threshold. Clear the field to turn it off.</p>
            <ActionControl game={game} canAct={canAct} onQueue={onQueue} payload={valid ? { kind: 'set_overhaul_threshold', thresholdBps: draft } : null} label="Save maintenance threshold" taskAction="reliability-decision" emptyReason="Enter a percentage from 20 to 90, or clear the field." />
          </> },
          { id: 'economics', label: 'Economics', content: <Metrics><Metric label="Overhaul now">{formatMoney(asset.feeCents)}</Metric><Metric label="Overhaul in next condition band">{asset.nextBandFeeCents === null ? 'No estimate' : formatMoney(asset.nextBandFeeCents)}</Metric>
            <Metric label="Reference hardware cost">{formatMoney(asset.priceCents)}</Metric></Metrics> },
          { id: 'history', label: 'History', content: <>
            {asset.overhaul && <p>{asset.overhaul.status === 'complete' ? 'Overhauled' : 'Overhaul planned for'} Week {asset.overhaul.offlineWeek} · {formatMoney(asset.overhaul.feeCents)}</p>}
            {account?.history.length ? <ul className="industry-history">{account.history.slice().reverse().map(row => <li key={row.week}><strong>Week {row.week}</strong><span>{formatMoney(row.overhaulCents)} maintenance · {formatUnits(row.derateLostCU)} CU lost to wear</span></li>)}</ul> : <p>No industrial operating weeks yet.</p>}
          </> },
        ],
        action: tab === 'overview' ? <ActionControl game={game} payload={{ kind: 'start_overhaul', assetKey: asset.assetKey }} label="Overhaul" taskAction="reliability-decision" canAct={canAct} onQueue={onQueue} /> : null,
      } : null} />
  </Section>;
}
