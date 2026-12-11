'use client';

import { createContext, useContext } from 'react';
import type { ReactNode } from 'react';
import type { CommandPayload, GameState, StaffRole } from '../contracts/types';
import type { IndustryIntent, StudioCommandAcknowledgement, StudioIntent, StudioTaskId, WorldIntent } from '../core/studio-tasks';
import type { DevelopmentProjectDraft, ModelBlueprint } from '../persistence/model-workspace';
import type { DevelopmentTrainingOrder } from '../contracts/development-plans';
import type { ProductWorkloadId } from '../contracts/product-workloads';
import type { ProductKind } from '../contracts/wave2-market';

/** The named task a panel was opened for, such as "Rent or release compute".
 * Its owner panel uses it only to start on the matching view; it never owns
 * editable values and never changes how the panel is presented. */
const EntryTaskContext = createContext<StudioTaskId | null>(null);
export const StudioEntryTaskProvider = EntryTaskContext.Provider;
export function useStudioEntryTask() { return useContext(EntryTaskContext); }

/** Props for the concise review rows shown inside an inline confirmation. */
export interface StudioInlineReviewProps {
  game: GameState;
  payload: CommandPayload;
  stale: boolean;
  onRefresh: () => void;
  busy: boolean;
}

/** Studio's in-place command path. A panel's own primary button schedules
 * through it and shows the outcome beside itself; nothing opens another page.
 * Absent (Classic), controls call their ordinary onQueue. */
export interface StudioCommandFlow {
  /** Pauses, checks the quote against the state the player saw, then queues. */
  submit: (payload: CommandPayload, quotedState: GameState, review?: import('../contracts/offer-results').OfferExpectation) => Promise<StudioCommandAcknowledgement>;
  /** Pauses the clock while the player reads an inline confirmation. */
  pause: () => void;
  viewQueue: () => void;
  withdraw?: (commandId: string) => void;
  renderReview: (props: StudioInlineReviewProps) => ReactNode;
}
const CommandFlowContext = createContext<StudioCommandFlow | null>(null);
export const StudioCommandFlowProvider = CommandFlowContext.Provider;
export function useStudioCommandFlow() { return useContext(CommandFlowContext); }

/** Explicit navigation is consumed once by the model workbench. An unavailable
 * target is intentional and must never silently select the newest candidate. */
export interface StudioModelSelection {
  intentId: number;
  modelId: string | null;
  reportId?: string;
  suiteId?: 'frontier-capability-1' | 'character-audit-1';
  unavailableReason?: string;
}
const ModelSelectionContext = createContext<StudioModelSelection | null>(null);
export const StudioModelSelectionProvider = ModelSelectionContext.Provider;
export function useStudioModelSelection() { return useContext(ModelSelectionContext); }

/** Exact, one-shot selections for the existing data, training and launch forms.
 * These are navigation intents, never a second owner of the editable draft. */
export interface StudioDataSelection {
  intentId: number;
  packetId?: string | null;
  view?: 'catalog' | 'slot';
  unavailableReason?: string;
}
const DataSelectionContext = createContext<StudioDataSelection | null>(null);
export const StudioDataSelectionProvider = DataSelectionContext.Provider;
export function useStudioDataSelection() { return useContext(DataSelectionContext); }
export type StudioTrainingSelection = StudioDataSelection
  | { intentId: number; designResearchId: string }
  | { intentId: number; eraSized: 2 | 3 | 4 | 5 | 6 | 7 }
  | { intentId: number; guidedRecipeId: 'calibration-curriculum' }
  | { intentId: number; designer: 'custom'; governanceTarget?: { jurisdiction: string; tier: number; alignmentBps: number; robustnessBps: number } }
  | { intentId: number; blueprint: ModelBlueprint; project?: DevelopmentProjectDraft }
  | { intentId: number; baseModelId: string | null; unavailableReason?: string };
export type StudioDevelopmentSelection = { intentId: number; blueprint: ModelBlueprint; project?: DevelopmentProjectDraft };
const DevelopmentSelectionContext = createContext<StudioDevelopmentSelection | null>(null);
export const StudioDevelopmentSelectionProvider = DevelopmentSelectionContext.Provider;
export function useStudioDevelopmentSelection() { return useContext(DevelopmentSelectionContext); }

interface DevelopmentNavigation {
  continueTraining: (baseModelId: string) => void;
  openDataLibrary: () => void;
}
const DevelopmentNavigationContext = createContext<DevelopmentNavigation | null>(null);
export const DevelopmentNavigationProvider = DevelopmentNavigationContext.Provider;
export function useContinueTraining() { return useContext(DevelopmentNavigationContext)?.continueTraining; }
export function useOpenTrainingDataLibrary() { return useContext(DevelopmentNavigationContext)?.openDataLibrary; }

const TrainingSelectionContext = createContext<StudioTrainingSelection | null>(null);
export const StudioTrainingSelectionProvider = TrainingSelectionContext.Provider;
export function useStudioTrainingSelection() { return useContext(TrainingSelectionContext); }

export interface StudioBasicChatDraft { offerName: string; price: string; allowance: string; workload: ProductWorkloadId }
export interface StudioLaunchSelection extends StudioModelSelection { productKind?: ProductKind; productId?: string; offerDraft?: StudioBasicChatDraft }
const LaunchSelectionContext = createContext<StudioLaunchSelection | null>(null);
export const StudioLaunchSelectionProvider = LaunchSelectionContext.Provider;
export function useStudioLaunchSelection() { return useContext(LaunchSelectionContext); }

