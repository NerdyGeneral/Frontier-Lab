import type { GameState, ModelVersion, ProductOffer } from '../contracts/types';
import type { CalibratedRoutingBinding, CalibratedRoutingPreview, CalibratedRoutingSlice, CalibratedSliceDecision, ProductRoutingMode, ProductRoutingResolution, RoutingCalibrationConfig, RoutingMeasurements, RoutingWorkloadContext } from '../contracts/calibrated-routing';
import type { ProductEfficiencyInstall } from '../contracts/wave4-research';
import type { CapabilityDomain } from '../contracts/wave2-lab';
import type { WorkloadSliceMeasurement } from '../contracts/workload-evaluation';
import { ROUTING_POLICIES } from '../content/strategic-variety';
import { ROUTING } from '../content/wave4-research';
import { canonicalStateHash, canonicalEqual } from '../core/canonical';
import { mulDiv } from '../core/math';
import { WORKLOAD_SLICES, getPaidWorkloadReport, measureWorkloadSlices, workloadModelFingerprint, workloadReportRejection, type PaidWorkloadReport } from './workload-evaluation';
import { behaviorMeter, executionErrorBps, familyMultiplier, requestMeter, segmentForProduct } from './product-models';
import { bindCalibratedService } from './calibrated-service';
import { modelWorkBps } from './model-runtime';
import { manualModelOffline } from './world-model-availability';

export const CALIBRATED_ROUTING_RESEARCH = 'R8B';
const same = (a: unknown, b: unknown) => canonicalEqual(a, b);
const empty = (): ProductRoutingResolution => ({ mode: 'none', status: 'none', secondaryModelId: null, secondaryShareBps: 0, unmetFloorShareBps: 0,
  fingerprint: null, fallbackReason: null, calibration: null, slices: [], measurements: null, primaryMeasurements: null });

export function routingWorkloadContext(state: Readonly<GameState>, product: ProductOffer): RoutingWorkloadContext {
  const retrieval = Object.values(state.slices.products.retrievalInstalls ?? {}).find(item => item.productId === product.id && item.status === 'active');
  return { productKind: product.kind, features: { ...(product.features ?? { memory: false, extendedContext: false, deepReasoning: false }) },
    workloadId: product.workload?.id ?? null, sessionProfile: product.sessionProfile ?? null, retrievalId: retrieval?.id ?? null };
}

export function unsupportedCalibrationContext(context: RoutingWorkloadContext): string | null {
  if (Object.values(context.features).some(Boolean)) return 'This workload suite does not measure Memory, Long context, or Deep reasoning. The primary model serves these feature-enabled requests.';
  if (context.sessionProfile) return 'Persistent session history is outside the measured workload suite. The primary model serves these requests.';
  if (context.retrievalId) return 'Retrieval-assisted requests are outside the measured workload suite. The primary model serves these requests.';
  if (context.workloadId && !['general', 'local'].includes(context.workloadId)) return 'This customer promise requires retention, verified completion, or latency evidence outside the measured workload suite. The primary model serves these requests.';
  return null;
}

/** An authored request mix, independent of either model's scores and report ID. */
export function calibratedWorkloadWeights(kind: ProductOffer['kind']): CalibratedSliceDecision[] {
  const domains: Record<CapabilityDomain, number> = kind === 'developer-api'
    ? { conversation: 0, documents: 0, coding: 7000, tools: 3000 }
    : kind === 'business-docs' ? { conversation: 2000, documents: 8000, coding: 0, tools: 0 }
      : { conversation: 7000, documents: 1000, coding: 0, tools: 2000 };
  return WORKLOAD_SLICES.filter(slice => domains[slice.domain] > 0).map(slice => ({ sliceId: slice.id,
    weightBps: mulDiv(domains[slice.domain], slice.difficulty === 'routine' ? 6000 : 4000, 10000), route: 'primary' }));
}

