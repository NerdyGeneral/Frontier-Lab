import type { GameState, ModelVersion } from '../contracts/types';
import { mulDiv } from './math';

/** Alpha.7 used the untrained 12% baseline and 125% adversarial multiplier. */
export function backfillPolicyCharacterThresholds(state: GameState): void {
  const models = state.slices.models;
  const threshold = (model: ModelVersion | undefined) => Math.min(10000, mulDiv(model?.policy?.currentUnsafeComplianceBps ?? 1200, 12500, 10000));
  for (const run of Object.values(models.evaluationRuns)) if (run.policy) run.policy.adversarialUnsafeBps ??= threshold(models.versions[run.modelId]);
  for (const report of Object.values(models.reports)) if (report.policy) report.policy.adversarialUnsafeBps ??= threshold(models.versions[report.modelId]);
}
