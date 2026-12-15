import {REGIONS,TERRITORIES} from '../content/global-markets';
import { STUDIO_DESTINATIONS, STUDIO_SECTIONS, getStudioDestinationForPanel, getStudioScreenTarget, getStudioSection } from './studio-navigation';
import type { StudioCanonicalScreen, StudioDestination, StudioScreen, StudioSection, StudioSectionId, StudioSectionMember } from './studio-navigation';
import { STUDIO_PANEL_TITLES, STUDIO_TASKS } from './studio-tasks';
import type { StudioPanelId, StudioTaskId } from './studio-tasks';

/** A directory entry only opens a destination or an existing form. It never
 * creates a command, chooses an entity, or changes an unlock. */
export type StudioMenuTarget =
  | { kind: 'screen'; screen: StudioDestination }
  | { kind: 'panel'; panel: StudioPanelId; market?:import('../contracts/expansion').Region; marketView?: 'Customers'|'Map'|'Industry'|'World & space'|'Deployment'|'Results' }
  | { kind: 'task'; task: StudioTaskId }
  | { kind: 'data-catalog' }
  | { kind: 'operational-logs' }
  | { kind: 'utility'; utility: 'results' | 'queued-changes' };

export interface StudioMenuAction {
  id: string;
  label: string;
  description: string;
  target: StudioMenuTarget;
  /** A shortcut can have a stricter gate than its parent workspace. */
  panel?: StudioPanelId;
}

export interface StudioMenuEntry {
  id: string;
  label: string;
  description: string;
  keywords: string;
  workspace: StudioCanonicalScreen;
  target: StudioMenuTarget;
  actions: readonly StudioMenuAction[];
  /** The existing workbench gate, if any. Locked entries remain discoverable. */
  panel?: StudioPanelId;
  section?: { id: StudioSectionId; label: string };
}

