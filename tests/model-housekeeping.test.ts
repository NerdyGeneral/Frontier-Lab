import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { CONTENT } from '../src/content/catalog';
import { AUTO_ARCHIVE_RULES, AUTO_EVALUATION_RULES } from '../src/content/model-housekeeping';
import { MODEL_CHALLENGES } from '../src/content/model-challenges';
import { RESOURCE_SCALE as U, type CommandPayload, type GameState } from '../src/contracts/types';
import { advanceWeek, createInitialState, submitCommand, validateState } from '../src/core/engine';
import { deserializeState, serializeState } from '../src/core/snapshot';
import { getStandardEvaluation } from '../src/core/standard-evaluation';
import { getCertificationExams } from '../src/modules/model-challenges';
import { autoArchiveReason, defaultHousekeepingSettings, getModelArchiveStatus, housekeepingSettings, modelsInUse } from '../src/modules/model-housekeeping';
import { compareModels, getFailureGroups, getModelScorecard, getModelTable } from '../src/modules/model-scorecard';
import { getOfferDemandBreakdown, getOfferGrowthLimit, previewModelReplacement, previewOfferOverlap } from '../src/modules/offer-insights';

function load(text: string): GameState {
  const result = deserializeState(text);
  assert.ok(result.ok, result.ok ? undefined : result.error);
  return result.state;
}
function fixture(name: string): GameState {
  const directory = typeof __dirname === 'string' ? join(__dirname, 'fixtures') : join(process.cwd(), 'tests', 'fixtures');
  return load(readFileSync(join(directory, name), 'utf8'));
}
function submit(state: GameState, payload: CommandPayload, id: string) { return submitCommand(state, payload, CONTENT, id); }
function queue(state: GameState, payload: CommandPayload, id: string): GameState {
  const result = submit(state, payload, id);
  assert.ok(result.accepted, result.reason?.message);
  return result.state;
}
function step(state: GameState, weeks = 1): GameState {
  for (let index = 0; index < weeks; index += 1) {
    const tick = advanceWeek(state, CONTENT, undefined, { recover: false });
    assert.ok(tick.accepted, tick.reason?.message);
    state = tick.state;
  }
  return state;
}
const LIVE = 'model-wave15-natural-command-9';

test('the scorecard, failure groups, comparison and model table read stored evidence only', () => {
  const state = fixture('wave16-snapshot.json'), before = serializeState(state);
  const card = getModelScorecard(state, LIVE, CONTENT)!;
  assert.equal(card.modelId, LIVE);
  for (const row of card.rows) {
    if (row.source === 'measured' && row.suiteId) assert.ok(row.reportId && Object.hasOwn(state.slices.models.reports, row.reportId), row.key);
    if (row.source === 'unknown') assert.equal(row.value, null);
  }
  assert.ok(card.rows.some(row => row.key === 'cost:serving-per-1000' && row.source === 'measured'));
  assert.ok(card.gates.length > 0 && card.gates.every(gate => gate.passed === (gate.reason === null)));
  assert.equal(getModelScorecard(state, 'missing-model', CONTENT), null);

  const report = Object.values(state.slices.models.reports).find(row => row.suiteId === 'behavior-cases-1')!;
  const groups = getFailureGroups(state, report.id)!;
  assert.equal(groups.passedCases + groups.failures.reduce((sum, row) => sum + row.count, 0), groups.totalCases);
  assert.equal(groups.outcomes.reduce((sum, row) => sum + row.count, 0), groups.totalCases);
  assert.equal(groups.perDomain.reduce((sum, row) => sum + row.total, 0), groups.totalCases);
  for (let index = 1; index < groups.failures.length; index += 1) assert.ok(groups.failures[index - 1].count >= groups.failures[index].count);

  const ids = [LIVE, 'model-wave11-natural-command-3', 'model-wave7-natural-command-13'];
  const comparison = compareModels(state, ids, CONTENT)!;
  assert.deepEqual(comparison.models.map(row => row.modelId), ids);
  for (const row of comparison.rows) {
    assert.equal(row.values.length, ids.length);
    assert.equal(row.vsFirst[0] === null || row.vsFirst[0] === 0, true);
  }
  assert.equal(compareModels(state, [LIVE], CONTENT), null);
  assert.equal(compareModels(state, [LIVE, LIVE], CONTENT), null);
  assert.equal(compareModels(state, [...ids, 'model-wave15-natural-command-4', 'seed-0'], CONTENT), null);

  const table = getModelTable(state, CONTENT), all = getModelTable(state, CONTENT, { includeCheckpoints: true, includeArchived: true });
  const working = getModelTable(state, CONTENT, { workingOnly: true });
  assert.ok(table.length > 0 && all.length >= table.length && working.length <= table.length);
  assert.ok(table.every(row => all.some(item => item.modelId === row.modelId)));
  assert.ok(getModelTable(state, CONTENT, { companyId: 'missing-company' }).length === 0);
  assert.equal(serializeState(state), before, 'selectors never change the game');
});