/** A discovery opens its application once without replacing an existing model
 * or product draft. Exact model/report navigation keeps its separate owner. */
export type StudioResearchApplicationSelection =
  | { intentId: number; researchId: 'R1B'; modelId?: string; returnProductId?: string }
  | { intentId: number; researchId: 'R8B'; productKind: ProductKind; productId?: string };
const ResearchApplicationContext = createContext<StudioResearchApplicationSelection | null>(null);
export const StudioResearchApplicationProvider = ResearchApplicationContext.Provider;
export function useStudioResearchApplicationSelection() { return useContext(ResearchApplicationContext); }

export type StudioFleetSelection = { intentId: number; unavailableReason?: string } &
  Extract<StudioIntent, { kind: 'slot' | 'slot-application' | 'slot-comparison' | 'fleet-model' }>;
const FleetSelectionContext = createContext<StudioFleetSelection | null>(null);
export const StudioFleetSelectionProvider = FleetSelectionContext.Provider;
export function useStudioFleetSelection() { return useContext(FleetSelectionContext); }

export interface StudioIncidentSelection { intentId: number; incidentId: string; unavailableReason?: string }
const IncidentSelectionContext = createContext<StudioIncidentSelection | null>(null);
export const StudioIncidentSelectionProvider = IncidentSelectionContext.Provider;
export function useStudioIncidentSelection() { return useContext(IncidentSelectionContext); }

export type StudioTechnologyTrialSelection = { intentId: number; unavailableReason?: string } & Extract<StudioIntent, { kind: 'technology-trial' }>;
const TechnologyTrialSelectionContext = createContext<StudioTechnologyTrialSelection | null>(null);
export const StudioTechnologyTrialSelectionProvider = TechnologyTrialSelectionContext.Provider;
export function useStudioTechnologyTrialSelection() { return useContext(TechnologyTrialSelectionContext); }

export type StudioPatentSelection = { intentId: number; unavailableReason?: string } & Extract<StudioIntent, { kind: 'patent' }>;
const PatentSelectionContext = createContext<StudioPatentSelection | null>(null);
export const StudioPatentSelectionProvider = PatentSelectionContext.Provider;
export function useStudioPatentSelection() { return useContext(PatentSelectionContext); }

export type StudioIndustrySelection = { intentId: number; unavailableReason?: string } & IndustryIntent;
const IndustrySelectionContext = createContext<StudioIndustrySelection | null>(null);
export const StudioIndustrySelectionProvider = IndustrySelectionContext.Provider;
export function useStudioIndustrySelection() { return useContext(IndustrySelectionContext); }

export type StudioWorldSelection = { intentId: number } & WorldIntent;
const WorldSelectionContext = createContext<StudioWorldSelection | null>(null);
export const StudioWorldSelectionProvider = WorldSelectionContext.Provider;
export function useStudioWorldSelection() { return useContext(WorldSelectionContext); }

/** An exact staffing request changes the retained People form once. A missing
 * employee stays unavailable until the player explicitly chooses another. */
export interface StudioStaffingSelection {
  intentId: number;
  mode: 'hire' | 'assign';
  role?: StaffRole;
  staffId?: string | null;
  reason?: string;
  unavailableReason?: string;
}
const StaffingSelectionContext = createContext<StudioStaffingSelection | null>(null);
export const StudioStaffingSelectionProvider = StaffingSelectionContext.Provider;
export function useStudioStaffingSelection() { return useContext(StaffingSelectionContext); }

/** Stable dispatchers keep hidden retained workbenches asleep. The shell owns
 * navigation and the bounded return link; the forms keep their existing state. */
export interface StudioTaskActions {
  prepareData: (packetId: string) => void;
  evaluateModel: (modelId: string) => void;
  launchBasicChat: (modelId: string, reportId?: string) => void;
  openProductForModel?: (kind: 'developer-api' | 'business-docs', modelId: string, reportId?: string) => void;
  reviewReport?: (reportId: string) => void;
  reviewResources: () => void;
  openLaunchCapacity?: (draft: StudioBasicChatDraft, modelId: string | null, reportId?: string) => void;
  hireStaff: (role?: StaffRole, reason?: string) => void;
  assignStaff: (staffId?: string, reason?: string) => void;
  openTask?: (taskId: StudioTaskId) => void;
  openResearch?: (researchId: string) => void;
  openResearchApplication?: (researchId: 'R1B' | 'R8B', modelId?: string, productId?: string) => void;
  /** Follow a discovery's application link (a panel id or deep link), keeping the discovery chosen. */
  applyResearch?: (panelId: string, researchId?: string) => void;
  openModelDesigner?: () => void;
  delegateTraining?: (training: DevelopmentTrainingOrder, project?: DevelopmentProjectDraft) => void;
  editTraining?: (blueprint: ModelBlueprint, project?: DevelopmentProjectDraft) => void;
  /** Clears the model designer's remembered choices (Studio only). */
  resetModelDesign?: () => void;
}
const TaskActionsContext = createContext<StudioTaskActions | null>(null);
export const StudioTaskActionsProvider = TaskActionsContext.Provider;
export function useStudioTaskActions() { return useContext(TaskActionsContext); }
