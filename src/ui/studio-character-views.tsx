'use client';

import { useId, useState } from 'react';
import { CHARACTER_STATS, PROFILE_TERMS } from '../content/training-studio-character';
import type { CharacterProfile } from '../contracts/studio-character';
import { ScoreBars, SkillViewSwitch, type ScoreBarRow } from './model-development-charts';

const score = (bps: number) => (bps / 100).toLocaleString('en-US', { maximumFractionDigits: 2 });

export function CharacterScores({ forecast, rangeBps, measured, heading, prototype, prototypeRange }: {
  forecast: CharacterProfile; rangeBps?: number | null; measured?: CharacterProfile | null; heading: string; prototype?: boolean;
  prototypeRange?: { minimum: CharacterProfile; maximum: CharacterProfile };
}) {
  const id = useId();
  const [display, setDisplay] = useState<'bars' | 'table'>('bars');
  const rows = CHARACTER_STATS.map(stat => {
    const middle = forecast[stat.id];
    const low = Math.max(0, (prototypeRange?.minimum[stat.id] ?? middle) - (rangeBps ?? 0));
    const high = Math.min(PROFILE_TERMS.ceilingBps, (prototypeRange?.maximum[stat.id] ?? middle) + (rangeBps ?? 0));
    return { ...stat, middle, low, high, estimate: low === high ? score(middle) : `${score(low)}–${score(high)}`, audit: measured?.[stat.id] };
  });
  const bars: ScoreBarRow[] = rows.map(row => ({ id: row.id, label: row.name, note: measured && !row.measured ? 'Derived from audit' : undefined,
    valueBps: row.audit ?? row.low, reachBps: row.audit === undefined ? row.high : undefined, markBps: row.audit === undefined ? undefined : row.middle,
    title: `${row.name}, forecast ${row.estimate}${row.audit !== undefined ? `, ${row.measured ? 'audited' : 'derived from audit'} ${score(row.audit)}` : ''}. ${row.todayEffect}`,
    values: row.audit === undefined ? <strong>{row.estimate}</strong> : <><span className="visually-hidden">Forecast </span>{row.estimate}<span className="mdc-score-arrow" aria-hidden="true">→</span><span className="visually-hidden">{row.measured ? 'audited' : 'derived from audit'} </span><strong>{score(row.audit)}</strong></>,
  }));
  return <section className="tiv-view studio-character-scores" aria-labelledby={`${id}-heading`}>
    <div className="model-design-skill-display"><h4 id={`${id}-heading`}>{heading} · 0–100{prototype && <> <span className="studio-tag">Prototype</span></>}</h4><SkillViewSwitch value={display} onChange={setDisplay} /></div>
    <div hidden={display !== 'bars'}><ScoreBars rows={bars} label={`${heading}, on a 0–100 scale`} legend={measured ? { value: 'Audit', mark: 'Forecast' } : { value: 'Forecast', reach: 'Possible range' }} /></div>
    <div className="model-design-skill-table-scroll" hidden={display !== 'table'}><table className="model-design-skill-table">
      <caption className="visually-hidden">{heading}, on a 0–100 scale.</caption>
      <thead><tr><th scope="col">Measure</th><th scope="col">Forecast</th>{measured && <th scope="col">Audit</th>}</tr></thead>
      <tbody>{rows.map(row => <tr key={row.id}><th scope="row">{row.name}{measured && !row.measured && <small> · derived</small>}</th><td>{row.estimate}</td>{measured && <td>{score(measured[row.id])}</td>}</tr>)}</tbody>
    </table></div>
    <p className="model-design-help">{measured ? 'The audit measures the first five scores and uses them to derive the other four.' : 'Buyers use measured alignment and robustness from a paid Character audit to decide whether this version qualifies for conduct premiums or assurance terms.'} Opacity affects how wide the forecast is and how likely a probe is to find a quirk.</p>
    <p className="model-design-help">Corrigibility affects overreach on bounded agent jobs. Autonomy affects the staff time needed for approval.</p>
  </section>;
}
