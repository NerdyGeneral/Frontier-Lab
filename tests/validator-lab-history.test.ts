import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { CONTENT, CONTENT_VERSION } from '../src/content/catalog';
import { EVALUATION_SUITES, TRAINING_PROFILES, TRAINING_RECIPES } from '../src/content/wave2-lab';
import { TRAINING_WORKSPACES } from '../src/content/model-designs';
import { INDEPENDENT_HOLDOUT_RULES } from '../src/content/wave7-holdouts';
import { SYNTHETIC_RULES } from '../src/content/wave26-synthetic';
import { RESOURCE_SCALE as U, type CommandPayload, type GameContent, type GameState } from '../src/contracts/types';
import { advanceWeek, createInitialState, submitCommand, validateState } from '../src/core/engine';
import { deserializeState } from '../src/core/snapshot';
import { mulDiv } from '../src/core/math';
import { canonicalStateHash } from '../src/core/canonical';
import { migrateState, type StateMigration } from '../src/core/migrations';
import { ALPHA_3_BACKFILLS } from '../src/core/migrations-alpha3';
import { backfillAlpha3Lab } from '../src/core/migrations-alpha3-lab';
import { assertWave2LabState } from '../src/core/wave2-lab-validation';
import { assertWave26SyntheticState } from '../src/core/wave26-synthetic-validation';
import { assertAdvancedSkillsState } from '../src/core/advanced-skills-validation';
import { assertModelResearchState } from '../src/core/model-research-validation';
import { getTrainingPreview } from '../src/modules/lab-planner';
import { syntheticSourceReason } from '../src/modules/synthetic-evidence';

// The lab keeps what each record was admitted with. These tests change balance numbers in the
// live tables (or in a copy of the content) and check that history still validates, that a run
// already in progress finishes on the plan it was admitted with, and that new work uses the new
// numbers.

const SAVES = ['earned-wave17-progression.json', 'systems-036-active-published.json', 'connected-037-paid-published.json', 'wave26-published.json'];
function load(name: string): GameState {
  const loaded = deserializeState(readFileSync(join(__dirname, 'fixtures', name), 'utf8'));
  assert.ok(loaded.ok, loaded.ok ? '' : name + ': ' + loaded.error);
  return loaded.state;
}
function queue(game: GameState, payload: CommandPayload, id?: string): GameState {
  const result = submitCommand(game, payload, CONTENT, id); assert.ok(result.accepted, result.reason?.message); return result.state;
}
function step(game: GameState): GameState {
  const result = advanceWeek(game); assert.ok(result.accepted, result.reason?.message); return result.state;
}
function until(game: GameState, predicate: (s: GameState) => boolean, max = 80): GameState {
  for (let i = 0; i < max && !predicate(game); i++) game = step(game);
  assert.ok(predicate(game), 'Play sequence stalled in week ' + game.week); return game;
}
type Mutable<T> = { -readonly [K in keyof T]: Mutable<T[K]> };
/** Run `body` with live balance tables changed, then put every number back. */
function withChangedTables<T>(change: () => void, body: () => T): T {
  const saved = structuredClone({ recipes: TRAINING_RECIPES, profiles: TRAINING_PROFILES, workspaces: TRAINING_WORKSPACES, suites: EVALUATION_SUITES });
  try { change(); return body(); } finally {
    (TRAINING_RECIPES as Mutable<typeof TRAINING_RECIPES>).forEach((recipe, index) => Object.assign(recipe, saved.recipes[index]));
    for (const key of Object.keys(saved.profiles) as (keyof typeof TRAINING_PROFILES)[]) Object.assign((TRAINING_PROFILES as Mutable<typeof TRAINING_PROFILES>)[key], saved.profiles[key]);
    for (const key of Object.keys(saved.workspaces) as (keyof typeof TRAINING_WORKSPACES)[]) Object.assign((TRAINING_WORKSPACES as Mutable<typeof TRAINING_WORKSPACES>)[key], saved.workspaces[key]);
    (EVALUATION_SUITES as Mutable<typeof EVALUATION_SUITES>).forEach((suite, index) => Object.assign(suite, saved.suites[index]));
  }
}
/** Double every recipe's work and fee, every profile's work multiplier and variance, every
 * workspace's multipliers and every suite's work and staff. */
