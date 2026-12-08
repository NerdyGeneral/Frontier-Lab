import type { EvaluationCase, EvaluationReport, GameState, ModelVersion, Rejection } from '../contracts/types';
import type { ModelChallengeAdmission, ModelChallengeReceipt, ModelChallengeTier } from '../contracts/model-challenges';
import { CHALLENGE_SKILLS, CHALLENGE_SKILL_NAMES, MODEL_CHALLENGES, modelChallengeCaseDefinition, modelChallengeDefinition } from '../content/model-challenges';
import { canonicalStateHash } from '../core/canonical';
import { advancedScores } from './advanced-skills';
import { isCapabilitySuite } from './evaluation-classification';
import { getAISystemMetrics } from './ai-systems';
import { SYSTEMS_CHALLENGE_CASES, type SystemsChallengeCase } from '../content/systems-challenges';
import { SYSTEMS_BRIEFS } from '../content/systems-briefs';
import { formatUnits } from '../core/math';

export const isModelChallengeSuite = (id: string | undefined): boolean => !!modelChallengeDefinition(id);
export function modelChallengeFingerprint(model: ModelVersion, suiteId?: string): string {
  const identity = { capabilityBps: model.capabilityBps, advancedCapabilities: advancedScores(model), reliabilityBps: model.reliabilityBps };
  // Never change the identity of a previously paid combined-skill challenge.
  return canonicalStateHash(modelChallengeDefinition(suiteId)?.format ? { ...identity, systems: getSystemsModelMeasures(model) } : identity);
}
export function isPaidChallengeReport(state: Readonly<GameState>, report: EvaluationReport, atWeek: number): boolean {
  if (report.scenarioStart || report.week > atWeek || !report.heldOut) return false;
  return Object.values(state.slices.models.evaluationRuns).some(run => run.companyId === report.companyId && run.modelId === report.modelId && run.reportId === report.id
    && run.status === 'complete' && run.completedWeek === report.week && run.completedWork === run.requiredWork && run.completedStaff === run.requiredStaff
    && run.id.startsWith('evaluation-') && (run.suiteId ?? 'basic-conversation-1') === (report.suiteId ?? 'basic-conversation-1')
    && state.commandReceipts[run.id.slice('evaluation-'.length)]?.status === 'accepted'
    && state.commandReceipts[run.id.slice('evaluation-'.length)]?.week === run.startedWeek);
}
export function getModelChallengeAchievements(state: Readonly<GameState>, companyId: string, atWeek = state.week): { tierId: ModelChallengeTier; title: string; reportId: string; modelId: string; week: number }[] {
  return MODEL_CHALLENGES.flatMap(tier => {
    const report = Object.values(state.slices.models.reports).filter(item => item.companyId === companyId && item.suiteId === tier.id && item.challenge?.passed && isPaidChallengeReport(state, item, atWeek))
      .sort((a, b) => a.week - b.week || a.id.localeCompare(b.id))[0];
    return report ? [{ tierId: tier.tierId, title: tier.title, reportId: report.id, modelId: report.modelId, week: report.week }] : [];
  });
}
export function validateModelChallengeAdmission(state: Readonly<GameState>, companyId: string, modelId: string, suiteId: string | undefined, atWeek = state.week): Rejection | undefined {
  const tier = modelChallengeDefinition(suiteId); if (!tier) return;
  const reject = (message: string): Rejection => ({ code: 'NOT_READY', message });
  const model = state.slices.models.versions[modelId];
  if (!model || model.companyId !== companyId || (model.createdWeek ?? 0) > atWeek) return reject('Choose an owned, available model for this challenge.');
  const foundedWithMethod = companyId === state.playerCompanyId && state.slices.campaign.foundingKnowledge.includes(tier.requiredResearch);
  if (!foundedWithMethod && !Object.values(state.slices.research.projects).some(project => project.companyId === companyId && project.researchId === tier.requiredResearch
    && project.status === 'complete' && project.availableWeek !== undefined && project.availableWeek <= atWeek)) return reject('Complete Evaluation suite (R1) before entering research challenges.');
  if (!Object.values(state.slices.models.reports).some(report => report.companyId === companyId && report.modelId === modelId && isCapabilitySuite(report.suiteId) && isPaidChallengeReport(state, report, atWeek)))
    return reject('Finish a paid capability evaluation of this exact model before entering a challenge.');
  if (tier.previousTier && !getModelChallengeAchievements(state, companyId, atWeek).some(achievement => achievement.tierId === tier.previousTier))
    return reject(`Earn ${MODEL_CHALLENGES.find(item => item.tierId === tier.previousTier)!.title} before entering ${tier.name}.`);
}
export function createModelChallengeAdmission(state: Readonly<GameState>, companyId: string, modelId: string, suiteId: string | undefined, atWeek = state.week): ModelChallengeAdmission | undefined {
  const tier = modelChallengeDefinition(suiteId); if (!tier || validateModelChallengeAdmission(state, companyId, modelId, suiteId, atWeek)) return;
  const baseline = Object.values(state.slices.models.reports).filter(report => report.companyId === companyId && report.modelId === modelId && isCapabilitySuite(report.suiteId) && isPaidChallengeReport(state, report, atWeek))
    .sort((a, b) => a.week - b.week || a.id.localeCompare(b.id))[0];
  const previous = tier.previousTier ? getModelChallengeAchievements(state, companyId, atWeek).find(item => item.tierId === tier.previousTier) : undefined;
  const model = state.slices.models.versions[modelId];
  return { tierId: tier.tierId, benchmarkVersion: 1, modelFingerprint: modelChallengeFingerprint(model, suiteId), identityFingerprint: model.identityFingerprint,
    baselineReportId: baseline.id, previousAchievementReportId: previous?.reportId ?? null, admittedWeek: atWeek };
}
/** Fixed authored tasks measure a weighted pair of trained skills and execution reliability.
 * No random draw, model rename or fresh evaluation ID can reroll a case. */
