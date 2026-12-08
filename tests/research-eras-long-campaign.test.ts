import assert from 'node:assert/strict';
import test from 'node:test';
import { canonicalStateHash } from '../src/core/canonical';
import { validateState } from '../src/core/engine';
import { deserializeState, MAX_DECODED_SNAPSHOT_BYTES, MAX_SNAPSHOT_BYTES, serializeState } from '../src/core/snapshot';
import { openResearchEra, researchHardwareTier } from '../src/modules/research-gates';
import { playResearchEraCampaign } from './fixtures/expansion12-campaign';

test('a paid garage campaign opens Era 3 by Week 400 and its operations survive a Week 600 save', context => {
  const oldStrict = process.env.FRONTIER_ENGINE_STRICT;
  process.env.FRONTIER_ENGINE_STRICT = '0';
  try {
    const { lab, eraOpenedWeek, modelId, reportId, trialId, licenceId } = playResearchEraCampaign((stage, run) =>
      context.diagnostic(`Week ${run.week}, ${stage}`));
    assert.ok(eraOpenedWeek <= 400, `Era 3 opened in Week ${eraOpenedWeek}.`);
    assert.ok(lab.week < 600);
    lab.step(600 - lab.week);
    const { state } = lab, owner = state.playerCompanyId;
    assert.equal(openResearchEra(state, owner), 3);
    assert.equal(researchHardwareTier(state, owner)?.tier, 'H2');
    assert.equal(state.slices.models.reports[reportId].modelId, modelId);
    const trial = state.slices.research.technologyTrials[trialId];
    assert.ok(trial.result?.accepted);
    assert.ok(Object.values(state.slices.research.projects).some(project => project.technologyTrialId === trialId && project.status === 'complete'));
    // Rule change (alpha.16): a licence exists only when a rival could use the technology.
    const patentId = `patent:${owner}:verify2`;
    assert.ok(state.slices.research.patents[patentId]);
    if (licenceId) {
      const licence = state.slices.research.patentLicences[licenceId];
      assert.equal(licence.researchId, 'verify2');
      assert.ok(licence.earnedCents > 0);
      assert.equal(licence.patentId, patentId);
    }
    assert.ok(lab.minimumCashCents > 0, 'The garage run remained solvent while funding the research.');
    assert.equal(lab.company.arrearsCents, 0);
    assert.deepEqual(validateState(state), []);
    const save = serializeState(state), size = Buffer.byteLength(save);
    assert.ok(size <= MAX_SNAPSHOT_BYTES);
    assert.ok(Buffer.byteLength(JSON.stringify(state)) <= MAX_DECODED_SNAPSHOT_BYTES);
    const loaded = deserializeState(save);
    assert.ok(loaded.ok, loaded.ok ? undefined : loaded.error);
    assert.equal(canonicalStateHash(loaded.state), canonicalStateHash(state));
    const lastTicks = lab.cpuTickMs.slice(-60);
    const cpuMs = lastTicks.reduce((sum, elapsed) => sum + elapsed, 0) / lastTicks.length;
    context.diagnostic(JSON.stringify({ week600Bytes: size, last60MeanCpuMs: cpuMs, cashCents: lab.cash, eraOpenedWeek }));
  } finally {
    if (oldStrict === undefined) delete process.env.FRONTIER_ENGINE_STRICT;
    else process.env.FRONTIER_ENGINE_STRICT = oldStrict;
  }
});
