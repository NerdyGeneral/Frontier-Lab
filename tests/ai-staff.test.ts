import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { CONTENT } from '../src/content/catalog';
import { AI_STAFF_RULES, REVIEW_RULES, SLOT_DEFINITIONS, SLOT_IDS } from '../src/content/slots';
import { isRetiredSlot } from '../src/contracts/fleet';
import { RESOURCE_SCALE as U } from '../src/contracts/types';
import { mulDiv } from '../src/core/math';
import { deserializeState } from '../src/core/snapshot';
import { getSlotValueStatements, getStaffingComparison, slotEffectAtFit, slotUnitEconomics } from '../src/modules/ai-staff';
import { slotStaffEffectUnits } from '../src/modules/slot-math';
import { modelWorkBps } from '../src/modules/model-runtime';

const STAFF_SLOTS = Object.entries(AI_STAFF_RULES.slots) as [keyof typeof AI_STAFF_RULES.slots, keyof typeof SLOT_DEFINITIONS][];
const pay = (role: string) => CONTENT.staff.find(row => row.id === role)!.weeklyCents;
const evaluated: number = REVIEW_RULES.safeThresholdBps, unevaluated = 5_500;

test('a mediocre model costs more per staff-week than a hire; a strong evaluated model costs clearly less', () => {
  for (const [role, slotId] of STAFF_SLOTS) {
    const slot = SLOT_DEFINITIONS[slotId], weekly = pay(role);
    assert.equal(slot.baselineRole, role);
    const at = (fit: number, safety = evaluated) => slotUnitEconomics(slot, fit, safety).costPerUnitCents;
    assert.ok(at(4000) > weekly, `${slotId}: fit 40 should lose to a ${role} hire`);
    assert.ok(at(8000) * 3 < weekly * 2, `${slotId}: fit 80 should cost under two thirds of a hire`);
    assert.ok(at(4000) > at(6000) && at(6000) > at(8000), `${slotId}: cost falls as fit rises`);
    // Missing behavior and policy evidence lowers safety, which multiplies the review bill.
    for (const fit of [4000, 6000, 8000]) assert.ok(at(fit, unevaluated) > at(fit));
    // A model that needs more serving work per answer costs more per unit.
    assert.ok(slotUnitEconomics(slot, 8000, evaluated, CONTENT, 15_000).costPerUnitCents > at(8000));
  }
});

test('AI staff extend a human-led job past its team size, but never work a job with no people on it', () => {
  for (const [, slotId] of STAFF_SLOTS) {
    const slot = SLOT_DEFINITIONS[slotId];
    assert.ok(slot.demandCapBps > 10_000, `${slotId} should be able to exceed the human effort it extends`);
    assert.equal(slotStaffEffectUnits(slot, 10 * U, 0, 10 * U), 0);
    assert.equal(slotStaffEffectUnits(slot, 10 * U, U, 10 * U), Math.min(9 * U, mulDiv(U, slot.demandCapBps, 10_000)));
    // At its maximum compute a strong model outworks a single hire many times over, with no onboarding.
    const strong = slotUnitEconomics(slot, 8000, evaluated);
    assert.ok(mulDiv(strong.unitsPerCUw, slot.scale.maxCU, U) > 4 * U);
  }
});

function savedLab() {
  const directory = typeof __dirname === 'string' ? join(__dirname, 'fixtures') : join(process.cwd(), 'tests', 'fixtures');
  const imported = deserializeState(readFileSync(join(directory, 'wave26-published.json'), 'utf8'));
  assert.ok(imported.ok, imported.ok ? undefined : imported.error);
  return imported.state;
}

test('the staffing comparison prices every role in staff-weeks, with AI options where a model can do the job', () => {
  const state = savedLab(), rows = getStaffingComparison(state);
  assert.deepEqual(rows.map(row => row.role), CONTENT.staff.map(role => role.id));
  for (const row of rows) {
    const role = CONTENT.staff.find(item => item.id === row.role)!;
    assert.deepEqual([row.human.weeklyCents, row.human.hireCents, row.human.onboardingWeeks, row.human.outputPerWeek, row.human.costPerUnitCents],
      [role.weeklyCents, role.recruitmentCents, role.onboardingWeeks, U, role.weeklyCents]);
    const slotId = (AI_STAFF_RULES.slots as Record<string, string | undefined>)[row.role];
    assert.equal(row.ai?.slotId, slotId);
    if (!row.ai) continue;
    const slot = SLOT_DEFINITIONS[row.ai.slotId];
    assert.equal(row.ai.capOfHumanBps, slot.demandCapBps);
    assert.ok(row.ai.models.length > 0, 'the saved lab has evaluated models');
    for (let index = 1; index < row.ai.models.length; index++) assert.ok(row.ai.models[index - 1].costPerUnitCents <= row.ai.models[index].costPerUnitCents);
    for (const option of row.ai.models) {
      const model = state.slices.models.versions[option.modelId];
      const expected = slotUnitEconomics(slot, option.fitBps, option.safetyBps, CONTENT, modelWorkBps(model));
      assert.equal(option.costPerUnitCents, expected.costPerUnitCents);
      assert.equal(option.outputPerWeek, mulDiv(expected.unitsPerCUw, slot.scale.defaultCU, U));
      assert.equal(option.computeCentsPerWeek + option.oversightCentsPerWeek,
        mulDiv(expected.computeCentsPerCUw, slot.scale.defaultCU, U) + mulDiv(expected.oversightCentsPerCUw, slot.scale.defaultCU, U));
    }
  }
  // Setup still missing is listed: without the rollout, the curator names it.
  const locked = structuredClone(state);
  locked.slices.research.systemRollouts = {};
  const curator = getStaffingComparison(locked).find(row => row.ai?.slotId === 'data-curator')!.ai!;
  assert.ok(curator.missing.some(reason => /Activate/.test(reason)), curator.missing.join(' '));
});

test('every other slot states its effect in numbers, and none is decorative at a good fit', () => {
  const state = savedLab(), statements = getSlotValueStatements(state);
  const expected = SLOT_IDS.filter(id => !isRetiredSlot(id) && !Object.values(AI_STAFF_RULES.slots).includes(id as never));
  assert.deepEqual(statements.map(row => row.slotId), expected);
  assert.equal(expected.length, 11);
  for (const row of statements) {
    assert.ok(row.summary.length > 0 && row.emptyText.length > 0);
    const mediocre = slotEffectAtFit(row.slotId, 4000), strong = slotEffectAtFit(row.slotId, 8000);
    assert.match(strong.text, /\d/);
    assert.ok(strong.magnitudeBps >= mediocre.magnitudeBps, `${row.slotId} should not get worse with fit`);
    assert.ok(strong.magnitudeBps > 0, `${row.slotId} has no effect at fit 80`);
    if (row.best) assert.equal(row.best.text, slotEffectAtFit(row.slotId, row.best.fitBps).text);
  }
});
