import type { GameState } from '../contracts/types';
import type { DecisionClockPolicy, DecisionStop } from '../core/decision-clock';
import { decisionRunPreview, decisionProjects, runPolicy } from '../core/decision-clock';
import { Popover } from 'radix-ui';
import { SlidersHorizontal, X } from 'lucide-react';

export function DecisionClockControls({ game, policy, active, canAct, stop, summary = '', instant = false, onInstant, onStart, onChange }: {
  game: GameState; policy: DecisionClockPolicy; active: boolean; canAct: boolean; stop: DecisionStop | null;
  summary?: string; instant?: boolean; onInstant?: (value: boolean) => void;
  onStart: () => void; onChange: (policy: DecisionClockPolicy) => void;
}) {
  const jobs=policy.mode==='project'?decisionProjects(game):[];
  const label={quarter:'End of quarter',project:'Until complete',managed:'Managed operation',decision:'Next decision'}[policy.mode??'decision'];
  const actual=runPolicy(game,policy);
  const missing=policy.mode==='project'&&!jobs.some(p=>p.id===policy.projectId);
  return <div className="decision-clock-controls"  aria-label="Advance to a decision">
    <button type="button" className="decision-clock-start" disabled={!active && (!canAct||missing)} onClick={onStart}>{active ? 'Pause decision run' : label}</button>
    <span className="decision-clock-summary">{active ? 'Watching for your next decision' : missing ? 'Select a project in Run settings' : instant ? 'Instant mode · up to ' + actual.maxWeeks + ' weeks' : `Up to ${actual.maxWeeks} weeks · $${(actual.cashReserveCents / 100).toLocaleString()} reserve`}</span>
    <Popover.Root><Popover.Trigger asChild><button type="button" className="decision-clock-options" aria-label="Decision run settings"><SlidersHorizontal size={15} aria-hidden="true" />Run settings</button></Popover.Trigger><Popover.Portal><Popover.Content className="decision-clock-settings decision-clock-popover" align="end" sideOffset={8} collisionPadding={12} aria-label="Decision run settings">
      <div className="decision-clock-popover-heading"><h2>Decision run settings</h2><Popover.Close asChild><button type="button" aria-label="Close decision run settings"><X size={18} aria-hidden="true" /></button></Popover.Close></div>
      <label className="ceo-select">Run until<select value={policy.mode??'decision'} onChange={e=>onChange({...policy,mode:e.target.value as DecisionClockPolicy['mode']})}>
        <option value="decision">Next decision</option><option value="project">Until complete</option><option value="quarter">End of quarter</option><option value="managed">Managed operation</option></select></label>
      {policy.mode==='project'&&<label className="ceo-select">Project<select value={missing?'':policy.projectId} onChange={e=>onChange({...policy,projectId:e.target.value})}>
        <option value="">{jobs.length?'Choose a project':'No current projects'}</option>{jobs.map(j=><option key={j.id} value={j.id}>{j.title}</option>)}</select></label>}
      {policy.mode && policy.mode!=='decision' && <p>Routine outcomes go to Results. Cash, deadlines, incidents, service and delegated decisions still stop the run. Managed operation requires operating rules.</p>}
      {onInstant && <label className="decision-clock-rule"><input type="checkbox" checked={instant} disabled={active} onChange={event => onInstant(event.target.checked)} />Instant mode</label>}
      <p>{instant ? 'Resolve weeks without waiting for the game clock. All selected stops and weekly costs still apply.' : decisionRunPreview(game, actual)}</p>
      <div className="decision-clock-limits"><label>Keep cash reserve ($)<input type="number" min="0" max="1000000000" step="100" value={policy.cashReserveCents / 100} onChange={e => { const value = Number(e.target.value); if (Number.isFinite(value) && value >= 0 && value <= 1e9) onChange({ ...policy, cashReserveCents: Math.round(value * 100) }); }} /></label>
        <label>Maximum weeks<select disabled={policy.mode==='quarter'} value={actual.maxWeeks} onChange={e => onChange({ ...policy, maxWeeks: Number(e.target.value) })}>{policy.mode==='quarter'&&<option value={actual.maxWeeks}>{actual.maxWeeks} weeks</option>}{[4, 12, 24, 52].map(n => <option key={n} value={n}>{n} weeks</option>)}</select></label></div>
      {(!policy.mode||policy.mode==='decision') && ([['projects','Project work or a model slot needs review'],['research','Research becomes available'],['deadlines','A response or project deadline approaches'],['opportunities','A market or funding opportunity changes'],['service','Paid service falls below 95%'],['incidents','A public incident is reported']] as const).map(([key,label]) => <label className="decision-clock-rule" key={key}><input type="checkbox" checked={policy[key]} onChange={e => onChange({ ...policy, [key]: e.target.checked })} />{label}</label>)}
      {(!policy.mode||policy.mode==='decision')&&game.slices.world?.unlockedWeek != null && <label className="decision-clock-rule"><input type="checkbox" checked={policy.world} onChange={event => onChange({ ...policy, world: event.target.checked })} />A law, tender or containment change needs review</label>}
      <p className="small-note">The cash guard checks queued fees and current or scheduled higher weekly bills. Pending savings count after they apply; use Next week to apply reviewed cuts manually. Metered work and new installations can add costs. A blocked delegated plan or finished customer commission always pauses for review.</p>
    </Popover.Content></Popover.Portal></Popover.Root>
    {summary && <span className="decision-clock-summary" role="status">{summary}</span>}
    {stop && <a className="decision-clock-result" href={stop.target}>Review decision</a>}
  </div>;
}
