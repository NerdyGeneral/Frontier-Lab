import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { CONTENT } from '../src/content/catalog';
import { CAMPAIGN_ORIGINS } from '../src/content/campaign-origins';
import { COMPANY_AMBITIONS, COMPANY_WORLDS, COMPANY_WORLD_IDS } from '../src/content/company-progression';
import { CHAPTERS } from '../src/content/strategic-variety';
import { ENDING_RULES } from '../src/content/wave4-campaign';
import type { CompanyWorldId } from '../src/contracts/company-progression';
import type { GameContent, GameState } from '../src/contracts/types';
import { canonicalStateHash } from '../src/core/canonical';
import { advanceWeek, createInitialState, validateState } from '../src/core/engine';
import { ALPHA_5_BACKFILLS } from '../src/core/migrations-alpha5';
import { backfillAlpha5Campaign } from '../src/core/migrations-alpha5-campaign';
import { deserializeState } from '../src/core/snapshot';
import { companyWorldId } from '../src/modules/progression-state';

// Campaign and progression records keep what they were judged by when they happened. These
// tests change a live table for the duration of one test (or pass a changed copy of the
// content) and check that a saved campaign still loads and keeps its history, and that an
// alpha.4 save is filled the same way every time.

const ALPHA_4 = '1.0.0-alpha.4';
function load(name: string): GameState {
  const loaded = deserializeState(readFileSync(join(__dirname, 'fixtures', name), 'utf8'));
  assert.ok(loaded.ok, loaded.ok ? '' : loaded.error);
  return loaded.state;
}
const envelope = (state: GameState) => JSON.stringify({ format: 'frontier-lab', schemaVersion: state.schemaVersion, contentVersion: state.contentVersion, checksum: canonicalStateHash(state), state });
const step = (state: GameState) => { const result = advanceWeek(state); assert.equal(result.accepted, true, result.reason?.message); return result.state; };

/** Change a mutable live table for the length of `body`, then restore it. */
function withChanged<T extends object, R>(table: T, change: (table: T) => void, body: () => R): R {
  const saved = structuredClone(table);
  try { change(table); return body(); } finally {
    for (const key of Object.keys(table)) if (!Object.hasOwn(saved, key)) delete (table as Record<string, unknown>)[key];
    Object.assign(table, saved);
  }
}

/** Remove what the alpha.4 to alpha.5 step adds for campaign and progression records, as an
 * alpha.4 build wrote the save. */
function asAlpha4(state: GameState): GameState {
  const old = structuredClone(state), campaign = old.slices.campaign as Partial<GameState['slices']['campaign']>;
  const strip = (row: object, key: string) => { delete (row as Record<string, unknown>)[key]; };
  for (const row of campaign.history ?? []) strip(row, 'qualifiedRoutes');
  for (const ending of Object.values(campaign.endings ?? {})) { strip(ending!, 'requiredWeeks'); ending!.proof.forEach(row => strip(row, 'qualifiedRoutes')); }
  if (campaign.chapters) { strip(campaign.chapters, 'requiredWeeks'); for (const achievement of Object.values(campaign.chapters.completed)) strip(achievement!, 'requiredWeeks'); }
  for (const track of Object.values(campaign.progression?.chapters ?? {})) strip(track!, 'requiredWeeks');
  for (const row of campaign.progression?.ambitionHistory ?? []) strip(row, 'qualifiedAmbitions');
  for (const achievement of Object.values(campaign.progression?.ambitions ?? {})) { strip(achievement!, 'requiredWeeks'); achievement!.proof.forEach(row => strip(row, 'qualifiedAmbitions')); }
  for (const brief of Object.values(campaign.customerBriefs ?? {})) if (brief?.specialist) strip(brief.specialist, 'proofIdentity');
  for (const team of Object.values(old.slices.company.teamCareers ?? {})) if (team?.specialty) strip(team.specialty, 'thresholdWeeks');
  delete campaign.foundingKnowledge;
  old.contentVersion = ALPHA_4; old.buildVersion = ALPHA_4;
  return old;
}

