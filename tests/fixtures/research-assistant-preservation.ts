import assert from 'node:assert/strict';
import type { DomainModule, GameState } from '../../src/contracts/types';

/** Keep new public incident draws outside comparisons with pre-Expansion settlement. */
export function withoutExpansionIncidentDraws(modules: readonly DomainModule[]): readonly DomainModule[] {
  return modules.map(module => module.id === 'fleet' ? { ...module, handlers: { ...module.handlers, resolve: () => ({}) } } : module);
}

/** These archived Studio fixtures had no assistant or pending configuration to migrate. */
export function researchWithoutEmptyLegacyAssistants(original: GameState, migrated: GameState): GameState['slices']['research'] {
  const { assistantsByCompany, ...research } = original.slices.research as GameState['slices']['research'] & { assistantsByCompany?: unknown };
  assert.deepEqual(assistantsByCompany, {});
  assert.equal(Object.hasOwn(migrated.slices.research, 'assistantsByCompany'), false);
  assert.deepEqual(migrated.slices.research.legacyAssistants, {});
  assert.deepEqual(migrated.slices.research.legacyAssistantCommands, {});
  assert.equal(Object.values(migrated.slices.fleet.assignments).some(slot => slot.slotId === 'research-assistant'), false);
  return research;
}
