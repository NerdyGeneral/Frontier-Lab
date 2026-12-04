import test from 'node:test';
import assert from 'node:assert/strict';
import { CONTENT } from '../src/content/catalog';
import { validateContent } from '../src/content/validate';
import type { CommandPayload, DomainModule, GameContent, GameState } from '../src/contracts/types';
import { RESOURCE_SCALE as U } from '../src/contracts/types';
import { COMMAND_KINDS, assertCommandShape } from '../src/core/command-shape';
import { advanceWeek, createInitialState, previewCommand, validateState } from '../src/core/engine';
import { createDefaultModules } from '../src/core/foundation-modules';

// Content validation checks that content is well-formed and consistent, not that it equals a
// fixed list: adding a research program, a rack size, a facility with another number of
// stages, a role, a hardware kind or a roadmap wave to a copy of the content is accepted, and
// malformed additions are refused. Command shapes fail closed.

const copy = (): GameContent => structuredClone(CONTENT);
const errors = (change: (content: GameContent) => void) => { const content = copy(); change(content); return validateContent(content); };
const step = (state: GameState, content: GameContent) => { const result = advanceWeek(state, content); assert.equal(result.accepted, true, result.reason?.message); return result.state; };

test('content accepts an added research program and applied branch, and refuses malformed or inconsistent ones', () => {
  const added = copy();
  added.research.push({ id: 'X1', name: 'Added program', description: 'A program added after release.', requires: ['R1'], feeCents: 100_000,
    role: 'research', staffWeeks: 1, workCUw: U, implemented: true });
  added.research.push({ id: 'R1C', name: 'Added branch', description: 'An applied branch added after release.', requires: ['R1'], parentId: 'R1',
    feeCents: 50_000, role: 'research', staffWeeks: 1, workCUw: U, implemented: false });
  assert.deepEqual(validateContent(added), []);
  const state = step(createInitialState(added), added);
  assert.deepEqual(validateState(state, added), []);

  const program = (change: Partial<GameContent['research'][number]>) => (content: GameContent) => {
    content.research.push({ id: 'X1', name: 'Added program', description: 'A program added after release.', requires: ['R1'], feeCents: 100_000,
      role: 'research', staffWeeks: 1, workCUw: U, implemented: true, ...change });
  };
  for (const [expected, change] of [
    ['research[', program({ id: 'R1' })], // duplicate id
    ['research[', program({ id: 'bad id' })],
    ['research.X1.requires', program({ requires: ['R404'] })],
    ['research.X1.requires', program({ requires: ['X1'] })],
    ['research.X1.parentId', program({ parentId: 'R1A', requires: ['R1A'] })], // a branch hangs off a top-level program
    ['research.X1.requires', program({ parentId: 'R1', requires: [] })],
    ['research[', program({ implemented: 'yes' as unknown as boolean })],
    ['research[', program({ feeCents: 0 })],
  ] as [string, (content: GameContent) => void][]) {
    assert.ok(errors(change).some(error => error.startsWith(expected)), `Expected a readable error for ${expected}: ${errors(change).join(' | ')}`);
  }
  const cycle = errors(content => { program({ requires: ['R1', 'X2'] })(content); program({ id: 'X2', requires: ['X1'] })(content); });
  assert.ok(cycle.some(error => /dependency cycle/.test(error)));
  // A program the engine names is still required, in its place.
  assert.ok(errors(content => { content.research = content.research.filter(item => item.id !== 'R16'); }).some(error => error.startsWith('research.core: missing R16')));
  assert.ok(errors(content => { content.research.find(item => item.id === 'R1A')!.parentId = 'R2'; content.research.find(item => item.id === 'R1A')!.requires.push('R2'); })
    .some(error => error.startsWith('research.R1A.parentId')));
});

test('content accepts another rack size and a facility with another number of stages', () => {
  const content = copy();
  content.infrastructure.rackCU = 4 * U;
  content.infrastructure.stages = content.infrastructure.stages.slice(0, 2).map((stage, index) => ({ ...stage, id: 'phase-' + (index + 1) }));
  content.infrastructure.stages.push({ ...content.infrastructure.stages[1], id: 'handover', name: 'Handover' });
  assert.equal(content.infrastructure.stages.length, 3);
  assert.deepEqual(validateContent(content), []);
  const state = step(createInitialState(content), content);
  assert.deepEqual(validateState(state, content), []);
  // Still bounded and consistent.
  assert.ok(errors(next => { next.infrastructure.rackCU = 0; }).some(error => error.startsWith('infrastructure.rackCU')));
  assert.ok(errors(next => { next.infrastructure.rackCU = 3 * U; }).some(error => error.startsWith('infrastructure.siteSlotsCU')), 'site slots hold whole racks');
  assert.ok(errors(next => { next.infrastructure.stages.push({ ...next.infrastructure.stages[0] }); }).some(error => error.startsWith('infrastructure.stages[6].id')));
});

