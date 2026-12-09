import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { CONTENT } from '../src/content/catalog';
import type { CommandPayload, GameState } from '../src/contracts/types';
import { advanceWeek, canonicalStateHash, createInitialState, getGameView, submitCommand } from '../src/core/index';
import { deserializeState } from '../src/core/snapshot';
import { resolveStudioHash } from '../src/core/studio-navigation';
import { getStaffingComparison } from '../src/modules/ai-staff';
import { AiStaffPanel, getAiStaffLines } from '../src/ui/ai-staff-panel';
import { FabQualificationTest, getQualificationCandidates, getQualificationHistory, qualificationOutcome } from '../src/ui/fab-qualification-test';
import { ModelSlotCard } from '../src/ui/model-slot-card';
import { PeoplePanel, teamTabFor } from '../src/ui/panels';
import { StudioFleetSelectionProvider, StudioIndustrySelectionProvider, StudioStaffingSelectionProvider } from '../src/ui/studio-interaction-context';

const noAction = () => assert.fail('Rendering must not submit or navigate.');
const textOnly = (html: string) => html.replace(/<[^>]*>/g, ' ').replace(/&amp;/g, '&').replace(/\s+/g, ' ');

function fixture(file: string) {
  const directory = typeof __dirname === 'string' ? join(__dirname, 'fixtures') : join(process.cwd(), 'tests', 'fixtures');
  const result = deserializeState(readFileSync(join(directory, file), 'utf8'));
  assert.ok(result.ok, result.ok ? undefined : result.error);
  return result.state;
}
function queue(state: GameState, payload: CommandPayload, id: string) {
  const result = submitCommand(state, payload, CONTENT, id);
  assert.ok(result.accepted, result.reason?.message);
  return result.state;
}

test('Team compares each hire with its AI staff in the same weekly units', () => {
  const game = createInitialState(), before = canonicalStateHash(game);
  const rows = getStaffingComparison(game), lines = getAiStaffLines(rows);
  const roles = rows.filter(row => row.ai).map(row => row.role);
  assert.ok(roles.length >= 2, 'The research assistant and data curator are AI staff.');
  for (const role of roles) {
    const pair = lines.filter(line => line.role === role);
    assert.deepEqual(pair.map(line => line.kind), ['human', 'ai']);
    assert.ok(pair[0].outputPerWeek > 0 && pair[0].costPerWeekCents > 0);
    assert.ok(pair[1].limiter.length > 0, 'An unavailable AI option says what is missing.');
  }
  const html = renderToStaticMarkup(<PeoplePanel game={game} view={getGameView(game)} canAct onQueue={noAction} />);
  assert.match(html, /id="ai-staff"/);
  assert.match(html, /<section class="team-part ai-staff" id="ai-staff" role="tabpanel" aria-labelledby="ai-staff-tab" hidden=""/, 'AI staff stays mounted behind its tab');
  assert.match(html, /Hiring compared with AI staff, per week/);
  assert.match(html, /data-ai-staff="research-assistant"/);
  assert.match(html, /data-ai-staff="data-curator"/);
  const text = textOnly(html);
  assert.match(text, /Output \/ week Cost \/ week Cost per point Limited by/);
  assert.match(text, /Research the Research assistant discovery first/);
  assert.match(text, /Research the Deduplication discovery first/);
  assert.match(text, /Run supervisor/);
  assert.doesNotMatch(text, /maintenance/i);
  assert.equal(canonicalStateHash(game), before);
});

