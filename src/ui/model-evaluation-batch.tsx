'use client';

import { useState } from 'react';
import { CONTENT } from '../content/catalog';
import { EVALUATION_SUITES } from '../content/wave2-lab';
import { MODEL_EVALUATION_BATCH_LIMIT, type ModelEvaluationSelection } from '../contracts/model-library';
import type { CommandPayload, GameState, ModelVersion } from '../contracts/types';
import { formatMoney, formatUnits } from '../core/math';
import { formatWorkPoints } from '../modules/workforce-points';
import { getUiCommandPreview } from './command-preview';
import { ActionControl, Metric, Metrics } from './components';
import type { PanelProps } from './panels';

type Batch = Extract<CommandPayload, { kind: 'queue_model_evaluations' }>;
type Suite = (typeof EVALUATION_SUITES)[number];
const suiteById = new Map(EVALUATION_SUITES.map(suite => [suite.id, suite]));
const choiceKey = (choice: ModelEvaluationSelection) => JSON.stringify([choice.modelId, choice.suiteId]);

function evaluationReason(game: GameState, model: ModelVersion, suite: Suite) {
  const quote = getUiCommandPreview(game, { kind: 'evaluate_model', modelId: model.id, suiteId: suite.id });
  const requirement = suite.requiredResearch;
  const research = requirement && CONTENT.research.find(item => item.id === requirement);
  const reason = quote.reason?.message;
  return reason && research && reason.startsWith(`Complete ${requirement} before`) ? reason.replace(`Complete ${requirement} before`, `Complete ${research.name} before`) : reason;
}

export function ModelEvaluationBatch({ game, canAct, onQueue, selected, onOpenLibrary }: Pick<PanelProps, 'game' | 'canAct' | 'onQueue'> & {
  selected?: ModelVersion; onOpenLibrary: () => void;
}) {
  const [choices, setChoices] = useState<ModelEvaluationSelection[]>([]);
  const chosen = new Set(choices.map(choiceKey));
  const payload: Batch | null = choices.length ? { kind: 'queue_model_evaluations', evaluations: choices } : null;
  const quote = payload ? getUiCommandPreview(game, payload) : null;
  const queued = game.queuedCommands.find(command => command.companyId === game.playerCompanyId && command.payload.kind === 'queue_model_evaluations'
    && command.payload.evaluations.length === choices.length && command.payload.evaluations.every(choice => chosen.has(choiceKey(choice))));
  const rows = choices.map(choice => {
    const model = game.slices.models.versions[choice.modelId], suite = suiteById.get(choice.suiteId);
    return { choice, model, suite, reason: model?.companyId === game.playerCompanyId && suite ? evaluationReason(game, model, suite) : 'This exact model or suite is unavailable.' };
  });
  const models = new Set(choices.map(choice => choice.modelId)).size;
  const work = rows.reduce((sum, row) => sum + (row.suite?.workCUw ?? 0), 0);
  const staff = rows.reduce((sum, row) => sum + (row.suite?.researchStaff ?? 0), 0);
  const suites = selected ? EVALUATION_SUITES.map(suite => ({ suite, reason: evaluationReason(game, selected, suite), choice: { modelId: selected.id, suiteId: suite.id } })) : [];
  const eligible = suites.filter(row => !row.reason && !chosen.has(choiceKey(row.choice)));
  const remove = (choice: ModelEvaluationSelection) => setChoices(previous => previous.filter(item => choiceKey(item) !== choiceKey(choice)));
  const toggle = (choice: ModelEvaluationSelection, checked: boolean) => {
    if (checked) remove(choice);
    else setChoices(previous => previous.length < MODEL_EVALUATION_BATCH_LIMIT && !previous.some(item => choiceKey(item) === choiceKey(choice)) ? [...previous, choice] : previous);
  };
  const addEligible = () => setChoices(previous => {
    const keys = new Set(previous.map(choiceKey));
    const added = eligible.filter(row => !keys.has(choiceKey(row.choice))).slice(0, MODEL_EVALUATION_BATCH_LIMIT - previous.length);
    return [...previous, ...added.map(row => row.choice)];
  });
  return <div className="model-evaluation-batch" aria-label="Batch evaluations">
    <section className="model-batch-suites" aria-label="Choose evaluation suites">
      <div className="model-batch-header"><h3>{selected ? 'Choose tests for ' + selected.name : 'Choose a model'}</h3>
        <button type="button" className="studio-surface-button" onClick={onOpenLibrary}>Browse model library</button></div>
      {selected ? <>
      <button type="button" className="studio-surface-button" disabled={!canAct || !eligible.length || choices.length >= MODEL_EVALUATION_BATCH_LIMIT} onClick={addEligible}>Add eligible tests</button>
      <ul>{suites.map(({ suite, choice, reason }) => {
        const checked = chosen.has(choiceKey(choice));
        return <li key={suite.id} data-batch-suite={suite.id}><label><input type="checkbox" checked={checked}
          disabled={!canAct || (!checked && (!!reason || choices.length >= MODEL_EVALUATION_BATCH_LIMIT))} onChange={() => toggle(choice, checked)} />
          <strong>{suite.name}</strong></label><span className="small-note">{reason ?? `${formatUnits(suite.workCUw)} development CUw · ${formatWorkPoints(suite.researchStaff)} Research points`}</span></li>;
      })}</ul></> : <p className="small-note">Select an exact model in the library to see which tests it can run.</p>}
    </section>
    <section className="model-batch-review" aria-label="Selected evaluations">
      <div className="model-batch-header"><h3>Selected evaluations</h3>
        {choices.length > 0 && <button type="button" className="studio-surface-button" onClick={() => setChoices([])}>Clear evaluations</button>}</div>
      <p className="small-note" aria-live="polite">{choices.length} of {MODEL_EVALUATION_BATCH_LIMIT} tests selected · {models} {models === 1 ? 'model' : 'models'}</p>
      {queued && <p className="small-note" role="status">Batch scheduled for Week {queued.issuedForWeek}.</p>}
      {rows.length > 0 && <>
        <Metrics><Metric label="Upfront cost">{queued ? formatMoney(queued.reservedCents ?? 0) : quote?.accepted || quote?.reason?.code === 'INSUFFICIENT_FUNDS' ? formatMoney(quote.upfrontCostCents) : 'Check selected tests'}</Metric>
          <Metric label="Development work">{formatUnits(work)} CUw</Metric><Metric label="Research work">{formatWorkPoints(staff)} points</Metric></Metrics>
        <ul>{rows.map(({ choice, model, suite, reason }) => {
          const label = (model?.name ?? 'Unavailable model') + ' · ' + (suite?.name ?? 'Unavailable suite');
          return <li key={choiceKey(choice)} data-batch-model={choice.modelId}><div><strong>{label}</strong>{reason && !queued && <span className="small-note">{reason}</span>}</div>
            <button type="button" className="studio-surface-button" aria-label={'Remove ' + label} onClick={() => remove(choice)}>Remove</button></li>;
        })}</ul>
      </>}
      <ActionControl game={game} payload={payload} label="Queue evaluations" canAct={canAct} onQueue={onQueue} emptyReason="Choose one or more eligible tests." />
      <p className="small-note">Each test needs its own prerequisites before this batch is queued. The work starts together and uses your available staff and compute.</p>
    </section>
  </div>;
}
