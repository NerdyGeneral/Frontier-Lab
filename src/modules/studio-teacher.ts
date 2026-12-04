import { ADVANCED_DOMAINS, ADVANCED_EVALUATION_SUITE } from '../content/advanced-skills';
import { FAMILY_SERVING_MULTIPLIER } from '../content/model-designs';
import { DISTILLATION_RULES } from '../content/wave4-research';
import type { DesignDomain, ModelDesignSpec } from '../contracts/model-design';
import type { GameContent, GameState, ModelVersion, Rejection } from '../contracts/types';
import type { CapabilityDomain } from '../contracts/wave2-lab';
import type { DistillationTeacher } from '../contracts/wave4-research';
import { mulDiv } from '../core/math';
import { isCapabilitySuite } from './evaluation-classification';
import { DOMAINS } from './lab-planner';
import { inheritedModelRights, modelWorkBps } from './model-runtime';
import { hasResearch } from './research';
import { manualModelOfflineReason } from './world-model-availability';
export { teacherStartOverhead, teacherStartWork, teacherWorkPending, trainingWorkBeforeTeacher } from './training-teacher-work';

export function isCoreSkill(domain: DesignDomain): domain is CapabilityDomain {
  return (DOMAINS as readonly DesignDomain[]).includes(domain);
}

export function teacherSkillScore(model: ModelVersion, domain: DesignDomain): number {
  return isCoreSkill(domain) ? model.capabilityBps[domain] : model.advancedCapabilities?.[domain] ?? 0;
}

export function distillationTargetBps(teacherScoreBps: number, ceilingBps: number): number {
  return Math.min(ceilingBps, Math.max(0, teacherScoreBps - DISTILLATION_RULES.targetMarginBps));
}

export function createDistillationTeacher<Domain extends DesignDomain>(state: Readonly<GameState>, model: ModelVersion, domain: Domain, studentAnchorBps: number,
  content: GameContent): DistillationTeacher<Domain> {
  const work = DISTILLATION_RULES.teacherBaseWorkCUw * FAMILY_SERVING_MULTIPLIER[model.family];
  return { modelId: model.id, domain, scoreBps: teacherSkillScore(model, domain), studentAnchorBps,
    requiredWork: mulDiv(work, modelWorkBps(model), 10000), residentMU: model.residentMU, rights: inheritedModelRights(state, model.id, content) };
}

function teacherEvidence(state: Readonly<GameState>, model: ModelVersion, atWeek: number) {
  const reports = Object.values(state.slices.models.reports).filter(report => report.modelId === model.id && report.companyId === model.companyId && report.heldOut && report.week <= atWeek);
  return { core: reports.some(report => isCapabilitySuite(report.suiteId)), advanced: reports.some(report => report.suiteId === ADVANCED_EVALUATION_SUITE.id) };
}

export function hasTeacherSkillEvaluation(state: Readonly<GameState>, model: ModelVersion, domain: DesignDomain, atWeek: number): boolean {
  const evidence = teacherEvidence(state, model, atWeek);
  return isCoreSkill(domain) ? evidence.core : (ADVANCED_DOMAINS as readonly DesignDomain[]).includes(domain) && evidence.advanced;
}

function teacherResearchReason(state: Readonly<GameState>, companyId: string): string | undefined {
  return hasResearch(state, companyId, DISTILLATION_RULES.researchId) ? undefined : 'Complete Distillation (R13) to train with a teacher.';
}

const evaluatedSkillReason = (domain: DesignDomain): string => isCoreSkill(domain) ? 'Run a held-out capability test on this model.'
  : 'Run the Reasoning, context & multimodal test on this model.';
const rightsReason = 'The teacher’s license and its training evidence must allow weight transfer.';

export function studioTeacherOptions(state: Readonly<GameState>, companyId: string, content: GameContent) {
  const researchReason = teacherResearchReason(state, companyId);
  return Object.values(state.slices.models.versions).filter(model => model.companyId === companyId).map(model => {
    const evidence = teacherEvidence(state, model, state.week);
    const licenseReason = inheritedModelRights(state, model.id, content).weights ? undefined : rightsReason;
    const unavailable = researchReason ?? manualModelOfflineReason(state, model.id) ?? licenseReason;
    const reason = unavailable ?? (evidence.core || evidence.advanced ? undefined : 'Test this model before choosing it as a teacher.');
    const skills = [...DOMAINS, ...ADVANCED_DOMAINS].map(domain => ({ domain, scoreBps: teacherSkillScore(model, domain),
      reason: unavailable ?? ((isCoreSkill(domain) ? evidence.core : evidence.advanced) ? undefined : evaluatedSkillReason(domain)) }));
    return { id: model.id, name: model.name, reason, skills };
  });
}

export function studioCompressionTeacher(state: Readonly<GameState>, companyId: string, spec: ModelDesignSpec, content: GameContent, atWeek = state.week): {
  teacher: { model: ModelVersion; domain: DesignDomain } | null; reason?: Rejection;
} {
  const stage = spec.curriculum.stages.find(item => item.kind === 'compress');
  if (!stage?.teacherModelId) return { teacher: null };
  const model = state.slices.models.versions[stage.teacherModelId], domain = stage.focus;
  const research = teacherResearchReason(state, companyId);
  if (research) return { teacher: null, reason: { code: 'NOT_READY', message: research } };
  if (!model || model.companyId !== companyId || !domain) return { teacher: null, reason: { code: 'NOT_READY', message: 'Choose one of your own models and the skill it will teach.' } };
  const offline = manualModelOfflineReason(state, model.id);
  if (offline) return { teacher: null, reason: { code: 'NOT_READY', message: offline } };
  if (!hasTeacherSkillEvaluation(state, model, domain, atWeek)) return { teacher: null, reason: { code: 'NOT_READY', message: evaluatedSkillReason(domain) } };
  if (!inheritedModelRights(state, model.id, content).weights) return { teacher: null, reason: { code: 'NOT_READY', message: rightsReason } };
  return { teacher: { model, domain } };
}
