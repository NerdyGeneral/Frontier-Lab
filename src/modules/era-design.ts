import type { ModelDesignSpec, ModelFamily } from '../contracts/model-design';
import type { EraDesignReceipt, TechnologyEffect } from '../contracts/research-eras';
import type { GameState } from '../contracts/types';
import { BASE_FRONTIER_MAX_MILLIONS, ERA_DESIGN_COMPUTE_EFFICIENCY_MAX_BPS, ERA_DESIGN_DELTA_LIMITS, ERA_DESIGN_MULTIPLIER_MINIMUMS } from '../content/era-design';
import { ERA_TECHNOLOGY_ORDER } from '../content/research-eras';
import { mulDiv } from '../core/math';
import { technologyEffects } from './era-technology-effects';

type BoundedBelow = keyof typeof ERA_DESIGN_MULTIPLIER_MINIMUMS;
type Multiplier = BoundedBelow | 'computeEfficiencyBps';
type Delta = keyof typeof ERA_DESIGN_DELTA_LIMITS;
const boundedBelowKeys = Object.keys(ERA_DESIGN_MULTIPLIER_MINIMUMS) as BoundedBelow[];
const multiplierKeys: Multiplier[] = [...boundedBelowKeys, 'computeEfficiencyBps'];
const deltaKeys = Object.keys(ERA_DESIGN_DELTA_LIMITS) as Delta[];
const inheritedOperation = ['servingWorkBps', 'residentMemoryBps', 'sessionMemoryBps', 'scaleCostBps'] as const;
const isOperation = (key: Multiplier) => (inheritedOperation as readonly Multiplier[]).includes(key);

function usesDesignOption(spec: ModelDesignSpec, effect: Extract<TechnologyEffect, { kind: 'design-option' }>): boolean {
  if (effect.field === 'contextK') return spec.architecture.contextK === effect.value;
  if (effect.field === 'stateSlots') return spec.system?.kind === 'stateful' && spec.system.stateSlots === effect.value;
  if (effect.field === 'maxPasses') return spec.system?.kind === 'adaptive' && spec.system.maxPasses === effect.value;
  return effect.field === 'familyMaxMillions' && spec.family === effect.family && spec.parameterMillions > BASE_FRONTIER_MAX_MILLIONS;
}

export function researchedFamilyMaxMillions(state: Readonly<GameState>, companyId: string, family: ModelFamily, baseMaximum: number, atWeek = state.week): number {
  if (family !== 'frontier') return baseMaximum;
  let maximum = baseMaximum;
  for (const { effect } of technologyEffects(state, companyId, atWeek)) {
    if (effect.kind === 'design-option' && effect.field === 'familyMaxMillions' && effect.family === family) maximum = Math.max(maximum, effect.value);
  }
  return maximum;
}

/** Compose only known effects at admission. Training can change an adaptation's learned
 * metrics, while the base model keeps its hardware costs and per-account memory. */
export function createEraDesignReceipt(state: Readonly<GameState>, companyId: string, spec: ModelDesignSpec,
  atWeek = state.week, base?: EraDesignReceipt): EraDesignReceipt | undefined {
  const receipts: EraDesignReceipt = {
    version: 1, researchIds: [], servingWorkBps: 10_000, residentMemoryBps: 10_000, computeEfficiencyBps: 10_000,
    capacityBonusBps: 0, reliabilityFailureBps: 10_000, evidenceBps: 10_000, checkpointOverheadBps: 10_000, scaleCostBps: 10_000,
    sessionMemoryBps: 10_000, verifiedDeltaBps: 0, retentionDeltaBps: 0, controlDeltaBps: 0,
    reasoningCeilingDeltaBps: 0, methodBonusBps: 0,
  };
  const adaptation = spec.mode === 'adaptation';
  const contributors = new Set<string>();
  for (const { researchId, effect } of technologyEffects(state, companyId, atWeek)) {
    if (effect.kind === 'design-option') {
      if (usesDesignOption(spec, effect)) contributors.add(researchId);
    } else if (effect.kind === 'report-bonus') {
      if (effect.controlDeltaBps !== undefined) {
        receipts.controlDeltaBps += effect.controlDeltaBps;
        contributors.add(researchId);
      }
      if (effect.methodBonus && (effect.methodBonus.when === 'adaptation-mode' ? adaptation : spec.curriculum.stages.some(stage => stage.kind === 'reinforce'))) {
        receipts.methodBonusBps += effect.methodBonus.bps;
        contributors.add(researchId);
      }
    } else if (effect.kind === 'design-modifier' || effect.kind === 'system-metric' && spec.system?.kind === effect.when) {
      for (const key of multiplierKeys) {
        if (!(key in effect)) continue;
        // Scale savings only exist for parameters above the base Frontier maximum.
        if (key === 'scaleCostBps' && spec.parameterMillions <= BASE_FRONTIER_MAX_MILLIONS) continue;
        if (adaptation && isOperation(key)) {
          if (base?.researchIds.includes(researchId)) contributors.add(researchId);
        } else {
          receipts[key] = mulDiv(receipts[key], (effect as Partial<Record<Multiplier, number>>)[key]!, 10_000);
          contributors.add(researchId);
        }
      }
      for (const key of deltaKeys) {
        if (!(key in effect)) continue;
        receipts[key] += (effect as Partial<Record<Delta, number>>)[key]!;
        contributors.add(researchId);
      }
    }
  }
  if (!contributors.size) return;
  if (adaptation && base) for (const key of inheritedOperation) receipts[key] = base[key];
  for (const key of boundedBelowKeys) receipts[key] = Math.max(ERA_DESIGN_MULTIPLIER_MINIMUMS[key], receipts[key]);
  receipts.computeEfficiencyBps = Math.min(ERA_DESIGN_COMPUTE_EFFICIENCY_MAX_BPS, receipts.computeEfficiencyBps);
  for (const key of deltaKeys) receipts[key] = Math.min(ERA_DESIGN_DELTA_LIMITS[key], receipts[key]);
  receipts.researchIds = [...contributors].sort(ERA_TECHNOLOGY_ORDER);
  return receipts;
}

/** The parameter count that prices memory, compute, evidence, preparation, setup and serving:
 * every parameter above the base Frontier maximum costs `scaleCostBps` of an ordinary one. */
export function eraCostedMillions(parameterMillions: number, era: Pick<EraDesignReceipt, 'scaleCostBps'> | undefined): number {
  if (!era || era.scaleCostBps >= 10_000 || parameterMillions <= BASE_FRONTIER_MAX_MILLIONS) return parameterMillions;
  return BASE_FRONTIER_MAX_MILLIONS + mulDiv(parameterMillions - BASE_FRONTIER_MAX_MILLIONS, era.scaleCostBps, 10_000, 'ceil');
}

/** Repeatable costs for a new checkpoint schedule. Existing jobs keep their saved amounts. */
export function eraCheckpointOverheadBps(state: Readonly<GameState>, companyId: string, atWeek = state.week): number {
  let basisPoints = 10_000;
  for (const { effect } of technologyEffects(state, companyId, atWeek)) {
    if (effect.kind === 'design-modifier' && effect.checkpointOverheadBps !== undefined) basisPoints = mulDiv(basisPoints, effect.checkpointOverheadBps, 10_000);
  }
  return Math.max(ERA_DESIGN_MULTIPLIER_MINIMUMS.checkpointOverheadBps, basisPoints);
}
