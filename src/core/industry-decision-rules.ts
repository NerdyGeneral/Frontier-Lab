import { AUTOMATIONS } from '../content/slots';
import { ENERGY_RULES } from '../content/industry/energy-market';
import type { AutomationId, IndustrySlotId } from '../contracts/fleet';
import type { GameContent, GameState } from '../contracts/types';
import { getSiteEnvelope } from '../modules/compute-pools';
import { energyContractCovers } from '../modules/industry-energy';
import { conditionBand } from '../modules/industry-reliability';
import { getIndustrySlot } from '../modules/industry-slots';
import { isIndustryActive } from '../modules/industry-state';
import type { DecisionStopRule } from './decision-clock';

function automationCovers(state: GameState, slotId: IndustrySlotId, automationId: AutomationId, scopeId?: string): boolean {
  const slot = getIndustrySlot(state, state.playerCompanyId, slotId, scopeId);
  return !!slot?.funded && !!slot.assignment.automation[automationId] && slot.planningBps >= AUTOMATIONS[automationId].minPlanningBps;
}

function hasFabQueue(state: GameState, fabId: string): boolean {
  return Object.values(state.slices.industry.fabBatches).some(batch => batch.fabId === fabId
    && (batch.status === 'queued' || batch.status === 'fabricating'));
}

export function industryAssetTarget(assetKey: string): string {
  return '#reliability/' + assetKey.slice(0, assetKey.indexOf(':')) + '/' + encodeURIComponent(assetKey.slice(assetKey.indexOf(':') + 1));
}

function unmanagedCriticalAssets(state: GameState) {
  const owner = state.playerCompanyId, { compute, industry } = state.slices;
  const covered = new Set(Object.values(industry.overhauls).filter(order => order.companyId === owner
    && order.status === 'scheduled' && order.offlineWeek >= state.week).map(order => order.assetKey));
  return Object.values(industry.condition).flatMap(item => {
    if (item.companyId !== owner || covered.has(item.assetKey)) return [];
    const rack = item.assetKey.startsWith('rack:') ? compute.racks[item.assetKey.slice(5)] : undefined;
    const fab = item.assetKey.startsWith('fab:') ? industry.fabs[item.assetKey.slice(4)] : undefined;
    if (rack?.status !== 'installed' && (fab?.status !== 'active' || fab.paused)) return [];
    const band = conditionBand(item.conditionBps).label;
    if (band !== 'Degraded' && band !== 'Failing') return [];
    return [{ ...item, band, urgency: band === 'Failing' ? 2 : 1 }];
  });
}

function newCriticalWear(state: GameState, before: GameState) {
  const affected = unmanagedCriticalAssets(state).sort((a, b) => a.conditionBps - b.conditionBps || a.assetKey.localeCompare(b.assetKey));
  const worst = affected[0];
  if (!worst) return null;
  const previous = new Map(unmanagedCriticalAssets(before).map(asset => [asset.assetKey, asset.urgency]));
  // A critical severity already present in the operating fleet stays visible in Reliability.
  // Once those assets are addressed, another asset can raise a fresh stop at the same severity.
  const continuing = affected.some(asset => asset.urgency === worst.urgency && (previous.get(asset.assetKey) ?? 0) >= worst.urgency);
  if (continuing) return null;
  return { reason: `An operating asset is now ${worst.band.toLowerCase()}. Review its capacity and overhaul cost.`,
    target: industryAssetTarget(worst.assetKey) };
}

function coolingConstrained(state: GameState, siteId: string, content: GameContent): boolean {
  const envelope = getSiteEnvelope(state, siteId, content);
  return envelope.coolingDemand > envelope.coolingLimit;
}

