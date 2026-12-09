'use client';

import { useMemo, useState, type ReactNode } from 'react';
import { CORRUPTION_RULES, DEFENDER_RULES } from '../content/governance/containment';
import { AI_FACTIONS, DEFENSE_PROGRAMMES, FACTION_IDS } from '../content/governance/factions-defense';
import type { GameState } from '../contracts/types';
import { formatMoney } from '../core/math';
import { governanceAudit } from '../modules/governance-profile';
import { getContainmentView } from '../modules/world-containment';
import type { ContainmentExposureSource } from '../modules/world-exposure';
import { ActionControl, Metric, Metrics, parseWhole, Section } from './components';
import { ModelIntegrityControl, ModelPowerControl, ModelServingCostDetails } from './model-serving-controls';
import { ModelSlotCard } from './model-slot-card';
import type { PanelProps } from './panels';
import { researchPercent as percent } from './research-era-view';
import type { StudioWorldSelection } from './studio-interaction-context';
import { screenPanel } from './screen-tabs';
import { useStudioWorldSelection } from './studio-interaction-context';
import { ModelExposureAssignments } from './world-model-exposures';
import { WorldLockedNote } from './world-unlock';
import { useFitRows } from './fit-rows';
import { SideDetailList } from './side-detail-list';
import { WorkspacePager } from './workspace-views';

type ContainmentView = NonNullable<ReturnType<typeof getContainmentView>>;
type ContainmentModel = ContainmentView['models'][number];
type ModelFilter = 'exposed' | 'offline' | 'all';
type Actions = Pick<PanelProps, 'game' | 'canAct' | 'onQueue'>;
/** Models on a page where the window is not measured (a phone). */
const MODEL_PAGE = 6;
const MODEL_ROW_PX = 60;
const MODEL_FILTERS: readonly { id: ModelFilter; label: string }[] = [{ id: 'exposed', label: 'Exposed' }, { id: 'offline', label: 'Offline' }, { id: 'all', label: 'All saved models' }];
const EXPOSURE_SOURCE: Record<ContainmentExposureSource['kind'], string> = {
  product: 'a product', routing: 'product routing', canary: 'a canary release', 'commercial-contract': 'a customer contract',
  'assurance-contract': 'an assurance contract', agent: 'an agent', slot: 'a model slot', tender: 'a government tender',
};

/** The Safety page's parts, in page order. The crisis part leads instead while a crisis is active. */
export const SAFETY_PARTS = [['threat', 'Threat'], ['models', 'Exposed models'], ['defender', 'Defender'], ['factions', 'Factions'], ['defence', 'Collective defence']] as const;
export type SafetyPart = typeof SAFETY_PARTS[number][0] | 'crisis';

const isOffline = (model: ContainmentModel) => model.manualOffline || model.restoringUntilWeek !== null;
function matchesModel(model: ContainmentModel, filter: ModelFilter, query: string) {
  const matchesFilter = filter === 'all' || (filter === 'offline' ? isOffline(model) : model.exposed || model.pendingExposure);
  return matchesFilter && (!query || [model.name, model.modelId].some(value => value.toLocaleLowerCase('en-US').includes(query)));
}
function filterFor(model: ContainmentModel | undefined): ModelFilter {
  if (!model) return 'exposed';
  if (isOffline(model)) return 'offline';
  return model.exposed || model.pendingExposure ? 'exposed' : 'all';
}
function operatingStatus(model: ContainmentModel) {
  if (model.restoringUntilWeek !== null) return 'Restoring until Week ' + model.restoringUntilWeek;
  if (model.manualOffline) return 'Offline by request';
  if (model.corruptionBps >= CORRUPTION_RULES.rogueBps) return 'Compromised';
  return 'Available for live work';
}
function exposureText(model: ContainmentModel) {
  if (model.manualOffline && (model.exposed || model.pendingExposure)) return 'Offline · exposure remains';
  return (model.exposed ? 'Live exposure' : model.pendingExposure ? 'Pending exposure' : 'Not exposed') + ' · ' + operatingStatus(model);
}

