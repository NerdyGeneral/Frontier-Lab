import { CONTENT } from '../content/catalog';
import type { CommandPayload, ComputePool, GameCommand, GameContent, GameState, Rejection, ResourceGrant, WorkRequest } from '../contracts/types';
import { assertCommandShape } from '../core/command-shape';
import { previewCommand } from '../core/engine';
import { studioWorkRequestLabel } from '../core/studio-planning';
import { applyChipCommand } from './chips';
import { chipFitDetails, getComputePools, getInfrastructureOperatingStaff, getPoolWorkCapacityCU, hasFastFabric, poolSupportsWorkload, poolSupportsWorkloadKind } from './compute-pools';
import { observeComputeReservation } from './compute-reservation-view';
import { isCapabilitySuite } from './evaluation-classification';
import { applyInfrastructureCommand, syncInfrastructureFleets } from './infrastructure';
import { mirrorFabDeliveries } from './industry-fab-deliveries';
import { applyFabCommand, getFabOrderQuote } from './industry-fabs';
import { isPaidChallengeReport } from './model-challenges';
import { modelExecutionHints } from './model-runtime';
import { readTrainingReservation, trainingPlacementRequest, type TrainingPlacement } from './training-readiness';

export type HardwarePurchasePayload = Extract<CommandPayload, { kind: 'order_rack' | 'order_chip_batch' | 'order_fab_batch' }>;

interface Capacity {
  capacityCU: number;
  memoryMU: number;
  destinationCU: number;
  destinationMU: number;
  operatingStaff: number;
}

interface PoolFit {
  newPoolCompatible: boolean;
  fitBps: number | null;
  weakest: 'precision' | 'context' | 'experts' | null;
  compatibilityReason: 'pinned-elsewhere' | 'requires-fabric' | 'workload' | 'model-fit' | null;
}

export interface HardwarePurchaseWorkload extends PoolFit {
  id: string;
  label: string;
  category: WorkRequest['category'];
  requestedCUw: number;
  afterRequestedCUw: number | null;
  beforeCUw: number;
  afterCUw: number;
  memoryMU: number;
  beforeMemoryMU: number;
  afterMemoryMU: number;
  beforePoolId: string | null;
  afterPoolId: string | null;
  beforeReason: string | null;
  afterReason: string | null;
}

export interface HardwarePurchasePreview {
  reason: Rejection | null;
  upfrontCostCents: number;
  racks: number;
  footprintCU: number;
  hardwareCU: number;
  hardwareMU: number;
  orderWeek: number;
  arrivalWeek: number | null;
  arrivalKind: 'scheduled' | 'estimated' | 'unknown';
  installStaff: number;
  earliestInstalledWeek: number | null;
  siteReadyWeek: number | null;
  earliestOnlineWeek: number | null;
  destination: { id: string; name: string };
  fabricActive: boolean;
  destinationBottleneck: string | null;
  destinationPool: Pick<ComputePool, 'id' | 'name' | 'capacityCU' | 'memoryMU'> | null;
  pools: { before: Capacity; after: Capacity | null };
  workloads: HardwarePurchaseWorkload[];
  testedModel: (PoolFit & { id: string; name: string; category: WorkRequest['category']; memoryMU: number }) | null;
  training?: PoolFit & { freeMU: number | null; shortfallMU: number | null; grantedPoolName: string | null; grantReason: string | null };
  outcome: 'not-orderable' | 'waiting-site' | 'no-active-work' | 'relieves-bottleneck' | 'unchanged' | 'tradeoff' | 'unavailable';
}