test('Team is one row of tabs: People and AI staff keep their anchors, and each link opens the tab that holds its target', () => {
  const game = createInitialState(), before = canonicalStateHash(game);
  const props = { game, view: getGameView(game), canAct: true, onQueue: noAction };
  const tabs = (html: string) => [...html.matchAll(/role="tab" id="([^"]+)" aria-selected="(true|false)" aria-controls="([^"]+)"[^>]*>([^<]+)<\/button>/g)]
    .map(match => (match[2] === 'true' ? '*' : '') + match[4] + ' ' + match[1] + ' > ' + match[3]);
  const openParts = (html: string) => [...html.matchAll(/<section class="team-part[^"]*" id="([^"]+)" role="tabpanel" aria-labelledby="[^"]+"( hidden="")?/g)].filter(match => !match[2]).map(match => match[1]);
  const plain = renderToStaticMarkup(<PeoplePanel {...props} />);
  assert.equal((plain.match(/role="tablist"/g) ?? []).length, 1, 'one row of tabs, with no tabs inside a tab');
  assert.deepEqual(tabs(plain), ['*People people-tab > people', 'AI staff ai-staff-tab > ai-staff']);
  assert.deepEqual(openParts(plain), ['people'], 'Team opens on People');
  assert.match(plain, /<section class="team-part" id="people" role="tabpanel" aria-labelledby="people-tab" tabindex="-1"><h3 class="visually-hidden">People<\/h3>/);
  assert.match(plain, /<section class="team-part ai-staff" id="ai-staff" role="tabpanel" aria-labelledby="ai-staff-tab" hidden="" tabindex="-1"><h3 class="visually-hidden">AI staff<\/h3>/);
  assert.ok(plain.indexOf('role="tablist"') < plain.indexOf('id="people"') && plain.indexOf('id="people"') < plain.indexOf('id="ai-staff"'), 'the tabs come first, then both parts');
  assert.equal((plain.match(/ id="(?:people|ai-staff)"/g) ?? []).length, 2, 'each anchor exists once');
  assert.match(plain, /Hiring compared with AI staff, per week/, 'the closed tab keeps its content mounted');
  assert.match(plain, /Hire employee/);

  // A link to an AI staff role opens AI staff; a hiring or assignment request opens People; the newer request wins.
  assert.equal(teamTabFor(null, null), 'people');
  assert.equal(teamTabFor(4, null), 'people');
  assert.equal(teamTabFor(null, 4), 'ai-staff');
  assert.equal(teamTabFor(3, 4), 'ai-staff');
  assert.equal(teamTabFor(5, 4), 'people');
  const target = resolveStudioHash('#applied-research/research-assistant');
  assert.equal(target?.panel, 'people'); assert.deepEqual(target?.intent, { kind: 'slot-application', slotId: 'research-assistant' });
  const role = renderToStaticMarkup(<StudioFleetSelectionProvider value={{ kind: 'slot-application', slotId: 'research-assistant', intentId: 2 }}><PeoplePanel {...props} /></StudioFleetSelectionProvider>);
  assert.deepEqual(openParts(role), ['ai-staff'], 'the research assistant link opens the tab that holds it');
  assert.deepEqual(tabs(role), ['People people-tab > people', '*AI staff ai-staff-tab > ai-staff']);
  assert.match(role, /<section class="ai-staff-role" aria-label="Research assistant" tabindex="-1" data-ai-staff="research-assistant">/);
  const hire = renderToStaticMarkup(<StudioFleetSelectionProvider value={{ kind: 'slot-application', slotId: 'research-assistant', intentId: 2 }}>
    <StudioStaffingSelectionProvider value={{ intentId: 3, mode: 'hire', role: 'infrastructure' }}><PeoplePanel {...props} /></StudioStaffingSelectionProvider></StudioFleetSelectionProvider>);
  assert.deepEqual(openParts(hire), ['people'], 'a later hiring request opens People again');
  const other = renderToStaticMarkup(<StudioFleetSelectionProvider value={{ kind: 'slot', slotId: 'research-assistant', intentId: 9 }}><PeoplePanel {...props} /></StudioFleetSelectionProvider>);
  assert.deepEqual(openParts(other), ['people'], 'a link meant for the Models screen does not move Team');
  assert.equal(canonicalStateHash(game), before);
});

test('the fab automation slot carries the qualification test, locked until its discovery', () => {
  const game = createInitialState();
  const html = renderToStaticMarkup(<ModelSlotCard game={game} canAct={false} onQueue={noAction} slotId="fabs.automation" />);
  assert.match(html, /data-fab-qualification=""/);
  const text = textOnly(html);
  assert.match(text, /Fab qualification test/);
  assert.match(text, /at least 70% useful and no safety violations/);
  assert.match(html, /<a href="#technology\/IND7">Robotic fabrication<\/a>/);
  assert.match(text, /No runs yet/);
  assert.doesNotMatch(html, /#sandboxes-trials/);
  const other = renderToStaticMarkup(<ModelSlotCard game={game} canAct={false} onQueue={noAction} slotId="research-assistant" />);
  assert.doesNotMatch(other, /data-fab-qualification/);
});

test('a paid qualification run is kept in the slot with its progress, and a deep link highlights it', () => {
  let state = fixture('act-iii-complete.json');
  const modelId = 'model-expansion11-budget-command-271';
  const candidates = getQualificationCandidates(state, 1);
  assert.ok(candidates.some(row => row.id === modelId && row.reportId && row.scoreBps !== null));
  state = queue(state, { kind: 'start_sandbox_run', modelId, environmentId: 'factory', reviewLevel: 1 }, 'qualification-ui');
  const tick = advanceWeek(state, CONTENT);
  assert.ok(tick.accepted, tick.reason?.message);
  state = tick.state;
  const runId = 'sandbox:qualification-ui', before = canonicalStateHash(state);
  const history = getQualificationHistory(state), [run] = history;
  assert.equal(run.id, runId, 'Newest run first.');
  assert.equal(qualificationOutcome(run), run.result ? (run.result.qualified ? 'Qualified' : 'Did not qualify') : 'Running');
  const html = renderToStaticMarkup(<StudioIndustrySelectionProvider value={{ intentId: 1, kind: 'industry-sandbox', runId }}>
    <FabQualificationTest game={state} canAct onQueue={noAction} />
  </StudioIndustrySelectionProvider>);
  assert.match(html, new RegExp(`Saved runs \\(${history.length}\\)`));
  assert.match(html, /type="radio" name="[^"]+-model" checked=""/, 'The best projected model is chosen and visible.');
  assert.match(html, new RegExp(`data-sandbox-run="${runId}" data-highlight="true"`));
  assert.match(html, /data-studio-review="(set_sandbox_run_paused|export_sandbox_dataset)"|Did not qualify/);
  assert.doesNotMatch(html, /<select/);
  const missing = renderToStaticMarkup(<StudioIndustrySelectionProvider value={{ intentId: 2, kind: 'industry-sandbox', runId: 'sandbox:gone' }}>
    <FabQualificationTest game={state} canAct onQueue={noAction} />
  </StudioIndustrySelectionProvider>);
  assert.match(missing, /That qualification run is not in this save/);
  assert.equal(canonicalStateHash(state), before);
});

test('AI staff renders with the late save and its people panel stays one screen', () => {
  const state = fixture('act-iii-complete.json');
  const html = renderToStaticMarkup(<AiStaffPanel game={state} canAct onQueue={noAction} />);
  assert.equal((html.match(/data-staff-option="human"/g) ?? []).length, (html.match(/data-staff-option="ai"/g) ?? []).length);
});
