import test from 'node:test';
import assert from 'node:assert/strict';
import { CONTENT } from '../src/content/catalog';
import type { DomainModule, DomainResult, GameCommand, GameState } from '../src/contracts/types';
import { advanceWeek, submitCommand, validateState, withdrawQueuedCommand } from '../src/core/engine';
import { createDefaultModules } from '../src/core/foundation-modules';
import { canonicalStateHash } from '../src/core/canonical';
import { reservedCash } from '../src/core/selectors';
import { createPlayerOnlyState } from './fixtures/player-only';

type Sabotage = (result: DomainResult, command: GameCommand, state: Readonly<GameState>) => DomainResult;
/** The real modules, except that renaming the company to `Poison` goes wrong in a chosen way. */
function modulesWith(sabotage: Sabotage): DomainModule[] {
  return createDefaultModules(CONTENT).map(module => module.commandKinds?.includes('rename_company') ? { ...module,
    applyCommand: (state, command, content) => {
      const result = module.applyCommand!(state, command, content);
      return command.payload.kind === 'rename_company' && command.payload.name === 'Poison' ? sabotage(result, command, state) : result;
    } } : module);
}
function queue(state: GameState, payload: Parameters<typeof submitCommand>[1], id: string): GameState {
  const result = submitCommand(state, payload, CONTENT, id);
  assert.ok(result.accepted, result.reason?.message);
  return result.state;
}
const player = (state: GameState) => state.slices.company.companies[state.playerCompanyId];
const starter = CONTENT.starterData.id;

test('a queued command that throws is cancelled with a receipt and the week still finishes', () => {
  let state = queue(createPlayerOnlyState(), { kind: 'rename_company', name: 'Poison' }, 'poison');
  state = queue(state, { kind: 'prepare_data', packetId: starter }, 'healthy');
  const modules = modulesWith(() => { throw new Error('This command exploded while applying.'); });
  const tick = advanceWeek(state, CONTENT, modules);
  assert.ok(tick.accepted, tick.reason?.message);
  assert.equal(tick.recovered, undefined, 'isolating one command is not a recovery pass');
  const next = tick.state;
  assert.equal(next.week, state.week + 1);
  assert.equal(next.commandReceipts.poison.status, 'rejected');
  assert.equal(next.commandReceipts.poison.reason?.code, 'COMMAND_FAILED');
  assert.match(next.commandReceipts.poison.reason!.message, /could not be applied.*This command exploded/);
  assert.equal(next.commandReceipts.healthy.status, 'accepted');
  assert.notEqual(player(next).name, 'Poison');
  assert.equal(next.queuedCommands.length, 0);
  assert.ok(next.journal.some(entry => /could not be applied and was cancelled \(rename company\)/.test(entry.message)));
  assert.deepEqual(validateState(next, CONTENT), []);
});

test('a command that fails halfway leaves no partial change behind', () => {
  const start = queue(createPlayerOnlyState(), { kind: 'rename_company', name: 'Poison' }, 'poison');
  // The rename itself is applied to the candidate first; the forged charge then fails.
  const modules = modulesWith((result, command, state) => ({ ...result, facts: [...(result.facts ?? []),
    { id: 'forged', sourceId: command.id, companyId: command.companyId, week: state.week + 1, kind: 'receipt', category: 'revenue', amountCents: -5, description: 'Forged' } as never] }));
  const clean = advanceWeek(createPlayerOnlyState(), CONTENT);
  const tick = advanceWeek(start, CONTENT, modules);
  assert.ok(tick.accepted && clean.accepted, tick.reason?.message);
  assert.equal(tick.state.commandReceipts.poison.reason?.code, 'COMMAND_FAILED');
  assert.match(tick.state.commandReceipts.poison.reason!.message, /An economic fact is invalid/, 'the failure must come after the rename was applied to the candidate');
  assert.equal(player(tick.state).name, player(clean.state).name, 'the rename must not survive the failed command');
  assert.equal(player(tick.state).cashCents, player(clean.state).cashCents, 'the failed command must not change cash');
  assert.deepEqual(tick.state.slices.company.ledger, clean.state.slices.company.ledger);
});

