import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import * as React from 'react';
import type { ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import ts from 'typescript';
import type { GameState, JournalEntry } from '../src/contracts/types';
import { advanceWeek, canonicalStateHash, createInitialState, deserializeState, getGameView, submitCommand } from '../src/core/index';
import { getCampaignView } from '../src/modules/campaign';
import { getCompanyAmbitionView } from '../src/modules/company-progression';
import { CampaignPanel } from '../src/ui/campaign-panel';
import { JournalPanel, getJournalPage } from '../src/ui/journal-panel';

type Element = ReactElement<Record<string, unknown>>;
const elements = (node: unknown): Element[] => Array.isArray(node) ? node.flatMap(elements) : React.isValidElement(node) ? [node as Element, ...elements((node as Element).props.children)] : [];
function find(node: unknown, predicate: (element: Element) => boolean) { const result = elements(node).find(predicate); assert.ok(result, 'Expected the production navigation control'); return result; }
function invoke(callback: unknown, ...args: unknown[]) { assert.equal(typeof callback, 'function'); return Reflect.apply(callback as (...args: unknown[]) => unknown, undefined, args); }
const name = (element: Element) => typeof element.type === 'function' ? element.type.name : element.type;
const text = (node: unknown): string => Array.isArray(node) ? node.map(text).join(' ') : React.isValidElement(node) ? text((node as Element).props.children) : typeof node === 'string' || typeof node === 'number' ? String(node) : '';
const noAction = () => assert.fail('Inspecting company goals or logs must not submit a game action.');
const props = (game: GameState, canAct = true) => ({ game, view: getGameView(game), canAct, onQueue: noAction });

function retainedWorkspace() {
  type Frame = { slots: unknown[]; index: number }; const frames = new Map<string, Frame>(); let active: Frame | undefined;
  const state = (initial: unknown) => { assert.ok(active); const frame = active, index = frame.index++; if (!(index in frame.slots)) frame.slots[index] = typeof initial === 'function' ? initial() : initial; return [frame.slots[index], (update: unknown) => { frame.slots[index] = typeof update === 'function' ? update(frame.slots[index]) : update; }]; };
  const hooks = { ...React, useState: state, useId: () => state(() => 'company-test-' + frames.size + '-' + active!.index)[0] };
  const modules = new Map<string, Record<string, unknown>>();
  function load(moduleName: string) {
    const cached = modules.get(moduleName); if (cached) return cached;
    const file = new URL('../src/ui/' + moduleName + '.tsx', import.meta.url), require = createRequire(file);
    const source = readFileSync(file, 'utf8') + (moduleName === 'chapter-panel' ? '\nexport { ConnectedChapterPanel, LegacyChapterPanel };' : '');
    const code = ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true } }).outputText;
    const module = { exports: {} as Record<string, unknown> }; new Function('require', 'module', 'exports', code)((id: string) => id === 'react' ? hooks : require(id), module, module.exports);
    modules.set(moduleName, module.exports); return module.exports;
  }
  return { render(moduleName: string, component: string, current: Record<string, unknown>) { let frame = frames.get(component); if (!frame) { frame = { slots: [], index: 0 }; frames.set(component, frame); } frame.index = 0; active = frame; try { return (load(moduleName)[component] as (props: Record<string, unknown>) => unknown)(current); } finally { active = undefined; } } };
}

function settledCompany() { let game = createInitialState(); for (let index = 0; index < 4; index++) { const next = advanceWeek(game); assert.ok(next.accepted, next.reason?.message); game = next.state; } return game; }

