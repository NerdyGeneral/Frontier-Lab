'use client';

import { useMemo, useState } from 'react';
import { CONTENT } from '../content/catalog';
import { technologyOf } from '../content/research-eras';
import { TECHNOLOGY_TRIAL_METHODS } from '../content/technology-trials';
import type { StartTechnologyTrial, TechnologyTrial, TrialMethodId } from '../contracts/technology-trials';
import type { CommandPayload, GameState } from '../contracts/types';
import { formatMoney, formatUnits } from '../core/math';
import { findTechnologyTrialProof, getTechnologyTrialCandidates, previewTechnologyTrial } from '../modules/technology-trials';
import { formatWorkPoints, WORK_POINT_LABELS } from '../modules/workforce-points';
import { ActionControl } from './components';
import { humanizeDesignRequirement } from './model-design-insights';
import { designSkillName, researchPercent } from './research-era-view';

export const TRIAL_METHODS = Object.values(TECHNOLOGY_TRIAL_METHODS);
const METHOD_NOTES: Record<TrialMethodId, string> = {
  pilot: 'Cheap scouting estimate; cannot prove the discovery.',
  controlled: 'Standard cost; proves it if the lower bound clears the bar.',
  replication: 'Costs more; the narrowest range, so the best chance near the bar.',
};
/** Rows shown before "Show all models". */
export const TRIAL_MODEL_ROWS = 6;

export function trialOutcomeText(trial: TechnologyTrial): string {
  if (trial.result) return trial.result.accepted ? 'Accepted' : trial.method === 'pilot' ? 'Scouted' : 'Missed the bar';
  return trial.status === 'running' ? 'In progress' : trial.status === 'paused' ? 'Paused' : trial.status === 'cancelled' ? 'Cancelled' : 'Waiting';
}

/** Every trial the company has run on one technology, newest first. */
export function getTechnologyTrialHistory(game: GameState, researchId: string): TechnologyTrial[] {
  return Object.values(game.slices.research.technologyTrials).filter(trial => trial.companyId === game.playerCompanyId && trial.researchId === researchId)
    .sort((a, b) => b.startedWeek - a.startedWeek || b.id.localeCompare(a.id));
}

/** The choices the Prove it block offers: every owned model with a paid test of
 * the trial's skill, each method's chance as the engine computes it, and the
 * attempt already made with that exact version and method, if any. */
export function getTechnologyTrialChoices(game: GameState, researchId: string) {
  return getTechnologyTrialCandidates(game, researchId).filter(candidate => !!candidate.baselineReportId).map(candidate => ({
    ...candidate,
    methods: TRIAL_METHODS.map(method => {
      const used = candidate.usedMethods[method.id];
      const quote = previewTechnologyTrial(game, { kind: 'start_technology_trial', researchId, modelId: candidate.modelId, method: method.id });
      return { method: method.id, used: used ?? null, chanceBps: quote.probabilityBps, feeCents: quote.feeCents };
    }),
  })).map((choice, index) => ({ choice, index, best: Math.max(-1, ...choice.methods.filter(row => !row.used && TECHNOLOGY_TRIAL_METHODS[row.method].acceptable).map(row => row.chanceBps ?? -1)) }))
    // Best remaining chance of proof first, newest model first on ties.
    .sort((a, b) => b.best - a.best || a.index - b.index).map(row => row.choice);
}

/** "Prove it": choose an exact model and method, fund the trial, and read every
 * earlier attempt and its result, all inside the discovery's own detail. */
