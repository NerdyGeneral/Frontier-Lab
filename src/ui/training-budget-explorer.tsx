'use client';

import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { formatMoney, formatUnits } from '../core/math';
import type { GameState } from '../contracts/types';
import type { ModelDesignSpec } from '../contracts/model-design';
import { getTrainingBudgetPoints, projectTrainingBudgetFinish, TRAINING_BUDGET_HORIZON, type TrainingBudgetPoint, type TrainingBudgetProjection } from '../modules/training-budget';
import { humanizeDesignRequirement } from './model-design-insights';

const score = (bps: number) => (bps / 100).toLocaleString('en-US', { maximumFractionDigits: 2 });

function BudgetCurve({ points, selectedBudget }: { points: TrainingBudgetPoint[]; selectedBudget: number }) {
  const first = points[0], last = points[points.length - 1];
  const values = points.map(point => point.skillBps / 100);
  const low = Math.max(0, Math.floor((Math.min(...values) - 1) / 5) * 5);
  const high = Math.min(100, Math.ceil((Math.max(...values) + 1) / 5) * 5);
  const y = (skill: number) => 93 - (skill - low) / (high - low) * 73;
  const x = (budget: number) => 44 + 292 * Math.log(budget / first.budgetCUw) / Math.log(last.budgetCUw / first.budgetCUw);
  const coordinates = points.map((point, index) => ({ ...point, x: x(point.budgetCUw), y: y(values[index]) }));

  return <figure className="training-budget-curve" aria-hidden="true">
    <svg viewBox="0 0 360 126" focusable="false">
      {[low, (low + high) / 2, high].map(value => <g key={value}>
        <text x={35} y={y(value)} textAnchor="end" dominantBaseline="middle">{value}</text>
        <line x1={44} x2={336} y1={y(value)} y2={y(value)} />
      </g>)}
      <polyline points={coordinates.map(point => `${point.x},${point.y}`).join(' ')} />
      {coordinates.map(point => <circle key={point.budgetCUw} cx={point.x} cy={point.y} r={point.budgetCUw === selectedBudget ? 6 : 3.5}
        data-selected={point.budgetCUw === selectedBudget} />)}
      <text x={44} y={115}>{formatUnits(first.budgetCUw)} CUw</text>
      <text x={336} y={115} textAnchor="end">{formatUnits(last.budgetCUw)} CUw</text>
    </svg>
    <figcaption>Skill score (0–100) by compute budget · logarithmic spacing</figcaption>
  </figure>;
}

function projectionMessage(projection: number | TrainingBudgetProjection) {
  if (typeof projection === 'number') return `Projecting week ${projection} of ${TRAINING_BUDGET_HORIZON}…`;
  if (projection.status === 'blocked') return humanizeDesignRequirement(projection.reason.message);
  if (projection.status === 'horizon') return `Still in progress after ${TRAINING_BUDGET_HORIZON} projected weeks.${projection.reason ? ' ' + projection.reason : ''}`;
  return `Projected finish in Week ${projection.week}, ${projection.elapsed} ${projection.elapsed === 1 ? 'week' : 'weeks'} from now.`;
}