interface MenuCopy { label?: string; description: string; keywords: string }
const PANEL_COPY = {
  'world-map': { label: 'Region map', description: 'Inspect jurisdictions, owned sites and regional access.', keywords: 'world region map access sites laws pressure' },
  'world-governments': { label: 'Governments & law', description: 'Review laws, certify model versions and inspect regional grants.', keywords: 'government law policy certification grant jurisdiction access level audit' },
  'world-containment': { label: 'Safety & containment', description: 'Manage model corruption, the defender, factions and shared defence.', keywords: 'safety containment threat crisis defender restore accord envoy faction collective defence' },
  'world-crisis': { label: 'Crisis response', description: 'Find compromised models, affected products and the current containment response.', keywords: 'world crisis alerts compromised models sales billing repair threat defender' },
  'contracts-tenders': { label: 'Public tenders', description: 'Bid with a certified model and track public procurement deliveries.', keywords: 'government buyer tender procurement bidding programme deadline contracts and tenders' },
  'rival-intelligence': { description: 'Commission reports on rivals and inspect their saved estimates.', keywords: 'intelligence analyst fleet compliance roadmap bid estimates' },
  'development-plans': { description: 'Delegate data preparation, model training and evaluation within a fee budget, reserve and deadline.', keywords: 'automation automatic pipeline prepare train test evaluate delegate handoff plan budget deadline' },
  'model-challenges': { label: 'Certification exams', description: 'Seven exams on the Models screen: test combined skills, serving costs, memory, case retention and verified completion to earn lasting titles.', keywords: 'challenges research challenges applied frontier horizon benchmark difficulty trophy title achievement seven skills challenge systems cost memory retention verification' },
  data: { label: 'Datasets', description: 'Prepare data, acquire new sources, improve quality, and inspect skill coverage.', keywords: 'data desk buy purchase acquire curate curation marketplace advanced reasoning long context multimodal sources licenses' },
  'lab-projects': { label: 'Develop a model', description: 'Keep an objective, design an AI system, and choose manual or delegated development.', keywords: 'custom designer training bench foundation adaptation parameters sparsity budget recipes checkpoints replay curriculum retention experts stateful adaptive verification systems' },
  models: { label: 'Models', description: 'Every model in one table: see how good it is and what changed, compare versions, run the standard evaluation, pin or archive.', keywords: 'models evaluations scorecard pin archive housekeeping automatic evaluation library test station benchmark advanced reasoning long context multimodal held out report checkpoints behavior policy holdout' },
  fleet: { label: 'Where models work', description: 'On the Models screen: see where each model works, what it earns or saves, and the work and oversight it needs.', keywords: 'fleet slots assignments deployed models running cost risk oversight automation logs replace rollback retire specialist' },
  energy: { description: 'Compare spot electricity and fixed energy contracts, and review your bills.', keywords: 'electricity power spot contract tariff grid' },
  reliability: { label: 'Hardware reliability', description: 'Review hardware upkeep, usable capacity and previously funded outages.', keywords: 'condition wear overhaul maintenance maintain your hardware derate uptime rack upkeep paid outage repair' },
  sites: { label: 'Sites & regions', description: 'Compare regions and manage owned sites and campus construction.', keywords: 'region campus location map data center' },
  fabs: { label: 'Owned fabs', description: 'Build fabrication lines, quote rack batches, and supervise robot programs.', keywords: 'fabrication foundry yield robot automation batch' },
  'supply-chain': { description: 'Buy regional materials, track your stock, and ship it between regions.', keywords: 'materials construction kits fabrication substrate markets logistics freight shipments regional inventory' },
  'cloud-sales': { label: 'Cloud capacity sales', description: 'Commit spare owned compute to cloud tenders or offer it on the spot market.', keywords: 'tenant resale tender spot sell capacity cloud and api sales' },
  'sandboxes-trials': { label: 'Technology trials', description: 'Prove an experimental discovery with a paid trial on an exact tested model, from its row in Discoveries.', keywords: 'trial pilot controlled replication experiment experimental proof prove' },
  'patents-licensing': { description: 'File discoveries and review licence offers, receipts and research agreements.', keywords: 'patent licence license royalty intellectual property rival' },
  consortiums: { description: 'Review shared research and join an eligible consortium.', keywords: 'consortium shared research collaborators partners matching' },
  'public-trust': { description: 'Review public trust, incidents, and available responses.', keywords: 'trust reputation incidents safety complaints harmful confident errors refusals outage investigate compensate monitoring' },
  people: { label: 'Team', description: 'Recruit specialists and see the work points your team produces each week.', keywords: 'staff hire hiring employees wages salary roles points assignment allocation onboarding' },
  compute: { label: 'Compute & cloud rental', description: 'Allocate GPUs to projects and services, or rent and release cloud capacity.', keywords: 'compute rack allocation rent rental capacity gpu memory cu cuw mu serving development research' },
  capacity: { label: 'Capacity', description: 'See the compute you have and what limits it, change rental and allocation in one step, and review costs, forecasts and cloud sales.', keywords: 'resource plan resources planner plan week next week staffing allocation rent rental cloud gpu forecast utilization costs' },
  product: { label: 'Offers', description: 'Every Basic Chat and Developer API offer in one table: what limits growth, price and billing, and changing an offer’s model safely.', keywords: 'offers basic chat consumer chat developer api launch deploy new offer price allowance billing invoices usage pause resume retire growth demand feedback efficiency private appliance' },
  'release-desk': { label: 'Change a model', description: 'Replace an offer’s model: swap it now, or roll it out safely with a rehearsal, a live test and automatic rollback.', keywords: 'release desk launch promotion rollback deployment telemetry canary rehearsal safe rollout swap replace model' },
  research: { description: 'Browse discovery requirements, start research, and review completed methods.', keywords: 'catalog methods discovery prerequisites technology unlock r1 evaluation r3 automation' },
  'research-programs': { label: 'Architecture program', description: 'Repeat architecture research from Discoveries to unlock Edge and Frontier families and raise design potential.', keywords: 'architecture program repeatable edge frontier families potential level' },
  accreditation: { label: 'Accreditation', description: 'Fund independent systems experiments that earn accreditation and more interest from matching customers.', keywords: 'accreditation systems experiments efficient persistent verified pilot production fleet constraints programs interest customers' },
  'deployment-variants': { label: 'Deployment variants', description: 'On the selected model in Models: create compressed or compact-memory versions of a tested model, and install the adapter bank.', keywords: 'compression memory format variant deployment adapter bank quantization serving' },
  'applied-research': { label: 'Research applications', description: 'Each discovery shows how to use it in its own row in Discoveries.', keywords: 'applications apply discovery' },
  market: { label: 'Market & rivals', description: 'See forecastable demand opportunities, rival plans, and the wider market for your products.', keywords: 'rivals competitors competition market share trust opportunity forecast demand calendar plans' },
  'developer-api': { description: 'Your API offers: token pricing, billing, batch work, feedback and service safeguards.', keywords: 'developer api tokens billing batch inference scheduler assured api guardrails feedback review' },
  'business-commitments': { label: 'Business customers', description: 'Serve document customers, install retrieval, and manage business contracts and licenses.', keywords: 'enterprise documents retrieval rag license contracts renew invoices private deployment' },
  'customer-briefs': { description: 'Choose a client brief, review its requirements, and deliver a qualifying model.', keywords: 'clients delivery contract deadline tasks rewards renewable systems expert continuity memory verified' },
  agents: { label: 'Agent workflows', description: 'Configure agent jobs, tool permissions, verification, and workflow recovery.', keywords: 'support tools checker bounded agent recovery job workflow verification outcomes' },
  business: { label: 'Finances & company', description: 'Review cash, income, operating costs, bills, and your company name.', keywords: 'money overview ledger finances financial cash budget wages balance income rename bills arrears loan equity investors dividend ownership covenant' },
  infrastructure: { label: 'Racks & facilities', description: 'Buy GPUs and manage racks, facilities, power, cooling, and relocation.', keywords: 'hardware rack data center datacenter facility power cooling retrofit relocate infrastructure' },
  chips: { label: 'Chips & networking', description: 'Design chips, arrange fabrication, and connect compatible GPUs with fast fabric.', keywords: 'fabric fabrication custom silicon chip foundry networking network sparse hardware sales' },
  'compute-costs': { description: 'Inspect what compute costs your company and where resources are being used.', keywords: 'gpu billing bill expenses utilization consumption costs budget' },
  'capacity-forecast': { description: 'Estimate future capacity needs before committing to more infrastructure.', keywords: 'forecast projection planning future capacity cost compute demand' },
  campaign: { label: 'Chapters & ambitions', description: 'Choose a chapter, track its lasting milestones, and work toward company endings.', keywords: 'campaign goals chapter milestone ambitions ending achievements objective focus' },
  'company-log': { label: 'Journal', description: 'Read your company’s recent decisions, completed work, and important events.', keywords: 'journal history log events decisions timeline' },
  save: { description: 'Save, export, import, recover a company, or manage this browser session.', keywords: 'load backup restore recovery export import file session control new company reset' },
  'synthetic-data': { description: 'Generate examples from a teacher model, audit them, and prepare a training curriculum.', keywords: 'synthetic teacher generate generation audit curriculum quality' },
  'model-corpus-compare': { label: 'Compare models & data', description: 'Tick two to four models in the Models table to compare them, and compare training data coverage and sources.', keywords: 'compare comparison corpus corpora dataset skills benchmark source lineage' },
  campus: { description: 'Develop your campus, specialize sites, and plan successor chips.', keywords: 'campus site specialization successor chip data center facilities' },
} satisfies Record<StudioPanelId, MenuCopy>;

