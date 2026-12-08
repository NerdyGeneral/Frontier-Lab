import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { gunzipSync } from 'fflate';
import { CONTENT } from '../src/content/catalog';
import { RETIRED_IDS, isKnownOrRetired } from '../src/content/retired-ids';
import type { GameCommand, GameState, ModelVersion } from '../src/contracts/types';
import { RESOURCE_SCALE as U } from '../src/contracts/types';
import { canonicalStateHash } from '../src/core/canonical';
import { createInitialState, validateState } from '../src/core/engine';
import { MIGRATIONS, migrateState, migrationPath, type StateMigration } from '../src/core/migrations';
import { modelIdentityFingerprintV1 } from '../src/core/model-identity';
import { deserializeState, OLD_SAVE_MESSAGE, serializeState } from '../src/core/snapshot';
import { getModelDesignForBase } from '../src/modules/model-design';
import { policyModelFingerprint } from '../src/modules/policy-holdouts';
import { NaturalBusinessCampaign } from './fixtures/wave5-business';
import { getCustomizationReadyFixture } from './fixtures/model-customization';

const ALPHA_1 = '1.0.0-alpha.1';
const fixtures = join(__dirname, 'fixtures');
const fixtureText = (name: string) => readFileSync(join(fixtures, name), 'utf8');
/** The saved envelope as written, without loading it through the engine. */
function rawEnvelope(text: string): { contentVersion: string; state: GameState } {
  const data = JSON.parse(text);
  if (data.format !== 'frontier-lab-compressed') return data;
  return JSON.parse(new TextDecoder().decode(gunzipSync(Buffer.from(data.payload, 'base64'))));
}
/** An ordinary envelope for a state, with a correct checksum. */
const envelope = (state: GameState, contentVersion = state.contentVersion) => JSON.stringify({ format: 'frontier-lab', schemaVersion: state.schemaVersion, contentVersion, checksum: canonicalStateHash(state), state });
/** Undo what the alpha.1 -> alpha.2 step adds, as an alpha.1 build would have written the save. */
function asAlpha1(state: GameState): GameState {
  const old = structuredClone(state) as GameState;
  for (const model of Object.values(old.slices.models.versions)) delete (model as Partial<ModelVersion>).identityFingerprint;
  for (const company of Object.values(old.slices.company.companies)) if (company.loan) delete (company.loan as { totalRepayableCents?: number }).totalRepayableCents;
  old.contentVersion = ALPHA_1; old.buildVersion = ALPHA_1;
  return old;
}
// The identity is defined as policyModelFingerprint at creation. If that formula is ever changed
// on purpose, new models will carry the new value and this comparison should move to the new one.
function assertStamped(model: ModelVersion, label: string): void {
  assert.match(model.identityFingerprint, /^[0-9a-f]{8}$/, label + ' has a stored identity');
  assert.equal(model.identityFingerprint, modelIdentityFingerprintV1(model), label + ' identity is the creation formula');
  assert.equal(model.identityFingerprint, policyModelFingerprint(model), label + ' identity equals the policy fingerprint at creation');
}

