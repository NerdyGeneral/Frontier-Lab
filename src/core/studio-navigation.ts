import type { EraId } from '../contracts/research-eras';
import type { StudioIntent, StudioPanelId } from './studio-tasks';
import { SLOT_IDS } from '../contracts/fleet';
import { WORLD_REGIONS } from '../content/industry/world-regions';
import { SUPPLY_TYPES } from '../content/supply/commodities';

/** Navigation is presentation only. Availability and command admission remain
 * in the existing selectors and engine; a route does not queue a decision. */
export const STUDIO_DESTINATIONS = [
  { id: 'studio', label: 'Studio', description: 'Your room, current goal and pinned work.' },
  { id: 'projects', label: 'Projects', description: 'Your work queue, data, model development and your models.' },
  { id: 'research', label: 'Research', description: 'Discoveries, data generation and research partnerships.' },
  { id: 'products', label: 'Products', description: 'Your offers, customers and contracts, and the market.' },
  { id: 'operations', label: 'Operations', description: 'Your team, compute capacity, sites and power, and silicon.' },
  { id: 'company', label: 'Company', description: 'Finances, goals and reputation.' },
  { id: 'world', label: 'World', description: 'Jurisdictions and safety.' },
] as const;

export type StudioDestination = (typeof STUDIO_DESTINATIONS)[number]['id'];
export type StudioCanonicalScreen = StudioDestination | 'save';
/** Kept for older return targets and callers. Save is a global utility. */
export type StudioScreen = StudioCanonicalScreen | 'release' | 'campus' | 'market' | 'finance';

export interface StudioNavigationTarget {
  screen: StudioCanonicalScreen;
  marketRegion?: import('../contracts/expansion').Region;
  panel: StudioPanelId | null;
  intent?: StudioIntent;
}

/** A section member is an existing panel, or `board`: the workspace's own
 * board that has no panel id (the Projects work queue, the Research tree). */
export type StudioSectionMember = StudioPanelId | 'board';

export interface StudioSectionDefinition {
  readonly id: string;
  readonly workspace: Exclude<StudioDestination, 'studio'>;
  readonly label: string;
  readonly description: string;
  /** Visible member destinations in sub-row order. The first is the home. */
  readonly members: readonly StudioSectionMember[];
  /** Older panel ids that open inside this section without a sub-row link of
   * their own (aliases, and views another member already shows). */
  readonly redirects: readonly StudioPanelId[];
}

/** Each workspace shows its sections as one visible row of tabs. Every panel
 * id except `save` (a global utility, not a workspace) belongs to exactly one
 * section, as a member or as a redirect. A section's tab opens its home: its
 * first member, or the first unlocked member when the home is locked. */
export const STUDIO_SECTIONS = [
  { id: 'work-queue', workspace: 'projects', label: 'Work queue', description: 'Running, blocked, finished and scheduled work, including delegated development plans.', members: ['board'], redirects: ['development-plans'] },
  { id: 'data', workspace: 'projects', label: 'Data', description: 'Prepare, buy and improve datasets for training.', members: ['data'], redirects: [] },
  { id: 'develop', workspace: 'projects', label: 'Develop', description: 'Design and train a model, by hand or delegated.', members: ['lab-projects'], redirects: [] },
  { id: 'models', workspace: 'projects', label: 'Models', description: 'Saved models, evaluations, comparisons, deployment variants, deployed jobs and certification challenges.', members: ['models', 'model-corpus-compare', 'fleet', 'deployment-variants', 'model-challenges'], redirects: [] },
  { id: 'offers', workspace: 'products', label: 'Offers', description: 'Basic Chat, the Developer API and model releases.', members: ['product', 'developer-api', 'release-desk'], redirects: [] },
  { id: 'customers', workspace: 'products', label: 'Customers & contracts', description: 'Client briefs, business contracts and appliances, agent orders, public tenders and accreditation.', members: ['customer-briefs', 'business-commitments', 'agents', 'contracts-tenders', 'accreditation'], redirects: [] },
  { id: 'market', workspace: 'products', label: 'Market', description: 'Demand, rivals and intelligence reports.', members: ['market'], redirects: ['rival-intelligence'] },
  { id: 'discoveries', workspace: 'research', label: 'Discoveries', description: 'Every discovery: fund it, prove it with a trial, and repeat the architecture program.', members: ['board'], redirects: ['research', 'research-programs', 'applied-research', 'sandboxes-trials'] },
  { id: 'data-generation', workspace: 'research', label: 'Data generation', description: 'Generate and audit synthetic training data.', members: ['synthetic-data'], redirects: [] },
  { id: 'partnerships', workspace: 'research', label: 'Partnerships', description: 'Patents, licensing and research consortiums.', members: ['patents-licensing', 'consortiums'], redirects: [] },
  { id: 'team', workspace: 'operations', label: 'Team', description: 'Hire specialists and see what your team produces.', members: ['people'], redirects: [] },
  { id: 'capacity', workspace: 'operations', label: 'Capacity', description: 'Plan, allocate, rent and sell compute, with forecasts and costs.', members: ['capacity', 'compute', 'capacity-forecast', 'compute-costs', 'cloud-sales'], redirects: [] },
  { id: 'sites-power', workspace: 'operations', label: 'Sites & power', description: 'Every region on one map: your sites, racks, power, energy, law and materials.', members: ['infrastructure', 'sites', 'world-map', 'energy', 'reliability', 'campus'], redirects: [] },
  { id: 'silicon', workspace: 'operations', label: 'Silicon', description: 'Chip designs and upgrades, fabs, and optional materials.', members: ['chips', 'fabs', 'supply-chain'], redirects: [] },
  { id: 'finances', workspace: 'company', label: 'Finances', description: 'Cash, income, costs, loans and equity.', members: ['business'], redirects: [] },
  { id: 'goals', workspace: 'company', label: 'Goals', description: 'Chapters, ambitions and achievements.', members: ['campaign'], redirects: [] },
  { id: 'reputation', workspace: 'company', label: 'Reputation', description: 'Public trust, incidents and the company journal.', members: ['public-trust', 'company-log'], redirects: [] },
  { id: 'jurisdictions', workspace: 'world', label: 'Jurisdictions', description: 'Laws, certification and regional grants.', members: ['world-governments'], redirects: [] },
  { id: 'safety', workspace: 'world', label: 'Safety', description: 'Containment, threats and crisis response.', members: ['world-containment', 'world-crisis'], redirects: [] },
] as const satisfies readonly StudioSectionDefinition[];

