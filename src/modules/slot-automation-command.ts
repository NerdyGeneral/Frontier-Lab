import { AUTOMATIONS } from '../content/slots';
import { isTenderPriceBps } from '../content/governance/tenders-consortiums';
import { isRetiredAutomation, isRetiredSlot, RETIRED_MAINTENANCE_SLOT_REASON, slotAssignmentId } from '../contracts/fleet';
import type { SetSlotAutomationCommand } from '../contracts/slot-automation';
import type { CommandQuote, DomainResult, GameCommand, GameContent, GameState, Rejection } from '../contracts/types';
import { hasResearch } from './research';
import { slotForecast } from './slot-math';

function automationPayload(command: GameCommand): SetSlotAutomationCommand {
  if (command.payload.kind !== 'set_slot_automation') throw new Error('Choose a slot automation.');
  return command.payload;
}

export function validateSlotAutomationCommand(state: Readonly<GameState>, command: GameCommand, content: GameContent): Rejection | undefined {
  const payload = automationPayload(command);
  if (isRetiredSlot(payload.slotId) || isRetiredAutomation(payload.automationId)) return { code: 'NOT_READY', message: RETIRED_MAINTENANCE_SLOT_REASON };
  const assignmentId = slotAssignmentId(command.companyId, payload.slotId, payload.scopeId);
  const assignment = state.slices.fleet.assignments[assignmentId];
  const definition = AUTOMATIONS[payload.automationId];
  if (!assignment || definition?.slotId !== assignment.slotId)
    return { code: 'NOT_READY', message: 'Assign a model to a slot that handles this decision.' };
  if (state.queuedCommands.some(other => other.id !== command.id && other.companyId === command.companyId
    && 'slotId' in other.payload && other.payload.slotId === payload.slotId && other.payload.scopeId === payload.scopeId))
    return { code: 'ALREADY_ACTIVE', message: 'This slot already has a queued change.' };
  const prior = assignment.automation[payload.automationId];
  const needsPrice = payload.enabled && definition.params.includes('priceBps');
  if (needsPrice ? !isTenderPriceBps(payload.priceBps) : payload.priceBps !== undefined)
    return { code: 'INVALID_COMMAND', message: 'Choose a whole-percent tender price from 70% to 100% for this decision.' };
  if (!payload.enabled)
    return prior ? undefined : { code: 'NO_IMPROVEMENT', message: 'This decision is already handled manually.' };
  const receipt = state.slices.fleet.receipts[assignmentId];
  const planning = receipt?.modelId === assignment.modelId ? receipt.planningBps
    : slotForecast(state, command.companyId, assignment.slotId, assignment.modelId, assignment.reportId, assignment.scaleCU, assignment.oversightBps)?.planningBps ?? 0;
  if (planning < definition.minPlanningBps)
    return { code: 'NOT_READY', message: `This decision requires a planning score of ${definition.minPlanningBps / 100}. This model scores ${planning / 100}.` };
  const needsResearch = definition.params.includes('targetResearchId'), needsFee = definition.params.includes('maxFeeCents');
  if (needsResearch ? !payload.targetResearchId || !content.research.some(item => item.id === payload.targetResearchId && item.implemented)
    || hasResearch(state, command.companyId, payload.targetResearchId) : payload.targetResearchId !== undefined)
    return { code: 'INVALID_COMMAND', message: 'Choose an unfinished research target for this decision.' };
  if (needsFee ? !Number.isSafeInteger(payload.maxFeeCents) || payload.maxFeeCents! < 0 || payload.maxFeeCents! > 10_000_000_000
    : payload.maxFeeCents !== undefined)
    return { code: 'INVALID_COMMAND', message: 'Choose a valid maximum fee for this decision.' };
  if (prior && prior.targetResearchId === payload.targetResearchId && prior.maxFeeCents === payload.maxFeeCents && prior.priceBps === payload.priceBps)
    return { code: 'NO_IMPROVEMENT', message: 'This model already handles the decision with these settings.' };
}

export function quoteSlotAutomationCommand(_state: Readonly<GameState>, command: GameCommand): CommandQuote {
  const payload = automationPayload(command), name = AUTOMATIONS[payload.automationId].name;
  return { upfrontCostCents: 0, weeklyCostDeltaCents: 0,
    summary: payload.enabled ? `Let the model handle this decision. ${name}. Future commands keep their ordinary fees and approvals.`
      : `Return this decision to manual control. ${name}.` };
}

export function applySlotAutomationCommand(state: Readonly<GameState>, command: GameCommand): DomainResult {
  const payload = automationPayload(command);
  const fleet = structuredClone(state.slices.fleet);
  const settings = fleet.assignments[slotAssignmentId(command.companyId, payload.slotId, payload.scopeId)].automation;
  if (payload.enabled) settings[payload.automationId] = {
    sinceWeek: state.week,
    ...(payload.targetResearchId !== undefined ? { targetResearchId: payload.targetResearchId } : {}),
    ...(payload.maxFeeCents !== undefined ? { maxFeeCents: payload.maxFeeCents } : {}),
    ...(payload.priceBps !== undefined ? { priceBps: payload.priceBps } : {}),
  };
  else delete settings[payload.automationId];
  return { updates: { fleet } };
}
