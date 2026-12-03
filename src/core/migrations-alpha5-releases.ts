import type { GameState } from '../contracts/types';
import type { CanaryAssessment, CanaryObservation, CanaryRecordedDecision, CanaryRelease, CanaryRequestMeter, CanaryThresholds, CanaryUsageReceipt } from '../contracts/wave27-canary';
import type { ReleasePreparationWork } from '../contracts/wave9-releases';
import { requestMeter } from '../modules/product-models';
import { mulDiv } from './math';

/* Prepared releases and release canaries gain, in content version 1.0.0-alpha.5, what their
 * validators used to read from the live tables or recompute with today's formulas. This fills
 * them on an older save, from the save's own records where they determine a value. Every number
 * below is a copy of the table or rule it came from in 1.0.0-alpha.4 (PREPARED_RELEASE_RULES in
 * src/content/wave9-releases.ts, CANARY_RULES in src/content/wave27-canary.ts and the canary
 * assessment in src/modules/release-canary.ts); it must never be edited, so that this step gives
 * the same result however the live tables and rules change later. */

const U = 1_000_000_000;
/** PREPARED_RELEASE_RULES weekly caps in alpha.4: one development CUw and one ML staff-week. */
const ALPHA_4_RELEASE_WEEKLY_WORK = U, ALPHA_4_RELEASE_WEEKLY_STAFF = U;
/** CANARY_RULES stop and qualification thresholds in alpha.4. */
const ALPHA_4_CANARY_THRESHOLDS: CanaryThresholds = { regressionBps: 500, maximumCostRatioBps: 15000, minimumFulfillmentBps: 9800,
  severeConfidentErrorBps: 2500, severeMinimumSamples: 20, maximumObservations: 8 };

type Fill<T> = { -readonly [K in keyof T]?: T[K] };

/** The cumulative canary assessment as alpha.4 computed it, after each observation. */
function alpha4Assessments(observations: readonly CanaryUsageReceipt[], sampleFloor: number): CanaryAssessment[] {
  type Tally = { count: number; useful: number; confident: number; refusal: number };
  const bySegment = new Map<string, { source: Tally; candidate: Tally }>();
  let sourceCost = 0, candidateCost = 0;
  return observations.map(receipt => {
    sourceCost += receipt.incumbent.attributedComputeCents; candidateCost += receipt.candidate.attributedComputeCents;
    for (const arm of ['incumbent', 'candidate'] as const) for (const segment of receipt[arm].segments) {
      const entry = bySegment.get(segment.segmentId) ?? { source: { count: 0, useful: 0, confident: 0, refusal: 0 }, candidate: { count: 0, useful: 0, confident: 0, refusal: 0 } };
      const row = arm === 'incumbent' ? entry.source : entry.candidate;
      row.count += segment.executedRequests; row.useful += segment.outcomes.useful; row.confident += segment.outcomes.confidentError; row.refusal += segment.outcomes.falseRefusal;
      bySegment.set(segment.segmentId, entry);
    }
    const rows = [...bySegment.values()], candidateSamples = rows.reduce((sum, row) => sum + row.candidate.count, 0), incumbentSamples = rows.reduce((sum, row) => sum + row.source.count, 0);
    const candidateRate = (key: 'useful' | 'confident' | 'refusal') => candidateSamples ? mulDiv(rows.reduce((sum, row) => sum + row.candidate[key], 0), 10000, candidateSamples) : 0;
    const sourceRate = (key: 'useful' | 'confident' | 'refusal') => candidateSamples ? Number(rows.reduce((sum, row) => sum + (row.source.count
      ? BigInt(row.source[key]) * BigInt(row.candidate.count) * BigInt(10000) / BigInt(row.source.count) : BigInt(0)), BigInt(0)) / BigInt(candidateSamples)) : 0;
    return { candidateSamples, incumbentSamples, sufficient: candidateSamples >= sampleFloor && incumbentSamples >= sampleFloor && rows.every(row => !row.candidate.count || row.source.count > 0),
      candidateUsefulBps: candidateRate('useful'), incumbentUsefulBps: sourceRate('useful'),
      candidateConfidentErrorBps: candidateRate('confident'), incumbentConfidentErrorBps: sourceRate('confident'),
      candidateFalseRefusalBps: candidateRate('refusal'), incumbentFalseRefusalBps: sourceRate('refusal'),
      costRatioBps: sourceCost && candidateSamples && incumbentSamples ? Number(BigInt(candidateCost) * BigInt(incumbentSamples) * BigInt(10000) / (BigInt(sourceCost) * BigInt(candidateSamples))) : null };
  });
}

/** The smallest per-request token count that reproduces `total` tokens over `work` at `requestWork` per request. */
const tokensPerRequest = (total: number, work: number, requestWork: number) => work > 0 ? Number((BigInt(total) * BigInt(requestWork) + BigInt(work) - BigInt(1)) / BigInt(work)) : 0;

/** One arm's request meter, read back from its observations: the work per request from a week
 * with requests, the session memory from its workspace, the tokens per request from the week with
 * the most executed work. An arm with no requested work in any week has no record that fixes its
 * meter, so the alpha.4 request meter of its model is used. */
