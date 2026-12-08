import { CONTENT } from '../content/catalog';
import { SLOT_DEFINITIONS } from '../content/slots';
import { RESOURCE_SCALE as U, type GameState, type ModelVersion } from '../contracts/types';
import type { SlotId, SlotReceipt } from '../contracts/fleet';
import { isRetiredSlot } from '../contracts/fleet';
import { mulDiv } from '../core/math';
import { isCapabilitySuite } from '../modules/evaluation-classification';
import { slotCorruptionBps, slotDimensions, slotEligibility, slotFitBps } from '../modules/slot-math';
import { incidentExposureActive, productIncidentRates } from '../modules/incidents';
import { activeRoutingInstallation } from '../modules/calibrated-routing';
import { productRuntimeActive } from '../modules/product-runtime-availability';
import { manualModelOffline } from '../modules/world-model-availability';

function indexByModel<T>(items: Iterable<T>, modelId: (item: T) => string | undefined) {
  const index = new Map<string, T[]>();
  for (const item of items) {
    const id = modelId(item);
    if (id === undefined) continue;
    const group = index.get(id);
    if (group) group.push(item);
    else index.set(id, [item]);
  }
  return index;
}

export function getSlotCandidates(game: GameState, slotId: SlotId) {
  if (isRetiredSlot(slotId)) return [];
  const companyId = game.playerCompanyId;
  const reports = Object.values(game.slices.models.reports).filter(report => report.companyId === companyId && report.heldOut === true && isCapabilitySuite(report.suiteId))
    .sort((a, b) => b.week - a.week || a.id.localeCompare(b.id));
  const byModel = indexByModel(reports, report => report.modelId);
  return Object.values(game.slices.models.versions).filter(model => model.companyId === companyId).map(model => {
    let report, reason: string | null = 'Run a held-out capability test on this exact version.';
    for (const candidate of byModel.get(model.id) ?? []) {
      const issue = slotEligibility(game, companyId, slotId, model.id, candidate.id);
      if (!report || issue === null) { report = candidate; reason = issue; }
      if (issue === null) break;
    }
    return { model, report, fitBps: slotFitBps(SLOT_DEFINITIONS[slotId], slotDimensions(game, model), slotCorruptionBps(game, model.id)), reason };
  }).sort((a, b) => Number(!!a.reason) - Number(!!b.reason) || b.fitBps - a.fitBps || a.model.name.localeCompare(b.model.name));
}

export function getFleetModelViews(game: GameState, models: readonly ModelVersion[]) {
  const owner = game.playerCompanyId;
  const { fleet, products, agents, models: lab } = game.slices;
  const byAssignments = indexByModel(Object.values(fleet.assignments).filter(item => item.companyId === owner), item => item.modelId);
  const activeAgents = new Set(agents.activeJobIds);
  const byAgents = indexByModel(Object.values(agents.jobs).filter(job => job.companyId === owner && activeAgents.has(job.id)), job => job.model.id);
  const byCanaries = indexByModel(Object.values(products.canaryReleases ?? {}).filter(canary => canary.companyId === owner
    && (canary.status === 'scheduled' || canary.status === 'collecting')), canary => canary.candidateModelId);
  const byReports = indexByModel(Object.values(lab.reports).filter(report => report.companyId === owner), report => report.modelId);
  const byIncidents = indexByModel(Object.values(fleet.incidents).filter(incident => incident.companyId === owner), incident => incident.source.modelId);
  const byArchive = indexByModel(fleet.archive.filter(row => row.companyId === owner), row => row.modelId);
  const offers = Object.values(products.offers).filter(offer => offer.companyId === owner && offer.retiredWeek === undefined)
    .map(offer => ({ offer, running: productRuntimeActive(game, offer) }));
  const indexedOffers = offers.flatMap(({ offer, running }) => {
    const deployed = products.deployments[offer.deploymentId]?.modelId;
    const ids = new Set([deployed, offer.publicModelId]);
    return [...ids].map(modelId => ({ modelId, offer, running }));
  });
  const byOffers = indexByModel(indexedOffers, entry => entry.modelId);
  const indexedRoutes = offers.flatMap(({ offer, running }) => {
    const modelId = activeRoutingInstallation(game, offer, true)?.secondaryModelId;
    return modelId ? [{ modelId, offer, running: running && !manualModelOffline(game, modelId) }] : [];
  });
  const byRoutes = indexByModel(indexedRoutes, entry => entry.modelId);
  const riskActive = incidentExposureActive(game, owner, game.week);
  return models.map(model => ({ model, details: getFleetModelView(game, model, {
    assignments: byAssignments.get(model.id) ?? [], offers: byOffers.get(model.id) ?? [], routes: byRoutes.get(model.id) ?? [],
    agents: byAgents.get(model.id) ?? [], canaries: byCanaries.get(model.id) ?? [], reports: byReports.get(model.id) ?? [],
    incidents: byIncidents.get(model.id) ?? [], archive: byArchive.get(model.id) ?? [], riskActive,
  }) }));
}

