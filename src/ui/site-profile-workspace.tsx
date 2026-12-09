'use client';

import { formatWorkPoints } from '../modules/workforce-points';
import { useId, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { ArrowUpRight, Layers3, Leaf, Server, TriangleAlert } from 'lucide-react';
import type { CommandPayload, GameState } from '../contracts/types';
import type { FacilityProfile, FacilitySpecialization, FacilitySpecializationPoolView } from '../contracts/wave28-facilities';
import { CONTENT } from '../content/catalog';
import { formatMoney, formatUnits } from '../core/index';
import { getFacilitySpecializationView } from '../modules/facility-specialization';
import { ActionControl } from './components';
import { WorkspaceTabs } from './workspace-views';
import { operationsSuspended } from '../core/cash-crisis';

export interface SiteProfileProps {
  game: GameState;
  canAct: boolean;
  onQueue: (payload: CommandPayload) => void;
  onOpenPanel?: (panel: string) => void;
}

const percent = (bps: number) => (bps / 100).toLocaleString('en-US', { maximumFractionDigits: 2 }) + '%';
const multiplier = (bps: number) => (bps / 10000).toLocaleString('en-US', { maximumFractionDigits: 3 }) + '×';
const profileName = (profile?: FacilityProfile) => profile === 'serving' ? 'Serving profile' : profile === 'training' ? 'Training profile' : 'General purpose';

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return <div className="campus-fact"><dt>{label}</dt><dd>{children}</dd></div>;
}

function CampusLink({ panel, children, onOpenPanel }: { panel: string; children: ReactNode; onOpenPanel?: SiteProfileProps['onOpenPanel'] }) {
  return <a className="campus-link" href={'#' + panel} onClick={event => { if (onOpenPanel) { event.preventDefault(); onOpenPanel(panel); } }}>{children}<ArrowUpRight size={14} aria-hidden="true" /></a>;
}

function Notice({ children, title, warning = false }: { children: ReactNode; title?: string; warning?: boolean }) {
  return <div className={'campus-notice' + (warning ? ' is-warning' : '')}>{warning ? <TriangleAlert size={17} aria-hidden="true" /> : <Layers3 size={17} aria-hidden="true" />}<div>{title && <strong>{title}</strong>}<p>{children}</p></div></div>;
}

function Progress({ label, done, required, unit, whole = false }: { label: string; done: number; required: number; unit: string; whole?: boolean }) {
  return <div className="campus-progress"><div><span>{label}</span><strong>{whole ? done : (unit.endsWith('points') ? formatWorkPoints : formatUnits)(done)} / {whole ? required : (unit.endsWith('points') ? formatWorkPoints : formatUnits)(required)} {unit}</strong></div><progress value={Math.min(done, required)} max={Math.max(1, required)} aria-label={label} /></div>;
}

