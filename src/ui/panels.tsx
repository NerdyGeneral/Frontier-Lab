'use client';

import { useState } from 'react';
import { AiStaffPanel } from './ai-staff-panel';
import type { CommandPayload, GameState, GameView } from '../contracts/types';
import { Section } from './components';
import { useStudioStaffingSelection } from './studio-interaction-context';
import { applyStudioStaffingSelection, createStaffingDraft, StudioStaffingForm } from './studio-staffing';

export interface PanelProps {
  game: GameState; view: GameView; canAct: boolean; onQueue: (payload: CommandPayload) => void;
}

export { CompanyFinanceWorkspace as BusinessPanel } from './finance-workspace';

export function PeoplePanel({ game, view, canAct, onQueue }: PanelProps) {
  const selection = useStudioStaffingSelection();
  const [staffing, setStaffing] = useState(createStaffingDraft);
  const [consumedSelection, setConsumedSelection] = useState<number | null>(null);
  if (selection && consumedSelection !== selection.intentId) {
    setConsumedSelection(selection.intentId);
    setStaffing(current => applyStudioStaffingSelection(current, selection));
  }
  return <><Section title="People" id="people"><StudioStaffingForm game={game} view={view} canAct={canAct} onQueue={onQueue} draft={staffing} onChange={setStaffing} /></Section>
    <AiStaffPanel game={game} canAct={canAct} onQueue={onQueue} /></>;
}

export { DataPanel, LabPanel, ModelsPanel, ResearchPanel } from './lab-panels';

export { ProductPanel, DeveloperApiPanel, MarketPanel } from './product-panels';