test('content accepts an added role, hardware kind, roadmap wave and clock speed while keeping what the engine names', () => {
  const content = copy();
  content.staff.push({ ...content.staff[0], id: 'policy' as GameContent['staff'][number]['id'], name: 'Policy', recruitmentCents: content.staff[0].weeklyCents * 3, availableOnResearchEntry: 'R7' });
  content.hardware.push({ ...content.hardware[0], id: 'inference-lite', name: 'Inference lite' });
  content.roadmap.at(-1)!.status = 'complete';
  content.roadmap.push({ ...content.roadmap.at(-1)!, wave: content.roadmap.length, status: 'current', title: 'Next wave' });
  content.clock = { ...content.clock, speeds: [1, 2, 5, 10] };
  assert.deepEqual(validateContent(content), []);
  assert.ok(errors(next => { next.staff = next.staff.filter(role => role.id !== 'hardware'); }).some(error => error.startsWith('staff: missing hardware')));
  assert.ok(errors(next => { next.hardware = next.hardware.filter(item => item.id !== 'general'); }).some(error => error.startsWith('hardware: missing general')));
  assert.ok(errors(next => { next.staff[0].availableOnResearchEntry = 'R404'; }).some(error => /availableOnResearchEntry/.test(error)));
  assert.ok(errors(next => { next.staff[0].recruitmentCents = next.staff[0].weeklyCents - 1; }).some(error => error.startsWith('staff[0].recruitmentCents')));
  assert.ok(errors(next => { next.roadmap.pop(); }).some(error => error.startsWith('roadmap[')), 'the last wave is the current one');
  assert.ok(errors(next => { next.roadmap[3].wave = 4; }).some(error => /roadmap/.test(error)));
  assert.ok(errors(next => { next.clock = { ...next.clock, speeds: [2, 1] }; }).some(error => error.startsWith('clock.speeds')));
});

test('command kinds come from one table that every kind and every owner module must match, and shapes fail closed', () => {
  assert.equal(new Set(COMMAND_KINDS).size, COMMAND_KINDS.length);
  const owned = createDefaultModules(CONTENT).flatMap(module => module.commandKinds ?? []);
  assert.equal(new Set(owned).size, owned.length, 'each kind has one owner');
  // The engine applies these groups by applying their member commands.
  const engineApplied = ['apply_studio_plan', 'queue_model_evaluations'];
  assert.deepEqual([...owned, ...engineApplied].sort(), [...COMMAND_KINDS].sort(), 'every listed kind has an owner and every owned kind is listed');

  // A new kind that is not in the table is refused everywhere.
  const satellite = { kind: 'launch_satellite' } as unknown as CommandPayload;
  assert.throws(() => assertCommandShape(satellite), /Unknown command/);
  const state = createInitialState();
  assert.equal(previewCommand(state, satellite).reason?.code, 'INVALID_COMMAND');
  const queued = structuredClone(state);
  queued.queuedCommands.push({ id: 'satellite', companyId: state.playerCompanyId, issuedForWeek: state.week + 1, payload: satellite });
  assert.ok(validateState(queued).length > 0, 'a saved queue cannot hold an unknown kind');
  // A module that claims a kind with no shape check is refused, so a kind cannot be half-registered.
  const modules: DomainModule[] = [...createDefaultModules(CONTENT), { id: 'satellites', owns: [], handlers: {}, commandKinds: ['launch_satellite' as CommandPayload['kind']] }];
  const result = advanceWeek(state, CONTENT, modules);
  assert.equal(result.accepted, false);
  assert.match(result.reason?.message ?? '', /no command shape check/);
  // A kind listed without a shape check is refused rather than passed unchecked.
  const kinds = COMMAND_KINDS as CommandPayload['kind'][];
  kinds.push('launch_satellite' as CommandPayload['kind']);
  try { assert.throws(() => assertCommandShape(satellite), /Unknown command: launch_satellite/); } finally { kinds.pop(); }
});
