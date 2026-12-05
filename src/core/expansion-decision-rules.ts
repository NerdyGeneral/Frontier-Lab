import { INCIDENT_TYPES } from '../content/incidents';
import { SLOT_DEFINITIONS } from '../content/slots';
import { isRetiredAutomation, isRetiredSlot } from '../contracts/fleet';
import { nextEquityRoundQuote } from './finance';
import { inCashCrisis, isBankrupt } from './cash-crisis';
import type { DecisionStopRule } from './decision-clock';

export const EXPANSION_DECISION_RULES: readonly DecisionStopRule[] = [
  { id: 'incident-new', order: 2000, policy: 'incidents', check: state => {
    const incident = Object.values(state.slices.fleet.incidents).find(item => item.companyId === state.playerCompanyId && item.week === state.week);
    return incident ? { reason: INCIDENT_TYPES[incident.type].name + '. Review its impact and response options.',
      target: '#public-trust/' + encodeURIComponent(incident.id) } : null;
  } },
  { id: 'incident-deadline', order: 2050, policy: 'deadlines', check: state => {
    const incident = Object.values(state.slices.fleet.incidents).find(item => item.companyId === state.playerCompanyId
      && item.status === 'open' && item.respondByWeek === state.week + 1);
    return incident ? { reason: `An incident response is due in Week ${incident.respondByWeek}. Review it before advancing.`,
      target: '#public-trust/' + encodeURIComponent(incident.id) } : null;
  } },
  { id: 'slot-first-output', order: 2100, policy: 'projects', check: state => {
    const slot = Object.values(state.slices.fleet.assignments).find(item => item.companyId === state.playerCompanyId && !isRetiredSlot(item.slotId) && item.firstOutputWeek === state.week);
    return slot ? { reason: SLOT_DEFINITIONS[slot.slotId].name + ' delivered its first useful work.', target: '#fleet/' + slot.slotId } : null;
  } },
  { id: 'slot-stalled', order: 2200, policy: 'projects', check: (state, _content, _policy, { before }) => {
    const slot = Object.values(state.slices.fleet.assignments).find(item => {
      const previous = before.slices.fleet.receipts[item.id], current = state.slices.fleet.receipts[item.id];
      return item.companyId === state.playerCompanyId && !isRetiredSlot(item.slotId) && item.status === 'active'
        && previous?.week === before.week && current?.week === state.week && previous.modelId === current.modelId
        && previous.demandUnits > 0 && current.demandUnits > 0 && previous.executedCUw === 0 && current.executedCUw === 0;
    });
    return slot ? { reason: SLOT_DEFINITIONS[slot.slotId].name + ' has work but received no usable compute for two weeks.', target: '#fleet/' + slot.slotId } : null;
  } },
  { id: 'automation-blocked', order: 2300, policy: 'projects', check: state => {
    const entry = state.slices.fleet.automationLog.find(item => item.companyId === state.playerCompanyId && !isRetiredAutomation(item.automationId) && item.outcome === 'blocked' && item.week === state.week);
    return entry ? { reason: entry.message, target: '#fleet/' + entry.assignmentId.slice(state.playerCompanyId.length + 1) } : null;
  } },
  { id: 'covenant-strike', order: 2400, policy: 'always', check: (state, _content, _policy, { before }) => {
    const owner = state.playerCompanyId, prior = before.slices.company.companies[owner].finance.termLoan;
    const loan = state.slices.company.companies[owner].finance.termLoan;
    if (!loan || prior?.id !== loan.id) return null;
    return loan.aprBps > prior.aprBps || loan.covenantStrikes >= 2 && prior.covenantStrikes < 2
      ? { reason: loan.aprBps > prior.aprBps ? 'Your term loan rate rose under its trust covenant.' : 'Your term loan has two trust covenant strikes.',
        target: '#business' } : null;
  } },
  { id: 'equity-open', order: 2500, policy: 'opportunities', check: (state, content, _policy, { before }) => {
    const current = nextEquityRoundQuote(state, state.playerCompanyId, content);
    if (!current || current.reason) return null;
    const previous = nextEquityRoundQuote(before, before.playerCompanyId, content);
    return previous?.roundId === current.roundId && !previous.reason ? null
      : { reason: 'A new equity round is open. Review the terms before accepting.', target: '#business' };
  } },
  { id: 'rival-distress', order: 2600, policy: 'opportunities', check: (state, _content, _policy, { before }) => {
    const id = Object.keys(state.slices.markets.rivals).find(companyId =>
      isBankrupt(state.slices.company.companies[companyId]) && !isBankrupt(before.slices.company.companies[companyId])
      || inCashCrisis(state, companyId) && !inCashCrisis(before, companyId));
    return id ? { reason: state.slices.company.companies[id].name + (isBankrupt(state.slices.company.companies[id])
      ? ' went bankrupt. Review the market.' : ' entered cash recovery. Review the market.'), target: '#market' } : null;
  } },
];
