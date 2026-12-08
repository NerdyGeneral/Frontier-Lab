import test from 'node:test';
import assert from 'node:assert/strict';
import { CONTENT } from '../src/content/catalog';
import { chipDesignValues } from '../src/content/wave4-hardware';
import { CHIP_GENERATION_RULES, CHIP_SUCCESSOR_IMPROVEMENTS, chipGenerationStep, GEN2_SILICON_RULES } from '../src/content/wave28-silicon';
import type { CommandPayload, GameState, ModuleContext } from '../src/contracts/types';
import type { ChipDesign, ChipSuccessorImprovement } from '../src/contracts/wave4-hardware';
import { advanceWeek, previewCommand, submitCommand, validateState } from '../src/core/engine';
import { migrationPath } from '../src/core/migrations';
import { backfillChipSuccessorLineage } from '../src/core/migrations-alpha16-chip-generations';
import { deserializeState, serializeState } from '../src/core/snapshot';
import { chipEngineeringFingerprint } from '../src/modules/industry-licensing';
import { fabOrderTerms, fabType } from '../src/modules/industry-fabs';
import { fabSubstrateUnits } from '../src/modules/construction-materials';
import { chipGeneration, chipSuccessorId, getChipView, maximumChipGenerationUnlocked, validateChipCommand } from '../src/modules/chips';
import { proposeRivalChipGeneration } from '../src/modules/rival-chips';
import { getGen2SiliconFixture } from './fixtures/wave28-silicon';

const queue = (state: GameState, payload: CommandPayload) => { const result = submitCommand(state, payload); assert.equal(result.accepted, true, result.reason?.message); return result.state; };
const step = (state: GameState) => { const result = advanceWeek(state); assert.equal(result.accepted, true, result.reason?.message); return result.state; };
function until(state: GameState, done: (state: GameState) => boolean, weeks: number, label: string): GameState {
  for (let week = 0; week < weeks && !done(state); week++) state = step(state);
  assert.ok(done(state), label + ' did not finish in ' + weeks + ' weeks.');
  return state;
}
const admission = (state: GameState, payload: CommandPayload, id = 'test-chip-generation') => validateChipCommand(state,
  { id, companyId: state.playerCompanyId, issuedForWeek: state.week + 1, payload }, CONTENT);

/** Fund, design, prototype and qualify one successor through the ordinary weekly engine. */
function qualifySuccessor(state: GameState, parentId: string, improvement: ChipSuccessorImprovement, modelId: string): { state: GameState; designId: string } {
  const parent = state.slices.compute.chipDesigns[parentId], generation = chipGeneration(parent) + 1;
  const payload = { kind: 'start_chip_successor', parentDesignId: parentId, name: 'Chain gen ' + generation, improvement } as const;
  const quote = previewCommand(state, payload);
  assert.equal(quote.accepted, true, quote.reason?.message);
  assert.equal(quote.upfrontCostCents, chipGenerationStep(generation).designFeeCents);
  state = step(queue(state, payload));
  const designId = chipSuccessorId(state.playerCompanyId, parentId, improvement, generation);
  state = until(state, next => next.slices.compute.chipDesigns[designId]?.status === 'design-ready', 80, 'Generation ' + generation + ' design');
  state = step(queue(state, { kind: 'start_chip_prototype', designId, modelId }));
  state = until(state, next => next.slices.compute.chipDesigns[designId]?.status === 'validated', 80, 'Generation ' + generation + ' prototype');
  return { state, designId };
}

