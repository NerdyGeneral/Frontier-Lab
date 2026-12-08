'use client';

import { useId, useState } from 'react';
import type { ResearchExperiment, ResearchProgramId } from '../contracts/company-progression';
import { RESEARCH_PROGRAMS, RESEARCH_PROGRAM_IDS, RESEARCH_PROGRAM_STAGES } from '../content/company-progression';
import { formatMoney, formatUnits } from '../core/math';
import { createResearchExperimentTerms, getResearchProgramLevel, researchExperimentBaseline, researchExperimentChecks, researchProgramGate } from '../modules/research-programs';
import { formatWorkPoints } from '../modules/workforce-points';
import { ActionControl, Metric, Metrics, Section } from './components';
import type { PanelProps } from './panels';
import { useContinueTraining, useStudioTaskActions } from './studio-interaction-context';
import { WorkspaceTabs } from './workspace-views';

type ProgramView = 'plan' | 'active' | 'evidence' | 'about';

function experimentStatus(experiment: ResearchExperiment) {
  if (experiment.status === 'running') return 'Running';
  if (experiment.status === 'cancelled') return 'Cancelled';
  return experiment.passed ? 'Passed' : 'Constraints unmet';
}

export type AccreditationPanelProps = Pick<PanelProps, 'game' | 'canAct' | 'onQueue'> & {
  selection?: { intentId: number; experimentId: string };
};

/** Systems experiments earn accreditation: matching products win more customer
 * interest. They are a commercial credential, so they live with customers. */
