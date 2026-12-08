import { TERM_LOAN_RULES } from '../content/finance';
import { INCIDENT_RESPONSES } from '../content/incidents';
import { RIVAL_FINANCE_RULES, RIVAL_INCIDENT_RULES, RIVAL_SLOT_ORDER, RIVAL_SLOT_RULES } from '../content/rival-parity';
import { AUTOMATIONS, SLOT_DEFINITIONS } from '../content/slots';
import type { SlotDefinition } from '../content/slots';
import type { CommandPayload, GameContent, GameState } from '../contracts/types';
import type { RivalState } from '../contracts/wave2-market';
import { equityBuybackQuote, nextEquityRoundQuote, termLoanQuote } from '../core/finance';
import { mulDiv } from '../core/math';
import { isCapabilitySuite } from './evaluation-classification';
import { promptResponseOpen } from './incidents';
import { getResearchView } from './research';
import { slotCorruptionBps, slotDimensions, slotEligibility, slotFitBps, slotUnlockReason } from './slot-math';

type Propose = (payload: CommandPayload, label: string, speculative?: boolean) => boolean;

export function proposeRivalFinanceAndResponse(state: Readonly<GameState>, owner: string, content: GameContent,
  financial: { budget: number; base: number }, protectingCash: boolean, propose: Propose): boolean {
  const incident = Object.values(state.slices.fleet.incidents).filter(item => item.companyId === owner
    && item.status === 'open' && item.respondByWeek > state.week)
    // A response still inside the prompt window saves the most trust, as it would for the player.
    .sort((a, b) => Number(!promptResponseOpen(a, state.week + 1)) - Number(!promptResponseOpen(b, state.week + 1))
      || a.week - b.week || a.id.localeCompare(b.id))[0];
  if (incident) {
    const cost = mulDiv(incident.responseCostCents, INCIDENT_RESPONSES.compensate.costMultiplierBps, 10_000);
    if (financial.budget >= mulDiv(cost, RIVAL_INCIDENT_RULES.compensationCostBps, 10_000)
      && propose({ kind: 'respond_to_incident', incidentId: incident.id, response: 'compensate' }, 'Offered compensation after a public incident.')) return true;
    if (propose({ kind: 'respond_to_incident', incidentId: incident.id, response: 'investigate' }, 'Started investigating a public incident.')) return true;
  }
  const company = state.slices.company.companies[owner];
  if (!protectingCash) {
    // A rival that sold control buys back one step when its spare budget covers the price several times over.
    if (company.founderOwnershipBps >= RIVAL_FINANCE_RULES.buybackBelowFounderBps) return false;
    const buyback = equityBuybackQuote(state, 1, owner, content);
    return !buyback.reason && financial.budget >= buyback.priceCents * RIVAL_FINANCE_RULES.buybackBudgetMultiple
      && propose({ kind: 'buy_back_equity', tranches: 1 }, 'Bought back outside equity from surplus cash.');
  }
  const { termLoanTermWeeks: termWeeks, termLoanMinWeeksOfBaseCost: minimumWeeks, termLoanWeeksOfBaseCost: targetWeeks } = RIVAL_FINANCE_RULES;
  if (!company.finance.termLoan && !company.loan) {
    const quote = termLoanQuote(state, termWeeks, undefined, owner, content);
    const step = TERM_LOAN_RULES.stepCents;
    const amountCents = Math.min(quote.limitCents, Math.floor(financial.base * targetWeeks / step) * step);
    if (quote.limitCents >= financial.base * minimumWeeks && amountCents >= TERM_LOAN_RULES.minimumCents
      && propose({ kind: 'take_term_loan', amountCents, termWeeks }, 'Sought a term loan on ordinary lender terms.')) return true;
  }
  const equity = nextEquityRoundQuote(state, owner, content);
  return !!equity && !equity.reason && propose({ kind: 'raise_equity_round', roundId: equity.roundId }, 'Offered an equity round to fund continuing operations.');
}

