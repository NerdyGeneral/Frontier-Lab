'use client';

import { useEffect, useRef } from 'react';
import { afterNavigation } from './scroll-after-navigation';
import type { StudioSectionScreenProps } from './studio-section-screens';
import { useStudioWorldSelection } from './studio-interaction-context';
import { SAFETY_PARTS, SafetyParts, safetyFocusFor } from './world-containment-panel';
import { CrisisResponse, crisisActive } from './world-crisis';

/** World → Safety: containment and crisis response as one page. While a crisis is active its controls lead
 * the page; otherwise the page opens on the threat and the crisis part sits at the end. */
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

  const jump = (id: string) => {
    const target = rootRef.current?.querySelector<HTMLElement>('#safety-' + id);
    target?.scrollIntoView({ block: 'start', behavior: 'smooth' });
    target?.focus({ preventScroll: true });
  };
  const crisis = <section className="safety-part safety-crisis world-crisis" id="safety-crisis" tabIndex={-1} aria-labelledby="safety-crisis-title" data-active={active || undefined}>
    <h3 id="safety-crisis-title">{active ? 'Crisis response' : 'Crisis response · no active crisis'}</h3>
    <CrisisResponse game={game} />
  </section>;
  const parts = active ? [['crisis', 'Crisis'] as const, ...SAFETY_PARTS] : [...SAFETY_PARTS, ['crisis', 'Crisis'] as const];

  return <div className="safety-screen world-workspace" ref={rootRef}>
    <header className="reputation-heading"><h2>Safety</h2>
      {unlocked && <nav aria-label="Safety on this page" className="finance-jump">
        {parts.map(([id, title]) => <button type="button" key={id} onClick={() => jump(id)}>{title}</button>)}
      </nav>}
    </header>
    <SafetyParts game={game} canAct={canAct} onQueue={onQueue} prefix="safety" focus={focus} focusKey={intent?.intentId ?? null} crisis={active ? crisis : null} showLockRule={false} />
    {unlocked && !active && crisis}
  </div>;
}
