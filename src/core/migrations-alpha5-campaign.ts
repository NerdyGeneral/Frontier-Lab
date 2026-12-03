import type { CampaignOrigin, CampaignWeek, CampaignWeekMetrics, EndingId, GameState } from '../contracts/types';
import type { CompanyAmbitionId, CompanyAmbitionWeek, CompanyAmbitionWeekMetrics } from '../contracts/company-progression';
import type { ChapterId } from '../contracts/strategic-variety';
import { mulDiv } from './math';

/** Batch H backfill for the 1.0.0-alpha.4 to 1.0.0-alpha.5 step: campaign and progression
 * records start storing what they were judged by when they happened, so a later change to a
 * rule or table never re-judges them. Fields come from the save's own records where it has
 * them; otherwise from the frozen copies of the alpha.4 rules below, which never change.
 * Fields that are already present are left alone. Safe on a state that holds none of these
 * records. */

const ALPHA_4_ROUTES: readonly EndingId[] = ['frontier', 'platform', 'specialist'];

/** campaignRouteCriteria (src/modules/campaign-progress.ts) in alpha.4: whether a settled
 * week met every condition of a route. */
function alpha4Qualifies(row: CampaignWeekMetrics, route: EndingId): boolean {
  const surplus = row.revenueCents - row.operatingExpenseCents;
  const margin = row.revenueCents ? Math.sign(surplus) * mulDiv(Math.abs(surplus), 10000, row.revenueCents) : 0;
  const marginTarget = route === 'frontier' ? 500 : route === 'platform' ? 1500 : 1000;
  const revenueTarget = route === 'frontier' ? 1_000_000 : route === 'platform' ? 600_000 : 300_000;
  const serviceTarget = route === 'frontier' ? 9500 : 9800;
  const common = row.revenueCents >= revenueTarget && row.revenueCents > 0 && margin >= marginTarget
    && row.cashCents >= row.baseCostCents * 8 && row.arrearsCents === 0 && row.serviceBps >= serviceTarget && row.agentPenaltyCents === 0;
  if (!common) return false;
  if (route === 'frontier') return !!row.frontierModelId && row.frontierScoreBps >= 8000 && row.frontierReliabilityBps >= 9200 && row.frontierBehaviorTested;
  if (route === 'platform') return row.consumerAccounts >= 550 && row.developerAccounts >= 50 && row.paidProductKinds >= 2 && row.trustBps >= 7500;
  return row.businessOrganizations >= 10 && !!row.specialistModelId && row.specialistScoreBps >= 6500 && row.specialistReliabilityBps >= 9200 && row.sustainedContracts >= 1;
}

/** CHAPTERS[id].weeks (src/content/strategic-variety.ts) in alpha.4. */
const ALPHA_4_CHAPTER_WEEKS: Readonly<Record<ChapterId, number>> = { 'first-product': 1, 'efficient-portfolio': 3, 'advanced-specialist': 2, 'frontier-lab': 3 };

/** CAMPAIGN_ORIGINS[origin].knowledge (src/content/campaign-origins.ts) in alpha.4. A lab
 * founded without an origin is a garage lab. */
const ALPHA_4_FOUNDING_KNOWLEDGE: Readonly<Record<CampaignOrigin, readonly string[]>> = { garage: [], university: ['R1', 'R2'], consultancy: [] };

const ALPHA_4_AMBITIONS: readonly CompanyAmbitionId[] = ['efficient-provider', 'private-provider', 'verified-provider', 'silicon-supplier'];

/** companyAmbitionCriteria (src/modules/company-progression.ts) in alpha.4: whether a settled
 * week met every condition of an ambition. */
