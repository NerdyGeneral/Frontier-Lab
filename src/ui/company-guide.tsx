'use client';

import { useState } from 'react';
import { ArrowUpRight, CheckCircle2, Circle } from 'lucide-react';
import type { GameState } from '../contracts/types';
import { getCompanyJourney } from '../core/studio-journey';
import type { StudioIntent } from '../core/studio-tasks';

export function CompanyGuide({ game, visible, fleetOpen, disabled, onOpen }: {
  game: GameState;
  visible: boolean;
  fleetOpen: boolean;
  disabled: boolean;
  onOpen: (intent: StudioIntent) => void;
}) {
  const [fleetVisited, setFleetVisited] = useState(fleetOpen);
  if (fleetOpen && !fleetVisited) setFleetVisited(true);
  if (!visible) return null;
  const steps = getCompanyJourney(game, fleetVisited || fleetOpen);
  if (steps.length === 0) return null;
  const complete = steps.filter(step => step.complete).length;
  return <section className="studio-weekly-work company-guide" aria-label="The Company">
    <header><h2>The Company</h2><span>{complete} of {steps.length} steps complete</span></header>
    <ol>
      {steps.map(step => <li key={step.id}>
        <button type="button" disabled={disabled} onClick={() => onOpen(step.target)}>
          {step.complete ? <CheckCircle2 size={17} aria-label="Complete" /> : <Circle size={17} aria-hidden="true" />}
          <span><strong>{step.title}</strong><small>{step.detail}</small></span>
          <ArrowUpRight size={15} aria-hidden="true" />
        </button>
      </li>)}
    </ol>
  </section>;
}
