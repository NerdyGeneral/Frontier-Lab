import type { StudioIntent, StudioPanelId } from './studio-tasks';
import { SLOT_IDS } from '../contracts/fleet';

/** Navigation is presentation only. Availability and command admission remain
 * in the existing selectors and engine; a route does not queue a decision. */
export const STUDIO_DESTINATIONS = [
  { id: 'studio', label: 'Studio', description: 'Your room, current goal and pinned work.' },
  { id: 'projects', label: 'Projects', description: 'Your work queue, development plans, models and datasets.' },
  { id: 'research', label: 'Research', description: 'Discoveries, applications and synthetic data.' },
  { id: 'products', label: 'Products', description: 'Services, customers, releases and the market.' },
  { id: 'operations', label: 'Operations', description: 'People, capacity planning, facilities and hardware.' },
  { id: 'company', label: 'Company', description: 'Finances, history and ambitions.' },
] as const;

export type StudioDestination = (typeof STUDIO_DESTINATIONS)[number]['id'];
export type StudioCanonicalScreen = StudioDestination | 'save';
/** Kept for older return targets and callers while the visible navigation uses
 * only the six canonical destinations. Save is a global utility. */
export type StudioScreen = StudioCanonicalScreen | 'release' | 'campus' | 'market' | 'finance';

export interface StudioNavigationTarget {
  screen: StudioCanonicalScreen;
  panel: StudioPanelId | null;
  intent?: StudioIntent;
}

export const STUDIO_PANEL_DESTINATIONS = {
  'research-programs': 'research', capacity: 'operations',
  'development-plans': 'projects', 'model-challenges': 'research',
  data: 'projects', 'lab-projects': 'projects', models: 'projects', fleet: 'projects',
  'model-corpus-compare': 'projects',
  research: 'research', 'applied-research': 'research', 'synthetic-data': 'research',
  product: 'products', 'developer-api': 'products', 'business-commitments': 'products', 'customer-briefs': 'products',
  agents: 'products', 'release-desk': 'products', market: 'products',
  people: 'operations', compute: 'operations', infrastructure: 'operations', chips: 'operations', campus: 'operations',
  business: 'company', 'compute-costs': 'operations', 'capacity-forecast': 'operations',
  'company-log': 'company', campaign: 'company', 'public-trust': 'company', save: 'save',
} as const satisfies Readonly<Record<StudioPanelId, StudioCanonicalScreen>>;

export function getStudioDestinationForPanel(panel: StudioPanelId): StudioCanonicalScreen {
  return STUDIO_PANEL_DESTINATIONS[panel];
}

/** Canonical screens preserve their retained workspace navigation. */
export function getStudioScreenTarget(screen: StudioScreen): StudioNavigationTarget {
  switch (screen) {
    case 'studio': case 'projects': case 'research': return { screen, panel: null };
    case 'products': case 'market': return { screen: 'products', panel: 'product' };
    case 'operations': return { screen: 'operations', panel: 'people' };
    case 'company': case 'finance': return { screen: 'company', panel: 'business' };
    case 'release': return { screen: 'products', panel: 'release-desk' };
    case 'campus': return { screen: 'operations', panel: 'campus' };
    case 'save': return { screen: 'save', panel: 'save' };
  }
}

/** Resolve only named internal destinations. Existing panel anchors take
 * precedence over screen aliases, retaining the exact old workbench. */
export function resolveStudioHash(hash: string): StudioNavigationTarget | null {
  let id: string;
  try { id = decodeURIComponent(hash.startsWith('#') ? hash.slice(1) : hash); }
  catch { return null; }
  if (id === 'research') return { screen: 'research', panel: null };
  if (id === 'architecture-research') return { screen: 'research', panel: 'research-programs', intent: { kind: 'task', task: 'architecture-research' } };
  if (id.startsWith('research-experiment/') && id.length > 'research-experiment/'.length) {
    return { screen: 'research', panel: 'research-programs', intent: { kind: 'research-experiment', experimentId: id.slice('research-experiment/'.length) } };
  }
  if (id.startsWith('fleet/model/') && id.length > 'fleet/model/'.length) {
    return { screen: 'projects', panel: 'fleet', intent: { kind: 'fleet-model', modelId: id.slice('fleet/model/'.length) } };
  }
  if (id.startsWith('fleet/')) {
    const slot = SLOT_IDS.find(slotId => id === 'fleet/' + slotId);
    return slot ? { screen: 'projects', panel: 'fleet', intent: { kind: 'slot', slotId: slot } } : null;
  }
  if (id.startsWith('public-trust/') && id.length > 'public-trust/'.length) {
    return { screen: 'company', panel: 'public-trust', intent: { kind: 'incident', incidentId: id.slice('public-trust/'.length) } };
  }
  const slotRoute = /^(model-corpus-compare|lab-projects)\/slot\/([^/]+)$/.exec(id);
  if (slotRoute) {
    const slotId = SLOT_IDS.find(slot => slot === slotRoute[2]);
    if (!slotId) return null;
    return slotRoute[1] === 'model-corpus-compare' ? { screen: 'projects', panel: 'model-corpus-compare', intent: { kind: 'slot-comparison', slotId } }
      : { screen: 'projects', panel: 'lab-projects', intent: { kind: 'slot-training', slotId } };
  }
  if (id === 'applied-research/research-assistant') return { screen: 'research', panel: 'applied-research', intent: { kind: 'slot-application', slotId: 'research-assistant' } };
  if (id === 'lab-projects/calibration') return { screen: 'projects', panel: 'lab-projects', intent: { kind: 'calibration-training' } };
  if (id.startsWith('models/report/') && id.length > 'models/report/'.length) {
    return { screen: 'projects', panel: 'models', intent: { kind: 'report', reportId: id.slice('models/report/'.length) } };
  }
  const replacement = /^(product|developer-api)\/replace\/(.+)$/.exec(id);
  if (replacement) {
    const panel = replacement[1] === 'product' ? 'product' : 'developer-api';
    return { screen: 'products', panel, intent: { kind: 'product-replacement', productId: replacement[2], productKind: panel === 'product' ? 'basic-chat' : panel } };
  }
  if (id === 'planner' || id === 'studio-plan-workbench') return { screen: 'operations', panel: 'capacity' };
  if (id === 'development-plans') return { screen: 'projects', panel: null };
  if (Object.hasOwn(STUDIO_PANEL_DESTINATIONS, id)) {
    const panel = id as StudioPanelId;
    return { screen: getStudioDestinationForPanel(panel), panel };
  }
  if (id === 'lab') return getStudioScreenTarget('studio');
  if (id === 'studio-project-board') return getStudioScreenTarget('projects');
  if (id === 'studio-research-tree') return getStudioScreenTarget('research');
  if (STUDIO_DESTINATIONS.some(destination => destination.id === id)
    || id === 'release' || id === 'finance') return getStudioScreenTarget(id as StudioScreen);
  return null;
}
