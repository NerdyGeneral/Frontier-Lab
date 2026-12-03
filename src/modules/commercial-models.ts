import type { GameState, Rejection } from '../contracts/types';
import { prototypeReleaseRejection } from './experimental-models';
import { policyReleaseRejection } from './policy-holdouts';

/** Internal testing uses its own evidence rules. Commercial assignments must
 * first prove each experimental method and then satisfy the existing policy gate. */
export function commercialReleaseRejection(state: Readonly<GameState>, modelId: string): Rejection | undefined {
  return prototypeReleaseRejection(state, modelId) ?? policyReleaseRejection(state, modelId);
}