test('the standard evaluation lists the next tests as one batch with real costs', () => {
  let state = fixture('wave16-snapshot.json');
  const view = getStandardEvaluation(state, LIVE)!;
  assert.ok(view.suites.every(suite => suite.feeCents === 0 && suite.workCUw > 0));
  const ready = view.suites.filter(suite => suite.status === 'ready');
  assert.ok(ready.length > 0 && view.command);
  assert.equal(view.remaining.workCUw, ready.reduce((sum, suite) => sum + suite.workCUw, 0));
  state = queue(state, view.command!, 'standard-test');
  const after = getStandardEvaluation(state, LIVE)!;
  assert.ok(after.suites.filter(suite => ready.some(row => row.suiteId === suite.suiteId)).every(suite => suite.status === 'queued'));
  assert.equal(after.command, null);
});

test('automatic evaluation waits for idle development time, respects the cap, and leaves room for the lab', () => {
  let state = createInitialState(CONTENT);
  assert.equal(housekeepingSettings(state, state.playerCompanyId).autoEvaluate, AUTO_EVALUATION_RULES.defaultEnabled);
  state = queue(state, { kind: 'set_model_housekeeping', autoEvaluate: true, autoEvaluationWeeklyCapCUw: AUTO_EVALUATION_RULES.defaultWeeklyCapCUw, autoArchive: false }, 'on');
  state = queue(state, { kind: 'prepare_data', packetId: CONTENT.starterData.id }, 'prep');
  state = queue(state, { kind: 'allocate_compute', serving: 0, development: 4 * U, research: 0 }, 'alloc');
  state = step(state, 2);
  state = queue(state, { kind: 'start_training', baseModelId: CONTENT.seedModel.id, packetId: CONTENT.starterData.id }, 'train');
  let modelId = '';
  for (let week = 0; week < 20 && !modelId; week += 1) {
    state = step(state);
    const run = state.slices.models.trainingRuns['training-train'];
    if (run?.status === 'complete') modelId = run.outputModelId;
  }
  assert.ok(modelId, 'training finished');
  const record = state.slices.models.autoEvaluations[modelId];
  assert.ok(record && record.status === 'active' && record.queued.length === 0);
  state = step(state);
  assert.equal(state.slices.models.autoEvaluations[modelId].queued.length, 0, 'nothing runs straight after training finishes');
  assert.match(state.slices.models.autoEvaluations[modelId].lastSkipReason ?? '', /trains/i);

  // A tiny cap: the tests wait with a stated reason.
  const capped = queue(structuredClone(state), { kind: 'set_model_housekeeping', autoEvaluate: true, autoEvaluationWeeklyCapCUw: 1, autoArchive: false }, 'cap');
  const cappedLater = step(capped, 3);
  assert.equal(cappedLater.slices.models.autoEvaluations[modelId].queued.length, 0);
  assert.match(cappedLater.slices.models.autoEvaluations[modelId].lastSkipReason ?? '', /weekly limit/);

  // Default cap: once development time has been idle, the standard tests are queued as one batch.
  let later = state;
  for (let week = 0; week < 6 && !later.slices.models.autoEvaluations[modelId].queued.length; week += 1) later = step(later);
  const queued = later.slices.models.autoEvaluations[modelId].queued;
  assert.ok(queued.length > 0, later.slices.models.autoEvaluations[modelId].lastSkipReason ?? 'queued');
  assert.ok(queued.every(entry => entry.workCUw > 0 && entry.commandId.startsWith('auto-evaluation-')));
  assert.ok(queued.reduce((sum, entry) => sum + entry.workCUw, 0) <= AUTO_EVALUATION_RULES.defaultWeeklyCapCUw);

  // The lab choosing its own tests first makes automatic evaluation stand down.
  const chosen = queue(structuredClone(state), { kind: 'evaluate_model', modelId, suiteId: 'basic-conversation-1' }, 'own-test');
  const chosenLater = step(chosen, 3);
  assert.equal(chosenLater.slices.models.autoEvaluations[modelId].status, 'stopped');
  assert.equal(chosenLater.slices.models.autoEvaluations[modelId].queued.length, 0);
  assert.ok(validateState(later, CONTENT).length === 0 && validateState(chosenLater, CONTENT).length === 0);
});

