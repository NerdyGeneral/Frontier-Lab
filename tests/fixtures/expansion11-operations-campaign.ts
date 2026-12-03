import assert from 'node:assert/strict';
import { CONTENT } from '../../src/content/catalog';
import { TERM_LOAN_RULES } from '../../src/content/finance';
import { AUTOMATIONS, SLOT_DEFINITIONS } from '../../src/content/slots';
import { SLOT_IDS, type SlotId } from '../../src/contracts/fleet';
import { OPERATIONAL_LOG_SOURCES } from '../../src/contracts/operational-logs';
import type { CommandPayload, GameState } from '../../src/contracts/types';
import { RESOURCE_SCALE as U } from '../../src/contracts/types';
import { canonicalStateHash } from '../../src/core/canonical';
import { previewCommand, validateState } from '../../src/core/engine';
import { nextEquityRoundQuote } from '../../src/core/finance';
import { isCapabilitySuite } from '../../src/modules/evaluation-classification';
import { slotDimensions, slotEligibility, slotFitBps, slotUnlockReason } from '../../src/modules/slot-math';
import { playExpansionCampaign, type ExpansionCampaign } from './expansion11-campaign';

function bestSlotCandidate(state: GameState, slotId: SlotId) {
  const owner = state.playerCompanyId;
  if (slotUnlockReason(state, owner, slotId)) return undefined;
  const slot = SLOT_DEFINITIONS[slotId];
  const planningGate = Math.min(...slot.automates.map(id => AUTOMATIONS[id].minPlanningBps));
  const candidates = Object.values(state.slices.models.reports)
    .filter(report => report.companyId === owner && report.heldOut && isCapabilitySuite(report.suiteId))
    .flatMap(report => {
      const model = state.slices.models.versions[report.modelId];
      if (slotEligibility(state, owner, slotId, model.id, report.id)) return [];
      const dimensions = slotDimensions(state, model);
      return [{ modelId: model.id, reportId: report.id, fit: slotFitBps(slot, dimensions), canAutomate: dimensions.planning >= planningGate }];
    });
  return candidates.sort((left, right) => Number(right.canAutomate) - Number(left.canAutomate)
    || right.fit - left.fit || left.modelId.localeCompare(right.modelId) || left.reportId.localeCompare(right.reportId))[0];
}

function effectsInWeek(state: GameState) {
  return Object.values(state.slices.fleet.receipts).filter(receipt => receipt.week === state.week).flatMap(receipt => receipt.effects);
}

function checkCheckpoint(before: GameState, state: GameState): void {
  assert.deepEqual(validateState(state), []);
  const effects = effectsInWeek(state);
  for (const project of Object.values(state.slices.research.projects)) {
    const assisted = effects.filter(effect => effect.kind === 'research-staff' && effect.projectId === project.id)
      .reduce((sum, effect) => sum + (effect.kind === 'research-staff' ? effect.staffWeeks : 0), 0);
    assert.equal((project.assistanceStaff ?? 0) - (before.slices.research.projects[project.id]?.assistanceStaff ?? 0), assisted, project.id);
  }
  for (const receipt of Object.values(state.slices.fleet.receipts).filter(row => row.week === state.week)) {
    const used = receipt.effects.reduce((sum, effect) => sum
      + (effect.kind === 'research-staff' || effect.kind === 'data-staff' ? effect.staffWeeks : effect.kind === 'support-coverage' ? effect.coveredAccounts : 0), 0);
    assert.ok(used <= receipt.outputUnits, receipt.assignmentId);
  }
  for (const company of Object.values(state.slices.company.companies)) {
    const old = before.slices.company.companies[company.id];
    if (!old) continue;
    const net = state.slices.company.ledger.filter(entry => entry.week === state.week && entry.companyId === company.id)
      .reduce((amount, entry) => amount + (entry.kind === 'receipt' ? entry.paidCents : -entry.paidCents), 0);
    assert.equal(company.cashCents - old.cashCents, net, `Week ${state.week}, ${company.id}`);
    assert.ok(company.founderOwnershipBps <= old.founderOwnershipBps, company.id);
    assert.ok(!company.finance.termLoan || (company.loan?.remainingCents ?? 0) === 0, company.id);
    if (company.id === state.playerCompanyId) assert.equal(company.finance.dividends.length, 0, 'This lab pays no dividends.');
  }
  for (const trust of Object.values(state.slices.markets.companyTrustBps)) assert.ok(trust >= 0 && trust <= 10_000);
}