export function TrainingBudgetExplorer({ game, baseModelId, packetIds, value, canAct, onApply }: {
  game: GameState; baseModelId: string; packetIds: string[]; value: ModelDesignSpec; canAct: boolean; onApply: (budgetCUw: number) => void;
}) {
  const id = useId();
  const [selectedBudget, setSelectedBudget] = useState(value.computeBudgetCUw);
  const [pending, setPending] = useState<{ points: TrainingBudgetPoint[]; budgetCUw: number; elapsed: number }>();
  const [projections, setProjections] = useState<{ points: TrainingBudgetPoint[]; results: Map<number, TrainingBudgetProjection> }>();
  const timer = useRef<number | undefined>(undefined);
  const points = useMemo(() => getTrainingBudgetPoints(game, value, baseModelId, packetIds), [game, value, baseModelId, packetIds]);
  const current = points.find(point => point.budgetCUw === value.computeBudgetCUw);
  const selected = points.find(point => point.budgetCUw === selectedBudget) ?? current;
  const active = pending?.points === points ? pending : undefined;
  const results = projections?.points === points ? projections.results : undefined;
  const result = selected && results?.get(selected.budgetCUw);

  useEffect(() => () => window.clearTimeout(timer.current), [points]);

  const projectFinish = () => {
    const point = selected;
    if (!point) return;
    const budgetCUw = point.budgetCUw, forecast = projectTrainingBudgetFinish(game, point.options);
    setPending({ points, budgetCUw, elapsed: 1 });
    const step = () => {
      const next = forecast.next();
      if (next.done) {
        setPending(undefined);
        setProjections(previous => ({ points, results: new Map(previous?.points === points ? previous.results : []).set(budgetCUw, next.value) }));
      } else {
        setPending({ points, budgetCUw, elapsed: Math.min(next.value + 1, TRAINING_BUDGET_HORIZON) });
        timer.current = window.setTimeout(step, 0);
      }
    };
    timer.current = window.setTimeout(step, 0);
  };

  return <section className="training-budget-explorer" aria-labelledby={`${id}-title`}>
    <h4 id={`${id}-title`}>Training budget explorer</h4>
    {!selected || !current ? <p className="model-design-help">Choose a starting model, prepare training data, and set the design to compare budgets.</p> : <>
      <p className="model-design-help">Compare the same design at different budgets. The skill score averages the lower forecast for each target skill using your data-mix weights.</p>
      <BudgetCurve points={points} selectedBudget={selected.budgetCUw} />
      <div className="training-budget-table"><table>
        <caption className="visually-hidden">Predicted training results by budget. Select a budget to project its finish or use it in the draft.</caption>
        <thead><tr><th scope="col">Budget</th><th scope="col">Skill</th><th scope="col">Setup fee</th><th scope="col">Timing</th></tr></thead>
        <tbody>{points.map(point => {
          const finish = results?.get(point.budgetCUw);
          return <tr key={point.budgetCUw} data-selected={point === selected}>
            <th scope="row"><button type="button" aria-pressed={point === selected} onClick={() => setSelectedBudget(point.budgetCUw)}>
              {formatUnits(point.budgetCUw)} CUw{point === current && <small>Current</small>}
            </button></th>
            <td>{score(point.skillBps)}</td><td>{formatMoney(point.feeCents)}</td>
            <td>{point.nominalWeeks === null ? 'No GPU allocation' : `${point.nominalWeeks} GPU wk`}
              {finish && <small>{finish.status === 'finished' ? `Finish Week ${finish.week}` : finish.status === 'horizon' ? `Beyond ${TRAINING_BUDGET_HORIZON} weeks` : 'Blocked'}</small>}
            </td>
          </tr>;
        })}</tbody>
      </table></div>
      <p className="model-design-help">GPU weeks assume all currently assigned development compute is available. Rent, payroll, and running costs are charged separately from the setup fee.</p>
      <div className="training-budget-actions">
        <button type="button" onClick={projectFinish} disabled={!!active || !!result}>Project finish</button>
        <button type="button" disabled={!canAct || selected === current} onClick={() => onApply(selected.budgetCUw)}>Use {formatUnits(selected.budgetCUw)} CUw in draft</button>
      </div>
      <p className="model-design-help">Finish projections simulate up to {TRAINING_BUDGET_HORIZON} weeks with your current queue and no further player actions. They spend nothing.</p>
      <output className="training-budget-result" aria-live="polite" aria-atomic="true">{active ? `${formatUnits(active.budgetCUw)} CUw · ${projectionMessage(active.elapsed)}` : result && projectionMessage(result)}</output>
    </>}
  </section>;
}
