'use client';

import { useState } from 'react';
import { ArrowUpRight, CheckCircle2, Circle } from 'lucide-react';
import type { GameState } from '../contracts/types';
import { getCompanyJourney, getEraJourney, getIndustryJourney, getWorldJourney } from '../core/studio-journey';
import type { StudioIntent } from '../core/studio-tasks';

export function CompanyGuide({ game, visible, fleetOpen, disabled, onOpen }: {
  game: GameState;
  visible: boolean;
  fleetOpen: boolean;
  disabled: boolean;
  onOpen: (intent: StudioIntent) => void;
}) {
  const [chapter, setChapter] = useState<'company' | 'eras' | 'industry' | 'world'>('company');
  const [fleetVisited, setFleetVisited] = useState(fleetOpen);
  if (fleetOpen && !fleetVisited) setFleetVisited(true);
  if (!visible) return null;
  const eraSteps = getEraJourney(game);
  const industrySteps = getIndustryJourney(game);
  const worldSteps = getWorldJourney(game);
  const current = chapter === 'world' && worldSteps.length ? 'world' : chapter === 'eras' && eraSteps.length ? 'eras' : chapter === 'industry' && industrySteps.length ? 'industry' : 'company';
  const steps = current === 'world' ? worldSteps : current === 'industry' ? industrySteps : current === 'eras' ? eraSteps : getCompanyJourney(game, fleetVisited || fleetOpen);
  const title = { company: 'The Company', eras: 'Research eras', industry: 'Act III · Industry', world: 'Act IV · Governance' }[current];
  if (steps.length === 0) return null;
  const complete = steps.filter(step => step.complete).length;
  return <section className="studio-weekly-work company-guide" aria-label={title}>
    <header><h2>{title}</h2><span className="company-guide-progress">{complete} of {steps.length} steps complete</span></header>
    {(eraSteps.length > 0 || industrySteps.length > 0 || worldSteps.length > 0) && <div className="company-chapter-switch" role="group" aria-label="Guided chapters">
      <button type="button" aria-pressed={current === 'company'} onClick={() => setChapter('company')}>Company operations</button>
      {eraSteps.length > 0 && <button type="button" aria-pressed={current === 'eras'} onClick={() => setChapter('eras')}>Research eras</button>}
      {industrySteps.length > 0 && <button type="button" aria-pressed={current === 'industry'} onClick={() => setChapter('industry')}>Act III · Industry</button>}
      {worldSteps.length > 0 && <button type="button" aria-pressed={current === 'world'} onClick={() => setChapter('world')}>Act IV · Governance</button>}
    </div>}
    <ol>
      {steps.map(step => <li key={step.id}>
        <button type="button" className="company-guide-step" disabled={disabled} onClick={() => onOpen(step.target)}>
          {step.complete ? <CheckCircle2 size={17} aria-label="Complete" /> : <Circle size={17} aria-hidden="true" />}
          <span><strong>{step.title}</strong><small>{step.detail}</small></span>
          <ArrowUpRight size={15} aria-hidden="true" />
        </button>
      </li>)}
    </ol>
  </section>;
}