export function modelChallengeCases(model: ModelVersion, suiteId: string): EvaluationCase[] {
  const tier = modelChallengeDefinition(suiteId); if (!tier) throw new Error('Unknown model challenge.');
  const scores = { ...model.capabilityBps, ...advancedScores(model) };
  return Array.from({ length: tier.cases }, (_, index) => {
    const task = modelChallengeCaseDefinition(tier, index);
    const combined = Math.floor((scores[task.domain] * 7 + scores[task.support] * 3) / 10);
    return { id: `${suiteId}:case-${String(index + 1).padStart(2, '0')}`, domain: task.domain, difficultyBps: task.difficultyBps,
      passed: combined >= task.difficultyBps && model.reliabilityBps >= task.reliabilityBps
        && (!tier.format || systemsCaseLimitsMet(model, SYSTEMS_CHALLENGE_CASES[tier.format][index])) };
  });
}
/** Challenge benchmark versions this build reads. Add a new version here; keep the old ones. */
export const SUPPORTED_CHALLENGE_BENCHMARKS: readonly number[] = [1];
/** The candidate is the admitted one when its stored identity matches; the measurement formula
 * behind `modelFingerprint` may have changed since admission without changing the model. */
export function createModelChallengeReceipt(model: ModelVersion, suiteId: string, admission: ModelChallengeAdmission): ModelChallengeReceipt {
  const tier = modelChallengeDefinition(suiteId); if (!tier || admission.tierId !== tier.tierId || admission.identityFingerprint !== model.identityFingerprint) throw new Error('Challenge candidate or benchmark changed after admission.');
  const cases = modelChallengeCases(model, suiteId);
  const skills = Object.fromEntries(CHALLENGE_SKILLS.map(domain => [domain, { passed: cases.filter(item => item.domain === domain && item.passed).length, total: cases.filter(item => item.domain === domain).length }])) as ModelChallengeReceipt['skills'];
  const passedCases = cases.filter(item => item.passed).length;
  const passed = passedCases >= tier.requiredPasses && CHALLENGE_SKILLS.every(domain => skills[domain].passed >= tier.minimumPassesPerSkill);
  return { admission: structuredClone(admission), passedCases, totalCases: tier.cases, requiredPasses: tier.requiredPasses, minimumPassesPerSkill: tier.minimumPassesPerSkill,
    skills, passed, earnedTitle: passed ? tier.title : null, reward: passed && tier.reward ? { ...tier.reward } : null };
}

