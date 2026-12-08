import type { GameState } from '../contracts/types';
import { modelChallengeDefinition } from '../content/model-challenges';

/** Model housekeeping (alpha.16): per-company automatic evaluation and archive settings, the
 * automatic evaluation records, and the reward on challenge results.
 *
 * Existing labs get the same empty settings as a new lab: a company without an entry uses the
 * content defaults, and an entry is written the first time the lab pins a model or changes a
 * setting. A title earned before rewards
 * existed keeps its standing offer bonus but not the one-time trust gain, which belonged to the
 * week it was earned. */
export function backfillAlpha16Models(state: GameState): void {
  const models = state.slices.models as Partial<GameState['slices']['models']> & GameState['slices']['models'];
  if (!models.housekeeping || typeof models.housekeeping !== 'object') models.housekeeping = {};
  if (!models.autoEvaluations || typeof models.autoEvaluations !== 'object') models.autoEvaluations = {};
  for (const report of Object.values(models.reports ?? {})) {
    const receipt = report.challenge;
    if (!receipt || Object.hasOwn(receipt, 'reward')) continue;
    const tier = modelChallengeDefinition(report.suiteId);
    receipt.reward = receipt.passed && tier?.reward ? { trustGainBps: 0, offerValueBonusBps: tier.reward.offerValueBonusBps } : null;
  }
}