test('pins and housekeeping settings are validated lab commands', () => {
  let state = fixture('wave16-snapshot.json');
  assert.equal(submit(state, { kind: 'set_model_pinned', modelId: 'missing', pinned: true }, 'bad-pin').accepted, false);
  const rival = Object.values(state.slices.models.versions).find(model => model.companyId !== state.playerCompanyId)!;
  assert.equal(submit(state, { kind: 'set_model_pinned', modelId: rival.id, pinned: true }, 'rival-pin').accepted, false);
  assert.equal(submit(state, { kind: 'set_model_housekeeping', autoEvaluate: true, autoEvaluationWeeklyCapCUw: -1, autoArchive: true }, 'bad-cap').accepted, false);
  state = step(queue(state, { kind: 'set_model_housekeeping', autoEvaluate: false, autoEvaluationWeeklyCapCUw: AUTO_EVALUATION_RULES.defaultWeeklyCapCUw, autoArchive: true }, 'archive-on'));
  const inUse = modelsInUse(state);
  // Turning archiving on archived the eligible versions; restore one and look at it again.
  const candidate = Object.values(state.slices.models.versions).find(model => model.companyId === state.playerCompanyId && model.archived && !inUse.has(model.id) && autoArchiveReason(state, { ...model, archived: undefined }, state.week))!;
  state = queue(state, { kind: 'set_model_archived', modelId: candidate.id, archived: false }, 'first-restore');
  state = queue(state, { kind: 'set_model_pinned', modelId: candidate.id, pinned: true }, 'pin');
  assert.ok(candidate, 'the fixture has an unused superseded or untested version');
  state = step(state);
  assert.ok(housekeepingSettings(state, state.playerCompanyId).pinnedModelIds.includes(candidate.id));
  assert.equal(state.slices.models.versions[candidate.id].archived ?? false, false, 'a pinned version is never archived');
  assert.equal(getModelArchiveStatus(state, candidate.id)!.keptBecause, 'pinned');
  state = queue(state, { kind: 'set_model_pinned', modelId: candidate.id, pinned: false }, 'unpin');
  state = step(state);
  assert.equal(state.slices.models.versions[candidate.id].archived, true);
  assert.ok(state.slices.models.housekeeping[state.playerCompanyId].lastAutoArchive?.modelIds.includes(candidate.id));
  state = queue(state, { kind: 'set_model_archived', modelId: candidate.id, archived: false }, 'restore');
  state = queue(state, { kind: 'set_model_housekeeping', autoEvaluate: false, autoEvaluationWeeklyCapCUw: AUTO_EVALUATION_RULES.defaultWeeklyCapCUw, autoArchive: false }, 'off');
  state = step(state, 2);
  assert.equal(state.slices.models.versions[candidate.id].archived ?? false, false, 'with the setting off nothing is archived again');
  assert.equal(getModelArchiveStatus(state, candidate.id)!.keptBecause, 'setting-off');
});

