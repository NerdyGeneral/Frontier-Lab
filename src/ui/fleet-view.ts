import { CONTENT } from '../content/catalog';
import { SLOT_DEFINITIONS } from '../content/slots';
import { RESOURCE_SCALE as U, type GameState, type ModelVersion } from '../contracts/types';
import type { SlotId, SlotReceipt } from '../contracts/fleet';
import { mulDiv } from '../core/math';
import { isCapabilitySuite } from '../modules/evaluation-classification';
import { slotCorruptionBps, slotDimensions, slotEligibility, slotFitBps } from '../modules/slot-math';
import { incidentExposureActive, productIncidentRates } from '../modules/incidents';
import { activeRoutingInstallation } from '../modules/calibrated-routing';
import { productRuntimeActive } from '../modules/product-runtime-availability';
import { manualModelOffline } from '../modules/world-model-availability';

export function getSlotCandidates(game: GameState, slotId: SlotId) {
  const companyId = game.playerCompanyId;
  const reports = Object.values(game.slices.models.reports).filter(report => report.companyId === companyId && report.heldOut === true && isCapabilitySuite(report.suiteId))
    .sort((a, b) => b.week - a.week || a.id.localeCompare(b.id));
  return Object.values(game.slices.models.versions).filter(model => model.companyId === companyId).map(model => {
    const choices = reports.filter(report => report.modelId === model.id).map(report => ({ report, reason: slotEligibility(game, companyId, slotId, model.id, report.id) }));
    const eligible = choices.find(choice => choice.reason === null);
    return { model, report: eligible?.report ?? choices[0]?.report, fitBps: slotFitBps(SLOT_DEFINITIONS[slotId], slotDimensions(game, model), slotCorruptionBps(game, model.id)),
      reason: eligible ? null : choices[0]?.reason ?? 'Run a held-out capability test on this exact version.' };
  }).sort((a, b) => Number(!!a.reason) - Number(!!b.reason) || b.fitBps - a.fitBps || a.model.name.localeCompare(b.model.name));
}

export function getFleetModelView(game: GameState, model: ModelVersion) {
  const owner = game.playerCompanyId;
  const assignments = Object.values(game.slices.fleet.assignments).filter(item => item.companyId === owner && item.modelId === model.id);
  const receipts = assignments.flatMap(item => {
    const receipt = game.slices.fleet.receipts[item.id];
    return receipt?.modelId === model.id && receipt.week === game.week ? [receipt] : [];
  });
  const offers = Object.values(game.slices.products.offers).filter(offer => offer.companyId === owner && offer.retiredWeek === undefined
    && (game.slices.products.deployments[offer.deploymentId]?.modelId === model.id || offer.publicModelId === model.id));
  const routes = Object.values(game.slices.products.offers).filter(offer => offer.companyId === owner && offer.retiredWeek === undefined
    && activeRoutingInstallation(game, offer, true)?.secondaryModelId === model.id)
    .map(offer => ({ offer, running: !manualModelOffline(game, model.id) && productRuntimeActive(game, offer) }));
  const primaryOffers = offers.filter(offer => game.slices.products.deployments[offer.deploymentId]?.modelId === model.id);
  const usage = primaryOffers.flatMap(offer => {
    const receipt = game.slices.products.lastUsage[offer.id];
    return receipt?.week === game.week ? [receipt] : [];
  });
  const agents = Object.values(game.slices.agents.jobs).filter(job => job.companyId === owner && job.model.id === model.id && game.slices.agents.activeJobIds.includes(job.id));
  const canaries = Object.values(game.slices.products.canaryReleases ?? {}).filter(canary => canary.companyId === owner && canary.candidateModelId === model.id && (canary.status === 'scheduled' || canary.status === 'collecting'));
  const reports = Object.values(game.slices.models.reports).filter(report => report.companyId === owner && report.modelId === model.id);
  const incidents = Object.values(game.slices.fleet.incidents).filter(incident => incident.companyId === owner && incident.source.modelId === model.id).sort((a, b) => b.week - a.week || a.id.localeCompare(b.id));
  const archive = game.slices.fleet.archive.filter(row => row.companyId === owner && row.modelId === model.id).slice().reverse();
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
  const productRisk = incidentExposureActive(game, owner, game.week) ? usage.reduce((total, receipt) => {
    const offer = game.slices.products.offers[receipt.productId];
    const covered = monitoring?.week === game.week ? monitoring.effects.find(effect => effect.kind === 'monitor-coverage' && effect.productId === offer.id) : undefined;
    const rates = productIncidentRates(model, receipt, offer.kind, covered?.kind === 'monitor-coverage' ? covered.reductionBps : 0);
    return total + Object.values(rates).reduce((sum, rate) => sum + rate, 0);
  }, 0) : 0;
  const working = offers.some(offer => productRuntimeActive(game, offer)) || routes.some(route => route.running)
    || assignments.some(assignment => assignment.status === 'active') || agents.length > 0 || canaries.length > 0;
  return { assignments, receipts, offers, routes, agents, canaries, reports, incidents, archive, working: !manualModelOffline(game, model.id) && working,
    incomeCents: usage.reduce((total, receipt) => total + receipt.billedCents, 0), savingsCents: staffSavings + supportSavings,
    servingWork: sum(receipt => receipt.physicalCUw) + usage.reduce((total, receipt) => total + (receipt.tokens?.physicalWork ?? receipt.executedWork), 0),
    oversight: sum(receipt => receipt.oversightStaff), riskMicro: productRisk + sum(receipt => receipt.riskMicro) };
}
