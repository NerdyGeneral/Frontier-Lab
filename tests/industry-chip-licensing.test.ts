import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { CONTENT } from '../src/content/catalog';
import { chipProductionTerms } from '../src/content/silicon-market';
import type { ChipDesign } from '../src/contracts/wave4-hardware';
import { RESOURCE_SCALE as U, type CommandPayload, type GameState } from '../src/contracts/types';
import { advanceWeek, previewCommand, submitCommand, validateState } from '../src/core/engine';
import { createDefaultModules } from '../src/core/foundation-modules';
import { mulDiv } from '../src/core/math';
import { deserializeState, serializeState } from '../src/core/snapshot';
import { chipDesignId, quoteChipCommand, validateChipCommand } from '../src/modules/chips';
import { getRackHardware } from '../src/modules/compute-pools';
import { CHIP_LICENSE_RULES } from '../src/content/industry/chip-licensing';
import { RIVAL_INDUSTRY_RULES } from '../src/content/industry/rival-industry';
import { assertChipLicenseState, chipDesignCostToBuyer, chipEngineeringFingerprint, chipLicenceFactIds, chipLicenseRoyaltyCents, licensedChipProductionTerms } from '../src/modules/industry-licensing';
import { getIndustrySlot } from '../src/modules/industry-slots';
import { buyerBudget } from '../src/modules/rival-deals';

const buyerId = 'rival-atlas';

function week(state: GameState, plan?: CommandPayload): GameState {
  const modules = createDefaultModules(CONTENT).map(module => module.id === 'markets'
    ? { ...module, handlers: { ...module.handlers, plan: () => plan ? { commands: [{ companyId: buyerId, payload: plan }] } : {} } }
    : module);
  const tick = advanceWeek(state, CONTENT, modules);
  assert.ok(tick.accepted, tick.reason?.message);
  assert.equal(tick.recovered, undefined, tick.recovered?.cause.message);
  return tick.state;
}

function advanceUntil(state: GameState, ready: (state: GameState) => boolean, weeks: number) {
  const deadline = state.week + weeks;
  while (!ready(state) && state.week < deadline) state = week(state);
  assert.ok(ready(state), `Did not settle by Week ${state.week}.`);
  return state;
}

function playerOrder(state: GameState, payload: CommandPayload, id: string) {
  const queued = submitCommand(state, payload, CONTENT, id);
  assert.ok(queued.accepted, queued.reason?.message);
  const applied = week(queued.state);
  assert.equal(applied.commandReceipts[id]?.status, 'accepted');
  return applied;
}

function publishedChipLab() {
  const directory = typeof __dirname === 'string' ? join(__dirname, 'fixtures') : join(process.cwd(), 'tests', 'fixtures');
  const source = deserializeState(readFileSync(join(directory, 'wave27-appliance-published.json'), 'utf8'));
  assert.ok(source.ok, source.ok ? undefined : source.error);
  return source.state;
}

test('licensed engineering identity ignores ownership, name and parent prototype history and distinguishes the upgrade', () => {
  const spec = { architecture: 'dense', target: 'inference', memory: 'balanced' } as const;
  const memory: ChipDesign['successor'] = { generation: 2, parentDesignId: 'player-chip', parentFingerprint: 'aaaa1111', improvement: 'memory', lineage: ['memory'] };
  const original = { spec, successor: memory!, id: 'design-a', companyId: 'company-a', name: 'Design A' };
  const sameEngineering = { ...original, id: 'design-b', companyId: 'company-b', name: 'Design B',
    successor: { ...memory!, parentDesignId: 'rival-chip', parentFingerprint: 'bbbb2222' } };
  const engineering = chipEngineeringFingerprint(original);
  assert.equal(engineering, chipEngineeringFingerprint(sameEngineering));
  assert.notEqual(engineering, chipEngineeringFingerprint({ spec, successor: { ...memory!, improvement: 'throughput', lineage: ['throughput'] } }));
  assert.notEqual(engineering, chipEngineeringFingerprint({ spec }));
  assert.deepEqual([chipLicenseRoyaltyCents(2_000_000, 500_000), chipLicenseRoyaltyCents(2_000_000, 3_000_000),
    chipLicenseRoyaltyCents(2_000_000, 100_000_000)], [5000, 6000, 90_000]);
});