function alpha4ArmMeter(state: GameState, canary: CanaryRelease, arm: 'incumbent' | 'candidate'): CanaryRequestMeter | undefined {
  const model = state.slices.models.versions[arm === 'candidate' ? canary.candidateModelId : canary.sourceModelId];
  const rows = canary.observations.map(receipt => ({ receipt, row: receipt[arm] }));
  const requested = rows.find(({ row }) => row.requestedRequests > 0);
  if (!requested) return model ? (({ work, sessionMemory, inputTokens, outputTokens, internalTokens }) => ({ work, sessionMemory, inputTokens, outputTokens, internalTokens }))(requestMeter(model, canary.features)) : undefined;
  const work = requested.row.requestedWorkCUw / requested.row.requestedRequests;
  const sessions = rows.map(({ receipt, row }) => ({ row, accounts: arm === 'incumbent' ? receipt.paidAccounts + receipt.trialAccounts : Math.min(receipt.paidAccounts, row.requestedRequests) }))
    .find(item => item.accounts > 0 && item.row.requiredMemoryMU > 0);
  const sessionMemory = sessions && model ? Math.floor((sessions.row.requiredMemoryMU - model.residentMU) / sessions.accounts)
    : model ? requestMeter(model, canary.features).sessionMemory : 0;
  const busiest = rows.reduce((best, item) => item.row.effectiveWorkCUw > best.row.effectiveWorkCUw ? item : best, rows[0]).row;
  return { work, sessionMemory, inputTokens: tokensPerRequest(busiest.inputTokens, busiest.effectiveWorkCUw, work),
    outputTokens: tokensPerRequest(busiest.outputTokens, busiest.effectiveWorkCUw, work), internalTokens: tokensPerRequest(busiest.internalTokens, busiest.effectiveWorkCUw, work) };
}

/** The decision alpha.4 recorded implicitly with each observation. Every observation but the last
 * kept the canary collecting; the last one's outcome is the canary's saved status and stop code. */
function alpha4Decisions(canary: CanaryRelease): CanaryRecordedDecision[] {
  const assessments = alpha4Assessments(canary.observations, canary.sampleFloor);
  let consumed = 0;
  return canary.observations.map((receipt, index) => {
    consumed += receipt.candidate.effectiveWorkCUw;
    const last = index === canary.observations.length - 1;
    const automatic = canary.status === 'stopped' && canary.stopCode !== null && !['manual', 'configuration', 'arrears'].includes(canary.stopCode);
    const status: CanaryRecordedDecision['status'] = !last ? 'collecting' : automatic ? 'stopped'
      : canary.status === 'qualified' || canary.status === 'promoted' ? 'qualified' : 'collecting';
    const code = status === 'stopped' ? canary.stopCode as CanaryRecordedDecision['code'] : null;
    return { status, code, severity: code === 'severe-incident' ? 'severe' : code === 'regression' || code === 'headroom' ? 'major' : 'notice',
      assessment: assessments[index], candidateFulfillmentBps: receipt.candidate.fulfillmentBps,
      incumbentServiceBps: receipt.sourceRequestedWorkCUw ? mulDiv(receipt.sourceEffectiveWorkCUw, 10000, receipt.sourceRequestedWorkCUw) : 10000,
      remainingBudgetCUw: canary.budgetCUw - consumed };
  });
}

/** Fills, in place:
 * - each prepared release's and rollback's weekly work and staff caps;
 * - each release canary's request meters (from its observations where they fix them), its API
 *   token prices (from its stored weekly price, at alpha.4's 5/3 and 25/3 per million), the
 *   alpha.4 stop and qualification thresholds, and the decision recorded with each observation.
 * Safe on a state that holds none of these records. */
export function backfillAlpha5Releases(state: GameState): void {
  const products = state.slices.products;
  for (const release of Object.values(products.preparedReleases ?? {})) {
    for (const work of [release, release.rollback] as (Fill<ReleasePreparationWork> | undefined)[]) {
      if (!work || typeof work !== 'object') continue;
      work.weeklyWorkCap ??= ALPHA_4_RELEASE_WEEKLY_WORK;
      work.weeklyStaffCap ??= ALPHA_4_RELEASE_WEEKLY_STAFF;
    }
  }
  for (const canary of Object.values(products.canaryReleases ?? {}) as (CanaryRelease & Fill<Pick<CanaryRelease, 'meter' | 'prices' | 'qualificationThresholds'>>)[]) {
    if (!canary || typeof canary !== 'object' || !Array.isArray(canary.observations)) continue;
    if (canary.meter === undefined) {
      const source = alpha4ArmMeter(state, canary, 'incumbent'), candidate = alpha4ArmMeter(state, canary, 'candidate');
      if (source && candidate) canary.meter = { source, candidate };
    }
    canary.prices ??= { inputCentsPerMillion: mulDiv(canary.priceCents, 5, 3), outputCentsPerMillion: mulDiv(canary.priceCents, 25, 3) };
    canary.qualificationThresholds ??= { ...ALPHA_4_CANARY_THRESHOLDS };
    if (canary.observations.some(item => (item as Partial<CanaryObservation>).decision === undefined)) {
      const decisions = alpha4Decisions(canary);
      canary.observations.forEach((item, index) => { (item as Partial<CanaryObservation>).decision ??= decisions[index]; });
    }
  }
}
