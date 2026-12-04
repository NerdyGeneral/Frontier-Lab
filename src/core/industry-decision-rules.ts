import { AUTOMATIONS } from '../content/slots';
import { ENERGY_RULES } from '../content/industry/energy-market';
import type { AutomationId, IndustrySlotId } from '../contracts/fleet';
import type { GameState } from '../contracts/types';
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

export const INDUSTRY_DECISION_RULES: readonly DecisionStopRule[] = [
  { id: 'industry-cloud-delivery-missed', order: 2700, policy: 'service', check: state => {
    const contract = Object.values(state.slices.industry.cloudContracts).find(item => item.companyId === state.playerCompanyId
      && item.last?.week === state.week && item.last.deliveredCU < item.cu);
    return contract ? { reason: 'A compute tender missed its promised capacity. Review the delivered work and penalty.',
      target: '#cloud-sales/' + encodeURIComponent(contract.id) } : null;
  } },
  { id: 'industry-condition-crossed', order: 2710, policy: 'service', check: (state, _content, _policy, { before }) => {
    for (const item of Object.values(state.slices.industry.condition)) {
      if (item.companyId !== state.playerCompanyId || item.lastWearWeek !== state.week) continue;
      const label = conditionBand(item.conditionBps).label;
      const previous = before.slices.industry.condition[item.assetKey]?.conditionBps ?? 10000;
      if ((label === 'Degraded' || label === 'Failing') && label !== conditionBand(previous).label)
        return { reason: `An owned asset is now ${label.toLowerCase()}. Review its capacity and overhaul cost.`, target: industryAssetTarget(item.assetKey) };
    }
    return null;
  } },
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
