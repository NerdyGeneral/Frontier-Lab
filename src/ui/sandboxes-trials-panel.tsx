'use client';

import { useId, useMemo, useState } from 'react';
import { CONTENT } from '../content/catalog';
import { ERA_TECHNOLOGIES, RESEARCH_ERAS } from '../content/research-eras';
import { TECHNOLOGY_TRIAL_METHODS } from '../content/technology-trials';
import type { TechnologyDefinition } from '../contracts/research-eras';
import type { StartTechnologyTrial, TechnologyTrial, TrialMethodId } from '../contracts/technology-trials';
import type { GameState } from '../contracts/types';
import { formatMoney, formatUnits } from '../core/math';
import { openResearchEra } from '../modules/research-gates';
import { findTechnologyTrialProof, getTechnologyTrialCandidates, previewTechnologyTrial } from '../modules/technology-trials';
import { getAvailableRoleCapacity } from '../modules/workforce';
import { WORK_POINT_LABELS, formatWorkPoints } from '../modules/workforce-points';
import { ActionControl, Section } from './components';
import type { PanelProps } from './panels';
import { designSkillName, researchPercent } from './research-era-view';
import { useStudioIndustrySelection, useStudioEntryTask, useStudioTechnologyTrialSelection } from './studio-interaction-context';
import { SystemWorkspace } from './system-workspace';
import { SandboxesPanel } from './sandboxes-panel';
import { WorkspacePager, WorkspaceTabs } from './workspace-views';

const METHODS = Object.values(TECHNOLOGY_TRIAL_METHODS);
const METHOD_BENEFITS: Record<TrialMethodId, string> = {
  pilot: 'Get a low-cost scouting estimate. This method cannot provide research proof.',
  controlled: 'Earn research proof at the standard cost if the lower bound meets the threshold.',
  replication: 'Earn the same proof with the narrowest score range. This costs more and takes more work.',
};
const GROUPS = ['Needs proof', 'Proof held', 'Researched'] as const;
const trialLabel = (trial: TechnologyTrial) => trial.result?.outcome ?? trial.status;
const resultText = (trial: TechnologyTrial) => trial.result ? trial.result.outcome[0].toUpperCase() + trial.result.outcome.slice(1) : trial.status === 'running' ? 'In progress' : trial.status === 'cancelled' ? 'Cancelled' : 'Paused';
const experiments = ERA_TECHNOLOGIES.filter(technology => !!technology.trial && technology.implemented);

function TrialMethodBenefit({ method, id }: { method: (typeof METHODS)[number]; id?: string }) {
  return <small id={id} className="era-trial-method-benefit">{METHOD_BENEFITS[method.id]} <span>{researchPercent(method.feeBps)} of base fee · {researchPercent(method.workBps)} of base work · ±{method.uncertaintyBps / 100} points before research bonuses</span></small>;
}

export function getTrialWorkspaceRows(game: GameState) {
  const owner = game.playerCompanyId;
  const known = game.slices.research.completedByCompany[owner] ?? [];
  const open = openResearchEra(game, owner);
  return experiments.map(technology => ({
    technology,
    ready: technology.era <= open && technology.requires.every(required => known.includes(required)),
    group: known.includes(technology.id) ? 'Researched' as const : findTechnologyTrialProof(game, owner, technology.id) ? 'Proof held' as const : 'Needs proof' as const,
  }));
}