test('Company retains four inspectable destinations with bounded exact goals and no requirement disclosures', () => {
  const game = createInitialState(), before = canonicalStateHash(game), html = renderToStaticMarkup(<CampaignPanel {...props(game, false)} />);
  assert.match(html, /id="campaign"/); assert.match(html, /id="chapters"/); assert.doesNotMatch(html, /<details\b|<summary\b/);
  for (const label of ['Chapters', 'Specialist paths', 'Long-term ambitions', 'Conditions', 'Chapter requirements', 'Progress rules', 'Founding advantage']) assert.ok(html.includes(label), label);
  for (const ambition of getCompanyAmbitionView(game)) assert.ok(html.includes(ambition.name));
  for (const route of getCampaignView(game).routes) assert.ok(html.includes(route.name));
  const ids = [...html.matchAll(/\sid="([^"]+)"/g)].map(match => match[1]); assert.equal(ids.length, new Set(ids).size);
  for (const controls of html.matchAll(/aria-controls="([^"]+)"/g)) assert.ok(ids.includes(controls[1]), controls[1]);
  assert.match(html, /disabled=""[^>]*>Pin this goal/);
  assert.equal(canonicalStateHash(game), before);
});

test('Company top-level view changes retain the mounted chapter and ambition owners', () => {
  const game = createInitialState(), ui = retainedWorkspace(); let body = ui.render('campaign-panel', 'CampaignPanel', props(game));
  for (const view of ['ambitions', 'conditions', 'specialist', 'chapters']) {
    invoke(find(body, node => name(node) === 'WorkspaceTabs').props.onChange, view); body = ui.render('campaign-panel', 'CampaignPanel', props(game));
    const panels = elements(body).filter(node => node.props.role === 'tabpanel');
    assert.equal(panels.length, 4); assert.equal(panels.filter(node => !node.props.hidden).length, 1);
    assert.equal(find(body, node => name(node) === 'WorkspaceTabs').props.value, view);
    assert.ok(elements(body).some(node => name(node) === 'ChapterPanel')); assert.ok(elements(body).some(node => name(node) === 'CampaignAmbitions'));
    assert.ok(panels.every(node => node.props.tabIndex === 0));
  }
});

test('chapter inspection keeps exact pin identity and remains available in read-only and legacy campaigns', () => {
  const game = createInitialState(), before = canonicalStateHash(game), ui = retainedWorkspace();
  let body = ui.render('chapter-panel', 'ConnectedChapterPanel', props(game, false));
  const select = () => find(body, node => node.type === 'select' && node.props.id === 'company-chapter');
  assert.notEqual(select().props.disabled, true); invoke(select().props.onChange, { target: { value: 'frontier-lab' } });
  body = ui.render('chapter-panel', 'ConnectedChapterPanel', props(game, false));
  const goal = find(body, node => name(node) === 'CompanyGoalDetail'); assert.equal(goal.props.goalId, 'frontier-lab');
  const action = goal.props.action as Element; assert.deepEqual(action.props.payload, { kind: 'select_chapter', chapterId: 'frontier-lab' }); assert.equal(action.props.canAct, false);
  invoke(select().props.onChange, { target: { value: 'unavailable-chapter' } }); body = ui.render('chapter-panel', 'ConnectedChapterPanel', props(game));
  assert.match(text(body), /This exact chapter is unavailable/); assert.ok(!elements(body).some(node => name(node) === 'CompanyGoalDetail'));
  const legacy = structuredClone(game); delete legacy.slices.campaign.progression;
  body = ui.render('chapter-panel', 'LegacyChapterPanel', props(legacy, false));
  assert.notEqual(select().props.disabled, true); assert.equal(elements(select()).filter(node => node.type === 'option').length, 4);
  assert.equal(canonicalStateHash(game), before);
});

test('requirements page every exact criterion and keep per-goal pages through view and goal changes', () => {
  const game = createInitialState(), route = getCampaignView(game).routes.find(row => row.id === 'platform')!, ui = retainedWorkspace();
  const current = { goalId: route.id, name: route.name, description: route.description, status: 'Unfinished', streak: route.streak, weeks: route.requiredWeeks, criteria: route.criteria, rules: 'Automatic progress' };
  let body = ui.render('company-goal-detail', 'CompanyGoalDetail', current); const seen: string[] = [];
  for (let page = 0; page < Math.ceil(route.criteria.length / 2); page++) {
    const rows = elements(body).filter(node => Boolean(node.props['data-criterion-id'])); assert.ok(rows.length <= 2); seen.push(...rows.map(node => String(node.props['data-criterion-id'])));
    invoke(find(body, node => name(node) === 'WorkspacePager').props.onChange, page + 1); body = ui.render('company-goal-detail', 'CompanyGoalDetail', current);
  }
  assert.deepEqual(seen, route.criteria.map(row => row.id));
  invoke(find(body, node => name(node) === 'WorkspaceTabs').props.onChange, 'rules');
  body = ui.render('company-goal-detail', 'CompanyGoalDetail', current); assert.equal(find(body, node => name(node) === 'WorkspaceTabs').props.value, 'rules');
  ui.render('company-goal-detail', 'CompanyGoalDetail', { ...current, goalId: 'another-goal' });
  body = ui.render('company-goal-detail', 'CompanyGoalDetail', current);
  assert.equal(find(body, node => name(node) === 'WorkspacePager').props.page, Math.ceil(route.criteria.length / 2) - 1);
});