export type StudioSectionId = (typeof STUDIO_SECTIONS)[number]['id'];
export type StudioSection = StudioSectionDefinition & { readonly id: StudioSectionId };

const SECTIONS: readonly StudioSection[] = STUDIO_SECTIONS;
const sectionsById = new Map<string, StudioSection>(SECTIONS.map(section => [section.id, section]));
const sectionPanels = (section: StudioSection): StudioPanelId[] =>
  [...section.members.filter((member): member is StudioPanelId => member !== 'board'), ...section.redirects];
const sectionsByPanel = new Map<StudioPanelId, StudioSection>(SECTIONS.flatMap(section => sectionPanels(section).map(panel => [panel, section] as const)));
const boardSections = new Map<StudioCanonicalScreen, StudioSection>(SECTIONS.filter(section => section.members.includes('board')).map(section => [section.workspace, section]));

export function getStudioSection(id: StudioSectionId): StudioSection {
  return sectionsById.get(id)!;
}

export function isStudioSectionId(value: string): value is StudioSectionId {
  return sectionsById.has(value);
}

/** The sections of a workspace, in tab order. Empty for Studio and Save. */
export function getStudioWorkspaceSectionList(screen: StudioScreen): readonly StudioSection[] {
  const workspace = getStudioScreenTarget(screen).screen;
  return SECTIONS.filter(section => section.workspace === workspace);
}

/** The section that owns a panel id; `undefined` only for Save. */
export function getStudioSectionForPanel(panel: StudioPanelId): StudioSection | undefined {
  return sectionsByPanel.get(panel);
}

/** The panel a member opens; `null` is the workspace's own board. */
export function getStudioSectionMemberPanel(member: StudioSectionMember): StudioPanelId | null {
  return member === 'board' ? null : member;
}

export function getStudioSectionHome(section: StudioSection): StudioPanelId | null {
  return getStudioSectionMemberPanel(section.members[0]);
}

/** The section a shell location shows. A workspace screen without a panel
 * shows its board's section; Studio and Save have no sections. */
export function getStudioSectionForLocation(screen: StudioScreen, panel: StudioPanelId | null, projectTab: 'work' | 'plan' = 'work'): StudioSection | undefined {
  const workspace = getStudioScreenTarget(screen).screen;
  if (panel) return getStudioSectionForPanel(panel);
  if (workspace === 'projects' && projectTab === 'plan') return getStudioSection('capacity');
  return boardSections.get(workspace);
}

/** `#<workspace>/<section>`, e.g. `#projects/models`. Panel ids never contain
 * a slash and no older route starts with a workspace id and a slash, so a
 * section hash cannot shadow a panel anchor or an older deep link. */
export function getStudioSectionHash(section: StudioSection): string {
  return '#' + section.workspace + '/' + section.id;
}

