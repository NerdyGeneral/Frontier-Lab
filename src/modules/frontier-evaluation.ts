import type { FrontierEvaluationAdmission, FrontierReportReceipt } from '../contracts/research-eras';
import type { EvaluationCase, EvaluationReport, GameState, ModelVersion, Rejection } from '../contracts/types';
import { FRONTIER_DIMENSIONS, FRONTIER_EVALUATION_SUITE, FRONTIER_EVALUATION_V1 as benchmark } from '../content/frontier-evaluation';
import { advancedScores } from './advanced-skills';
import { getAISystemMetrics } from './ai-systems';
import { eraSizingForModel } from './era-sizing';
import { isCapabilitySuite } from './evaluation-classification';
import { isPaidChallengeReport } from './model-challenges';

const BACKBONE_RESEARCH = { transformer: null, 'state-space': 'T2', recurrent: 'T3', hybrid: 'T4', 'neuro-symbolic': 'T5' } as const;
const FRONTIER_BASELINE_MESSAGE = 'Finish a paid capability evaluation of this exact model before running the Frontier capability suite.';

type FrontierInputs = Pick<FrontierEvaluationAdmission, 'skills' | 'verifiedBps' | 'retentionBps' | 'confidentErrorBps' | 'methodBonusBps' | 'controlDeltaBps'>;
type FrontierDimensions = FrontierReportReceipt['dimensions'];
type PaidFrontierReport = EvaluationReport & { frontier: FrontierReportReceipt };

export function summarizeFrontierDimensions(dimensions: FrontierDimensions): Pick<FrontierReportReceipt, 'averageBps' | 'qualified'> {
  const averageBps = Math.floor(dimensions.reduce((sum, score) => sum + score, 0) / dimensions.length);
  return { averageBps, qualified: averageBps >= benchmark.qualificationAverageBps
    && dimensions.every(score => score >= benchmark.qualificationDimensionBps) };
}

function weighted(scores: readonly number[], weights: readonly number[]): number {
  return Math.floor(scores.reduce((sum, score, index) => sum + score * weights[index], 0) / 100);
}

export function calculateFrontierDimensions({ skills, verifiedBps, retentionBps, confidentErrorBps, methodBonusBps, controlDeltaBps }: FrontierInputs): FrontierDimensions {
  const { documents, coding, reasoning, tools, longContext, multimodal } = skills;
  const allSkills = Object.values(skills);
  const average = Math.floor(allSkills.reduce((sum, score) => sum + score, 0) / allSkills.length);
  const crossDomainAverage = Math.floor((documents + coding + reasoning + multimodal) / 4);
  const bound = (score: number) => Math.max(0, Math.min(benchmark.maxScoreBps, score));
  return [
    bound(weighted([average, Math.min(...allSkills)], benchmark.generalizationWeights)),
    bound(weighted([average, retentionBps, reasoning], benchmark.learningWeights) + methodBonusBps),
    bound(weighted([verifiedBps, reasoning, tools], benchmark.planningWeights)),
    bound(weighted([average, crossDomainAverage], benchmark.crossDomainWeights)),
    bound(weighted([retentionBps, longContext], benchmark.retentionWeights)),
    bound(weighted([verifiedBps, coding, tools], benchmark.scienceWeights)),
    bound(Math.floor((average + verifiedBps + retentionBps) / 3) + benchmark.controlBaseBps + controlDeltaBps - Math.floor(confidentErrorBps / 2)),
    bound(weighted([tools, verifiedBps, coding], benchmark.toolsWeights)),
  ];
}

export function frontierDesign(model: ModelVersion): FrontierReportReceipt['design'] {
  const design = model.modelDesign;
  if (!design) return { parameterMillions: null, contextWindow: null, architectureIds: [] };
  const { architecture, parameterMillions } = design.spec;
  const backboneResearch = BACKBONE_RESEARCH[architecture.backbone];
  const architectureIds: string[] = backboneResearch ? [backboneResearch] : [];
  if (design.era?.researchIds.includes('arch3')) architectureIds.push('arch3');
  return { parameterMillions, contextWindow: `${architecture.contextK}K`, architectureIds: architectureIds.sort() };
}