function TrialRecords({ records, selected, onSelect, game, canAct, onQueue }: Pick<PanelProps, 'game' | 'canAct' | 'onQueue'> & {
  records: readonly TechnologyTrial[]; selected?: TechnologyTrial; onSelect: (id: string) => void;
}) {
  const selectedIndex = records.findIndex(record => record.id === selected?.id);
  const [page, setPage] = useState(() => Math.max(0, Math.floor(selectedIndex / 4)));
  const currentPage = Math.min(page, Math.max(0, Math.ceil(records.length / 4) - 1));
  if (!records.length) return <p>No paid trials for this technology yet.</p>;
  return <div className="era-trial-records">
    <div className="era-inline-actions" aria-label="Trial records">{records.slice(currentPage * 4, (currentPage + 1) * 4).map(trial =>
      <button key={trial.id} type="button" aria-pressed={trial.id === selected?.id} onClick={() => onSelect(trial.id)}>{TECHNOLOGY_TRIAL_METHODS[trial.method].name} · W{trial.startedWeek} · {resultText(trial)}</button>)}</div>
    <WorkspacePager label="Trial records" page={currentPage} count={records.length} size={4} onChange={setPage} />
    {selected && <section aria-label="Selected trial">
      <h4>{game.slices.models.versions[selected.modelId]?.name ?? selected.modelId} · {resultText(selected)}</h4>
      {selectedIndex >= 0 && Math.floor(selectedIndex / 4) !== currentPage && <button type="button" onClick={() => setPage(Math.floor(selectedIndex / 4))}>Find this record</button>}
      <dl className="expansion-era-facts">
        <div><dt>Trial method</dt><dd>{TECHNOLOGY_TRIAL_METHODS[selected.method].name}</dd></div>
        <div><dt>Paid baseline</dt><dd><a href={'#models/report/' + encodeURIComponent(selected.baselineReportId)}>{researchPercent(selected.expectedBps)}</a></dd></div>
        <div><dt>Threshold</dt><dd>{researchPercent(selected.thresholdBps)}</dd></div>
        <div><dt>Fee paid</dt><dd>{formatMoney(selected.feeCents)}</dd></div>
        <div><dt>Research compute</dt><dd>{formatUnits(selected.completedWork)} / {formatUnits(selected.requiredWork)} CUw</dd></div>
        <div><dt>{WORK_POINT_LABELS[selected.role]} points</dt><dd>{formatWorkPoints(selected.completedStaff)} / {formatWorkPoints(selected.requiredStaff)}</dd></div>
        {selected.result && <><div><dt>Observed score</dt><dd>{researchPercent(selected.result.observedBps)} ± {researchPercent(selected.uncertaintyBps)}</dd></div><div><dt>Lower bound</dt><dd>{researchPercent(selected.result.lowerBps)}</dd></div></>}
        {selected.result?.accepted && selected.availableWeek !== null && <div><dt>Proof available</dt><dd>Week {selected.availableWeek}</dd></div>}
      </dl>
      {selected.result && <p className="small-note">{selected.result.accepted
        ? <>This is proof for <a href={'#technology/' + encodeURIComponent(selected.researchId)}>the discovery</a> and appears with this model’s evaluation evidence.</>
        : selected.method === 'pilot' ? 'This scouting result records the observed score without opening research.' : 'The lower bound missed the threshold. The measurement stays with this model, and the same method cannot be repeated on an identical version.'}</p>}
      {selected.status !== 'complete' && selected.lastBottleneck && <p role="status">{selected.lastBottleneck}</p>}
      {selected.status === 'cancelled' && <p>Cancelled Week {selected.cancellation?.week}</p>}
      {(selected.status === 'running' || selected.status === 'paused') && <ActionControl game={game} payload={{ kind: 'set_technology_trial_paused', trialId: selected.id, paused: selected.status !== 'paused' }}
          label={selected.status === 'paused' ? 'Resume trial' : 'Pause trial'} canAct={canAct} onQueue={onQueue} />}
    </section>}
  </div>;
}

const VIEWS = [{ id: 'trials', label: 'Trials' }, { id: 'sandboxes', label: 'Sandboxes' }] as const;

export function SandboxesTrialsPanel(props: PanelProps) {
  const id = useId(), industry = useStudioIndustrySelection(), trial = useStudioTechnologyTrialSelection();
  const task = useStudioEntryTask();
  const [view, setView] = useState<(typeof VIEWS)[number]['id']>(task === 'sandbox-run' ? 'sandboxes' : 'trials');
  const [seen, setSeen] = useState<number | null>(null);
  const [visited, setVisited] = useState(task === 'sandbox-run');
  const [lastTask, setLastTask] = useState(task);
  if (task !== lastTask) {
    setLastTask(task);
    if (task === 'sandbox-run') { setView('sandboxes'); setVisited(true); }
    if (task === 'technology-trial') setView('trials');
  }
  const incomingSandbox = industry?.kind === 'industry-sandbox' && (!trial || industry.intentId > trial.intentId) ? industry : null;
  const incoming = incomingSandbox ?? trial;
  if (incoming && incoming.intentId !== seen) {
    setSeen(incoming.intentId); setView(incomingSandbox ? 'sandboxes' : 'trials');
    if (incomingSandbox) setVisited(true);
  }
  return <Section id="sandboxes-trials" title="Sandboxes & trials" className="expansion-era-panel">
    <WorkspaceTabs id={id} label="Sandbox and technology test views" value={view} onChange={next => { setView(next); if (next === 'sandboxes') setVisited(true); }} items={VIEWS} />
    <div id={id + '-panel-trials'} role="tabpanel" aria-labelledby={id + '-tab-trials'} hidden={view !== 'trials'}><TechnologyTrialsWorkspace {...props} /></div>
    <div id={id + '-panel-sandboxes'} role="tabpanel" aria-labelledby={id + '-tab-sandboxes'} hidden={view !== 'sandboxes'}>
      {visited && <SandboxesPanel {...props} />}
    </div>
  </Section>;
}

