import type { EraId } from '../contracts/research-eras';
import type { StudioIntent, StudioPanelId } from './studio-tasks';
import { SLOT_IDS } from '../contracts/fleet';
import { WORLD_REGIONS } from '../content/industry/world-regions';
import { SUPPLY_TYPES } from '../content/supply/commodities';

/** Navigation is presentation only. Availability and command admission remain
 * in the existing selectors and engine; a route does not queue a decision. */
export const STUDIO_DESTINATIONS = [
  { id: 'studio', label: 'Studio', description: 'Your room, current goal and pinned work.' },
  { id: 'projects', label: 'Projects', description: 'Your work queue, development plans, models and datasets.' },
  { id: 'research', label: 'Research', description: 'Discoveries, applications and synthetic data.' },
  { id: 'products', label: 'Products', description: 'Services, customers, releases and the market.' },
  { id: 'operations', label: 'Operations', description: 'People, capacity planning, facilities and hardware.' },
  { id: 'company', label: 'Company', description: 'Finances, history and ambitions.' },
  { id: 'world', label: 'World', description: 'Governments, safety, crises and the frontier.' },
] as const;

export type StudioDestination = (typeof STUDIO_DESTINATIONS)[number]['id'];
export type StudioCanonicalScreen = StudioDestination | 'save';
/** Kept for older return targets and callers. Save is a global utility. */
export type StudioScreen = StudioCanonicalScreen | 'release' | 'campus' | 'market' | 'finance';

export interface StudioNavigationTarget {
  screen: StudioCanonicalScreen;
  panel: StudioPanelId | null;
  intent?: StudioIntent;
}

