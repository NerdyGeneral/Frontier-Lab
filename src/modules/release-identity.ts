import { CONTENT } from '../content/catalog';
import type { GameContent, GameState, Rejection } from '../contracts/types';
import type { EvaluatedReleaseIdentity } from '../contracts/wave27-canary';
import { canonicalStateHash } from '../core/canonical';
import { inheritedModelRights } from './model-runtime';
import { paidPolicyCapabilityBaseline, policyHoldoutReport } from './policy-holdouts';
import { commercialReleaseEvidenceRejection } from './commercial-models';
import { modelUnavailableReason } from './world-model-availability';

const reject = (message: string): Rejection => ({ code: 'NOT_READY', message });

/** Captured report IDs remain valid when another evaluation is later completed. The model is
 * compared by its stored identity and the policy report by the model's stored pointer, so a
 * formula change never makes a captured release look different. */
export function evaluatedReleaseEvidenceReason(state: Readonly<GameState>, identity: EvaluatedReleaseIdentity,
  content: GameContent = CONTENT, atWeek = state.week): Rejection | undefined {
  const model = state.slices.models.versions[identity.modelId];
  if (!model || model.status === 'checkpoint') return reject('Choose a completed owned model version with paid release evidence.');
  if (identity.modelFingerprint !== model.identityFingerprint
    || identity.runtimeSourceModelId !== (model.runtimeVariant?.sourceModelId ?? null)
    || identity.runtimeFingerprint !== (model.runtimeVariant ? canonicalStateHash(model.runtimeVariant) : null)) return reject('The captured model or runtime identity changed.');
  if (!paidPolicyCapabilityBaseline(state, model, identity.capabilityReportId, atWeek)) return reject('This exact model needs a completed paid capability report before release.');
  const policyReason = commercialReleaseEvidenceRejection(state, model.id); if (policyReason) return policyReason;
  if (model.policy) {
    // The captured report must be the model's own paid report. A model has one policy report,
    // which its stored pointer names, so a later evaluation cannot replace it.
    const report = policyHoldoutReport(state, model.id);
    if (!report || report.id !== identity.policyReportId || report.week > atWeek) return reject('The captured policy-trained model needs its exact paid policy report.');
  } else if (identity.policyReportId !== null) return reject('An ordinary model cannot invent policy qualification.');
  const rights = inheritedModelRights(state, model.id, content);
  if (identity.rights.hosted !== rights.hosted || identity.rights.weights !== rights.weights) return reject('Inherited model rights differ from the captured release identity.');
}

export function evaluatedReleaseIdentityReason(state: Readonly<GameState>, identity: EvaluatedReleaseIdentity,
  content: GameContent = CONTENT, atWeek = state.week): Rejection | undefined {
  const unavailable = modelUnavailableReason(state, identity.modelId, atWeek);
  return unavailable ? reject(unavailable) : evaluatedReleaseEvidenceReason(state, identity, content, atWeek);
}

export function getEvaluatedReleaseIdentity(state: Readonly<GameState>, modelId: string,
  content: GameContent = CONTENT, atWeek = state.week): EvaluatedReleaseIdentity | null {
  const model = state.slices.models.versions[modelId]; if (!model || model.status === 'checkpoint') return null;
  const report = Object.values(state.slices.models.reports).filter(item => paidPolicyCapabilityBaseline(state, model, item.id, atWeek))
    .sort((a, b) => a.week - b.week || a.id.localeCompare(b.id))[0];
  if (!report) return null;
  const identity: EvaluatedReleaseIdentity = { modelId, modelFingerprint: model.identityFingerprint, capabilityReportId: report.id,
    policyReportId: model.policy ? policyHoldoutReport(state, modelId)?.id ?? null : null,
    runtimeSourceModelId: model.runtimeVariant?.sourceModelId ?? null,
    runtimeFingerprint: model.runtimeVariant ? canonicalStateHash(model.runtimeVariant) : null,
    rights: inheritedModelRights(state, modelId, content) };
  return evaluatedReleaseIdentityReason(state, identity, content, atWeek) ? null : identity;
}
