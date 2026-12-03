import { OVER_TRAINING, RETRIEVAL_NATIVE, TRANSFER_RULES } from '../content/training-studio-experimental-design';
import type { DesignDomain, ModelDesignReceipt, ModelDesignSpec } from '../contracts/model-design';
import type { StudioExperimentId, StudioExperimentUse } from '../contracts/studio-experiments';
import type { StudioOverTrainingReceipt, StudioReceipt, StudioRetrievalNativeReceipt, StudioTransferReceipt } from '../contracts/training-studio';
import type { GameContent, GameState, ModelVersion, ModuleContext, Rejection, TrainingRun } from '../contracts/types';
import type { CapabilityScores } from '../contracts/wave2-lab';
import { mulDiv } from '../core/math';
import { studioExperimentStatus, studioExperimentUse } from './experimental-models';
import { inheritedModelRights } from './model-runtime';
import { topWeightedSkill } from './studio-curriculum';

type ArchitectureExperiment = 'T5' | 'T16';
export type StudioExperimentScales = Partial<Record<ArchitectureExperiment, number>>;
export type StudioPrototypeOutlook = 'actual' | 'forecast' | 'nominal' | StudioExperimentScales;

/** Prototype strength scales the distance from a neutral effect. */
export const scaleStudioEffect = (effectBps: number, strengthBps = 10000): number =>
  10000 + Math.trunc((effectBps - 10000) * strengthBps / 10000);

export function studioDesignExperiments(state: Readonly<GameState>, companyId: string, spec: ModelDesignSpec,
  outlook: StudioPrototypeOutlook, atWeek: number, parent?: ModelVersion): { uses: StudioExperimentUse[]; scales: StudioExperimentScales } {
  const scale: StudioExperimentScales = {}, uses = new Map<StudioExperimentId, StudioExperimentUse>();
  for (const id of [spec.architecture.backbone === 'neuro-symbolic' ? 'T5' : null, spec.architecture.retrievalNative ? 'T16' : null] as const) {
    if (!id) continue;
    const inherited = spec.mode === 'adaptation' ? parent?.modelDesign?.studio.experimental.find(use => use.researchId === id) : undefined;
    const current = studioExperimentUse(state, companyId, id, 0, atWeek);
    const use = inherited ? { ...inherited, proven: inherited.proven || current?.proven === true } : current;
    if (!use) continue;
    const status = studioExperimentStatus(state, companyId, id, atWeek);
    let apparent = 10000;
    if (outlook === 'actual' || outlook !== 'nominal' && use.proven) apparent = use.scaleBps;
    else if (outlook !== 'nominal' && status === 'failed') apparent = current?.scaleBps ?? 10000;
    else if (typeof outlook === 'object') apparent = outlook[id] ?? 10000;
    scale[id] = apparent;
    uses.set(id, { ...use, scaleBps: apparent });
  }
  for (const inherited of parent?.modelDesign?.studio.experimental ?? []) {
    const current = studioExperimentUse(state, companyId, inherited.researchId, 0, atWeek);
    if (!uses.has(inherited.researchId) || (!inherited.proven && !current?.proven && uses.get(inherited.researchId)!.proven)) {
      const proven = inherited.proven || current?.proven === true;
      const status = studioExperimentStatus(state, companyId, inherited.researchId, atWeek);
      let scaleBps = 10000;
      if (outlook === 'actual' || outlook !== 'nominal' && proven) scaleBps = inherited.scaleBps;
      else if (outlook !== 'nominal' && status === 'failed') scaleBps = current?.scaleBps ?? 10000;
      uses.set(inherited.researchId, { ...inherited, proven, scaleBps });
    }
  }
  return { uses: [...uses.values()].sort((a, b) => a.researchId.localeCompare(b.researchId)), scales: scale };
}

