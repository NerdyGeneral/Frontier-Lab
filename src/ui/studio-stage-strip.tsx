'use client';

import { useId, useMemo, useState } from 'react';
import type { CSSProperties } from 'react';
import type { GameState } from '../contracts/types';
import type { DesignDomain, ModelDesignSpec } from '../contracts/model-design';
import { formatMoney, formatUnits } from '../core/math';
import { CHARACTER_STATS } from '../content/training-studio-character';
import { stageKind } from '../modules/studio-curriculum';
import { getDesignEditEffect, type DesignDifference, type StageForecast } from '../modules/training-insights';
import { DESIGN_SKILL_NAMES } from './model-design-insights';
import { describeDesignEdit } from './model-design-draft';

/* Training studio readouts (docs/MODEL_AND_AI_DESIGN.md sections 5.3, 8 and 14): the stage strip
 * and the list of recent edits with what each changed. Both follow the SkillBars conventions:
 * the shared 0-100 scale, one hue for size, colour for a change only beside its sign, every
 * number also as text, and a table alternative. */

const score = (bps: number) => (bps / 100).toLocaleString('en-US', { maximumFractionDigits: 2 });
const signed = (bps: number) => bps === 0 ? '0' : (bps > 0 ? '+' : '−') + score(Math.abs(bps));
const weeksText = (weeks: number | null) => weeks === null ? 'needs development compute' : `${weeks} ${weeks === 1 ? 'week' : 'weeks'}`;

/** One segment per stage, its width the stage's share of the budget. Choose a stage to see the
 * model a checkpoint at its end would hold. */
