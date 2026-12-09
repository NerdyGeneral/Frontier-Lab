import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { renderToStaticMarkup } from 'react-dom/server';
import type { GameState, JournalEntry } from '../src/contracts/types';
import { advanceWeek, canonicalStateHash, createInitialState, deserializeState, getGameView, submitCommand } from '../src/core/index';
import { getCampaignView } from '../src/modules/campaign';
import { getCompanyAmbitionView } from '../src/modules/company-progression';
import { CampaignPanel, GOALS_TABS, goalsPartId, goalsTabFor } from '../src/ui/campaign-panel';
import { selectAmbitionGoals, selectChapterGoals, selectGoalsNextStep, selectPathGoals } from '../src/ui/goals-model';
import { FitPager } from '../src/ui/fit-page';
import { filterJournal, JournalPanel } from '../src/ui/journal-panel';
import { elements, find, invoke, retainedModule, text } from './helpers/retained-hooks';

/** `useFitPage` for a window that holds `size` rows: the paging without a layout to measure. */
function fixedPages(size: number) {
  let starts = [0], key = '';
  return { FitPager, useFitPage: ({ count, resetKey = '' }: { count: number; resetKey?: string }) => {
    if (resetKey !== key) { key = resetKey; starts = [0]; }
    const start = Math.min(starts[starts.length - 1], Math.max(0, count - 1)), end = Math.min(count, start + size);
    return [{ current: null }, { start, shown: size, label: `${start + 1}–${end} of ${count}`,
      previous: starts.length > 1 ? () => { starts = starts.slice(0, -1); } : null, next: end < count ? () => { starts = [...starts, end]; } : null }];
  } };
}

const noAction = () => assert.fail('Reading goals or the journal must not submit a game action.');
const props = (game: GameState, canAct = true) => ({ game, view: getGameView(game), canAct, onQueue: noAction });
function settledCompany() {
  let game = createInitialState();
  for (let index = 0; index < 4; index++) { const next = advanceWeek(game); assert.ok(next.accepted, next.reason?.message); game = next.state; }
  return game;
}

test('Goals is one page: the next step first, then one row of tabs with every chapter, path and ambition as a row, with one title', () => {
  const game = createInitialState(), before = canonicalStateHash(game);
  const html = renderToStaticMarkup(<CampaignPanel {...props(game, false)} />);
  assert.equal((html.match(/<h2/g) ?? []).length, 1, 'one page title');
  assert.doesNotMatch(html, /<select/);
  assert.equal((html.match(/role="tablist"/g) ?? []).length, 1, 'one row of tabs, with no tabs inside a tab');
  const order = ['YOUR NEXT STEP', 'role="tablist"', 'id="goals-chapters"', 'id="goals-paths"', 'id="goals-ambitions"', 'id="goals-conditions"'].map(marker => html.indexOf(marker));
  assert.ok(order.every(index => index >= 0)); assert.deepEqual([...order].sort((a, b) => a - b), order);
  // Each tab carries the count its part's heading had; the first one is open and the rest stay mounted behind theirs.
  const tabs = [...html.matchAll(/role="tab" id="([^"]+)" aria-selected="(true|false)" aria-controls="([^"]+)"[^>]*>(.*?)<\/button>/g)]
    .map(match => ({ id: match[1], open: match[2] === 'true', part: match[3], label: match[4].replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim() }));
  const chapters = selectChapterGoals(game), ambitions = selectAmbitionGoals(game), paths = selectPathGoals(game);
  assert.deepEqual(tabs.map(tab => tab.label), ['Chapters 0 of ' + chapters.length + ' earned', 'Specialist paths ' + (paths.length ? '0 of ' + paths.length + ' earned' : 'Not started'),
    'Long-term ambitions 0 of ' + ambitions.length + ' earned', 'Campaign conditions']);
  assert.deepEqual(tabs.map(tab => tab.part), GOALS_TABS.map(tab => goalsPartId(tab.id)));
  assert.deepEqual(tabs.map(tab => tab.id), GOALS_TABS.map(tab => goalsPartId(tab.id) + '-tab'));
  assert.deepEqual(tabs.map(tab => tab.open), [true, false, false, false]);
  const parts = [...html.matchAll(/<section class="goals-part" id="([^"]+)" role="tabpanel" aria-labelledby="([^"]+)"( hidden="")?>/g)];
  assert.deepEqual(parts.map(match => match[1]), ['goals-chapters', 'goals-paths', 'goals-ambitions', 'goals-conditions'], 'every part keeps its anchor id');
  assert.deepEqual(parts.map(match => match[2]), tabs.map(tab => tab.id));
  assert.deepEqual(parts.map(match => !match[3]), [true, false, false, false], 'only the open tab shows its part');
  for (const tab of GOALS_TABS) assert.ok(html.includes('<h3 id="' + goalsPartId(tab.id) + '-title">' + tab.title + '</h3>'), tab.title + ' keeps its heading for screen readers');
  assert.match(html, /<header class="visually-hidden"><h3 id="goals-ambitions-title">Long-term ambitions<\/h3><span>0 of \d+ endings earned<\/span><\/header>/);
  for (const ambition of getCompanyAmbitionView(game)) assert.ok(html.includes(ambition.name), ambition.name);
  for (const route of getCampaignView(game).routes) assert.ok(html.includes(route.name), route.name);
  const ids = [...html.matchAll(/\sid="([^"]+)"/g)].map(match => match[1]); assert.equal(ids.length, new Set(ids).size);
  assert.match(html, /disabled=""[^>]*>Pin this goal/);
  assert.equal(canonicalStateHash(game), before);
});

