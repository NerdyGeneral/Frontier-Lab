'use client';

import { useId, useState } from 'react';
import { CONTENT } from '../content/catalog';
import { CONSORTIUMS, CONSORTIUM_TERM_WEEKS } from '../content/governance/tenders-consortiums';
import { formatMoney, formatUnits } from '../core/math';
import { getConsortiumView } from '../modules/world-consortiums';
import { ActionControl, Metric, Metrics, Section } from './components';
import type { PanelProps } from './panels';
import { researchPercent as percent } from './research-era-view';
import { useStudioWorldSelection } from './studio-interaction-context';
import { SystemWorkspace } from './system-workspace';
import { WORLD_LOCK } from './world-map';
import { WorkspacePager } from './workspace-views';
import { StudioLockNote } from './studio-lock-note';

export function WorldConsortiumsPanel({ game, canAct, onQueue }: PanelProps) {
  const id = useId(), intent = useStudioWorldSelection(), world = game.slices.world;
  const [selectedId, setSelectedId] = useState<string>('open-systems'), [tab, setTab] = useState('overview');
  const [seen, setSeen] = useState<number | null>(null), [page, setPage] = useState(0);
  const [models, setModels] = useState<Record<string, string>>({});
  if (intent?.kind === 'world-consortium' && intent.intentId !== seen) {
    setSeen(intent.intentId); setSelectedId(intent.consortiumId); setTab('overview'); setPage(0);
  }
  if (world.unlockedWeek === null) return <Section id="consortiums" title="Consortiums" className="world-workspace"><StudioLockNote status>{WORLD_LOCK}</StudioLockNote></Section>;
  const definitions = Object.values(CONSORTIUMS), definition = definitions.find(row => row.id === selectedId);
  const selection = definition ? getConsortiumView(game, definition.id) : null;
  const active = world.consortiums[game.playerCompanyId];
  const membership = active && active.endWeek > game.week ? active : null;
  const modelId = models[selectedId] ?? selection?.models.find(model => !model.reason)?.modelId ?? selection?.models[0]?.modelId ?? '';
  const model = selection?.models.find(item => item.modelId === modelId);
  const currentPage = Math.min(page, Math.max(0, Math.ceil((definition?.eligibleResearch.length ?? 0) / 7) - 1));
  return <Section id="consortiums" title="Consortiums" className="world-workspace">
    <SystemWorkspace id={id} label="Research consortiums" listLabel="Research blocs" selectedId={definition?.id ?? null}
      onSelect={value => { setSelectedId(value); setTab('overview'); setPage(0); }}
      groups={[{ id: 'blocs', items: definitions.map(item => ({ id: item.id, title: item.name, meta: item.description,
        badge: membership?.consortiumId === item.id ? { label: 'Member', tone: 'good' } : undefined })) }]}
      status={{ label: 'Consortium status', items: [{ id: 'active', label: 'Active membership', value: membership ? CONSORTIUMS[membership.consortiumId].name : 'None' },
        { id: 'weeks', label: 'Weeks remaining', value: membership ? membership.endWeek - game.week : '—' },
        { id: 'quota', label: 'Matched work / quota', value: membership ? formatUnits(membership.matchedCUw) + ' / ' + formatUnits(membership.termQuotaCUw) + ' CUw' : '—' }] }}
      placeholder={<p role="status">This consortium is unavailable. Choose a research bloc.</p>}
      detail={definition && selection ? { title: definition.name, tabsLabel: 'Consortium details', activeTab: tab, onTabChange: setTab,
        tabs: [
          { id: 'overview', label: 'Overview', content: <><p>{definition.description}</p><h4>Research eligible for matching</h4>
            <ul className="world-record-list">{definition.eligibleResearch.slice(currentPage * 7, (currentPage + 1) * 7).map(researchId => <li key={researchId}><a href={'#technology/' + encodeURIComponent(researchId)}>{CONTENT.research.find(row => row.id === researchId)?.name ?? researchId}</a></li>)}</ul>
            <WorkspacePager label="Consortium research" page={currentPage} count={definition.eligibleResearch.length} size={7} onChange={setPage} />
          </> },
          { id: 'economics', label: 'Economics', content: <><Metrics><Metric label="Dues">{formatMoney(definition.duesCents)}</Metric><Metric label="Membership term">{CONSORTIUM_TERM_WEEKS} weeks</Metric>
            <Metric label="Maximum weekly matching">{formatUnits(definition.weeklyMatchCUw)} CUw</Metric><Metric label="Term quota">{formatUnits(definition.termQuotaCUw)} CUw</Metric>
            {model?.weeklyMatchCUw != null && <Metric label="Current matching forecast">{formatUnits(model.weeklyMatchCUw)} CUw / week</Metric>}</Metrics>
            <ul className="world-record-list">{selection.sponsors.map(row => <li key={row.definition.id}><a href={'#world-governments/' + row.definition.id}>{row.definition.name}</a><span>{percent(row.jurisdiction.readinessBps)} readiness</span></li>)}</ul></> },
          { id: 'history', label: 'History', content: selection.membership ? <ul className="world-record-list">
            <li><strong>Week {selection.membership.startedWeek}–{selection.membership.endWeek - 1}</strong><span>{formatMoney(selection.membership.duesPaidCents)} paid · {formatUnits(selection.membership.matchedCUw)} CUw matched</span></li>
            {selection.membership.last && <li><strong>Week {selection.membership.last.week}</strong><span>{formatUnits(selection.membership.last.matchedCUw)} CUw matched{selection.membership.last.reason && ' · ' + selection.membership.last.reason}</span></li>}
          </ul> : <p>Matching and dues appear after joining this consortium.</p> },
        ], action: <><label className="line-control world-model-picker">Model for membership<select value={modelId} onChange={event => setModels(previous => ({ ...previous, [selectedId]: event.target.value }))}>
          <option value="" disabled>Choose a frontier-class model</option>{modelId && !model && <option value={modelId}>Selected model unavailable</option>}
          {selection.models.map(item => <option key={item.modelId} value={item.modelId}>{item.name}{item.reason ? ' · Check requirements' : ' · Eligible'}</option>)}
        </select></label><ActionControl game={game} canAct={canAct} onQueue={onQueue} payload={model ? { kind: 'join_consortium', consortiumId: definition.id, modelId: model.modelId } : null} label="Join consortium" taskAction="research-consortium" emptyReason="Choose a frontier-class model certified by a sponsor." /></>,
      } : null} />
  </Section>;
}