test('the migration hook walks registered steps in order, refuses gaps and never changes its input', () => {
  const base = createInitialState();
  const step = (from: string, to: string): StateMigration => ({ from, to, summary: from + ' to ' + to, migrate: state => ({ ...structuredClone(state), seed: state.seed + '>' + to }) });
  const table = [step('9.0.0-b', '9.0.0-c'), step('9.0.0-a', '9.0.0-b')];
  const old = { ...structuredClone(base), contentVersion: '9.0.0-a', buildVersion: 'old-build' }, before = structuredClone(old);
  assert.deepEqual(migrationPath('9.0.0-a', '9.0.0-c', table)?.map(item => item.to), ['9.0.0-b', '9.0.0-c']);
  const result = migrateState(old, '9.0.0-c', 'new-build', table);
  assert.ok(result.ok);
  assert.equal(result.state.seed, base.seed + '>9.0.0-b>9.0.0-c', 'each step runs once, in chain order');
  assert.equal(result.state.contentVersion, '9.0.0-c'); assert.equal(result.state.buildVersion, 'new-build');
  assert.equal(result.migratedFrom, '9.0.0-a');
  assert.deepEqual(old, before, 'the saved state is not changed');
  assert.deepEqual(migrateState(old, '9.0.0-c', 'new-build', table), result, 'the same save always upgrades to the same state');
  // A missing step, a loop, or a version with no step is refused rather than guessed.
  const gap = [step('9.0.0-a', '9.0.0-b'), step('9.0.0-c', '9.0.0-d')];
  assert.equal(migrationPath('9.0.0-a', '9.0.0-d', gap), null);
  assert.deepEqual(migrateState({ ...old }, '9.0.0-d', 'new-build', gap), { ok: false });
  assert.equal(migrationPath('9.0.0-a', '9.0.0-z', [step('9.0.0-a', '9.0.0-b'), step('9.0.0-b', '9.0.0-a')]), null);
  assert.equal(migrationPath('0.38.0', CONTENT.version), null);
  const same = migrateState(base, CONTENT.version, CONTENT.buildVersion);
  assert.ok(same.ok); assert.equal(same.state, base); assert.equal(same.migratedFrom, undefined);
});

test('the shipped migration table is one unbroken chain from 1.0.0-alpha.1 to the current content version', () => {
  assert.equal(MIGRATIONS[0].from, ALPHA_1);
  for (let index = 1; index < MIGRATIONS.length; index++) assert.equal(MIGRATIONS[index].from, MIGRATIONS[index - 1].to);
  assert.equal(MIGRATIONS[MIGRATIONS.length - 1].to, CONTENT.version);
  assert.equal(migrationPath(ALPHA_1, CONTENT.version)?.length, MIGRATIONS.length);
});

test('a real 1.0.0-alpha.1 save loads through the migration, is backfilled, validates, and loads the same way twice', () => {
  for (const name of ['connected-037-paid-published.json', 'wave16-snapshot.json', 'wave0-snapshot.json']) {
    const text = fixtureText(name), raw = rawEnvelope(text);
    assert.equal(raw.contentVersion, ALPHA_1, name + ' is an alpha.1 save');
    assert.ok(Object.values(raw.state.slices.models.versions).every(model => !Object.hasOwn(model, 'identityFingerprint')), name + ' predates stored identities');
    const first = deserializeState(text), second = deserializeState(text);
    assert.ok(first.ok, first.ok ? '' : first.error);
    assert.equal(first.migratedFrom, ALPHA_1);
    assert.equal(first.state.contentVersion, CONTENT.version); assert.equal(first.state.buildVersion, CONTENT.buildVersion);
    for (const model of Object.values(first.state.slices.models.versions)) assertStamped(model, name + ' ' + model.id);
    assert.deepEqual(validateState(first.state), []);
    assert.deepEqual(second, first, name + ' loads to identical states');
    // Once saved by this build it is a current save and needs no further step.
    const again = deserializeState(serializeState(first.state));
    assert.ok(again.ok); assert.equal(again.migratedFrom, undefined); assert.deepEqual(again.state, first.state);
  }
});

test('an alpha.1 emergency loan is backfilled with what it owed and the save keeps everything else', () => {
  const current = createInitialState(), player = current.slices.company.companies[current.playerCompanyId];
  player.arrearsCents = 1; player.crisis = { sinceWeek: 0, deadlineWeek: 4 };
  player.loan = { takenWeek: 0, principalCents: 1_000_001, weeklyPaymentCents: 50_001, remainingCents: 1_300_002, totalRepayableCents: 1_300_002 };
  assert.deepEqual(validateState(current), []);
  const loaded = deserializeState(envelope(asAlpha1(current)));
  assert.ok(loaded.ok, loaded.ok ? '' : loaded.error);
  assert.deepEqual(loaded.state, current, 'principal x 130%, rounded up, and the creation identities come back exactly');
  // The old bound let a loan owe more than 130%; it never ends up owing less than it still does.
  const dearer = structuredClone(current); dearer.slices.company.companies[dearer.playerCompanyId].loan!.remainingCents = 2_000_000;
  const dearerLoaded = deserializeState(envelope(asAlpha1(dearer)));
  assert.ok(dearerLoaded.ok, dearerLoaded.ok ? '' : dearerLoaded.error);
  assert.equal(dearerLoaded.state.slices.company.companies[current.playerCompanyId].loan!.totalRepayableCents, 2_000_000);
});