test('Goals opens on the tab that holds the next step: ambitions once every chapter is earned', () => {
  const game = createInitialState(), progression = game.slices.campaign.progression;
  assert.ok(progression, 'a new lab tracks every chapter');
  assert.equal(goalsTabFor(selectGoalsNextStep(game)), 'chapters');
  for (const chapter of selectChapterGoals(game)) progression.chapters[chapter.id as keyof typeof progression.chapters] = { requiredWeeks: chapter.weeks, progress: [], achievement: { earnedWeek: 1, proof: [] } };
  const next = selectGoalsNextStep(game);
  assert.equal(next?.goal.kind, 'ambition'); assert.equal(goalsTabFor(next), 'ambitions'); assert.equal(goalsTabFor(null), 'chapters');
  const html = renderToStaticMarkup(<CampaignPanel {...props(game)} />);
  assert.match(html, /role="tab" id="goals-ambitions-tab" aria-selected="true"/);
  assert.match(html, /<section class="goals-part" id="goals-ambitions" role="tabpanel" aria-labelledby="goals-ambitions-tab">/);
  assert.equal((html.match(/<section class="goals-part"[^>]*hidden=""/g) ?? []).length, 3, 'chapters, paths and conditions stay mounted behind their tabs');
  assert.match(html, new RegExp('role="tab" id="goals-chapters-tab" aria-selected="false"[^>]*>Chapters<small>' + selectChapterGoals(game).length + ' of ' + selectChapterGoals(game).length + ' earned</small>'));
});

test('the next step names the open requirement and links to where the player does it, and its row starts open', () => {
  const game = createInitialState(), next = selectGoalsNextStep(game);
  assert.ok(next); assert.ok(next.requirement.length > 0);
  const html = renderToStaticMarkup(<CampaignPanel {...props(game)} />);
  const top = html.slice(html.indexOf('goals-next-step'), html.indexOf('id="goals-chapters"'));
  assert.ok(top.includes(next.goal.name));
  if (next.link) assert.ok(top.includes('href="' + next.link.href + '"'), 'the next step links to its destination');
  // Each tab is a list with one goal's requirements beside it; the next step's goal is the one its tab opens on.
  assert.match(html, new RegExp('<li data-selected="true" data-record-id="' + next.goal.id + '"><button type="button" class="side-detail-row" aria-expanded="true"'));
  assert.match(html, new RegExp('id="goal-' + next.goal.kind + '-' + next.goal.id + '"'));
  assert.equal((html.match(/<li data-selected="true"/g) ?? []).length, 3, 'chapters, paths and ambitions each open on one goal');
});

test('earned goals keep their earned label and an unfinished ambition never reads as earned', () => {
  const loaded = deserializeState(readFileSync(new URL('./fixtures/connected-037-paid-published.json', import.meta.url), 'utf8'));
  assert.ok(loaded.ok, loaded.ok ? undefined : loaded.error); const game = loaded.state;
  const ambitions = selectAmbitionGoals(game), frontier = ambitions.find(goal => goal.id === 'frontier');
  assert.ok(frontier); assert.equal(frontier.earnedWeek, null);
  const html = renderToStaticMarkup(<CampaignPanel {...props(game)} />);
  const row = html.slice(html.indexOf('data-goal-id="frontier"'));
  assert.doesNotMatch(row.slice(0, row.indexOf('</button>')), /Earned/);
  const earned = ambitions.find(goal => goal.earnedWeek !== null);
  assert.ok(earned); assert.match(html, new RegExp('data-goal-id="' + earned.id + '" data-earned="true"'));
  assert.ok(selectChapterGoals(game).length > 0);
});