export function StudioStageStrip({ forecast, mode, prototype, estimated }: { forecast: StageForecast; mode: ModelDesignSpec['mode']; prototype?: boolean; estimated?: boolean }) {
  const id = useId();
  const [chosen, setChosen] = useState<number | null>(null);
  // The finished model is shown until a stage is chosen.
  const selected = chosen === null ? forecast.stages.length - 1 : Math.min(chosen, forecast.stages.length - 1), stage = forecast.stages[selected];
  const before = selected === 0 ? forecast.start : forecast.stages[selected - 1].after;
  const domains = forecast.domains.filter(domain => (stage.after.skills[domain] ?? 0) > 0 || (before.skills[domain] ?? 0) > 0);
  const rows = [...domains.map(domain => ({ id: domain, label: DESIGN_SKILL_NAMES[domain], currentBps: before.skills[domain] ?? 0, minBps: stage.after.skills[domain] ?? 0, maxBps: stage.after.skills[domain] ?? 0 })),
    { id: 'reliability', label: 'Reliability', currentBps: before.reliabilityBps, minBps: stage.after.reliabilityBps, maxBps: stage.after.reliabilityBps },
    { id: 'confident', label: 'Confident errors', lowerIsBetter: true, currentBps: before.behavior.confidentErrorBps, minBps: stage.after.behavior.confidentErrorBps, maxBps: stage.after.behavior.confidentErrorBps },
    { id: 'refusals', label: 'Unnecessary refusals', lowerIsBetter: true, currentBps: before.behavior.falseRefusalBps, minBps: stage.after.behavior.falseRefusalBps, maxBps: stage.after.behavior.falseRefusalBps },
    // Unsafe answers appear once a stage of the plan changes them (red-team).
    ...(forecast.stages.some(item => item.after.unsafeComplianceBps !== forecast.start.unsafeComplianceBps)
      ? [{ id: 'unsafe', label: 'Unsafe answers', lowerIsBetter: true, currentBps: before.unsafeComplianceBps, minBps: stage.after.unsafeComplianceBps, maxBps: stage.after.unsafeComplianceBps }] : [])];
  const learned = forecast.stages.length > 1;
  return <section className="studio-stage-strip" aria-labelledby={`${id}-title`}>
    <div className="studio-stage-strip-head"><h4 id={`${id}-title`}>Training stages{prototype && <> <span className="studio-tag">Prototype</span></>}</h4>
      <span>{learned ? `${forecast.stages.length} stages` : 'One stage'} · {formatUnits(forecast.stages.at(-1)!.endWork)} CUw</span></div>
    <div className="studio-stage-bar-row" aria-hidden="true">{forecast.stages.map((item, index) =>
      <span key={item.kind} style={{ '--stage-share': item.shareBps } as CSSProperties} data-selected={index === selected || undefined}>{index + 1}</span>)}</div>
    <ol className="studio-stage-segments" aria-label="Stages, in order, with their share of the budget">
      {forecast.stages.map((item, index) => <li key={item.kind}>
        <button type="button" aria-pressed={index === selected} onClick={() => setChosen(index)}
          aria-label={`${item.name}: ${item.shareBps / 100}% of the budget, ${formatUnits(item.endWork - item.startWork)} CUw, ${weeksText(item.weeksNow)}${item.checkpoint ? ', saves a model at its end' : ''}. Show the model after this stage.`}>
          <span className="studio-stage-index">{index + 1}</span>
          <strong>{item.name}</strong>
          <span>{item.shareBps / 100}% · {formatUnits(item.endWork - item.startWork)} CUw · {weeksText(item.weeksNow)}{item.checkpoint && index < forecast.stages.length - 1 ? ' · saves a checkpoint' : ''}</span>
        </button>
      </li>)}
    </ol>
    <div className="studio-stage-after">
      <h5 className="studio-stage-after-title">After {stage.name.toLowerCase()} · 0–100</h5>
      {estimated && <p className="model-design-help">Checkpoint estimates use the expected prototype effects. The forecast above shows how the finished scores can vary.</p>}
      <p className="model-design-help">{stage.kind === 'broad' ? `${mode === 'foundation' ? 'Broad' : 'Continued'} training builds every weighted skill.`
        : stage.kind === 'specialise' ? `Specialize pushes ${DESIGN_SKILL_NAMES[stage.focus ?? 'coding'].toLowerCase()} at ${stage.strengthBps / 100}% strength.`
          : stage.kind === 'red-team' ? 'Red-team attacks the model and teaches it from what breaks: fewer unsafe answers, a few more unnecessary refusals.'
            : stage.kind === 'replay' ? `Replay rehearses old skills at ${stage.strengthBps / 100}% strength, so the new focus wears them down less.`
              : stage.kind === 'align' ? 'Align finishes reliability, the top skill and the response style; it builds few new skills.'
                : stageKind(stage.kind)?.description} Setup fee share {formatMoney(stage.feeCents)}.</p>
      {stage.teacher && <p className="model-design-help">{stage.teacher.name} teaches {DESIGN_SKILL_NAMES[stage.teacher.domain].toLowerCase()} before this stage. It needs {formatUnits(stage.teacher.requiredWork)} serving CUw and {formatUnits(stage.teacher.residentMU)} MU.</p>}
      <div className="model-design-skill-table-scroll"><table className="model-design-skill-table">
        <caption className="visually-hidden">Scores before and after {stage.name}, on a 0–100 scale.</caption>
        <thead><tr><th scope="col">Measure</th><th scope="col">Before</th><th scope="col">After</th><th scope="col">Change</th></tr></thead>
        <tbody>{rows.map(row => <tr key={row.id} data-change={row.minBps === row.currentBps ? 'flat' : (row.minBps > row.currentBps) !== !!row.lowerIsBetter ? 'gain' : 'loss'}>
          <th scope="row">{row.label}{row.lowerIsBetter && <small> · lower is better</small>}</th><td>{score(row.currentBps)}</td><td><strong>{score(row.minBps)}</strong></td>
          <td className="model-design-skill-change">{row.minBps === row.currentBps ? 'No change' : signed(row.minBps - row.currentBps)}</td></tr>)}</tbody>
      </table></div>
    </div>
  </section>;
}