function alpha4AmbitionMet(row: CompanyAmbitionWeekMetrics, id: CompanyAmbitionId): boolean {
  if (row.arrearsCents !== 0 || row.cashCents < 8 * row.baseCostCents) return false;
  if (id === 'silicon-supplier') {
    const margin = row.hardwareRevenueCents > 0 ? mulDiv(Math.max(0, row.hardwareRevenueCents - row.hardwareCostCents), 10000, row.hardwareRevenueCents) : 0;
    return row.hardwareDeliveries >= 1 && row.hardwareRevenueCents > 0 && margin >= 1500;
  }
  const amount = id === 'efficient-provider' ? row.efficientBilledCents : id === 'private-provider' ? row.privateBilledCents : row.verifiedBilledCents;
  const program = id === 'efficient-provider' ? row.programLevels['efficient-systems'] : id === 'verified-provider' ? row.programLevels['verified-systems'] : 1;
  return row.revenueCents > row.operatingExpenseCents && row.serviceBps >= (id === 'efficient-provider' ? 9500 : 9800) && amount >= 50000 && program >= 1;
}

function judgeAmbitionWeek(row: CompanyAmbitionWeek): void {
  row.qualifiedAmbitions ??= ALPHA_4_AMBITIONS.filter(id => alpha4AmbitionMet(row, id));
}

function judgeWeek(row: CampaignWeek): void {
  row.qualifiedRoutes ??= ALPHA_4_ROUTES.filter(route => alpha4Qualifies(row, route));
}

/** Fills, in place:
 * - each settled campaign week's qualified routes, and each ending's required weeks (the
 *   length of its saved proof);
 * - each chapter selection's, chapter achievement's and background chapter streak's required
 *   weeks (an earned proof's length, otherwise the alpha.4 chapter table);
 * - each company ambition week's qualified ambitions, and each earned ambition's required
 *   weeks (the length of its saved proof);
 * - the campaign's founding knowledge (the alpha.4 origin table) and each team
 *   specialization's threshold (the productive weeks the team had counted when it chose);
 * - each specialist brief's proof identity, read from the admission proof the save posted
 *   when the brief was signed. A brief without that posted proof is left for validation to
 *   refuse, as it was before. */
export function backfillAlpha5Campaign(state: GameState): void {
  const campaign = state.slices.campaign;
  campaign.history.forEach(judgeWeek);
  for (const ending of Object.values(campaign.endings)) {
    if (!ending) continue;
    ending.proof.forEach(judgeWeek);
    ending.requiredWeeks ??= ending.proof.length;
  }
  const chapters = campaign.chapters;
  if (chapters) {
    if (chapters.active) chapters.requiredWeeks ??= chapters.completed[chapters.active]?.proof.length ?? ALPHA_4_CHAPTER_WEEKS[chapters.active];
    for (const achievement of Object.values(chapters.completed)) if (achievement) achievement.requiredWeeks ??= achievement.proof.length;
  }
  for (const [id, track] of Object.entries(campaign.progression?.chapters ?? {})) {
    if (track) track.requiredWeeks ??= track.achievement?.proof.length ?? ALPHA_4_CHAPTER_WEEKS[id as ChapterId];
  }
  const progression = campaign.progression;
  if (progression) {
    progression.ambitionHistory.forEach(judgeAmbitionWeek);
    for (const achievement of Object.values(progression.ambitions)) {
      if (!achievement) continue;
      achievement.proof.forEach(judgeAmbitionWeek);
      achievement.requiredWeeks ??= achievement.proof.length;
    }
  }
  const origin = campaign.origin ?? 'garage';
  campaign.foundingKnowledge ??= [...(ALPHA_4_FOUNDING_KNOWLEDGE[origin] ?? [])];
  for (const team of Object.values(state.slices.company.teamCareers ?? {})) {
    if (team?.specialty) team.specialty.thresholdWeeks ??= team.productiveWeeks;
  }
  for (const brief of Object.values(campaign.customerBriefs ?? {})) {
    if (!brief?.specialist || brief.specialist.proofIdentity !== undefined) continue;
    const prefix = `brief-proof:${state.playerCompanyId}:${brief.id}:${brief.startedWeek}:admission:`;
    const posted = Object.keys(state.slices.company.postedFacts).filter(id => id.startsWith(prefix));
    if (posted.length === 1) brief.specialist.proofIdentity = posted[0].slice(prefix.length);
  }
}