const TASK_COPY = {
  'world-certification': 'Choose a jurisdiction and an audited model version.',
  'world-safety': 'Review exposed models, current threats and shared defence.',
  'procurement-bid': 'Choose a certified model and review a public bid.',
  'research-consortium': 'Review eligible models, dues and matched research.',
  'commission-intelligence': 'Choose a rival and the question for your analyst.',
  'energy-decision': 'Compare electricity rates and choose a 13-, 26-, or 52-week term.',
  'reliability-decision': 'Review hardware upkeep and the dates of past or paid overhauls.',
  'site-decision': 'Choose a region and review a site or campus build.',
  'supply-chain': 'Compare regional prices, buy materials or plan a freight shipment.',
  'fab-decision': 'Choose an active site for a new fab or quote a batch on an existing line.',
  'cloud-sale': 'Review an owned pool for a tender or a standing spot offer.',
  'sandbox-run': 'Qualify an exact tested model in the factory test before it automates a fab.',
  'technology-trial': 'Open an experimental discovery and prove it with a paid trial on an exact model.',
  'file-patent': 'Choose a completed technology and review its filing fee and term.',
  'license-patent': 'Compare rival interest, weekly royalties and terms before licensing your patent.',
  'fill-slot': 'Choose an evaluated model for a job and set its compute limit and oversight.',
  'respond-incident': 'Investigate or compensate for an incident before its response window closes.',
  'raise-capital': 'Compare a term loan and the next equity round.',
  'development-plan': 'Choose data and a design, set limits, and delegate preparation, training and evaluation.',
  'model-challenge': 'Choose an eligible model for a harder paid challenge and a lasting achievement.',
  'prepare-data': 'Choose a dataset and schedule its preparation for training.',
  'train-model': 'Choose a base, data, and training method, or design your own model.',
  'evaluate-model': 'Select a saved model and the evaluation suite you want to run.',
  'manage-model-library': 'Rename or archive saved versions and queue evaluation batches.',
  'launch-basic-chat': 'Choose a qualified model and set the terms for your first chat service.',
  'manage-basic-chat': 'Change the model, price, allowance, or status of an existing chat service.',
  staffing: 'Review your staff and the work your team can support.',
  'plan-week': 'Review project needs and plan next week’s people and compute.',
  'research-method': 'Choose a discovery and check its costs and prerequisites.',
  'research-program': 'Fund an efficient, persistent, or verified systems experiment to earn customer accreditation.',
  'architecture-research': 'Repeat research to unlock Edge and Frontier families. Start after Evaluation suite (R1).',
  'apply-research': 'Create a compressed or compact-memory version of a tested model.',
  'synthetic-data': 'Choose a teacher and produce new examples for a training curriculum.',
  'release-decision': 'Prepare, promote, monitor, or roll back a product release.',
  'compute-decision': 'Review compute allocation and rented capacity together.',
  'infrastructure-decision': 'Choose GPU racks, facilities, or infrastructure upgrades.',
  'chip-decision': 'Plan chip development, fabrication, and GPU networking.',
  'campus-decision': 'Choose a site specialization or a successor chip project.',
  'api-decision': 'Configure API service, pricing, batch work, and safeguards.',
  'business-decision': 'Choose business services, retrieval, contracts, or licensing terms.',
  'customer-brief': 'Inspect client requirements and select the model you will deliver.',
  'agent-decision': 'Choose an agent workflow, model, tools, and verification rules.',
  'company-decision': 'Review company finances and editable company details.',
  'compute-cost-decision': 'Inspect your current resource costs and their drivers.',
  'forecast-decision': 'Compare assumptions about future demand and capacity.',
  'hire-staff': 'Choose a specialist and review hiring cost, payroll, and onboarding.',
  'assign-staff': 'See the work points each specialist contributes automatically.',
  'allocate-compute': 'Set how much compute goes to serving, development, and research.',
  'rent-compute': 'Choose how much cloud capacity to rent and check the weekly bill.',
} satisfies Record<StudioTaskId, string>;