function rackOrderProjection(state: Readonly<GameState>, command: GameCommand, payload: HardwarePurchasePayload, content: GameContent) {
  const boundary = { ...state, week: command.issuedForWeek };
  if (payload.kind === 'order_rack') {
    const compute = applyInfrastructureCommand(boundary, command, content).updates!.compute!;
    const rack = compute.racks[`rack-${command.id}`];
    return { compute, racks: [rack], arrivalWeek: rack.arrivalWeek, arrivalKind: 'scheduled' as const };
  }
  if (payload.kind === 'order_chip_batch') {
    const compute = applyChipCommand(boundary, command, content).updates!.compute!;
    const batch = compute.chipBatches[`chip-batch-${command.id}`];
    return { compute, racks: batch.rackIds.map(id => compute.racks[id]), arrivalWeek: batch.arrivalWeek, arrivalKind: 'scheduled' as const };
  }
  const estimate = getFabOrderQuote(state, payload, command.companyId, content, command.id, command.issuedForWeek);
  const industry = applyFabCommand(boundary, command, content).updates!.industry!;
  const batch = industry.fabBatches[`chip-batch-${command.id}`];
  const arrivalWeek = estimate.estimatedArrivalWeek;
  const deliverySampleWeek = arrivalWeek ?? command.issuedForWeek + 1;
  const complete = { ...batch, status: 'complete' as const, workDone: batch.workRequired, completedWeek: deliverySampleWeek - 1 };
  const compute = structuredClone(state.slices.compute);
  mirrorFabDeliveries({ ...boundary, slices: { ...state.slices, industry: { ...industry, fabBatches: { [batch.id]: complete } } } }, compute, deliverySampleWeek, content);
  return { compute, racks: compute.chipBatches[batch.id].rackIds.map(id => compute.racks[id]), arrivalWeek,
    arrivalKind: arrivalWeek === null ? 'unknown' as const : 'estimated' as const };
}

function capacity(state: Readonly<GameState>, pools: readonly ComputePool[], location: string, content: GameContent): Capacity {
  const atDestination = pools.filter(pool => pool.ownership === 'owned' && pool.location === location);
  const sum = (items: readonly ComputePool[], field: 'capacityCU' | 'memoryMU') => items.reduce((total, pool) => total + pool[field], 0);
  return { capacityCU: sum(pools, 'capacityCU'), memoryMU: sum(pools, 'memoryMU'), destinationCU: sum(atDestination, 'capacityCU'),
    destinationMU: sum(atDestination, 'memoryMU'), operatingStaff: getInfrastructureOperatingStaff(state, state.playerCompanyId, content) };
}

function compareFit(pool: ComputePool | undefined, request: Pick<WorkRequest, 'category' | 'poolId' | 'workloadKind' | 'modelArchitecture' | 'modelFit' | 'secondaryModelFit' | 'requiresFastFabric'>): PoolFit {
  const fit = pool?.chipPrecision !== undefined ? chipFitDetails(pool, request) : null;
  const compatibilityReason = !pool ? 'workload' : request.poolId !== 'auto' && request.poolId !== pool.id ? 'pinned-elsewhere'
    : (request.requiresFastFabric || request.modelArchitecture === 'sparse') && !pool.fastFabric ? 'requires-fabric'
      : !poolSupportsWorkloadKind(pool, request) ? 'workload' : !poolSupportsWorkload(pool, request) ? 'model-fit' : null;
  return { newPoolCompatible: compatibilityReason === null, fitBps: fit?.fitBps ?? null, weakest: fit?.weakest ?? null, compatibilityReason };
}

function testedExample(state: Readonly<GameState>, payload: HardwarePurchasePayload, pool: ComputePool | undefined): HardwarePurchasePreview['testedModel'] {
  if (!pool) return null;
  const owner = state.playerCompanyId, models = state.slices.models.versions;
  const design = payload.kind === 'order_rack' ? undefined : state.slices.compute.chipDesigns[payload.designId];
  const prototypeId = design?.prototypeRun?.modelId;
  const report = Object.values(state.slices.models.reports).filter(row => row.companyId === owner && models[row.modelId]?.companyId === owner
    && isCapabilitySuite(row.suiteId) && isPaidChallengeReport(state, row, state.week))
    .sort((a, b) => Number(b.modelId === prototypeId) - Number(a.modelId === prototypeId) || b.week - a.week || a.id.localeCompare(b.id))[0];
  if (!report) return null;
  const model = models[report.modelId];
  const category = design?.spec.target === 'inference' ? 'serving' : 'development';
  return { id: model.id, name: model.name, category, memoryMU: model.residentMU,
    ...compareFit(pool, { category, poolId: 'auto', ...modelExecutionHints(model, category === 'serving' ? 'inference' : 'training') }) };
}