test('specialist and ending choices remain exact after refresh and initialize without replacing explicit missing selections', () => {
  const game = createInitialState(), ui = retainedWorkspace(), pending = structuredClone(game); delete pending.slices.campaign.progression;
  let body = ui.render('company-progression-panel', 'CompanySpecialistAmbitions', { game: pending }); assert.match(text(body), /initializes company progression/);
  body = ui.render('company-progression-panel', 'CompanySpecialistAmbitions', { game }); assert.equal(find(body, node => name(node) === 'CompanyGoalDetail').props.goalId, 'efficient-provider');
  invoke(find(body, node => node.type === 'select').props.onChange, { target: { value: 'silicon-supplier' } });
  body = ui.render('company-progression-panel', 'CompanySpecialistAmbitions', { game: structuredClone(game) }); assert.equal(find(body, node => name(node) === 'CompanyGoalDetail').props.goalId, 'silicon-supplier');
  invoke(find(body, node => node.type === 'select').props.onChange, { target: { value: 'missing-path' } });
  body = ui.render('company-progression-panel', 'CompanySpecialistAmbitions', { game }); assert.match(text(body), /This exact specialist path is unavailable/);
  body = ui.render('campaign-panel', 'CampaignAmbitions', { game }); invoke(find(body, node => node.type === 'select').props.onChange, { target: { value: 'specialist' } });
  body = ui.render('campaign-panel', 'CampaignAmbitions', { game: structuredClone(game) }); assert.equal(find(body, node => name(node) === 'CompanyGoalDetail').props.goalId, 'specialist');
});

test('journal entry anchors preserve older page identity when new events arrive and never replace a missing record', () => {
  const entries: JournalEntry[] = Array.from({ length: 9 }, (_, index) => ({ id: 'event-' + index, week: 9 - index, category: 'system', message: 'Exact event ' + index }));
  const first = getJournalPage(entries, 'event-3'); assert.deepEqual(first.entries.map(row => row.id), ['event-3', 'event-4', 'event-5']);
  const after = getJournalPage([{ id: 'new', week: 10, category: 'system', message: 'New event' }, ...entries], 'event-3');
  assert.equal(after.start, 4); assert.deepEqual(after.entries, first.entries);
  assert.equal(getJournalPage(entries.filter(row => row.id !== 'event-3'), 'event-3').missing, true); assert.equal(getJournalPage([], undefined).missing, false);
});

test('journal pages retain exact recorded events across tabs and live weekly updates with no duplicate full history', () => {
  const game = settledCompany(), before = canonicalStateHash(game), ui = retainedWorkspace(); assert.ok(game.journal.length > 3);
  let body = ui.render('journal-panel', 'JournalPanel', { game });
  invoke(find(body, node => node.type === 'button' && text(node) === 'Older').props.onClick); body = ui.render('journal-panel', 'JournalPanel', { game });
  const ids = () => elements(body).filter(node => Boolean(node.props['data-journal-id'])).map(node => String(node.props['data-journal-id']));
  const older = ids(); assert.equal(older.length, 3);
  invoke(find(body, node => name(node) === 'WorkspaceTabs').props.onChange, 'queued'); body = ui.render('journal-panel', 'JournalPanel', { game });
  invoke(find(body, node => name(node) === 'WorkspaceTabs').props.onChange, 'events'); const next = advanceWeek(game); assert.ok(next.accepted);
  body = ui.render('journal-panel', 'JournalPanel', { game: next.state }); assert.deepEqual(ids(), older);
  const missing = structuredClone(next.state); missing.journal = missing.journal.filter(row => row.id !== older[0]);
  body = ui.render('journal-panel', 'JournalPanel', { game: missing }); assert.match(text(body), /exact event that anchored this page is no longer/); assert.deepEqual(ids(), []);
  const html = renderToStaticMarkup(<JournalPanel game={game} />); assert.doesNotMatch(html, /<details\b|<summary\b/); assert.equal((html.match(/data-journal-id=/g) ?? []).length, 3);
  assert.equal(canonicalStateHash(game), before);
});