export function installedRoutingMode(installation: ProductEfficiencyInstall | null | undefined): ProductRoutingMode {
  return installation?.calibration && installation.routingMode === 'calibrated' ? 'calibrated' : 'preset';
}

/** A calibrated fallback still reserves both models and pays router overhead. */
export function activeRoutingInstallation(state: Readonly<GameState>, product: ProductOffer, includeOffline = false): ProductEfficiencyInstall | null {
  const route = state.slices.products.efficiencyInstalls?.[product.id + ':routing'];
  if (!route || route.status !== 'active' || !route.enabled) return null;
  const primaryId = state.slices.products.deployments[product.deploymentId]?.modelId;
  if (!includeOffline && route.secondaryModelId && manualModelOffline(state, route.secondaryModelId)) return null;
  return route.modelId === primaryId || installedRoutingMode(route) === 'calibrated' ? route : null;
}

function decisions(context: RoutingWorkloadContext, primary: WorkloadSliceMeasurement[], secondary: WorkloadSliceMeasurement[], floor: number): CalibratedSliceDecision[] {
  return calibratedWorkloadWeights(context.productKind).map(decision => {
    const first = primary.find(row => row.id === decision.sliceId), second = secondary.find(row => row.id === decision.sliceId);
    return { ...decision, route: first && second && second.sampleCount >= 40 && second.qualityLowerBoundBps >= floor
      && second.servingWorkPerRequest < first.servingWorkPerRequest ? 'secondary' : 'primary' };
  });
}

export function createCalibratedRoutingBinding(state: Readonly<GameState>, product: ProductOffer, secondaryModelId: string,
  config: RoutingCalibrationConfig, atWeek = state.week, context = routingWorkloadContext(state, product)): CalibratedRoutingBinding | null {
  if (!Number.isSafeInteger(config.qualityFloorBps) || config.qualityFloorBps < 0 || config.qualityFloorBps > 10000) return null;
  const primary = getPaidWorkloadReport(state, config.primaryReportId, product.companyId, atWeek);
  const secondary = getPaidWorkloadReport(state, config.secondaryReportId, product.companyId, atWeek);
  const primaryModelId = state.slices.products.deployments[product.deploymentId]?.modelId;
  if (!primary || !secondary || primary.modelId !== primaryModelId || secondary.modelId !== secondaryModelId || primary.modelId === secondary.modelId
    || primary.workload.evidenceFingerprint !== secondary.workload.evidenceFingerprint) return null;
  return { ...config, protocol: 1, primaryModelId: primary.modelId, secondaryModelId: secondary.modelId,
    primaryModelFingerprint: primary.workload.modelFingerprint, secondaryModelFingerprint: secondary.workload.modelFingerprint,
    evidenceFingerprint: primary.workload.evidenceFingerprint, context,
    slices: decisions(context, primary.workload.slices, secondary.workload.slices, config.qualityFloorBps) };
}

/** The binding is checked against the reports it names: each report is checked once, then only
 * stored ids and fingerprints are compared. The slice map is checked for consistency with those
 * reports and the recorded floor, not rebuilt from today's request mix, so a change to the
 * workload slices or routing weights does not make an installed calibration stale. */
