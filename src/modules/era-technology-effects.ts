import { ERA_MIN_RESEARCH_FACTOR_BPS } from '../content/research-era-rules';
import { ERA_OPERATIONS_LIMITS } from '../content/era-operations';
import { ERA_TECHNOLOGIES, ERA_TECHNOLOGY_ORDER, isTechnologyDefinition } from '../content/research-eras';
import type { OperationsModifierKey, TechnologyDefinition, TechnologyEffect } from '../contracts/research-eras';
import type { GameContent, GameState } from '../contracts/types';
import type { ResearchProject } from '../contracts/wave2-lab';
import { mulDiv } from '../core/math';
import { findResearchProject } from './research-jobs';

export function researchKnownAt(state: Readonly<GameState>, companyId: string, researchId: string, atWeek = state.week): boolean {
  if (!state.slices.research.completedByCompany[companyId]?.includes(researchId)) return false;
  const project = findResearchProject(state.slices.research, companyId, researchId);
  return !project || (project.availableWeek !== undefined && project.availableWeek <= atWeek);
}

const definitionsByContent = new WeakMap<readonly unknown[], ReadonlyMap<string, TechnologyDefinition>>();
function technologyIndex(content?: GameContent): ReadonlyMap<string, TechnologyDefinition> {
  const list = content?.research ?? ERA_TECHNOLOGIES;
  let index = definitionsByContent.get(list);
  if (!index) {
    index = new Map(list.filter(isTechnologyDefinition).map(definition => [definition.id, definition]));
    definitionsByContent.set(list, index);
  }
  return index;
}

/** Known technologies' effects in a fixed order. One pass over the company's projects, so callers may use it every week. */
export function technologyEffects(state: Readonly<GameState>, companyId: string, atWeek = state.week, content?: GameContent) {
  const completed = state.slices.research.completedByCompany[companyId];
  if (!completed?.length) return [];
  const index = technologyIndex(content);
  const known = completed.filter(id => index.has(id));
  if (!known.length) return [];
  const projects = new Map<string, ResearchProject>();
  for (const project of Object.values(state.slices.research.projects)) {
    if (project.companyId === companyId && project.status !== 'cancelled' && index.has(project.researchId) && !projects.has(project.researchId))
      projects.set(project.researchId, project);
  }
  return [...new Set(known)].filter(id => {
    const project = projects.get(id);
    return !project || (project.availableWeek !== undefined && project.availableWeek <= atWeek);
  }).map(id => index.get(id)!).filter(definition => definition.implemented)
    .sort((a, b) => ERA_TECHNOLOGY_ORDER(a.id, b.id))
    .flatMap(definition => definition.effects.map(effect => ({ researchId: definition.id, effect })));
}

export function researchThroughput(state: Readonly<GameState>, companyId: string, atWeek = state.week, content?: GameContent) {
  let researchStaffBps = 10_000, trialWorkBps = 10_000, trialNoiseBps = 10_000;
  for (const { effect } of technologyEffects(state, companyId, atWeek, content)) {
    if (effect.kind !== 'research-throughput') continue;
    researchStaffBps = mulDiv(researchStaffBps, effect.researchStaffBps ?? 10_000, 10_000);
    trialWorkBps = mulDiv(trialWorkBps, effect.trialWorkBps ?? 10_000, 10_000);
    trialNoiseBps = mulDiv(trialNoiseBps, effect.trialNoiseBps ?? 10_000, 10_000);
  }
  return { researchStaffBps: Math.max(ERA_MIN_RESEARCH_FACTOR_BPS, researchStaffBps), trialWorkBps: Math.max(ERA_MIN_RESEARCH_FACTOR_BPS, trialWorkBps),
    trialNoiseBps: Math.max(ERA_MIN_RESEARCH_FACTOR_BPS, trialNoiseBps) };
}

export type EraOperationsModifiers = Record<OperationsModifierKey, number>;
export const NEUTRAL_OPERATIONS: Readonly<EraOperationsModifiers> = {
  energyBps: 10_000, sitePowerBps: 10_000, siteCoolingBps: 10_000, fabYieldDeltaBps: 0, fabWorkBps: 10_000, fabricDeltaBps: 0,
  incidentBps: 10_000, freightBps: 10_000,
};

/** The combined operations effects a company has researched by `atWeek`, within content bounds.
 * Each system reads its own key here, in one place; a company with none of these technologies gets the neutral values. */
export function eraOperationsModifiers(state: Readonly<GameState>, companyId: string, atWeek = state.week, content?: GameContent): EraOperationsModifiers {
  const result: EraOperationsModifiers = { ...NEUTRAL_OPERATIONS };
  for (const { effect } of technologyEffects(state, companyId, atWeek, content)) {
    if (effect.kind !== 'operations') continue;
    for (const [key, value] of Object.entries(effect) as [keyof Extract<TechnologyEffect, { kind: 'operations' }>, unknown][]) {
      if (key === 'kind' || typeof value !== 'number') continue;
      if (key in ERA_OPERATIONS_LIMITS.deltas) result[key] += value;
      else result[key] = mulDiv(result[key], value, 10_000);
    }
  }
  for (const [key, [min, max]] of Object.entries(ERA_OPERATIONS_LIMITS.multipliers) as [OperationsModifierKey, readonly [number, number]][])
    result[key] = Math.min(max, Math.max(min, result[key]));
  for (const [key, max] of Object.entries(ERA_OPERATIONS_LIMITS.deltas) as [OperationsModifierKey, number][]) result[key] = Math.min(max, result[key]);
  return result;
}

/** True once the company's fast-fabric pools lend memory to each other. */
export function poolsLinked(state: Readonly<GameState>, companyId: string, atWeek = state.week, content?: GameContent): boolean {
  return technologyEffects(state, companyId, atWeek, content).some(row => row.effect.kind === 'pool-link');
}

/** True once the company has finished the research tree's capstone. */
export function researchTreeComplete(state: Readonly<GameState>, companyId: string, atWeek = state.week): boolean {
  return technologyEffects(state, companyId, atWeek).some(row => row.effect.kind === 'capstone');
}