/** Which part and record a Safety link asks for (`#world-containment/model/<id>`, `/threat`, `#world-crisis`...). */
export function safetyFocusFor(intent: StudioWorldSelection | null, requestedPanel: string | null): { part: SafetyPart; recordId?: string; detail?: 'assignments' } {
  if (intent?.kind === 'world-safety') {
    const part = intent.view === 'model' ? 'models' : intent.view === 'faction' ? 'factions' : intent.view;
    return { part, recordId: intent.recordId, ...(intent.view === 'model' && intent.detail ? { detail: intent.detail } : {}) };
  }
  return { part: requestedPanel === 'world-crisis' ? 'crisis' : 'threat' };
}

/** One part of the page. With `activePart` it is a tab of the Safety screen and shows only while it is the open one. */
function Part({ prefix, id, title, children, focused, activePart }: { prefix: string; id: SafetyPart; title: string; children: ReactNode; focused?: boolean; activePart?: SafetyPart }) {
  if (activePart !== undefined) return <section className="safety-part" {...screenPanel(prefix + '-' + id, activePart === id)} tabIndex={-1} data-requested={focused || undefined}>
    <h3 id={prefix + '-' + id + '-title'} className="visually-hidden">{title}</h3>{children}</section>;
  return <section className="safety-part" id={prefix + '-' + id} tabIndex={-1} aria-labelledby={prefix + '-' + id + '-title'} data-requested={focused || undefined}>
    <h3 id={prefix + '-' + id + '-title'}>{title}</h3>{children}</section>;
}

/** The threat, what drives it and what held it back last week. */
export function ThreatPart({ game, view }: { game: GameState; view: ContainmentView }) {
  const owner = game.playerCompanyId, world = game.slices.world, threat = view.threat, last = view.last;
  const drivers = [...view.models].filter(model => model.forecastGainBps > 0).sort((a, b) => b.forecastGainBps - a.forecastGainBps).slice(0, 3);
  const otherDefenders = last ? Object.entries(last.mitigation.defenders).filter(([id]) => id !== owner).reduce((sum, [, value]) => sum + value, 0) : 0;
  const cases = view.integrityCases.slice(-6).reverse();
  return <>
    <Metrics>
      <Metric label="Active threat">{threat ? threat.strength + ' strength' : 'None'}</Metric>
      <Metric label="World pressure">{percent(view.pressureBps)}</Metric>
      <Metric label="Threat started">{threat ? 'Week ' + threat.startWeek : '—'}</Metric>
      <Metric label="Next external crisis">{threat ? 'After the current threat' : world.containment.nextCrisisWeek > game.week ? 'Week ' + world.containment.nextCrisisWeek : 'Awaiting scheduling'}</Metric>
    </Metrics>
    <h4>What drives it</h4>
    <ul className="safety-drivers">
      <li>World pressure is {percent(view.pressureBps)}: higher pressure makes exposed models drift faster.</li>
      {threat?.factionId && <li>Attributed to <a href={'#world-containment/faction/' + threat.factionId}>{AI_FACTIONS[threat.factionId].name}</a>.</li>}
      {threat?.origin === 'owned' && <li>It started from one of your own models.</li>}
      {threat?.origin === 'rival' && <li>It started from a rival&apos;s model.</li>}
      {drivers.map(model => <li key={model.modelId}><strong>{model.name}</strong> gains +{percent(model.forecastGainBps)} corruption a week{model.forecastDriver ? ' through ' + EXPOSURE_SOURCE[model.forecastDriver.source.kind] : ''}.</li>)}
      {!drivers.length && <li>None of your models is gaining corruption this week.</li>}
    </ul>
    {last && <>
      <h4>Last week · Week {last.week}</h4>
      <Metrics>
        <Metric label="Escalation">{last.escalation} points</Metric>
        <Metric label="Your defender">{last.mitigation.defenders[owner] ?? 0} points</Metric>
        <Metric label="Other companies' defenders">{otherDefenders} points</Metric>
        <Metric label="Governments · factions · programmes">{last.mitigation.governments} · {last.mitigation.factions} · {last.mitigation.programmes} points</Metric>
      </Metrics>
    </>}
    {cases.length > 0 && <details className="inline-details"><summary>Integrity cases · {cases.length}</summary><ul className="world-record-list">
      {cases.map(item => <li key={item.id}><strong>Week {item.week}</strong>
        {item.mintedPacketId ? <a href={'#data/packet/' + encodeURIComponent(item.mintedPacketId)}>Open integrity dataset</a> : <span>Integrity cases recorded</span>}</li>)}
    </ul></details>}
  </>;
}