export const STUDIO_MENU_GROUPS: readonly { id: StudioCanonicalScreen; label: string; description: string }[] = [
  ...STUDIO_DESTINATIONS,
  { id: 'save', label: 'Save & session', description: 'Protect your progress and manage this browser session.' },
];

/** Old routes remain valid. The directory groups them under the feature where
 * the player can make the whole decision, instead of showing each form twice. */
const PANEL_FEATURES: Partial<Record<StudioPanelId, string>> = {
  'rival-intelligence': 'panel:market',
  'development-plans': 'screen:projects',
  research: 'screen:research',
  'research-programs': 'screen:research',
  'applied-research': 'screen:research',
  'sandboxes-trials': 'screen:research',
  compute: 'panel:capacity',
  'compute-costs': 'panel:capacity',
  'capacity-forecast': 'panel:capacity',
  'developer-api': 'panel:product',
  'release-desk': 'panel:product',
};
const TASK_FEATURES: Partial<Record<StudioTaskId, string>> = {
  'development-plan': 'panel:lab-projects',
  'architecture-research': 'screen:research',
  'technology-trial': 'screen:research',
  'plan-week': 'panel:capacity',
};

function panelAction(panel: StudioPanelId, label?: string): StudioMenuAction {
  const copy: MenuCopy = PANEL_COPY[panel];
  return { id: 'panel:' + panel, label: label ?? copy.label ?? STUDIO_PANEL_TITLES[panel],
    description: copy.description, target: { kind: 'panel', panel }, panel };
}