function stripArchive(state: GameState): string {
  const copy = structuredClone(state);
  for (const model of Object.values(copy.slices.models.versions)) delete model.archived;
  for (const settings of Object.values(copy.slices.models.housekeeping)) { settings.lastAutoArchive = null; settings.autoArchive = true; }
  copy.commandReceipts = {};
  return JSON.stringify(copy);
}

test('twenty-six weeks with automatic archiving on and off differ only in archive flags', () => {
  const start = fixture('wave16-snapshot.json');
  const on = structuredClone(start), off = structuredClone(start);
  // Every company, rivals included, evaluates automatically in both runs; only archiving differs.
  for (const companyId of Object.keys(start.slices.company.companies)) {
    on.slices.models.housekeeping[companyId] = { ...defaultHousekeepingSettings(), autoEvaluate: true, autoArchive: true };
    off.slices.models.housekeeping[companyId] = { ...defaultHousekeepingSettings(), autoEvaluate: true, autoArchive: false };
  }
  // Earlier archive flags are part of the starting point for both runs.
  let a = on, b = off;
  for (let week = 0; week < AUTO_ARCHIVE_RULES.untestedAfterWeeks; week += 1) { a = step(a); b = step(b); }
  const archivedOn = Object.values(a.slices.models.versions).filter(model => model.archived && !start.slices.models.versions[model.id]?.archived);
  assert.ok(archivedOn.length > 0, 'automatic archiving did something to compare');
  assert.equal(Object.values(b.slices.models.versions).filter(model => model.archived && !start.slices.models.versions[model.id]?.archived).length, 0);
  assert.equal(stripArchive(a), stripArchive(b));
  assert.ok(Object.values(a.slices.models.autoEvaluations).some(record => record.companyId !== a.playerCompanyId), 'rivals follow the same automatic evaluation rule');
  assert.ok(Object.values(a.slices.models.versions).some(model => model.archived && model.companyId !== a.playerCompanyId && !start.slices.models.versions[model.id]?.archived), 'rivals follow the same archive rule');
  assert.ok(validateState(a, CONTENT).length === 0 && validateState(b, CONTENT).length === 0);
});

test('older saves gain housekeeping defaults and keep loading', () => {
  for (const name of ['wave9-snapshot.json', 'wave16-snapshot.json']) {
    const state = fixture(name);
    assert.deepEqual(state.slices.models.housekeeping, createInitialState(CONTENT).slices.models.housekeeping, 'an old save gets what a new game has');
    for (const companyId of Object.keys(state.slices.company.companies)) {
      const settings = housekeepingSettings(state, companyId);
      assert.equal(settings.autoEvaluate, AUTO_EVALUATION_RULES.defaultEnabled);
      assert.equal(settings.autoArchive, AUTO_ARCHIVE_RULES.defaultEnabled);
    }
    assert.deepEqual(state.slices.models.autoEvaluations, {});
    assert.equal(load(serializeState(state)).week, state.week);
  }
});