/** One model's corruption, power and repair controls, assignments and serving cost. */
function ModelDetail({ game, canAct, onQueue, model, detail }: Actions & { model: ContainmentModel; detail?: 'assignments' }) {
  const audit = governanceAudit(game, model.modelId);
  return <div className="safety-model-body">
    {/* Beside the list the controls need their model named; under its own row on a phone they do not. */}
    <header className="safety-detail-heading"><h4>{model.name}</h4><span className="small-note">{exposureText(model)}</span></header>
    <Metrics><Metric label="Current corruption">{percent(model.corruptionBps)}</Metric><Metric label="Forecast increase">+{percent(model.forecastGainBps)} / week</Metric>
      <Metric label="Protection">{model.protected ? 'Protected' : 'Can drift while exposed'}</Metric><Metric label="Status">{operatingStatus(model)}</Metric></Metrics>
    {model.unavailableReason && <p className="small-note">{model.unavailableReason}</p>}
    <div className="safety-model-actions">
      <ModelPowerControl game={game} modelId={model.modelId} canAct={canAct} onQueue={onQueue} taskAction={model.manualOffline && model.restoreFeeCents !== null ? undefined : 'world-safety'} />
      <ModelIntegrityControl game={game} modelId={model.modelId} canAct={canAct} onQueue={onQueue} showCorruption={false} taskAction={model.manualOffline ? 'world-safety' : undefined} />
    </div>
    <div className="safety-model-more">
      <details className="inline-details" open={detail === 'assignments' || undefined}><summary>Assignments</summary><ModelExposureAssignments game={game} modelId={model.modelId} /></details>
      <details className="inline-details"><summary>Serving cost</summary><ModelServingCostDetails game={game} modelId={model.modelId} /></details>
    </div>
    <div className="world-record-links"><a href={'#fleet/model/' + encodeURIComponent(model.modelId)}>Inspect model in Fleet</a>
      <a href={audit ? '#models/report/' + encodeURIComponent(audit.reportId) : '#models/audit/' + encodeURIComponent(model.modelId)}>{audit ? 'View Character audit' : 'Open Character evaluation'}</a></div>
  </div>;
}

/** Your models by exposure, most corrupted first: a screenful of the list, with the chosen model's
 * power and repair controls beside it. */
