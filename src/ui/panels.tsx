'use client';

import { useRef, useState } from 'react';
import { AiStaffPanel } from './ai-staff-panel';
import type { CommandPayload, GameState, GameView } from '../contracts/types';
import { Section } from './components';
import { ScreenTabs, screenPanel, useScreenTab } from './screen-tabs';
import { useTabForHashLinks } from './screen-tab-links';
import { useStudioFleetSelection, useStudioStaffingSelection } from './studio-interaction-context';
import { applyStudioStaffingSelection, createStaffingDraft, StudioStaffingForm } from './studio-staffing';

export interface PanelProps {
  game: GameState; view: GameView; canAct: boolean; onQueue: (payload: CommandPayload, review?: import('../contracts/offer-results').OfferExpectation) => void;
}

export { CompanyFinanceWorkspace as BusinessPanel } from './finance-workspace';

/** The tabs of Operations → Team. Each opens the part with the same id. */
export const TEAM_TABS = [{ id: 'people', label: 'People' }, { id: 'ai-staff', label: 'AI staff' }] as const;
export type TeamTab = (typeof TEAM_TABS)[number]['id'];

/** The tab a link into Team opens: AI staff for a link to one of its roles, People for a hiring or
 * assignment request. Both kinds of link are numbered in the order they were followed; the newer one wins. */
export function teamTabFor(staffingRequest: number | null, aiStaffRequest: number | null): TeamTab {
  return aiStaffRequest !== null && (staffingRequest === null || aiStaffRequest > staffingRequest) ? 'ai-staff' : 'people';
}

/** Operations → Team: one row of tabs. People hires staff and shows what the team produces;
 * AI staff compares each role a model can fill with hiring and assigns the model. */
export function PeoplePanel({ game, view, canAct, onQueue }: PanelProps) {
  const selection = useStudioStaffingSelection();
  const fleetSelection = useStudioFleetSelection();
  const rootRef = useRef<HTMLDivElement>(null);
  const [staffing, setStaffing] = useState(createStaffingDraft);
  const [consumedSelection, setConsumedSelection] = useState<number | null>(null);
  if (selection && consumedSelection !== selection.intentId) {
    setConsumedSelection(selection.intentId);
    setStaffing(current => applyStudioStaffingSelection(current, selection));
  }
  // "Hire staff", "Team output" and a staffing link open People; a link to an AI staff role opens AI staff.
  const staffingRequest = selection?.intentId ?? null, aiStaffRequest = fleetSelection?.kind === 'slot-application' ? fleetSelection.intentId : null;
  const [tab, setTab] = useScreenTab<TeamTab>(teamTabFor(staffingRequest, aiStaffRequest), staffingRequest + ':' + aiStaffRequest);
  useTabForHashLinks(rootRef, id => TEAM_TABS.find(item => item.id === id)?.id ?? null, setTab);
  return <Section title="Team" id="team" className="team-screen">
    <div className="team-parts" ref={rootRef}>
      <ScreenTabs label="Team" tabs={TEAM_TABS} value={tab} onChange={setTab} panelId={id => id} />
      <section className="team-part" {...screenPanel('people', tab === 'people')} tabIndex={-1}>
        <h3 className="visually-hidden">People</h3>
        <StudioStaffingForm game={game} view={view} canAct={canAct} onQueue={onQueue} draft={staffing} onChange={setStaffing} />
      </section>
      <AiStaffPanel game={game} canAct={canAct} onQueue={onQueue} active={tab === 'ai-staff'} />
    </div>
  </Section>;
}

export { DataPanel, LabPanel, ResearchPanel } from './lab-panels';

export { MarketPanel } from './product-panels';