export function proposeRivalSlotStep(state: Readonly<GameState>, rival: RivalState, content: GameContent,
  budget: number, propose: Propose): boolean {
  const owner = rival.companyId, fleet = state.slices.compute.fleets[owner];
  const spare = Math.max(0, fleet.allocation.serving - fleet.lastWork.serving);
  const reports = Object.values(state.slices.models.reports).filter(report => report.companyId === owner && report.heldOut && report.week <= state.week);
  const capabilities = reports.filter(report => isCapabilitySuite(report.suiteId))
    .sort((a, b) => b.week - a.week || a.id.localeCompare(b.id));
  const latestByVersion = new Map<string, typeof capabilities[number]>();
  for (const report of capabilities) if (!latestByVersion.has(report.modelId)) latestByVersion.set(report.modelId, report);
  const uniqueVersions = [...latestByVersion.values()];
  const dimensionsByVersion = new Map<string, ReturnType<typeof slotDimensions>>();
  const score = (slot: SlotDefinition, modelId: string) => {
    let dimensions = dimensionsByVersion.get(modelId);
    if (!dimensions) {
      dimensions = slotDimensions(state, state.slices.models.versions[modelId]);
      dimensionsByVersion.set(modelId, dimensions);
    }
    return { fitBps: slotFitBps(slot, dimensions, slotCorruptionBps(state, modelId)), planningBps: dimensions.planning };
  };
  let research: ReturnType<typeof getResearchView> | undefined;
  for (const slotId of RIVAL_SLOT_ORDER[rival.style]) {
    const slot = SLOT_DEFINITIONS[slotId];
    const assignment = state.slices.fleet.assignments[owner + ':' + slotId];
    if (slotUnlockReason(state, owner, slotId)) {
      if (slot.requires.installStep && capabilities.length) {
        research ??= getResearchView(state, owner, content);
        if (slot.requires.research.every(id => research!.some(item => item.id === id && item.status === 'complete'))
          && propose({ kind: 'start_system_rollout', method: slot.requires.installStep }, `Started setting up the ${slot.name.toLowerCase()} slot.`, true)) return true;
      }
      continue;
    }
    const limited = mulDiv(spare, RIVAL_SLOT_RULES.maxShareOfSpareServingBps, 10_000);
    const scaleCU = Math.max(slot.scale.minCU, Math.min(slot.scale.defaultCU, Math.floor(limited / slot.scale.stepCU) * slot.scale.stepCU));
    const fittings = uniqueVersions.filter(report => !slotEligibility(state, owner, slotId, report.modelId, report.id))
      .map(report => ({ report, ...score(slot, report.modelId) }))
      .sort((a, b) => b.fitBps - a.fitBps || a.report.modelId.localeCompare(b.report.modelId));
    const best = fittings[0];
    const currentFit = assignment ? score(slot, assignment.modelId).fitBps : 0;
    if (best && best.fitBps >= RIVAL_SLOT_RULES.minFitBps && best.report.modelId !== assignment?.modelId
      && (!assignment || best.fitBps >= currentFit + RIVAL_SLOT_RULES.replaceMarginBps)
      && propose({ kind: 'assign_model_slot', slotId, modelId: best.report.modelId, reportId: best.report.id, scaleCU, oversightBps: RIVAL_SLOT_RULES.oversightBps },
        `Assigned an evaluated model as ${slot.name.toLowerCase()}.`, true)) return true;
    if (assignment && assignment.status === 'active' && assignment.assignedWeek < state.week) {
      const current = fittings.find(item => item.report.modelId === assignment.modelId);
      for (const automationId of slot.automates) {
        if (!current || current.planningBps < AUTOMATIONS[automationId].minPlanningBps
          || automationId === 'auto-queue-research' || assignment.automation[automationId]) continue;
        if (propose({ kind: 'set_slot_automation', slotId, automationId, enabled: true,
          ...(automationId === 'auto-prepare-data' ? { maxFeeCents: Math.min(budget, 10_000_000_000) } : {}) },
        `Enabled a routine decision for the ${slot.name.toLowerCase()}.`, true)) return true;
      }
    }
    if (assignment || best || !spare) continue;
    // A research unlock is not evidence for a particular model. Fund its own report.
    for (const report of uniqueVersions) {
      const missing = slot.requires.evidence.find(gate => gate.kind === 'suite' && !reports.some(earned =>
        earned.modelId === report.modelId && earned.suiteId === gate.suiteId));
      if (missing?.kind === 'suite' && propose({ kind: 'evaluate_model', modelId: report.modelId, suiteId: missing.suiteId },
        `Funded evidence to qualify a model for the ${slot.name.toLowerCase()} slot.`, true)) return true;
    }
  }
  return false;
}