test('saves the table cannot upgrade are still refused', () => {
  const state = createInitialState();
  assert.deepEqual(deserializeState(envelope({ ...asAlpha1(state), contentVersion: '0.38.0' })), { ok: false, error: OLD_SAVE_MESSAGE });
  const unknown = deserializeState(envelope({ ...asAlpha1(state), contentVersion: '1.0.0-alpha.0' }));
  assert.equal(unknown.ok, false); if (!unknown.ok) assert.match(unknown.error, /different version/);
  // The envelope and the state must agree on the version before anything is upgraded.
  const mixed = deserializeState(envelope(asAlpha1(state), CONTENT.version));
  assert.equal(mixed.ok, false);
  const relabelled = deserializeState(envelope(state, ALPHA_1));
  assert.equal(relabelled.ok, false);
  const future = deserializeState(envelope({ ...state, contentVersion: '99.0.0' }));
  assert.equal(future.ok, false); if (!future.ok) assert.match(future.error, /different version/);
});

test('a failing upgrade step is named in the result and in the message the player sees', () => {
  const base = createInitialState();
  const table: StateMigration[] = [
    { from: '9.0.0-a', to: '9.0.0-b', summary: 'works', migrate: state => structuredClone(state) },
    { from: '9.0.0-b', to: '9.0.0-c', summary: 'breaks', migrate: () => { throw new Error('a record was missing'); } },
  ];
  assert.deepEqual(migrateState({ ...structuredClone(base), contentVersion: '9.0.0-a' }, '9.0.0-c', 'new-build', table),
    { ok: false, failedStep: { from: '9.0.0-b', to: '9.0.0-c', message: 'a record was missing' } });
  // A real save whose last step cannot run: an alpha.15.6 save with a damaged variant application.
  const previous = MIGRATIONS[MIGRATIONS.length - 1];
  assert.equal(previous.to, CONTENT.version);
  const broken = { ...structuredClone(base), contentVersion: previous.from };
  (broken.slices.models.applicationRuns as Record<string, unknown>).damaged = null;
  const loaded = deserializeState(envelope(broken));
  assert.equal(loaded.ok, false);
  if (!loaded.ok) {
    assert.ok(loaded.error.includes(`from version ${previous.from} to ${previous.to}`), loaded.error);
    assert.match(loaded.error, /Your current company has not changed\./);
  }
});

test('validation requires a stored model identity but does not recompute it', () => {
  const state = createInitialState(), seed = () => state.slices.models.versions[CONTENT.seedModel.id];
  for (const [label, value] of [['missing', undefined], ['empty', ''], ['too long', 'abcdef012'], ['not hex', 'xyz01234'], ['upper case', 'ABCDEF01']] as const) {
    const forged = structuredClone(state); const model = forged.slices.models.versions[CONTENT.seedModel.id] as Partial<ModelVersion>;
    if (value === undefined) delete model.identityFingerprint; else model.identityFingerprint = value;
    assert.ok(validateState(forged).some(error => /identity fingerprint/.test(error.message)), label + ' identity is rejected');
  }
  // A well-formed identity is history: a later formula would give another value, and the save stays valid.
  const other = structuredClone(state); other.slices.models.versions[CONTENT.seedModel.id].identityFingerprint = seed().identityFingerprint === '00000000' ? '00000001' : '00000000';
  assert.deepEqual(validateState(other), []);
});

const newModels = (before: GameState, after: GameState) => Object.values(after.slices.models.versions).filter(model => model.companyId === after.playerCompanyId && !Object.hasOwn(before.slices.models.versions, model.id));