export function studioRetrievalNativeTerms(enabled: boolean, scaleBps = 10000): StudioRetrievalNativeReceipt | null {
  return enabled ? {
    documentCapacityBps: scaleStudioEffect(RETRIEVAL_NATIVE.effects.skillBps.documents, scaleBps),
    confidentErrorBps: scaleStudioEffect(RETRIEVAL_NATIVE.confidentErrorBps, scaleBps),
    storeMemoryMU: RETRIEVAL_NATIVE.storeMemoryMU, upkeepStaff: RETRIEVAL_NATIVE.upkeepStaff,
  } : null;
}

export function studioTransferRejection(state: Readonly<GameState>, companyId: string, spec: ModelDesignSpec, content: GameContent): Rejection | undefined {
  const id = spec.architecture.transferFromModelId;
  if (!id) return;
  if (spec.mode !== 'foundation') return { code: 'NOT_READY', message: 'Start a new foundation to transfer skills between architectures.' };
  const source = state.slices.models.versions[id];
  if (source?.companyId !== companyId || source.runtimeVariant) return { code: 'NOT_READY', message: 'Choose one of your original model versions as a transfer source.' };
  if ((source.modelDesign?.spec.architecture.backbone ?? 'transformer') === spec.architecture.backbone)
    return { code: 'NOT_READY', message: 'Choose a transfer source with a different backbone from this foundation.' };
  if (!inheritedModelRights(state, id, content).weights) return { code: 'NOT_READY', message: 'The source model and its evidence must allow weight transfer.' };
}

export function studioTransferReceipt(source: ModelVersion | undefined): StudioTransferReceipt | null {
  if (!source) return null;
  const { anchorShareBps, charterShareBps, workBps, feeBps } = TRANSFER_RULES;
  return { sourceModelId: source.id, sourceFingerprint: source.identityFingerprint, anchorShareBps, charterShareBps, workBps, feeBps };
}

export function studioFoundationAnchor(transfer: StudioTransferReceipt | null, source: ModelVersion | undefined): CapabilityScores {
  const anchor: CapabilityScores = { conversation: 2000, documents: 2000, coding: 1000, tools: 1000 };
  if (transfer && source) for (const skill of Object.keys(anchor) as (keyof CapabilityScores)[]) {
    anchor[skill] = Math.max(anchor[skill], mulDiv(source.capabilityBps[skill], transfer.anchorShareBps, 10000));
  }
  return anchor;
}

export function studioOverTrainingReceipt(spec: ModelDesignSpec): StudioOverTrainingReceipt | null {
  if (!spec.run.overTraining) return null;
  const { extraWorkBps, jumpChanceBps, jumpBps } = OVER_TRAINING;
  return { skill: topWeightedSkill(spec.dataMix), extraWorkBps, jumpChanceBps, jumpBps, resultBps: null };
}

/** The lab calls this once, after useful work, preparation and all checkpoint charges finish. */
export function resolveStudioOverTraining(run: TrainingRun, ctx: Pick<ModuleContext, 'random'>): void {
  const result = run.plan?.modelDesign?.studio.overTraining;
  if (result && result.resultBps === null) {
    result.resultBps = ctx.random.draw('overtrain:' + run.plan!.identity) * 10000 < result.jumpChanceBps ? result.jumpBps : 0;
  }
}

export function studioOverTrainingJump(studio: StudioReceipt | undefined, domain: DesignDomain, work: number): number {
  const result = studio?.overTraining;
  return result?.skill === domain && work >= studio!.stages.at(-1)!.endWork ? result.resultBps ?? 0 : 0;
}

export function studioOverTrainingDesignAt(design: ModelDesignReceipt, work: number): ModelDesignReceipt {
  const result = design.studio.overTraining;
  if (!result || result.resultBps === null) return design;
  if (work < design.studio.stages.at(-1)!.endWork) return { ...design, studio: { ...design.studio, overTraining: { ...result, resultBps: null } } };
  if (!result.resultBps) return design;
  const advance = <Scores extends Partial<Record<DesignDomain, number>>>(scores: Scores): Scores => {
    const old = scores[result.skill];
    return old === undefined ? scores : { ...scores, [result.skill]: Math.min(10000, old + result.resultBps!) };
  };
  return { ...design, ceilings: advance(design.ceilings), advancedCeilings: advance(design.advancedCeilings) };
}
