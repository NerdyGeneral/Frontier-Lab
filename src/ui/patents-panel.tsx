'use client';

import { useId, useMemo, useState } from 'react';
import { CONTENT } from '../content/catalog';
import type { PatentLicence } from '../contracts/patents';
import type { GameState } from '../contracts/types';
import { formatMoney, formatUnits } from '../core/math';
import { getPatentOverview, PATENT_PROGRESS_BONUS_BPS } from '../modules/patents';
import { ActionControl, Section } from './components';
import type { PanelProps } from './panels';
import { researchPercent } from './research-era-view';
import { RivalResearchLicenseControl } from './rival-deal-controls';
import { useStudioPatentSelection, useStudioEntryTask } from './studio-interaction-context';
import { SystemWorkspace, type SystemWorkspaceDetail, type SystemWorkspaceListItem } from './system-workspace';
import { WorkspacePager, WorkspaceTabs } from './workspace-views';

const VIEWS = [
  { id: 'own', label: 'Your patents' }, { id: 'file', label: 'File a patent' },
  { id: 'rival', label: 'Rival patents' }, { id: 'projects', label: 'Project licences' },
] as const;
type View = (typeof VIEWS)[number]['id'];

const LICENSE_STATUS: Record<PatentLicence['status'], string> = { active: 'Active', complete: 'Complete', defaulted: 'Defaulted', 'patent-expired': 'Patent expired' };

function PatentTerms({ royaltyCents, termWeeks }: { royaltyCents: number | null | undefined; termWeeks: number | null | undefined }) {
  return royaltyCents != null && termWeeks != null
    ? <>{formatMoney(royaltyCents)} / week · {termWeeks} {termWeeks === 1 ? 'week' : 'weeks'}</>
    : <>Terms unavailable</>;
}

function LicenceHistory({ licences, game }: { licences: readonly PatentLicence[]; game: GameState }) {
  const [page, setPage] = useState(0);
  const current = Math.min(page, Math.max(0, Math.ceil(licences.length / 4) - 1));
  if (!licences.length) return <p>No patent licences have been agreed.</p>;
  const owner = game.playerCompanyId;
  return <><ul className="expansion-era-records">{licences.slice(current * 4, (current + 1) * 4).map(licence => {
    const incoming = licence.licensorId === owner, party = incoming ? licence.licenseeId : licence.licensorId;
    const work = licence.payments.reduce((sum, payment) => sum + payment.computeBonus, 0);
    return <li key={licence.id}>
      <strong>{game.slices.company.companies[party]?.name ?? party} · {LICENSE_STATUS[licence.status]}</strong>
      <span>{licence.weeksPaid} of {licence.termWeeks} weeks paid · {formatMoney(licence.earnedCents)} {incoming ? 'earned' : 'paid'} · {formatUnits(work)} bonus CUw</span>
    </li>;
  })}</ul><WorkspacePager label="Patent licence history" page={current} count={licences.length} size={4} onChange={setPage} /></>;
}

const benefit = '+' + researchPercent(PATENT_PROGRESS_BONUS_BPS) + ' research staff and compute progress on one eligible project during each paid week. Direct research takes priority over a project that lists it as a prerequisite.';

