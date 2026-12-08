import assert from 'node:assert/strict';
import { CONTENT } from '../../src/content/catalog';
import type { DomainModule, GameState } from '../../src/contracts/types';
import { advanceWeek } from '../../src/core/engine';

/** Keep new public incident draws outside comparisons with pre-Expansion settlement. */
export function withoutExpansionIncidentDraws(modules: readonly DomainModule[]): readonly DomainModule[] {
  return modules.map(module => module.id === 'fleet' ? { ...module, handlers: { ...module.handlers, resolve: () => ({}) } } : module);
}

/** Keep Expansion 1.3 Industry activation outside comparisons with pre-Expansion settlement. A lab that reaches
 * Industry pays the electricity share of owned GPU work on a separate energy bill from then on; these old saves
 * reach it by elapsed weeks right after they load. `assertOnlyOwnedElectricityBillingDiffers` covers that change. */
export function withoutExpansionIndustryActivation(modules: readonly DomainModule[]): readonly DomainModule[] {
  return modules.map(module => module.id !== 'industry' || !module.handlers.market ? module : { ...module, handlers: { ...module.handlers,
    market(state: Readonly<GameState>, context: Parameters<NonNullable<DomainModule['handlers']['market']>>[1]) {
      const result = module.handlers.market!(state, context), industry = result.updates?.industry;
      if (!industry) return result;
      const companies = Object.fromEntries(Object.entries(industry.companies).filter(([id]) => Object.hasOwn(state.slices.industry.companies, id)));
      return { ...result, updates: { ...result.updates, industry: { ...industry, companies } } };
    } } });
}

const OWNED_ELECTRICITY_SOURCES = new Set(['owned-gpu-work', 'industry-energy']);

/** Plays the same weeks with and without Industry activation. Every ledger entry except owned GPU work and its
 * electricity must be identical, and the cash difference must equal the difference in those two bills. */
export function assertOnlyOwnedElectricityBillingDiffers(start: GameState, historicalModules: readonly DomainModule[], currentModules: readonly DomainModule[], weeks: number): void {
  let historical = start, current = start, cashGap = 0;
  const owner = start.playerCompanyId, seen = new Set(start.slices.company.ledger.map(entry => entry.id));
  let electricityChange = 0, electricityWeeks = 0;
  for (let index = 0; index < weeks; index++) {
    const before = historical.week;
    for (const [label, modules] of [['historical', historicalModules], ['current', currentModules]] as const) {
      const tick = advanceWeek(label === 'historical' ? historical : current, CONTENT, modules, { recover: false });
      assert.ok(tick.accepted, tick.reason?.message);
      if (label === 'historical') historical = tick.state; else current = tick.state;
    }
    const fresh = (state: GameState) => state.slices.company.ledger.filter(entry => entry.companyId === owner && !seen.has(entry.id));
    const ordinary = (state: GameState) => fresh(state).filter(entry => !OWNED_ELECTRICITY_SOURCES.has(entry.sourceId))
      .map(entry => ({ ...entry })).sort((a, b) => a.id.localeCompare(b.id));
    const electricity = (state: GameState) => fresh(state).filter(entry => OWNED_ELECTRICITY_SOURCES.has(entry.sourceId))
      .reduce((sum, entry) => sum + (entry.kind === 'expense' ? entry.amountCents : -entry.amountCents), 0);
    assert.deepEqual(ordinary(current), ordinary(historical), `Week ${before}: only owned GPU work and its electricity may change.`);
    const change = electricity(current) - electricity(historical);
    if (change) electricityWeeks++;
    electricityChange += change;
    for (const entry of [...fresh(historical), ...fresh(current)]) seen.add(entry.id);
    cashGap = historical.slices.company.companies[owner].cashCents - current.slices.company.companies[owner].cashCents;
    assert.equal(cashGap, electricityChange, `Week ${before}: the cash difference is the electricity billing difference.`);
    assert.equal(current.slices.company.companies[owner].arrearsCents, historical.slices.company.companies[owner].arrearsCents);
  }
  assert.ok(electricityWeeks > 0, 'The upgraded lab reaches Industry and pays owned electricity separately.');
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
