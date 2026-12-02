import test from 'node:test';
import assert from 'node:assert/strict';
import { CampaignBot } from './fixtures/campaign-bot';
import { assertCampaignBudgets, assertRoundTrip, playBudgetCampaign } from './fixtures/campaign-budget';

// The 150-week variant of campaign-budget: the same budgets over a shorter run,
// plus a determinism check on the bot itself.
const WEEKS = 150;

test('a 150-week campaign stays solvent, valid, within budgets, and round-trips exactly', () => {
  const played = playBudgetCampaign(WEEKS, 25);
  assertCampaignBudgets(played, WEEKS);
  const live = played.run.state.slices.products.offers;
  assert.ok(Object.values(live).some(offer => offer.companyId === played.run.state.playerCompanyId), 'The bot launched a product.');
  assertRoundTrip(played.run.state);
});

test('the campaign bot is deterministic: the same options play the same campaign', () => {
  const a = new CampaignBot({ skipSaveSize: true }).play(40), b = new CampaignBot({ skipSaveSize: true }).play(40);
  assert.deepEqual(a.state, b.state);
  assert.deepEqual(a.systems, b.systems);
});