export const STUDIO_PANEL_DESTINATIONS = {
  'world-map': 'world', 'world-governments': 'world', 'world-containment': 'world', 'world-crisis': 'world', 'contracts-tenders': 'products', 'rival-intelligence': 'products',
  energy: 'operations', reliability: 'operations', sites: 'operations', fabs: 'operations', 'cloud-sales': 'products',
  'supply-chain': 'operations',
  'sandboxes-trials': 'projects', 'patents-licensing': 'research', consortiums: 'research',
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
    case 'world': return { screen: 'world', panel: 'world-map' };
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
  if (id === 'business/loans') return { screen: 'company', panel: 'business', intent: { kind: 'task', task: 'raise-capital' } };
  const region = /^world-map\/([^/]+)$/.exec(id);
  if (region) return { screen: 'world', panel: 'world-map', intent: { kind: 'world-region', regionId: region[1] } };
  const jurisdiction = /^world-governments\/([^/]+)$/.exec(id);
  if (jurisdiction) return { screen: 'world', panel: 'world-governments', intent: { kind: 'world-jurisdiction', jurisdictionId: jurisdiction[1] } };
  const lawDesign = /^world-governments\/([^/]+)\/design$/.exec(id);
  if (lawDesign) return { screen: 'projects', panel: 'lab-projects', intent: { kind: 'world-design', jurisdictionId: lawDesign[1] } };
  const audit = /^models\/audit\/([^/]+)$/.exec(id);
  if (audit) return { screen: 'projects', panel: 'models', intent: { kind: 'world-audit', modelId: audit[1] } };
  const safetyModel = /^world-containment\/model\/([^/]+)(\/assignments)?$/.exec(id);
  if (safetyModel) return { screen: 'world', panel: 'world-containment', intent: { kind: 'world-safety', view: 'model', recordId: safetyModel[1], ...(safetyModel[2] ? { detail: 'assignments' } : {}) } };
  const safetyRecord = /^world-containment\/(faction|defence)\/([^/]+)$/.exec(id);
  if (safetyRecord) return { screen: 'world', panel: 'world-containment', intent: { kind: 'world-safety', view: safetyRecord[1] as 'faction' | 'defence', recordId: safetyRecord[2] } };
  if (id === 'world-containment/threat' || id === 'world-containment/defender' || id === 'world-containment/exposed-models') {
    const view = id.endsWith('/threat') ? 'threat' : id.endsWith('/defender') ? 'defender' : 'models';
    return { screen: 'world', panel: 'world-containment', intent: { kind: 'world-safety', view } };
  }
  const tender = /^contracts-tenders\/([^/]+)$/.exec(id);
  if (tender) return { screen: 'products', panel: 'contracts-tenders', intent: { kind: 'world-tender', tenderId: tender[1] } };
  const consortium = /^consortiums\/([^/]+)$/.exec(id);
  if (consortium) return { screen: 'research', panel: 'consortiums', intent: { kind: 'world-consortium', consortiumId: consortium[1] } };
  const intelligence = /^rival-intelligence(?:\/([^/]+))?$/.exec(id);
  if (intelligence) return { screen: 'products', panel: 'market', intent: { kind: 'world-intelligence', ...(intelligence[1] ? { reportId: intelligence[1] } : {}) } };
  const packet = /^data\/packet\/([^/]+)$/.exec(id);
  if (packet) return { screen: 'projects', panel: 'data', intent: { kind: 'data', packetId: packet[1] } };
  const asset = /^reliability\/(rack|fab)\/([^/]+)$/.exec(id);
  if (asset) return { screen: 'operations', panel: 'reliability', intent: { kind: 'industry-asset', assetKey: asset[1] + ':' + asset[2] } };
  const site = /^sites\/([^/]+)$/.exec(id);
  if (site) return { screen: 'operations', panel: 'sites', intent: { kind: 'industry-site', siteId: site[1] } };
  const fab = /^fabs\/([^/]+)(?:\/batch\/([^/]+))?$/.exec(id);
  if (fab) return { screen: 'operations', panel: 'fabs', intent: { kind: 'industry-fab', fabId: fab[1], ...(fab[2] ? { batchId: fab[2] } : {}) } };
  const cloud = /^cloud-sales\/([^/]+)$/.exec(id);
  if (cloud) return { screen: 'products', panel: 'cloud-sales', intent: { kind: 'industry-cloud', recordId: cloud[1] } };
  if (id.startsWith('supply-chain/')) {
    const parts = id.split('/');
    const view = parts[1];
    if (view !== 'markets' && view !== 'stock' && view !== 'freight') return null;
    if (parts.length === 2) return { screen: 'operations', panel: 'supply-chain', intent: { kind: 'industry-supply', view } };
    if (view === 'freight' && parts.length === 3 && parts[2])
      return { screen: 'operations', panel: 'supply-chain', intent: { kind: 'industry-supply', view, shipmentId: parts[2] } };
    const region = WORLD_REGIONS.find(item => item.id === parts[2]);
    const commodity = SUPPLY_TYPES.find(item => item.id === parts[3]);
    return view !== 'freight' && parts.length === 4 && region && commodity
      ? { screen: 'operations', panel: 'supply-chain', intent: { kind: 'industry-supply', view, region: region.id, commodity: commodity.id } } : null;
  }
  const sandbox = /^(?:sandboxes-trials\/sandboxes(?:\/([^/]+))?|sandbox\/([^/]+))$/.exec(id);
  if (sandbox) {
    const runId = sandbox[1] ?? sandbox[2];
    return { screen: 'projects', panel: 'sandboxes-trials', intent: { kind: 'industry-sandbox', ...(runId ? { runId } : {}) } };
  }
  if (id === 'chips/fabs' || id === 'chips/licensing') return { screen: 'operations', panel: 'chips', intent: { kind: 'industry-chip-view', view: id === 'chips/fabs' ? 'fabs' : 'licensing' } };

  const era = /^research-era\/([1-7])$/.exec(id);
  if (era) return { screen: 'research', panel: null, intent: { kind: 'research-era', era: Number(era[1]) as EraId } };
  const technology = /^technology\/([^/]+)$/.exec(id);
  if (technology) return { screen: 'research', panel: null, intent: { kind: 'research-method', researchId: technology[1] } };
  const trial = /^trial\/([^/]+)$/.exec(id);
  if (trial) return { screen: 'projects', panel: 'sandboxes-trials', intent: { kind: 'technology-trial', trialId: trial[1] } };
  const trialTechnology = /^sandboxes-trials\/technology\/([^/]+)$/.exec(id);
  if (trialTechnology) return { screen: 'projects', panel: 'sandboxes-trials', intent: { kind: 'technology-trial', researchId: trialTechnology[1] } };
  const patent = /^patent\/([^/]+)$/.exec(id);
  if (patent) return { screen: 'research', panel: 'patents-licensing', intent: { kind: 'patent', patentId: patent[1] } };
  if (id === 'models/frontier-evaluation') return { screen: 'projects', panel: 'models', intent: { kind: 'frontier-evaluation' } };
  const size = /^lab-projects\/era-sized\/([2-7])$/.exec(id);
  if (size) return { screen: 'projects', panel: 'lab-projects', intent: { kind: 'era-sized-training', era: Number(size[1]) as 2 | 3 | 4 | 5 | 6 | 7 } };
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
