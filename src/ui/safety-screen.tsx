'use client';

import { useEffect, useRef } from 'react';
import { afterNavigation } from './scroll-after-navigation';
import type { StudioSectionScreenProps } from './studio-section-screens';
import { useStudioWorldSelection } from './studio-interaction-context';
import { SAFETY_PARTS, SafetyParts, safetyFocusFor, type SafetyPart } from './world-containment-panel';
import { ScreenTabs, screenPanel, useScreenTab } from './screen-tabs';
import { CrisisResponse, crisisActive } from './world-crisis';

/** World → Safety: containment and crisis response as one row of tabs. While a crisis is active its tab
 * leads and is the one open; otherwise the page opens on the threat and the crisis tab sits at the end. */
export function SafetyScreen({ game, canAct, onQueue, requestedPanel, requestId }: StudioSectionScreenProps) {
  const intent = useStudioWorldSelection();
  const rootRef = useRef<HTMLDivElement>(null);
  const focus = safetyFocusFor(intent?.kind === 'world-safety' ? intent : null, requestedPanel);
  const unlocked = game.slices.world.unlockedWeek !== null;
  const active = crisisActive(game);
  const recordId = focus.recordId;

  // Plain navigation keeps the shell's scroll to the top (the crisis while one is active); a link opens its part or record.
  const explicit = intent?.kind === 'world-safety' || requestedPanel === 'world-crisis';
  useEffect(() => {
    if (!explicit) return;
    return afterNavigation(() => {
      const root = rootRef.current;
      const record = recordId ? root?.querySelector<HTMLElement>(`[id="safety-${focus.part === 'models' ? 'model' : focus.part === 'factions' ? 'faction' : 'defence'}-${recordId}"]`) : null;
      const target = record ?? root?.querySelector<HTMLElement>('#safety-' + focus.part);
      target?.scrollIntoView({ block: 'start', behavior: 'auto' });
      target?.focus({ preventScroll: true });
    });
  }, [explicit, focus.part, recordId, requestId, intent]);

  const order: SafetyPart[] = active ? ['crisis', ...SAFETY_PARTS.map(([id]) => id)] : [...SAFETY_PARTS.map(([id]) => id), 'crisis'];
  // Plain navigation opens the first tab (the crisis while one is active); a link opens its part.
  const [tab, setTab] = useScreenTab<SafetyPart>(explicit ? focus.part : order[0], `${requestId}:${intent?.intentId ?? ''}:${explicit ? focus.part : ''}:${active}`);
  const crisis = <section className="safety-part safety-crisis world-crisis" {...screenPanel('safety-crisis', tab === 'crisis')} tabIndex={-1} data-active={active || undefined}>
    <h3 id="safety-crisis-title" className="visually-hidden">{active ? 'Crisis response' : 'Crisis response · no active crisis'}</h3>
    <CrisisResponse game={game} />
  </section>;
  const labels: Record<SafetyPart, string> = { ...Object.fromEntries(SAFETY_PARTS) as Record<Exclude<SafetyPart, 'crisis'>, string>, crisis: active ? 'Crisis response' : 'Crisis' };

  return <div className="safety-screen world-workspace" ref={rootRef}>
    <header className="reputation-heading visually-hidden"><h2>Safety</h2></header>
    {unlocked && <ScreenTabs label="Safety" value={tab} onChange={setTab} panelId={id => 'safety-' + id} tabs={order.map(id => ({ id, label: labels[id] }))} />}
    <SafetyParts game={game} canAct={canAct} onQueue={onQueue} prefix="safety" focus={focus} focusKey={intent?.intentId ?? null} crisis={active ? crisis : null} showLockRule={false} activePart={tab} />
    {unlocked && !active && crisis}
  </div>;
}
