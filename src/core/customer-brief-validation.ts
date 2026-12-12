import { OPTIONAL_BRIEF_IDS, type BriefId } from '../contracts/customer-briefs';
import type { GameState } from '../contracts/types';
import { BUSINESS_BY_ID } from '../content/wave3-commerce';
import { isKnownOrRetired } from '../content/retired-ids';
import { briefPaymentId } from '../modules/customer-briefs';
import { PILOT_FOLLOW_ON_TERMS, pilotFollowOnPaymentId } from '../modules/pilot-follow-on';
import { isSpecialistBrief } from '../modules/specialist-briefs';
import { assertSpecialistBrief } from './specialist-brief-validation';

function check(value: unknown, message: string): asserts value { if (!value) throw new Error(message); }
const keys = 'baselineCostCents,contractGeneration,deadlineWeek,feeCents,feedback,finishedWeek,id,qualifyingWeeks,requiredWeeks,startedWeek,status,targetId';
const businessIds = new Set(Object.keys(BUSINESS_BY_ID));
/** Upper bounds on what a brief can have been signed with. */
export const CUSTOMER_BRIEF_BOUNDS = { feeCents: 1_000_000_000, requiredWeeks: 52, weeks: 520 } as const;
const ids: readonly BriefId[] = [...OPTIONAL_BRIEF_IDS, 'consultancy-pilot'];