type Reservation = NonNullable<ReturnType<typeof observeComputeReservation>>;
const grantedPool = (grant: ResourceGrant | undefined) => grant && (grant.hardwareEffectiveCUw > 0 || grant.memoryMU > 0) ? grant.poolId : null;

function compareWorkloads(state: Readonly<GameState>, before: Reservation, after: Reservation, pool: ComputePool | undefined, content: GameContent): HardwarePurchaseWorkload[] {
  const beforeGrants = new Map(before.grants.map(grant => [grant.requestId, grant]));
  const afterGrants = new Map(after.grants.map(grant => [grant.requestId, grant]));
  const afterRequests = new Map(after.requests.map(request => [request.id, request]));
  const beforeReasons = new Map(before.fleet?.lastGrants.map(grant => [grant.requestId, grant.reason]));
  const afterReasons = new Map(after.fleet?.lastGrants.map(grant => [grant.requestId, grant.reason]));
  return before.requests.filter(request => request.normalizedWorkCUw > 0 || request.category === 'serving' && request.memoryMU > 0).map(request => {
    const original = beforeGrants.get(request.id), expanded = afterGrants.get(request.id), projected = afterRequests.get(request.id);
    const label = studioWorkRequestLabel(state, request.taskId, content);
    return { id: request.id, label: label === request.taskId ? `${request.category[0].toUpperCase()}${request.category.slice(1)} work` : label,
      category: request.category, requestedCUw: request.normalizedWorkCUw, afterRequestedCUw: projected?.normalizedWorkCUw ?? null,
      beforeCUw: original?.hardwareEffectiveCUw ?? 0, afterCUw: expanded?.hardwareEffectiveCUw ?? 0, memoryMU: request.memoryMU,
      beforeMemoryMU: original?.memoryMU ?? 0, afterMemoryMU: expanded?.memoryMU ?? 0,
      beforePoolId: grantedPool(original), afterPoolId: grantedPool(expanded), beforeReason: beforeReasons.get(request.id) || null,
      afterReason: projected ? afterReasons.get(request.id) || null : 'This work did not have a GPU request in the expanded snapshot.',
      ...compareFit(pool, projected ?? request) };
  }).sort((a, b) => (Math.abs(b.afterCUw - b.beforeCUw) + Math.abs(b.afterMemoryMU - b.beforeMemoryMU))
    - (Math.abs(a.afterCUw - a.beforeCUw) + Math.abs(a.afterMemoryMU - a.beforeMemoryMU)) || a.id.localeCompare(b.id));
}