function rebalanceLabTables(): void {
  for (const recipe of TRAINING_RECIPES as Mutable<typeof TRAINING_RECIPES>) { recipe.workCUw *= 2; recipe.feeCents = recipe.feeCents * 2 + 1; recipe.preparationStaff *= 2; }
  for (const profile of Object.values(TRAINING_PROFILES as Mutable<typeof TRAINING_PROFILES>)) { profile.workMultiplierBps += 1000; profile.varianceBps = Math.floor(profile.varianceBps / 2); }
  for (const workspace of Object.values(TRAINING_WORKSPACES as Mutable<typeof TRAINING_WORKSPACES>)) { workspace.workBps += 500; workspace.memoryBps += 500; }
  // Suites whose saved runs only lab validation reads. The expanded capability, holdout, policy
  // and workload suites are also compared, as paid baselines, by evaluation-evidence helpers that
  // another change owns (PLAN.md batch A: PH-1, WE-5); they are left as they are here.
  for (const suite of EVALUATION_SUITES as Mutable<typeof EVALUATION_SUITES>) if (LAB_ONLY_SUITES.includes(suite.id)) { suite.workCUw *= 2; suite.researchStaff *= 2; }
}
const LAB_ONLY_SUITES: readonly string[] = ['basic-conversation-1', 'behavior-cases-1'];
/** A copy of the content with every research fee, work and staff amount changed. */
function rebalancedContent(): GameContent {
  const content = structuredClone(CONTENT) as Mutable<GameContent>;
  for (const research of content.research) { research.feeCents = research.feeCents * 3 + 7; research.workCUw *= 2; research.staffWeeks += 1; }
  return content as GameContent;
}

test('late-game saves keep validating after recipe, profile, workspace, suite and research numbers change', () => {
  const content = rebalancedContent();
  for (const name of SAVES) {
    const state = load(name);
    assert.ok(Object.values(state.slices.models.trainingRuns).some(run => run.plan) && Object.keys(state.slices.models.evaluationRuns).length, name + ' holds trained and tested models');
    withChangedTables(rebalanceLabTables, () => {
      assert.doesNotThrow(() => assertWave2LabState(state, content), name);
      assert.doesNotThrow(() => assertAdvancedSkillsState(state), name);
      assert.doesNotThrow(() => assertModelResearchState(state), name);
      assert.doesNotThrow(() => assertWave26SyntheticState(state, content), name);
      // The whole save validates too.
      assert.deepEqual(validateState(state, content), [], name);
    });
  }
});

test('a training run in progress finishes on the plan it was admitted with; a new run uses the new numbers', () => {
  let game = createInitialState(CONTENT);
  game = queue(game, { kind: 'prepare_data', packetId: CONTENT.starterData.id });
  game = queue(game, { kind: 'allocate_compute', serving: 0, development: 4 * U, research: 0 });
  game = until(game, state => state.slices.data.packets[CONTENT.starterData.id].prepared);
  const order = { kind: 'start_training' as const, baseModelId: CONTENT.seedModel.id, packetId: CONTENT.starterData.id, profile: 'balanced' as const };
  game = step(queue(game, order, 'admitted'));
  const runId = 'training-admitted', admitted = structuredClone(game.slices.models.trainingRuns[runId]);
  game = step(game);
  assert.equal(game.slices.models.trainingRuns[runId].status, 'running');
  assert.ok(game.slices.models.trainingRuns[runId].completedWork > 0 && game.slices.models.trainingRuns[runId].completedWork < admitted.requiredWork);
  const done = (state: GameState) => state.slices.models.trainingRuns[runId].status === 'complete';
  const control = until(game, done);
  const recipe = TRAINING_RECIPES.find(item => item.id === admitted.recipeId)!;
  const changed = withChangedTables(rebalanceLabTables, () => {
    const finished = until(game, done);
    const run = finished.slices.models.trainingRuns[runId];
    assert.equal(run.requiredWork, admitted.requiredWork, 'The admitted work does not change.');
    assert.deepEqual(run.plan, admitted.plan, 'The admitted plan does not change.');
    // A new plan reads the changed recipe and profile.
    const preview = getTrainingPreview(finished, finished.playerCompanyId, { ...order, profile: 'ambitious' });
    assert.equal(preview.workCUw, mulDiv(recipe.workCUw, TRAINING_PROFILES.ambitious.workMultiplierBps, 10000, 'ceil'));
    assert.equal(preview.feeCents, recipe.feeCents);
    assert.notEqual(preview.workCUw, mulDiv(recipe.workCUw / 2, TRAINING_PROFILES.ambitious.workMultiplierBps - 1000, 10000, 'ceil'));
    const next = step(queue(finished, { ...order, profile: 'ambitious' }, 'after-change'));
    const newRun = next.slices.models.trainingRuns['training-after-change'];
    assert.equal(newRun.requiredWork, preview.workCUw); assert.equal(newRun.plan!.feeCents, recipe.feeCents);
    assert.equal(newRun.plan!.varianceBps, TRAINING_PROFILES.ambitious.varianceBps);
    assert.equal(next.slices.company.ledger.find(fact => fact.id === newRun.id + ':setup')?.amountCents, recipe.feeCents, 'The new fee is charged.');
    assert.deepEqual(validateState(next), []);
    return finished;
  });
  // The run finishes exactly as it would have without the change: same scores, same history.
  assert.deepEqual(changed.slices.models.versions[admitted.outputModelId], control.slices.models.versions[admitted.outputModelId]);
  assert.equal(canonicalStateHash(changed.slices.models), canonicalStateHash(control.slices.models));
  assert.deepEqual(validateState(changed), []);
});

