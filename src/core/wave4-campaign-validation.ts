import { assertCustomerBriefState } from './customer-brief-validation';
import type { CampaignWeek, GameContent, GameState } from '../contracts/types';
import { CAMPAIGN_HISTORY_LIMIT, ENDING_IDS } from '../content/wave4-campaign';
import { MARKET_HARD_LIMITS } from './wave2-market-validation';

const rowFields = ['week','revenueCents','operatingExpenseCents','cashCents','baseCostCents','arrearsCents','consumerAccounts','developerAccounts','businessOrganizations','paidProductKinds','serviceBps','trustBps','agentPenaltyCents','frontierModelId','frontierScoreBps','frontierReliabilityBps','frontierBehaviorTested','specialistModelId','specialistScoreBps','specialistReliabilityBps','sustainedContracts','qualifiedRoutes'];
const metricFields = rowFields.filter(key => !['frontierModelId','specialistModelId','frontierBehaviorTested','qualifiedRoutes'].includes(key));
/** Hard limits on a settled week's counts. They bound a save, not a balance number: the
 * populations and the number of customers and product kinds may change. */
const COUNT_LIMIT = MARKET_HARD_LIMITS.segmentAccounts;
function check(condition: unknown, message: string): asserts condition { if (!condition) throw new Error(message); }
const record = (value: unknown): value is Record<string, unknown> => !!value && typeof value === 'object' && !Array.isArray(value);

export function assertWave4CampaignState(state: GameState, content: GameContent): void {
  assertCustomerBriefState(state);
  const campaign = state.slices.campaign;
  check(!Object.hasOwn(campaign, 'rules'), 'The save holds a campaign record this version does not know: rules.');
  check(Array.isArray(campaign.history) && campaign.history.length <= CAMPAIGN_HISTORY_LIMIT, 'Campaign evidence is missing or unbounded.');
  check(record(campaign.endings) && Object.keys(campaign.endings).every(id => ENDING_IDS.includes(id as typeof ENDING_IDS[number])), 'Campaign endings are invalid.');
  const validateRow = (row: CampaignWeek) => {
    check(record(row) && Object.keys(row).sort().join() === [...rowFields].sort().join(), 'Campaign week has unknown or missing fields.');
    for (const key of metricFields) {
      const value = row[key as keyof CampaignWeek];
      check(typeof value === 'number' && Number.isSafeInteger(value) && value >= 0, 'Campaign metric is outside its range.');
    }
    check(row.week > 0 && row.week <= state.week, 'Campaign evidence must describe a settled week.');
    check([row.consumerAccounts, row.developerAccounts, row.businessOrganizations, row.paidProductKinds, row.sustainedContracts].every(count => count <= COUNT_LIMIT), 'Campaign demand exceeds its finite population.');
    // Judged once, under the rules of the week it settled; saved in route order.
    check(Array.isArray(row.qualifiedRoutes) && row.qualifiedRoutes.every((route, index) => ENDING_IDS.includes(route)
      && (!index || ENDING_IDS.indexOf(route) > ENDING_IDS.indexOf(row.qualifiedRoutes[index - 1]))), 'Campaign week qualification is invalid.');
    for (const key of ['serviceBps','trustBps','frontierScoreBps','frontierReliabilityBps','specialistScoreBps','specialistReliabilityBps'] as const) check(row[key] <= 10000, 'Campaign score exceeds its scale.');
    check(typeof row.frontierBehaviorTested === 'boolean', 'Campaign behavior evidence is invalid.');
    for (const key of ['frontierModelId','specialistModelId'] as const) {
      const modelId = row[key];
      check(modelId === null || (typeof modelId === 'string' && state.slices.models.versions[modelId]?.companyId === state.playerCompanyId), 'Campaign model evidence belongs to an unknown company.');
    }
    if (row.frontierModelId === null) check(row.frontierScoreBps === 0 && row.frontierReliabilityBps === 0 && !row.frontierBehaviorTested, 'Frontier scores have no model evidence.');
    if (row.specialistModelId === null) check(row.specialistScoreBps === 0 && row.specialistReliabilityBps === 0, 'Specialist scores have no model evidence.');
  };
  campaign.history.forEach(validateRow);
  for (let i = 1; i < campaign.history.length; i++) check(campaign.history[i].week > campaign.history[i-1].week, 'Campaign weeks must be unique and increasing.');
  for (const id of ENDING_IDS) {
    // The consecutive weeks at the end of the history that qualified for this route when they settled.
    let trailing = 0;
    for (let index = campaign.history.length - 1; index >= 0; index--) {
      const row = campaign.history[index], next = campaign.history[index + 1];
      if ((next && row.week + 1 !== next.week) || !row.qualifiedRoutes.includes(id)) break;
      trailing++;
    }
    const streak = campaign.endingStreaks[id];
    // A streak is capped by the route's required weeks, and may be longer than the bounded history.
    check(trailing === 0 ? streak === 0 : streak >= 1 && (streak <= trailing || (trailing === campaign.history.length && streak <= state.week)),
      'Campaign streak does not match its consecutive evidence.');
    const ending = campaign.endings[id];
    if (!ending) { check(!campaign.milestones.includes('ending-' + id), 'An ending milestone has no completion proof.'); continue; }
    check(record(ending) && Object.keys(ending).sort().join() === ['id','achievedWeek','requiredWeeks','proof'].sort().join() && ending.id === id, 'Ending identity is invalid.');
    check(Number.isSafeInteger(ending.requiredWeeks) && ending.requiredWeeks >= 1 && ending.requiredWeeks <= CAMPAIGN_HISTORY_LIMIT, 'An ending\'s required weeks are outside their range.');
    check(Array.isArray(ending.proof) && ending.proof.length === ending.requiredWeeks, 'An ending needs its complete qualifying streak.');
    ending.proof.forEach(validateRow);
    check(ending.achievedWeek === ending.proof.at(-1)?.week && ending.achievedWeek <= state.week, 'Ending date does not match its proof.');
    ending.proof.forEach((row,index) => check(row.qualifiedRoutes.includes(id) && (!index || row.week === ending.proof[index-1].week + 1), 'An ending proof contains a missed condition or nonconsecutive week.'));
    check(campaign.milestones.includes('ending-' + id), 'A completed ending has no milestone.');
  }
}