function PoolComparison({ current, proposed, chosen }: { current: FacilitySpecializationPoolView; proposed?: FacilitySpecializationPoolView; chosen: FacilityProfile }) {
  const next = proposed ?? current;
  return <article className="campus-pool">

    <div className="campus-table-scroll"><table className="campus-table"><caption>{current.name}: current versus {profileName(chosen).toLowerCase()}</caption><thead><tr><th scope="col">Resource</th><th scope="col">Current</th><th scope="col">With profile</th></tr></thead><tbody>
      <tr><th scope="row">Usable GPU capacity</th><td>{formatUnits(current.capacityCU)} CU</td><td>{formatUnits(next.capacityCU)} CU</td></tr>
      <tr><th scope="row">Serving limit</th><td>{current.supportsServing ? formatUnits(current.servingCapacityCU) + ' CU' : 'Unsupported'}</td><td>{next.supportsServing ? formatUnits(next.servingCapacityCU) + ' CU' : 'Unsupported'}</td></tr>
      <tr><th scope="row">Training limit</th><td>{current.supportsTraining ? formatUnits(current.trainingCapacityCU) + ' CU' : 'Unsupported'}</td><td>{next.supportsTraining ? formatUnits(next.trainingCapacityCU) + ' CU' : 'Unsupported'}</td></tr>
      <tr><th scope="row">Connected memory</th><td>{formatUnits(current.memoryMU)} MU</td><td>{formatUnits(next.memoryMU)} MU</td></tr>
      <tr><th scope="row">Eligible serving cost<span>per CUw of GPU work</span></th><td>{current.supportsServing ? formatMoney(current.servingVariableCentsPerCUw) : 'Unsupported'}</td><td>{next.supportsServing ? formatMoney(next.servingVariableCentsPerCUw) : 'Unsupported'}</td></tr>
      <tr><th scope="row">Compatible cross-rack training<span>includes hardware and network effects</span></th><td>{current.crossRackTrainingMultiplierBps > 0 ? multiplier(current.crossRackTrainingMultiplierBps) : 'Unavailable'}</td><td>{next.crossRackTrainingMultiplierBps > 0 ? multiplier(next.crossRackTrainingMultiplierBps) : 'Unavailable'}</td></tr>
    </tbody></table></div>
    <aside className="campus-pool-context">
    <header><div><h4>{current.name}</h4><p>{current.rackCount} connected rack{current.rackCount === 1 ? '' : 's'} · {current.fastFabric ? 'Fast fabric installed' : 'Standard network'}</p><p>{current.architectures.join(' / ')} · {current.workloads.join(' / ')}</p></div><Server size={20} aria-hidden="true" /></header>
    <div className="campus-coverage"><span>Staff {percent(current.staffCoverageBps)}</span><span>Power {percent(current.powerCoverageBps)}</span><span>Cooling {percent(current.coolingCoverageBps)}</span></div>
    {current.bottleneck && <p className="campus-blocker">{current.bottleneck}</p>}
    {current.crossRackTrainingMultiplierBps === 0 && <p className="campus-copy">Training across racks needs compatible training hardware and at least two active racks in this pool.</p>}
    </aside>
  </article>;
}