test('week details preserve the exact selected settlement and queue status remains visible outside its view', () => {
  const game = settledCompany(), ui = retainedWorkspace(); const accepted = submitCommand(game, { kind: 'select_chapter', chapterId: 'first-product' }); assert.ok(accepted.accepted, accepted.reason?.message);
  let body = ui.render('journal-panel', 'JournalPanel', { game: accepted.state });
  assert.match(text(find(body, node => node.props.className === 'journal-queue-status')).replace(/\s+/g, ' '), new RegExp('1 action queued for Week ' + (game.week + 1)));
  const queueRecord = find(body, node => Boolean(node.props['data-command-id'])); assert.equal(queueRecord.props['data-command-id'], accepted.state.queuedCommands.find(command => command.companyId === game.playerCompanyId)!.id);
  invoke(find(body, node => name(node) === 'WorkspaceTabs').props.onChange, 'week'); body = ui.render('journal-panel', 'JournalPanel', { game });
  assert.equal(find(body, node => Boolean(node.props['data-tick-week'])).props['data-tick-week'], game.lastTick!.week);
  const next = advanceWeek(game); assert.ok(next.accepted); body = ui.render('journal-panel', 'JournalPanel', { game: next.state });
  assert.match(text(body), new RegExp('phase report for Week ' + game.lastTick!.week + ' is no longer stored'));
  assert.ok(!elements(body).some(node => Boolean(node.props['data-tick-week'])));
  invoke(find(body, node => node.type === 'select' && String(node.props.id).endsWith('-tick')).props.onChange, { target: { value: String(next.state.lastTick!.week) } });
  body = ui.render('journal-panel', 'JournalPanel', { game: next.state }); assert.equal(find(body, node => Boolean(node.props['data-tick-week'])).props['data-tick-week'], next.state.lastTick!.week);
  assert.ok(elements(find(body, node => node.type === 'tbody')).filter(node => node.type === 'tr').length <= 4);
});


test('earning other endings never labels the selected unfinished Frontier ambition as unlocked', () => {
  const loaded = deserializeState(readFileSync(new URL('./fixtures/connected-037-paid-published.json', import.meta.url), 'utf8'));
  assert.ok(loaded.ok, loaded.ok ? undefined : loaded.error); const game = loaded.state;
  const campaign = getCampaignView(game); assert.ok(campaign.completedCount > 0);
  assert.equal(campaign.routes.find(route => route.id === 'frontier')!.achievedWeek, null);
  const ui = retainedWorkspace(); let body = ui.render('campaign-panel', 'CampaignAmbitions', { game });
  invoke(find(body, node => node.type === 'select').props.onChange, { target: { value: 'frontier' } });
  body = ui.render('campaign-panel', 'CampaignAmbitions', { game });
  const frontier = find(body, node => name(node) === 'CompanyGoalDetail'); assert.equal(frontier.props.reward, undefined);
  assert.doesNotMatch(String(frontier.props.status), /Earned/);
  const earned = campaign.routes.find(route => route.achievedWeek !== null)!;
  invoke(find(body, node => node.type === 'select').props.onChange, { target: { value: earned.id } });
  body = ui.render('campaign-panel', 'CampaignAmbitions', { game });
  assert.match(text(find(body, node => name(node) === 'CompanyGoalDetail').props.reward), /This ending is unlocked/);
});
