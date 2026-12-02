import test from 'node:test';
import assert from 'node:assert/strict';
import { assertCampaignBudgets, assertRoundTrip, playBudgetCampaign } from './fixtures/campaign-budget';

// A full 1,000-week scripted campaign from a fresh start, played only through
// player commands (tests/fixtures/campaign-bot.ts). Slow: listed in
// scripts/test-groups.json. The quicker 150-week check is campaign-budget-short.
// Budgets and their targets are named constants in tests/fixtures/campaign-budget.ts.
const WEEKS = 1000;

test('a 1,000-week campaign stays solvent, valid, within its save, record and tick budgets, and round-trips exactly', () => {
  const played = playBudgetCampaign(WEEKS, 50);
  assertCampaignBudgets(played, WEEKS);
  assert.ok(played.run.samples.length >= WEEKS / 50);
  assertRoundTrip(played.run.state);
});