function paidBaseline(state: Readonly<GameState>, companyId: string, modelId: string, atWeek: number): EvaluationReport | undefined {
  return Object.values(state.slices.models.reports).filter(report => report.companyId === companyId && report.modelId === modelId
    && isCapabilitySuite(report.suiteId) && isPaidChallengeReport(state, report, atWeek))
    .sort((first, second) => second.week - first.week || first.id.localeCompare(second.id))[0];
}

export function validateFrontierEvaluationAdmission(state: Readonly<GameState>, companyId: string, modelId: string, atWeek = state.week): Rejection | undefined {
  const model = state.slices.models.versions[modelId];
  if (!model || model.companyId !== companyId || (model.createdWeek ?? 0) > atWeek)
    return { code: 'NOT_READY', message: 'Choose an owned, available model for the Frontier capability suite.' };
  if (!paidBaseline(state, companyId, modelId, atWeek)) return { code: 'NOT_READY', message: FRONTIER_BASELINE_MESSAGE };
}

/** V1 takes these measurements from the exact model and its frozen system terms. */
export function frontierEvaluationInputs(model: ModelVersion): FrontierInputs {
  const { verifiedCompletionBps, retentionBps } = getAISystemMetrics(model);
  return { skills: { ...model.capabilityBps, ...advancedScores(model) },
    verifiedBps: verifiedCompletionBps, retentionBps, confidentErrorBps: model.behavior?.confidentErrorBps ?? benchmark.defaultConfidentErrorBps,
    methodBonusBps: model.modelDesign?.era?.methodBonusBps ?? 0, controlDeltaBps: model.modelDesign?.era?.controlDeltaBps ?? 0,
  };
}

export function createFrontierEvaluationAdmission(state: Readonly<GameState>, model: ModelVersion, atWeek: number): FrontierEvaluationAdmission {
  const baseline = paidBaseline(state, model.companyId, model.id, atWeek);
  if (!baseline) throw new Error(FRONTIER_BASELINE_MESSAGE);
  return { protocol: benchmark.protocol, baselineReportId: baseline.id, modelFingerprint: model.identityFingerprint,
    design: frontierDesign(model), eraSized: eraSizingForModel(model), ...frontierEvaluationInputs(model) };
}

export function createFrontierReportReceipt(model: ModelVersion, admission: FrontierEvaluationAdmission): FrontierReportReceipt {
  if (admission.protocol !== benchmark.protocol || admission.modelFingerprint !== model.identityFingerprint)
    throw new Error('Frontier evaluation lost its exact model or supported measurement protocol.');
  const dimensions = calculateFrontierDimensions(admission);
  return { protocol: admission.protocol, modelFingerprint: admission.modelFingerprint, dimensions, ...summarizeFrontierDimensions(dimensions),
    eraSized: admission.eraSized, design: structuredClone(admission.design) };
}

/** Generic report cases keep their skill labels; each fixed group measures one frontier dimension. */
export function frontierEvaluationCases(receipt: FrontierReportReceipt): EvaluationCase[] {
  return FRONTIER_DIMENSIONS.flatMap(({ domain }, dimension) => Array.from({ length: benchmark.casesPerDimension }, (_, index) => {
    const number = dimension * benchmark.casesPerDimension + index + 1;
    const difficultyBps = benchmark.firstCaseBps + benchmark.caseStepBps * index;
    return { id: `${FRONTIER_EVALUATION_SUITE.id}:case-${String(number).padStart(2, '0')}`, domain, difficultyBps,
      passed: receipt.dimensions[dimension] >= difficultyBps };
  }));
}

export function getPaidFrontierReports(state: Readonly<GameState>, companyId: string, atWeek = state.week): PaidFrontierReport[] {
  return Object.values(state.slices.models.reports).filter((report): report is PaidFrontierReport =>
    report.companyId === companyId && report.suiteId === FRONTIER_EVALUATION_SUITE.id && !!report.frontier
    && report.frontier.modelFingerprint === state.slices.models.versions[report.modelId]?.identityFingerprint
    && isPaidChallengeReport(state, report, atWeek))
    .sort((first, second) => second.week - first.week || first.id.localeCompare(second.id));
}