export function ModelsPart({ game, canAct, onQueue, view, focusId, focusDetail, focusKey }: Actions & { view: ContainmentView; focusId?: string; focusDetail?: 'assignments'; focusKey: number | null }) {
  const models = useMemo(() => [...view.models].sort((a, b) => b.corruptionBps - a.corruptionBps || a.name.localeCompare(b.name) || a.modelId.localeCompare(b.modelId)), [view]);
  const [filter, setFilter] = useState<ModelFilter>('exposed');
  const [query, setQuery] = useState('');
  const [page, setPage] = useState(0);
  const [chosen, setChosen] = useState<string | null>();
  const [seen, setSeen] = useState<number | null>(null);
  // Under the rows: the pager.
  const [listRef, size] = useFitRows<HTMLOListElement>({ rowPx: MODEL_ROW_PX, reservePx: 46, fallback: MODEL_PAGE, min: 4 });
  if (focusKey !== null && focusKey !== seen) {
    // A link to one model shows it, whatever the filter was.
    setSeen(focusKey);
    const target = models.find(model => model.modelId === focusId);
    const scope = filterFor(target);
    setFilter(scope); setQuery('');
    const index = models.filter(model => matchesModel(model, scope, '')).findIndex(model => model.modelId === focusId);
    setPage(Math.max(0, Math.floor(index / size))); setChosen(target ? target.modelId : undefined);
  }
  const filtered = models.filter(model => matchesModel(model, filter, query.trim().toLocaleLowerCase('en-US')));
  const missing = focusId && !models.some(model => model.modelId === focusId);
  const current = Math.min(page, Math.max(0, Math.ceil(filtered.length / size) - 1));
  const visible = filtered.slice(current * size, (current + 1) * size);
  // The page opens on its first model; choosing the open one again closes it.
  const selectedId = chosen === null ? null : visible.some(model => model.modelId === chosen) ? chosen! : visible[0]?.modelId ?? null;
  const show = (next: ModelFilter) => { setFilter(next); setPage(0); setChosen(undefined); };
  return <>
    <div className="safety-model-filters">
      <div className="segmented-control" role="group" aria-label="Model exposure">
        {MODEL_FILTERS.map(item => <button key={item.id} type="button" aria-pressed={filter === item.id} onClick={() => show(item.id)}>{item.label}</button>)}
      </div>
      <label className="line-control">Search models<input type="search" value={query} onChange={event => { setQuery(event.target.value); setPage(0); setChosen(undefined); }} /></label>
      <p role="status" className="small-note">{filtered.length} of {models.length} models</p>
    </div>
    {missing && <p className="capital-warning" role="status">This exact model is unavailable in the current lab.</p>}
    {visible.length ? <SideDetailList label="Models" className="safety-model-list" listRef={listRef} items={visible} idOf={model => model.modelId} openedByDefault={selectedId !== chosen}
      selectedId={selectedId} onSelect={setChosen} focusedId={focusId} detailId={model => 'safety-model-' + model.modelId}
      foot={filtered.length > size ? <WorkspacePager label="Models" page={current} count={filtered.length} size={size} onChange={value => { setPage(value); setChosen(undefined); }} /> : undefined}
      row={model => <><strong>{model.name}</strong><span className="side-detail-fact">{exposureText(model)}</span>
        <span className={'system-workspace-badge tone-' + (model.protected ? 'good' : model.corruptionBps ? 'warning' : 'neutral')}>{model.protected ? 'Protected' : percent(model.corruptionBps) + ' corruption'}</span></>}
      detail={model => <ModelDetail key={model.modelId + ':' + (focusId === model.modelId ? focusKey : '')} game={game} canAct={canAct} onQueue={onQueue} model={model} detail={focusId === model.modelId ? focusDetail : undefined} />} />
      : <p className="trust-empty">No models match these filters.</p>}
  </>;
}

/** The defender: its compute limit and the model slot that does the defending. */
export function DefenderPart({ game, canAct, onQueue, view }: Actions & { view: ContainmentView }) {
  const [draft, setDraft] = useState<string>();
  const value = draft ?? String(view.defenderLimitCU), limit = parseWhole(value);
  return <div className="safety-defender">
    <div className="safety-defender-settings">
      <Metrics><Metric label="Defender compute limit">{view.defenderLimitCU} CU</Metric><Metric label="Last defender mitigation">{view.last?.mitigation.defenders[game.playerCompanyId] ?? 0} points</Metric></Metrics>
      <p>Assign an audited model and set how much serving compute its defence can request.</p>
      <div className="safety-defender-limit">
        <label className="line-control">Defender limit (CU)<input type="number" min={DEFENDER_RULES.minLimitCU} max={DEFENDER_RULES.maxLimitCU} step={1} value={value} onChange={event => setDraft(event.target.value)} /></label>
        <ActionControl game={game} canAct={canAct} onQueue={onQueue} payload={limit === null ? null : { kind: 'set_defender_limit', limitCU: limit }} label="Set defender limit" taskAction="world-safety" emptyReason="Enter a whole compute limit." />
      </div>
    </div>
    <ModelSlotCard game={game} canAct={canAct} onQueue={onQueue} slotId="world.defender" />
  </div>;
}

/** The record a list opens on: the one a link asked for, then the one chosen since, else the first. */
function useChosenRecord(ids: readonly string[], focusId: string | undefined): [string | null, (id: string | null) => void, boolean] {
  const [chosen, setChosen] = useState<string | null>();
  const [lastFocus, setLastFocus] = useState<string>();
  if (focusId !== lastFocus) { setLastFocus(focusId); if (focusId && ids.includes(focusId)) setChosen(focusId); }
  const picked = chosen !== undefined && chosen !== null && ids.includes(chosen);
  return [chosen === null ? null : picked ? chosen : ids[0] ?? null, setChosen, !picked];
}