test('CG-01: content runs generations 2 to 5 with costs about 1.5 times higher each step and smaller gains', () => {
  assert.equal(CHIP_GENERATION_RULES.maximumGeneration, 5);
  const gen2 = chipGenerationStep(2);
  assert.equal(gen2.designFeeCents, GEN2_SILICON_RULES.designFeeCents);
  assert.equal(gen2.memoryBonusMUPerCU, GEN2_SILICON_RULES.memoryBonusMUPerCU);
  for (let generation = 3; generation <= 5; generation++) {
    const before = chipGenerationStep(generation - 1), now = chipGenerationStep(generation);
    assert.equal(now.designFeeCents, Math.round(before.designFeeCents * 3 / 2));
    assert.ok(now.designWorkCUw > before.designWorkCUw && now.prototypeFeeCents > before.prototypeFeeCents);
    assert.ok(now.memoryBonusMUPerCU < before.memoryBonusMUPerCU && now.memoryBonusMUPerCU > 0);
    assert.ok(now.throughputBps < before.throughputBps && now.throughputBps > 10_000);
    assert.ok(now.efficiencyBps > before.efficiencyBps && now.efficiencyBps < 10_000);
    assert.equal(now.requiredResearch, 'S6');
  }
  assert.throws(() => chipGenerationStep(6), /not available/);
  // A memory line: each step adds memory, each addition is smaller.
  const spec = { architecture: 'dense', target: 'inference', memory: 'wide' } as const;
  const lineage: ChipSuccessorImprovement[] = [];
  let previous = chipDesignValues({ spec }), gain = Infinity;
  for (let generation = 2; generation <= 5; generation++) {
    lineage.push('memory');
    const values = chipDesignValues({ spec, successor: { generation, improvement: 'memory', lineage: [...lineage], parentDesignId: 'p', parentFingerprint: 'aaaaaaaa' } });
    const added = values.memoryMUPerCU - previous.memoryMUPerCU;
    assert.ok(added > 0 && added < gain, 'generation ' + generation + ' gains less memory');
    assert.equal(values.designFeeCents, chipGenerationStep(generation).designFeeCents);
    gain = added; previous = values;
  }
  const efficient = chipDesignValues({ spec, successor: { generation: 2, improvement: 'efficiency', lineage: ['efficiency'], parentDesignId: 'p', parentFingerprint: 'aaaaaaaa' } });
  const base = chipDesignValues({ spec });
  assert.ok(efficient.variableCentsPerCUw < base.variableCentsPerCUw && efficient.powerPerCU < base.powerPerCU);
  assert.equal(efficient.memoryMUPerCU, base.memoryMUPerCU);
});

test('CG-02: a qualified generation 2 design continues to 5 through the weekly engine, then stops at the maximum', () => {
  const f = getGen2SiliconFixture('memory');
  let state = f.qualified, parentId = f.designId;
  const fees: number[] = [];
  for (const [index, improvement] of (['throughput', 'efficiency', 'memory'] as const).entries()) {
    const generation = 3 + index;
    const result = qualifySuccessor(state, parentId, improvement, f.modelId);
    state = result.state; parentId = result.designId;
    const design = state.slices.compute.chipDesigns[parentId];
    assert.equal(design.successor!.generation, generation);
    assert.equal(design.successor!.lineage.length, generation - 1);
    assert.equal(design.successor!.lineage.at(-1), improvement);
    fees.push(design.designFeeCents);
    assert.deepEqual(validateState(state), []);
  }
  assert.ok(fees[1] > fees[0] && fees[2] > fees[1]);
  const top = state.slices.compute.chipDesigns[parentId];
  const rejected = previewCommand(state, { kind: 'start_chip_successor', parentDesignId: top.id, name: 'Too far', improvement: 'memory' });
  assert.equal(rejected.accepted, false);
  assert.match(rejected.reason!.message, /generation 5, the highest there is/);
  const view = getChipView(state).successor.parents.find(item => item.id === top.id)!;
  assert.equal(view.eligible, false); assert.match(view.reasons.join(' '), /highest there is/);
  const restored = deserializeState(serializeState(state));
  assert.ok(restored.ok, restored.ok ? '' : restored.error);
});

