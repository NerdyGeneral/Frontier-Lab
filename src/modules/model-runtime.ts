import type { GameContent, GameState, ModelVersion, WorkRequest } from '../contracts/types';
import type { ModelFit } from '../contracts/wave4-hardware';
import { RIVAL_STARTS } from '../core/wave2-state';
import { SPARSE_DESIGN } from '../content/wave4-research';
import { mulDiv } from '../core/math';
import { isCapabilitySuite } from './evaluation-classification';
import { trainingTeacherForModel } from './training-teacher-work';
import { studioModelExperimentParentIds } from './studio-model-lineage';

export function modelWorkBps(model: ModelVersion): number {
  return mulDiv(model.modelDesign?.servingWorkBps ?? (model.architecture === 'sparse' ? SPARSE_DESIGN.servingWorkBps : 10000), model.runtimeVariant?.servingWorkBps ?? 10000, 10000);
}
export function modelArchitectureHints(model: Pick<ModelVersion, 'architecture' | 'family'>,
  workloadKind: 'inference' | 'training' | 'general' = 'inference'): Pick<WorkRequest, 'modelArchitecture' | 'modelFamily' | 'workloadKind' | 'requiresFastFabric'> {
  return { modelArchitecture: model.architecture, modelFamily: model.family, workloadKind,
    ...(model.architecture === 'sparse' ? { requiresFastFabric: true } : {}) };
}

export function modelExecutionHints(model: Pick<ModelVersion, 'architecture' | 'family' | 'modelDesign'>,
  workloadKind: 'inference' | 'training' | 'general' = 'inference'): ReturnType<typeof modelArchitectureHints> & Pick<WorkRequest, 'modelFit'> {
  const customization = model.modelDesign?.customization?.choices, system = model.modelDesign?.system?.spec;
  const precision = customization?.precision ?? 'full';
  const context = customization?.contextWindow ?? 'standard';
  const experts = system?.kind === 'experts' ? system.experts : 0;
  return { ...modelArchitectureHints(model, workloadKind),
    ...(precision !== 'full' || context !== 'standard' || experts !== 0 ? { modelFit: { precision, context, experts } } : {}) };
}

export function pairedModelExecutionHints(primary: ModelVersion, secondary?: ModelVersion | null): ReturnType<typeof modelExecutionHints> & Pick<WorkRequest, 'secondaryModelFit'> {
  const hints = modelExecutionHints(primary);
  if (!secondary) return hints;
  const other = modelExecutionHints(secondary).modelFit;
  if (!hints.modelFit && !other) return hints;
  const empty: ModelFit = { precision: 'full', context: 'standard', experts: 0 };
  const first = hints.modelFit ?? empty, second = other ?? empty;
  return first.precision === second.precision && first.context === second.context && first.experts === second.experts
    ? hints : { ...hints, secondaryModelFit: second };
}
export function hasCapabilityEvaluation(state: Readonly<GameState>, modelId: string): boolean {
  const model = state.slices.models.versions[modelId];
  return !!model && Object.values(state.slices.models.reports).some(report => report.modelId === model.id && report.companyId === model.companyId && report.heldOut && isCapabilitySuite(report.suiteId));
}
/** Rights intersect through training ancestry and teachers; independent foundations start a new lineage. */
export function inheritedModelRights(state: Readonly<GameState>, modelId: string, content: GameContent): { hosted: boolean; weights: boolean } {
  const visit = (id: string, path: ReadonlySet<string>): { hosted: boolean; weights: boolean } => {
    if (path.has(id)) return { hosted: false, weights: false };
    const model = state.slices.models.versions[id];
    if (!model) return { hosted: false, weights: false };
    if (model.id === content.seedModel.id && model.companyId === content.seedModel.companyId) return { hosted: true, weights: true };
    if (model.scenarioStart === true && RIVAL_STARTS.some(seed => model.companyId === 'rival-' + seed.id && model.id === model.companyId + '-model-1')) return { hosted: true, weights: true };
    const next = new Set(path); next.add(id);
    if (model.runtimeVariant) {
      const source = state.slices.models.versions[model.runtimeVariant.sourceModelId];
      return source?.companyId === model.companyId ? visit(source.id, next) : { hosted: false, weights: false };
    }
    const operationParents = studioModelExperimentParentIds(state, model);
    if (operationParents.length) {
      const rights = operationParents.map(parentId => visit(parentId, next));
      return { hosted: rights.every(parent => parent.hosted), weights: rights.every(parent => parent.weights) };
    }
    const run = model.trainingRunId ? state.slices.models.trainingRuns[model.trainingRunId] : undefined;
    if (!run || run.companyId !== model.companyId) return { hosted: false, weights: false };
    // Historical runs retain their paid license semantics and captured release identities.
    // A new foundation's selected base is only a comparison reference, not training input.
    const transferSource = run.plan?.modelDesign?.studio.transfer?.sourceModelId;
    const inherited = run.plan?.kind === 'foundation' && (run.plan.foundationRights === 'independent' || transferSource)
      ? { hosted: true, weights: true } : visit(run.baseModelId, next);
    const transferred = transferSource ? visit(transferSource, next) : { hosted: true, weights: true };
    const rights = run.plan?.corpus.rights ?? run.evidence.rights;
    const teaching = trainingTeacherForModel(run, model.id);
    const teacher = teaching ? visit(teaching.modelId, next) : { hosted: true, weights: true };
    const replay = run.plan?.replay?.corpus.rights ?? { hosted: true, weights: true };
    const curriculum = run.plan?.curriculum?.tracks ?? [];
    return { hosted: inherited.hosted && transferred.hosted && rights.hosted && teacher.hosted && replay.hosted && curriculum.every(track => track.corpus.rights.hosted),
      weights: inherited.weights && transferred.weights && rights.weights && teacher.weights && replay.weights && curriculum.every(track => track.corpus.rights.weights) };
  };
  return visit(modelId, new Set());
}