/** The AI factions, your channel and accord with each, and the envoy slot that talks to them. */
export function FactionsPart({ game, canAct, onQueue, focusId }: Actions & { focusId?: string }) {
  const owner = game.playerCompanyId, world = game.slices.world;
  const [selectedId, setChosen, byDefault] = useChosenRecord(FACTION_IDS, focusId);
  const row = (factionId: typeof FACTION_IDS[number]) => {
    const channel = world.factions.channels[owner + ':' + factionId], accord = world.factions.accords[owner + ':' + factionId];
    return { faction: world.factions.rows[factionId], channel, accord, standing: world.factions.rows[factionId].standing[owner] ?? AI_FACTIONS[factionId].standing,
      status: accord ? 'Accord until Week ' + accord.untilWeek : channel ? 'Channel open' : 'No channel' };
  };
  return <div className="safety-factions">
    <SideDetailList label="Factions" className="safety-record-list" items={FACTION_IDS} idOf={factionId => factionId} selectedId={selectedId} onSelect={setChosen}
      focusedId={focusId} openedByDefault={byDefault} detailId={factionId => 'safety-faction-' + factionId}
      row={factionId => { const { status, standing } = row(factionId); return <><strong>{AI_FACTIONS[factionId].name}</strong><span className="side-detail-fact">{status}</span>
        <span className="system-workspace-badge tone-neutral">{standing} standing</span></>; }}
      detail={factionId => { const { faction, channel, accord, standing, status } = row(factionId); return <div className="safety-record-body">
        <header className="safety-detail-heading"><h4>{AI_FACTIONS[factionId].name}</h4><span className="small-note">{status}</span></header>
        <p>{AI_FACTIONS[factionId].objective}</p>
        <Metrics><Metric label="Alignment">{faction.alignment} / 100</Metric><Metric label="Standing">{standing} / 100</Metric>
          <Metric label="Capability">{percent(faction.capabilityBps)}</Metric><Metric label="Faction compute">{faction.computeCU} CU</Metric>
          {faction.last && <Metric label={(world.factions.last ? 'Week ' + world.factions.last.week : 'Last week') + ' support · pressure'}>{faction.last.support} · {faction.last.pressure} points</Metric>}</Metrics>
        <div className="safety-actions">
          <ActionControl game={game} canAct={canAct} onQueue={onQueue} payload={{ kind: accord ? 'cancel_faction_accord' : channel ? 'propose_faction_accord' : 'open_faction_channel', factionId }}
            label={accord ? 'End accord' : channel ? 'Propose accord' : 'Open channel'} taskAction="world-safety" />
          {channel && <ActionControl game={game} canAct={canAct} onQueue={onQueue} payload={{ kind: 'cancel_faction_channel', factionId }} label="Close channel" compact />}
        </div>
      </div>; }} />
    <div className="safety-envoy">
      <h4>Envoy</h4>
      <ModelSlotCard game={game} canAct={canAct} onQueue={onQueue} slotId="world.envoy" />
    </div>
  </div>;
}