function taskAction(task: StudioTaskId, label?: string): StudioMenuAction {
  const owner = STUDIO_TASKS[task].owner;
  return { id: 'task:' + task, label: label ?? STUDIO_TASKS[task].title, description: TASK_COPY[task],
    target: { kind: 'task', task }, ...(owner === 'planner' ? {} : { panel: owner }) };
}

const ACTION_ALIASES: Readonly<Record<string, readonly string[]>> = {
  'panel:compute': ['allocate compute', 'rent or release compute', 'rent compute', 'compute allocation', 'cloud rental'],
  'panel:compute-costs': ['compute billing'],
  'panel:product': ['billing', 'offer billing', 'invoices', 'offers'],
  'panel:release-desk': ['release desk', 'safe rollout', 'replace model'],
  'panel:capacity-forecast': ['forecast capacity'],
  'task:evaluate-model': ['evaluate model', 'model evaluation', 'run evaluation'],
  // Old names of places that moved keep finding their new owners.
  'task:sandbox-run': ['sandboxes', 'sandbox', 'factory sandbox', 'run a sandbox'],
  'task:technology-trial': ['sandboxes & trials', 'run a trial', 'technology trial'],
  'task:architecture-research': ['research programs', 'architecture research'],
  'task:hire-staff': ['ai staff', 'run supervisor', 'research assistant', 'data curator'],
  'panel:reliability': ['maintain your hardware', 'hardware maintenance'],
  'panel:models': ['automatic evaluation', 'automatic housekeeping', 'automatic archiving'],
  'data-catalog': ['buy data', 'browse data catalog', 'buy datasets', 'purchase data'],
};

/** Shortcuts are the distinct decisions within a feature. Generic "manage"
 * task names remain search aliases without becoming another visible row. */
const FEATURE_ACTIONS: Readonly<Record<string, readonly StudioMenuAction[]>> = {
  'panel:customer-briefs': [
    ...(['Map','Deployment','Results','Industry','World & space'] as const).map((marketView,i)=>({
      id:'regional-'+i,label:['Global markets','Regional deployments','Regional results','Regional industry','World & space'][i],
      description:['Browse the eight regional markets, buyers and competitors.','Configure routing, fallback and local pricing.','Compare profit, renewals and missed service.','Manage suppliers, inference campuses, leases and hardware.','Build the orbital network, explore beyond Earth and choose a company ending.'][i],
      target:{kind:'panel' as const,panel:'customer-briefs' as const,market:'north-america' as const,marketView}
    })),
    ...REGIONS.map(market=>({id:'buyer-'+market,label:TERRITORIES[market].buyer+' · '+market.split('-').map(w=>w[0].toUpperCase()+w.slice(1)).join(' '),
      description:'Review regional buyer promises, rival bids and renewals.',
      target:{kind:'panel' as const,panel:'customer-briefs' as const,market,marketView:'Customers' as const}}))
  ],
  'panel:market': [panelAction('rival-intelligence', 'Rival intelligence')],
  'panel:energy': [taskAction('energy-decision')],
  'panel:sites': [taskAction('site-decision')],
  'panel:supply-chain': [taskAction('supply-chain')],
  'panel:fabs': [taskAction('fab-decision')],
  'panel:cloud-sales': [taskAction('cloud-sale')],
  'panel:patents-licensing': [taskAction('file-patent', 'File a patent'), taskAction('license-patent', 'License a patent')],
  'panel:fleet': [taskAction('fill-slot'), taskAction('sandbox-run', 'Fab qualification test')],
  'panel:public-trust': [taskAction('respond-incident')],
  'panel:business': [taskAction('raise-capital', 'Loans & equity')],
  'screen:research': [panelAction('research', 'Open catalog'), taskAction('technology-trial', 'Prove a technology'), taskAction('architecture-research', 'Architecture program')],
  'panel:accreditation': [taskAction('research-program', 'Systems experiment')],
  'panel:deployment-variants': [taskAction('apply-research', 'Create a variant')],
  'panel:lab-projects': [taskAction('train-model', 'Manual development'), taskAction('development-plan', 'Delegated development')],
  'panel:data': [
    { id: 'data-catalog', label: 'Data catalog', description: 'Browse and buy new training datasets.', target: { kind: 'data-catalog' }, panel: 'data' },
    { id: 'operational-logs', label: 'Operational logs', description: 'Review operational logs and package them as training data.', target: { kind: 'operational-logs' }, panel: 'data' },
    taskAction('prepare-data'),
  ],
  'panel:models': [taskAction('evaluate-model'), taskAction('manage-model-library')],
  'panel:people': [taskAction('hire-staff'), taskAction('assign-staff')],
  'panel:product': [panelAction('developer-api', 'Developer API'), panelAction('release-desk', 'Change a model')],
  'panel:capacity': [panelAction('compute', 'Change capacity'), panelAction('capacity-forecast', 'Forecast'), panelAction('compute-costs', 'Costs')],
};