export function calibrationBindingRejection(state: Readonly<GameState>, binding: CalibratedRoutingBinding, companyId: string, atWeek = state.week): string | null {
  if (binding.protocol !== 1 || !Number.isSafeInteger(binding.qualityFloorBps) || binding.qualityFloorBps < 0 || binding.qualityFloorBps > 10000) return 'The installed calibration protocol or quality floor is invalid.';
  for (const id of [binding.primaryReportId, binding.secondaryReportId]) {
    const reason = workloadReportRejection(state, id, companyId, atWeek); if (reason) return reason;
  }
  const primary = state.slices.models.reports[binding.primaryReportId] as PaidWorkloadReport;
  const secondary = state.slices.models.reports[binding.secondaryReportId] as PaidWorkloadReport;
  if (primary.modelId !== binding.primaryModelId || secondary.modelId !== binding.secondaryModelId || primary.modelId === secondary.modelId
    || binding.primaryModelFingerprint !== primary.workload.modelFingerprint || binding.secondaryModelFingerprint !== secondary.workload.modelFingerprint
    || binding.evidenceFingerprint !== primary.workload.evidenceFingerprint || binding.evidenceFingerprint !== secondary.workload.evidenceFingerprint)
    return 'The installed calibration no longer matches its exact evidence and model pair.';
  if (!sliceMapConsistent(binding, primary.workload.slices, secondary.workload.slices))
    return 'The installed slice choices no longer match the recorded quality floor and evidence.';
  return null;
}

/** Distinct slices that both reports measured, weights that add up to the whole request mix,
 * and a secondary route only where the secondary report met the recorded floor. */
function sliceMapConsistent(binding: CalibratedRoutingBinding, primary: WorkloadSliceMeasurement[], secondary: WorkloadSliceMeasurement[]): boolean {
  const ids = binding.slices.map(slice => slice.sliceId);
  return Array.isArray(binding.slices) && binding.slices.length > 0 && new Set(ids).size === ids.length
    && binding.slices.reduce((sum, slice) => sum + slice.weightBps, 0) === 10000
    && binding.slices.every(slice => {
      const first = primary.find(row => row.id === slice.sliceId), second = secondary.find(row => row.id === slice.sliceId);
      return !!first && !!second && Number.isSafeInteger(slice.weightBps) && slice.weightBps > 0
        && (slice.route === 'primary' || (slice.route === 'secondary' && second.qualityLowerBoundBps >= binding.qualityFloorBps));
    });
}

function aggregateRows(rows: CalibratedRoutingSlice[], primary: ModelVersion): RoutingMeasurements {
  const aggregate = (field: keyof CalibratedRoutingSlice) => Number(rows.reduce((sum, row) => sum + BigInt(row[field] as number) * BigInt(row.weightBps), BigInt(0)) / BigInt(10000));
  const meter = requestMeter(primary, { memory: false, extendedContext: false, deepReasoning: false });
  return { usefulAnswerBps: aggregate('usefulAnswerBps'), technicalErrorBps: aggregate('technicalErrorBps'), confidentErrorBps: aggregate('confidentErrorBps'),
    falseRefusalBps: aggregate('falseRefusalBps'), clarificationBps: aggregate('clarificationBps'), modelWorkPerRequest: aggregate('modelWorkPerRequest'),
    measuredModelWorkPerRequest: aggregate('measuredModelWorkPerRequest'),
    inputWorkPerRequest: aggregate('inputWorkPerRequest'), inputTokens: meter.inputTokens, outputTokens: meter.outputTokens, internalTokens: meter.internalTokens };
}