test('saved scores, adjustments and costs within the plan are history, not re-derived', () => {
  let game = createInitialState(CONTENT);
  game = queue(game, { kind: 'prepare_data', packetId: CONTENT.starterData.id });
  game = queue(game, { kind: 'allocate_compute', serving: 0, development: 4 * U, research: 0 });
  game = until(game, state => state.slices.data.packets[CONTENT.starterData.id].prepared);
  game = queue(game, { kind: 'start_training', baseModelId: CONTENT.seedModel.id, packetId: CONTENT.starterData.id, profile: 'balanced' }, 'history');
  game = queue(game, { kind: 'evaluate_model', modelId: CONTENT.seedModel.id }, 'paid-test');
  game = until(game, state => state.slices.models.trainingRuns['training-history']?.status === 'complete' && state.slices.models.evaluationRuns['evaluation-paid-test']?.status === 'complete');
  const run = game.slices.models.trainingRuns['training-history'], plan = run.plan!, model = game.slices.models.versions[run.outputModelId];
  assert.ok(plan.profileApplied && plan.varianceBps > 0);
  const domain = (['conversation', 'documents', 'coding', 'tools'] as const).find(item => model.capabilityBps[item] < plan.ceilings[item])!;
  const edited = structuredClone(game);
  // A score another build's training formula might give, still within the plan's ceiling.
  edited.slices.models.versions[model.id].capabilityBps[domain] += 1;
  const editedPlan = edited.slices.models.trainingRuns[run.id].plan!;
  editedPlan.savedAdjustments[domain] = plan.savedAdjustments[domain] === plan.varianceBps ? plan.varianceBps - 1 : plan.savedAdjustments[domain] + 1;
  // A paid evaluation keeps the cost it was admitted with, whatever the suite costs today.
  const evaluation = edited.slices.models.evaluationRuns['evaluation-paid-test'];
  evaluation.requiredWork += U; evaluation.completedWork += U;
  assert.doesNotThrow(() => assertWave2LabState(edited, CONTENT));
});

test('an evaluation run keeps its admitted cost after the suite cost changes', () => {
  let game = createInitialState(CONTENT);
  game = queue(game, { kind: 'allocate_compute', serving: 0, development: 4 * U, research: 0 });
  game = step(queue(game, { kind: 'evaluate_model', modelId: CONTENT.seedModel.id }, 'basic'));
  const admitted = structuredClone(game.slices.models.evaluationRuns['evaluation-basic']);
  assert.equal(admitted.requiredWork, CONTENT.evaluation.workCUw);
  withChangedTables(rebalanceLabTables, () => {
    assert.deepEqual(validateState(game), [], 'A run in progress is not re-priced.');
    const finished = until(game, state => state.slices.models.evaluationRuns['evaluation-basic'].status === 'complete');
    const run = finished.slices.models.evaluationRuns['evaluation-basic'];
    assert.equal(run.requiredWork, admitted.requiredWork); assert.equal(run.requiredStaff, admitted.requiredStaff);
    assert.deepEqual(validateState(finished), []);
  });
});

test('suite costs live in one place: the basic suite reads content.evaluation and the holdout suite reads its rules', () => {
  const basic = EVALUATION_SUITES.find(suite => suite.id === 'basic-conversation-1')!;
  assert.equal(basic.workCUw, CONTENT.evaluation.workCUw); assert.equal(basic.cases, CONTENT.evaluation.cases);
  assert.equal(basic.researchStaff, CONTENT.evaluation.researchStaffWeeks * U);
  const holdout = EVALUATION_SUITES.find(suite => suite.id === INDEPENDENT_HOLDOUT_RULES.suiteId)!;
  assert.equal(holdout.workCUw, INDEPENDENT_HOLDOUT_RULES.workCUw); assert.equal(holdout.researchStaff, INDEPENDENT_HOLDOUT_RULES.researchStaff);
  assert.equal(holdout.cases, INDEPENDENT_HOLDOUT_RULES.cases); assert.equal(holdout.requiredResearch, INDEPENDENT_HOLDOUT_RULES.researchId);
});

