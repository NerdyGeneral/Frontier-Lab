'use client';

import { useId, useState } from 'react';
import { AI_LAWS, JURISDICTION_IDS } from '../content/governance/jurisdictions';
import { WORLD_REGION_JURISDICTIONS } from '../content/industry/world-regions';
import { formatMoney } from '../core/math';
import { getGovernmentView } from '../modules/world-certificates';
import { ActionControl, Metric, Metrics, Section } from './components';
import { ModelSlotCard } from './model-slot-card';
import type { PanelProps } from './panels';
import { researchPercent as percent } from './research-era-view';
import { useStudioWorldSelection } from './studio-interaction-context';
import { SystemWorkspace } from './system-workspace';
import { WORLD_LOCK, WorldRegionMap, WorldViewSwitch } from './world-map';
import { WorkspacePager } from './workspace-views';

export function GovernmentsPanel({ game, canAct, onQueue }: PanelProps) {
  const id = useId(), intent = useStudioWorldSelection();
  const [view, setView] = useState<'list' | 'map'>('list');
  const [tab, setTab] = useState('overview'), [selectedId, setSelectedId] = useState<string>(JURISDICTION_IDS[0]);
  const [seen, setSeen] = useState<number | null>(null), [page, setPage] = useState(0);
  const [draftModels, setDraftModels] = useState<Record<string, string>>({});
  if (intent?.kind === 'world-jurisdiction' && intent.intentId !== seen) {
    setSeen(intent.intentId); setSelectedId(intent.jurisdictionId); setTab('overview'); setPage(0);
  }
  const world = game.slices.world;
  if (world.unlockedWeek === null) return <Section id="world-governments" title="Governments & law" className="world-workspace"><p role="status">{WORLD_LOCK}</p></Section>;
  const rows = JURISDICTION_IDS.map(jurisdictionId => getGovernmentView(game, jurisdictionId));
  const exact = rows.find(row => row.definition.id === selectedId);
  const proposal = rows.flatMap(row => row.jurisdiction.proposal ? [{ name: row.definition.name, ...row.jurisdiction.proposal }] : []).sort((a, b) => a.effectiveWeek - b.effectiveWeek)[0];
  const certificates = rows.flatMap(row => row.certificates);
  const access = Object.fromEntries(rows.map(row => [row.definition.id, row.jurisdictionAccessBps]));
  const select = (selection: string) => { setSelectedId(selection); setTab('overview'); setPage(0); };
  const needsGrant = tab === 'economics';
  const selectedModelId = draftModels[selectedId] ?? (needsGrant ? exact?.models.find(model => !model.grantReason) : exact?.models.find(model => !model.certificationReason))?.modelId ?? exact?.models[0]?.modelId ?? '';
  const model = exact?.models.find(item => item.modelId === selectedModelId);
  const modelControl = exact && <label className="line-control world-model-picker">{needsGrant ? 'Model for the grant' : 'Model for certification'}
    <select value={selectedModelId} onChange={event => setDraftModels(previous => ({ ...previous, [selectedId]: event.target.value }))}>
      <option value="" disabled>Choose a model</option>{selectedModelId && !model && <option value={selectedModelId}>Selected model unavailable</option>}
      {exact.models.map(item => <option key={item.modelId} value={item.modelId}>{item.name}{(needsGrant ? item.grantReason : item.certificationReason) ? ' · Check requirements' : ' · Eligible'}</option>)}
    </select></label>;
  const currentPage = Math.min(page, Math.max(0, Math.ceil((exact?.certificates.length ?? 0) / 5) - 1));
  return <Section id="world-governments" title="Governments & law" className="world-workspace">
    <SystemWorkspace id={id} view={view} label="Government laws and certificates" listLabel="Jurisdictions" selectedId={exact?.definition.id ?? null} onSelect={select}
      toolbar={<><WorldViewSwitch value={view} onChange={setView} />{view === 'map' && <WorldRegionMap game={game} access={access} onSelect={regionId => select(WORLD_REGION_JURISDICTIONS[regionId])} />}</>}
      groups={[{ id: 'jurisdictions', items: rows.map(row => ({ id: row.definition.id, title: row.definition.name,
        meta: row.jurisdiction.proposal ? 'Tier ' + row.jurisdiction.proposal.level + ' announced for Week ' + row.jurisdiction.proposal.effectiveWeek : AI_LAWS[row.jurisdiction.level].name,
        badge: { label: 'Tier ' + row.jurisdiction.level, tone: row.jurisdiction.proposal ? 'warning' : 'neutral' } })) }]}
      status={{ label: 'Government status', items: [{ id: 'access', label: 'Best overall product access', value: exact?.accessBps != null ? percent(exact.accessBps) : 'No active product' },
        { id: 'certificates', label: 'Valid certificates', value: certificates.filter(item => item.status === 'valid').length + ' / ' + certificates.length },
        { id: 'law', label: 'Next law change', value: proposal ? proposal.name + ' · Week ' + proposal.effectiveWeek : 'No proposal', bottleneck: !!proposal },
      ] }}
      placeholder={<p role="status">This jurisdiction is unavailable. Choose one from the map or list.</p>}
      detail={exact ? { title: exact.definition.name, badge: { label: 'Tier ' + exact.jurisdiction.level },
        tabsLabel: 'Government views', activeTab: tab, onTabChange: setTab,
        tabs: [
          { id: 'overview', label: 'Overview', content: <>
            <Metrics><Metric label="Current law">{AI_LAWS[exact.jurisdiction.level].name}</Metric><Metric label="Market population share">{exact.definition.marketWeight}%</Metric>
              <Metric label="Government readiness">{percent(exact.jurisdiction.readinessBps)}</Metric><Metric label="Best access in this jurisdiction">{exact.jurisdictionAccessBps != null ? percent(exact.jurisdictionAccessBps) : 'No active product'}</Metric></Metrics>
            {exact.jurisdiction.proposal && <p className="bottleneck">Tier {exact.jurisdiction.proposal.level} takes effect in Week {exact.jurisdiction.proposal.effectiveWeek}.</p>}
            <p>Tier {exact.requestedLevel} certification requires {percent(AI_LAWS[exact.requestedLevel].minAlignmentBps)} effective alignment and {percent(AI_LAWS[exact.requestedLevel].minRobustnessBps)} effective robustness.</p>
            <div className="world-record-links"><a href={model ? '#models/audit/' + encodeURIComponent(model.modelId) : '#models'}>Open Character evaluation</a><a href={'#world-governments/' + exact.definition.id + '/design'}>Design for this law tier</a></div>
          </> },
          { id: 'slot', label: 'Model slot', content: <ModelSlotCard game={game} canAct={canAct} onQueue={onQueue} slotId="world.policy-analyst" /> },
          { id: 'economics', label: 'Economics', content: <Metrics><Metric label="Public budget">{formatMoney(exact.jurisdiction.budgetCents)}</Metric>
            <Metric label="Research grant">{formatMoney(exact.definition.grantCents)}</Metric><Metric label="Grant history">{exact.grant ? 'Claimed Week ' + exact.grant.week : 'Available to a qualifying model'}</Metric>
            <Metric label="Certification fee">{model ? formatMoney(model.certificationFeeCents) : 'Choose a model'}</Metric></Metrics> },
          { id: 'history', label: 'History', content: exact.certificates.length ? <>
            <ul className="world-record-list" aria-label="Certificate history">{exact.certificates.slice(currentPage * 5, (currentPage + 1) * 5).map(certificate => <li key={certificate.id}>
              <a href={'#models/report/' + encodeURIComponent(certificate.auditReportId)}>{game.slices.models.versions[certificate.modelId]?.name ?? 'Saved model'} · Tier {certificate.level}</a>
              <span>Week {certificate.issuedWeek} · {certificate.status}{certificate.reason && ' · ' + certificate.reason}</span>
            </li>)}</ul><WorkspacePager label="Certificates" page={currentPage} count={exact.certificates.length} size={5} onChange={setPage} />
          </> : <p>Certificates appear after a model qualifies and the certification is paid.</p> },
        ], action: tab === 'overview' || tab === 'economics' ? <>
          {modelControl}{model?.auditReportId && <a href={'#models/report/' + encodeURIComponent(model.auditReportId)}>View exact Character audit</a>}
          <ActionControl game={game} payload={model ? { kind: needsGrant ? 'claim_government_grant' : 'certify_model', jurisdictionId: exact.definition.id, modelId: model.modelId } : null}
            label={needsGrant ? 'Claim grant' : 'Certify model'} taskAction="world-certification" canAct={canAct} onQueue={onQueue} emptyReason="Choose an owned model with the required audit and evidence." />
        </> : null,
      } : null} />
  </Section>;
}
