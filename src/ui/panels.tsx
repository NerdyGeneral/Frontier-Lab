'use client';

import { useState } from 'react';
import type { Allocation, CommandPayload, GameState, GameView } from '../contracts/types';
import { RESOURCE_SCALE, SCORE_SCALE } from '../contracts/types';
import { CONTENT } from '../content/catalog';
import { formatMoney, formatUnits } from '../core/index';
import { getComputePools } from '../modules/compute-pools';
import { allocationFitSentence, fitAllocationToCapacity, projectQueuedCompute } from '../modules/compute-allocation-fit';
import { ActionControl, Metric, Metrics, parseFixed, parseWhole, Section } from './components';
import { useStudioStaffingSelection, useStudioTaskActions, useStudioEntryTask } from './studio-interaction-context';
import { applyStudioStaffingSelection, createStaffingDraft, StudioStaffingForm } from './studio-staffing';
import { StudioDecisionLayout } from './studio-decision-layout';
import { clampComputeAllocation, computeAllocationBounds, COMPUTE_ALLOCATION_STEP, snapComputeAllocationSlider } from '../core/compute-allocation-draft';
import { WorkspacePager, WorkspaceTabs } from './workspace-views';

export interface PanelProps {
  game: GameState; view: GameView; canAct: boolean; onQueue: (payload: CommandPayload) => void;
}
const CATEGORIES: readonly (keyof Allocation)[] = ['serving', 'development', 'research'];
const score = (value: number) => String(value / SCORE_SCALE);
const unitsInput = (value: number) => String(value / RESOURCE_SCALE);
const WORKLOAD_LABELS: Record<keyof Allocation, string> = { serving: 'Serving', development: 'Training & evaluation', research: 'Research' };
const WORKLOAD_HELP: Record<keyof Allocation, string> = {
  serving: 'Runs live products and answers customer requests.',
  development: 'Trains model versions and runs their evaluations.',
  research: 'Powers research projects and experiments.',
};

export { CompanyFinanceWorkspace as BusinessPanel } from './finance-workspace';

export function PeoplePanel({ game, view, canAct, onQueue }: PanelProps) {
  const selection = useStudioStaffingSelection();
  const [staffing, setStaffing] = useState(createStaffingDraft);
  const [consumedSelection, setConsumedSelection] = useState<number | null>(null);
  if (selection && consumedSelection !== selection.intentId) {
    setConsumedSelection(selection.intentId);
    setStaffing(current => applyStudioStaffingSelection(current, selection));
  }
  return <Section title="People" id="people"><StudioStaffingForm game={game} view={view} canAct={canAct} onQueue={onQueue} draft={staffing} onChange={setStaffing} /></Section>;
}

export { DataPanel, LabPanel, ModelsPanel, ResearchPanel } from './lab-panels';
export { InfrastructurePanel } from './infrastructure-panel';

export { ProductPanel, DeveloperApiPanel, MarketPanel } from './product-panels';
