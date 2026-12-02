'use client';

import { useId, useMemo, useState } from 'react';
import type { GameState } from '../contracts/types';
import { getAISystemMetrics } from '../modules/ai-systems';
import { getAISystemForecastModel } from '../modules/model-design';
import { formatMoney, formatUnits } from '../core/math';
import { SkillBars, SkillViewSwitch } from './model-development-charts';
import { DESIGN_SKILL_NAMES, forecastSkill, getDesignCandidateForecast, humanizeDesignRequirement, type ModelDesignCandidate } from './model-design-insights';

const score = (value: number) => (value / 100).toLocaleString('en-US', { maximumFractionDigits: 1 });
const signed = (value: number, format: (value: number) => string) => value === 0 ? 'No change' : (value > 0 ? '+' : '−') + format(Math.abs(value));

export function ModelDesignComparison({ game, saved, current, canAct, onRestore, onClear }: {
  game: GameState; saved: ModelDesignCandidate; current: ModelDesignCandidate; canAct: boolean;
  onRestore: () => void; onClear: () => void;
}) {
  const id = useId(), [view, setView] = useState('skills'), [display, setDisplay] = useState<'bars' | 'table'>('bars');
  const pinned = useMemo(() => getDesignCandidateForecast(game, saved), [game, saved]);
  const edited = useMemo(() => getDesignCandidateForecast(game, current), [game, current]);
  const sameInputs = saved.baseModelId === current.baseModelId && [...saved.packetIds].sort().join('|') === [...current.packetIds].sort().join('|');
  const ready = !!pinned.preview && !!edited.preview && pinned.hasPrepared && edited.hasPrepared;
  const sameFamily = saved.spec.family === current.spec.family;
  const operating = (candidate: ModelDesignCandidate, forecast: typeof pinned) => getAISystemMetrics(getAISystemForecastModel(candidate.spec, forecast.design,
    forecast.preview && forecast.hasPrepared ? { capabilityBps: forecast.preview.capabilityRange.minimum, advancedCapabilities: forecast.preview.advancedCapabilityRange?.minimum, reliabilityBps: forecast.preview.reliabilityRange.minimum } : undefined));
  const savedSystem = operating(saved, pinned), currentSystem = operating(current, edited);
  const skills = (Object.keys(DESIGN_SKILL_NAMES) as (keyof typeof DESIGN_SKILL_NAMES)[]).map(domain => ({
    id: domain, name: DESIGN_SKILL_NAMES[domain], saved: ready ? forecastSkill(pinned.preview!, domain) : null,
    current: ready ? forecastSkill(edited.preview!, domain) : null, lower: false, format: score,
  }));
  const rows = [...skills,
    { id: 'memory', name: 'Deployed memory', saved: pinned.design.residentMU, current: edited.design.residentMU, lower: true, format: (n: number) => formatUnits(n) + ' MU' },
    { id: 'workspace', name: 'Training memory', saved: pinned.design.requiredMemory, current: edited.design.requiredMemory, lower: true, format: (n: number) => formatUnits(n) + ' MU' },
    { id: 'serving', name: 'Serving multiplier', saved: pinned.design.servingWorkBps, current: edited.design.servingWorkBps, lower: true, format: (n: number) => (n / 10000).toFixed(2) + '×' },
    { id: 'request-cost', name: 'Serving / 1,000 standard requests', saved: savedSystem.servingCUwPer1000, current: currentSystem.servingCUwPer1000, lower: true, format: (n: number) => n.toLocaleString('en-US', { maximumFractionDigits: 4 }) + ' CUw' },
    { id: 'session-memory', name: 'Memory per account', saved: savedSystem.sessionMemoryMU, current: currentSystem.sessionMemoryMU, lower: true, format: (n: number) => formatUnits(n) + ' MU' },
    { id: 'retention', name: 'Case retention', saved: ready ? savedSystem.retentionBps : null, current: ready ? currentSystem.retentionBps : null, lower: false, format: (n: number) => score(n) + '%' },
    { id: 'verified', name: 'Verified completion', saved: ready ? savedSystem.verifiedCompletionBps : null, current: ready ? currentSystem.verifiedCompletionBps : null, lower: false, format: (n: number) => score(n) + '%' },
    { id: 'latency', name: 'Relative latency', saved: savedSystem.latencyBps, current: currentSystem.latencyBps, lower: true, format: (n: number) => (n / 10000).toFixed(2) + '×' },
    { id: 'work', name: 'Training work', saved: pinned.design.workCUw, current: edited.design.workCUw, lower: true, format: (n: number) => formatUnits(n) + ' CUw' },
    { id: 'fee', name: 'Setup fee', saved: pinned.design.feeCents, current: edited.design.feeCents, lower: true, format: formatMoney },
  ];
  const changed = rows.filter(row => (row.id !== 'serving' || sameFamily) && row.saved !== null && row.current !== null && row.saved !== row.current).length;
  const views = [
    { id: 'skills', label: 'Skills', rows: rows.filter(row => skills.some(skill => skill.id === row.id)) },
    { id: 'resources', label: 'Training & memory', rows: rows.filter(row => ['memory', 'workspace', 'work', 'fee'].includes(row.id)) },
    { id: 'system', label: 'Operating performance', rows: rows.filter(row => ['serving', 'request-cost', 'session-memory', 'retention', 'verified', 'latency'].includes(row.id)) },
  ];
  return <section className="model-design-comparison" aria-label="Saved design comparison">
    <header className="model-design-comparison-heading"><h4>Compare with {saved.spec.name || 'saved candidate'}</h4><strong>{!ready ? 'Skills need prepared data' : changed ? `${changed} outcomes change` : 'Same forecast'}</strong></header>
    <div className="model-design-comparison-body">
      <div className="model-design-comparison-toolbar"><label htmlFor={id + '-view'}>Compare<select id={id + '-view'} value={view} onChange={event => setView(event.target.value)}>{views.map(item => <option key={item.id} value={item.id}>{item.label}</option>)}</select></label>
        <div className="model-design-comparison-actions"><button type="button" onClick={onRestore} disabled={!canAct || !sameInputs}>Restore saved settings</button><button type="button" onClick={onClear}>Clear comparison</button></div>
      </div>
      <p>Current lab conditions, with each candidate’s original starting model and datasets.</p>
      {views.map(item => <div className="model-design-comparison-page table-scroll" key={item.id} hidden={view !== item.id}>
        {item.id === 'skills' && ready && <><div className="model-design-skill-display"><span>Skills · 0–100</span><SkillViewSwitch value={display} onChange={setDisplay} /></div>
          <div hidden={display !== 'bars'}><SkillBars baselineLabel="Saved" resultLabel="Current" label="Saved candidate and current design skills, on a 0–100 scale"
            rows={skills.map(skill => ({ id: skill.id, label: skill.name, currentBps: skill.saved ?? 0, minBps: skill.current ?? 0, maxBps: skill.current ?? 0 }))} /></div></>}
        <table hidden={item.id === 'skills' && ready && display !== 'table'}><caption className="visually-hidden">{item.label} · saved candidate and current design</caption><thead><tr><th scope="col">Measure</th><th scope="col">Saved</th><th scope="col">Current</th><th scope="col">Change</th></tr></thead><tbody>{item.rows.map(row => {
          const differentReference = row.id === 'serving' && !sameFamily;
          const delta = differentReference || row.saved === null || row.current === null ? null : row.current - row.saved;
          return <tr key={row.id} data-change={delta === null || delta === 0 ? 'flat' : (delta > 0) !== row.lower ? 'gain' : 'loss'}>
            <th scope="row">{row.name}{row.lower && <small>{row.id === 'serving' ? 'Relative to each family’s reference' : 'Lower uses fewer resources'}</small>}</th>
            <td>{row.saved === null ? '—' : row.format(row.saved)}</td><td>{row.current === null ? '—' : row.format(row.current)}</td>
            <td>{differentReference ? 'Different family references' : delta === null ? 'Choose prepared data' : signed(delta, row.format)}</td>
          </tr>;
        })}</tbody></table>
      </div>)}
      {(pinned.reason || edited.reason) && <p className="model-design-comparison-note">{pinned.reason && <>Saved candidate: {humanizeDesignRequirement(pinned.reason.message)} </>}{edited.reason && <>Current design: {humanizeDesignRequirement(edited.reason.message)}</>}</p>}
      {!sameInputs && <p>Choose the saved starting model and datasets again to restore all of its settings. Comparing remains available.</p>}
    </div>
  </section>;
}