function createMenuEntries(): StudioMenuEntry[] {
  const screens: StudioMenuEntry[] = [
    { id: 'screen:studio', label: 'Studio home', description: 'Return to your room, current goal, and pinned projects.', keywords: 'home room garage next goal', workspace: 'studio', target: { kind: 'screen', screen: 'studio' }, actions: [] },
    { id: 'screen:projects', label: 'Work queue', description: 'See running, blocked, completed, and scheduled work, including delegated development plans.', keywords: 'projects queue progress pending work development plans', workspace: 'projects', target: { kind: 'screen', screen: 'projects' }, actions: [] },
    { id: 'screen:research', label: 'Discoveries', description: 'Explore every discovery, its prerequisites, and what it unlocks.', keywords: 'research pathways tree map technology branches discovery discoveries catalog era industrial general intelligence frontier milestone', workspace: 'research', target: { kind: 'screen', screen: 'research' }, actions: [] },
  ];
  const utilities: StudioMenuEntry[] = [
    { id: 'utility:results', label: 'Results', description: 'Review completed work, reports, and decisions awaiting review.', keywords: 'lab notebook finished work completed reports view results', workspace: 'projects', target: { kind: 'utility', utility: 'results' }, actions: [] },
    { id: 'utility:queued-changes', label: 'Queued changes', description: 'Review changes scheduled for the next week, or withdraw one before it applies.', keywords: 'view queued changes pending changes withdraw command queue next week', workspace: 'projects', target: { kind: 'utility', utility: 'queued-changes' }, actions: [] },
  ];
  const panels = (Object.keys(STUDIO_PANEL_TITLES) as StudioPanelId[]).filter(panel => !PANEL_FEATURES[panel]).map((panel): StudioMenuEntry => {
    const copy: MenuCopy = PANEL_COPY[panel];
    return { id: 'panel:' + panel, label: copy.label ?? STUDIO_PANEL_TITLES[panel], description: copy.description,
      keywords: copy.keywords, workspace: getStudioDestinationForPanel(panel), target: { kind: 'panel', panel }, panel, actions: [] };
  });
  const entries = [...screens, ...panels, ...utilities];
  const byId = new Map(entries.map(entry => [entry.id, entry]));
  for (const panel of Object.keys(STUDIO_PANEL_TITLES) as StudioPanelId[]) {
    const entry = byId.get(PANEL_FEATURES[panel] ?? 'panel:' + panel)!;
    const copy: MenuCopy = PANEL_COPY[panel];
    entry.keywords += ' ' + [STUDIO_PANEL_TITLES[panel], copy.label, copy.description, copy.keywords].filter(Boolean).join(' ');
  }
  for (const task of Object.keys(STUDIO_TASKS) as StudioTaskId[]) {
    const owner = STUDIO_TASKS[task].owner;
    const feature = TASK_FEATURES[task] ?? (owner === 'planner' ? 'panel:capacity' : PANEL_FEATURES[owner] ?? 'panel:' + owner);
    const entry = byId.get(feature)!;
    entry.keywords += ' ' + STUDIO_TASKS[task].title + ' ' + TASK_COPY[task];
  }
  return entries.map(entry => {
    const actions = FEATURE_ACTIONS[entry.id] ?? [];
    const section = entrySections.get(entry.id);
    return section ? { ...entry, actions, section: { id: section.id, label: section.label } } : { ...entry, actions };
  });
}

