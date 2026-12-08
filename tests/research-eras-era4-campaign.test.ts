import assert from 'node:assert/strict';
import test from 'node:test';
import { ERA_TECHNOLOGIES } from '../src/content/research-eras';
import { canonicalStateHash } from '../src/core/canonical';
import { validateState } from '../src/core/engine';
import { deserializeState, serializeState } from '../src/core/snapshot';
import { openResearchEra, researchHardwareTier } from '../src/modules/research-gates';
import { playEraFourCampaign } from './fixtures/expansion12-campaign';

test('the garage campaign continues through era 3 research, hardware tier H3 and an era-3-sized model to open era 4', context => {
  const oldStrict = process.env.FRONTIER_ENGINE_STRICT;
  process.env.FRONTIER_ENGINE_STRICT = '0';
  try {
    const validated: number[] = [];
    const { lab, eraOpenedWeek, era4Week, era3ReportId } = playEraFourCampaign((stage, run) => {
      context.diagnostic(`Week ${run.week}, ${stage}, cash ${run.cash}`);
      assert.deepEqual(validateState(run.state), [], `Valid at ${stage}.`);
      validated.push(run.week);
    });
    const { state } = lab, owner = state.playerCompanyId;
    assert.equal(openResearchEra(state, owner), 4);
    assert.equal(researchHardwareTier(state, owner)?.tier, 'H3');
    assert.ok(state.slices.models.reports[era3ReportId].frontier!.averageBps >= 5500);
    assert.ok(lab.minimumCashCents > 0, 'The run stayed solvent.');
    assert.equal(lab.company.arrearsCents, 0);
    // Era spending against what the company earned over the same weeks.
    const fees = [2, 3].map(era => ERA_TECHNOLOGIES.filter(row => row.era === era && lab.research.includes(row.id)).reduce((sum, row) => sum + row.feeCents, 0));
    const revenue = state.slices.company.ledger.filter(row => row.companyId === owner && row.category === 'revenue' && row.kind === 'receipt').reduce((sum, row) => sum + row.amountCents, 0);
    context.diagnostic(JSON.stringify({ eraOpenedWeek, era4Week, era2FeesCents: fees[0], era3FeesCents: fees[1], revenueCents: revenue, cashCents: lab.cash, validated: validated.length }));
    assert.ok(fees[0] + fees[1] < revenue);
    assert.deepEqual(validateState(state), []);
    const loaded = deserializeState(serializeState(state));
    assert.ok(loaded.ok, loaded.ok ? undefined : loaded.error);
    assert.equal(canonicalStateHash(loaded.state), canonicalStateHash(state));
  } finally {
    if (oldStrict === undefined) delete process.env.FRONTIER_ENGINE_STRICT;
    else process.env.FRONTIER_ENGINE_STRICT = oldStrict;
  }
});