test('every model creation path stamps the identity once, when the version is created', () => {
  // Scenario start: the opening model and every authored rival release.
  const opening = createInitialState();
  assert.ok(Object.keys(opening.slices.models.versions).length > 1);
  for (const model of Object.values(opening.slices.models.versions)) assertStamped(model, 'scenario model ' + model.id);
  assert.equal(CONTENT.seedModel.identityFingerprint, opening.slices.models.versions[CONTENT.seedModel.id].identityFingerprint);

  // Ordinary training, design training and a deployment variant, through ordinary paid commands in a published company.
  const fixture = getCustomizationReadyFixture(), run = new NaturalBusinessCampaign(fixture.state, 'identity');
  const evaluated = (state: GameState, model: ModelVersion) => Object.values(state.slices.models.reports).some(report => report.modelId === model.id && report.heldOut && !report.scenarioStart);
  const source = run.models().filter(model => !model.runtimeVariant && evaluated(run.state, model)).sort((a, b) => (b.createdWeek ?? 0) - (a.createdWeek ?? 0) || a.id.localeCompare(b.id))[0];
  assert.ok(source, 'an evaluated model to build on');
  let before = run.state;
  run.train({ baseModelId: source.id, packetId: fixture.packetId, recipeId: 'calibration-curriculum' });
  const ordinary = newModels(before, run.state);
  assert.ok(ordinary.length > 0, 'ordinary training made versions');
  for (const model of ordinary) assertStamped(model, 'trained ' + model.id);
  const spec = getModelDesignForBase(source); spec.name = 'Identity check'; spec.computeBudgetCUw = 8 * U;
  before = run.state;
  run.train({ baseModelId: source.id, packetId: fixture.packetId, packetIds: [fixture.packetId], recipeId: `custom-model-${spec.mode}`, modelDesign: spec });
  const design = newModels(before, run.state);
  assert.ok(design.length > 0 && design.every(model => model.modelDesign?.spec.name === 'Identity check'), 'design training made custom versions');
  for (const model of design) assertStamped(model, 'designed ' + model.id);
  run.discover('R7');
  before = run.state;
  run.queue({ kind: 'create_model_variant', modelId: source.id, variant: 'compression' });
  run.until(state => Object.values(state.slices.models.applicationRuns ?? {}).some(item => item.sourceModelId === source.id && item.status === 'complete'), 60, 'compression');
  const variants = newModels(before, run.state).filter(model => model.runtimeVariant);
  assert.equal(variants.length, 1);
  assertStamped(variants[0], 'variant');
  assert.notEqual(variants[0].identityFingerprint, source.identityFingerprint, 'a variant has its own identity');
});

test('retired ids resolve history without being part of today\'s tables', () => {
  const known = new Set(['R1', 'R2']), retired = { ...RETIRED_IDS, research: ['R-retired'] };
  assert.equal(isKnownOrRetired('research', 'R1', known, retired), true);
  assert.equal(isKnownOrRetired('research', 'R-retired', known, retired), true);
  assert.equal(isKnownOrRetired('research', 'R-retired', ['R1'], retired), true);
  assert.equal(isKnownOrRetired('research', 'R-unknown', known, retired), false);
  assert.equal(isKnownOrRetired('recipes', 'R-retired', known, retired), false, 'a retired id belongs to one kind');
  assert.equal(isKnownOrRetired('research', 'R-retired', known), false, 'the shipped registry is empty');

  // V-4: a program that was removed after a save completed it still resolves; an unknown id does not.
  const state = createInitialState();
  state.slices.research.completed.push('R-retired'); (state.slices.research.completedByCompany[state.playerCompanyId] ??= []).push('R-retired');
  assert.ok(validateState(state).some(error => /Research reference is unknown/.test(error.message)));
  const list = RETIRED_IDS.research as string[];
  list.push('R-retired');
  try {
    // The shared check now resolves it. Lab validation (L-37, batch B) still looks the id up in
    // today's catalogue on its own, so the whole save is accepted only after that batch.
    assert.ok(!validateState(state).some(error => /Research reference is unknown/.test(error.message)));
    const unknown = structuredClone(state); unknown.slices.research.completed.push('R-never-authored'); unknown.slices.research.completedByCompany[unknown.playerCompanyId].push('R-never-authored');
    assert.ok(validateState(unknown).some(error => /Research reference is unknown/.test(error.message)));
  } finally { list.pop(); }
});