test('CG-03: a design may branch into two different upgrades; the company cap asks to retire an unused design, and retiring frees a place', () => {
  const f = getGen2SiliconFixture('memory');
  let state = f.qualified;
  const sibling = { kind: 'start_chip_successor', parentDesignId: f.parentDesignId, name: 'Branch speed', improvement: 'throughput' } as const;
  assert.equal(previewCommand(state, sibling).accepted, true);
  state = queue(state, sibling);
  const third = admission(state, { ...sibling, name: 'Branch efficiency', improvement: 'efficiency' });
  assert.equal(third?.code, 'CAPACITY_EXCEEDED'); assert.match(third!.message, /at most 2 direct successors/);
  const renamed = admission(state, { ...sibling, name: 'Renamed speed' });
  assert.equal(renamed?.code, 'ALREADY_ACTIVE');
  state = step(state);
  const branchId = chipSuccessorId(state.playerCompanyId, f.parentDesignId, 'throughput');
  state = until(state, next => next.slices.compute.chipDesigns[branchId]?.status === 'design-ready', 40, 'Branch design');

  // A design with a production order is in use; so is a delivered one.
  const ordered = queue(state, { kind: 'order_chip_batch', designId: f.designId, racks: 1, location: 'colocation', foundry: 'standard' });
  for (const [label, withUse] of [['queued order', ordered], ['delivered racks', f.delivered]] as const) {
    const inUse = admission(withUse, { kind: 'retire_chip_design', designId: f.designId });
    assert.equal(inUse?.code, 'NOT_READY', label); assert.match(inUse!.message, /in use/);
  }
  const designing = admission(f.designing, { kind: 'retire_chip_design', designId: f.designId });
  assert.match(designing!.message, /still in its design stage/);
  const original = admission(state, { kind: 'retire_chip_design', designId: f.parentDesignId });
  assert.match(original!.message, /Only upgraded designs/);

  // Fill the company cap with copies of the branch: the next successor is refused with a retire hint.
  const crowded = structuredClone(state);
  for (let index = 0; index < CHIP_GENERATION_RULES.maxSuccessorsPerCompany; index++) {
    crowded.slices.compute.chipDesigns['copy-' + index] = { ...structuredClone(crowded.slices.compute.chipDesigns[branchId]), id: 'copy-' + index };
  }
  const capped = admission(crowded, { kind: 'start_chip_successor', parentDesignId: f.designId, name: 'Gen 3', improvement: 'memory' });
  assert.equal(capped?.code, 'CAPACITY_EXCEEDED'); assert.match(capped!.message, /Retire an unused one/);

  const before = getChipView(state).successor.remaining;
  const retire = { kind: 'retire_chip_design', designId: branchId } as const;
  const quote = previewCommand(state, retire);
  assert.equal(quote.accepted, true, quote.reason?.message); assert.equal(quote.upfrontCostCents, 0);
  state = step(queue(state, retire));
  assert.equal(state.slices.compute.chipDesigns[branchId].status, 'retired');
  assert.deepEqual(validateState(state), []);
  assert.equal(getChipView(state).successor.remaining, before + 1);
  assert.ok(!getChipView(state).designs.some(design => design.id === branchId));
  assert.equal(admission(state, retire)?.code, 'ALREADY_ACTIVE');
  // The retired upgrade stays taken for this parent: it cannot be funded again to reroll it.
  assert.equal(admission(state, sibling)?.code, 'ALREADY_ACTIVE');
  assert.equal(previewCommand(state, { kind: 'start_chip_prototype', designId: branchId, modelId: f.modelId }).accepted, false);
});

test('CG-04: a generation 2 save without lineage loads through the alpha.16 step and continues to generation 3', () => {
  const f = getGen2SiliconFixture('memory');
  const old = structuredClone(f.qualified) as GameState;
  const stored = old.slices.compute.chipDesigns[f.designId];
  const values = structuredClone(stored);
  delete (stored.successor as Partial<NonNullable<ChipDesign['successor']>>).lineage;
  assert.ok(validateState(old).length > 0, 'a successor without lineage is not a current save');
  const path = migrationPath('1.0.0-alpha.15.6', CONTENT.version);
  assert.ok(path?.length);
  let migrated = old; for (const migration of path!) migrated = migration.migrate(migrated);
  assert.deepEqual(migrated.slices.compute.chipDesigns[f.designId], values);
  assert.deepEqual(validateState(migrated), []);
  // Idempotent and safe on an empty state.
  const again = structuredClone(migrated); backfillChipSuccessorLineage(again); assert.deepEqual(again, migrated);
  backfillChipSuccessorLineage({ slices: {} } as unknown as GameState);
  // Generation 2 licensing identity is unchanged by the new field.
  assert.equal(chipEngineeringFingerprint(migrated.slices.compute.chipDesigns[f.designId]),
    chipEngineeringFingerprint({ spec: values.spec, successor: { ...values.successor!, lineage: ['memory'] } }));
  const next = previewCommand(migrated, { kind: 'start_chip_successor', parentDesignId: f.designId, name: 'From old save', improvement: 'throughput' });
  assert.equal(next.accepted, true, next.reason?.message);
  assert.equal(next.upfrontCostCents, chipGenerationStep(3).designFeeCents);
});