/** Fixed reference workload: one model copy with twenty-five simultaneous sessions. */
export function getSystemsModelMeasures(model: ModelVersion) {
  const metrics = getAISystemMetrics(model);
  return { servingCUwPer1000: Math.round(metrics.servingCUwPer1000 * 1_000_000_000),
    residentMU: metrics.residentMU, sessionMemoryMU: metrics.sessionMemoryMU,
    memoryMU: metrics.residentMU + metrics.sessionMemoryMU * 25,
    retentionBps: metrics.retentionBps, verifiedCompletionBps: metrics.verifiedCompletionBps,
    latencyBps: metrics.latencyBps };
}

function systemsCaseLimitsMet(model: ModelVersion, task: SystemsChallengeCase): boolean {
  const metrics = getSystemsModelMeasures(model);
  return (task.maxServingCUwPer1000 === undefined || metrics.servingCUwPer1000 <= Math.round(task.maxServingCUwPer1000 * 1_000_000_000))
    && (task.maxMemoryMU === undefined || metrics.memoryMU <= task.maxMemoryMU)
    && (task.minRetentionBps === undefined || metrics.retentionBps >= task.minRetentionBps)
    && (task.minVerifiedBps === undefined || metrics.verifiedCompletionBps >= task.minVerifiedBps)
    && (task.maxLatencyBps === undefined || metrics.latencyBps <= task.maxLatencyBps);
}

/** UI and goals use the same measurements as the paid benchmark. */
export function getModelChallengeCaseViews(model: ModelVersion, suiteId: string) {
  const tier = modelChallengeDefinition(suiteId); if (!tier) return [];
  const scores = { ...model.capabilityBps, ...advancedScores(model) }, metrics = getSystemsModelMeasures(model);
  return modelChallengeCases(model, suiteId).map((result, index) => {
    const task = modelChallengeCaseDefinition(tier, index);
    const combined = Math.floor((scores[task.domain] * 7 + scores[task.support] * 3) / 10);
    const requirements = [`${CHALLENGE_SKILL_NAMES[task.domain]} + ${CHALLENGE_SKILL_NAMES[task.support]} quality ${task.difficultyBps / 100}`, `reliability ${task.reliabilityBps / 100}%`];
    const measurements = [`quality ${(combined / 100).toFixed(1)}`, `reliability ${(model.reliabilityBps / 100).toFixed(1)}%`];
    if (tier.format) {
      const limits = SYSTEMS_CHALLENGE_CASES[tier.format][index];
      if (limits.maxServingCUwPer1000 !== undefined) { requirements.push(`at most ${limits.maxServingCUwPer1000} CUw per 1,000 requests`); measurements.push(`${formatUnits(metrics.servingCUwPer1000)} CUw per 1,000 requests`); }
      if (limits.maxMemoryMU !== undefined) { requirements.push(`at most ${formatUnits(limits.maxMemoryMU)} MU including 25 sessions`); measurements.push(`${formatUnits(metrics.memoryMU)} MU including 25 sessions`); }
      if (limits.minRetentionBps !== undefined) { requirements.push(`retention ${limits.minRetentionBps / 100}%`); measurements.push(`retention ${(metrics.retentionBps / 100).toFixed(1)}%`); }
      if (limits.minVerifiedBps !== undefined) { requirements.push(`verified completion ${limits.minVerifiedBps / 100}%`); measurements.push(`verified completion ${(metrics.verifiedCompletionBps / 100).toFixed(1)}%`); }
      if (limits.maxLatencyBps !== undefined) { requirements.push(`response time at most ${limits.maxLatencyBps / 10000}×`); measurements.push(`response time ${(metrics.latencyBps / 10000).toFixed(2)}×`); }
    }
    return { title: task.title, requirementText: requirements.join(' · '), measurementText: measurements.join(' · '), passed: result.passed };
  });
}