test('the journal filters by category, week and text, newest first', () => {
  const entries: JournalEntry[] = [
    { id: 'a', week: 1, category: 'finance', message: 'Paid rent' }, { id: 'b', week: 2, category: 'command', message: 'Hired a researcher' },
    { id: 'c', week: 2, category: 'finance', message: 'Received revenue' }, { id: 'd', week: 3, category: 'market', message: 'Rival launched' },
  ];
  assert.deepEqual(filterJournal(entries, { category: 'all', week: 'all', query: '' }).map(row => row.id), ['d', 'c', 'b', 'a']);
  assert.deepEqual(filterJournal(entries, { category: 'finance', week: 'all', query: '' }).map(row => row.id), ['c', 'a']);
  assert.deepEqual(filterJournal(entries, { category: 'all', week: 2, query: '' }).map(row => row.id), ['c', 'b']);
  assert.deepEqual(filterJournal(entries, { category: 'all', week: 'all', query: 'RIVAL' }).map(row => row.id), ['d']);
});

test('the journal timeline pages older events in place, and category buttons narrow it without a dropdown', () => {
  let game = settledCompany();
  for (let index = 0; index < 6; index++) { const next = advanceWeek(game); assert.ok(next.accepted); game = next.state; }
  const ui = retainedModule('journal-panel', { './fit-page': fixedPages(10) }), before = canonicalStateHash(game);
  const render = () => ui.render('JournalTimeline', { game });
  let body = render();
  const ids = () => elements(body).filter(node => Boolean(node.props['data-journal-id'])).map(node => node.props['data-journal-id']);
  const first = ids();
  assert.equal(first.length, Math.min(10, game.journal.length));
  if (game.journal.length > 10) {
    // Next shows the following page in the same place; Previous returns to the page you left.
    const pager = () => find(body, node => node.type === FitPager).props.page as { next: (() => void) | null; previous: (() => void) | null };
    assert.equal(pager().previous, null);
    invoke(pager().next); body = render();
    assert.equal(ids().length, Math.min(10, game.journal.length - 10));
    assert.ok(ids().every(id => !first.includes(id)));
    invoke(pager().previous); body = render();
    assert.deepEqual(ids(), first);
  }
  const finance = find(body, node => node.type === 'button' && text(node) === 'Money');
  invoke(finance.props.onClick); body = render();
  assert.equal(find(body, node => node.type === 'button' && text(node) === 'Money').props['aria-pressed'], true);
  const rows = elements(body).filter(node => Boolean(node.props['data-journal-id']));
  const finances = game.journal.filter(entry => entry.category === 'finance').length;
  assert.equal(rows.length, Math.min(10, finances));
  assert.match(text(find(body, node => node.props.role === 'status')), new RegExp(finances + ' of ' + game.journal.length));
  assert.equal(canonicalStateHash(game), before);
});

test('queued changes sit above the timeline with a Withdraw button, and the settlement report folds below', () => {
  const game = settledCompany(), accepted = submitCommand(game, { kind: 'select_chapter', chapterId: 'first-product' });
  assert.ok(accepted.accepted, accepted.reason?.message);
  const withdrawn: string[] = [];
  const html = renderToStaticMarkup(<JournalPanel game={accepted.state} canAct onWithdraw={id => withdrawn.push(id)} />);
  assert.match(html, new RegExp('Queued for Week ' + (game.week + 1) + ' · 1 change'));
  assert.match(html, /aria-label="Withdraw [^"]+"[^>]*>Withdraw/);
  assert.ok(html.indexOf('Queued for Week') < html.indexOf('data-journal-id'));
  assert.match(html, new RegExp('Week ' + accepted.state.lastTick!.week + ' settlement report'));
  const ui = retainedModule('journal-panel', { './fit-page': fixedPages(10) }), body = ui.render('JournalTimeline', { game: accepted.state, canAct: true, onWithdraw: (id: string) => withdrawn.push(id) });
  invoke(find(body, node => node.type === 'button' && String(node.props['aria-label']).startsWith('Withdraw')).props.onClick);
  assert.deepEqual(withdrawn, [accepted.state.queuedCommands.find(command => command.companyId === game.playerCompanyId)!.id]);
});