test('a week that only fails with the player\'s queued change is recovered by cancelling it', () => {
  let state = queue(createPlayerOnlyState(), { kind: 'rename_company', name: 'Poison' }, 'poison');
  state = queue(state, { kind: 'prepare_data', packetId: starter }, 'collateral');
  // This passes every per-command check but leaves a state the end-of-week validation refuses.
  const modules = modulesWith((result, _command, current) => {
    const company = structuredClone(current.slices.company);
    company.companies[current.playerCompanyId].cashCents = -1;
    return { ...result, updates: { ...result.updates, company } };
  });
  const before = canonicalStateHash(state);
  const strict = advanceWeek(state, CONTENT, modules, { recover: false });
  assert.equal(strict.accepted, false);
  assert.deepEqual(strict.failedIn, { module: 'engine', phase: 'validation' });
  assert.equal(canonicalStateHash(strict.state), before, 'a failed week leaves the lab at the start of the week');

  const recovered = advanceWeek(state, CONTENT, modules, { recover: true });
  assert.ok(recovered.accepted, recovered.reason?.message);
  assert.deepEqual(recovered.recovered?.cancelledCommandIds.sort(), ['collateral', 'poison']);
  assert.equal(recovered.recovered?.cause.code, 'INVARIANT_FAILED');
  for (const id of ['poison', 'collateral']) assert.equal(recovered.state.commandReceipts[id].reason?.code, 'COMMAND_FAILED');
  assert.equal(recovered.state.week, state.week + 1);
  assert.ok(player(recovered.state).cashCents >= 0);
  assert.equal(recovered.state.journal.filter(entry => /so the week could finish/.test(entry.message)).length, 2);
  assert.deepEqual(validateState(recovered.state, CONTENT), []);
});

test('a failure that queued commands did not cause still stops the week and says where', () => {
  const broken: DomainModule = { id: 'fixture-broken', owns: [], handlers: { resolve: () => { throw new Error('This module is broken.'); } } };
  const modules = [...createDefaultModules(CONTENT), broken];
  const idle = advanceWeek(createPlayerOnlyState(), CONTENT, modules, { recover: true });
  assert.equal(idle.accepted, false);
  assert.deepEqual(idle.failedIn, { module: 'fixture-broken', phase: 'resolve' });
  assert.equal(idle.reason?.message, 'This module is broken.');

  const state = queue(createPlayerOnlyState(), { kind: 'prepare_data', packetId: starter }, 'innocent');
  const tick = advanceWeek(state, CONTENT, modules, { recover: true });
  assert.equal(tick.accepted, false, 'cancelling the queue cannot fix a broken module');
  assert.equal(tick.recovered, undefined);
  assert.equal(tick.state, state, 'the innocent queued change is still queued');
  assert.deepEqual(tick.failedIn, { module: 'fixture-broken', phase: 'resolve' });
});

test('a queued change can be withdrawn: it gets a receipt, frees its reserved cash and cannot be replayed', () => {
  const initial = createPlayerOnlyState();
  const state = queue(initial, { kind: 'prepare_data', packetId: starter }, 'prepare');
  assert.ok(reservedCash(state) > 0, 'the fixture needs a command with an upfront fee');
  const withdrawn = withdrawQueuedCommand(state, 'prepare', CONTENT);
  assert.ok(withdrawn.accepted, withdrawn.reason?.message);
  assert.equal(withdrawn.state.queuedCommands.length, 0);
  assert.equal(reservedCash(withdrawn.state), 0);
  assert.deepEqual(withdrawn.state.commandReceipts.prepare, { id: 'prepare', week: state.week, status: 'rejected',
    reason: { code: 'WITHDRAWN', message: 'You withdrew this change before it applied. Nothing was charged for it.' } });
  assert.ok(withdrawn.state.journal.some(entry => entry.message === 'Withdrawn before it applied: prepare data.'));
  assert.equal(withdrawn.state.revision, state.revision + 1);

  assert.equal(withdrawQueuedCommand(withdrawn.state, 'prepare', CONTENT).reason?.code, 'INVALID_COMMAND');
  assert.equal(withdrawQueuedCommand(state, 'never-queued', CONTENT).accepted, false);
  assert.equal(submitCommand(withdrawn.state, { kind: 'prepare_data', packetId: starter }, CONTENT, 'prepare').reason?.code, 'DUPLICATE_COMMAND');

  const idleWeek = advanceWeek(initial, CONTENT), afterWithdraw = advanceWeek(withdrawn.state, CONTENT);
  assert.ok(idleWeek.accepted && afterWithdraw.accepted);
  assert.equal(player(afterWithdraw.state).cashCents, player(idleWeek.state).cashCents, 'a withdrawn change is never charged');
  assert.equal(Object.values(afterWithdraw.state.slices.data.packets).find(packet => packet.id === starter)?.readyUnits ?? 0,
    Object.values(idleWeek.state.slices.data.packets).find(packet => packet.id === starter)?.readyUnits ?? 0);
});
