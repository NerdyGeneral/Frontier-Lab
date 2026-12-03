import test from 'node:test';
import assert from 'node:assert/strict';
import { CONTENT } from '../src/content/catalog';
import { MARKET_OPPORTUNITIES, MARKET_OPPORTUNITY_RULES } from '../src/content/market-dynamics';
import type { GameContent, GameState, ModuleContext } from '../src/contracts/types';
import { createInitialState, advanceWeek, submitCommand, validateState } from '../src/core/engine';
import { deserializeState, serializeState } from '../src/core/snapshot';
import { getMarketOpportunityView, marketOpportunityAt } from '../src/modules/market-opportunities';
import { createRivalCampaign, planRivals, rivalOperatingBudget } from '../src/modules/rivals';
import { rivalTacticFor } from '../src/modules/rival-tactics';
import { createDefaultModules } from '../src/core/foundation-modules';

const start = (seed: string) => createInitialState({ ...CONTENT, opening: { ...CONTENT.opening, seed } });
function step(state: GameState, content: GameContent = CONTENT) { const result = advanceWeek(state, content); assert.ok(result.accepted, result.reason?.message); return result.state; }
function reload(state: GameState, content: GameContent = CONTENT) { const result = deserializeState(serializeState(state, content), content); assert.ok(result.ok, result.ok ? undefined : result.error); return result.state; }
const context = (state: GameState): ModuleContext => ({ week: state.week, phase: 'plan', content: CONTENT, facts: [],
  resources: { requests: [], staffGrants: [], computeGrants: [] }, random: { draw: () => { throw new Error('Campaign choices must not consume random outcome streams.'); } } });

test('new seeded schedules vary, keep every market in each cycle and expose only the announced six-week notice', () => {
  const sequences = new Set<string>();
  for (let index = 0; index < 10; index++) {
    const state = start('market-cycle-' + index), before = structuredClone(state);
    assert.equal(state.slices.markets.opportunityCalendar!.sequenceVersion, 2);
    const windows = Array.from({ length: 12 }, (_, n) => marketOpportunityAt(state, n)!);
    sequences.add(windows.map(window => window.id).join(','));
    for (let cycle = 0; cycle < 3; cycle++) assert.deepEqual(windows.slice(cycle * 4, cycle * 4 + 4).map(window => window.id).sort(), MARKET_OPPORTUNITIES.map(item => item.id).sort());
    for (const window of windows) {
      assert.equal(window.startsWeek - window.announcedWeek, MARKET_OPPORTUNITY_RULES.noticeWeeks);
      assert.equal(window.endsWeek - window.startsWeek + 1, MARKET_OPPORTUNITY_RULES.activeWeeks);
      assert.equal(getMarketOpportunityView(state, window.announcedWeek).upcoming?.instanceId, window.instanceId);
      if (window.announcedWeek > 0) assert.notEqual(getMarketOpportunityView(state, window.announcedWeek - 1).upcoming?.instanceId, window.instanceId);
    }
    assert.deepEqual(state, before, 'Reading the schedule must not mutate any random stream or state.');
    const restored = reload(state);
    assert.deepEqual(windows, Array.from({ length: 12 }, (_, n) => marketOpportunityAt(restored, n)!));
  }
  assert.ok(sequences.size > 3, 'Campaign seeds must produce materially different future sequences.');
});

test('new rival tactics remain ordinary affordable proposals and their frozen choices cannot be forged', () => {
  const seen = new Set<string>(), owners = createDefaultModules(CONTENT);
  for (let i = 0; i < 8; i++) {
    const state = start('tactic-admission-' + i); state.week = 8;
    const before = structuredClone(state), result = planRivals(state, context(state));
    for (const rival of Object.values(result.updates!.markets!.rivals)) seen.add(rival.campaign!.tactics!.focus);
    for (const proposal of result.commands ?? []) {
      const owner = owners.find(module => module.commandKinds?.includes(proposal.payload.kind))!;
      const command = { id: 'tactic-budget', companyId: proposal.companyId, issuedForWeek: 9, payload: proposal.payload };
      assert.equal(owner.validateCommand!(state, command, CONTENT), undefined);
      const quote = owner.quoteCommand!(state, command, CONTENT), budget = rivalOperatingBudget(state, proposal.companyId, CONTENT);
      assert.ok(quote.upfrontCostCents + Math.max(0, quote.weeklyCostDeltaCents) * 8 <= budget.budget);
    }
    assert.deepEqual(state, before);
  }
  assert.deepEqual([...seen].sort(), ['efficiency', 'reach', 'reliability']);
  const valid = step(start('tactic-proof'));
  for (const mutate of [
    (state: GameState) => { (state.slices.markets.opportunityCalendar as { sequenceVersion: number }).sequenceVersion = 3; },
    // The tactic chosen at the campaign's start is history; it must still be an authored tactic.
    (state: GameState) => { (state.slices.markets.rivals['rival-swift'].campaign!.tactics as { focus: string }).focus = 'bribery'; },
    (state: GameState) => { state.slices.markets.rivals['rival-swift'].campaign!.priceTargetCents = 1; },
  ]) { const forged = structuredClone(valid); mutate(forged); assert.ok(validateState(forged).length); }
});