let progressed: GameState | undefined;
/** A late save a few weeks after its connected progression started, so it holds endings,
 * a legacy chapter, background chapter streaks and ambition weeks. */
function progressedSave(): GameState {
  if (!progressed) {
    let state = load('customization-034-active-published.json');
    for (let week = 0; week < 4; week++) state = step(state);
    assert.ok(state.slices.campaign.progression && state.slices.campaign.progression.ambitionHistory.length > 0);
    progressed = state;
  }
  return structuredClone(progressed);
}

test('an alpha.4 save is backfilled with the judgements and weeks its campaign records were made with, the same way every time', () => {
  assert.ok(ALPHA_5_BACKFILLS.includes(backfillAlpha5Campaign));
  for (const current of [load('connected-037-paid-published.json'), progressedSave(), createInitialState(CONTENT, 'university')]) {
    const old = asAlpha4(current);
    assert.equal(Object.hasOwn(old.slices.campaign, 'foundingKnowledge'), false);
    const first = deserializeState(envelope(old)), second = deserializeState(envelope(old));
    assert.ok(first.ok, first.ok ? '' : first.error);
    assert.equal(first.migratedFrom, ALPHA_4);
    assert.deepEqual(first.state.slices.campaign, current.slices.campaign);
    assert.deepEqual(first.state.slices.company.teamCareers, current.slices.company.teamCareers);
    assert.deepEqual(validateState(first.state), []);
    assert.deepEqual(second, first);
  }
  // The backfill uses frozen alpha.4 rules, so a later table change does not reach it.
  const old = asAlpha4(load('connected-037-paid-published.json'));
  withChanged(ENDING_RULES as Record<string, { weeks: number }>, rules => { rules.platform.weeks = 6; rules.specialist.weeks = 14; }, () => {
    const loaded = deserializeState(envelope(old));
    assert.ok(loaded.ok, loaded.ok ? '' : loaded.error);
    assert.equal(loaded.state.slices.campaign.endings.platform!.requiredWeeks, 12);
    assert.equal(loaded.state.slices.campaign.endings.specialist!.requiredWeeks, 12);
  });
});

test('earned endings, chapters and ambitions stay earned when the weeks they required change', () => {
  const state = progressedSave();
  const endings = structuredClone(state.slices.campaign.endings), chapters = structuredClone(state.slices.campaign.chapters);
  assert.ok(endings.platform && chapters?.completed['first-product']);
  withChanged(ENDING_RULES as Record<string, { weeks: number }>, rules => { rules.platform.weeks = 5; rules.specialist.weeks = 15; }, () =>
    withChanged(CHAPTERS as Record<string, { weeks: number }>, table => { for (const chapter of Object.values(table)) chapter.weeks += 2; }, () =>
      withChanged(COMPANY_AMBITIONS as Record<string, { weeks: number }>, table => { for (const ambition of Object.values(table)) ambition.weeks = 2; }, () => {
        assert.deepEqual(validateState(state), [], 'required weeks are history, not today\'s table');
        const next = step(state);
        assert.deepEqual(next.slices.campaign.endings.platform, endings.platform);
        assert.deepEqual(next.slices.campaign.chapters!.completed, chapters!.completed);
      })));
});

test('a settled campaign week keeps the routes it qualified for when today\'s criteria would judge it differently', () => {
  const state = load('connected-037-paid-published.json'), ending = state.slices.campaign.endings.platform!;
  // Stands in for a stricter rule: the stored judgement, not today's criteria, decides.
  const stricter = structuredClone(state);
  stricter.slices.campaign.endings.platform!.proof[0].serviceBps = 0;
  assert.deepEqual(validateState(stricter), []);
  // A proof row that did not qualify when it settled is still refused.
  const missed = structuredClone(state);
  missed.slices.campaign.endings.platform!.proof[0].qualifiedRoutes = missed.slices.campaign.endings.platform!.proof[0].qualifiedRoutes.filter(route => route !== 'platform');
  assert.match(validateState(missed)[0]?.message ?? '', /missed condition/);
  const short = structuredClone(state);
  short.slices.campaign.endings.platform!.requiredWeeks = ending.requiredWeeks + 1;
  assert.match(validateState(short)[0]?.message ?? '', /complete qualifying streak/);
  const unknown = structuredClone(state);
  (unknown.slices.campaign.history[0].qualifiedRoutes as string[]).push('moonshot');
  assert.match(validateState(unknown)[0]?.message ?? '', /qualification is invalid/);
});