test('a delivered chip earns paired royalties and authorizes a paid rival foundry rack that survives expiry', () => {
  let state = publishedChipLab();
  const owner = state.playerCompanyId, designId = 'chip-26f7c851';
  const design = state.slices.compute.chipDesigns[designId];
  assert.equal(design.status, 'validated');
  assert.equal(design.companyId, owner);
  state.slices.company.companies[buyerId].cashCents = 55_000_000;
  const license = { kind: 'license_chip_design', designId, rivalId: buyerId } as const;
  const order = { kind: 'order_chip_batch', designId, racks: 1, location: 'colocation', foundry: 'standard' } as const;
  const rivalOrder = () => ({ id: 'licensed-rack-preview', companyId: buyerId, issuedForWeek: state.week + 1, payload: order });
  assert.match(previewCommand(state, license).reason?.message ?? '', /first delivered/);
  assert.match(validateChipCommand(state, rivalOrder(), CONTENT)?.message ?? '', /active licence/);
  state = playerOrder(state, order, 'first-owned-batch');
  state = advanceUntil(state, current => current.slices.compute.chipBatches['chip-batch-first-owned-batch'].status === 'delivered', 12);

  const fee = chipLicenseRoyaltyCents(design.designFeeCents, buyerBudget(state, buyerId, CONTENT));
  assert.equal(previewCommand(state, license).upfrontCostCents, 0);
  const crisis = structuredClone(state);
  crisis.slices.company.companies[owner].arrearsCents = 1;
  assert.ok(previewCommand(crisis, license).accepted, 'An eligible zero-upfront licence remains available during a cash crisis. ' + previewCommand(crisis, license).reason?.message);
  state = playerOrder(state, license, 'license-delivered-design');
  const [record] = Object.values(state.slices.industry.chipLicenses), licenseId = record.id;
  assert.equal(record.weeksPaid, 1);
  assert.equal(record.royaltyCentsPerWeek, fee);
  const { payment, receipt } = chipLicenceFactIds(licenseId, record.startWeek);
  const ledger = state.slices.company.ledger;
  assert.equal(ledger.find(fact => fact.id === payment)?.paidCents, fee);
  assert.equal(ledger.find(fact => fact.id === receipt)?.amountCents, fee);
  assert.equal(ledger.find(fact => fact.id === payment)?.companyId, buyerId);
  assert.equal(ledger.find(fact => fact.id === receipt)?.companyId, owner);
  assert.equal(previewCommand(state, license).reason?.code, 'ALREADY_ACTIVE');
  // Rule change (alpha.16): a rival signs only as a rational buyer, when it would order a funded
  // licensed rack now. Swift's budget cannot cover the royalties plus its ordering reserve.
  const swiftOffer = previewCommand(state, { ...license, rivalId: 'rival-swift' });
  assert.equal(swiftOffer.reason?.code, 'INSUFFICIENT_FUNDS');
  assert.match(swiftOffer.reason?.message ?? '', /would not order a licensed rack/);
  const rivalRack = licensedChipProductionTerms(design, 1, CONTENT.infrastructure.rackCU, 'standard').costCents;
  assert.ok(buyerBudget(state, 'rival-swift', CONTENT) < chipLicenseRoyaltyCents(design.designFeeCents, buyerBudget(state, 'rival-swift', CONTENT))
    * CHIP_LICENSE_RULES.termWeeks + RIVAL_INDUSTRY_RULES.investmentReserveMultiple * rivalRack);
  assert.ok(record.royaltyCentsPerWeek * record.termWeeks * 10_000 <= chipDesignCostToBuyer(design, CONTENT) * CHIP_LICENSE_RULES.maxShareOfOwnDesignCostBps,
    'The licensee pays clearly less than designing the chip itself would cost.');

  const standardCost = chipProductionTerms(design, order.racks, CONTENT.infrastructure.rackCU, order.foundry).costCents;
  const premiumCost = Math.ceil(standardCost * 11 / 10);
  assert.equal(quoteChipCommand(state, rivalOrder(), CONTENT).upfrontCostCents, premiumCost);
  state = week(state, order);
  const planned = state.queuedCommands.find(command => command.companyId === buyerId);
  assert.ok(planned);
  assert.deepEqual(planned.payload, order);
  assert.equal(planned.reservedCents, premiumCost);
  state = week(state, { kind: 'hire_staff', role: 'infrastructure' });
  const batchId = `chip-batch-${planned.id}`;
  const batch = state.slices.compute.chipBatches[batchId], [rackId] = batch.rackIds;
  assert.equal(batch.purchaseCents, premiumCost);
  assert.equal(batch.licenseId, licenseId);
  assert.equal(batch.companyId, buyerId);
  assert.equal(state.slices.company.ledger.find(fact => fact.id === batch.paymentId)?.amountCents, premiumCost);
  const alternate = structuredClone(state);
  alternate.slices.company.companies[buyerId].cashCents = 0;
  const defaulted = week(alternate);
  assert.equal(defaulted.slices.industry.chipLicenses[licenseId].status, 'defaulted');
  assert.equal(defaulted.slices.industry.chipLicenses[licenseId].earnedCents, state.slices.industry.chipLicenses[licenseId].earnedCents);
  assert.equal(getRackHardware(defaulted, defaulted.slices.compute.racks[rackId]).id, designId);
  // A licensee that missed a royalty cannot be licensed again until the cool-down ends.
  defaulted.slices.company.companies[buyerId].cashCents = 55_000_000;
  assert.match(previewCommand(defaulted, license).reason?.message ?? '', /missed a royalty/);


  state = advanceUntil(state, current => current.slices.compute.racks[rackId].status === 'inventory', 12);
  state = week(state, { kind: 'install_rack', rackId });
  state = advanceUntil(state, current => current.slices.compute.racks[rackId].status === 'installed', 12);
  assert.equal(getRackHardware(state, state.slices.compute.racks[rackId]).name, design.name);
  state = advanceUntil(state, current => current.slices.industry.chipLicenses[licenseId].status === 'complete', CHIP_LICENSE_RULES.termWeeks);
  const completed = state.slices.industry.chipLicenses[licenseId];
  assert.equal(completed.weeksPaid, CHIP_LICENSE_RULES.termWeeks);
  assert.equal(completed.earnedCents, CHIP_LICENSE_RULES.termWeeks * fee);
  assert.equal(previewCommand(state, license).reason?.code, 'ALREADY_ACTIVE');
  assert.match(validateChipCommand(state, rivalOrder(), CONTENT)?.message ?? '', /active licence/);
  assert.equal(getRackHardware(state, state.slices.compute.racks[rackId]).id, designId);
  assert.deepEqual(validateState(state), []);
  const restored = deserializeState(serializeState(state));
  assert.ok(restored.ok, restored.ok ? undefined : restored.error);
  assert.deepEqual(restored.state.slices.industry.chipLicenses[licenseId], completed);
  assert.equal(getRackHardware(restored.state, restored.state.slices.compute.racks[rackId]).id, designId);
  restored.state.slices.industry.chipLicenses[licenseId].earnedCents++;
  assert.throws(() => assertChipLicenseState(restored.state), /royalty history/);
});

