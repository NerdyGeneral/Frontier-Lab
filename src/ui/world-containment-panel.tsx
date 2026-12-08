'use client';

import { useId, useMemo, useState } from 'react';
import { CORRUPTION_RULES, DEFENDER_RULES } from '../content/governance/containment';
import { AI_FACTIONS, DEFENSE_PROGRAMMES, FACTION_IDS } from '../content/governance/factions-defense';
import { formatMoney } from '../core/math';
import { governanceAudit } from '../modules/governance-profile';
import { getContainmentView } from '../modules/world-containment';
import { ActionControl, Metric, Metrics, parseWhole, Section } from './components';
import { ModelIntegrityControl, ModelPowerControl, ModelServingCostDetails } from './model-serving-controls';
import { ModelSlotCard } from './model-slot-card';
import type { PanelProps } from './panels';
import { researchPercent as percent } from './research-era-view';
import { useStudioWorldSelection } from './studio-interaction-context';
import { SystemWorkspace, type SystemWorkspaceDetail, type SystemWorkspaceListItem } from './system-workspace';
import { WORLD_LOCK, WorldRegionMap, WorldViewSwitch } from './world-map';
import { ModelExposureAssignments } from './world-model-exposures';
import { WorkspacePager, WorkspaceTabs } from './workspace-views';
import { StudioLockNote } from './studio-lock-note';

const AREAS = [{ id: 'threat', label: 'Threat' }, { id: 'models', label: 'Exposed models' }, { id: 'defender', label: 'Defender' },
  { id: 'factions', label: 'Factions' }, { id: 'defence', label: 'Collective defence' }] as const;
type Area = typeof AREAS[number]['id'];
type ContainmentModel = ReturnType<typeof getContainmentView>['models'][number];
type ModelFilter = 'exposed' | 'offline' | 'all';
const PAGE_SIZE = 6;

function modelFilterFor(model: ContainmentModel | undefined): ModelFilter {
  if (!model) return 'exposed';
  if (model.manualOffline || model.restoringUntilWeek !== null) return 'offline';
  return model.exposed || model.pendingExposure ? 'exposed' : 'all';
}

function matchesModel(model: ContainmentModel, filter: ModelFilter, query: string) {
  const matchesFilter = filter === 'all' || (filter === 'offline' ? model.manualOffline || model.restoringUntilWeek !== null : model.exposed || model.pendingExposure);
  return matchesFilter && (!query || [model.name, model.modelId].some(value => value.toLocaleLowerCase('en-US').includes(query)));
}

function modelOperatingStatus(model: ContainmentModel) {
  if (model.restoringUntilWeek !== null) return 'Restoring until Week ' + model.restoringUntilWeek;
  if (model.manualOffline) return 'Offline by request';
  if (model.corruptionBps >= CORRUPTION_RULES.rogueBps) return 'Compromised';
  return 'Available for live work';
}

