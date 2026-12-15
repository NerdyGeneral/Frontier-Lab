import type { ComponentType } from 'react';
import type { StudioSection, StudioSectionId } from '../core/studio-navigation';
import type { StudioIntent, StudioPanelId } from '../core/studio-tasks';
import type { PanelProps } from './panels';
import { CommerceScreen, CapacityScreen, DiscoveriesScreen, ModelsScreen, OffersScreen, ReputationScreen, SafetyScreen, SiliconScreen, SitesPowerScreen } from './lazy-panels';
import type { StudioPlanDraft } from '../contracts/wave25-studio';

/**
 * Section screens: one unified screen per workspace section.
 *
 * Until a section registers a screen, the shell shows the section's member
 * panels one at a time, with a sub-row of links to switch between them.
 * Registering a component for a section replaces that: the shell renders the
 * component (and no sub-row) whenever any of the section's panel ids, its board
 * or its section hash is opened, and hides the old member panels.
 *
 * Contract for a registered screen:
 * - It renders inside the shell's workbench, inside every Studio selection
 *   provider, so the selection hooks an old member panel reads still work.
 * - `requestedPanel` is the old panel id the player asked for (a pin, a
 *   favourite, a journey step, a Results link, All menus or a `#panel` hash),
 *   or `null` for the section's home or its board. Use it to scroll to or open
 *   the matching part of the screen.
 * - `intent` is the deep-link record that opened the section (a region, a
 *   report, a slot...), or `null` for plain navigation. The same intent has
 *   also been delivered to the selection providers.
 * - `requestId` changes on every navigation into the section, also when the
 *   same panel is requested again, so the screen can react to a repeat request.
 * - The screen owns its own heading below the workspace header; the header
 *   already shows "Workspace › Section".
 *
 * Old panel ids stay valid: they keep resolving to their section through
 * `getStudioSectionForPanel`, so saves, pins and links need no migration.
 */
export interface StudioSectionScreenProps extends PanelProps {
  section: StudioSection;
  requestedPanel: StudioPanelId | null;
  intent: StudioIntent | null;
  requestId: number;
  automation?: boolean;
  marketView?:import('./global-markets').MarketView;
  region?: import('../contracts/expansion').Region;
  focusOffer?:string;
  accreditationSelection?:{intentId:number;experimentId:string};
  onMarkets?: (region?:import('../contracts/expansion').Region)=>void;
  onOpenAutomation?: () => void;
  paused: boolean;
  /** Open another destination (any panel id), the same as a pin or menu link. */
  onOpenPanel: (panel: StudioPanelId) => void;
  /** Queue one Studio plan in place of the queued staff and compute changes it replaces. */
  onApplyPlan?: (draft: StudioPlanDraft, sourceHash: string) => { accepted: boolean; message?: string };
  /** Take one queued change back before it applies. */
  onWithdraw?: (commandId: string) => void;
}

export type StudioSectionScreenRegistry = Readonly<Partial<Record<StudioSectionId, ComponentType<StudioSectionScreenProps>>>>;

/** Register a section's unified screen here, keyed by its section id. */
export const STUDIO_SECTION_SCREENS: StudioSectionScreenRegistry = {
  customers: CommerceScreen,
  partnerships: CommerceScreen,
  capacity: CapacityScreen,
  'sites-power': SitesPowerScreen,
  silicon: SiliconScreen,
  discoveries: DiscoveriesScreen,
  reputation: ReputationScreen,
  safety: SafetyScreen,
  offers: OffersScreen,
  models: ModelsScreen,
};

/** The registered screen for the section the shell shows, if any. Studio
 * mode only; Classic keeps its stacked panels. */
export function getStudioSectionScreen(registry: StudioSectionScreenRegistry, section: StudioSection | undefined, mode: 'studio' | 'classic'):
  ComponentType<StudioSectionScreenProps> | undefined {
  return mode === 'studio' && section ? registry[section.id] : undefined;
}

/** Where the shell mounts a registered section screen. */
export function StudioSectionScreenHost({ screen: Screen, ...props }: StudioSectionScreenProps & { screen: ComponentType<StudioSectionScreenProps> }) {
  return <div className="studio-section-screen" data-section-screen={props.section.id}><Screen {...props} /></div>;
}