export function playExpansionOperations(checkpoints = true) {
  const paidSlots = new Set<SlotId>(), incidents = new Set<string>(), ownIncidents = new Set<string>(), investigated = new Set<string>();
  const acceptedAutomation = new Set<string>(), measuredQuotes = new Set<CommandPayload['kind']>();
  let rivalAssignment = false, openedNewDataset = false;

  function propose(run: ExpansionCampaign, payload: CommandPayload): boolean {
    const firstQuote = !measuredQuotes.has(payload.kind);
    const before = firstQuote ? canonicalStateHash(run.state) : null;
    const quote = previewCommand(run.state, payload, CONTENT);
    if (firstQuote) {
      assert.equal(canonicalStateHash(run.state), before, payload.kind);
      measuredQuotes.add(payload.kind);
    }
    if (!quote.accepted) return false;
    run.queue(payload);
    return true;
  }

  const run = playExpansionCampaign({
    beforeWeek(lab) {
      const state = lab.state, owner = state.playerCompanyId;
      const queued = state.queuedCommands.filter(command => command.companyId === owner).map(command => command.payload);
      for (const incident of Object.values(state.slices.fleet.incidents)) {
        if (incident.companyId !== owner || incident.status !== 'open'
          || queued.some(payload => payload.kind === 'respond_to_incident' && payload.incidentId === incident.id)) continue;
        propose(lab, { kind: 'respond_to_incident', incidentId: incident.id, response: 'investigate' });
      }
      if (state.week < 8) return;
      const { finance } = lab.company;
      const equity = nextEquityRoundQuote(state);
      if (equity && !equity.reason) propose(lab, { kind: 'raise_equity_round', roundId: equity.roundId });
      if (!finance.termLoan && finance.closedLoans.length === 0) {
        propose(lab, { kind: 'take_term_loan', amountCents: TERM_LOAN_RULES.minimumCents, termWeeks: 52 });
      }

      for (const slotId of SLOT_IDS) {
        const assignment = state.slices.fleet.assignments[`${owner}:${slotId}`];
        const candidate = bestSlotCandidate(state, slotId);
        if (candidate && assignment?.modelId !== candidate.modelId) {
          propose(lab, { kind: 'assign_model_slot', slotId, modelId: candidate.modelId, reportId: candidate.reportId, scaleCU: U / 2, oversightBps: 5000 });
          continue;
        }
        if (!assignment || !candidate?.canAutomate) continue;
        for (const automationId of SLOT_DEFINITIONS[slotId].automates) {
          if (assignment.automation[automationId]) continue;
          if (automationId === 'auto-queue-research') {
            propose(lab, { kind: 'set_slot_automation', slotId, automationId, enabled: true, targetResearchId: 'R13', maxFeeCents: 2_000_000 });
          } else {
            propose(lab, { kind: 'set_slot_automation', slotId, automationId, enabled: true, ...(automationId === 'auto-prepare-data' ? { maxFeeCents: 200_000 } : {}) });
          }
        }
      }
      if (!openedNewDataset && state.slices.fleet.assignments[`${owner}:data-curator`]?.automation['auto-prepare-data']) {
        openedNewDataset = propose(lab, { kind: 'buy_data', catalogId: 'specialist-tools-1' });
      }
      if (state.week % 12 === 0) {
        const buckets = state.slices.data.operationalLogs[owner] ?? {};
        [...OPERATIONAL_LOG_SOURCES].filter(source => buckets[source])
          .sort((left, right) => buckets[right]!.units - buckets[left]!.units || left.localeCompare(right))
          .some(source => propose(lab, { kind: 'package_operational_logs', source }));
      }
    },
    afterWeek(before, lab) {
      const state = lab.state, owner = state.playerCompanyId;
      if (checkpoints && state.week % 52 === 0) checkCheckpoint(before, state);
      for (const assignment of Object.values(state.slices.fleet.assignments)) {
        if (assignment.companyId !== owner) rivalAssignment = true;
        else if (state.slices.fleet.receipts[assignment.id]?.executedCUw > 0) paidSlots.add(assignment.slotId);
      }
      for (const incident of Object.values(state.slices.fleet.incidents)) {
        incidents.add(incident.id);
        if (incident.companyId === owner) {
          ownIncidents.add(incident.id);
          if (incident.investigation) investigated.add(incident.id);
        }
      }
      for (const record of state.slices.fleet.automationLog) {
        if (record.companyId === owner && record.commandId && state.commandReceipts[record.commandId]?.status === 'accepted') acceptedAutomation.add(record.commandId);
      }
      for (const rival of Object.values(state.slices.markets.rivals)) {
        const company = state.slices.company.companies[rival.companyId];
        assert.ok(!rival.withdrawn || !company.arrearsCents || company.crisis || company.bankruptWeek !== undefined, rival.companyId);
      }
    },
  });
  return { run, paidSlots, incidents, ownIncidents, investigated, acceptedAutomation, rivalAssignment, measuredQuotes };
}