function TechnologyTrialsWorkspace({ game, canAct, onQueue }: PanelProps) {
  const id = useId(), intent = useStudioTechnologyTrialSelection(), task = useStudioEntryTask();
  const [consumed, setConsumed] = useState<number | null>(null);
  const [researchId, setResearchId] = useState<string | null>(null);
  const [trialId, setTrialId] = useState<string>();
  const [unavailable, setUnavailable] = useState<string>();
  const [tab, setTab] = useState('candidates');
  const [era, setEra] = useState('all'), [track, setTrack] = useState('all'), [metric, setMetric] = useState('all');
  const [modelId, setModelId] = useState(''), [method, setMethod] = useState<TrialMethodId>('controlled');
  const [page, setPage] = useState(0), [modelPage, setModelPage] = useState(0);
  const owner = game.playerCompanyId;
  const all = useMemo(() => getTrialWorkspaceRows(game), [game]);
  const owned = useMemo(() => Object.values(game.slices.research.technologyTrials).filter(trial => trial.companyId === owner)
    .sort((a, b) => b.startedWeek - a.startedWeek || a.id.localeCompare(b.id)), [game, owner]);
  if (intent && intent.intentId !== consumed) {
    const exactTrial = intent.trialId ? owned.find(item => item.id === intent.trialId) : undefined;
    setResearchId(exactTrial?.researchId ?? intent.researchId ?? null); setTrialId(exactTrial?.id);
    setTab(exactTrial ? 'history' : 'candidates'); setUnavailable(intent.unavailableReason);
    const exactId = exactTrial?.researchId ?? intent.researchId;
    const list = GROUPS.flatMap(group => all.filter(row => (row.ready || row.technology.id === exactId) && row.group === group));
    setEra('all'); setTrack('all'); setMetric('all'); setPage(Math.max(0, Math.floor(list.findIndex(row => row.technology.id === exactId) / 5))); setModelPage(0); setModelId(''); setConsumed(intent.intentId);
  }
  const filtered = all.filter(row => (row.ready || row.technology.id === researchId)
    && (era === 'all' || String(row.technology.era) === era) && (track === 'all' || row.technology.track === track) && (metric === 'all' || row.technology.trial?.metric === metric));
  const ordered = GROUPS.flatMap(group => filtered.filter(row => row.group === group));
  const selected = !unavailable ? all.find(row => row.technology.id === researchId) ?? ordered[0] : undefined;
  const technology = selected?.technology;
  const selectedTechnologyId = technology?.id;
  const candidates = useMemo(() => selectedTechnologyId ? getTechnologyTrialCandidates(game, selectedTechnologyId).filter(row => !!row.baselineReportId) : [], [game, selectedTechnologyId]);
  const retained = candidates.find(candidate => candidate.modelId === modelId);
  const model = retained ?? candidates.find(candidate => METHODS.some(item => !candidate.usedMethods[item.id])) ?? candidates[0];
  const candidateMethod = model && (model.usedMethods[method] ? METHODS.find(item => !model.usedMethods[item.id])?.id : method);
  const preview = (modelId: string, method: TrialMethodId) => previewTechnologyTrial(game, { kind: 'start_technology_trial', researchId: technology!.id, modelId, method });
  const payload: StartTechnologyTrial | null = technology && model && candidateMethod ? { kind: 'start_technology_trial', researchId: technology.id, modelId: model.modelId, method: candidateMethod } : null;
  const quote = payload ? preview(payload.modelId, payload.method) : null;
  const history = owned.filter(trial => trial.researchId === technology?.id);
  const chosenTrial = history.find(trial => trial.id === trialId) ?? history[0];
  const running = owned.filter(trial => trial.status === 'running');
  const current = Math.min(page, Math.max(0, Math.ceil(ordered.length / 5) - 1));
  const candidatesPage = Math.min(modelPage, Math.max(0, Math.ceil(candidates.length / 4) - 1));
  const runningBlocker = running.find(trial => trial.completedStaff < trial.requiredStaff && getAvailableRoleCapacity(game, owner, trial.role) === 0);
  const noCompute = running.some(trial => trial.completedWork < trial.requiredWork) && !game.slices.compute.fleets[owner]?.allocation.research;
  const bottleneck = runningBlocker ? 'Needs ' + WORK_POINT_LABELS[runningBlocker.role] + ' points' : noCompute ? 'Needs research compute' : running.find(trial => trial.lastBottleneck)?.lastBottleneck || (running.length ? 'Work assigned' : 'No trials running');
  const choose = (value: string) => {
    setResearchId(value); setUnavailable(undefined); setTrialId(undefined); setModelId(''); setModelPage(0); setMethod('controlled'); setTab('candidates');
  };
  const groups = GROUPS.map(group => ({ id: group, label: group, items: ordered.slice(current * 5, (current + 1) * 5)
    .filter(row => row.group === group).map(({ technology }) => ({ id: technology.id, title: technology.name,
      meta: 'Era ' + technology.era + ' · ' + designSkillName(technology.trial!.metric), badge: { label: group } })) }));
  function prerequisite(technology: TechnologyDefinition) {
    if (technology.era > openResearchEra(game, owner)) return 'Open era ' + technology.era + ' before funding this trial.';
    const missing = technology.requires.find(id => !game.slices.research.completedByCompany[owner]?.includes(id));
    return missing ? 'Finish ' + (CONTENT.research.find(row => row.id === missing)?.name ?? missing) + ' to fund this trial.' : null;
  }
  return <SystemWorkspace id={id} label="Technology trials" listLabel="Experimental technologies" groups={groups} selectedId={technology?.id ?? null} onSelect={choose}
      empty={<p>No experimental technologies match these filters and your completed prerequisites.</p>}
      placeholder={<><p role="status">{unavailable ?? 'Complete the prerequisites for an experimental technology to plan a trial.'}</p>
        <dl className="era-trial-benefits">{METHODS.map(value => <div key={value.id}><dt>{value.name}</dt><dd><TrialMethodBenefit method={value} /></dd></div>)}</dl>
      </>}
      status={{ label: 'Trial status', items: [
        { id: 'running', label: 'Trials running', value: running.length }, { id: 'proofs', label: 'Proofs held', value: all.filter(row => !!findTechnologyTrialProof(game, owner, row.technology.id)).length },
        { id: 'waiting', label: 'Waiting for proof', value: all.filter(row => row.ready && row.group === 'Needs proof').length },
        { id: 'limiter', label: 'Current bottleneck', value: bottleneck, bottleneck: !!running.length },
      ] }}
      toolbar={<div className="expansion-era-toolbar">
        <label>Era <select value={era} onChange={event => { setEra(event.target.value); setPage(0); }}><option value="all">All eras</option>{([2, 3] as const).map(number => <option key={number} value={number}>{RESEARCH_ERAS[number].name}</option>)}</select></label>
        <label>Track <select value={track} onChange={event => { setTrack(event.target.value); setPage(0); }}><option value="all">All tracks</option>{[...new Set(experiments.map(row => row.track))].map(value => <option key={value} value={value}>{trackName(value)}</option>)}</select></label>
        <label>Metric <select value={metric} onChange={event => { setMetric(event.target.value); setPage(0); }}><option value="all">All skills</option>{[...new Set(experiments.map(row => row.trial!.metric))].map(key => <option value={key} key={key}>{designSkillName(key)}</option>)}</select></label>
      </div>}
      listFooter={<WorkspacePager label="Technology trials" page={current} count={ordered.length} size={5} onChange={setPage} />}
      detail={technology && selected ? {
        title: technology.name, eyebrow: 'Era ' + technology.era + ' · ' + trackName(technology.track), badge: { label: selected.group },
        tabsLabel: 'Trial detail views', activeTab: tab, onTabChange: setTab,
        tabs: [
          { id: 'candidates', label: 'Plan a trial', content: <>
            <p>{designSkillName(technology.trial!.metric)} must reach a lower bound of {researchPercent(technology.trial!.thresholdBps)}. Accepted proof becomes available the following week and lets you start <a href={'#technology/' + encodeURIComponent(technology.id)}>{technology.name}</a> in Research.</p>
            <p>{technology.description} This benefit applies once the discovery is complete.</p>
            {prerequisite(technology) && <p role="status">{prerequisite(technology)}</p>}
            {candidates.length ? <><div className="expansion-era-table-scroll"><table className="expansion-era-table">
              <caption>Exact versions with a paid baseline</caption><thead><tr><th scope="col">Model</th><th scope="col">Tested score</th>{METHODS.map(value => <th key={value.id} scope="col">{value.name}<small>P(accept)</small></th>)}</tr></thead>
              <tbody>{candidates.slice(candidatesPage * 4, (candidatesPage + 1) * 4).map(candidate => <tr key={candidate.modelId}><th scope="row">{candidate.name}</th>
                <td><a href={'#models/report/' + encodeURIComponent(candidate.baselineReportId!)}>{researchPercent(candidate.expectedBps!)}</a></td>{METHODS.map(value => {
                  const used = candidate.usedMethods[value.id], odds = preview(candidate.modelId, value.id).probabilityBps;
                  return <td key={value.id} data-used-method={used ? trialLabel(used) : undefined}>{used ? <a href={'#trial/' + encodeURIComponent(used.id)}>{resultText(used)} · used</a> : odds === null ? '—' : researchPercent(odds)}</td>;
                })}</tr>)}</tbody></table></div><WorkspacePager label="Trial models" page={candidatesPage} count={candidates.length} size={4} onChange={setModelPage} /></>
              : <p>No owned exact version has a paid baseline for this skill. <a href="#models">Open model evaluation</a>.</p>}
          </> },
          { id: 'history', label: 'Trial records', content: <TrialRecords key={technology.id + ':' + consumed} records={history} selected={chosenTrial} onSelect={setTrialId} game={game} canAct={canAct} onQueue={onQueue} /> },
        ],
        action: tab === 'candidates' || task === 'technology-trial' ? <>
          <label className="line-control">Trial model<select value={model?.modelId ?? ''} onChange={event => setModelId(event.target.value)}><option value="" disabled>Choose a model with a paid baseline</option>{candidates.map(candidate => <option value={candidate.modelId} key={candidate.modelId}>{candidate.name}</option>)}</select></label>
          <fieldset className="era-trial-methods"><legend>Trial method</legend>{METHODS.map(value => {
            const used = model?.usedMethods[value.id], benefitId = id + '-benefit-' + value.id;
            return <div key={value.id} className="era-trial-method-option"><label><input type="radio" name={id + '-method'} checked={candidateMethod === value.id} onChange={() => setMethod(value.id)} disabled={!model || !!used} aria-describedby={benefitId} />{value.name}{used && <small> · {resultText(used)}</small>}</label>
              <TrialMethodBenefit method={value} id={benefitId} /></div>;
          })}</fieldset>
          {quote && <p className="small-note">{formatMoney(quote.feeCents)} · {formatWorkPoints(quote.requiredStaff)} {quote.role && WORK_POINT_LABELS[quote.role]} points · {formatUnits(quote.requiredWork)} research CUw · {formatUnits(quote.memoryMU)} MU · ±{researchPercent(quote.uncertaintyBps)}</p>}
          <ActionControl game={game} payload={payload} label="Run a trial" taskAction="technology-trial" canAct={canAct} onQueue={onQueue} emptyReason={model ? 'All trial methods were used on this exact version.' : 'A paid test is required for the selected skill.'} />
        </> : null,
      } : null} />;
}

function trackName(id: TechnologyDefinition['track']) {
  return { arch: 'Architecture', learn: 'Learning', reason: 'Reasoning', memory: 'Memory', vision: 'Vision', verify: 'Verification', hardware: 'Hardware', energy: 'Energy', auto: 'Automation', frontier: 'Frontier', planet: 'Site operations' }[id];
}