// ---------------------------------------------------------------------------------------------
// Title rewards (Applied, Frontier, Horizon). Read from the saved reward on each paid result.

interface RewardIndex { week: number; best: Map<string, number>; evaluated: Set<string> }
const rewardIndexCache = new WeakMap<object, RewardIndex>();
/** Built once per models slice and week: the market reads it for every offer and segment. */
function rewardIndex(state: Readonly<GameState>): RewardIndex {
  const cached = rewardIndexCache.get(state.slices.models);
  if (cached && cached.week === state.week) return cached;
  const reports = Object.values(state.slices.models.reports), best = new Map<string, number>(), evaluated = new Set<string>();
  for (const companyId of new Set(reports.filter(report => report.challenge?.reward).map(report => report.companyId))) {
    for (const achievement of getModelChallengeAchievements(state, companyId)) {
      const reward = state.slices.models.reports[achievement.reportId]?.challenge?.reward;
      if (reward) best.set(companyId, Math.max(best.get(companyId) ?? 0, reward.offerValueBonusBps));
    }
  }
  if (best.size) for (const report of reports) if (report.heldOut && isCapabilitySuite(report.suiteId)) evaluated.add(report.companyId + '\u0000' + report.modelId);
  const index = { week: state.week, best, evaluated };
  rewardIndexCache.set(state.slices.models, index);
  return index;
}

/** Standing acquisition bonus (bps over 10000) for an offer of this company serving this model: the
 * company's best held title reward, while the served model has a paid capability report. */
export function certificationOfferBonusBps(state: Readonly<GameState>, companyId: string, modelId: string): number {
  const index = rewardIndex(state), best = index.best.get(companyId) ?? 0;
  return best && index.evaluated.has(companyId + '\u0000' + modelId) ? best : 0;
}

/** One-time trust gain for titles first earned by this company in `week`. */
export function certificationTrustGainBps(state: Readonly<GameState>, companyId: string, week: number): number {
  return getModelChallengeAchievements(state, companyId, week).filter(achievement => achievement.week === week)
    .reduce((sum, achievement) => sum + (state.slices.models.reports[achievement.reportId]?.challenge?.reward?.trustGainBps ?? 0), 0);
}

/** Every exam with what it rewards or unlocks, which customer briefs require it, and whether this
 * company holds it. */
export function getCertificationExams(state: Readonly<GameState>, companyId = state.playerCompanyId) {
  const held = getModelChallengeAchievements(state, companyId);
  return MODEL_CHALLENGES.map(tier => {
    const achievement = held.find(item => item.tierId === tier.tierId) ?? null;
    const briefs = SYSTEMS_BRIEFS.filter(brief => brief.challengeSuiteId === tier.id).map(brief => ({ briefId: brief.id, title: brief.title }));
    return { suiteId: tier.id, tierId: tier.tierId, name: tier.name, title: tier.title, description: tier.description,
      cost: { workCUw: tier.workCUw, researchStaff: tier.researchStaff, feeCents: 0 },
      requires: { research: tier.requiredResearch, previousTier: tier.previousTier, capabilityReport: true },
      reward: tier.reward ? { ...tier.reward } : null,
      unlocks: tier.format ? `Customer briefs that need ${tier.title}` : tier.tierId === 'horizon' ? null : `Entry to the ${MODEL_CHALLENGES.find(next => next.previousTier === tier.tierId)?.name ?? 'next'} tier`,
      requiredByBriefs: briefs,
      held: achievement ? { reportId: achievement.reportId, modelId: achievement.modelId, week: achievement.week,
        reward: state.slices.models.reports[achievement.reportId]?.challenge?.reward ?? null } : null };
  });
}
