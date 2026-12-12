import type { GameState } from '../contracts/types';
import type { DecisionClockPolicy, DecisionStop } from '../core/decision-clock';
import { decisionRunPreview } from '../core/decision-clock';
import { Popover } from 'radix-ui';
import { SlidersHorizontal, X } from 'lucide-react';

export function DecisionClockControls({ game, policy, active, canAct, stop, summary = '', instant = false, onInstant, onStart, onChange }: {
  game: GameState; policy: DecisionClockPolicy; active: boolean; canAct: boolean; stop: DecisionStop | null;
  summary?: string; instant?: boolean; onInstant?: (value: boolean) => void;
  onStart: () => void; onChange: (policy: DecisionClockPolicy) => void;
}) {
  return <div className="decision-clock-controls" aria-label="Advance to a decision">
    <button type="button" className="decision-clock-start" disabled={!active && !canAct} onClick={onStart}>{active ? 'Pause decision run' : 'Next decision'}</button>
    <span className="decision-clock-summary">{active ? 'Watching for your next decision' : instant ? 'Instant mode · up to ' + policy.maxWeeks + ' weeks' : `Up to ${policy.maxWeeks} weeks · $${(policy.cashReserveCents / 100).toLocaleString()} reserve`}</span>
    <Popover.Root><Popover.Trigger asChild><button type="button" className="decision-clock-options" aria-label="Decision run settings"><SlidersHorizontal size={15} aria-hidden="true" />Run settings</button></Popover.Trigger><Popover.Portal><Popover.Content className="decision-clock-settings decision-clock-popover" align="end" sideOffset={8} collisionPadding={12} aria-label="Decision run settings">
      <div className="decision-clock-popover-heading"><h2>Decision run settings</h2><Popover.Close asChild><button type="button" aria-label="Close decision run settings"><X size={18} aria-hidden="true" /></button></Popover.Close></div>
      {onInstant && <label className="decision-clock-rule"><input type="checkbox" checked={instant} disabled={active} onChange={event => onInstant(event.target.checked)} />Instant mode</label>}
      <p>{instant ? 'Resolve weeks without waiting for the game clock. All selected stops and weekly costs still apply.' : decisionRunPreview(game, policy)}</p>
      <div className="decision-clock-limits"><label>Keep cash reserve ($)<input type="number" min="0" max="1000000000" step="100" value={policy.cashReserveCents / 100} onChange={e => { const value = Number(e.target.value); if (Number.isFinite(value) && value >= 0 && value <= 1e9) onChange({ ...policy, cashReserveCents: Math.round(value * 100) }); }} /></label>
        <label>Maximum weeks<select value={policy.maxWeeks} onChange={e => onChange({ ...policy, maxWeeks: Number(e.target.value) })}>{[4, 12, 24, 52].map(n => <option key={n} value={n}>{n} weeks</option>)}</select></label></div>
      {([['projects','Project work or a model slot needs review'],['research','Research becomes available'],['deadlines','A response or project deadline approaches'],['opportunities','A market or funding opportunity changes'],['service','Paid service falls below 95%'],['incidents','A public incident is reported']] as const).map(([key,label]) => <label className="decision-clock-rule" key={key}><input type="checkbox" checked={policy[key]} onChange={e => onChange({ ...policy, [key]: e.target.checked })} />{label}</label>)}
      {game.slices.world?.unlockedWeek != null && <label className="decision-clock-rule"><input type="checkbox" checked={policy.world} onChange={event => onChange({ ...policy, world: event.target.checked })} />A law, tender or containment change needs review</label>}
      <p className="small-note">The cash guard checks queued fees and current or scheduled higher weekly bills. Pending savings count after they apply; use Next week to apply reviewed cuts manually. Metered work and new installations can add costs. A blocked delegated plan or finished customer commission always pauses for review.</p>
    </Popover.Content></Popover.Portal></Popover.Root>
    {summary && <span className="decision-clock-summary" role="status">{summary}</span>}
    {stop && <a className="decision-clock-result" href={stop.target}>Review decision</a>}
  </div>;
}