export function AccreditationPanel({ game, canAct, onQueue, selection }: AccreditationPanelProps) {
  const uid = useId().replaceAll(':', '');
  const [selected, setSelected] = useState<ResearchProgramId>('efficient-systems');
  const [modelChoices, setModelChoices] = useState<Partial<Record<ResearchProgramId, string>>>({});
  const [selectedExperimentId, setSelectedExperimentId] = useState<string | null>(null);
  const [consumedSelection, setConsumedSelection] = useState<number | null>(null);
  const [view, setView] = useState<ProgramView>('plan');
  const continueTraining = useContinueTraining(), actions = useStudioTaskActions();
  const progression = game.slices.campaign.progression;
  const ownedExperiment = (id: string) => {
    const experiment = progression?.experiments[id];
    return experiment?.id === id && experiment.companyId === game.playerCompanyId && RESEARCH_PROGRAM_IDS.includes(experiment.programId) ? experiment : undefined;
  };
  if (selection && selection.intentId !== consumedSelection) {
    setConsumedSelection(selection.intentId); setSelectedExperimentId(selection.experimentId);
    const experiment = ownedExperiment(selection.experimentId);
    if (experiment) { setSelected(experiment.programId); setModelChoices(choices => ({ ...choices, [experiment.programId]: experiment.modelId })); setView(experiment.status === 'running' ? 'active' : 'evidence'); }
  }
  const selectedExperiment = selectedExperimentId ? ownedExperiment(selectedExperimentId) : undefined;
  const definition = RESEARCH_PROGRAMS[selected];
  const programChoices = <div className="guide-actions research-program-choices" role="group" aria-label="Choose an accreditation program">{RESEARCH_PROGRAM_IDS.map(id => <button key={id} type="button" aria-pressed={id === selected} onClick={() => { setSelected(id); setSelectedExperimentId(null); }}>{RESEARCH_PROGRAMS[id].name} · {getResearchProgramLevel(game, id)}/4</button>)}</div>;
  if (selectedExperimentId && !selectedExperiment) return <Section title="Accreditation" id="accreditation" className="research-systems-workspace"><p className="bottleneck" role="status">This research experiment is unavailable in the current lab. Choose another program or result.</p>{programChoices}</Section>;
  if (!progression) return <Section title="Accreditation" id="accreditation" className="research-systems-workspace"><p className="small-note">Develop a useful system, then fund an independent experiment against published operating constraints. Passed stages earn accreditation for matching products.</p>{programChoices}<h3>{definition.name}</h3><p className="small-note">{definition.description}</p><ol className="milestone-steps" aria-label="Research program stages">{RESEARCH_PROGRAM_STAGES.map(name => <li key={name}>{name}</li>)}</ol><p className="planned-note" role="status">{'Program costs and eligibility will load after your next week. Your first trained, independently tested paying service is required before funding.'}</p><p className="guide-actions"><a href="#campaign">Review company milestones</a></p></Section>;
  const experiments = Object.values(progression.experiments).filter(experiment => experiment.companyId === game.playerCompanyId), active = experiments.find(experiment => experiment.status === 'running');
  const level = getResearchProgramLevel(game, selected), planningLevel = getResearchProgramLevel(game, selected, game.week + 1), stage = Math.min(4, planningLevel + 1);
  const terms = createResearchExperimentTerms(game, selected, stage, game.week + 1);
  const models = Object.values(game.slices.models.versions).filter(model => model.companyId === game.playerCompanyId && researchExperimentBaseline(game, model.id));
  const ranked = models.map(model => ({ model, checks: researchExperimentChecks(model, selected, terms) })).sort((a, b) => b.checks.filter(check => check.passed).length - a.checks.filter(check => check.passed).length || a.model.name.localeCompare(b.model.name));
  const modelChoice = modelChoices[selected];
  const chosen = modelChoice ? ranked.find(row => row.model.id === modelChoice) : ranked[0];
  const candidateReport = chosen ? researchExperimentBaseline(game, chosen.model.id) : undefined;
  const reason = researchProgramGate(game, selected, chosen?.model.id ?? '', game.week + 1);
  const history = experiments.filter(experiment => experiment.programId === selected).sort((a, b) => b.startedWeek - a.startedWeek);
  const latest = selectedExperimentId ? selectedExperiment : history.find(experiment => experiment.status !== 'running');
  const evidenceModel = latest ? game.slices.models.versions[latest.modelId] : undefined;
  const views = [{ id: 'plan' as const, label: 'Next experiment' }, { id: 'active' as const, label: 'In progress' }, { id: 'evidence' as const, label: 'Paid evidence' }, { id: 'about' as const, label: 'Program & rewards' }];
  const panel = (id: ProgramView) => ({ id: uid + '-panel-' + id, role: 'tabpanel', 'aria-labelledby': uid + '-tab-' + id, hidden: view !== id, tabIndex: 0 });
  const checks = (rows: ReturnType<typeof researchExperimentChecks>, label: string) => <ul className="campaign-criteria research-program-constraints" aria-label={label}>{rows.map(check => <li key={check.id}><span aria-hidden="true">{check.passed ? '✓' : '·'}</span><strong>{check.label}</strong><span>{check.detail}</span></li>)}</ul>;
  return <Section title="Accreditation" id="accreditation" className="research-systems-workspace">
    {programChoices}
    <div className="research-program-title"><h3>{definition.name}</h3><span>{level}/4 stages · {level * 2}% accreditation</span></div>
    {active && <div className="research-program-active-status" role="status"><strong>{RESEARCH_PROGRAMS[active.programId].name} · {RESEARCH_PROGRAM_STAGES[active.terms.stage - 1]} in progress.</strong><span>{active.lastBottleneck || 'Funded work is advancing.'}</span><button type="button" onClick={() => setView('active')}>View progress</button></div>}
    <WorkspaceTabs id={uid} label="Systems research views" items={views} value={view} onChange={setView} />
    <div className="research-program-view-body">
      <div {...panel('plan')}>
        {planningLevel < 4 ? <article className="research-experiment-plan" aria-label="Next systems experiment">
          <div className="research-program-candidate"><h4>Next experiment · {RESEARCH_PROGRAM_STAGES[stage - 1]}</h4><label className="line-control wide-select" htmlFor={'program-model-' + uid}>Evaluated candidate<select id={'program-model-' + uid} value={chosen?.model.id ?? modelChoice ?? ''} disabled={!canAct || !models.length} onChange={event => setModelChoices(choices => ({ ...choices, [selected]: event.target.value }))}>{!models.length && <option value="">Train and evaluate a model first</option>}{modelChoice && !chosen && <option value={modelChoice}>Selected candidate unavailable</option>}{ranked.map(({ model, checks }) => <option key={model.id} value={model.id}>{model.name} · {checks.filter(check => check.passed).length}/{checks.length} constraints</option>)}</select></label>
          <Metrics><Metric label="Entry fee">{formatMoney(terms.feeCents)}</Metric><Metric label="Research compute">{formatUnits(terms.requiredWork)} CUw</Metric><Metric label="Research work">{formatWorkPoints(terms.requiredStaff)} points</Metric><Metric label="Concurrent sessions">{terms.concurrentSessions}</Metric></Metrics>
          {reason && <p className="bottleneck" role="status">{reason}</p>}
          <div className="guide-actions research-program-candidate-actions">{chosen && continueTraining ? <button type="button" className="training-text-action" disabled={!canAct} onClick={() => continueTraining(chosen.model.id)}>Improve {chosen.model.name}</button> : !chosen && actions?.openModelDesigner ? <button type="button" className="training-text-action" disabled={!canAct} onClick={() => actions.openModelDesigner?.()}>Develop a candidate</button> : <a href="#lab-projects">Develop a candidate</a>}{candidateReport && actions?.reviewReport ? <button type="button" className="training-text-action" onClick={() => actions.reviewReport?.(candidateReport.id)}>Review candidate evaluation</button> : <a href="#models">Review models and evaluations</a>}{reason && <a href="#campaign">Review company milestones</a>}</div>
          </div>
          <div className="research-program-comparison"><h4>Published operating constraints</h4>{chosen ? checks(chosen.checks, 'Published experiment constraints') : <p className="small-note">Choose an evaluated model to compare it with this workload.</p>}{chosen && chosen.checks.some(check => !check.passed) && <p className="bottleneck">This candidate misses published constraints. A failing experiment keeps its evidence but earns no accreditation.</p>}<p className="small-note">The fee includes your grant and company benefits. Payroll and physical compute cost extra. Finish both meters; results and the next stage become available the following week.</p></div>
          {chosen && <footer className="research-program-decision"><ActionControl game={game} payload={{ kind: 'start_research_experiment', programId: selected, modelId: chosen.model.id }} label={'Fund experiment · ' + formatMoney(terms.feeCents)} canAct={canAct} onQueue={onQueue} extraDisabled={!!reason} /></footer>}
        </article> : <p className="campaign-achievement">All four stages earned. This program’s full accreditation remains with the company when you release new models.</p>}
      </div>
      <div {...panel('active')}>{active ? <article className="research-program-progress" aria-label="Active systems experiment"><h4>{RESEARCH_PROGRAMS[active.programId].name} · {RESEARCH_PROGRAM_STAGES[active.terms.stage - 1]}</h4><p className="small-note">{game.slices.models.versions[active.modelId]?.name}. Frozen model, evaluation and workload.</p><label htmlFor={'program-compute-' + uid}>Research compute · {formatUnits(active.completedWork)} / {formatUnits(active.terms.requiredWork)} CUw</label><progress id={'program-compute-' + uid} value={active.completedWork} max={active.terms.requiredWork} /><label htmlFor={'program-staff-' + uid}>Research work · {formatWorkPoints(active.completedStaff)} / {formatWorkPoints(active.terms.requiredStaff)} points</label><progress id={'program-staff-' + uid} value={active.completedStaff} max={active.terms.requiredStaff} /><p className="small-note">{active.lastBottleneck || 'Funded work is advancing.'}</p><p className="guide-actions"><a href="#planner">Plan people and compute</a></p></article> : <p className="small-note">No systems experiment is in progress. Choose a candidate in Next experiment.</p>}</div>
      <div {...panel('evidence')}><label className="line-control wide-select" htmlFor={uid + '-evidence'}>Paid experiment<select id={uid + '-evidence'} value={latest?.id ?? ''} onChange={event => setSelectedExperimentId(event.target.value || null)}><option value="">{history.length ? 'Latest finished experiment' : 'No paid experiments yet'}</option>{history.map(experiment => <option key={experiment.id} value={experiment.id}>Week {experiment.startedWeek} · {RESEARCH_PROGRAM_STAGES[experiment.terms.stage - 1]} · {game.slices.models.versions[experiment.modelId]?.name ?? 'Candidate unavailable'} · {experimentStatus(experiment)}</option>)}</select></label>{latest ? <article className="research-program-evidence" aria-label={selectedExperimentId ? 'Selected experiment evidence' : 'Latest experiment evidence'} data-experiment-id={latest.id}><div className="project-heading"><strong>{selectedExperimentId ? 'Selected' : 'Latest'} paid evidence · {RESEARCH_PROGRAM_STAGES[latest.terms.stage - 1]}</strong><span>{experimentStatus(latest)}{latest.cancellation ? ' · Week ' + latest.cancellation.week : latest.completedWeek !== null ? ' · Week ' + latest.completedWeek : ''}</span></div><p className="small-note">{evidenceModel?.name ?? 'Candidate unavailable'} · {formatUnits(latest.physicalWork)} physical CUw and {formatWorkPoints(latest.completedStaff)} Research points delivered. {latest.status === 'cancelled' ? 'Paid work and the baseline evaluation are preserved. This attempt earned no accreditation.' : latest.availableWeek !== null && latest.availableWeek > game.week ? `Available in Week ${latest.availableWeek}.` : 'Saved with the exact model and paid baseline evaluation.'}</p>{latest.status !== 'cancelled' && evidenceModel && checks(researchExperimentChecks(evidenceModel, latest.programId, latest.terms), 'Selected experiment constraints')}</article> : <p className="small-note">Completed experiments retain their exact model, paid baseline and result here. No evidence has been earned for this program yet.</p>}</div>
      <div {...panel('about')} className="research-program-about"><p>{definition.description}</p><p><strong>Earned benefit:</strong> {definition.reward} Current accreditation: {level * 2}%.</p><ol className="milestone-steps" aria-label="Research program stages">{RESEARCH_PROGRAM_STAGES.map((name, index) => <li key={name} className={level > index ? 'done' : ''}>{level > index ? '✓ ' : ''}{name}</li>)}</ol><p className="small-note">Develop a useful system, then fund an independent experiment against published operating constraints. Every passed stage earns accreditation for matching products and opens a harder workload. Staff and compute come from your existing research allocation.</p></div>
    </div>
  </Section>;
}
