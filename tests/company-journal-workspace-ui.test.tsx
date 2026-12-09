import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { renderToStaticMarkup } from 'react-dom/server';
import type { GameState, JournalEntry } from '../src/contracts/types';
import { advanceWeek, canonicalStateHash, createInitialState, deserializeState, getGameView, submitCommand } from '../src/core/index';
import { getCampaignView } from '../src/modules/campaign';
import { getCompanyAmbitionView } from '../src/modules/company-progression';
import { CampaignPanel } from '../src/ui/campaign-panel';
import { selectAmbitionGoals, selectChapterGoals, selectGoalsNextStep } from '../src/ui/goals-model';
import { filterJournal, JournalPanel } from '../src/ui/journal-panel';
import { elements, find, invoke, retainedModule, text } from './helpers/retained-hooks';

const noAction = () => assert.fail('Reading goals or the journal must not submit a game action.');
const props = (game: GameState, canAct = true) => ({ game, view: getGameView(game), canAct, onQueue: noAction });
function settledCompany() {
  let game = createInitialState();
  for (let index = 0; index < 4; index++) { const next = advanceWeek(game); assert.ok(next.accepted, next.reason?.message); game = next.state; }
  return game;
}

test('Goals is one page: the next step first, then every chapter, path and ambition as a row, with one title', () => {
  const game = createInitialState(), before = canonicalStateHash(game);
  const html = renderToStaticMarkup(<CampaignPanel {...props(game, false)} />);
  assert.equal((html.match(/<h2/g) ?? []).length, 1, 'one page title');
  assert.doesNotMatch(html, /role="tablist"|<select/);
  const order = ['YOUR NEXT STEP', 'id="goals-chapters"', 'id="goals-paths"', 'id="goals-ambitions"', 'id="goals-conditions"'].map(marker => html.indexOf(marker));
  assert.ok(order.every(index => index >= 0)); assert.deepEqual([...order].sort((a, b) => a - b), order);
  for (const ambition of getCompanyAmbitionView(game)) assert.ok(html.includes(ambition.name), ambition.name);
  for (const route of getCampaignView(game).routes) assert.ok(html.includes(route.name), route.name);
  const ids = [...html.matchAll(/\sid="([^"]+)"/g)].map(match => match[1]); assert.equal(ids.length, new Set(ids).size);
  assert.match(html, /disabled=""[^>]*>Pin this goal/);
  assert.equal(canonicalStateHash(game), before);
});

test('the next step names the open requirement and links to where the player does it, and its row starts open', () => {
  const game = createInitialState(), next = selectGoalsNextStep(game);
  assert.ok(next); assert.ok(next.requirement.length > 0);
  const html = renderToStaticMarkup(<CampaignPanel {...props(game)} />);
  const top = html.slice(html.indexOf('goals-next-step'), html.indexOf('id="goals-chapters"'));
  assert.ok(top.includes(next.goal.name));
  if (next.link) assert.ok(top.includes('href="' + next.link.href + '"'), 'the next step links to its destination');
  assert.match(html, new RegExp('<details class="goal-row" open="" data-goal-id="' + next.goal.id + '"'));
  assert.equal((html.match(/<details class="goal-row" open=""/g) ?? []).length, 1, 'only the next-step row starts open');
});

test('earned goals keep their earned label and an unfinished ambition never reads as earned', () => {
  const loaded = deserializeState(readFileSync(new URL('./fixtures/connected-037-paid-published.json', import.meta.url), 'utf8'));
  assert.ok(loaded.ok, loaded.ok ? undefined : loaded.error); const game = loaded.state;
  const ambitions = selectAmbitionGoals(game), frontier = ambitions.find(goal => goal.id === 'frontier');
  assert.ok(frontier); assert.equal(frontier.earnedWeek, null);
  const html = renderToStaticMarkup(<CampaignPanel {...props(game)} />);
  const row = html.slice(html.indexOf('data-goal-id="frontier"'));
  assert.doesNotMatch(row.slice(0, row.indexOf('</summary>')), /Earned/);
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
  const ui = retainedModule('journal-panel'), before = canonicalStateHash(game);
  const render = () => ui.render('JournalTimeline', { game });
  let body = render();
  const shown = () => elements(body).filter(node => Boolean(node.props['data-journal-id'])).length;
  assert.equal(shown(), Math.min(10, game.journal.length));
  if (game.journal.length > 10) {
    invoke(find(body, node => node.props.className === 'journal-more').props.onClick); body = render();
    assert.equal(shown(), Math.min(20, game.journal.length));
  }
  const finance = find(body, node => node.type === 'button' && text(node) === 'Money');
  invoke(finance.props.onClick); body = render();
  assert.equal(find(body, node => node.type === 'button' && text(node) === 'Money').props['aria-pressed'], true);
  const rows = elements(body).filter(node => Boolean(node.props['data-journal-id']));
  const finances = game.journal.filter(entry => entry.category === 'finance').length;
  assert.equal(rows.length, Math.min(20, finances));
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
  const ui = retainedModule('journal-panel'), body = ui.render('JournalTimeline', { game: accepted.state, canAct: true, onWithdraw: (id: string) => withdrawn.push(id) });
  invoke(find(body, node => node.type === 'button' && String(node.props['aria-label']).startsWith('Withdraw')).props.onClick);
  assert.deepEqual(withdrawn, [accepted.state.queuedCommands.find(command => command.companyId === game.playerCompanyId)!.id]);
});
