import type { GameState } from '../contracts/types';
import type { CalibratedRoutingBinding } from '../contracts/calibrated-routing';
import { CALIBRATED_ROUTING_RESEARCH, calibrationBindingRejection, unsupportedCalibrationContext } from '../modules/calibrated-routing';
import { canonicalStateHash } from './canonical';

const check = (condition: unknown, message: string): void => { if (!condition) throw new Error(message); };
function exact(value: unknown, keys: string[], label: string): void {
  check(!!value && typeof value === 'object' && !Array.isArray(value), `${label} must be a record.`);
  check(Object.keys(value as object).sort().join() === keys.sort().join(), `${label} contains unknown or missing fields.`);
}
function id(value: unknown, label: string): void {
  check(typeof value === 'string' && value.length > 0 && value.length <= 160 && !/[\u0000-\u001f\u007f]/.test(value)
    && !['__proto__', 'prototype', 'constructor'].includes(value), `${label} is invalid.`);
}

/** Historical captures validate their own paid inputs, never the current offer
 * configuration. A product edit makes a live binding stale without rewriting it. */
export function assertCalibratedRoutingBinding(state: GameState, binding: CalibratedRoutingBinding, companyId: string, atWeek: number): void {
  exact(binding, ['protocol', 'primaryReportId', 'secondaryReportId', 'qualityFloorBps', 'primaryModelId', 'secondaryModelId',
    'primaryModelFingerprint', 'secondaryModelFingerprint', 'evidenceFingerprint', 'context', 'slices'], 'Calibrated routing binding');
  for (const field of ['primaryReportId', 'secondaryReportId', 'primaryModelId', 'secondaryModelId', 'primaryModelFingerprint', 'secondaryModelFingerprint', 'evidenceFingerprint'] as const) id(binding[field], `Calibrated routing ${field}`);
  exact(binding.context, ['productKind', 'features', 'workloadId', 'sessionProfile', 'retrievalId'], 'Calibrated workload context');
  check(['basic-chat', 'developer-api', 'business-docs'].includes(binding.context.productKind), 'Calibrated product kind is invalid.');
  exact(binding.context.features, ['memory', 'extendedContext', 'deepReasoning'], 'Calibrated workload features');
  check(Object.values(binding.context.features).every(value => typeof value === 'boolean'), 'Calibrated feature flags must be boolean.');
  check(binding.context.workloadId === null || ['general', 'local'].includes(binding.context.workloadId), 'Calibrated workload promise was not measured.');
  check(binding.context.sessionProfile === null && binding.context.retrievalId === null && !unsupportedCalibrationContext(binding.context), 'Calibrated installation captured unsupported request context.');
  check(Array.isArray(binding.slices) && binding.slices.length > 0 && binding.slices.length <= 8, 'Calibrated slice map is invalid.');
  for (const slice of binding.slices) {
    exact(slice, ['sliceId', 'weightBps', 'route'], 'Calibrated slice decision');
    id(slice.sliceId, 'Calibrated slice');
    check(Number.isSafeInteger(slice.weightBps) && slice.weightBps > 0 && slice.weightBps <= 10000 && ['primary', 'secondary'].includes(slice.route), 'Calibrated slice weight or route is invalid.');
  }
  const rejection = calibrationBindingRejection(state, binding, companyId, atWeek);
  check(!rejection, rejection ?? 'Calibrated evidence is invalid.');
}

export function assertCalibratedRoutingState(state: GameState): void {
  for (const installation of Object.values(state.slices.products.efficiencyInstalls ?? {})) {
    if (installation.calibration === undefined && installation.routingMode === undefined && installation.calibrationFingerprint === undefined) continue;
    check(installation.kind === 'routing' && installation.routingProtocol === 2 && !!installation.calibration,
      'Only a routing installation can carry measured calibration and its operating mode.');
    check(installation.routingMode === 'preset' || installation.routingMode === 'calibrated', 'Calibrated routing needs an explicit operating mode.');
    const binding = installation.calibration!;
    check(installation.calibrationFingerprint === canonicalStateHash(binding), 'Calibrated installation changed its frozen evidence, quality floor or slice mapping.');
    check(binding.primaryModelId === installation.modelId && binding.secondaryModelId === installation.secondaryModelId,
      'Calibrated installation differs from its exact model pair.');
    const product = state.slices.products.offers[installation.productId];
    check(product?.companyId === installation.companyId && product.kind === binding.context.productKind, 'Calibrated routing belongs to a different product kind or company.');
    assertCalibratedRoutingBinding(state, binding, installation.companyId, installation.startedWeek - 1);
    check((state.slices.research.completedByCompany[installation.companyId] ?? []).includes(CALIBRATED_ROUTING_RESEARCH)
      && Object.values(state.slices.research.projects).some(project => project.companyId === installation.companyId && project.researchId === CALIBRATED_ROUTING_RESEARCH
        && project.status === 'complete' && project.availableWeek !== undefined && project.availableWeek <= installation.startedWeek
        && project.id.startsWith('research-') && state.commandReceipts[project.id.slice('research-'.length)]?.status === 'accepted'
        && state.commandReceipts[project.id.slice('research-'.length)]?.week === project.startedWeek
        && state.slices.company.postedFacts[project.id + ':fee'] === true), 'Calibrated routing needs its paid R8B discovery before installation.');
    check(installation.id.startsWith('efficiency:') && state.commandReceipts[installation.id.slice('efficiency:'.length)]?.status === 'accepted'
      && state.commandReceipts[installation.id.slice('efficiency:'.length)]?.week === installation.startedWeek,
    'Calibrated installation needs an accepted paid rollout command at its recorded boundary.');
  }
}