export function WorldContainmentPanel({ game, canAct, onQueue }: PanelProps) {
  const id = useId(), intent = useStudioWorldSelection(), owner = game.playerCompanyId, world = game.slices.world;
  const [area, setArea] = useState<Area>('threat'), [selectedId, setSelectedId] = useState<string | null>('threat');
  const [presentation, setPresentation] = useState<'list' | 'map'>('list');
  const [seen, setSeen] = useState<number | null>(null), [page, setPage] = useState(0), [tab, setTab] = useState('overview');
  const [modelFilter, setModelFilter] = useState<ModelFilter>('exposed'), [modelQuery, setModelQuery] = useState('');
  const [limitDraft, setLimitDraft] = useState<string>();
  const modelIntent = intent?.kind === 'world-safety' && intent.view === 'model';
  const includeSavedModels = area === 'models' || modelIntent;
  const view = useMemo(() => world.unlockedWeek === null ? null : getContainmentView(game, owner, includeSavedModels), [game, owner, world.unlockedWeek, includeSavedModels]);
  const models = useMemo(() => view ? [...view.models].sort((a, b) => b.corruptionBps - a.corruptionBps || a.name.localeCompare(b.name) || a.modelId.localeCompare(b.modelId)) : [], [view]);
  const filteredModels = models.filter(model => matchesModel(model, modelFilter, modelQuery.trim().toLocaleLowerCase('en-US')));
  if (intent?.kind === 'world-safety' && intent.intentId !== seen) {
    const next = intent.view === 'model' ? 'models' : intent.view === 'faction' ? 'factions' : intent.view;
    let selected = intent.recordId ?? (next === 'models' ? null : next === 'defence' ? owner : next === 'factions' ? FACTION_IDS[0] : next);
    let modelPosition = 0;
    if (next === 'models') {
      const scope = modelFilterFor(models.find(model => model.modelId === intent.recordId));
      const matching = models.filter(model => matchesModel(model, scope, ''));
      selected ??= matching[0]?.modelId ?? null;
      modelPosition = Math.max(0, matching.findIndex(model => model.modelId === selected));
      setModelFilter(scope); setModelQuery('');
    }
    setSeen(intent.intentId); setArea(next); setSelectedId(selected); setTab(intent.view === 'model' ? intent.detail ?? 'overview' : 'overview'); setPage(Math.floor(modelPosition / PAGE_SIZE));
  }
  if (!view) return <Section id="world-containment" title="Safety & containment" className="world-workspace"><StudioLockNote status>{WORLD_LOCK}</StudioLockNote></Section>;
  const threat = view.threat, last = view.last;
  const limitValue = limitDraft ?? String(view.defenderLimitCU), limit = parseWhole(limitValue);
  const defence = Object.values(world.defense.programmes);
  const records: SystemWorkspaceListItem[] = area === 'models' ? filteredModels.map(model => ({ id: model.modelId, title: model.name,
    meta: model.manualOffline && (model.exposed || model.pendingExposure) ? 'Offline · Exposure remains'
      : model.exposed ? 'Live exposure · ' + modelOperatingStatus(model) : model.pendingExposure ? 'Pending exposure · ' + modelOperatingStatus(model) : modelOperatingStatus(model),
    badge: { label: model.protected ? 'Protected' : percent(model.corruptionBps) + ' corruption' } }))
    : area === 'threat' ? [{ id: 'threat', title: 'Current threat', meta: threat ? threat.strength + ' strength' : 'No active threat' }]
      : area === 'defender' ? [{ id: 'defender', title: 'Defender', meta: 'Containment compute and model fit' }]
        : area === 'factions' ? FACTION_IDS.map(factionId => ({ id: factionId, title: AI_FACTIONS[factionId].name, meta: AI_FACTIONS[factionId].objective,
          badge: { label: (world.factions.rows[factionId].standing[owner] ?? AI_FACTIONS[factionId].standing) + ' standing' } }))
          : defence.map(row => ({ id: row.companyId, title: game.slices.company.companies[row.companyId]?.name ?? 'Defence programme', meta: row.totalAid + ' lifetime aid', badge: { label: percent(row.readinessBps) + ' ready' } }));
  const record = records.find(item => item.id === selectedId);
  const model = area === 'models' ? models.find(item => item.modelId === selectedId) : null;
  const factionId = FACTION_IDS.find(value => value === selectedId);
  const faction = factionId ? world.factions.rows[factionId] : null;
  const channel = factionId ? world.factions.channels[owner + ':' + factionId] : null;
  const accord = factionId ? world.factions.accords[owner + ':' + factionId] : null;
  const programme = area === 'defence' && selectedId ? world.defense.programmes[selectedId] : null;
  const partnership = programme ? world.defense.partnerships[owner + ':' + programme.companyId] : null;
  const currentPage = Math.min(page, Math.max(0, Math.ceil(records.length / PAGE_SIZE) - 1));
  const chooseArea = (next: Area) => {
    setArea(next);
    setSelectedId(next === 'models' ? filteredModels[0]?.modelId ?? null : next === 'factions' ? FACTION_IDS[0] : next === 'defence' ? owner : next);
    setTab('overview'); setPage(0);
  };
  const chooseRecord = (value: string) => { setSelectedId(value); setTab('overview'); };
  let detail: SystemWorkspaceDetail | null = null;
  const title = model?.name ?? record?.title;
  const shell = title ? { title, tabsLabel: 'Containment details', activeTab: tab, onTabChange: setTab } : null;
  if (shell && model) {
    const audit = governanceAudit(game, model.modelId);
    detail = { ...shell, tabs: [{ id: 'overview', label: 'Overview', content: <>
      {!record && <p className="small-note" role="status">The selected model is outside this filter.</p>}
      <Metrics><Metric label="Current corruption">{percent(model.corruptionBps)}</Metric><Metric label="Forecast increase">+{percent(model.forecastGainBps)} / week</Metric>
        <Metric label="Protection">{model.protected ? 'Protected' : 'Can accumulate drift while exposed'}</Metric><Metric label="Status">{modelOperatingStatus(model)}</Metric></Metrics>
      {model.unavailableReason && <p className="small-note">{model.unavailableReason}</p>}
      <p className="small-note">Model version <code>{model.modelId}</code></p>
      <div className="world-record-links"><a href={'#fleet/model/' + encodeURIComponent(model.modelId)}>Inspect exact model in Fleet</a><a href={audit ? '#models/report/' + encodeURIComponent(audit.reportId) : '#models/audit/' + encodeURIComponent(model.modelId)}>{audit ? 'View exact Character audit' : 'Open Character evaluation'}</a></div>
    </> }, { id: 'assignments', label: 'Assignments', content: <ModelExposureAssignments key={model.modelId} game={game} modelId={model.modelId} /> },
    { id: 'cost', label: 'Serving cost', content: tab === 'cost' ? <ModelServingCostDetails game={game} modelId={model.modelId} /> : null }], action: tab === 'overview' ? <>
      <ModelPowerControl game={game} modelId={model.modelId} canAct={canAct} onQueue={onQueue} taskAction={model.manualOffline && model.restoreFeeCents !== null ? undefined : 'world-safety'} />
      <ModelIntegrityControl game={game} modelId={model.modelId} canAct={canAct} onQueue={onQueue} showCorruption={false} taskAction={model.manualOffline ? 'world-safety' : undefined} />
    </> : null };
  } else if (shell && area === 'threat') {
    detail = { ...shell, tabs: [{ id: 'overview', label: 'Overview', content: <>
      <Metrics><Metric label="Active threat">{threat ? threat.strength + ' points' : 'None'}</Metric><Metric label="World pressure">{percent(view.pressureBps)}</Metric>
        <Metric label="Threat start">{threat ? 'Week ' + threat.startWeek : '—'}</Metric><Metric label="Next external crisis">{threat ? 'After the current threat' : world.containment.nextCrisisWeek > game.week ? 'Week ' + world.containment.nextCrisisWeek : 'Awaiting scheduling'}</Metric></Metrics>
      {threat?.factionId && <a href={'#world-containment/faction/' + threat.factionId}>Open attributed faction</a>}
      {last && <Metrics><Metric label="Last escalation">{last.escalation} points</Metric><Metric label="Last company defender aid">{Object.values(last.mitigation.defenders).reduce((sum, value) => sum + value, 0)} points</Metric>
        <Metric label="Last shared aid">{last.mitigation.governments + last.mitigation.factions + last.mitigation.programmes} points</Metric></Metrics>}
    </> }, { id: 'history', label: 'History', content: world.containment.integrityCases.some(item => item.companyId === owner) ? <ul className="world-record-list">
      {world.containment.integrityCases.filter(item => item.companyId === owner).slice(-6).reverse().map(item => <li key={item.id}><strong>Week {item.week}</strong>
        {item.mintedPacketId ? <a href={'#data/packet/' + encodeURIComponent(item.mintedPacketId)}>Open integrity dataset</a> : <span>Integrity cases recorded</span>}</li>)}
    </ul> : <p>Integrity cases appear after a recorded incident.</p> }], action: <div className="world-record-links">
      <button type="button" onClick={() => chooseArea('models')}>Review exposed models</button><button type="button" onClick={() => chooseArea('defender')}>Review defender</button></div> };
  } else if (shell && area === 'defender') {
    detail = { ...shell, tabs: [{ id: 'overview', label: 'Overview', content: <>
      <Metrics><Metric label="Defender compute limit">{view.defenderLimitCU} CU</Metric><Metric label="Last defender mitigation">{last?.mitigation.defenders[owner] ?? 0} points</Metric></Metrics>
      <p>Assign an audited model and set how much serving compute its defence can request.</p>
    </> }, { id: 'slot', label: 'Model slot', content: <ModelSlotCard game={game} canAct={canAct} onQueue={onQueue} slotId="world.defender" /> }],
    action: <><label className="line-control">Defender limit (CU)<input type="number" min={DEFENDER_RULES.minLimitCU} max={DEFENDER_RULES.maxLimitCU} step={1} value={limitValue} onChange={event => setLimitDraft(event.target.value)} /></label>
      <ActionControl game={game} canAct={canAct} onQueue={onQueue} payload={limit === null ? null : { kind: 'set_defender_limit', limitCU: limit }} label="Set defender limit" taskAction="world-safety" emptyReason="Enter a whole compute limit." /></> };
  } else if (shell && factionId && faction) {
    detail = { ...shell, tabs: [{ id: 'overview', label: 'Overview', content: <><p>{AI_FACTIONS[factionId].objective}</p><Metrics>
      <Metric label="Alignment">{faction.alignment} / 100</Metric><Metric label="Standing">{faction.standing[owner] ?? AI_FACTIONS[factionId].standing} / 100</Metric>
      <Metric label="Capability">{percent(faction.capabilityBps)}</Metric><Metric label="Faction compute">{faction.computeCU} CU</Metric>
      <Metric label="Channel">{channel ? 'Open since Week ' + channel.openedWeek : 'Closed'}</Metric><Metric label="Accord">{accord ? 'Until Week ' + accord.untilWeek : 'None'}</Metric></Metrics></> },
      { id: 'slot', label: 'Model slot', content: <ModelSlotCard game={game} canAct={canAct} onQueue={onQueue} slotId="world.envoy" /> },
      { id: 'history', label: 'History', content: faction.last ? <Metrics><Metric label="Recorded week">{faction.last.week}</Metric><Metric label="Last support">{faction.last.support} points</Metric><Metric label="Last pressure">{faction.last.pressure} points</Metric></Metrics> : <p>Activity appears after the next faction decision.</p> },
    ], action: <><ActionControl game={game} canAct={canAct} onQueue={onQueue} payload={{ kind: accord ? 'cancel_faction_accord' : channel ? 'propose_faction_accord' : 'open_faction_channel', factionId }} label={accord ? 'End accord' : channel ? 'Propose accord' : 'Open channel'} taskAction="world-safety" />
      {channel && <ActionControl game={game} canAct={canAct} onQueue={onQueue} payload={{ kind: 'cancel_faction_channel', factionId }} label="Close channel" compact />}</> };
  } else if (shell && programme) {
    const name = DEFENSE_PROGRAMMES.find(item => item.companyKey === (programme.companyId === owner ? 'player' : programme.companyId))?.name;
    detail = { ...shell, eyebrow: name, tabs: [{ id: 'overview', label: 'Overview', content: <Metrics>
      <Metric label="Programme readiness">{percent(programme.readinessBps)}</Metric><Metric label="Lifetime aid">{programme.totalAid} points</Metric><Metric label="Last aid">{programme.last?.aid ?? 0} points</Metric>
      <Metric label="Last defence compute">{programme.last?.defenceCU ?? 0} CU</Metric><Metric label="Partnership">{partnership ? 'Until Week ' + partnership.untilWeek : 'None'}</Metric></Metrics> },
      { id: 'economics', label: 'Economics', content: <Metrics><Metric label="Last operating cost">{formatMoney(programme.last?.costCents ?? 0)}</Metric>
        {partnership && <Metric label="Partnership funding">{formatMoney(partnership.grantCents)} · {percent(partnership.shareBonusBps)} defence share bonus</Metric>}</Metrics> }],
      action: programme.companyId === owner ? <button type="button" onClick={() => chooseArea('defender')}>Review your defender</button> : <ActionControl game={game} canAct={canAct} onQueue={onQueue} payload={{ kind: 'fund_defense_partnership', partnerCompanyId: programme.companyId }} label="Fund defence partnership" taskAction="world-safety" />,
    };
  }
  const listLabel = area === 'models' ? 'Containment models' : 'Containment records';
  const workspace = <SystemWorkspace id={id + '-' + area} view={area === 'models' ? 'list' : presentation} label="Containment operations" listLabel={listLabel}
    selectedId={record?.id ?? null} onSelect={chooseRecord} toolbar={area === 'models' ? <div className="world-model-filters">
      <label className="line-control">Model exposure<select value={modelFilter} onChange={event => {
        const next = event.target.value as ModelFilter;
        setModelFilter(next); setPage(0);
        if (!model) setSelectedId(models.find(item => matchesModel(item, next, modelQuery.trim().toLocaleLowerCase('en-US')))?.modelId ?? null);
      }}><option value="exposed">Exposed</option><option value="offline">Offline</option><option value="all">All saved models</option></select></label>
      <label className="line-control">Search models<input type="search" value={modelQuery} onChange={event => { setModelQuery(event.target.value); setPage(0); }} /></label>
    </div> : <><WorldViewSwitch value={presentation} onChange={setPresentation} />
      {presentation === 'map' && <WorldRegionMap game={game} onSelect={value => { window.location.hash = '#world-map/' + value; }} />}</>}
    groups={[{ id: 'records', items: records.slice(currentPage * PAGE_SIZE, (currentPage + 1) * PAGE_SIZE) }]}
    empty={area === 'models' ? <p role="status">No models match these filters.</p> : undefined}
    listFooter={<WorkspacePager label={listLabel} page={currentPage} count={records.length} size={PAGE_SIZE} onChange={setPage} />}
    status={{ label: 'Containment status', items: [{ id: 'threat', label: 'Threat strength', value: threat?.strength ?? 'None', bottleneck: !!threat },
      { id: 'corruption', label: 'Highest fleet corruption', value: percent(Math.max(0, ...view.models.map(row => row.corruptionBps))) },
      { id: 'protected', label: 'Protected models', value: view.models.filter(row => row.protected).length },
      { id: 'last', label: 'Last defender aid / escalation', value: (last?.mitigation.defenders[owner] ?? 0) + ' / ' + (last?.escalation ?? 0) }] }}
    placeholder={<p role="status">{area === 'models' ? selectedId ? 'This exact model is unavailable.' : 'Choose a model to review its assignments and serving controls.' : 'This containment record is unavailable. Choose another record.'}</p>} detail={detail} />;
  return <Section id="world-containment" title="Safety & containment" className="world-workspace">
    <WorkspaceTabs id={id} label="Containment views" items={AREAS} value={area} onChange={chooseArea} />
    {AREAS.map(item => <div key={item.id} id={id + '-panel-' + item.id} role="tabpanel" aria-labelledby={id + '-tab-' + item.id} hidden={area !== item.id}>{area === item.id && workspace}</div>)}
  </Section>;
}
