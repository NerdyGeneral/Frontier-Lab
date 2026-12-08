import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { CONTENT } from '../src/content/catalog';
import type { CommandPayload, GameState } from '../src/contracts/types';
import { canonicalStateHash } from '../src/core/canonical';
import { DEFAULT_DECISION_CLOCK_POLICY, nextDecisionStop } from '../src/core/decision-clock';
import { advanceWeek, createInitialState, previewCommand, submitCommand } from '../src/core/engine';
import { deserializeState, serializeState } from '../src/core/snapshot';
import { WORLD_DECISION_RULES } from '../src/core/world-decision-rules';
import { selectWorldResults } from '../src/core/world-results';
import { emptyIndustryCompany } from '../src/modules/industry-state';
import { withoutAlpha16Fields } from './fixtures/alpha16-fields';

function load(file: string) {
  const directory = typeof __dirname === 'string' ? join(__dirname, 'fixtures') : join(process.cwd(), 'tests', 'fixtures');
  const loaded = deserializeState(readFileSync(join(directory, file), 'utf8'));
  assert.ok(loaded.ok, loaded.ok ? undefined : loaded.error);
  return loaded.state;
}

// Compare fields that existed in the published alpha.13.3 game.
function previousGameHash(state: GameState) {
  const { contentVersion: _content, buildVersion: _build, slices, ...game } = withoutAlpha16Fields(state);
  const { world: _world, compute, models, ...previousSlices } = slices;
  const { modelServingCosts: _costs, ...previousCompute } = compute;
  const { housekeeping: _housekeeping, autoEvaluations: _autoEvaluations, ...previousModels } = models;
  return canonicalStateHash({ ...game, slices: { ...previousSlices, compute: previousCompute, models: previousModels } });
}

function step(state: GameState) {
  const tick = advanceWeek(state, CONTENT, undefined, { recover: false });
  assert.ok(tick.accepted, tick.reason?.message);
  assert.equal(tick.recovered, undefined, tick.recovered?.cause.message);
  return tick.state;
}

test('legacy queued preparation and paid training settle without opening or advancing World', () => {
  const before = load('alpha13-dataset-archival.json');
  assert.equal(before.week, 14);
  assert.equal(previousGameHash(before), '598237a6');
  assert.equal(before.slices.world.unlockedWeek, null);
  assert.deepEqual(before.slices.world.history, []);
  assert.deepEqual(before.slices.world.governance.certificates, {});
  assert.deepEqual(before.slices.world.governance.tenders, {});
  const action = { kind: 'set_defender_limit', limitCU: 4 } as const;
  const submission = submitCommand(before, action);
  assert.equal(submission.accepted, false);
  assert.match(submission.reason?.message ?? '', /Act (III|IV)/i);
  assert.deepEqual(submission.state, before);

  const next = step(before);
  assert.equal(previousGameHash(next), '761d1997');
  assert.deepEqual(next.slices.world, before.slices.world);
  assert.equal(next.commandReceipts['archive-alpha13-command-9']?.status, 'accepted');
  assert.equal(next.slices.models.trainingRuns['training-archive-alpha13-command-7'].status, 'running');
  const roundtrip = deserializeState(serializeState(next, CONTENT, { compress: true }));
  assert.ok(roundtrip.ok, roundtrip.ok ? undefined : roundtrip.error);
  assert.deepEqual(roundtrip.state, next);
});

test('the genuine Act III completion opens World on the next ordinary tick and does not grant an audit or certificate', () => {
  const before = load('act-iii-complete.json');
  const company = before.playerCompanyId;
  const modelId = 'model-expansion11-budget-command-271';
  const reportId = 'report-evaluation-expansion11-budget-command-275';
  assert.equal(before.week, 429);
  assert.equal(previousGameHash(before), 'df77131c');
  assert.equal(before.slices.industry.companies[company].actIIICompletedWeek, 429);
  assert.equal(before.slices.world.unlockedWeek, null);

  const certify: CommandPayload = { kind: 'certify_model', jurisdictionId: 'atlantic', modelId };
  const locked = previewCommand(before, certify);
  assert.equal(locked.accepted, false);
  assert.match(locked.reason?.message ?? '', /Act (III|IV)/i);

  const after = step(before);
  assert.equal(after.week, 430);
  assert.equal(after.slices.world.unlockedWeek, 430);
  assert.equal(after.slices.world.containment.nextCrisisWeek, 438);
  assert.equal(nextDecisionStop(before, after, DEFAULT_DECISION_CLOCK_POLICY, before.week, CONTENT, WORLD_DECISION_RULES)?.target, '#world-map');
  assert.equal(after.slices.industry.companies[company].actIIICompletedWeek, 429);
  assert.deepEqual(after.slices.models.versions[modelId], before.slices.models.versions[modelId]);
  assert.ok(before.slices.models.reports[reportId]);
  assert.deepEqual(after.slices.models.reports[reportId], before.slices.models.reports[reportId]);
  assert.deepEqual(after.slices.world.governance.certificates, {});
  const unaudited = previewCommand(after, certify);
  assert.equal(unaudited.accepted, false);
  assert.match(unaudited.reason?.message ?? '', /Character audit/i);
});

