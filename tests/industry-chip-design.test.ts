import assert from 'node:assert/strict';
import test from 'node:test';
import { CONTENT } from '../src/content/catalog';
import { CHIP_RULES, chipNativeExperts, chipNativePrecision, chipSpecificationKey, chipSpecificationValues } from '../src/content/wave4-hardware';
import { RESOURCE_SCALE as U, type CommandPayload } from '../src/contracts/types';
import type { ChipSpecification } from '../src/contracts/wave4-hardware';
import { canonicalStateHash } from '../src/core/canonical';
import { previewCommand, validateState } from '../src/core/engine';
import { deserializeState, serializeState } from '../src/core/snapshot';
import { assertWave4HardwareState } from '../src/core/wave4-hardware-validation';
import { chipDesignId, chipGrantReceiptKey, getChipView } from '../src/modules/chips';
import { getComputePools } from '../src/modules/compute-pools';
import { createPlayerOnlyState } from './fixtures/player-only';
import { NaturalBusinessCampaign } from './fixtures/wave5-business';

const fp8 = { architecture: 'dense', target: 'training', memory: 'wide', precision: 'fp8' } as const satisfies ChipSpecification;
const int4 = { architecture: 'sparse', target: 'inference', memory: 'balanced', precision: 'int4', experts: 16 } as const satisfies ChipSpecification;
const order = (spec: ChipSpecification, name = 'Foundry reference') => ({ kind: 'start_chip_design', name, spec }) as const;

test('the thirty-six compact engineering specifications have distinct keys without changing neutral chip identities', () => {
  const companyId = 'company-player', keys = new Set<string>(), ids = new Set<string>();
  for (const architecture of ['dense', 'sparse'] as const) for (const target of ['inference', 'training'] as const) {
    for (const memory of ['balanced', 'wide'] as const) {
      const neutral = { architecture, target, memory };
      assert.equal(chipSpecificationKey(neutral), `${architecture}:${target}:${memory}`);
      assert.equal(chipDesignId(companyId, neutral), 'chip-' + canonicalStateHash({ companyId, spec: neutral }));
      assert.equal(chipNativePrecision(neutral), 'bf16');
      assert.equal(chipNativeExperts(neutral), architecture === 'dense' ? 0 : 8);
      for (const precision of [undefined, 'fp8', 'int4'] as const) {
        const spec = { ...neutral, ...(precision ? { precision } : {}) };
        const variants: ChipSpecification[] = architecture === 'sparse' ? [spec, { ...spec, experts: 16 }] : [spec];
        for (const variant of variants) {
          keys.add(chipSpecificationKey(variant));
          ids.add(chipDesignId(companyId, variant));
        }
      }
    }
  }
  assert.equal(keys.size, 36);
  assert.equal(ids.size, CHIP_RULES.maxDesignsPerCompany);
  assert.equal(chipSpecificationKey(int4), 'sparse:inference:balanced:int4:x16');
  const values = chipSpecificationValues(int4);
  assert.deepEqual([values.designFeeCents, values.designHardwareStaff, values.designWorkCUw, values.purchaseCentsPerCU, values.servingBps],
    [3_500_000, 8 * U, 16 * U, 153_000, 27_300]);
});

test('a stored Gen2 grant key omits legacy fit and distinguishes a specialized grant', () => {
  const original = { poolId: 'owned:colocation:training', hardwareId: 'training', ownership: 'owned', crossRack: false,
    specializationId: null, baseMultiplierBps: 18_000, multiplierBps: 18_000 } as const;
  assert.equal(chipGrantReceiptKey(original), 'f2a4a647');
  const native = chipGrantReceiptKey({ ...original, fitBps: 10_000 });
  assert.notEqual(native, chipGrantReceiptKey(original));
  assert.notEqual(native, chipGrantReceiptKey({ ...original, fitBps: 8_000 }));
});

