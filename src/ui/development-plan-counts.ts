import type { GameState } from '../contracts/types';
import type { DevelopmentPlan } from '../contracts/development-plans';

export type DevelopmentPlanFilter = 'active' | 'blocked' | 'complete';
export function isBlockedDevelopmentPlan(plan: DevelopmentPlan, blockedPlanIds?: ReadonlySet<string>): boolean {
  return plan.status !== 'review' && plan.status !== 'cancelled' && (plan.status === 'blocked' || !!blockedPlanIds?.has(plan.id));
}
export function developmentPlanCounts(game: GameState, blockedPlanIds?: ReadonlySet<string>): Record<DevelopmentPlanFilter, number> {
  const plans = Object.values(game.slices.models.developmentPlans ?? {}).filter(plan => plan.companyId === game.playerCompanyId);
  return {
    active: plans.filter(plan => plan.status !== 'review' && plan.status !== 'cancelled').length
      + game.queuedCommands.filter(command => command.companyId === game.playerCompanyId && command.payload.kind === 'start_development_plan').length,
    blocked: plans.filter(plan => isBlockedDevelopmentPlan(plan, blockedPlanIds)).length,
    complete: plans.filter(plan => plan.status === 'review' || plan.status === 'cancelled').length
      + Object.values(game.slices.models.developmentPlanArchive ?? {}).filter(plan => plan.companyId === game.playerCompanyId).length,
  };
}