/** The menu entry that represents a section member: the workspace board's
 * screen, or the canonical feature a panel belongs to. */
function memberEntryId(section: StudioSection, member: StudioSectionMember): string {
  return member === 'board' ? 'screen:' + section.workspace : PANEL_FEATURES[member] ?? 'panel:' + member;
}

const entrySections = new Map<string, StudioSection>([
  ...STUDIO_SECTIONS.flatMap(section => [...section.members, ...section.redirects].map(member => [memberEntryId(section, member), section] as const)),
  ['utility:results', getStudioSection('work-queue')], ['utility:queued-changes', getStudioSection('work-queue')],
]);

export const STUDIO_MENU_ENTRIES: readonly StudioMenuEntry[] = createMenuEntries();
const entriesById = new Map(STUDIO_MENU_ENTRIES.map(entry => [entry.id, entry]));

/** One workspace section with the directory rows it holds, in sub-row order. */
export interface StudioWorkspaceMenuSection {
  id: StudioSectionId;
  label: string;
  description: string;
  section: StudioSection;
  entries: readonly StudioMenuEntry[];
}

const workspaceMenuSections = new Map<StudioCanonicalScreen, StudioWorkspaceMenuSection[]>();
for (const section of STUDIO_SECTIONS) {
  const ids = [...new Set(section.members.map(member => memberEntryId(section, member)))];
  const row: StudioWorkspaceMenuSection = { id: section.id, label: section.label, description: section.description, section, entries: ids.map(id => entriesById.get(id)!) };
  workspaceMenuSections.set(section.workspace, [...workspaceMenuSections.get(section.workspace) ?? [], row]);
}

export function getStudioWorkspaceMenuSections(screen: StudioScreen): readonly StudioWorkspaceMenuSection[] {
  return workspaceMenuSections.get(getStudioScreenTarget(screen).screen) ?? [];
}

const MEMBER_LABELS: Partial<Record<StudioSectionMember, string>> = { capacity: 'Capacity' };

/** The visible name of one member link in a section's sub-row. A member that
 * is a shortcut of another feature uses that shortcut's name. */
export function getStudioSectionMemberLabel(section: StudioSection, member: StudioSectionMember): string {
  if (member === 'board') return section.id === 'discoveries' ? 'All discoveries' : section.label;
  const named = MEMBER_LABELS[member];
  if (named) return named;
  const entry = entriesById.get('panel:' + member);
  if (entry) return entry.label;
  return entriesById.get(memberEntryId(section, member))?.actions.find(action => action.panel === member && action.target.kind === 'panel')?.label
    ?? STUDIO_PANEL_TITLES[member];
}

export interface StudioMenuFilter {
  query?: string;
  workspace?: StudioCanonicalScreen | 'all';
}

export interface StudioMenuResult {
  id: string;
  label: string;
  description: string;
  target: StudioMenuTarget;
  workspace: StudioCanonicalScreen;
  workspaceLabel: string;
  groupLabel: string;
  path: string;
  panel?: StudioPanelId;
  entry: StudioMenuEntry;
  action?: StudioMenuAction;
}

const workspaceLabels = new Map(STUDIO_MENU_GROUPS.map(group => [group.id, group.label]));

const resultsById = new Map<string, StudioMenuResult>();
for (const entry of STUDIO_MENU_ENTRIES) {
  const workspaceLabel = workspaceLabels.get(entry.workspace) ?? '';
  const groupLabel = entry.section?.label ?? workspaceLabel;
  const path = groupLabel === workspaceLabel ? workspaceLabel : `${workspaceLabel} › ${groupLabel}`;
  for (const item of [entry, ...entry.actions]) {
    const { id, label, description, target, panel } = item;
    resultsById.set(id, { id, label, description, target, workspace: entry.workspace, workspaceLabel, groupLabel, path,
      ...(panel ? { panel } : {}), entry, ...(item === entry ? {} : { action: item }) });
  }
}

