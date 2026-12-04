'use client';

import { useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { Search } from 'lucide-react';
import type { CommandPayload, DataPacket, GameState } from '../contracts/types';
import type { DataCatalogItem } from '../contracts/wave2-lab';
import { CONTENT } from '../content/catalog';
import { DATA_CATALOG } from '../content/wave2-lab';
import { ADVANCED_DOMAINS, ADVANCED_SKILL_LABELS } from '../content/advanced-skills';
import { formatMoney, formatUnits } from '../core/math';
import { dataCatalogResearch, eraPreparationStaff, eraPurchaseQualityBps, getDataQualityView } from '../modules/data-quality';
import { researchKnownAt } from '../modules/era-technology-effects';
import { packetSources } from '../modules/lab-planner';
import { getAvailableRoleCapacity } from '../modules/workforce';
import { formatWorkPoints } from '../modules/workforce-points';
import { ActionControl, Section } from './components';
import { searchDataCatalog } from './data-catalog';
import type { PanelProps } from './panels';
import { useStudioDataSelection, useStudioTaskActions } from './studio-interaction-context';
import type { StudioTaskActions } from './studio-interaction-context';
import { WorkspaceTabs } from './workspace-views';
import { ModelSlotCard, slotScore } from './model-slot-card';
import { OPERATIONAL_LOG_SOURCES, type LogSource } from '../contracts/operational-logs';
import { OPERATIONAL_LOG_LABELS } from '../modules/operational-logs';

type DataArea = 'library' | 'catalog';
type DatasetCollection = 'active' | 'archived';
type DetailView = 'overview' | 'sources' | 'quality';
interface ItemViews { detail: DetailView; quality: 'curation' | 'deduplication'; sourcePage: number }
interface BrowseDraft { query: string; page: number }
type QualityView = ReturnType<typeof getDataQualityView>;
type Preparation = GameState['slices']['data']['preparationJobs'][string];
const CORE_LABELS = { conversation: 'Conversation', documents: 'Documents', coding: 'Coding', tools: 'Tool use' };
const initialViews = (): ItemViews => ({ detail: 'overview', quality: 'curation', sourcePage: 0 });
const ownsPacket = (game: GameState, packet: DataPacket) => packet.companyId === game.playerCompanyId || (!packet.companyId && packet.id === CONTENT.starterData.id);
const ownPackets = (game: GameState) => Object.values(game.slices.data.packets).filter(packet => ownsPacket(game, packet));
const packetCollection = (packet: DataPacket): DatasetCollection => packet.archived ? 'archived' : 'active';
const sourceName = (game: GameState, id: string) => DATA_CATALOG.find(item => item.id === id)?.name ?? game.slices.data.packets[id]?.name ?? (id.startsWith('legacy-') ? 'Original source (legacy record)' : 'Retained source ' + id);

function DataFacts({ rows }: { rows: Array<{ label: string; value: ReactNode }> }) {
  return <dl className="data-facts">{rows.map(row => <div key={row.label}><dt>{row.label}</dt><dd>{row.value}</dd></div>)}</dl>;
}

export function DataPager({ label, page, size, count, onPage }: { label: string; page: number; size: number; count: number; onPage: (page: number) => void }) {
  if (count <= size) return <div className="data-browser-pager"><span aria-live="polite">{count} {count === 1 ? 'result' : 'results'}</span></div>;
  const last = Math.max(0, Math.ceil(count / size) - 1);
  return <nav className="data-browser-pager" aria-label={label + ' pages'}>
    <button type="button" aria-label={'Previous ' + label} disabled={page === 0} onClick={() => onPage(page - 1)}>Previous</button>
    <span aria-live="polite">{count ? page * size + 1 : 0}–{Math.min((page + 1) * size, count)} of {count}</span>
    <button type="button" aria-label={'Next ' + label} disabled={page >= last} onClick={() => onPage(page + 1)}>Next</button>
  </nav>;
}

function preparationStatus(packet: DataPacket, job: Preparation | undefined, queued: boolean, dataCapacity: number) {
  if (packet.prepared) return 'Ready for training';
  if (!job) return queued ? 'Scheduled' : 'Needs preparation';
  if (job.status === 'paused') return 'Preparation paused';
  if (dataCapacity === 0 || (job.lastProgress === 0 && !!job.lastBottleneck)) return 'Waiting for Data points';
  return job.lastBottleneck ? 'Limited Data points' : job.lastProgress > 0 ? 'Preparation in progress' : 'Waiting to begin';
}

function PacketOverview({ packet }: { packet: DataPacket }) {
  return <div className="data-overview">
    <DataFacts rows={[{ label: 'Raw data', value: packet.rawUnits + ' units' }, { label: 'Training-ready data', value: packet.readyUnits + ' units' }, { label: 'Quality', value: packet.qualityBps / 100 + ' / 100' }, { label: 'Behavior examples', value: (packet.behaviorUnits ?? 0) + ' units' }, { label: 'General training data', value: (packet.broadUnits ?? 0) + ' units' }, { label: 'Revision', value: packet.revision ?? 0 }]} />
    <SkillCoverage item={packet} />
    {packet.policy && <p className="data-scope-note">{packet.policy.pairs} matched allowed/restricted pairs · {packet.policy.pairs * 2} labeled cases. These teach request boundaries, not skills, general knowledge, or behavior.</p>}
    {packet.feedback && <p className="data-scope-note">Reviewed customer feedback ({packet.feedback.mode}) trains specific skills, not a new foundation. Consent and model licenses still apply.</p>}
    {packet.synthetic && <p className="data-scope-note">Reviewed synthetic examples for {CORE_LABELS[packet.synthetic.domain].toLowerCase()}. The accepted audit is fixed; use targeted synthetic training.</p>}
  </div>;
}

function CatalogOverview({ item }: { item: DataCatalogItem }) {
  return <div className="data-overview">
    <DataFacts rows={[{ label: 'Raw examples', value: item.rawUnits + ' units' }, { label: 'Quality', value: item.qualityBps / 100 + ' / 100' }, { label: 'Preparation work', value: formatWorkPoints(item.preparationStaff) + ' Data points' }, { label: 'Behavior examples', value: item.behaviorUnits + ' units' }, { label: 'General training data', value: item.broadUnits + ' units' }]} />
    <SkillCoverage item={item} />
    {(item.broadUnits > 0 || item.behaviorUnits > 0 || item.id.includes('policy')) && <p className="data-scope-note">{item.broadUnits ? 'General examples support foundation training. ' : ''}{item.behaviorUnits ? 'Behavior examples support reliability training. ' : ''}{item.id.includes('policy') ? 'Matched request pairs teach when to allow or refuse requests.' : ''}</p>}
  </div>;
}

function SkillCoverage({ item }: { item: Pick<DataPacket, 'coverageBps' | 'advancedCoverageBps'> }) {
  const rows = [
    ...Object.entries(CORE_LABELS).map(([domain, label]) => ({ domain, label, value: item.coverageBps[domain as keyof typeof CORE_LABELS] })),
    ...ADVANCED_DOMAINS.map(domain => ({ domain, label: ADVANCED_SKILL_LABELS[domain], value: item.advancedCoverageBps?.[domain] ?? 0 })),
  ];
  return <section className="data-coverage" aria-label="Coverage by skill"><h4>Skill coverage</h4>
    <dl className="data-coverage-rows">{rows.map(row => <div key={row.domain} data-skill={row.domain}><dt>{row.label}</dt><dd>{row.value / 100}%</dd></div>)}</dl>
    <p>Share of examples relevant to each skill, not a trained model score.</p>
  </section>;
}

function DataRights({ rights }: { rights: DataPacket['rights'] }) {
  return <DataFacts rows={[{ label: 'Hosted use', value: rights.hosted ? 'Allowed' : 'Unavailable' }, { label: 'Weight distribution', value: rights.weights ? 'Allowed' : 'Unavailable' }, { label: 'Feedback reuse', value: rights.feedback ? 'Allowed' : 'Not included' }]} />;
}

function DatasetSourceLink({ game, id }: { game: GameState; id: string }) {
  const packet = game.slices.data.packets[id], label = sourceName(game, id);
  return packet && ownsPacket(game, packet) ? <a href={'#data/packet/' + encodeURIComponent(id)}>{label}</a> : <span>{label}</span>;
}

function PacketSources({ game, packet, selection, onViews }: { game: GameState; packet: DataPacket; selection: ItemViews; onViews: (patch: Partial<ItemViews>) => void }) {
  const sources = packetSources(packet), size = 3, page = Math.min(selection.sourcePage, Math.max(0, Math.ceil(sources.length / size) - 1));
  return <div className="data-source-details">
    <section className="data-source-permissions" aria-label="Dataset permissions"><h4>Permissions</h4>
      <DataRights rights={packet.rights} />
    </section>
    <section className="data-lineage" aria-label="Source history"><h4>Source history</h4>
      {packet.parentPacketId && <p>Derived from <strong><DatasetSourceLink game={game} id={packet.parentPacketId} /></strong>. Its underlying sources remain the same.</p>}
      <ul className="data-source-history" aria-label="Underlying data sources">{sources.slice(page * size, (page + 1) * size).map(id => <li key={id} data-source-id={id}>{id === packet.id ? <span>{sourceName(game, id)}</span> : <DatasetSourceLink game={game} id={id} />}<code>{id}</code></li>)}</ul>
      <DataPager label="data sources" page={page} size={size} count={sources.length} onPage={sourcePage => onViews({ sourcePage })} />
    </section>
    <p className="data-scope-note">Each source counts once when datasets are combined. Training and revisions inherit these permissions; curation and cleanup do not grant new rights.</p>
    {packet.feedback && <p>Reviewed customer consent and the original model licenses continue to apply.</p>}
    {packet.policy && <p>Curation improves pair quality without adding new allowed/restricted pairs.</p>}
    {packet.deduplication && <p>Cleanup source: <DatasetSourceLink game={game} id={packet.deduplication.sourcePacketId} />. Curation preserves this cleanup and still requires its own staff work.</p>}
  </div>;
}

function QualityTools({ packet, quality, selection, onViews }: { packet: DataPacket; quality: QualityView; selection: ItemViews; onViews: (patch: Partial<ItemViews>) => void }) {
  return <section aria-label="Data quality tools"><h4 className="visually-hidden">Improve data quality</h4>
    <label className="data-improvement-choice">Improvement method<select value={selection.quality} onChange={event => onViews({ quality: event.target.value as ItemViews['quality'] })}><option value="curation">Curation · improve quality</option><option value="deduplication">Deduplication · reduce repeated work</option></select></label>
    <div className="data-improvement-summary" data-improvement={selection.quality}>{selection.quality === 'curation' ? <>
      <DataFacts rows={[{ label: 'Current quality', value: packet.qualityBps / 100 + ' / 100' }, { label: 'Existing data', value: packet.readyUnits + ' ready units' }]} />
      <p>Curation creates a better-quality revision. Its source examples, coverage, and licenses stay the same.</p>
      <p>Requires Data curation (R2). The action checks preparation, quality limits, and any existing revision.</p>
    </> : <>
      <h4 className="visually-hidden">Deduplication and processing cost</h4>
      <DataFacts rows={[{ label: 'Unique source data', value: quality.sourceUnits + ' units' }, { label: 'Repeated processing', value: quality.duplicateProcessingUnits + ' units' }, { label: 'Passes before cleanup', value: quality.processedUnits + ' units' }, { label: 'Future training-work saving', value: quality.reductionBps / 100 + '%' }]} />
      <p>{quality.explanation}</p><p>Up to 10% of future update work, weighted by source use. Other compute and memory costs stay separate.</p>
    </>}</div>
  </section>;
}

function ResourceLink({ actions, research }: { actions: StudioTaskActions | null; research?: string }) {
  return research ? actions?.openResearch ? <button type="button" className="data-text-action" onClick={() => actions.openResearch!(research)}>Open {research} research</button> : <a className="data-text-action" href="#research">Open research pathways</a>
    : actions ? <button type="button" className="data-text-action" onClick={actions.reviewResources}>Review staff plan</button> : <a className="data-text-action" href="#people">Review staff plan</a>;
}

function PacketAction({ game, packet, quality, preparation, selection, dataCapacity, actions, canAct, onQueue }: Pick<PanelProps, 'game' | 'canAct' | 'onQueue'> & {
  packet: DataPacket; quality: QualityView; preparation?: Preparation; selection: ItemViews; dataCapacity: number; actions: StudioTaskActions | null;
}) {
  const archivePayload = { kind: 'set_dataset_archived', packetId: packet.id, archived: !packet.archived } as const;
  if (packet.archived) return <aside className="data-action-rail" aria-label="Dataset action and requirements">
    <h4>Availability</h4>
    <ActionControl game={game} payload={archivePayload} label="Restore dataset" canAct={canAct} onQueue={onQueue} />
  </aside>;
  const qualityTask = selection.detail === 'quality', cleanup = qualityTask && selection.quality === 'deduplication';
  let payload: CommandPayload | null = null, label = '', title = packet.prepared ? 'Ready to use' : 'Cost and requirements';
  if (qualityTask && !cleanup) { payload = { kind: 'curate_data', packetId: packet.id }; label = 'Start curation'; title = 'Curation requirements'; }
  else if (cleanup && !quality.rollout && !quality.receipt) { payload = { kind: 'start_system_rollout', method: 'deduplication' }; label = 'Install deduplication system'; title = 'Install before cleaning'; }
  else if (preparation && (!qualityTask || quality.pending)) { payload = { kind: 'set_job_paused', jobId: preparation.id, paused: preparation.status !== 'paused' }; label = preparation.status === 'paused' ? 'Resume data preparation' : 'Pause data preparation'; title = 'Preparation progress'; }
  else if (cleanup && !quality.cleaned) { payload = { kind: 'deduplicate_data', packetId: packet.id }; label = 'Clean repeated processing'; title = 'Cleanup requirements'; }
  else if (!packet.prepared) { payload = { kind: 'prepare_data', packetId: packet.id }; label = 'Prepare data'; }
  return <aside className="data-action-rail" aria-label="Dataset action and requirements">
    <h4>{title}</h4>
    {payload ? <ActionControl game={game} payload={payload} label={label} canAct={canAct} onQueue={onQueue} taskAction="prepare-data" /> : <>
      <p>{cleanup ? 'Cleanup finished. Use this version in a new training plan to receive its source saving.' : 'Choose this dataset in a training plan. It is reusable; copies and repeated runs do not add examples. Preparing or improving data does not start model training.'}</p>
      {actions?.openTask ? <button type="button" className="data-primary-link" onClick={() => actions.openTask!('train-model')}>Open model training</button> : <a className="data-primary-link" href="#lab-projects">Open model training</a>}
    </>}
    {preparation && <div className="data-job-progress"><p>{formatWorkPoints(preparation.completedStaff)} of {formatWorkPoints(preparation.requiredStaff)} Data points complete.</p><progress value={preparation.completedStaff} max={preparation.requiredStaff} aria-label="Selected dataset preparation progress" />{preparation.lastBottleneck && preparation.status !== 'paused' && <p className="data-blocker">{preparation.lastBottleneck}</p>}</div>}
    {!packet.prepared && <div className="data-staff-readiness" data-waiting={dataCapacity === 0}>
      <strong>{dataCapacity === 0 ? 'Waiting for Data points' : formatWorkPoints(dataCapacity) + ' Data points / week available'}</strong>
      {dataCapacity === 0 && <p>{preparation ? 'This project needs Data points to continue.' : 'You can schedule this work now, but it will wait until your team produces Data points.'}</p>}
      <ResourceLink actions={actions} />
    </div>}
    {qualityTask && !cleanup && !(game.slices.research.completedByCompany[game.playerCompanyId] ?? []).includes('R2') && <ResourceLink actions={actions} research="R2" />}
    {cleanup && !quality.researched && <ResourceLink actions={actions} research="R2A" />}
    {cleanup && quality.rollout && quality.rollout.status !== 'active' && <div className="data-installation-progress"><strong>System installation · {quality.rollout.status === 'ready' ? 'available Week ' + quality.rollout.readyWeek : 'in progress'}</strong>
      <DataFacts rows={[{ label: 'Design work', value: formatWorkPoints(quality.rollout.completedStaff) + ' / ' + formatWorkPoints(quality.rollout.requiredStaff) + ' points' }, { label: 'Development work', value: formatUnits(quality.rollout.completedWork) + ' / ' + formatUnits(quality.rollout.requiredWork) + ' CUw' }]} />
      {quality.rollout.lastBottleneck && <p className="data-blocker">{quality.rollout.lastBottleneck}</p>}
    </div>}
    <div className="data-archive-action"><ActionControl game={game} payload={archivePayload} label="Archive dataset" canAct={canAct} onQueue={onQueue} compact /></div>
  </aside>;
}

export function SelectedPacket({ game, packet, selection, onViews, dataCapacity, actions, canAct, onQueue }: Pick<PanelProps, 'game' | 'canAct' | 'onQueue'> & {
  packet: DataPacket; selection: ItemViews; onViews: (patch: Partial<ItemViews>) => void; dataCapacity: number; actions: StudioTaskActions | null;
}) {
  const quality = getDataQualityView(game, packet);
  const preparation = Object.values(game.slices.data.preparationJobs).find(job => job.companyId === game.playerCompanyId && job.packetId === packet.id && job.status !== 'complete');
  const queued = game.queuedCommands.some(command => command.companyId === game.playerCompanyId && command.payload.kind === 'prepare_data' && command.payload.packetId === packet.id);
  const archiveChange = game.queuedCommands.find(command => command.companyId === game.playerCompanyId && command.payload.kind === 'set_dataset_archived' && command.payload.packetId === packet.id);
  const archiveStatus = archiveChange?.payload.kind === 'set_dataset_archived' ? (archiveChange.payload.archived ? 'Archive' : 'Restore') + ' scheduled for Week ' + archiveChange.issuedForWeek : null;
  const tabs = [{ id: 'overview' as const, label: 'Details' }, ...(!packet.archived ? [{ id: 'quality' as const, label: 'Improve' }] : []), { id: 'sources' as const, label: 'Sources' }];
  const detailView = packet.archived && selection.detail === 'quality' ? 'overview' : selection.detail;
  return <section className="data-selected-item" data-selected-packet={packet.id} aria-label="Selected dataset">
    <header className="data-selection-heading"><h3>{packet.name}</h3><span className="data-item-status" data-ready={!packet.archived && packet.prepared}>{packet.archived ? 'Archived' : preparationStatus(packet, preparation, queued, dataCapacity)}</span>
      {archiveStatus && <p className="data-archive-status" role="status">{archiveStatus}</p>}
    </header>
    <div className="data-selected-layout"><div className="data-item-inspection">
      <WorkspaceTabs id="data-item-detail" label="Dataset details" items={tabs} value={detailView} onChange={detail => onViews({ detail })} />
      {tabs.map(tab => <div key={tab.id} id={'data-item-detail-panel-' + tab.id} role="tabpanel" aria-labelledby={'data-item-detail-tab-' + tab.id} tabIndex={0} hidden={detailView !== tab.id}>
        {detailView === tab.id && (tab.id === 'overview' ? <PacketOverview packet={packet} /> : tab.id === 'sources' ? <PacketSources game={game} packet={packet} selection={selection} onViews={onViews} /> : <QualityTools packet={packet} quality={quality} selection={selection} onViews={onViews} />)}
      </div>)}
    </div><PacketAction game={game} packet={packet} quality={quality} preparation={preparation} selection={selection} dataCapacity={dataCapacity} actions={actions} canAct={canAct} onQueue={onQueue} /></div>
  </section>;
}

export function SelectedCatalogItem({ game, item, onOwned, canAct, onQueue }: Pick<PanelProps, 'game' | 'canAct' | 'onQueue'> & {
  item: DataCatalogItem; onOwned: (id: string) => void;
}) {
  const owned = ownPackets(game).find(packet => packet.catalogId === item.id);
  const actions = useStudioTaskActions(), requirement = dataCatalogResearch(item.id);
  const locked = requirement && !researchKnownAt(game, game.playerCompanyId, requirement.id);
  const quote = { ...item, qualityBps: eraPurchaseQualityBps(game, game.playerCompanyId, item),
    preparationStaff: eraPreparationStaff(game, game.playerCompanyId, item.preparationStaff) };
  return <section className="data-selected-item" data-selected-catalog={item.id} aria-label="Selected dataset and cost">
    <header className="data-selection-heading"><h3>{item.name}</h3><span className="data-item-status">{owned?.archived ? 'In Archived datasets' : owned ? 'In My datasets' : locked ? 'Research needed' : 'Catalog source'}</span></header>
    <div className="data-selected-layout"><div className="data-item-inspection"><CatalogOverview item={quote} />
    </div><aside className="data-action-rail" aria-label="Acquisition action and requirements"><h4>Acquire this source</h4>
      <ActionControl game={game} payload={{ kind: 'buy_data', catalogId: item.id }} label="Acquire dataset" canAct={canAct} onQueue={onQueue} />
      {locked && <ResourceLink actions={actions} research={requirement.id} />}
      {owned && <button type="button" className="data-text-action" onClick={() => onOwned(owned.id)}>View owned dataset</button>}
      <section className="data-acquisition-permissions" aria-label="Source permissions"><h4>Permissions</h4><DataRights rights={item.rights} /><p>Acquire, prepare, then train. Purchase and preparation are separate actions; revisions keep these permissions.</p></section>
    </aside></div>
  </section>;
}

/** One owner retains exact selection, searches, paging and per-item task views. */
export function DataPanel({ game, canAct, onQueue }: PanelProps) {
  const packets = ownPackets(game), actions = useStudioTaskActions(), intent = useStudioDataSelection();
  const [area, setArea] = useState<DataArea | 'slot'>('library');
  const [collection, setCollection] = useState<DatasetCollection>('active');
  const [slotVisited, setSlotVisited] = useState(false);
  const [packetId, setPacketId] = useState(() => packets.some(item => item.id === CONTENT.starterData.id && !item.archived) ? CONTENT.starterData.id : '');
  const [catalogId, setCatalogId] = useState(DATA_CATALOG[0].id);
  const [lastSelected, setLastSelected] = useState<Partial<Record<DatasetCollection, string>>>({});
  const [browsing, setBrowsing] = useState<Record<DataArea | 'archived', BrowseDraft>>({ library: { query: '', page: 0 }, archived: { query: '', page: 0 }, catalog: { query: '', page: 0 } });
  const [views, setViews] = useState<Record<string, ItemViews>>({});
  const [appliedIntent, setAppliedIntent] = useState<number | null>(null), [explicitSelection, setExplicitSelection] = useState(false), [selectionProblem, setSelectionProblem] = useState<string | undefined>();
  const [pageSize, setPageSize] = useState(4), frame = useRef<HTMLDivElement>(null);
  const incoming = intent !== null && intent.intentId !== appliedIntent, incomingPacket = incoming && intent.view !== 'catalog';
  const requestedId = incomingPacket ? intent.packetId : packetId;
  const requested = packets.find(item => item.id === requestedId);
  const activeCollection = requested ? packetCollection(requested) : collection;
  const library = packets.filter(item => packetCollection(item) === activeCollection);
  const packet = requested ?? (incomingPacket || explicitSelection ? undefined : library[0]);
  const activeArea = incoming ? intent.view === 'catalog' ? 'catalog' : 'library' : area;
  if (activeCollection !== collection) {
    setCollection(activeCollection);
    if (requested) setLastSelected(previous => ({ ...previous, [activeCollection]: requested.id }));
  }
  if (incoming) {
    if (intent.view !== 'catalog') {
      setPacketId(intent.packetId ?? ''); setExplicitSelection(true); setSelectionProblem(intent.unavailableReason);
      if (requested?.archived) setBrowsing(previous => ({ ...previous, archived: { query: '', page: Math.floor(library.indexOf(requested) / pageSize) } }));
    }
    setArea(intent.view === 'catalog' ? 'catalog' : 'library'); setAppliedIntent(intent.intentId);
  }
  useEffect(() => {
    if (!frame.current || typeof ResizeObserver === 'undefined') return;
    const target = frame.current;
    const resize = () => {
      if (!window.matchMedia('(min-width: 1180px) and (min-height: 700px)').matches) { setPageSize(4); return; }
      const height = target.getBoundingClientRect().height;
      setPageSize(Math.max(2, Math.min(5, Math.floor((height - 210) / 76))));
    };
    const observer = new ResizeObserver(resize); observer.observe(target); resize();
    window.addEventListener('resize', resize); return () => { observer.disconnect(); window.removeEventListener('resize', resize); };
  }, []);
  const browsingArea = activeArea === 'catalog' ? 'catalog' : activeCollection === 'archived' ? 'archived' : 'library';
  const browse = browsing[browsingArea], words = browse.query.trim().toLocaleLowerCase().split(/\s+/).filter(Boolean);
  const filteredPackets = library.filter(item => { const haystack = [item.name, item.prepared ? 'ready prepared' : 'unprepared', ...Object.entries(CORE_LABELS).filter(([key]) => item.coverageBps[key as keyof typeof CORE_LABELS] >= 5000).map(([, label]) => label), ...(item.advancedCoverageBps ? ADVANCED_DOMAINS.filter(domain => item.advancedCoverageBps![domain] >= 5000).map(domain => ADVANCED_SKILL_LABELS[domain]) : []), item.broadUnits ? 'foundation general broad' : '', item.behaviorUnits ? 'behavior reliability' : '', item.policy ? 'policy' : '', item.feedback ? 'feedback' : '', item.synthetic ? 'synthetic' : ''].join(' ').toLocaleLowerCase(); return words.every(word => haystack.includes(word)); });
  const catalog = DATA_CATALOG.find(item => item.id === catalogId), offers = searchDataCatalog(browse.query);
  const rows = activeArea === 'library' ? filteredPackets.map(item => ({ id: item.id, name: item.name, meta: (item.prepared ? 'Ready' : 'Unprepared') + ' · ' + item.qualityBps / 100 + '% quality', tag: item.readyUnits + ' ready units' }))
    : offers.map(item => ({ id: item.id, name: item.name, meta: item.rawUnits + ' units · ' + item.qualityBps / 100 + '% quality', tag: formatMoney(item.feeCents) }));
  const page = Math.min(browse.page, Math.max(0, Math.ceil(rows.length / pageSize) - 1));
  const selectedId = activeArea === 'library' ? packet?.id ?? requestedId : catalogId;
  const key = activeArea + ':' + selectedId, selectedViews = views[key] ?? initialViews();
  const onViews = (patch: Partial<ItemViews>) => setViews(previous => ({ ...previous, [key]: { ...(previous[key] ?? initialViews()), ...patch } }));
  const onBrowse = (patch: Partial<BrowseDraft>) => setBrowsing(previous => ({ ...previous, [browsingArea]: { ...previous[browsingArea], ...patch } }));
  const choosePacket = (id: string) => {
    setPacketId(id); setExplicitSelection(true); setSelectionProblem(undefined);
    const next = packets.find(item => item.id === id);
    if (next) setLastSelected(previous => ({ ...previous, [packetCollection(next)]: id }));
  };
  const chooseCollection = (next: DatasetCollection) => {
    if (next === activeCollection) return;
    const remembered = lastSelected[next];
    setCollection(next); setExplicitSelection(false); setSelectionProblem(undefined);
    setPacketId(packets.find(item => item.id === remembered && packetCollection(item) === next)?.id ?? '');
  };
  const chooseOwned = (id: string) => { choosePacket(id); setArea('library'); };
  const choose = (id: string) => activeArea === 'catalog' ? setCatalogId(id) : choosePacket(id);
  const tabs = [{ id: 'library' as const, label: 'My datasets · ' + packets.length }, { id: 'catalog' as const, label: 'Data catalog · ' + DATA_CATALOG.length + ' sources' }];
  const dataCapacity = getAvailableRoleCapacity(game, game.playerCompanyId, 'data');
  return <Section title="Data" id="data" className="data-workspace"><div className="data-workspace-frame" ref={frame} data-page-size={pageSize}>
    <WorkspaceTabs id="data-workspace" label="Data workspace" items={[...tabs, { id: 'slot' as const, label: 'Model slot' }]} value={activeArea}
      onChange={next => { setArea(next); if (next === 'slot') setSlotVisited(true); }} />
    {tabs.map(tab => <div key={tab.id} id={'data-workspace-panel-' + tab.id} role="tabpanel" aria-labelledby={'data-workspace-tab-' + tab.id} tabIndex={0} hidden={activeArea !== tab.id}>{activeArea === tab.id && <div className="data-workspace-layout">
      <aside className="data-browser" aria-label={activeArea === 'catalog' ? 'Training data catalog' : 'Dataset library'}>
        {activeArea === 'library' && <div className="data-collection-switch" role="group" aria-label="Dataset collections">
          <button type="button" aria-pressed={activeCollection === 'active'} onClick={() => chooseCollection('active')}>Active</button><button type="button" aria-pressed={activeCollection === 'archived'} onClick={() => chooseCollection('archived')}>Archived</button>
        </div>}
        <label className="data-browser-search"><Search size={17} aria-hidden="true" /><span className="visually-hidden">{activeArea === 'catalog' ? 'Search training data' : activeCollection === 'archived' ? 'Search archived datasets' : 'Search my datasets'}</span><input type="search" placeholder="Find a dataset or skill" value={browse.query} onChange={event => onBrowse({ query: event.target.value, page: 0 })} /></label>
        <div className="data-browser-list" role="group" aria-label={activeArea === 'catalog' ? 'Available datasets' : activeCollection === 'archived' ? 'Archived datasets' : 'Active datasets'}>{rows.slice(page * pageSize, (page + 1) * pageSize).map(item => <button type="button" className="data-browser-item" key={item.id} data-data-choice={item.id} aria-pressed={selectedId === item.id} onClick={() => choose(item.id)}><strong>{item.name}</strong><span>{item.tag}</span><small>{item.meta}</small></button>)}</div>
        {!rows.length && browse.query && <p className="data-empty-results" role="status">No matching datasets. Clear the search or try a skill name.</p>}
        <DataPager label={activeArea === 'catalog' ? 'catalog datasets' : activeCollection === 'archived' ? 'archived datasets' : 'library datasets'} page={page} size={pageSize} count={rows.length} onPage={page => onBrowse({ page })} />
        {selectedId && !rows.slice(page * pageSize, (page + 1) * pageSize).some(item => item.id === selectedId) && <p className="data-selection-retained">Selected item kept in view{browse.query && !rows.some(item => item.id === selectedId) ? ' outside this search' : ' while browsing'}.</p>}
      </aside>
      {activeArea === 'catalog' ? catalog ? <SelectedCatalogItem game={game} item={catalog} onOwned={chooseOwned} canAct={canAct} onQueue={onQueue} /> : <div className="data-selection-unavailable" role="status">This catalog source is unavailable. Select an available source.</div>
        : packet ? <SelectedPacket game={game} packet={packet} selection={selectedViews} onViews={onViews} dataCapacity={dataCapacity} actions={actions} canAct={canAct} onQueue={onQueue} /> : <div className="data-selection-unavailable" role="status">{(incoming ? intent.unavailableReason : selectionProblem) ?? (explicitSelection || incomingPacket ? 'This dataset is unavailable. Choose another to continue.' : activeCollection === 'archived' ? 'No archived datasets.' : 'No active datasets.')}</div>}
    </div>}</div>)}
    <div id="data-workspace-panel-slot" role="tabpanel" aria-labelledby="data-workspace-tab-slot" tabIndex={0} hidden={activeArea !== 'slot'}>
      {slotVisited && <div className="fleet-product-slots"><ModelSlotCard game={game} canAct={canAct} onQueue={onQueue} slotId="data-curator" />
        <OperationalLogs game={game} canAct={canAct} onQueue={onQueue} /></div>}
    </div>
  </div></Section>;
}

function OperationalLogs({ game, canAct, onQueue }: Pick<PanelProps, 'game' | 'canAct' | 'onQueue'>) {
  const [source, setSource] = useState<LogSource>('documents');
  const buckets = game.slices.data.operationalLogs?.[game.playerCompanyId], bucket = buckets?.[source];
  return <section className="fleet-slot-card" aria-label="Operational logs"><h3>Operational logs</h3>
    <label className="line-control" htmlFor="operational-log-source">Log source<select id="operational-log-source" value={source} onChange={event => setSource(event.target.value as LogSource)}>
      {OPERATIONAL_LOG_SOURCES.map(id => <option key={id} value={id}>{OPERATIONAL_LOG_LABELS[id]} · {buckets?.[id]?.units.toLocaleString('en-US') ?? '0'} units</option>)}
    </select></label>
    {bucket && <p className="small-note">Quality {slotScore(Math.floor(bucket.qualityUnits / bucket.units))} · updated Week {bucket.lastWeek}</p>}
    <ActionControl game={game} payload={{ kind: 'package_operational_logs', source }} label="Package logs as a dataset" canAct={canAct} onQueue={onQueue} />
  </section>;
}