function measuredRows(map: CalibratedSliceDecision[], primary: WorkloadSliceMeasurement[], secondary: WorkloadSliceMeasurement[], floor: number, primaryModel: ModelVersion): CalibratedRoutingSlice[] {
  const meter = requestMeter(primaryModel, { memory: false, extendedContext: false, deepReasoning: false });
  const primaryInputWork = mulDiv(meter.inputTokens * 200 * familyMultiplier(primaryModel), modelWorkBps(primaryModel), 10000);
  return map.map(decision => {
    const first = primary.find(row => row.id === decision.sliceId)!, second = secondary.find(row => row.id === decision.sliceId) ?? first;
    const chosen = decision.route === 'secondary' ? second : first;
    const rate = (count: number) => mulDiv(count, 10000, chosen.sampleCount);
    return { ...decision, primaryQualityBps: first.qualityBps, primaryLowerBoundBps: first.qualityLowerBoundBps,
      secondaryQualityBps: second.qualityBps, secondaryLowerBoundBps: second.qualityLowerBoundBps,
      chosenLowerBoundBps: chosen.qualityLowerBoundBps, meetsFloor: chosen.qualityLowerBoundBps >= floor,
      usefulAnswerBps: chosen.qualityBps, technicalErrorBps: rate(chosen.technicalErrors), confidentErrorBps: rate(chosen.confidentErrors),
      falseRefusalBps: rate(chosen.falseRefusals), clarificationBps: rate(chosen.clarifications), measuredModelWorkPerRequest: chosen.servingWorkPerRequest,
      modelWorkPerRequest: mulDiv(meter.work, chosen.servingWorkPerRequest, first.servingWorkPerRequest),
      inputWorkPerRequest: mulDiv(primaryInputWork, chosen.inputWorkPerRequest, first.inputWorkPerRequest), reason: decision.route === 'secondary' ? 'Measured routing score meets the floor and inference uses less work.'
        : second.qualityLowerBoundBps < floor ? 'The secondary routing score is below the floor; use the primary model.' : 'The secondary model does not save inference work for this slice; use the primary model.' };
  });
}

/** Shared with frozen guardrail/assurance evidence. No current preset can alter it. */
export function measureCapturedCalibration(state: Readonly<GameState>, binding: CalibratedRoutingBinding) {
  const primary = state.slices.models.reports[binding.primaryReportId].workload!.slices;
  const secondary = state.slices.models.reports[binding.secondaryReportId].workload!.slices;
  const model = state.slices.models.versions[binding.primaryModelId];
  const slices = measuredRows(binding.slices, primary, secondary, binding.qualityFloorBps, model);
  const primarySlices = measuredRows(binding.slices.map(row => ({ ...row, route: 'primary' })), primary, secondary, binding.qualityFloorBps, model);
  return { slices, primarySlices, measurements: aggregateRows(slices, model), primaryMeasurements: aggregateRows(primarySlices, model),
    unmetFloorShareBps: slices.reduce((sum, row) => sum + (row.meetsFloor ? 0 : row.weightBps), 0),
    secondaryShareBps: binding.slices.reduce((sum, row) => sum + (row.route === 'secondary' ? row.weightBps : 0), 0) };
}

export function capturedCalibrationService(state: Readonly<GameState>, binding: CalibratedRoutingBinding): ModelVersion {
  const result = measureCapturedCalibration(state, binding);
  return bindCalibratedService({ ...state.slices.models.versions[binding.primaryModelId] }, result.measurements, result.primaryMeasurements);
}

function resolvedCalibration(state: Readonly<GameState>, product: ProductOffer, binding: CalibratedRoutingBinding): ProductRoutingResolution {
  const primary = state.slices.models.versions[state.slices.products.deployments[product.deploymentId]?.modelId];
  const secondary = state.slices.models.versions[binding.secondaryModelId];
  const context = routingWorkloadContext(state, product);
  const fallbackReason = unsupportedCalibrationContext(context)
    ?? (primary?.id !== binding.primaryModelId ? 'The primary model changed. Install new calibration with exact reports for this model pair.' : null)
    ?? (!same(context, binding.context) ? 'The product workload changed after calibration. Install new calibration for its current context.' : null)
    ?? calibrationBindingRejection(state, binding, product.companyId);
  const fingerprint = canonicalStateHash({ binding, context, primary: primary ? workloadModelFingerprint(primary) : null,
    secondary: secondary ? workloadModelFingerprint(secondary) : null, fallbackReason });
  if (fallbackReason) {
    // Unsupported contexts retain their ordinary primary measurements. A stale
    // report within a supported context can still use the current primary's
    // authored runtime workload; it never uses the stale secondary evidence.
    const supported = !unsupportedCalibrationContext(context);
    const rows = primary && supported ? measureWorkloadSlices(primary) : [];
    const slices = rows.length ? measuredRows(calibratedWorkloadWeights(product.kind), rows, rows, binding.qualityFloorBps, primary)
      .map(row => ({ ...row, reason: fallbackReason })) : [];
    const measurements = slices.length ? aggregateRows(slices, primary) : null;
    return { mode: 'calibrated', status: 'fallback', secondaryModelId: binding.secondaryModelId, secondaryShareBps: 0,
      unmetFloorShareBps: slices.reduce((sum, row) => sum + (row.meetsFloor ? 0 : row.weightBps), 0), fingerprint, fallbackReason,
      calibration: binding, slices, measurements, primaryMeasurements: measurements };
  }
  return { mode: 'calibrated', status: 'calibrated', secondaryModelId: binding.secondaryModelId, fingerprint, fallbackReason: null, calibration: binding,
    ...measureCapturedCalibration(state, binding) };
}