export function TechnologyTrialBlock({ game, canAct, onQueue, researchId, highlightTrialId }: {
  game: GameState; canAct: boolean; onQueue: (payload: CommandPayload) => void; researchId: string; highlightTrialId?: string;
}) {
  const technology = technologyOf(researchId, CONTENT), spec = technology?.trial;
  const choices = useMemo(() => spec ? getTechnologyTrialChoices(game, researchId) : [], [game, researchId, spec]);
  const history = useMemo(() => getTechnologyTrialHistory(game, researchId), [game, researchId]);
  const [picked, setPicked] = useState<{ modelId: string; method: TrialMethodId } | null>(null);
  const [showAll, setShowAll] = useState(false);
  if (!technology || !spec) return null;
  const owner = game.playerCompanyId;
  const known = (game.slices.research.completedByCompany[owner] ?? []).includes(researchId);
  const proof = findTechnologyTrialProof(game, owner, researchId);
  const pendingProof = history.find(trial => trial.result?.accepted && trial.availableWeek !== null && trial.availableWeek > game.week);
  // Default: the newest model with an unused acceptable method, on its best-odds method.
  const fallback = choices.flatMap(choice => choice.methods.filter(method => !method.used && TECHNOLOGY_TRIAL_METHODS[method.method].acceptable)
    .map(method => ({ modelId: choice.modelId, method: method.method, chance: method.chanceBps ?? -1 })))
    .sort((a, b) => b.chance - a.chance)[0];
  const chosenChoice = picked && choices.find(choice => choice.modelId === picked.modelId && !choice.usedMethods[picked.method]) ? picked : fallback ?? null;
  const payload: StartTechnologyTrial | null = chosenChoice ? { kind: 'start_technology_trial', researchId, modelId: chosenChoice.modelId, method: chosenChoice.method } : null;
  const quote = payload ? previewTechnologyTrial(game, payload) : null;
  const visible = showAll ? choices : choices.slice(0, TRIAL_MODEL_ROWS);
  const skill = designSkillName(spec.metric);
  return <section className="discovery-trial" aria-label="Prove it" data-trial-technology={researchId}>
    <h3>Prove it</h3>
    <p>This discovery is experimental. Before you can fund it, a trial on one of your models must show <strong>{skill}</strong> with a lower bound of at least <strong>{researchPercent(spec.thresholdBps)}</strong>. Accepted proof counts from the following week.</p>
    {known ? <p className="discovery-ok" role="status">Researched. No more proof is needed.</p>
      : proof ? <p className="discovery-ok" role="status">Proof accepted: {game.slices.models.versions[proof.modelId]?.name ?? 'your model'} · Week {proof.availableWeek}. You can fund the discovery.</p>
        : pendingProof ? <p className="discovery-ok" role="status">Proof accepted. It counts from Week {pendingProof.availableWeek}.</p> : null}
    {!known && !proof && !pendingProof && <div className="discovery-trial-plan">
      {choices.length ? <div className="discovery-trial-pick">
        <div className="discovery-table-scroll"><table className="discovery-trial-table">
          <caption>Chance each trial is accepted, for models with a paid {skill} test</caption>
          <thead><tr><th scope="col">Model</th><th scope="col">Tested {skill}</th>{TRIAL_METHODS.map(method => <th scope="col" key={method.id}>{method.name}</th>)}</tr></thead>
          <tbody>{visible.map(choice => <tr key={choice.modelId}>
            <th scope="row">{choice.name}</th>
            <td><a href={'#models/report/' + encodeURIComponent(choice.baselineReportId!)}>{researchPercent(choice.expectedBps ?? 0)}</a></td>
            {choice.methods.map(cell => {
              const selected = chosenChoice?.modelId === choice.modelId && chosenChoice.method === cell.method;
              return <td key={cell.method}>{cell.used
                ? <a className="discovery-trial-used" href={'#trial/' + encodeURIComponent(cell.used.id)}>{trialOutcomeText(cell.used)} · tried</a>
                : <button type="button" aria-pressed={selected} disabled={!canAct}
                  aria-label={`${TECHNOLOGY_TRIAL_METHODS[cell.method].name} on ${choice.name}: ${cell.chanceBps === null ? 'chance unknown' : researchPercent(cell.chanceBps) + ' chance'}${TECHNOLOGY_TRIAL_METHODS[cell.method].acceptable ? '' : ', scouting only'}`}
                  onClick={() => setPicked({ modelId: choice.modelId, method: cell.method })}>{cell.chanceBps === null ? '—' : researchPercent(cell.chanceBps)}{!TECHNOLOGY_TRIAL_METHODS[cell.method].acceptable && <small> scout</small>}</button>}</td>;
            })}
          </tr>)}</tbody>
        </table></div>
        {choices.length > TRIAL_MODEL_ROWS && <button type="button" className="discovery-link-button" onClick={() => setShowAll(!showAll)}>{showAll ? 'Show fewer models' : `Show all ${choices.length} models`}</button>}
      </div> : <p role="status">No model has a paid held-out test that measures {skill} yet. <a href="#models">Evaluate a model</a> to see its chance here.</p>}
      {choices.length > 0 && <ul className="discovery-trial-methods">{TRIAL_METHODS.map(method => <li key={method.id}><strong>{method.name}</strong> {METHOD_NOTES[method.id]} {researchPercent(method.feeBps)} of the base fee, ±{method.uncertaintyBps / 100} points.</li>)}</ul>}
      <div className="discovery-trial-fund">
      {quote && chosenChoice && <p className="discovery-trial-quote"><strong>{TECHNOLOGY_TRIAL_METHODS[chosenChoice.method].name} on {choices.find(choice => choice.modelId === chosenChoice.modelId)?.name}</strong>: {formatMoney(quote.feeCents)} · {formatWorkPoints(quote.requiredStaff)} {quote.role && WORK_POINT_LABELS[quote.role]} points · {formatUnits(quote.requiredWork)} research CUw{quote.probabilityBps !== null && <> · {researchPercent(quote.probabilityBps)} chance</>}</p>}
      {quote?.reason && <p className="discovery-blocker" role="status">{humanizeDesignRequirement(quote.reason.message)}</p>}
      <ActionControl game={game} payload={payload} label="Fund trial" taskAction="technology-trial" canAct={canAct} onQueue={onQueue}
        emptyReason={choices.length ? 'Every method has been tried on these exact versions. Develop a new version to try again.' : 'A paid test of this skill is required first.'} />
      </div>
    </div>}
    <TrialHistory game={game} canAct={canAct} onQueue={onQueue} history={history} highlightTrialId={highlightTrialId} />
  </section>;
}