test('a research project keeps its admitted fee; the ledger must match the stored fee', () => {
  let game = createInitialState(CONTENT);
  game = queue(game, { kind: 'allocate_compute', serving: 0, development: 0, research: 4 * U });
  game = step(queue(game, { kind: 'start_research', researchId: 'R1' }, 'r1'));
  const project = game.slices.research.projects['research-r1'], definition = CONTENT.research.find(item => item.id === 'R1')!;
  assert.equal(project.feeCents, definition.feeCents);
  assert.equal(game.slices.company.ledger.find(fact => fact.id === project.id + ':fee')?.amountCents, project.feeCents);
  assert.deepEqual(validateState(game, rebalancedContent()), [], 'A later fee change leaves the paid project valid.');
  const forged = structuredClone(game); forged.slices.research.projects[project.id].feeCents += 1;
  assert.ok(validateState(forged).length, 'The stored fee must match the posted ledger line.');
});

test('a synthetic job keeps the supervision rate and staff cap it was admitted with', () => {
  const state = load('wave26-published.json');
  const jobs = Object.values(state.slices.data.syntheticJobs ?? {});
  assert.ok(jobs.length, 'The save holds synthetic jobs.');
  for (const job of jobs) {
    assert.equal(job.generationWorkPerMlWeek, SYNTHETIC_RULES.generationWorkPerMlWeek);
    assert.equal(job.weeklyStaffCap, SYNTHETIC_RULES.maximumWeeklyStaff);
    assert.equal(job.minimumAccepted, SYNTHETIC_RULES.trainingEvidence);
  }
  const forged = structuredClone(state), job = Object.values(forged.slices.data.syntheticJobs!).find(item => item.audit)!;
  job.minimumAccepted = job.audit!.acceptedUnits + 1;
  assert.throws(() => assertWave26SyntheticState(forged, CONTENT), /audit/);
});

test('the alpha.3 lab backfill fills plans, fees, revisions and synthetic terms from the save itself', () => {
  assert.ok(ALPHA_3_BACKFILLS.includes(backfillAlpha3Lab));
  for (const name of SAVES) {
    const current = load(name), stripped = structuredClone(current);
    for (const run of Object.values(stripped.slices.models.trainingRuns)) if (run.plan) {
      const plan = run.plan as Partial<typeof run.plan>;
      delete plan.nominalFocusWorkCUw; delete plan.focusWorkCUw; delete plan.varianceBps; delete plan.feeCents;
    }
    for (const project of Object.values(stripped.slices.research.projects)) delete (project as Partial<typeof project>).feeCents;
    for (const packet of Object.values(stripped.slices.data.packets)) delete packet.qualityGainBps;
    for (const job of Object.values(stripped.slices.data.syntheticJobs ?? {})) {
      const partial = job as Partial<typeof job>; delete partial.generationWorkPerMlWeek; delete partial.weeklyStaffCap; delete partial.minimumAccepted;
    }
    // The fixture saves are alpha.1 saves upgraded on load, so the backfill reproduces exactly
    // what loading stored.
    backfillAlpha3Lab(stripped);
    assert.equal(canonicalStateHash(stripped), canonicalStateHash(current), name);
  }
  // An alpha.2 state with none of these records upgrades without change.
  const empty = createInitialState(CONTENT); empty.contentVersion = '1.0.0-alpha.2';
  const step23: StateMigration[] = [{ from: '1.0.0-alpha.2', to: CONTENT_VERSION, summary: 'lab only', migrate: state => { const next = structuredClone(state); backfillAlpha3Lab(next); return next; } }];
  const upgraded = migrateState(empty, CONTENT_VERSION, empty.buildVersion, step23);
  assert.ok(upgraded.ok); if (upgraded.ok) assert.deepEqual(validateState(upgraded.state), []);
});

test('the synthetic source check reads the content it is given', () => {
  const state = createInitialState(CONTENT), packet = state.slices.data.packets[CONTENT.starterData.id];
  packet.prepared = true; packet.readyUnits = packet.rawUnits;
  assert.equal(syntheticSourceReason(state, state.playerCompanyId, packet.id, CONTENT), null, 'The starter sample is a licensed source.');
  const renamed = { ...CONTENT, starterData: { ...CONTENT.starterData, id: 'another-starter' } };
  assert.match(syntheticSourceReason(state, state.playerCompanyId, packet.id, renamed) ?? '', /excluded/, 'With other content the same packet is not that content\'s starter sample.');
});