/** The sole live decision for shares, measurements, costs and evidence identity. */
export function resolveProductRouting(state: Readonly<GameState>, product: ProductOffer, includeOffline = false): ProductRoutingResolution {
  const route = activeRoutingInstallation(state, product, includeOffline);
  if (!route?.secondaryModelId) return empty();
  if (installedRoutingMode(route) === 'calibrated') return resolvedCalibration(state, product, route.calibration!);
  return { ...empty(), mode: 'preset', status: 'preset', secondaryModelId: route.secondaryModelId,
    secondaryShareBps: route.presetShareBps ?? ROUTING_POLICIES[product.strategy?.routingPolicy ?? 'balanced'].secondaryShareBps };
}

export function previewCalibratedRouting(state: Readonly<GameState>, productId: string, secondaryModelId: string, config: RoutingCalibrationConfig): CalibratedRoutingPreview {
  const product = state.slices.products.offers[productId];
  const primary = product ? state.slices.models.versions[state.slices.products.deployments[product.deploymentId]?.modelId] : undefined;
  const secondary = state.slices.models.versions[secondaryModelId];
  let reason: string | null = !product || !primary ? 'Choose a deployed product.' : null;
  if (!reason && (!Number.isSafeInteger(config.qualityFloorBps) || config.qualityFloorBps < 0 || config.qualityFloorBps > 10000)) reason = 'Choose a quality floor from 0 to 100%.';
  if (!reason) reason = workloadReportRejection(state, config.primaryReportId, product.companyId) ?? workloadReportRejection(state, config.secondaryReportId, product.companyId);
  const binding = !reason ? createCalibratedRoutingBinding(state, product, secondaryModelId, config) : null;
  if (!reason && !binding) reason = 'Choose exact workload reports for this primary and secondary model under the same evidence protocol.';
  if (!reason && binding) reason = unsupportedCalibrationContext(binding.context);
  const resolution = binding ? resolvedCalibration(state, product, binding) : empty();
  const service = (model: ModelVersion) => {
    const technicalErrorBps = executionErrorBps(model, segmentForProduct(product.kind).find(segment => segment.id === 'regular') ?? segmentForProduct(product.kind)[0], product.features);
    const behavior = behaviorMeter(model, technicalErrorBps);
    return { technicalErrorBps, ...behavior, usefulAnswerBps: Math.max(0, 10000 - technicalErrorBps - behavior.falseRefusalBps) };
  };
  return { ...resolution, valid: !reason, reason, workPerRequest: resolution.measurements ? resolution.measurements.modelWorkPerRequest + ROUTING.overheadPerRequest : null,
    primaryWorkPerRequest: resolution.primaryMeasurements?.modelWorkPerRequest ?? null, residentMemoryMU: (primary?.residentMU ?? 0) + (secondary?.residentMU ?? 0),
    primaryService: primary ? service(primary) : null,
    projectedService: primary && resolution.measurements && resolution.primaryMeasurements
      ? service(bindCalibratedService({ ...primary }, resolution.measurements, resolution.primaryMeasurements)) : primary ? service(primary) : null };
}