test('paid silicon research unlocks specialized chip terms and preserves the exact foundry order on reload', () => {
  const state = createPlayerOnlyState(), owner = state.playerCompanyId;
  // Start at the ordinary chip-feasibility threshold. IND3, IND4 and IND5 still require paid projects.
  const known = ['R1', 'R14', 'R16'];
  state.slices.campaign.foundingKnowledge = [...known];
  state.slices.research.completed = [...known];
  state.slices.research.completedByCompany[owner] = [...known];
  state.slices.company.companies[owner].cashCents = 80_000_000;
  const lab = new NaturalBusinessCampaign(state, 'industry-chip-quote');
  lab.queue({ kind: 'set_cloud_capacity', cu: 16 * U }); lab.step();
  lab.queue({ kind: 'allocate_compute', serving: 0, development: 8 * U, research: 8 * U });
  lab.founder('research');
  lab.hire('hardware', 2);
  for (const spec of [{ ...fp8, precision: 'bf16' }, { ...fp8, experts: 16 }, { ...int4, experts: 8 }, { ...fp8, precision: undefined }]) {
    assert.equal(previewCommand(lab.state, order(spec as ChipSpecification)).reason?.code, 'INVALID_COMMAND');
  }
  const preview = (payload: CommandPayload) => previewCommand(lab.state, payload);
  assert.match(preview(order(fp8)).reason?.message ?? '', /IND3/);
  assert.equal(getChipView(lab.state).canDesignFP8, false);
  lab.discover('IND3');
  assert.equal(getChipView(lab.state).canDesignFP8, true);
  assert.equal(preview(order(fp8)).upfrontCostCents, 2_600_000);
  assert.match(preview(order(int4)).reason?.message ?? '', /IND4/);
  lab.discover('IND4');
  assert.match(preview(order(int4)).reason?.message ?? '', /IND5/);
  lab.discover('IND5');
  assert.ok(getChipView(lab.state).canDesignINT4 && getChipView(lab.state).canDesignExperts16);
  assert.equal(preview(order(int4)).upfrontCostCents, 3_500_000);

  const designId = chipDesignId(owner, fp8), int4Id = chipDesignId(owner, int4);
  lab.queue(order(fp8));
  assert.equal(preview(order(fp8, 'Different name')).reason?.code, 'ALREADY_ACTIVE');
  lab.queue(order(int4, 'Expert inference ASIC'));
  lab.step();
  const design = () => lab.state.slices.compute.chipDesigns[designId];
  assert.deepEqual(design().spec, fp8);
  assert.equal(design().design.requiredWorkCUw, 10 * U);
  assert.equal(design().design.requiredHardwareStaff, 5 * U);
  assert.equal(lab.state.slices.company.ledger.find(fact => fact.id === design().designPaymentId)?.amountCents, 2_600_000);
  assert.equal(lab.state.slices.compute.chipDesigns[int4Id].designFeeCents, 3_500_000);
  const forged = structuredClone(lab.state);
  const proof = Object.values(forged.slices.research.projects).find(project => project.researchId === 'IND4')!;
  proof.availableWeek = lab.week + 1;
  assert.throws(() => assertWave4HardwareState(forged, CONTENT), /Specialized chip design was funded before/);

  lab.queue({ kind: 'evaluate_model', modelId: CONTENT.seedModel.id, suiteId: 'expanded-capabilities-1' });
  lab.until(current => design().status === 'design-ready' && !!current.slices.models.versions[CONTENT.seedModel.id].evaluationReportId,
    12, 'Paid design and evaluation');
  lab.queue({ kind: 'start_chip_prototype', designId, modelId: CONTENT.seedModel.id });
  lab.until(() => design().status === 'validated', 12, 'Paid FP8 prototype');
  const production = { kind: 'order_chip_batch', designId, racks: 1, location: 'colocation', foundry: 'standard' } as const;
  assert.equal(preview(production).upfrontCostCents, 1_200_000);
  const batchId = 'chip-batch-' + lab.queue(production);
  const savedOrder = lab.state.queuedCommands.find(row => row.payload.kind === 'order_chip_batch');
  const restored = deserializeState(serializeState(lab.state));
  assert.ok(restored.ok, restored.ok ? undefined : restored.error);
  assert.deepEqual(restored.state.queuedCommands.find(row => row.id === savedOrder?.id), savedOrder);
  lab.state = restored.state;
  lab.step();
  const batch = lab.state.slices.compute.chipBatches[batchId];
  assert.equal(batch.purchaseCents, 1_200_000);
  assert.equal(lab.state.slices.company.ledger.find(fact => fact.id === batch.paymentId)?.amountCents, batch.purchaseCents);
  const [rackId] = batch.rackIds;
  lab.hire('infrastructure');
  lab.until(current => current.slices.compute.racks[rackId].status === 'inventory', 12, 'FP8 foundry delivery');
  lab.queue({ kind: 'install_rack', rackId });
  lab.until(current => current.slices.compute.racks[rackId].status === 'installed', 12, 'FP8 rack installation');
  const pool = getComputePools(lab.state, owner).find(row => row.hardwareId === designId);
  assert.equal(pool?.chipPrecision, 'fp8');
  assert.equal(pool?.chipExperts, 0);
  assert.equal(pool?.chipMemoryMUPerCU, 4 * U);
  assert.deepEqual(validateState(lab.state), []);
});