function ProfileProject({ project, game, canAct, onQueue }: Pick<SiteProfileProps, 'game' | 'canAct' | 'onQueue'> & { project: FacilitySpecialization }) {
  const latest = project.grants.at(-1);
  const progressing = project.status === 'building' && !project.paused && !operationsSuspended(game, project.companyId);
  const staffProgress = progressing && latest?.week === game.week && latest.grantedStaff > 0 && project.completedStaff < project.requiredStaff;
  const calendarOnly = progressing && project.completedStaff === project.requiredStaff && project.completedWork === project.requiredWork && project.elapsedWeeks < project.requiredWeeks;
  return <section className="campus-card campus-retrofit-workspace" aria-labelledby={'campus-project-' + project.id}>
    <header className="campus-card-heading"><div><h3 id={'campus-project-' + project.id}>{profileName(project.profile)}</h3><p>Funded Week {project.startedWeek} · {formatMoney(project.purchaseCents)} paid once.</p></div><span className="campus-status">{project.status === 'ready' ? 'Activates Week ' + project.readyWeek : project.paused ? 'Paused' : 'In progress'}</span></header>
    {/* Both readings sit side by side: this card already lives under the site's own row of tabs. */}
    <div className="campus-card-body campus-retrofit-views">
      <section aria-label="Progress"><h4>Progress</h4>
        <Progress label="Construction time" done={project.elapsedWeeks} required={project.requiredWeeks} unit="weeks" whole /><Progress label="Infrastructure work" done={project.completedStaff} required={project.requiredStaff} unit="points" /><Progress label="Compute for testing" done={project.completedWork} required={project.requiredWork} unit="CUw" />
        {project.status === 'ready' ? <Notice title={'Ready for Week ' + project.readyWeek}>Work is complete. The site switches to its new profile at the start of the week shown above.</Notice> : staffProgress ? <Notice title="Infrastructure work progressing">This retrofit received {formatWorkPoints(latest.grantedStaff)} Operations points this week. It still needs {formatWorkPoints(project.requiredStaff - project.completedStaff)} points from your infrastructure team.</Notice> : calendarOnly ? <Notice title="Construction time">Staff and GPU work are complete. Construction still needs {project.requiredWeeks - project.elapsedWeeks} more week{project.requiredWeeks - project.elapsedWeeks === 1 ? '' : 's'}. The current profile stays active until the new one is ready to start.</Notice> : <p className="campus-copy">The current profile stays active while you complete the upgrade’s staff work, GPU work, and construction time.</p>}
      </section>
      <section aria-label="Latest resources used"><h4>Latest resources used</h4>
        <dl className="campus-facts"><Fact label="Memory needed in one pool">{formatUnits(project.requiredMemory)} MU</Fact><Fact label="Total GPU work completed">{formatUnits(project.physicalWork)} CUw</Fact>{latest && <><Fact label={'Staff supplied / needed · Week ' + latest.week}>{formatWorkPoints(latest.grantedStaff)} / {formatWorkPoints(latest.requestedStaff)} points</Fact><Fact label="Compute supplied / needed">{formatUnits(latest.grantedWork)} / {formatUnits(latest.requestedWork)} CUw</Fact><Fact label="Memory supplied / needed">{formatUnits(latest.grantedMemory)} / {formatUnits(latest.requiredMemory)} MU</Fact><Fact label="Latest physical work">{formatUnits(latest.physicalWork)} CUw</Fact><Fact label="Connected pool">{latest.pool?.name ?? 'No hardware pool assigned'}</Fact><Fact label="Construction time">{latest.elapsed ? 'One week completed' : 'No progress this week'}</Fact></>}</dl>{!latest && <p className="campus-copy">This project has not received a weekly resource grant yet.</p>}
      </section>
    </div>
    {project.status === 'building' && <footer className="campus-decision"><ActionControl game={game} canAct={canAct} onQueue={onQueue} payload={{ kind: 'set_facility_specialization_paused', specializationId: project.id, paused: !project.paused }} label={project.paused ? 'Resume site retrofit' : 'Pause site retrofit'} /></footer>}
  </section>;
}

type FacilityView = 'profile' | 'pools' | 'progress' | 'history';
export interface SiteExtraView { id: string; label: string; content: ReactNode }
/** One owned site's operating profile: choose, compare, follow the paid retrofit and its history.
 * A caller that shows more about the site passes those parts as `before`: they join this one row of tabs, so a site never has two. */
