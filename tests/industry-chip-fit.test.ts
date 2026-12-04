import assert from 'node:assert/strict';
import test from 'node:test';
import { CONTENT } from '../src/content/catalog';
import type { GameState, ModuleContext, ResourceGrant, WorkRequest } from '../src/contracts/types';
import { RESOURCE_SCALE as U } from '../src/contracts/types';
import type { ChipDesign, ChipWorkMeters, ModelFit } from '../src/contracts/wave4-hardware';
import { mulDiv } from '../src/core/math';
import { collectResourceResult } from '../src/core/resources';
import { createComputeModule } from '../src/modules/compute';
import { chipFitBps, chipFitDetails, chipFitProfile, getComputePools, getInfrastructureOperatingStaff, infrastructureOperationsId,
  poolSupportsWorkload, workloadPoolMultiplierBps } from '../src/modules/compute-pools';
import { getTrainingReadiness, type TrainingPlacement } from '../src/modules/training-readiness';
import { createPlayerOnlyState } from './fixtures/player-only';

const modelA: ModelFit = { precision: 'int4', context: 'standard', experts: 8 };
const modelC: ModelFit = { precision: 'int8', context: 'extended', experts: 0 };
const modelB: ModelFit = { precision: 'full', context: 'ultra', experts: 16 };

/** Allocator fixture with one connected, already installed chip. The paid design suite earns its own specialization separately. */
function setupChip(generic = false) {
  const state = createPlayerOnlyState(), companyId = state.playerCompanyId;
  const finished: ChipWorkMeters = { startedWeek: 0, requiredWorkCUw: U, completedWorkCUw: U, requiredHardwareStaff: U,
    completedHardwareStaff: U, requiredMlStaff: 0, completedMlStaff: 0, completedWeek: 0, readyWeek: 1, lastProgress: 0, lastBottleneck: '' };
  const model = state.slices.models.versions[CONTENT.seedModel.id];
  const design: ChipDesign = { id: 'chip-atlas-fit', companyId, name: 'Atlas-4', status: 'validated', paused: false, designFeeCents: 1,
    spec: { architecture: 'sparse', target: 'inference', memory: 'balanced', ...(generic ? {} : { precision: 'int4' }) },
    design: finished, designPaymentId: 'chip-fit-design-fee', qualifiedYieldBps: 10_000,
    prototypeRun: { ...finished, modelId: model.id, reportId: 'chip-fit-example-report', modelArchitecture: 'sparse', modelFamily: model.family,
      modelMemoryMU: model.residentMU, feeCents: 1, paymentId: 'chip-fit-prototype-fee' } };
  state.slices.compute.chipDesigns[design.id] = design;
  state.slices.compute.racks['chip-fit-rack'] = { id: 'chip-fit-rack', companyId, hardwareId: design.id, location: 'colocation', status: 'installed',
    orderedWeek: 1, arrivalWeek: 2, installationStartedWeek: 2, completedInstallStaff: U, readyWeek: 3, installedWeek: 3,
    purchaseCents: 1, lastBottleneck: '', usableCU: 8 * U, memoryMU: 16 * U, requiredInstallStaff: U, chipDesignId: design.id };
  state.slices.compute.fabricProjects['chip-fit-fabric'] = { id: 'chip-fit-fabric', companyId, location: 'colocation', status: 'active', paused: false,
    startedWeek: 0, requiredWeeks: 1, elapsedWeeks: 1, requiredStaff: U, completedStaff: U, requiredWorkCUw: U, completedWorkCUw: U,
    completedWeek: 1, readyWeek: 2, purchaseCents: 1, paymentId: 'chip-fit-fabric-fee', lastBottleneck: '' };
  state.week = 4;
  const founder = state.slices.company.founderAssignments[companyId];
  founder.data = 0;
  founder.infrastructure = U;
  const fleet = state.slices.compute.fleets[companyId];
  fleet.ownedCU = 8 * U;
  fleet.allocation = { serving: 8 * U, development: 0, research: 0 };
  return { state, design, companyId, poolId: `owned:colocation:${design.id}` };
}

function grantContext(state: GameState, request: WorkRequest): ModuleContext {
  const companyId = request.companyId, operationsId = infrastructureOperationsId(companyId);
  const staff = getInfrastructureOperatingStaff(state, companyId, CONTENT);
  const staffDemand = [{ role: 'infrastructure' as const, staffWeeks: staff }];
  const operations: WorkRequest = { id: operationsId, taskId: operationsId, companyId, category: 'research', normalizedWorkCUw: 0,
    memoryMU: 0, priority: 0, poolId: 'auto', staffDemand };
  return { content: CONTENT, week: state.week, phase: 'reserve', facts: [], random: { draw: () => 0.5 },
    resources: { requests: [operations, request], staffGrants: [{ requestId: operationsId, grants: staffDemand }], computeGrants: [] } };
}

function serving(companyId: string, poolId: string, modelFit: ModelFit): WorkRequest {
  return { id: 'chip-fit-request', companyId, taskId: 'test-model', category: 'serving', modelArchitecture: 'sparse',
    requiresFastFabric: true, workloadKind: 'inference', normalizedWorkCUw: 4 * U, memoryMU: U, priority: 5, poolId, modelFit };
}