export const INDUSTRY_DECISION_RULES: readonly DecisionStopRule[] = [
  { id: 'industry-cloud-delivery-missed', order: 2700, policy: 'service', check: state => {
    const contract = Object.values(state.slices.industry.cloudContracts).find(item => item.companyId === state.playerCompanyId
      && item.last?.week === state.week && item.last.deliveredCU < item.cu);
    return contract ? { reason: 'A compute tender missed its promised capacity. Review the delivered work and penalty.',
      target: '#cloud-sales/' + encodeURIComponent(contract.id) } : null;
  } },
  { id: 'industry-site-cooling-constrained', order: 2705, policy: 'service', check: (state, content, _policy, { before }) => {
    const site = Object.values(state.slices.compute.facilities).find(item => item.companyId === state.playerCompanyId && item.status === 'active'
      && coolingConstrained(state, item.id, content)
      && (before.slices.compute.facilities[item.id]?.status !== 'active' || !coolingConstrained(before, item.id, content)));
    return site ? { reason: `Cooling capacity is below hardware demand at ${site.name}. Review cooling or move equipment.`, target: '#sites/' + encodeURIComponent(site.id) } : null;
  } },
  { id: 'industry-condition-crossed', order: 2710, policy: 'service', check: (state, _content, _policy, { before }) => newCriticalWear(state, before) },
  { id: 'industry-fab-queue-empty', order: 2720, policy: 'projects', check: (state, _content, _policy, { before }) => {
    const fab = Object.values(state.slices.industry.fabs).find(item => item.companyId === state.playerCompanyId && item.status === 'active'
      && !hasFabQueue(state, item.id) && (before.slices.industry.fabs[item.id]?.status !== 'active' || hasFabQueue(before, item.id))
      && !automationCovers(state, 'fabs.yield-controller', 'fab-batch-scheduling', item.id));
    return fab ? { reason: `${fab.name} has no fabrication batches queued.`, target: '#fabs/' + encodeURIComponent(fab.id) } : null;
  } },
  { id: 'industry-energy-contract-ending', order: 2730, policy: 'deadlines', check: state => {
    const contract = state.slices.industry.companies[state.playerCompanyId]?.energyContract;
    if (contract?.endWeek !== state.week + 1 || automationCovers(state, 'energy.grid-dispatcher', 'energy-contract-renewal')
      || automationCovers(state, 'energy.grid-dispatcher', 'energy-spot-switch')) return null;
    return { reason: 'Your fixed electricity contract ends next week. Compare the spot price and a new fixed rate.', target: '#energy' };
  } },
  { id: 'industry-sandbox-complete', order: 2740, policy: 'projects', check: state => {
    const run = Object.values(state.slices.models.sandboxRuns ?? {}).find(item => item.companyId === state.playerCompanyId
      && item.status === 'complete' && item.completedWeek === state.week && item.result);
    return run ? { reason: 'A sandbox run completed. Review the recorded usefulness and violations.', target: '#sandbox/' + encodeURIComponent(run.id) } : null;
  } },
  { id: 'industry-robot-program-suspended', order: 2750, policy: 'projects', check: (state, _content, _policy, { before }) => {
    const program = Object.values(state.slices.industry.robotPrograms).find(item => item.companyId === state.playerCompanyId
      && item.status === 'suspended' && before.slices.industry.robotPrograms[item.id]?.status !== 'suspended');
    return program ? { reason: program.suspendedReason || 'A fabrication robot program was suspended.', target: '#fabs/' + encodeURIComponent(program.fabId) } : null;
  } },
  { id: 'industry-spot-shock-ahead', order: 2760, policy: 'opportunities', check: (state, _content, _policy, { before }) => {
    const risky = (game: GameState) => {
      const owner = game.playerCompanyId, nextWeek = game.week + 1;
      return isIndustryActive(game, owner, nextWeek) && game.slices.industry.energy.nextSpotBps >= ENERGY_RULES.shockNoticeBps
        && !energyContractCovers(game.slices.industry.companies[owner]?.energyContract, nextWeek);
    };
    return risky(state) && !risky(before)
      ? { reason: 'Next week’s electricity spot price is elevated. Review the exposure before continuing.', target: '#energy' } : null;
  } },
];