export function SiteProfileWorkspace(props: SiteProfileProps & { siteId: string; before?: readonly SiteExtraView[]; initialView?: string; label?: string }) {
  const { game, canAct, onQueue, onOpenPanel, before = [], initialView, label = 'Site profile views' } = props;
  const id = useId().replaceAll(':', '');
  const view = useMemo(() => getFacilitySpecializationView(game, CONTENT), [game]);
  const { siteId } = props;
  const [drafts, setDrafts] = useState<Record<string, FacilityProfile>>({});
  const [selectedView, setSelectedView] = useState<string>(initialView ?? before[0]?.id ?? 'profile');
  const [poolSelections, setPoolSelections] = useState<Record<string, string>>({});
  const [historySelections, setHistorySelections] = useState<Record<string, string>>({});
  const site = view.sites.find(item => item.id === siteId);
  const chosen = drafts[siteId] ?? 'serving';
  const definition = view.profiles.find(item => item.profile === chosen);
  const choice = site?.choices.find(item => item.profile === chosen);
  const history = site?.history.filter(item => item.id !== site.pending?.id).sort((a, b) => b.startedWeek - a.startedWeek) ?? [];
  const historyId = historySelections[siteId], record = historyId ? history.find(item => item.id === historyId) : site?.active ?? history[0];
  const poolId = poolSelections[siteId], pool = poolId ? site?.pools.find(item => item.id === poolId) : site?.pools[0];
  const views: { id: string; label: string }[] = [...before.map(item => ({ id: item.id, label: item.label })), { id: 'profile', label: before.length ? 'Site profile' : 'Profile' }, { id: 'pools', label: 'Hardware comparison' }, { id: 'progress', label: 'Retrofit progress' }, { id: 'history', label: 'Paid history' }];
  const panel = (value: FacilityView | (string & {})) => ({ id: id + '-panel-' + value, role: 'tabpanel', 'aria-labelledby': id + '-tab-' + value, hidden: selectedView !== value, tabIndex: 0 });
  return <div className="campus-facility-workspace">
    <div className="campus-toolbar"><span className={'campus-status' + (view.researched ? ' is-good' : '')}>{view.researched ? 'Facility specialization researched' : 'Needs Facility specialization research'}</span>{site && <span className="campus-current-profile">Current: <strong>{profileName(site.active?.profile)}</strong>{site.active ? ' · since Week ' + site.active.activatedWeek : ''}</span>}</div>
    {!view.researched && <Notice title="Research Facility specialization (S5)">{view.researchReason ?? 'Research unlocks site profiles. Choose one, then pay for and complete its upgrade.'} <CampusLink panel="research" onOpenPanel={onOpenPanel}>Open research</CampusLink></Notice>}
    {site?.pending && <div className="campus-persistent-status" role="status"><strong>{profileName(site.pending.profile)} · {site.pending.status === 'ready' ? 'activates Week ' + site.pending.readyWeek : site.pending.paused ? 'paused' : 'in progress'}</strong><span>{site.pending.lastBottleneck || 'The current profile stays active until the paid retrofit finishes.'}</span><button type="button" onClick={() => setSelectedView('progress')}>Review retrofit</button></div>}
    {!site ? <><p className="campus-empty-note" role="status">Site profiles become available once this site is open. Finish its construction first.</p>{before.map(item => <div key={item.id}>{item.content}</div>)}</> : <>
      <WorkspaceTabs id={id} label={label} items={views} value={selectedView} onChange={setSelectedView} />
      <div className="campus-facility-view-body">
        {before.map(item => <div key={item.id} {...panel(item.id)}>{item.content}</div>)}
        <div {...panel('profile')}><section className="campus-profile-decision" aria-labelledby={id + '-profile-heading'}><div><h3 id={id + '-profile-heading'}>Choose the work this site favors</h3><fieldset className="campus-choices"><legend>One operating profile at a time</legend>{view.profiles.map(profile => <label key={profile.profile} className={'campus-choice' + (chosen === profile.profile ? ' is-selected' : '')}><input type="radio" name={id + '-operating-profile'} value={profile.profile} checked={chosen === profile.profile} onChange={() => setDrafts(current => ({ ...current, [siteId]: profile.profile }))} disabled={!canAct} /><span><strong>{profile.name}</strong><span className="campus-choice-benefit">{profile.benefit}</span><span className="campus-choice-tradeoff"><b>Tradeoff</b> {profile.tradeoff}</span></span>{profile.profile === 'serving' ? <Leaf size={18} aria-hidden="true" /> : <Layers3 size={18} aria-hidden="true" />}</label>)}</fieldset></div>
          <div><h3>Cost and requirements</h3>{definition && <dl className="campus-facts campus-investment"><Fact label="Profile retrofit fee">{formatMoney(definition.purchaseCents)}</Fact><Fact label="Minimum construction time">{definition.requiredWeeks} weeks</Fact><Fact label="Infrastructure effort">{formatWorkPoints(definition.requiredStaff)} points</Fact><Fact label="Compute for testing">{formatUnits(definition.requiredWork)} CUw</Fact><Fact label="Memory needed">{formatUnits(definition.requiredMemory)} MU</Fact><Fact label="Fixed upkeep change">None from the profile</Fact></dl>}<p className="campus-copy">Starting the upgrade locks in your choice. Changing profiles later costs another upgrade. The current profile keeps working until its replacement is ready.</p>{!site.commissioned && <Notice warning title="Commissioning required">Finish building and opening this site before buying a profile upgrade.</Notice>}<button type="button" className="campus-view-link" onClick={() => setSelectedView('pools')}>Compare current and proposed hardware</button></div>
          <footer className="campus-decision"><ActionControl game={game} payload={choice?.payload ?? null} label={site.active ? 'Fund replacement profile' : 'Fund site profile'} canAct={canAct} onQueue={onQueue} emptyReason="Choose a site and profile to see the cost and requirements." /></footer>
        </section></div>
        <div {...panel('pools')}><label className="campus-field campus-record-chooser" htmlFor={id + '-pool'}>Connected hardware pool<select id={id + '-pool'} value={pool?.id ?? poolId ?? ''} onChange={event => setPoolSelections(previous => ({ ...previous, [siteId]: event.target.value }))}>{!site.pools.length && <option value="">No compatible installed pools</option>}{poolId && !pool && <option value={poolId}>Selected pool unavailable</option>}{site.pools.map(item => <option key={item.id} value={item.id}>{item.name} · {item.rackCount} racks</option>)}</select></label>{pool ? <PoolComparison current={pool} proposed={choice?.proposedPools.find(item => item.id === pool.id)} chosen={chosen} /> : <Notice>{poolId ? 'This exact pool is no longer available. Choose another pool to compare.' : 'Install compatible racks at this site to use a profile’s bonuses. Profiles do not add GPUs or connect cloud memory.'}</Notice>}<p className="campus-copy">These limits show what each job type could use. Training and serving share the same GPUs. Jobs still need compatible hardware, networking, and enough memory.</p></div>
        <div {...panel('progress')}>{site.pending ? <ProfileProject key={site.pending.id} project={site.pending} {...props} /> : <p className="campus-empty-note">No site retrofit is in progress. Choose a profile to start a separately paid upgrade.</p>}</div>
        <div {...panel('history')}><label className="campus-field campus-record-chooser" htmlFor={id + '-history'}>Paid site profile<select id={id + '-history'} value={record?.id ?? historyId ?? ''} onChange={event => setHistorySelections(previous => ({ ...previous, [siteId]: event.target.value }))}>{!history.length && <option value="">No paid profile history</option>}{historyId && !record && <option value={historyId}>Selected profile unavailable</option>}{history.map(item => <option key={item.id} value={item.id}>{profileName(item.profile)} · funded Week {item.startedWeek} · {item.status}</option>)}</select></label>{record ? <section className="campus-card campus-profile-record" data-profile-id={record.id}><header className="campus-card-heading"><h3>{profileName(record.profile)}</h3><span className="campus-status">{record.status === 'active' ? 'Current profile' : record.status}</span></header><div className="campus-card-body"><dl className="campus-facts"><Fact label="Funded">Week {record.startedWeek}</Fact><Fact label="Active from">{record.activatedWeek === null ? 'Not activated' : 'Week ' + record.activatedWeek}</Fact><Fact label="Retired">{record.retiredWeek === null ? '—' : 'Week ' + record.retiredWeek}</Fact><Fact label="Retrofit payment">{formatMoney(record.purchaseCents)}</Fact><Fact label="Infrastructure work completed">{formatWorkPoints(record.completedStaff)} points</Fact><Fact label="Testing work completed">{formatUnits(record.completedWork)} CUw</Fact></dl></div></section> : <p className="campus-empty-note" role="status">{historyId ? 'This exact paid profile is unavailable. Choose another record.' : 'Completed site profiles and their paid history will appear here.'}</p>}</div>
      </div>
    </>}
  </div>;
}