test('the paid Design co-pilot freezes signed work and hardware effort at each chip stage', () => {
  let state = publishedChipLab();
  const owner = state.playerCompanyId, slotId = 'chips.design-copilot';
  const modelId = 'model-natural-business-command-63', reportId = 'report-evaluation-natural-business-command-65';
  state = playerOrder(state, { kind: 'assign_model_slot', slotId, modelId, reportId, scaleCU: U / 2, oversightBps: 5000 }, 'design-copilot');
  const slot = (current: GameState) => getIndustrySlot(current, owner, slotId);
  state = advanceUntil(state, current => !!slot(current)?.qBps, 6);
  const effort = (q: number) => 10_000 + (q < 0 ? mulDiv(-q, 1500, 10_000) : -mulDiv(q, 3000, 10_000));
  const designFactor = effort(slot(state)!.qBps);
  const spec = { architecture: 'dense', target: 'inference', memory: 'balanced' } as const;
  const id = chipDesignId(owner, spec);
  state = playerOrder(state, { kind: 'start_chip_design', name: 'Assisted chip', spec }, 'assisted-design');
  assert.equal(state.slices.compute.chipDesigns[id].design.requiredWorkCUw, mulDiv(8 * U, designFactor, 10_000));
  assert.equal(state.slices.compute.chipDesigns[id].design.requiredHardwareStaff, mulDiv(4 * U, designFactor, 10_000));
  state = advanceUntil(state, current => current.slices.compute.chipDesigns[id].status === 'design-ready' && !!slot(current)?.qBps, 16);
  const prototypeFactor = effort(slot(state)!.qBps);
  state = playerOrder(state, { kind: 'start_chip_prototype', designId: id, modelId }, 'assisted-prototype');
  const run = state.slices.compute.chipDesigns[id].prototypeRun!;
  assert.equal(run.requiredWorkCUw, mulDiv(4 * U, prototypeFactor, 10_000));
  assert.equal(run.requiredHardwareStaff, mulDiv(2 * U, prototypeFactor, 10_000));
  assert.equal(run.requiredMlStaff, U);
  state = playerOrder(state, { kind: 'set_slot_paused', slotId, paused: true }, 'pause-copilot');
  const afterPause = state.slices.compute.chipDesigns[id].prototypeRun;
  assert.equal(afterPause?.requiredWorkCUw, run.requiredWorkCUw);
  assert.equal(afterPause?.requiredHardwareStaff, run.requiredHardwareStaff);
});