export function getStudioMenuResult(id: string): StudioMenuResult | undefined {
  return resultsById.get(id);
}

export function isRetainableStudioMenuResult(result: StudioMenuResult, forList: 'favorites' | 'recents' = 'favorites'): boolean {
  const { target } = result;
  if (target.kind === 'utility') return target.utility === 'queued-changes' || forList === 'recents';
  return target.kind === 'screen' || target.kind === 'panel' && target.panel !== 'save';
}

export function getStudioActiveMenuResult(screen: StudioScreen, panel: StudioPanelId | null, {
  queueView, activeTask,
}: { queueView?: 'jobs' | 'plans' | 'queued'; activeTask?: StudioTaskId | null } = {}): StudioMenuResult | undefined {
  const home = getStudioScreenTarget(screen);
  if (home.screen === 'projects' && (!panel || panel === 'development-plans') && queueView === 'queued')
    return getStudioMenuResult('utility:queued-changes');
  if (home.screen === 'research' && activeTask === 'architecture-research') return getStudioMenuResult('task:architecture-research');
  const activePanel = panel ?? home.panel;
  if (activePanel) return getStudioMenuResult('panel:' + activePanel) ?? getStudioMenuResult(PANEL_FEATURES[activePanel] ?? '');
  return getStudioMenuResult('screen:' + home.screen);
}

function normalize(value: string): string {
  return value.toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
}

function matchesWords(text: string, words: readonly string[]): boolean {
  return words.every(word => text.includes(word));
}

/** All query words must match, regardless of order. Filters never mutate the
 * registry or remove unavailable features from the catalog. */
export function findStudioMenuEntries({ query = '', workspace = 'all' }: StudioMenuFilter = {}): StudioMenuEntry[] {
  const words = normalize(query).split(/\s+/).filter(Boolean);
  return STUDIO_MENU_ENTRIES.filter(entry => {
    if (workspace !== 'all' && entry.workspace !== workspace) return false;
    const result = resultsById.get(entry.id)!;
    const text = normalize([entry.label, entry.description, entry.keywords, result.workspaceLabel,
      ...entry.actions.flatMap(action => [action.label, action.description, ...(ACTION_ALIASES[action.id] ?? [])])].join(' '));
    const groupWords = normalize(result.groupLabel).split(/\s+/);
    return words.every(word => text.includes(word) || groupWords.includes(word));
  });
}

function matchScore(result: StudioMenuResult, query: string, words: readonly string[]): number {
  const { id, label, description, target, action, entry } = result;
  if (normalize(label) === query) return 5;
  const alias = target.kind === 'panel' ? STUDIO_PANEL_TITLES[target.panel] : target.kind === 'task' ? STUDIO_TASKS[target.task].title : '';
  const aliases = [alias, ...(ACTION_ALIASES[id] ?? [])].map(normalize);
  if (aliases.includes(query)) return 4;
  if (matchesWords([normalize(label), ...aliases].join(' '), words)) return 3;
  if (action) return 0;
  if (matchesWords(normalize(description), words)) return 2;
  return matchesWords(normalize([entry.keywords, description, result.workspaceLabel, result.groupLabel].join(' ')), words) ? 1 : 0;
}

/** Each feature contributes its best matching destination or shortcut. */
export function rankStudioMenuResults({ query = '', workspace = 'all' }: StudioMenuFilter = {}): StudioMenuResult[] {
  const normalized = normalize(query), words = normalized.split(/\s+/).filter(Boolean);
  return findStudioMenuEntries({ query, workspace }).map(entry => {
    let result = resultsById.get(entry.id)!;
    let score = normalized ? matchScore(result, normalized, words) : 0;
    if (normalized) for (const action of entry.actions) {
      const shortcut = resultsById.get(action.id)!;
      const actionScore = matchScore(shortcut, normalized, words);
      if (actionScore > score) { result = shortcut; score = actionScore; }
    }
    return { result, score };
  }).sort((first, second) => second.score - first.score).map(row => row.result);
}
