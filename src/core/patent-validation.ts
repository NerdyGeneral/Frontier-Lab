import { isKnownOrRetired } from '../content/retired-ids';
import type { Patent, PatentLicence } from '../contracts/patents';
import type { GameContent, GameState, LedgerFact } from '../contracts/types';
import { patentFeeFactId, patentId, patentLicenceEndedWeek, patentLicenceFactIds } from '../modules/patents';
import { checkedAdd } from './math';
import { RIVAL_STARTS } from './wave2-state';

const MAX_PATENT_WEEKS = 520;
const MAX_LICENCE_WEEKS = 52;

function check(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

function integer(value: unknown, low = 0, high = Number.MAX_SAFE_INTEGER): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= low && value <= high;
}

function record(value: unknown): boolean {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function knewAtFiling(state: GameState, patent: Patent): boolean {
  if (!(state.slices.research.completedByCompany[patent.companyId] ?? []).includes(patent.researchId)) return false;
  if (patent.companyId === state.playerCompanyId && state.slices.campaign.foundingKnowledge.includes(patent.researchId)) return true;
  if (RIVAL_STARTS.some(seed => patent.companyId === `rival-${seed.id}` && seed.research.includes(patent.researchId))) {
    const created = state.slices.models.versions[`${patent.companyId}-model-1`]?.createdWeek;
    return created !== undefined && created <= patent.filedWeek;
  }
  return Object.values(state.slices.research.projects).some(project => project.companyId === patent.companyId
    && project.researchId === patent.researchId && project.status === 'complete' && project.availableWeek! <= patent.filedWeek);
}

function checkLicenceStatus(licence: PatentLicence, patent: Patent, week: number): void {
  const end = patentLicenceEndedWeek(licence, patent);
  check(end === null || integer(end, licence.startWeek, week), 'Patent licence ended outside its available term.');
  switch (licence.status) {
    case 'active':
      check(patent.status === 'active' && licence.weeksElapsed === Math.max(0, week - licence.startWeek + 1)
        && licence.weeksPaid === licence.weeksElapsed && licence.weeksElapsed < licence.termWeeks, 'Active patent licence has a missing week of use.');
      break;
    case 'complete':
      check(licence.weeksElapsed === licence.termWeeks && licence.weeksPaid === licence.termWeeks && end! < patent.expiresWeek,
        'A completed patent licence must have been fully paid within its term.');
      break;
    case 'defaulted':
      check(licence.weeksElapsed === licence.weeksPaid + 1 && end! < patent.expiresWeek,
        'A defaulted patent licence must end on its first missed payment.');
      break;
    case 'patent-expired':
      check(patent.status === 'expired' && licence.weeksElapsed === patent.expiresWeek - licence.startWeek
        && licence.weeksPaid === licence.weeksElapsed && licence.weeksElapsed < licence.termWeeks,
      'A patent licence expired outside its patent term.');
      break;
    default:
      throw new Error('Unknown patent licence status.');
  }
}

export function assertPatentState(state: GameState, content: GameContent): void {
  const { research, company, markets } = state.slices;
  for (const records of [research.patents, research.patentLicences]) {
    check(records === undefined || record(records), 'Research patent collections must be records.');
  }
  if (!Object.keys(research.patents ?? {}).length && !Object.keys(research.patentLicences ?? {}).length) return;
  const researchIds = content.research.map(item => item.id);
  const ledger = new Map(company.ledger.map(fact => [fact.id, fact]));
  const checkFact = (id: string, sourceId: string, companyId: string, week: number, amountCents: number, kind: LedgerFact['kind'], periodic: boolean) => {
    const category = kind === 'expense' ? 'operating' : 'revenue', fact = ledger.get(id);
    check((periodic && week < state.week && !fact) || company.postedFacts[id] === true, 'Patent history is missing a required charge or receipt.');
    if (fact) check(fact.sourceId === sourceId && fact.companyId === companyId && fact.week === week
      && fact.amountCents === amountCents && fact.kind === kind && fact.category === category
      && (!periodic || (fact.paidCents === amountCents && fact.unpaidCents === 0)), 'Patent history differs from the settled charge or receipt.');
  };
  for (const [id, patent] of Object.entries(research.patents ?? {})) {
    check(record(patent) && id === patent.id && id === patentId(patent.companyId, patent.researchId)
      && Object.hasOwn(company.companies, patent.companyId) && isKnownOrRetired('research', patent.researchId, researchIds)
      && integer(patent.filedWeek, 1, state.week) && integer(patent.expiresWeek, patent.filedWeek + 1, patent.filedWeek + MAX_PATENT_WEEKS)
      && integer(patent.feeCents, 1) && patent.status === (patent.expiresWeek <= state.week ? 'expired' : 'active') && knewAtFiling(state, patent),
    'Patent identity, ownership, filed term or technology is invalid.');
    checkFact(patentFeeFactId(id), id, patent.companyId, patent.filedWeek, patent.feeCents, 'expense', false);
  }
  const pairs = new Set<string>();
  for (const [id, licence] of Object.entries(research.patentLicences ?? {})) {
    check(record(licence) && id === licence.id && id === `patent-licence:${licence.commandId}`, 'Patent licence identity is invalid.');
    const patent = research.patents?.[licence.patentId], receipt = state.commandReceipts[licence.commandId];
    const counterpart = licence.licensorId === state.playerCompanyId ? licence.licenseeId : licence.licensorId;
    check(patent && licence.licensorId === patent.companyId && licence.researchId === patent.researchId
      && licence.licensorId !== licence.licenseeId && Object.hasOwn(company.companies, licence.licenseeId)
      && (licence.licensorId === state.playerCompanyId || licence.licenseeId === state.playerCompanyId) && Object.hasOwn(markets.rivals, counterpart)
      && integer(licence.startWeek, patent.filedWeek + 1, Math.min(patent.expiresWeek - 1, state.week + 1))
      && receipt?.status === 'accepted' && receipt.week === licence.startWeek - 1, 'Patent licence counterparties or admission are invalid.');
    const pair = `${patent.id}:${licence.licenseeId}`;
    check(!pairs.has(pair), 'This buyer has duplicate licences for one patent.');
    pairs.add(pair);

    check(integer(licence.termWeeks, 1, MAX_LICENCE_WEEKS) && integer(licence.royaltyCents, 1)
      && integer(licence.weeksElapsed, 0, licence.termWeeks) && integer(licence.weeksPaid, 0, licence.weeksElapsed)
      && integer(licence.earnedCents) && Array.isArray(licence.payments) && licence.payments.length === licence.weeksPaid,
    'Patent licence terms or payment history are invalid.');
    checkLicenceStatus(licence, patent, state.week);
    let earnedCents = 0;
    for (const [index, payment] of licence.payments.entries()) {
      check(record(payment) && payment.week === licence.startWeek + index && payment.week <= state.week && payment.week < patent.expiresWeek
        && payment.royaltyCents === licence.royaltyCents && integer(payment.computeBonus) && integer(payment.staffBonus)
        && (payment.projectId === null ? payment.computeBonus === 0 && payment.staffBonus === 0 : typeof payment.projectId === 'string'),
      'Patent royalty amount, project work or settlement week is invalid.');
      if (payment.projectId !== null) {
        const project = research.projects[payment.projectId];
        check(project && project.companyId === licence.licenseeId && project.startedWeek <= payment.week
          && payment.week <= (project.completedWeek ?? state.week) && payment.computeBonus <= project.completedWork
          && payment.staffBonus <= project.completedStaff, 'Patent progress does not match work on an owned project.');
      }
      const ids = patentLicenceFactIds(licence, payment.week);
      checkFact(ids.payment, id, licence.licenseeId, payment.week, payment.royaltyCents, 'expense', true);
      checkFact(ids.receipt, id, licence.licensorId, payment.week, payment.royaltyCents, 'receipt', true);
      earnedCents = checkedAdd(earnedCents, payment.royaltyCents);
    }
    check(earnedCents === licence.earnedCents, 'Patent royalty total differs from its payments.');
  }
}
