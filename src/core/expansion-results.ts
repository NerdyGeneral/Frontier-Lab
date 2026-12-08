import { EQUITY_ROUNDS } from '../content/finance';
import { INCIDENT_TYPES } from '../content/incidents';
import { SLOT_DEFINITIONS } from '../content/slots';
import { SLOT_IDS } from '../contracts/fleet';
import type { IncidentRecord, SlotId } from '../contracts/fleet';
import type { GameState } from '../contracts/types';
import { formatMoney, formatUnits } from './math';
import type { StudioResult, StudioResultAction, StudioResultKind } from './studio-results';

type ResultKey = (kind: StudioResultKind, sourceId: string, week: number, identity: string) => string;
const slotAction = (slotId: SlotId): StudioResultAction => ({ label: 'Open the slot', target: { kind: 'intent', intent: { kind: 'slot', slotId } } });
const financeAction: StudioResultAction = { label: 'Open Company finances', target: { kind: 'intent', intent: { kind: 'task', task: 'raise-capital' } } };

/** The incident's trust line: what was charged, what a prompt response saved, or what is still at stake. */
function incidentTrustFact(incident: IncidentRecord): { label: string; value: string } {
  const points = (bps: number) => (bps / 100).toString() + ' points';
  const charge = incident.trustCharge;
  if (!charge) return { label: 'Public trust at stake', value: `${points(incident.trustLossBps)}; answer by Week ${incident.promptUntilWeek - 1} to lose less and keep the week's trust gain` };
  return { label: 'Public trust lost', value: charge.prompt ? `${points(charge.bps)} (a prompt response saved ${points(incident.trustLossBps - charge.bps)})` : points(charge.bps) };
}

export function selectExpansionResults(game: GameState, resultKey: ResultKey): StudioResult[] {
  const owner = game.playerCompanyId, fleet = game.slices.fleet, finance = game.slices.company.companies[owner].finance;
  const results: StudioResult[] = [];
  const add = (kind: StudioResultKind, sourceId: string, week: number, identity: string,
    title: string, summary: string, action: StudioResultAction | null, details: StudioResult['details'] = []) => {
    results.push({ kind, sourceId, week, key: resultKey(kind, sourceId, week, identity), title, summary, action, details });
  };

  const name = (modelId: string) => game.slices.models.versions[modelId]?.name ?? 'Archived model';
  for (const slot of Object.values(fleet.assignments)) {
    if (slot.companyId !== owner) continue;
    const model = name(slot.modelId), label = SLOT_DEFINITIONS[slot.slotId].name, receipt = fleet.receipts[slot.id];
    if (slot.firstOutputWeek !== null)
      add('slot', slot.id, slot.firstOutputWeek, 'output:' + slot.commandId, `${label} delivered its first work`,
        `${model} contributed to your lab.`, slotAction(slot.slotId));
    if (receipt?.week === game.week && receipt.fault)
      add('slot', slot.id, receipt.week, 'fault:' + slot.commandId, `${label} had an operating fault`,
        receipt.bottleneck || `${model} used compute before its work was discarded.`, slotAction(slot.slotId),
        [{ label: 'Compute used', value: formatUnits(receipt.physicalCUw) + ' CU-weeks' }]);
  }
  for (const row of fleet.archive) {
    if (row.companyId !== owner) continue;
    add('slot', row.assignmentId, row.toWeek, 'archive:' + row.modelId + ':' + row.fromWeek,
      `${name(row.modelId)} left the ${SLOT_DEFINITIONS[row.slotId].name.toLowerCase()} slot`,
      `Assigned for Weeks ${row.fromWeek}–${row.toWeek}.`, slotAction(row.slotId),
      [{ label: 'Faults', value: String(row.faults) }, { label: 'Incidents', value: String(row.incidents) }]);
  }
  for (const item of fleet.automationLog) {
    if (item.companyId !== owner || item.outcome === 'waited') continue;
    const slotId = SLOT_IDS.find(id => item.assignmentId === owner + ':' + id);
    if (!slotId) continue;
    const slot = fleet.assignments[item.assignmentId];
    const past = fleet.archive.find(row => row.assignmentId === item.assignmentId && row.fromWeek <= item.week && item.week <= row.toWeek);
    const modelId = slot && slot.assignedWeek <= item.week ? slot.modelId : past?.modelId;
    const model = modelId ? name(modelId) : SLOT_DEFINITIONS[slotId].name;
    add('slot', item.id, item.week, item.outcome, item.outcome === 'queued' ? `Handled by ${model}` : `${model} needs a decision`,
      item.message, slotAction(slotId));
  }
  for (const incident of Object.values(fleet.incidents)) {
    if (incident.companyId !== owner) continue;
    const action: StudioResultAction = { label: 'Open incident', target: { kind: 'intent', intent: { kind: 'incident', incidentId: incident.id } } };
    const type = INCIDENT_TYPES[incident.type].name;
    const exposure = incident.source.kind === 'product' ? game.slices.products.offers[incident.source.productId]?.name ?? 'Public product'
      : incident.source.kind === 'slot' ? SLOT_DEFINITIONS[incident.source.slotId].name : 'Model containment';
    add('incident', incident.id, incident.week, 'reported', type, `${exposure} · ${name(incident.source.modelId)}`, action,
      [{ label: 'Response cost', value: formatMoney(incident.responseCostCents) }, incidentTrustFact(incident)]);
    if (incident.resolvedWeek !== null && ['investigated', 'compensated', 'closed'].includes(incident.status))
      add('incident', incident.id, incident.resolvedWeek, incident.status,
        incident.status === 'investigated' ? 'Incident investigation finished'
          : incident.status === 'compensated' ? 'Customers compensated' : 'Incident closed without a response', type, action,
        [incident.trustCharge?.prompt ? incidentTrustFact(incident) : { label: 'Public trust recovered', value: (incident.trustRecoveredBps / 100).toString() + ' points' },
          ...(incident.caseUnits ? [{ label: 'Reviewed incident cases', value: String(incident.caseUnits) }] : [])]);
  }

  if (!finance) return results;
  for (const loan of [...finance.closedLoans, ...(finance.termLoan ? [finance.termLoan] : [])]) {
    add('finance', loan.id, loan.takenWeek, 'funded', 'Term loan funded', formatMoney(loan.principalCents) + ' borrowed.', financeAction);
    if ('closedWeek' in loan)
      add('finance', loan.id, loan.closedWeek, 'closed', 'Term loan repaid', loan.early ? 'Paid off early.' : 'Final instalment paid.', financeAction,
        [{ label: 'Interest paid', value: formatMoney(loan.interestPaidCents) }]);
  }
  for (const round of finance.rounds)
    add('finance', round.commandId, round.week, round.roundId, (EQUITY_ROUNDS.find(item => item.id === round.roundId)?.name ?? 'Equity round') + ' closed',
      formatMoney(round.amountCents) + ' raised.', financeAction, [
        { label: 'Founder ownership after the round', value: (round.founderAfterBps / 100).toString() + '%' },
      ]);
  for (const dividend of finance.dividends)
    add('finance', dividend.commandId, dividend.week, 'dividend', 'Dividend paid', formatMoney(dividend.amountCents) + ' distributed.', financeAction,
      [{ label: 'Founder proceeds', value: formatMoney(dividend.founderCents) }]);
  return results;
}
