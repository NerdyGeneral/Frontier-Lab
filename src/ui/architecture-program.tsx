'use client';

import { useState } from 'react';
import type { ModelResearchFocus } from '../contracts/model-research';
import type { CommandPayload, GameState } from '../contracts/types';
import { formatMoney, formatUnits } from '../core/index';
import { formatWorkPoints } from '../modules/workforce-points';
import { getActiveModelResearch, getModelResearchFocus, getModelResearchLevel, getModelResearchQuote, MODEL_RESEARCH_FOCUSES, modelResearchBonusBps, modelResearchGate, modelResearchProjects } from '../modules/model-research';
import { ActionControl, Metric, Metrics } from './components';

/** The list row id of the next (or running) architecture iteration. */
export const ARCHITECTURE_ROW_ID = 'architecture:next';
const RELIABILITY_CAP_BPS = 650;

export interface ArchitectureProgramRow {
  id: string;
  level: number;
  title: string;
  status: 'available' | 'progress' | 'done' | 'locked';
  /** The short state line shown in the list. */
  detail: string;
}

/** The next iteration's gain per focus, in display points/percent. */
export function getArchitectureFocusGains(game: GameState, companyId = game.playerCompanyId) {
  const level = getModelResearchLevel(game, companyId), quote = getModelResearchQuote(game, companyId);
  const knowledge = getModelResearchFocus(game, companyId);
  const gain = (quote.potentialBonusBps - modelResearchBonusBps(level)) / 100;
  return (Object.keys(MODEL_RESEARCH_FOCUSES) as ModelResearchFocus[]).map(focus => ({
    focus, name: MODEL_RESEARCH_FOCUSES[focus].name, description: MODEL_RESEARCH_FOCUSES[focus].description,
    potential: gain * MODEL_RESEARCH_FOCUSES[focus].capacity / 100,
    efficiency: gain * MODEL_RESEARCH_FOCUSES[focus].efficiency / 200,
    reliability: Math.max(0, Math.min(gain * MODEL_RESEARCH_FOCUSES[focus].reliability / 100, (RELIABILITY_CAP_BPS - (knowledge?.reliabilityBonusBps ?? 0)) / 100)),
  }));
}

/** Repeatable list rows: the next (or running) iteration first, then each earned level. */
export function getArchitectureProgramRows(game: GameState, companyId = game.playerCompanyId): ArchitectureProgramRow[] {
  const quote = getModelResearchQuote(game, companyId), active = getActiveModelResearch(game, companyId);
  const gate = modelResearchGate(game, companyId);
  const best = Math.max(0, ...getArchitectureFocusGains(game, companyId).map(row => row.potential));
  const next: ArchitectureProgramRow = active
    ? { id: ARCHITECTURE_ROW_ID, level: active.level, title: `Architecture level ${active.level}`, status: 'progress',
      detail: active.status === 'complete' ? 'Done; counts next week' : `${active.status === 'paused' ? 'Paused' : 'In progress'} · ${formatUnits(active.completedWork)} / ${formatUnits(active.requiredWork)} CUw` }
    : { id: ARCHITECTURE_ROW_ID, level: quote.level, title: `Architecture level ${quote.level}`, status: gate ? 'locked' : 'available',
      detail: `${formatMoney(quote.feeCents)} · up to +${best.toFixed(2)} skill potential` };
  const earned = modelResearchProjects(game, companyId).filter(project => project.availableWeek !== undefined && project.availableWeek <= game.week)
    .sort((a, b) => b.level - a.level).map((project): ArchitectureProgramRow => ({
      id: 'architecture:level:' + project.level, level: project.level, title: `Architecture level ${project.level}`, status: 'done',
      detail: `${MODEL_RESEARCH_FOCUSES[project.focus ?? 'balanced'].name} · Week ${project.availableWeek}`,
    }));
  return [next, ...earned];
}

/** The architecture program's detail: fund the next iteration with a chosen
 * focus, follow the running one, and read what every earned level gave. */