export function PatentsPanel({ game, canAct, onQueue }: PanelProps) {
  const id = useId(), intent = useStudioPatentSelection(), task = useStudioEntryTask();
  const [consumed, setConsumed] = useState<number | null>(null);
  const [view, setView] = useState<View>('own');
  const [selected, setSelected] = useState<Partial<Record<View, string>>>({});
  const [rivalId, setRivalId] = useState<string>();
  const [ownTab, setOwnTab] = useState('offer');
  const [pages, setPages] = useState<Partial<Record<View, number>>>({});
  const [anchor, setAnchor] = useState<string>();
  const [problem, setProblem] = useState<string>();
  const [exactPatentId, setExactPatentId] = useState<string>();
  const [lastTask, setLastTask] = useState<typeof task>(null);
  const owner = game.playerCompanyId;
  if (task !== lastTask) {
    setLastTask(task);
    if (task === 'file-patent' || task === 'license-patent') {
      setView(task === 'file-patent' ? 'file' : view === 'rival' ? 'rival' : 'own'); setOwnTab('offer'); setProblem(undefined);
    }
  }
  if (intent && consumed !== intent.intentId) {
    const exact = game.slices.research.patents[intent.patentId];
    const target = exact?.companyId === owner ? 'own' : 'rival';
    setView(target); setSelected(previous => ({ ...previous, [target]: intent.patentId }));
    setExactPatentId(intent.patentId); setAnchor(intent.patentId); setOwnTab('offer'); setProblem(intent.unavailableReason); setConsumed(intent.intentId);
  }
  const overview = useMemo(() => getPatentOverview(game, CONTENT, exactPatentId), [game, exactPatentId]);
  const projectIds = useMemo(() => {
    const known = game.slices.research.completedByCompany[owner] ?? [];
    const live = Object.values(game.slices.research.projects).filter(project => project.status === 'running' && known.includes(project.researchId)
      && game.slices.markets.rivals[project.companyId] && !game.slices.markets.rivals[project.companyId].withdrawn).map(project => project.researchId);
    return [...new Set([...live, ...overview.projectLicences.map(row => row.researchId)])];
  }, [game, owner, overview.projectLicences]);
  const viewId = selected[view];
  const exact = !problem;
  const own = exact ? overview.own.find(row => row.patent.id === viewId) ?? overview.own[0] : undefined;
  const file = exact ? overview.fileable.find(row => row.researchId === viewId) ?? overview.fileable[0] : undefined;
  const rival = exact ? overview.rival.find(row => row.patent.id === viewId) ?? overview.rival[0] : undefined;
  const projectId = exact ? projectIds.find(item => item === viewId) ?? projectIds[0] : undefined;
  const buyer = own?.rivals.find(row => row.rivalId === rivalId) ?? own?.rivals.find(row => row.interested && !row.reason) ?? own?.rivals[0];
  const ownItems: SystemWorkspaceListItem[] = overview.own.map(row => ({ id: row.patent.id, title: row.technologyName,
    meta: row.licences.length + ' licences · ' + formatMoney(row.earnedCents) + ' earned', badge: { label: row.patent.status === 'active' ? 'Active' : 'Expired' } }));
  const fileItems: SystemWorkspaceListItem[] = overview.fileable.map(row => ({ id: row.researchId, title: row.name, meta: formatMoney(row.feeCents) + ' filing fee', lockedReason: row.reason }));
  const rivalItems: SystemWorkspaceListItem[] = overview.rival.map(row => ({ id: row.patent.id, title: row.technologyName, meta: row.licensorName,
    badge: { label: row.licence ? LICENSE_STATUS[row.licence.status] : row.patent.status === 'active' ? 'Available to inspect' : 'Expired' } }));
  const projectItems: SystemWorkspaceListItem[] = projectIds.map(id => ({ id, title: CONTENT.research.find(row => row.id === id)?.name ?? id,
    meta: overview.projectLicences.filter(row => row.researchId === id).length + ' existing agreements' }));
  const items = { own: ownItems, file: fileItems, rival: rivalItems, projects: projectItems }[view];
  const size = 5;
  const anchored = anchor ? items.findIndex(item => item.id === anchor) : -1;
  if (anchor) { setAnchor(undefined); if (anchored >= 0) setPages(previous => ({ ...previous, [view]: Math.floor(anchored / size) })); }
  const page = Math.min(pages[view] ?? 0, Math.max(0, Math.ceil(items.length / size) - 1));
  const set = (value: string) => { setSelected(previous => ({ ...previous, [view]: value })); setProblem(undefined); setRivalId(undefined); setOwnTab('offer'); };
  const changeView = (next: View) => { setView(next); setProblem(undefined); };
  const ownDetail: SystemWorkspaceDetail | null = own ? {
    title: own.technologyName, eyebrow: 'Your patents', tabsLabel: 'Patent details', activeTab: ownTab, onTabChange: setOwnTab,
    tabs: [
      { id: 'offer', label: 'Licence to a rival', content: <>
        <dl className="expansion-era-facts">
          <div><dt>Filed</dt><dd>Week {own.patent.filedWeek}</dd></div>
          <div><dt>Expires</dt><dd>Week {own.patent.expiresWeek} · {Math.max(0, own.patent.expiresWeek - game.week)} weeks left</dd></div>
          <div><dt>Licences</dt><dd>{own.licences.length}</dd></div><div><dt>Royalties earned</dt><dd>{formatMoney(own.earnedCents)}</dd></div>
        </dl>
        <p>{benefit}</p>
        {own.rivals.length ? <div className="expansion-era-table-scroll"><table className="expansion-era-table"><caption>Rival interest and terms</caption><thead><tr><th scope="col">Rival</th><th scope="col">Interest</th><th scope="col">Royalty and term</th></tr></thead>
          <tbody>{own.rivals.map(row => <tr key={row.rivalId}><th scope="row">{row.name}</th><td>{row.interested ? 'Interested' : 'Not interested'}{row.reason && <small>{row.reason}</small>}</td>
            <td><PatentTerms royaltyCents={row.royaltyCents} termWeeks={row.termWeeks} /></td></tr>)}</tbody></table></div> : <p>No rivals in this market.</p>}
      </> },
      { id: 'history', label: 'Licence history', content: <LicenceHistory key={own.patent.id} licences={own.licences} game={game} /> },
    ],
    action: ownTab === 'offer' ? <>
      <label className="line-control">Licence to<select value={buyer?.rivalId ?? ''} onChange={event => setRivalId(event.target.value)}><option value="" disabled>Choose a rival</option>{own.rivals.map(row => <option value={row.rivalId} key={row.rivalId}>{row.name}</option>)}</select></label>
      <ActionControl game={game} payload={buyer ? { kind: 'license_patent_to_rival', patentId: own.patent.id, rivalId: buyer.rivalId } : null}
        label="License a patent" taskAction="license-patent" canAct={canAct} onQueue={onQueue} emptyReason="Choose a rival to see terms." />
    </> : null,
  } : null;
  const fileDetail: SystemWorkspaceDetail | null = file ? {
    title: file.name, eyebrow: 'File a patent', tabsLabel: 'Filing details', activeTab: 'fees', onTabChange: () => {},
    tabs: [{ id: 'fees', label: 'Terms', content: <>
      <dl className="expansion-era-facts"><div><dt>Filing fee</dt><dd>{formatMoney(file.feeCents)}</dd></div><div><dt>Expires if filed next week</dt><dd>Week {file.expiresWeek}</dd></div></dl>
      <p>Patents are non-exclusive. Both parties can continue working on the technology, and paid licence terms can improve a qualifying project.</p>
    </> }],
    action: <ActionControl game={game} payload={{ kind: 'file_patent', researchId: file.researchId }} label="File a patent" taskAction="file-patent" canAct={canAct} onQueue={onQueue} />,
  } : null;
  const rivalDetail: SystemWorkspaceDetail | null = rival ? {
    title: rival.technologyName, eyebrow: rival.licensorName + ' · Rival patent', tabsLabel: 'Rival patent details', activeTab: 'offer', onTabChange: () => {},
    tabs: [{ id: 'offer', label: 'Terms', content: <>
      <dl className="expansion-era-facts"><div><dt>Expires</dt><dd>Week {rival.patent.expiresWeek}</dd></div><div><dt>Price</dt><dd><PatentTerms royaltyCents={rival.royaltyCents} termWeeks={rival.termWeeks} /></dd></div></dl>
      <p>{benefit}</p>{rival.licence && <LicenceHistory key={rival.patent.id} licences={[rival.licence]} game={game} />}
    </> }],
    action: <ActionControl game={game} payload={{ kind: 'buy_patent_licence', patentId: rival.patent.id }} label="Buy patent licence" taskAction="license-patent" canAct={canAct} onQueue={onQueue} />,
  } : null;
  const projectDetail: SystemWorkspaceDetail | null = projectId ? {
    title: CONTENT.research.find(row => row.id === projectId)?.name ?? projectId, eyebrow: 'Project licence',
    tabsLabel: 'Project licence details', activeTab: 'offer', onTabChange: () => {},
    tabs: [{ id: 'offer', label: 'Rival progress', content: <RivalResearchLicenseControl key={projectId} game={game} canAct={canAct} onQueue={onQueue} researchId={projectId} /> }],
  } : null;
  return <Section id="patents-licensing" title="Patents & licensing" className="expansion-era-panel">
    <WorkspaceTabs id={id + '-patent-views'} label="Patent views" value={view} onChange={changeView} items={VIEWS} />
    {VIEWS.map(item => <div key={item.id} role="tabpanel" id={id + '-patent-views-panel-' + item.id} aria-labelledby={id + '-patent-views-tab-' + item.id} hidden={view !== item.id}>
      {view === item.id && <SystemWorkspace id={id} label="Patents and licensing" listLabel={item.label}
      groups={[{ id: view, items: items.slice(page * size, (page + 1) * size) }]} selectedId={{ own: own?.patent.id, file: file?.researchId, rival: rival?.patent.id, projects: projectId }[view] ?? null}
      onSelect={set} empty={<p>{{ own: 'No patents filed yet.', file: 'No completed, unpatented discoveries are available.', rival: 'No rival patents are available.', projects: 'There are no current project licence opportunities or agreements.' }[view]}</p>}
      detail={{ own: ownDetail, file: fileDetail, rival: rivalDetail, projects: projectDetail }[view]}
      placeholder={<p role="status">{problem ?? 'Choose a record to review its terms.'}</p>}
      listFooter={<WorkspacePager label="Patent records" page={page} count={items.length} size={size} onChange={next => setPages(previous => ({ ...previous, [view]: next }))} />} />}
    </div>)}
  </Section>;
}