export function assertCustomerBriefState(game: GameState) {
  const records = game.slices.campaign.customerBriefs;
  if (records === undefined) {
    check(game.slices.campaign.origin !== 'consultancy' && ids.every(id => !game.slices.company.postedFacts[briefPaymentId(game.playerCompanyId, id)]), 'Missing customer brief history.');
    return;
  }
  if (game.slices.campaign.origin === 'consultancy') check(records?.['consultancy-pilot'], 'The signed consultancy pilot must be present.');
  check(records && typeof records === 'object' && !Array.isArray(records) && Object.keys(records).every(id => ids.includes(id as BriefId)), 'Unknown customer brief.');
  let active = 0;
  for (const id of ids) {
    const brief = records[id], posted = game.slices.company.postedFacts[briefPaymentId(game.playerCompanyId, id)] === true;
    if (!brief) { check(!Object.hasOwn(records, id) && !posted, 'Missing customer brief delivery record.'); continue; }
    const identityKeys = isSpecialistBrief(id) ? [...keys.split(','), 'specialist']
      : id === 'consultancy-pilot' && brief.pilotModelId !== undefined ? [...keys.split(','), 'pilotModelId'] : keys.split(',');
    check(typeof brief === 'object' && Object.keys(brief).sort().join() === identityKeys.sort().join() && brief.id === id, 'Invalid customer brief identity.');
    if (brief.pilotModelId !== undefined) check(brief.status === 'completed' && game.slices.models.versions[brief.pilotModelId]?.companyId === game.playerCompanyId, 'Invalid qualified pilot model.');
    check([brief.startedWeek, brief.deadlineWeek, brief.qualifyingWeeks, brief.baselineCostCents, brief.contractGeneration].every(n => Number.isSafeInteger(n) && n >= 0), 'Invalid customer brief measurement.');
    // The fee and the delivery streak are the terms the client agreed to when the brief was accepted.
    check(Number.isSafeInteger(brief.feeCents) && brief.feeCents > 0 && brief.feeCents <= CUSTOMER_BRIEF_BOUNDS.feeCents
      && Number.isSafeInteger(brief.requiredWeeks) && brief.requiredWeeks >= 1 && brief.requiredWeeks <= CUSTOMER_BRIEF_BOUNDS.requiredWeeks, 'Invalid customer brief terms.');
    const opened = Math.max(1, brief.startedWeek);
    check(brief.startedWeek <= game.week && brief.deadlineWeek >= opened && brief.deadlineWeek - opened < CUSTOMER_BRIEF_BOUNDS.weeks
      && brief.requiredWeeks <= brief.deadlineWeek - opened + 1, 'Invalid customer brief deadline.');
    check(id === 'consultancy-pilot' ? brief.startedWeek === 0 && game.slices.campaign.origin === 'consultancy' : brief.startedWeek > 0, 'Invalid customer brief opening.');
    check(typeof brief.feedback === 'string' && brief.feedback.length <= 320 && brief.qualifyingWeeks <= brief.requiredWeeks, 'Invalid customer brief progress.');
    if (id === 'launch-window') check(typeof brief.targetId === 'string' && Object.hasOwn(game.slices.products.offers, brief.targetId) && game.slices.products.offers[brief.targetId].companyId === game.playerCompanyId, 'Invalid launch brief product.');
    else if (id === 'lean-service') check(typeof brief.targetId === 'string' && brief.targetId.startsWith('business:') && isKnownOrRetired('buyers', brief.targetId.slice('business:'.length), businessIds)
      && brief.baselineCostCents > 0 && brief.contractGeneration > 0, 'Invalid hosting brief contract.');
    else if (isSpecialistBrief(id)) assertSpecialistBrief(game, brief);
    else check(brief.targetId === null, 'Unexpected customer brief binding.');
    if (id !== 'lean-service') check(brief.contractGeneration === 0 && brief.baselineCostCents === 0, 'Invalid customer brief cost baseline.');
    check(posted === (brief.status === 'completed'), 'Customer delivery fee does not match the brief outcome.');
    const payment = game.slices.company.ledger.find(fact => fact.id === briefPaymentId(game.playerCompanyId, id));
    if (payment) check(payment.week === brief.finishedWeek && payment.companyId === game.playerCompanyId && payment.amountCents === brief.feeCents
      && payment.kind === 'receipt' && payment.category === 'revenue' && payment.sourceId === 'customer-brief:' + id, 'Invalid customer delivery receipt.');
    check(brief.qualifyingWeeks <= (brief.finishedWeek ?? game.week) - opened + 1, 'Customer delivery progress exceeds the available weeks.');
    if (brief.status === 'active') {
      check(brief.finishedWeek === null && game.week < brief.deadlineWeek && brief.qualifyingWeeks < brief.requiredWeeks, 'Invalid active customer brief.');
      active++;
    } else {
      check((brief.status === 'completed' || brief.status === 'expired') && brief.finishedWeek !== null && Number.isSafeInteger(brief.finishedWeek)
        && brief.finishedWeek >= opened && brief.finishedWeek <= game.week && brief.finishedWeek <= brief.deadlineWeek, 'Invalid settled customer brief.');
      check(brief.status === 'completed' ? brief.qualifyingWeeks === brief.requiredWeeks : brief.finishedWeek === brief.deadlineWeek && brief.qualifyingWeeks < brief.requiredWeeks, 'Invalid customer brief result.');
    }
  }
  check(active <= 1, 'Only one customer brief can be active.');
  const followOn = game.slices.campaign.pilotFollowOn;
  if (followOn) {
    const pilot = records['consultancy-pilot'], offer = game.slices.products.offers[followOn.productId];
    const model = game.slices.models.versions[followOn.modelId], terms = followOn.terms;
    check(pilot?.status === 'completed' && pilot.finishedWeek !== null && offer?.kind === 'basic-chat'
      && offer.companyId === game.playerCompanyId && model?.companyId === game.playerCompanyId
      && (!pilot.pilotModelId || pilot.pilotModelId === followOn.modelId)
      && game.commandReceipts[followOn.commandId]?.status === 'accepted' && game.commandReceipts[followOn.commandId].week === followOn.signedWeek
      && Number.isSafeInteger(followOn.signedWeek) && followOn.signedWeek > pilot.finishedWeek && followOn.signedWeek <= game.week
      && followOn.endsWeek === followOn.signedWeek + PILOT_FOLLOW_ON_TERMS.weeks - 1
      && terms.requests === PILOT_FOLLOW_ON_TERMS.requests && terms.weeks === PILOT_FOLLOW_ON_TERMS.weeks
      && terms.minimumServiceBps === PILOT_FOLLOW_ON_TERMS.minimumServiceBps && terms.weeklyFeeCents === PILOT_FOLLOW_ON_TERMS.weeklyFeeCents, 'Invalid Alder & Finch follow-on terms.');
    check(Array.isArray(followOn.deliveries) && followOn.deliveries.length === Math.min(terms.weeks, game.week - followOn.signedWeek + 1), 'Follow-on weeks do not reconcile.');
    for (const [index, delivery] of followOn.deliveries.entries()) {
      const fee = delivery.served * 10000 >= terms.requests * terms.minimumServiceBps ? terms.weeklyFeeCents : 0;
      const id = pilotFollowOnPaymentId(delivery.week), bill = game.slices.company.ledger.find(entry => entry.id === id);
      check(delivery.week === followOn.signedWeek + index && Number.isSafeInteger(delivery.served)
        && delivery.served >= 0 && delivery.served <= terms.requests && delivery.paidCents === fee
        && (game.slices.company.postedFacts[id] === true) === (fee > 0)
        && (!bill || (bill.kind === 'receipt' && bill.companyId === game.playerCompanyId && bill.amountCents === fee && bill.week === delivery.week)), 'Invalid follow-on delivery receipt.');
    }
  }
}