export function ArchitectureProgramDetail({ game, canAct, onQueue, rowId }: {
  game: GameState; canAct: boolean; onQueue: (payload: CommandPayload) => void; rowId: string;
}) {
  const owner = game.playerCompanyId;
  const [focus, setFocus] = useState<ModelResearchFocus>('balanced');
  const level = getModelResearchLevel(game, owner), quote = getModelResearchQuote(game, owner);
  const active = getActiveModelResearch(game, owner), gate = modelResearchGate(game, owner);
  const knowledge = getModelResearchFocus(game, owner);
  const gains = getArchitectureFocusGains(game, owner);
  const earnedLevel = /^architecture:level:(\d+)$/.exec(rowId)?.[1];
  const earned = earnedLevel ? modelResearchProjects(game, owner).find(project => project.level === Number(earnedLevel)) : undefined;
  const summary = <div className="discovery-architecture-summary">
    <p>A repeatable program. Each level costs more and gains less, and raises the potential of models you design afterwards. Existing models keep their trained scores. Level 1 unlocks the Edge family; level 3 unlocks Frontier.</p>
    <Metrics><Metric label="Current level">{level}</Metric><Metric label="Design potential gained">+{((knowledge?.capacityBonusBps ?? modelResearchBonusBps(level)) / 100).toFixed(2)} points</Metric>
      <Metric label="Engineering efficiency">{((knowledge?.efficiencyBonusBps ?? modelResearchBonusBps(level) / 2) / 100).toFixed(2)}%</Metric>
      <Metric label="Future reliability target">{(9200 + (knowledge?.reliabilityBonusBps ?? 0)) / 100}%</Metric></Metrics>
  </div>;
  if (earned) return <section className="discovery-architecture" aria-label={`Architecture level ${earned.level}`}>
    <h3>Architecture level {earned.level}: {MODEL_RESEARCH_FOCUSES[earned.focus ?? 'balanced'].name}</h3>
    <p>{MODEL_RESEARCH_FOCUSES[earned.focus ?? 'balanced'].description}</p>
    <p>Counted from Week {earned.availableWeek} · {formatUnits(earned.completedWork)} research CUw · {formatWorkPoints(earned.completedStaff)} research points.</p>
    {summary}
  </section>;
  if (active) return <section className="discovery-architecture" aria-label={`Architecture level ${active.level}`}>
    <h3>Architecture level {active.level} · {active.status === 'complete' ? 'done, counts next week' : active.status === 'paused' ? 'paused' : 'in progress'}</h3>
    <p>Focus: <strong>{MODEL_RESEARCH_FOCUSES[active.focus ?? 'balanced'].name}</strong>. {MODEL_RESEARCH_FOCUSES[active.focus ?? 'balanced'].description}</p>
    {active.lastBottleneck && <p className="discovery-blocker" role="status">{active.lastBottleneck}</p>}
    <div className="discovery-progress">
      <label htmlFor={'architecture-compute-' + active.id}>Research compute · {formatUnits(active.completedWork)} / {formatUnits(active.requiredWork)} CUw</label>
      <progress id={'architecture-compute-' + active.id} max={active.requiredWork} value={active.completedWork} />
      <label htmlFor={'architecture-staff-' + active.id}>Research points · {formatWorkPoints(active.completedStaff)} / {formatWorkPoints(active.requiredStaff)}</label>
      <progress id={'architecture-staff-' + active.id} max={active.requiredStaff} value={active.completedStaff} />
    </div>
    {active.status !== 'complete' && <ActionControl game={game} payload={{ kind: 'set_model_research_paused', projectId: active.id, paused: active.status !== 'paused' }}
      label={active.status === 'paused' ? 'Resume architecture research' : 'Pause architecture research'} canAct={canAct} onQueue={onQueue} taskAction="architecture-research" compact />}
    {summary}
  </section>;
  return <section className="discovery-architecture" aria-label={`Architecture level ${quote.level}`}>
    <h3>Next: architecture level {quote.level}</h3>
    <p>{quote.unlock}. Choose where this level's gain goes.</p>
    <fieldset className="discovery-focus-choice"><legend>Focus for level {quote.level}</legend>
      <table className="discovery-focus-table"><thead><tr><th scope="col">Focus</th><th scope="col">Skill potential</th><th scope="col">Efficiency</th><th scope="col">Reliability</th></tr></thead>
        <tbody>{gains.map(row => <tr key={row.focus} data-selected={row.focus === focus || undefined}>
          <th scope="row"><label><input type="radio" name="architecture-focus" value={row.focus} checked={row.focus === focus} disabled={!canAct} onChange={() => setFocus(row.focus)} /> {row.name}</label></th>
          <td>+{row.potential.toFixed(2)}</td><td>+{row.efficiency.toFixed(2)}%</td><td>+{row.reliability.toFixed(2)}</td>
        </tr>)}</tbody></table>
      <p className="small-note">{MODEL_RESEARCH_FOCUSES[focus].description} The reliability target caps at 98.5%.</p>
    </fieldset>
    <Metrics><Metric label="One-time fee">{formatMoney(quote.feeCents)}</Metric><Metric label="Research compute">{formatUnits(quote.requiredWork)} CUw</Metric><Metric label="Research work">{formatWorkPoints(quote.requiredStaff)} points</Metric></Metrics>
    {gate && <p className="discovery-blocker" role="status">{gate}</p>}
    <ActionControl game={game} payload={{ kind: 'start_model_research', focus }} label={`Fund architecture level ${quote.level}`} canAct={canAct} onQueue={onQueue} taskAction="architecture-research" />
    {summary}
  </section>;
}
