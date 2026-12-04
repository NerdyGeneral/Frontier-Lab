import type { GameState, Rejection } from '../contracts/types';
import { prototypeReleaseRejection } from './experimental-models';
import { policyReleaseRejection } from './policy-holdouts';
import { modelUnavailableReason } from './world-model-availability';

export function commercialReleaseEvidenceRejection(state: Readonly<GameState>, modelId: string): Rejection | undefined {
  return prototypeReleaseRejection(state, modelId) ?? policyReleaseRejection(state, modelId);
}

/** Internal testing uses its own evidence rules. Commercial assignments must
 * first prove each experimental method and then satisfy the existing policy gate. */
export function commercialReleaseRejection(state: Readonly<GameState>, modelId: string): Rejection | undefined {
  const message = modelUnavailableReason(state, modelId);
  if (message) return { code: 'NOT_READY', message };
  return commercialReleaseEvidenceRejection(state, modelId);
}
