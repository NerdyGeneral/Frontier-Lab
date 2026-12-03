import type { CustomerBrief, SpecialistBriefRequirements } from '../contracts/customer-briefs';
import type { GameState } from '../contracts/types';
import { CONTENT } from '../content/catalog';
import { isModelIdentityFingerprint } from './model-identity';
import { inheritedModelRights } from '../modules/model-runtime';
import { isPaidBriefReport, isSpecialistBrief, specialistBriefProofId, specialistNeedsAdvancedReport } from '../modules/specialist-briefs';

function check(value: unknown, message: string): asserts value { if (!value) throw new Error(message); }
const SCORE_DOMAINS = ['conversation', 'documents', 'coding', 'tools', 'reasoning', 'longContext', 'multimodal'];
const REQUIREMENT_KEYS = ['extendedContext', 'minimumScores', 'reliabilityBps', 'requestsPerWeek', 'residentMU', 'workPerThousandCUw'];
const bps = (value: unknown) => Number.isSafeInteger(value) && (value as number) >= 0 && (value as number) <= 10000;
const positive = (value: unknown) => Number.isSafeInteger(value) && (value as number) > 0;

/** Shape and bounds of the requirements a specialist brief was signed with. They are the
 * client's terms as agreed, so they are not compared with today's table. */
export function assertSpecialistBriefRequirements(requirements: SpecialistBriefRequirements): void {
  check(requirements && typeof requirements === 'object' && !Array.isArray(requirements)
    && Object.keys(requirements).every(key => REQUIREMENT_KEYS.includes(key) || key === 'falseRefusalBps' || key === 'confidentErrorBps')
    && REQUIREMENT_KEYS.every(key => Object.hasOwn(requirements, key)), 'Invalid specialist commission requirements.');
  const scores = requirements.minimumScores;
  check(scores && typeof scores === 'object' && !Array.isArray(scores) && Object.keys(scores).length > 0
    && Object.entries(scores).every(([domain, score]) => SCORE_DOMAINS.includes(domain) && bps(score)), 'Invalid specialist commission score requirements.');
  check(bps(requirements.reliabilityBps) && positive(requirements.residentMU) && positive(requirements.workPerThousandCUw)
    && positive(requirements.requestsPerWeek) && requirements.requestsPerWeek <= 10_000_000 && typeof requirements.extendedContext === 'boolean'
    && (requirements.falseRefusalBps === undefined || bps(requirements.falseRefusalBps))
    && (requirements.confidentErrorBps === undefined || bps(requirements.confidentErrorBps)), 'Invalid specialist commission limits.');
}

/** A signed specialist brief: its stored requirements, the model and paid reports it was
 * signed with, its consecutive delivery weeks and the posted proof of each. */
export function assertSpecialistBrief(state: GameState, brief: CustomerBrief): void {
  check(isSpecialistBrief(brief.id), 'Specialist commissions require the current gameplay rules.');
  const receipt = brief.specialist;
  check(receipt && typeof receipt === 'object' && !Array.isArray(receipt)
    && Object.keys(receipt).sort().join() === 'advancedReportId,capabilityReportId,deliveryWeeks,proofIdentity,requirements,version' && receipt.version === 1
    && isModelIdentityFingerprint(receipt.proofIdentity), 'Invalid specialist commission receipt.');
  assertSpecialistBriefRequirements(receipt.requirements);
  const requirements = receipt.requirements;
  const model = typeof brief.targetId === 'string' ? state.slices.models.versions[brief.targetId] : undefined;
  check(model && model.companyId === state.playerCompanyId && !model.scenarioStart && (model.createdWeek ?? 0) < brief.startedWeek
    && inheritedModelRights(state, model.id, CONTENT).hosted, 'The specialist commission model does not meet the signed requirements.');
  // The model's measured skills and memory are stored on it; the brief's limits are stored on
  // the brief. Serving work and behavior were checked when the brief was signed.
  const scores: Record<string, number | undefined> = { ...model.capabilityBps, ...(model.advancedCapabilities ?? {}) };
  check(Object.entries(requirements.minimumScores).every(([domain, minimum]) => (scores[domain] ?? 0) >= minimum!)
    && model.reliabilityBps >= requirements.reliabilityBps && model.residentMU <= requirements.residentMU,
  'The specialist commission model does not meet the signed requirements.');
  const capability = state.slices.models.reports[receipt.capabilityReportId];
  check(isPaidBriefReport(state, capability, model.id, 'expanded-capabilities-1') && capability.week < brief.startedWeek,
    'A specialist commission needs the selected model’s prior paid capability report.');
  if (specialistNeedsAdvancedReport(requirements)) {
    const advanced = typeof receipt.advancedReportId === 'string' ? state.slices.models.reports[receipt.advancedReportId] : undefined;
    check(isPaidBriefReport(state, advanced, model.id, 'advanced-capabilities-1') && advanced.week < brief.startedWeek,
      'This specialist commission needs the selected model’s prior paid advanced report.');
  } else check(receipt.advancedReportId === null, 'This specialist commission has an unexpected advanced report.');
  check(Array.isArray(receipt.deliveryWeeks) && receipt.deliveryWeeks.length === brief.qualifyingWeeks
    && receipt.deliveryWeeks.every((week, index) => Number.isSafeInteger(week) && week >= brief.startedWeek && week <= (brief.finishedWeek ?? state.week)
      && (index === 0 || week === receipt.deliveryWeeks[index - 1] + 1)), 'Specialist client delivery weeks must be consecutive and match progress.');
  if (receipt.deliveryWeeks.length) check(receipt.deliveryWeeks.at(-1) === (brief.finishedWeek ?? state.week), 'Specialist delivery progress must belong to its latest settled week.');
  const proof = (week?: number) => {
    const id = specialistBriefProofId(state, brief, week);
    check(state.slices.company.postedFacts[id] === true, 'Specialist client work is missing its immutable delivery proof.');
    const fact = state.slices.company.ledger.find(item => item.id === id);
    if (fact) check(fact.companyId === state.playerCompanyId && fact.sourceId === 'customer-brief:' + brief.id
      && fact.week === (week ?? brief.startedWeek) && fact.kind === 'expense' && fact.category === 'operating'
      && fact.amountCents === 0 && fact.paidCents === 0 && fact.unpaidCents === 0, 'Invalid specialist client work receipt.');
  };
  proof();
  for (const week of receipt.deliveryWeeks) proof(week);
}