function TrialHistory({ game, canAct, onQueue, history, highlightTrialId }: {
  game: GameState; canAct: boolean; onQueue: (payload: CommandPayload) => void; history: readonly TechnologyTrial[]; highlightTrialId?: string;
}) {
  if (!history.length) return <p className="small-note">No trials on this discovery yet. Every attempt and its result is kept here.</p>;
  return <div className="discovery-trial-history">
    <h4>Attempts ({history.length})</h4>
    <ol aria-label="Trial attempts">{history.map(trial => <li key={trial.id} data-trial-id={trial.id} data-highlight={trial.id === highlightTrialId || undefined}>
      <div className="discovery-trial-attempt"><strong>{TECHNOLOGY_TRIAL_METHODS[trial.method].name} · {game.slices.models.versions[trial.modelId]?.name ?? 'Model'}</strong>
        <span className={'discovery-trial-outcome is-' + (trial.result ? trial.result.accepted ? 'accepted' : 'missed' : trial.status)}>{trialOutcomeText(trial)}</span></div>
      <p>Week {trial.startedWeek} · {formatMoney(trial.feeCents)}
        {trial.result ? <> · scored {researchPercent(trial.result.observedBps)} ± {researchPercent(trial.uncertaintyBps)}, lower bound {researchPercent(trial.result.lowerBps)} against {researchPercent(trial.thresholdBps)}</>
          : <> · {formatUnits(trial.completedWork)} / {formatUnits(trial.requiredWork)} CUw · {formatWorkPoints(trial.completedStaff)} / {formatWorkPoints(trial.requiredStaff)} {WORK_POINT_LABELS[trial.role]} points</>}
        {trial.result?.accepted && trial.availableWeek !== null && <> · proof from Week {trial.availableWeek}</>}</p>
      {!trial.result && trial.lastBottleneck && trial.status !== 'cancelled' && <p className="discovery-blocker">{trial.lastBottleneck}</p>}
      {(trial.status === 'running' || trial.status === 'paused') && <ActionControl game={game} payload={{ kind: 'set_technology_trial_paused', trialId: trial.id, paused: trial.status !== 'paused' }}
        label={trial.status === 'paused' ? 'Resume trial' : 'Pause trial'} canAct={canAct} onQueue={onQueue} compact />}
    </li>)}</ol>
  </div>;
}