export function getHardwarePurchasePreview(state: Readonly<GameState>, payload: HardwarePurchasePayload, content: GameContent = CONTENT,
  trainingPlacement?: TrainingPlacement): HardwarePurchasePreview {
  const companyId = state.playerCompanyId, orderWeek = state.week + 1, location = payload.location;
  const command: GameCommand = { id: 'command-' + state.nextId, companyId, issuedForWeek: orderWeek, payload };
  const site = state.slices.compute.facilities[location];
  const siteReadyWeek = location === 'colocation' || site?.status === 'active' ? state.week : site?.readyWeek ?? null;
  const beforePools = getComputePools(state, companyId, content);
  const view: HardwarePurchasePreview = { reason: null, upfrontCostCents: 0, racks: payload.kind === 'order_rack' ? 1 : payload.racks,
    footprintCU: 0, hardwareCU: 0, hardwareMU: 0, orderWeek, arrivalWeek: null, arrivalKind: 'unknown', installStaff: 0,
    earliestInstalledWeek: null, siteReadyWeek, earliestOnlineWeek: null, destination: { id: location, name: site?.name ?? (location === 'colocation' ? 'Colocation' : 'Selected site') },
    fabricActive: hasFastFabric(state, companyId, location), destinationBottleneck: null, destinationPool: null,
    pools: { before: capacity(state, beforePools, location, content), after: null }, workloads: [], testedModel: null, outcome: 'unavailable' };
  try { assertCommandShape(payload); }
  catch { return { ...view, reason: { code: 'INVALID_COMMAND', message: 'Choose a valid rack or production order.' }, outcome: 'not-orderable' }; }
  if (Object.hasOwn(state.commandReceipts, command.id) || state.queuedCommands.some(item => item.id === command.id))
    return { ...view, reason: { code: 'DUPLICATE_COMMAND', message: 'This command has already been queued or applied.' }, outcome: 'not-orderable' };
  const quote = previewCommand(state, payload, content);
  view.reason = quote.reason ?? null;
  view.upfrontCostCents = quote.upfrontCostCents;
  if (view.reason && view.reason.code !== 'INSUFFICIENT_FUNDS') return { ...view, outcome: 'not-orderable' };

  let projection: ReturnType<typeof rackOrderProjection>;
  try { projection = rackOrderProjection(state, command, payload, content); }
  catch { return view; }
  view.arrivalKind = projection.arrivalKind;
  view.arrivalWeek = projection.arrivalWeek;
  view.earliestInstalledWeek = projection.arrivalWeek === null ? null : projection.arrivalWeek + 2;
  view.footprintCU = projection.racks.length * content.infrastructure.rackCU;
  view.hardwareCU = projection.racks.reduce((sum, rack) => sum + rack.usableCU, 0);
  view.hardwareMU = projection.racks.reduce((sum, rack) => sum + rack.memoryMU, 0);
  view.installStaff = projection.racks.reduce((sum, rack) => sum + rack.requiredInstallStaff, 0);
  for (const rack of projection.racks) rack.status = 'installed';
  // Only this purchase changes. Current operations, allocations, outages, fabric and
  // site envelopes still apply. This is not a simulation of the delivery calendar.
  const installed = { ...state, slices: { ...state.slices, compute: projection.compute } };
  const draft = trainingPlacement && trainingPlacementRequest(state, companyId, trainingPlacement);
  let baseline: ReturnType<typeof observeComputeReservation>, expanded: ReturnType<typeof observeComputeReservation>;
  try {
    syncInfrastructureFleets(state, projection.compute, content);
    baseline = observeComputeReservation(state, companyId, content, draft);
    expanded = observeComputeReservation(installed, companyId, content, draft);
  } catch { return view; }
  if (!baseline || !expanded) return view;
  const pool = expanded.pools.find(item => item.id === `owned:${location}:${projection.racks[0].hardwareId}`);
  view.pools = { before: capacity(state, baseline.pools, location, content), after: capacity(installed, expanded.pools, location, content) };
  view.destinationBottleneck = pool?.bottleneck || null;
  view.destinationPool = pool ? { id: pool.id, name: pool.name, capacityCU: pool.capacityCU, memoryMU: pool.memoryMU } : null;
  view.earliestOnlineWeek = view.earliestInstalledWeek === null || siteReadyWeek === null || !pool?.capacityCU
    ? null : Math.max(view.earliestInstalledWeek, siteReadyWeek);
  if (draft) {
    const fit = compareFit(pool, draft), training = readTrainingReservation(expanded, draft);
    const occupied = pool && training?.occupancy.get(pool.id);
    const freeMU = pool && training && fit.newPoolCompatible && getPoolWorkCapacityCU(pool, draft) > 0
      ? pool.memoryMU - (occupied?.serving ?? 0) - (occupied?.other ?? 0) : null;
    const grantedPool = training?.placed ? expanded.pools.find(item => item.id === training.grant.poolId) : undefined;
    view.training = { ...fit, freeMU, shortfallMU: freeMU === null ? null : Math.max(0, draft.memoryMU - freeMU),
      grantedPoolName: grantedPool?.name ?? null, grantReason: training?.reason || null };
  }
  view.workloads = compareWorkloads(state, baseline, expanded, pool, content);
  if (!view.workloads.length) view.testedModel = testedExample(state, payload, pool);
  const worse = view.workloads.some(row => row.afterCUw < row.beforeCUw || row.afterMemoryMU < row.beforeMemoryMU);
  const improved = view.workloads.some(row => row.beforeCUw < row.requestedCUw && row.afterCUw > row.beforeCUw
    || row.beforeMemoryMU < row.memoryMU && row.afterMemoryMU > row.beforeMemoryMU);
  view.outcome = view.reason ? 'not-orderable' : site && site.status !== 'active' ? 'waiting-site' : !pool?.capacityCU ? 'unavailable'
    : worse ? 'tradeoff' : improved ? 'relieves-bottleneck'
    : view.workloads.length ? 'unchanged' : 'no-active-work';
  return view;
}