test('the upkeep upgrade releases unpaid maintenance while preserving unrelated reservations and history', () => {
  const old = createInitialState();
  old.contentVersion = old.buildVersion = '1.0.0-alpha.15.4';
  const queue = (id: string, payload: GameCommand['payload'], reservedCents = 0): GameCommand =>
    ({ id, payload, reservedCents, companyId: old.playerCompanyId, issuedForWeek: old.week + 1 });
  const retained = queue('ordinary-rack-order', { kind: 'order_rack', hardwareId: 'general', location: 'colocation' }, 1_800_000);
  const cancelled = [
    queue('unpaid-overhaul', { kind: 'start_overhaul', assetKey: 'rack:legacy' }, 48_000),
    queue('unpaid-batch', { kind: 'start_overhaul_batch', assetKeys: ['rack:another'] }, 40_000),
    queue('unpaid-policy', { kind: 'set_overhaul_threshold', thresholdBps: 8000, crew: true }),
    queue('unpaid-planner-change', { kind: 'set_slot_paused', slotId: 'hardware.maintenance-planner', paused: true }),
  ];
  old.queuedCommands = [...cancelled, retained];
  const didMigrate = migrateState(old, CONTENT.version, CONTENT.buildVersion);
  assert.ok(didMigrate.ok);
  const next = didMigrate.state;
  assert.deepEqual(next.queuedCommands, [retained]);
  assert.deepEqual(next.slices, old.slices);
  for (const command of cancelled) {
    assert.equal(next.commandReceipts[command.id].status, 'rejected');
    assert.match(next.commandReceipts[command.id].reason?.message ?? '', /cancelled with no charge/);
  }
  assert.match(next.journal.at(-1)?.message ?? '', /Released \$880 in reservations/);
  assert.deepEqual(validateState(next), []);
  assert.deepEqual(migrateState(next, CONTENT.version, CONTENT.buildVersion), { ok: true, state: next });
  assert.equal(old.queuedCommands.length, 5);
});

test('every released version has an unbroken path to the current one', () => {
  // alpha.3 was given to players with the same saved shape as alpha.2, so its step only re-stamps;
  // the fields the validator batches added arrive in the step after it.
  for (let alpha = 1; alpha <= 13; alpha++) {
    assert.equal(migrationPath(`1.0.0-alpha.${alpha}`, CONTENT.version)?.length, 28 - alpha);
  }
  assert.equal(migrationPath('1.0.0-alpha.13.1', CONTENT.version)?.length, 14);
  assert.equal(migrationPath('1.0.0-alpha.13.2', CONTENT.version)?.length, 13);
  assert.equal(migrationPath('1.0.0-alpha.13.3', CONTENT.version)?.length, 12);
  assert.equal(migrationPath('1.0.0-alpha.14', CONTENT.version)?.length, 11);
  assert.equal(migrationPath('1.0.0-alpha.14.1', CONTENT.version)?.length, 10);
  assert.equal(migrationPath('1.0.0-alpha.14.2', CONTENT.version)?.length, 9);
  assert.equal(migrationPath('1.0.0-alpha.14.3', CONTENT.version)?.length, 8);
  assert.equal(migrationPath('1.0.0-alpha.15', CONTENT.version)?.length, 7);
  assert.equal(migrationPath('1.0.0-alpha.15.1', CONTENT.version)?.length, 6);
  assert.equal(migrationPath('1.0.0-alpha.15.2', CONTENT.version)?.length, 5);
  assert.equal(migrationPath('1.0.0-alpha.15.3', CONTENT.version)?.length, 4);
  assert.equal(migrationPath('1.0.0-alpha.15.4', CONTENT.version)?.length, 3);
  assert.equal(migrationPath('1.0.0-alpha.15.5', CONTENT.version)?.length, 2);
  assert.equal(migrationPath('1.0.0-alpha.15.6', CONTENT.version)?.length, 1);
  assert.equal(migrationPath('0.38.0', CONTENT.version), null);
});