test('chip fit applies the authored precision, context and expert factors at each exact integer boundary', () => {
  const { design } = setupChip();
  const profile = chipFitProfile(design);
  assert.deepEqual(profile, { chipPrecision: 'int4', chipExperts: 8, chipMemoryMUPerCU: 2 * U });
  assert.equal(chipFitBps(profile, { modelFit: modelA }), 10_000);
  assert.equal(chipFitBps(profile, { modelFit: modelC }), 5999);
  assert.deepEqual(chipFitDetails(profile, { modelFit: modelB }), { fitBps: 2762, precisionBps: 6500, contextBps: 5000, expertsBps: 8500, weakest: 'context' });
  assert.equal(chipFitBps(profile, { modelFit: modelA, secondaryModelFit: modelB }), 2762);
  assert.equal(chipFitBps({ ...profile, chipPrecision: 'fp8' }, { modelFit: { ...modelB, experts: 0 } }), 4000);
  assert.equal(chipFitBps(profile, {}), 6500);
  assert.equal(chipFitBps(chipFitProfile(setupChip(true).design), { modelFit: modelB }), 10_000);
});

test('the connected allocator uses exact fit and the independent boundary rejects forged or missing receipts', () => {
  const { state, companyId, poolId } = setupChip(), module = createComputeModule(CONTENT);
  const request = serving(companyId, poolId, modelC), ctx = grantContext(state, request);
  const pool = getComputePools(state, companyId, CONTENT, ctx.resources.staffGrants).find(item => item.id === poolId)!;
  assert.equal(pool.servingBps, 27_300);
  assert.equal(workloadPoolMultiplierBps(pool, request, false), 16_377);
  const result = module.grantResources!(state, ctx);
  const grant = result.computeGrants!.find(item => item.requestId === request.id)!;
  assert.deepEqual(grant, { requestId: request.id, poolId, fitBps: 5999, physicalCUw: mulDiv(4 * U, 10_000, 16_377, 'ceil'),
    hardwareEffectiveCUw: 4 * U, memoryMU: U });
  const validate = (actual: ResourceGrant = grant) => collectResourceResult(structuredClone(ctx.resources), module, { computeGrants: [actual] }, 'grant', state, CONTENT);
  assert.doesNotThrow(() => validate());
  assert.throws(() => validate({ ...grant, fitBps: 6000 }), /exact chip fit/);
  assert.throws(() => validate({ ...grant, fitBps: undefined }), /exact chip fit/);
  assert.throws(() => validate({ ...grant, physicalCUw: mulDiv(4 * U, 10_000, 27_300, 'ceil') }), /hardware and fabric conversion/);

  const weaker = { ...request, modelFit: modelA, secondaryModelFit: modelB };
  assert.equal(poolSupportsWorkload(pool, weaker), false);
  const refused = module.grantResources!(state, grantContext(state, weaker));
  assert.equal(refused.computeGrants!.find(item => item.requestId === request.id)?.fitBps, undefined);
  assert.match(refused.updates!.compute!.fleets[companyId].lastGrants.find(item => item.requestId === request.id)?.reason ?? '', /does not fit Atlas-4.*context/);
});

test('generic custom chips keep the existing physical conversion and omit the fit receipt', () => {
  const { state, companyId, poolId } = setupChip(true), module = createComputeModule(CONTENT);
  const request = serving(companyId, poolId, modelB), ctx = grantContext(state, request);
  const pool = getComputePools(state, companyId, CONTENT, ctx.resources.staffGrants).find(item => item.id === poolId)!;
  assert.equal(pool.chipPrecision, undefined);
  const result = module.grantResources!(state, ctx);
  const grant = result.computeGrants!.find(item => item.requestId === request.id)!;
  assert.deepEqual(grant, { requestId: request.id, poolId, physicalCUw: mulDiv(4 * U, 10_000, 21_000, 'ceil'), hardwareEffectiveCUw: 4 * U, memoryMU: U });
  assert.throws(() => collectResourceResult(structuredClone(ctx.resources), module, { computeGrants: [{ ...grant, fitBps: 10_000 }] }, 'grant', state, CONTENT), /exact chip fit/);
});

test('training readiness uses the exact 40% fit boundary even with ample memory on the only eligible fabric', () => {
  const { state, companyId, design, poolId } = setupChip();
  design.spec.precision = 'fp8';
  design.spec.target = 'training';
  const fleet = state.slices.compute.fleets[companyId];
  fleet.allocation = { serving: 0, development: 8 * U, research: 0 };
  const placement: TrainingPlacement = { requiredMemoryMU: 4 * U, trainingWorkCUw: U, requestPriority: 40,
    hints: { modelArchitecture: 'sparse', modelFamily: 'compact', workloadKind: 'training', requiresFastFabric: true,
      modelFit: { precision: 'full', context: 'ultra', experts: 0 } } };
  assert.equal(chipFitBps(chipFitProfile(design), placement.hints), 4000);
  const equivalent = getTrainingReadiness(state, companyId, placement);
  assert.equal(equivalent.status, 'ready');
  assert.deepEqual(equivalent.pools.map(pool => [pool.id, pool.freeMU]), [[poolId, 16 * U]]);

  const mismatch = getTrainingReadiness(state, companyId, { ...placement, hints: { ...placement.hints, modelFit: modelB } });
  assert.equal(mismatch.status, 'no-compatible-pool');
  assert.equal(mismatch.incompatibility, 'hardware-fit');
  assert.equal(mismatch.largestCompatibleFreeMU, null);
});