test('a lab started from the interface has housekeeping on; other new states and old saves keep the defaults', () => {
  const plain = createInitialState(CONTENT), started = createInitialState(CONTENT, 'garage', { housekeepingOn: true });
  assert.deepEqual(plain.slices.models.housekeeping, {}, 'callers without the option keep the content defaults');
  assert.equal(housekeepingSettings(plain, plain.playerCompanyId).autoEvaluate, AUTO_EVALUATION_RULES.defaultEnabled);
  assert.deepEqual(Object.keys(started.slices.models.housekeeping), [started.playerCompanyId], 'only the player gets a saved entry');
  const settings = housekeepingSettings(started, started.playerCompanyId);
  assert.equal(settings.autoEvaluate, true);
  assert.equal(settings.autoArchive, true);
  assert.equal(settings.autoEvaluationWeeklyCapCUw, AUTO_EVALUATION_RULES.defaultWeeklyCapCUw);
  assert.deepEqual(settings.pinnedModelIds, []);
  for (const companyId of Object.keys(started.slices.company.companies).filter(id => id !== started.playerCompanyId))
    assert.deepEqual(housekeepingSettings(started, companyId), defaultHousekeepingSettings(), 'rivals use the same defaults as before');
  assert.deepEqual(validateState(started, CONTENT), []);
  assert.deepEqual(load(serializeState(started)).slices.models.housekeeping, started.slices.models.housekeeping, 'the choice is saved');
  // Everything else about the new lab is the same as a plain new state.
  const withoutEntry = structuredClone(started); withoutEntry.slices.models.housekeeping = {};
  assert.equal(serializeState(withoutEntry), serializeState(plain));
  const next = step(started);
  assert.equal(housekeepingSettings(next, next.playerCompanyId).autoArchive, true);
  // Turning them off again is an ordinary lab command.
  const off = step(queue(started, { kind: 'set_model_housekeeping', autoEvaluate: false, autoArchive: false, autoEvaluationWeeklyCapCUw: settings.autoEvaluationWeeklyCapCUw }, 'housekeeping-off'));
  assert.equal(housekeepingSettings(off, off.playerCompanyId).autoEvaluate, false);
  assert.equal(housekeepingSettings(off, off.playerCompanyId).autoArchive, false);
});

test('offer selectors explain demand and preview changes without touching the game', () => {
  const state = fixture('wave16-snapshot.json'), before = serializeState(state);
  const offers = Object.values(state.slices.products.offers).filter(offer => offer.companyId === state.playerCompanyId);
  assert.ok(offers.length > 0);
  for (const offer of offers) {
    const demand = getOfferDemandBreakdown(state, offer.id, CONTENT)!;
    for (const segment of demand.segments) {
      const product = segment.factors.reduce((value, factor) => Math.floor(value * factor.bps / 10_000), 10_000);
      assert.equal(Math.min(8000, Math.max(500, product)), segment.conversionBps, `${segment.segmentId}: factors multiply to the conversion rate`);
      if (!segment.eligible) assert.equal(segment.expectedTrials, 0);
    }
    const growth = getOfferGrowthLimit(state, offer.id, CONTENT)!;
    assert.ok(growth.limits.some(limit => limit.id === growth.nextWeek.binding));
  }
  const preview = previewModelReplacement(state, offers[0].id, LIVE, CONTENT)!;
  assert.deepEqual(preview.paths.map(path => path.kind), ['swap', 'rollout']);
  assert.ok(preview.paths.every(path => path.permitted === (path.reason === null)));
  const overlap = previewOfferOverlap(state, state.playerCompanyId, { productKind: offers[0].kind, modelId: state.slices.products.deployments[offers[0].deploymentId].modelId, priceCents: 1200, allowance: 100 }, CONTENT)!;
  assert.equal(overlap.trialsPerWeek.after - overlap.trialsPerWeek.before, overlap.trialsPerWeek.netNew);
  assert.equal(getOfferGrowthLimit(state, 'missing', CONTENT), null);
  assert.equal(serializeState(state), before);
});

test('certification exams list their stored rewards, unlocks and requirements', () => {
  const state = fixture('wave16-snapshot.json');
  const exams = getCertificationExams(state);
  for (const tier of MODEL_CHALLENGES.filter(item => item.reward)) {
    const exam = exams.find(item => item.suiteId === tier.id)!;
    assert.deepEqual(exam.reward, tier.reward);
    assert.ok(exam.reward!.trustGainBps > 0 && exam.reward!.offerValueBonusBps > 0);
    assert.ok(exam.cost.workCUw > 0 && exam.cost.feeCents === 0);
  }
  assert.ok(exams.some(exam => exam.requiredByBriefs.length > 0));
});