test('a current save cannot import out-of-bounds integrity records even with an updated checksum', () => {
  const predecessor = load('alpha13-dataset-archival.json');
  const forged = structuredClone(predecessor);
  forged.slices.world.containment.corruptionBps[CONTENT.seedModel.id] = 10_001;
  const text = JSON.stringify({ format: 'frontier-lab', schemaVersion: forged.schemaVersion,
    contentVersion: forged.contentVersion, checksum: canonicalStateHash(forged), state: forged });
  const result = deserializeState(text);
  assert.equal(result.ok, false);
  if (!result.ok) assert.match(result.error, /containment records/i);
  assert.deepEqual(predecessor.slices.world.containment.corruptionBps, {});
});

test('a paid rival report takes an ordinary week to arrive and retains its exact Results route after reload', () => {
  let state = createInitialState();
  const owner = state.playerCompanyId;
  // Exercise intelligence with operating rivals. The late legacy fixture has only withdrawn rivals.
  state.slices.industry.companies[owner] = { ...emptyIndustryCompany(owner), actIIICompletedWeek: state.week };
  const target = Object.keys(state.slices.markets.rivals).find(id => !state.slices.markets.rivals[id].withdrawn);
  assert.ok(target);
  const action = { kind: 'commission_intelligence_report', topic: 'governance', targetCompanyId: target } as const;
  assert.equal(previewCommand(state, action).accepted, false);
  for (let index = 0; index < 4; index++) state = step(state);
  const preview = previewCommand(state, action);
  assert.ok(preview.accepted, preview.reason?.message);
  assert.equal(preview.upfrontCostCents, 100_000);
  const submission = submitCommand(state, action, CONTENT, 'governance-intel-proof');
  assert.ok(submission.accepted, submission.reason?.message);
  const commissioned = step(submission.state);
  const report = Object.values(commissioned.slices.world.intelligence.reports).find(row => row.companyId === owner);
  assert.ok(report);
  assert.equal(report.pointsSpent, 4);
  assert.equal(report.payload, null);
  assert.equal(report.deliveredWeek, null);
  const feeId = `world-intel:${report.id}:fee`;
  assert.equal(commissioned.slices.company.postedFacts[feeId], true);
  const fees = commissioned.slices.company.ledger.filter(entry => entry.id === feeId);
  assert.equal(fees.length, 1);
  assert.equal(fees[0].companyId, owner);
  assert.equal(fees[0].kind, 'expense');
  assert.equal(fees[0].amountCents, preview.upfrontCostCents);
  assert.equal(fees[0].paidCents, preview.upfrontCostCents);
  assert.equal(fees[0].unpaidCents, 0);
  assert.equal(report.feePaidCents, fees[0].paidCents);
  const next = step(commissioned);
  const loaded = deserializeState(serializeState(next, CONTENT, { compress: true }));
  assert.ok(loaded.ok, loaded.ok ? undefined : loaded.error);
  assert.deepEqual(loaded.state, next);
  const delivered = loaded.state.slices.world.intelligence.reports[report.id];
  assert.equal(delivered.deliveredWeek, commissioned.week + 1);
  assert.equal(delivered.payload?.topic, 'governance');
  const results = selectWorldResults(loaded.state, (...parts) => parts.join(':'));
  assert.deepEqual(results.find(row => row.sourceId === delivered.id)?.action?.target, {
    kind: 'intent', intent: { kind: 'world-intelligence', reportId: delivered.id },
  });
});