test('adding a company world keeps every running campaign in the world it started in (bug 8)', () => {
  const extended = [...COMPANY_WORLD_IDS, 'added-market' as CompanyWorldId];
  // A seed whose world moves when a world is added: the old validator re-derived it and refused the save.
  const seed = Array.from({ length: 40 }, (_, index) => 'connected-world-' + index).find(candidate => companyWorldId(candidate) !== companyWorldId(candidate, extended))!;
  assert.ok(seed);
  let state = step(createInitialState({ ...CONTENT, opening: { ...CONTENT.opening, seed } }));
  const world = state.slices.campaign.progression!.worldId;
  assert.equal(world, companyWorldId(state.seed));
  const added = { ...COMPANY_WORLDS[world], id: 'added-market' as CompanyWorldId, name: 'An added market' };
  const ids = COMPANY_WORLD_IDS as CompanyWorldId[];
  withChanged(COMPANY_WORLDS as Record<string, unknown>, table => { table['added-market'] = added; ids.push('added-market' as CompanyWorldId); }, () => {
    try {
      assert.notEqual(companyWorldId(state.seed), world, 'the seed now maps elsewhere');
      assert.deepEqual(validateState(state), []);
      state = step(state);
      assert.equal(state.slices.campaign.progression!.worldId, world);
      // A new campaign whose seed maps to the added world starts there.
      const newcomer = step(createInitialState({ ...CONTENT, opening: { ...CONTENT.opening, seed: Array.from({ length: 80 }, (_, index) => 'added-world-' + index)
        .find(candidate => (companyWorldId(candidate) as string) === 'added-market')! } }));
      assert.equal(newcomer.slices.campaign.progression!.worldId as string, 'added-market');
      assert.deepEqual(validateState(newcomer), []);
    } finally { ids.pop(); }
  });
  // A world that is not authored is still refused.
  const invented = structuredClone(state);
  invented.slices.campaign.progression!.worldId = 'invented-market' as CompanyWorldId;
  assert.match(validateState(invented)[0]?.message ?? '', /not an authored world/);
});

test('founding knowledge, onboarding and report case counts are history when the content changes', () => {
  const university = step(createInitialState(CONTENT, 'university'));
  assert.deepEqual(university.slices.campaign.foundingKnowledge, CAMPAIGN_ORIGINS.university.knowledge);
  withChanged(CAMPAIGN_ORIGINS.university, origin => { origin.knowledge = [...origin.knowledge, 'R3']; origin.crew = []; }, () => {
    assert.deepEqual(validateState(university), [], 'the origin granted what it granted at founding');
  });
  const lost = structuredClone(university);
  lost.slices.research.completedByCompany[lost.playerCompanyId] = lost.slices.research.completedByCompany[lost.playerCompanyId].filter(id => id !== 'R1');
  lost.slices.research.completed = lost.slices.research.completed.filter(id => id !== 'R1');
  assert.ok(validateState(lost).some(issue => /Founding research is missing/.test(issue.message)));

  const late = load('connected-037-paid-published.json');
  assert.ok(Object.values(late.slices.company.staff).some(member => !member.scenarioStart) && Object.keys(late.slices.models.reports).length > 0);
  const changed: GameContent = { ...CONTENT, staff: CONTENT.staff.map(role => ({ ...role, onboardingWeeks: role.onboardingWeeks + 3 })),
    evaluation: { ...CONTENT.evaluation, cases: CONTENT.evaluation.cases + 5 } };
  assert.deepEqual(validateState(late, changed), []);
  const early = structuredClone(late), hire = Object.values(early.slices.company.staff).find(member => !member.scenarioStart)!;
  hire.readyWeek = hire.hiredWeek - 1;
  assert.ok(validateState(early).some(issue => /onboarding/.test(issue.message)));
});