/** Derived from the section table, so a panel's workspace and section agree. */
export const STUDIO_PANEL_DESTINATIONS = Object.fromEntries([
  ...SECTIONS.flatMap(section => sectionPanels(section).map(panel => [panel, section.workspace] as const)),
  ['save', 'save'] as const,
]) as Readonly<Record<StudioPanelId, StudioCanonicalScreen>>;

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
    case 'world': return { screen: 'world', panel: 'world-governments' };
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
  if (id.startsWith('global-markets/')) {
    const market = WORLD_REGIONS.find(row => id === 'global-markets/' + row.id);
    return market ? { screen:'products', panel:'customer-briefs', marketRegion:market.id } : null;
  }
  const region = /^world-map\/([^/]+)$/.exec(id);
  if (region) return { screen: getStudioDestinationForPanel('world-map'), panel: 'world-map', intent: { kind: 'world-region', regionId: region[1] } };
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
  if (cloud) return { screen: getStudioDestinationForPanel('cloud-sales'), panel: 'cloud-sales', intent: { kind: 'industry-cloud', recordId: cloud[1] } };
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
  // The factory sandbox is the fab automation slot's qualification test.
  const sandbox = /^(?:sandboxes-trials\/sandboxes(?:\/([^/]+))?|sandbox\/([^/]+))$/.exec(id);
  if (sandbox) {
    const runId = sandbox[1] ?? sandbox[2];
    return { screen: 'projects', panel: 'fleet', intent: { kind: 'industry-sandbox', ...(runId ? { runId } : {}) } };
  }
  if (id === 'chips/fabs' || id === 'chips/licensing') return { screen: 'operations', panel: 'chips', intent: { kind: 'industry-chip-view', view: id === 'chips/fabs' ? 'fabs' : 'licensing' } };

  const era = /^research-era\/([1-7])$/.exec(id);
  if (era) return { screen: 'research', panel: null, intent: { kind: 'research-era', era: Number(era[1]) as EraId } };
  const technology = /^technology\/([^/]+)$/.exec(id);
  if (technology) return { screen: 'research', panel: null, intent: { kind: 'research-method', researchId: technology[1] } };
  const trial = /^trial\/([^/]+)$/.exec(id);
  if (trial) return { screen: 'research', panel: 'sandboxes-trials', intent: { kind: 'technology-trial', trialId: trial[1] } };
  const trialTechnology = /^sandboxes-trials\/technology\/([^/]+)$/.exec(id);
  if (trialTechnology) return { screen: 'research', panel: 'sandboxes-trials', intent: { kind: 'technology-trial', researchId: trialTechnology[1] } };
  const patent = /^patent\/([^/]+)$/.exec(id);
  if (patent) return { screen: 'research', panel: 'patents-licensing', intent: { kind: 'patent', patentId: patent[1] } };
  if (id === 'models/frontier-evaluation') return { screen: 'projects', panel: 'models', intent: { kind: 'frontier-evaluation' } };
  const size = /^lab-projects\/era-sized\/([2-7])$/.exec(id);
  if (size) return { screen: 'projects', panel: 'lab-projects', intent: { kind: 'era-sized-training', era: Number(size[1]) as 2 | 3 | 4 | 5 | 6 | 7 } };
  if (id === 'architecture-research') return { screen: 'research', panel: 'research-programs', intent: { kind: 'task', task: 'architecture-research' } };
  if (id.startsWith('research-experiment/') && id.length > 'research-experiment/'.length) {
    return { screen: 'products', panel: 'accreditation', intent: { kind: 'research-experiment', experimentId: id.slice('research-experiment/'.length) } };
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
  if (id === 'applied-research/research-assistant') return { screen: 'operations', panel: 'people', intent: { kind: 'slot-application', slotId: 'research-assistant' } };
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
  // Section hashes are checked after every panel anchor and older route.
  const sectionRoute = /^([a-z]+)\/([a-z-]+)$/.exec(id);
  if (sectionRoute && isStudioSectionId(sectionRoute[2])) {
    const section = getStudioSection(sectionRoute[2]);
    if (section.workspace === sectionRoute[1]) return { screen: section.workspace, panel: getStudioSectionHome(section) };
  }
  if (id === 'lab') return getStudioScreenTarget('studio');
  if (id === 'studio-project-board') return getStudioScreenTarget('projects');
  if (id === 'studio-research-tree') return getStudioScreenTarget('research');
  if (STUDIO_DESTINATIONS.some(destination => destination.id === id)
    || id === 'release' || id === 'finance') return getStudioScreenTarget(id as StudioScreen);
  return null;
}
