import type { ModelVersion } from '../contracts/types';
import { canonicalStateHash } from './canonical';

/** A model's identity is stamped once, when the version is created, and stored as
 * `ModelVersion.identityFingerprint`. Evidence compares against the stored value, so
 * changing a formula or a default later never changes the identity of an existing model. */
export type UnstampedModel = Omit<ModelVersion, 'identityFingerprint' | 'studioQuirk'> & Partial<Pick<ModelVersion, 'identityFingerprint' | 'studioQuirk'>>;

/** The identity formula of content version 1.0.0-alpha.2. It hashes the model's intrinsic
 * properties, never its display name, release status or report pointers, and is the same
 * value as `policyModelFingerprint` gave for a model at that version.
 * Do not edit this function: the alpha.1 save migration backfills with it, and its output
 * must stay the same forever. To change the identity of new models, add a new function and
 * point `stampModelIdentity` at it. */
export function modelIdentityFingerprintV1(model: UnstampedModel): string {
  return canonicalStateHash({ id: model.id, companyId: model.companyId, family: model.family, architecture: model.architecture,
    capabilityBps: model.capabilityBps, reliabilityBps: model.reliabilityBps, residentMU: model.residentMU,
    behavior: model.behavior ?? { confidentErrorBps: 1000, falseRefusalBps: 700 }, ...(model.policy ? { policy: model.policy } : {}),
    ...(model.runtimeVariant ? { runtimeVariant: model.runtimeVariant } : {}), ...(model.planner ? { planner: model.planner } : {}),
    ...(model.parentModelId ? { parentModelId: model.parentModelId } : {}),
    ...(model.trainingEvidenceId ? { trainingEvidenceId: model.trainingEvidenceId } : {}) });
}

/** Set the identity of a model version that is being created. Call it once, at creation. */
export function stampModelIdentity<T extends UnstampedModel>(model: T): T & Pick<ModelVersion, 'identityFingerprint' | 'studioQuirk'> {
  return { ...model, studioQuirk: model.studioQuirk ?? null, identityFingerprint: modelIdentityFingerprintV1(model) };
}

export const isModelIdentityFingerprint = (value: unknown): value is string => typeof value === 'string' && /^[0-9a-f]{8}$/.test(value);