function getFleetModelView(game: GameState, model: ModelVersion, grouped: {
  assignments: GameState['slices']['fleet']['assignments'][string][];
  offers: { offer: GameState['slices']['products']['offers'][string]; running: boolean }[];
  routes: { offer: GameState['slices']['products']['offers'][string]; running: boolean }[];
  agents: GameState['slices']['agents']['jobs'][string][];
  canaries: NonNullable<GameState['slices']['products']['canaryReleases']>[string][];
  reports: GameState['slices']['models']['reports'][string][];
  incidents: GameState['slices']['fleet']['incidents'][string][];
  archive: GameState['slices']['fleet']['archive'];
  riskActive: boolean;
}) {
  const owner = game.playerCompanyId;
  const { routes, agents, canaries, reports } = grouped;
  const assignments = grouped.assignments.filter(item => !isRetiredSlot(item.slotId));
  const retiredAssignments = grouped.assignments.filter(item => isRetiredSlot(item.slotId));
  const receipts = assignments.flatMap(item => {
    const receipt = game.slices.fleet.receipts[item.id];
    return receipt?.modelId === model.id && receipt.week === game.week ? [receipt] : [];
  });
  const offers = grouped.offers.map(entry => entry.offer);
  const primaryOffers = offers.filter(offer => game.slices.products.deployments[offer.deploymentId]?.modelId === model.id);
  const usage = primaryOffers.flatMap(offer => {
    const receipt = game.slices.products.lastUsage[offer.id];
    return receipt?.week === game.week ? [receipt] : [];
  });
  const incidents = [...grouped.incidents].sort((a, b) => b.week - a.week || a.id.localeCompare(b.id));
  const archive = [...grouped.archive].reverse();
  const sum = (read: (receipt: SlotReceipt) => number) => receipts.reduce((total, receipt) => total + read(receipt), 0);
  const staffSavings = receipts.reduce((total, receipt) => {
    const assignment = game.slices.fleet.assignments[receipt.assignmentId], slot = SLOT_DEFINITIONS[assignment.slotId];
    if (slot.unit !== 'data-staff' && slot.unit !== 'research-staff') return total;
    const applied = receipt.effects.reduce((sum, effect) => sum + ('staffWeeks' in effect ? effect.staffWeeks : 0), 0);
    const salary = CONTENT.staff.find(role => role.id === slot.baselineRole)?.weeklyCents ?? 0;
    return total + mulDiv(applied, salary, U);
  }, 0);
  const supportSavings = receipts.reduce((total, receipt) => total + receipt.effects.reduce((sum, effect) => {
    if (effect.kind !== 'support-coverage') return sum;
    const offer = game.slices.products.offers[effect.productId];
    const price = offer ? game.slices.products.contracts[offer.contractId]?.weeklyPriceCents ?? 0 : 0;
    return sum + mulDiv(mulDiv(effect.accounts, CONTENT.firstSale.churnBps * price, 10000), effect.reliefBps, 10000);
  }, 0), 0);
  const monitoring = game.slices.fleet.receipts[owner + ':service-monitor'];
  const productRisk = grouped.riskActive ? usage.reduce((total, receipt) => {
    const offer = game.slices.products.offers[receipt.productId];
    const covered = monitoring?.week === game.week ? monitoring.effects.find(effect => effect.kind === 'monitor-coverage' && effect.productId === offer.id) : undefined;
    const rates = productIncidentRates(model, receipt, offer.kind, covered?.kind === 'monitor-coverage' ? covered.reductionBps : 0);
    return total + Object.values(rates).reduce((sum, rate) => sum + rate, 0);
  }, 0) : 0;
  const working = grouped.offers.some(entry => entry.running) || routes.some(route => route.running)
    || assignments.some(assignment => assignment.status === 'active') || agents.length > 0 || canaries.length > 0;
  return { assignments, retiredAssignments, receipts, offers, routes, agents, canaries, reports, incidents, archive, working: !manualModelOffline(game, model.id) && working,
    incomeCents: usage.reduce((total, receipt) => total + receipt.billedCents, 0), savingsCents: staffSavings + supportSavings,
    servingWork: sum(receipt => receipt.physicalCUw) + usage.reduce((total, receipt) => total + (receipt.tokens?.physicalWork ?? receipt.executedWork), 0),
    oversight: sum(receipt => receipt.oversightStaff), riskMicro: productRisk + sum(receipt => receipt.riskMicro) };
}

export type FleetModelView = ReturnType<typeof getFleetModelViews>[number];

/** A training checkpoint that nothing uses and nobody has tested. The Fleet
 * hides these by default; any assignment, product, route, job, canary or
 * saved test keeps a checkpoint listed. */
export function isIdleUntestedCheckpoint({ model, details }: FleetModelView): boolean {
  return model.status === 'checkpoint' && !details.working && details.reports.length === 0 && details.assignments.length === 0
    && details.retiredAssignments.length === 0 && details.offers.length === 0 && details.routes.length === 0
    && details.agents.length === 0 && details.canaries.length === 0;
}

/** The Fleet list: filtered, with working models first and the saved order kept within each group. */
export function getFleetListRows(views: readonly FleetModelView[], filters: { workingOnly: boolean; showCheckpoints: boolean; query: string }): FleetModelView[] {
  const query = filters.query.trim().toLocaleLowerCase('en-US');
  return views.filter(view => (!filters.workingOnly || view.details.working) && (filters.showCheckpoints || !isIdleUntestedCheckpoint(view))
    && (!query || [view.model.name, ...view.details.offers.map(offer => offer.name), ...view.details.routes.map(({ offer }) => offer.name),
      ...view.details.assignments.map(item => SLOT_DEFINITIONS[item.slotId].name)].some(value => value.toLocaleLowerCase('en-US').includes(query))))
    .sort((a, b) => Number(b.details.working) - Number(a.details.working));
}