test('CG-05: rivals advance one generation at a time under the same admission rules', () => {
  const f = getGen2SiliconFixture('memory');
  const state = f.qualified, companyId = state.playerCompanyId;
  const ctx = { week: state.week, content: CONTENT } as unknown as ModuleContext;
  const proposals: CommandPayload[] = [];
  // The real admission rules decide; the stub records the first accepted step.
  const propose = (payload: CommandPayload) => {
    if (admission(state, payload)) return false;
    proposals.push(payload); return true;
  };
  const designs = Object.values(state.slices.compute.chipDesigns).filter(design => design.companyId === companyId && design.successor);
  const lastStart = Math.max(...designs.map(design => design.design.startedWeek));
  const early = { ...ctx, week: lastStart + CHIP_GENERATION_RULES.rivalSuccessorIntervalWeeks - 2 } as ModuleContext;
  assert.equal(proposeRivalChipGeneration(state, companyId, early, Number.MAX_SAFE_INTEGER, propose), false, 'waits for its interval');
  const late = { ...ctx, week: Math.max(state.week, lastStart + CHIP_GENERATION_RULES.rivalSuccessorIntervalWeeks) } as ModuleContext;
  assert.equal(proposeRivalChipGeneration(state, companyId, late, 0, propose), false, 'keeps its investment reserve');
  assert.equal(proposeRivalChipGeneration(state, companyId, late, Number.MAX_SAFE_INTEGER, propose), true);
  const chosen = proposals.at(-1)!;
  assert.equal(chosen.kind, 'start_chip_successor');
  assert.equal(chosen.kind === 'start_chip_successor' && chosen.parentDesignId, f.designId, 'builds on its newest generation');
  // One project at a time: a successor in progress blocks another.
  const busy = queue(state, chosen); const advanced = step(busy);
  assert.equal(proposeRivalChipGeneration(advanced, companyId, { ...late, week: advanced.week + 100 } as ModuleContext, Number.MAX_SAFE_INTEGER, () => true), false);
  // Without S6 the same rules refuse every generation.
  const unresearched = structuredClone(state);
  unresearched.slices.research.completedByCompany[companyId] = (unresearched.slices.research.completedByCompany[companyId] ?? []).filter(id => id !== 'S6');
  for (const project of Object.values(unresearched.slices.research.projects)) if (project.companyId === companyId && project.researchId === 'S6') project.status = 'paused' as typeof project.status;
  assert.equal(maximumChipGenerationUnlocked(unresearched, companyId), 1);
  for (const improvement of CHIP_SUCCESSOR_IMPROVEMENTS) assert.equal(admission(unresearched, { kind: 'start_chip_successor', parentDesignId: f.designId, name: 'No research', improvement })?.code, 'NOT_READY');
});

test('CG-06: a generation 4 chip is ordered from a foundry and priced by an advanced fab like any successor', () => {
  const f = getGen2SiliconFixture('memory');
  let state = f.qualified;
  let parentId = f.designId;
  for (const improvement of ['memory', 'throughput'] as const) ({ state, designId: parentId } = qualifySuccessor(state, parentId, improvement, f.modelId));
  const gen4 = state.slices.compute.chipDesigns[parentId];
  assert.equal(gen4.successor!.generation, 4);
  const order = { kind: 'order_chip_batch', designId: gen4.id, racks: 1, location: 'colocation', foundry: 'standard' } as const;
  const quote = previewCommand(state, order);
  assert.equal(quote.accepted, true, quote.reason?.message);
  const gen2Quote = previewCommand(state, { ...order, designId: f.designId });
  assert.ok(quote.upfrontCostCents > gen2Quote.upfrontCostCents, 'generation 4 costs more to fabricate');
  const result = submitCommand(state, order); assert.ok(result.accepted);
  const batchId = 'chip-batch-' + result.commandId;
  state = until(result.state, next => next.slices.compute.chipBatches[batchId]?.status === 'delivered', 20, 'Generation 4 production');
  assert.deepEqual(validateState(state), []);
  const advanced = fabType('advanced')!, pilot = fabType('pilot')!;
  assert.equal(advanced.allowsSuccessors, true); assert.equal(pilot.allowsSuccessors, false);
  const terms4 = fabOrderTerms(advanced, gen4, 1, CONTENT.infrastructure.rackCU, 0, 0);
  const terms2 = fabOrderTerms(advanced, state.slices.compute.chipDesigns[f.designId], 1, CONTENT.infrastructure.rackCU, 0, 0);
  assert.ok(terms4.unitCents > terms2.unitCents); assert.ok(terms4.setupCents >= terms2.setupCents);
  assert.equal(fabSubstrateUnits(gen4, 1), fabSubstrateUnits(state.slices.compute.chipDesigns[f.designId], 1));
});