/** Defence programmes run by each company, with partnerships you can fund. */
export function DefencePart({ game, canAct, onQueue, focusId }: Actions & { focusId?: string }) {
  const owner = game.playerCompanyId, world = game.slices.world;
  const programmes = Object.values(world.defense.programmes);
  const [selectedId, setChosen, byDefault] = useChosenRecord(programmes.map(programme => programme.companyId), focusId);
  if (!programmes.length) return <p className="trust-empty">No defence programmes are running yet.</p>;
  const nameOf = (companyId: string) => game.slices.company.companies[companyId]?.name ?? 'Defence programme';
  const titleOf = (companyId: string) => DEFENSE_PROGRAMMES.find(item => item.companyKey === (companyId === owner ? 'player' : companyId))?.name ?? 'Defence programme';
  return <SideDetailList label="Defence programmes" className="safety-record-list" items={programmes} idOf={programme => programme.companyId} selectedId={selectedId} onSelect={setChosen}
    focusedId={focusId} openedByDefault={byDefault} detailId={programme => 'safety-defence-' + programme.companyId}
    row={programme => <><strong>{nameOf(programme.companyId)}</strong><span className="side-detail-fact">{titleOf(programme.companyId)}</span>
      <span className="system-workspace-badge tone-neutral">{percent(programme.readinessBps)} ready</span></>}
    detail={programme => {
      const partnership = world.defense.partnerships[owner + ':' + programme.companyId];
      return <div className="safety-record-body">
        <header className="safety-detail-heading"><h4>{nameOf(programme.companyId)}</h4><span className="small-note">{titleOf(programme.companyId)}</span></header>
        <Metrics><Metric label="Lifetime aid">{programme.totalAid} points</Metric><Metric label="Last aid">{programme.last?.aid ?? 0} points</Metric>
          <Metric label="Last defence compute">{programme.last?.defenceCU ?? 0} CU</Metric><Metric label="Last operating cost">{formatMoney(programme.last?.costCents ?? 0)}</Metric>
          <Metric label="Partnership">{partnership ? 'Until Week ' + partnership.untilWeek + ' · ' + formatMoney(partnership.grantCents) + ' · +' + percent(partnership.shareBonusBps) + ' defence share' : 'None'}</Metric></Metrics>
        {programme.companyId === owner ? <p className="small-note">This is your programme. Its aid comes from your defender.</p>
          : <ActionControl game={game} canAct={canAct} onQueue={onQueue} payload={{ kind: 'fund_defense_partnership', partnerCompanyId: programme.companyId }} label="Fund defence partnership" taskAction="world-safety" />}
      </div>;
    }} />;
}

/** All containment parts in page order. `crisis` is the crisis part, which the Safety screen places itself. */
export function SafetyParts({ game, canAct, onQueue, prefix, focus, focusKey, crisis, showLockRule = true, activePart }: Actions & { prefix: string;
  focus: ReturnType<typeof safetyFocusFor>; focusKey: number | null; crisis?: ReactNode; showLockRule?: boolean;
  /** Set on the Safety screen, where each part is a tab: only this part shows. Unset, the parts are stacked. */
  activePart?: SafetyPart }) {
  const owner = game.playerCompanyId, unlocked = game.slices.world.unlockedWeek !== null;
  const view = useMemo(() => unlocked ? getContainmentView(game, owner, true) : null, [game, owner, unlocked]);
  if (!view) return <WorldLockedNote game={game} showRule={showLockRule} />;
  return <>
    {crisis}
    <Part activePart={activePart} prefix={prefix} id="threat" title="Threat" focused={focus.part === 'threat'}><ThreatPart game={game} view={view} /></Part>
    <Part activePart={activePart} prefix={prefix} id="models" title="Exposed models" focused={focus.part === 'models'}>
      <ModelsPart game={game} canAct={canAct} onQueue={onQueue} view={view} focusId={focus.part === 'models' ? focus.recordId : undefined} focusDetail={focus.detail} focusKey={focus.part === 'models' ? focusKey : null} />
    </Part>
    <Part activePart={activePart} prefix={prefix} id="defender" title="Defender" focused={focus.part === 'defender'}><DefenderPart game={game} canAct={canAct} onQueue={onQueue} view={view} /></Part>
    <Part activePart={activePart} prefix={prefix} id="factions" title="Factions" focused={focus.part === 'factions'}><FactionsPart game={game} canAct={canAct} onQueue={onQueue} focusId={focus.part === 'factions' ? focus.recordId : undefined} /></Part>
    <Part activePart={activePart} prefix={prefix} id="defence" title="Collective defence" focused={focus.part === 'defence'}><DefencePart game={game} canAct={canAct} onQueue={onQueue} focusId={focus.part === 'defence' ? focus.recordId : undefined} /></Part>
  </>;
}

/** Classic layout's containment panel (Studio shows the same parts on the Safety screen). */
export function WorldContainmentPanel({ game, canAct, onQueue }: PanelProps) {
  const intent = useStudioWorldSelection();
  return <Section id="world-containment" title="Safety & containment" className="world-workspace safety-screen">
    <SafetyParts game={game} canAct={canAct} onQueue={onQueue} prefix="world-containment" focus={safetyFocusFor(intent, null)} focusKey={intent?.intentId ?? null} />
  </Section>;
}