export interface DesignEdit { before: ModelDesignSpec; after: ModelDesignSpec }
function effectText(effect: DesignDifference, domains: readonly DesignDomain[]): { text: string; tone: 'gain' | 'loss' | 'flat' }[] {
  const items: { text: string; tone: 'gain' | 'loss' | 'flat' }[] = [];
  for (const domain of domains) { const delta = effect.deltaBps[domain] ?? 0; if (delta) items.push({ text: `${DESIGN_SKILL_NAMES[domain]} ${signed(delta)}`, tone: delta > 0 ? 'gain' : 'loss' }); }
  if (effect.reliabilityDelta) items.push({ text: `Reliability ${signed(effect.reliabilityDelta)}`, tone: effect.reliabilityDelta > 0 ? 'gain' : 'loss' });
  if (effect.confidentErrorDelta) items.push({ text: `Confident errors ${signed(effect.confidentErrorDelta)}`, tone: effect.confidentErrorDelta < 0 ? 'gain' : 'loss' });
  if (effect.falseRefusalDelta) items.push({ text: `Unnecessary refusals ${signed(effect.falseRefusalDelta)}`, tone: effect.falseRefusalDelta < 0 ? 'gain' : 'loss' });
  const characterChanges = CHARACTER_STATS.map(stat => ({ ...stat, delta: effect.characterDeltaBps?.[stat.id] ?? 0 }))
    .filter(stat => stat.delta).sort((a, b) => Math.abs(b.delta) - Math.abs(a.delta)).slice(0, 3);
  for (const stat of characterChanges) items.push({ text: `${stat.name} ${signed(stat.delta)}`, tone: 'flat' });
  if (effect.feeCentsDelta) items.push({ text: `Setup fee ${effect.feeCentsDelta > 0 ? '+' : '−'}${formatMoney(Math.abs(effect.feeCentsDelta))}`, tone: effect.feeCentsDelta < 0 ? 'gain' : 'loss' });
  if (effect.trainingMemoryDelta) items.push({ text: `Training memory ${effect.trainingMemoryDelta > 0 ? '+' : '−'}${formatUnits(Math.abs(effect.trainingMemoryDelta))} MU`, tone: effect.trainingMemoryDelta < 0 ? 'gain' : 'loss' });
  if (effect.residentMUDelta) items.push({ text: `Model memory ${effect.residentMUDelta > 0 ? '+' : '−'}${formatUnits(Math.abs(effect.residentMUDelta))} MU`, tone: effect.residentMUDelta < 0 ? 'gain' : 'loss' });
  if (effect.teacherWorkDelta) items.push({ text: `Teacher work ${effect.teacherWorkDelta > 0 ? '+' : '−'}${formatUnits(Math.abs(effect.teacherWorkDelta))} serving CUw`, tone: effect.teacherWorkDelta < 0 ? 'gain' : 'loss' });
  if (effect.responseTimeDelta) items.push({ text: `Response time ${effect.responseTimeDelta > 0 ? '+' : '−'}${Math.abs(effect.responseTimeDelta) / 100}%`, tone: effect.responseTimeDelta < 0 ? 'gain' : 'loss' });
  if (Math.abs(effect.servingCUwPer1000Delta) >= 0.0001) items.push({ text: `Serving ${effect.servingCUwPer1000Delta > 0 ? '+' : '−'}${Math.abs(effect.servingCUwPer1000Delta).toLocaleString('en-US', { maximumFractionDigits: 4 })} CUw per 1,000 requests`, tone: effect.servingCUwPer1000Delta < 0 ? 'gain' : 'loss' });
  return items;
}

/** The last edits to this draft and what each one changed, newest first. */
export function WhatChanged({ game, baseModelId, packetIds, edits, domains }: { game: GameState; baseModelId: string; packetIds: readonly string[]; edits: readonly DesignEdit[]; domains: readonly DesignDomain[] }) {
  const id = useId();
  const recent = useMemo(() => edits.slice(-5).reverse().map(edit => ({ labels: describeDesignEdit(edit.before, edit.after, modelId => game.slices.models.versions[modelId]?.name),
    effect: getDesignEditEffect(game, game.playerCompanyId, baseModelId, packetIds, edit.before, edit.after) })), [game, baseModelId, packetIds, edits]);
  const scaleNote = 'Skill and reliability changes are points on the 0–100 scale; confident errors and refusals are percentage points.';
  // The newest edit is in view; the four before it fold into one row.
  const row = (edit: typeof recent[number], index: number) => {
    const items = edit.effect ? effectText(edit.effect, domains) : [];
    return <li key={index}><strong>{edit.labels.join('; ')}</strong>
      {edit.effect ? items.length ? <span>{items.map((item, position) => <span key={position} data-change={item.tone}>{item.text}</span>)}</span>
        : <span><span data-change="flat">No change to the forecast</span></span> : <span><span data-change="flat">Complete the design to see its effect</span></span>}</li>;
  };
  return <section className="studio-what-changed" aria-labelledby={`${id}-title`}>
    <h4 id={`${id}-title`} title={scaleNote}>What changed</h4>
    {recent.length ? <>
      <ol className="studio-edit-list" title={scaleNote}>{row(recent[0], 0)}</ol>
      {recent.length > 1 && <details className="studio-edit-earlier"><summary>{recent.length - 1} earlier {recent.length === 2 ? 'change' : 'changes'}</summary>
        <ol className="studio-edit-list">{recent.slice(1).map((edit, index) => row(edit, index + 1))}</ol></details>}
    </> : <p className="model-design-help">Your next five edits will appear here, each with what it changed in the finished model and its costs.</p>}
    <p className="model-design-help studio-edit-scale-note">{scaleNote}</p>
  </section>;
}
