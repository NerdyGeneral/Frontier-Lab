import { findResearchProject } from './research-jobs';
import { ERA_MIN_RESEARCH_FACTOR_BPS } from '../content/research-era-rules';
import { ERA_TECHNOLOGIES, ERA_TECHNOLOGY_ORDER, isTechnologyDefinition } from '../content/research-eras';
import type { GameContent, GameState } from '../contracts/types';
import { mulDiv } from '../core/math';

export function researchKnownAt(state: Readonly<GameState>, companyId: string, researchId: string, atWeek = state.week): boolean {
  if (!state.slices.research.completedByCompany[companyId]?.includes(researchId)) return false;
  const project = findResearchProject(state.slices.research, companyId, researchId);
  return !project || (project.availableWeek !== undefined && project.availableWeek <= atWeek);
}

export function technologyEffects(state: Readonly<GameState>, companyId: string, atWeek = state.week, content?: GameContent) {
  return (content?.research ?? ERA_TECHNOLOGIES).filter(isTechnologyDefinition)
    .filter(definition => definition.implemented && researchKnownAt(state, companyId, definition.id, atWeek))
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
