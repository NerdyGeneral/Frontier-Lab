import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import type { ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { CONTENT } from '../src/content/catalog';
import type { GameState } from '../src/contracts/types';
import { RESOURCE_SCALE as U } from '../src/contracts/types';
import { createInitialState, deserializeState, getGameView, serializeState } from '../src/core/index';
import type { StudioTaskId } from '../src/core/studio-tasks';
import { PeoplePanel } from '../src/ui/panels';
import { createStaffingDraft, StudioStaffingForm } from '../src/ui/studio-staffing';
import type { StaffingDraft } from '../src/ui/studio-staffing';
import {
  StudioCommandFlowProvider, StudioStaffingSelectionProvider, StudioTaskActionsProvider, StudioEntryTaskProvider,
} from '../src/ui/studio-interaction-context';
import type { StudioStaffingSelection } from '../src/ui/studio-interaction-context';
import { renderOnlyCommandFlow } from './helpers/command-flow';

// Rendered forms prove named task scope, exact selections and observer controls.
// Mounted edit/switch/return retention and keyboard navigation remain browser gates.
const noAction = () => assert.fail('Rendering a menu or draft must not dispatch or edit anything');
const actions = {
  prepareData: noAction, evaluateModel: noAction, launchBasicChat: noAction,
  reviewResources: noAction, hireStaff: noAction, assignStaff: noAction, openTask: noAction,
};
const props = (game: GameState, canAct = true) => ({ game, view: getGameView(game), canAct, onQueue: noAction });
const textOnly = (html: string) => html.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ');
const attribute = (tag: string, name: string) => tag.match(new RegExp('(?:^|\\s)' + name + '="([^"]*)"'))?.[1];
const buttonTags = (html: string) => [...html.matchAll(/<button\b([^>]*)>/g)].map(match => match[1]);
const namedControls = (html: string, action: string) => buttonTags(html).filter(tag => attribute(tag, 'data-studio-primary-for') === action);

function selectedValue(html: string, id: string): string | undefined {
  const select = [...html.matchAll(/<select\b([^>]*)>([\s\S]*?)<\/select>/g)]
    .find(match => attribute(match[1], 'id') === id);
  assert.ok(select, 'Missing select: ' + id);
  const selected = [...select[2].matchAll(/<option\b([^>]*)>/g)].find(match => /\bselected=""/.test(match[1]));
  return selected ? attribute(selected[1], 'value') : undefined;
}

function renderTask(task: StudioTaskId | null, children: ReactNode) {
  return renderToStaticMarkup(<StudioTaskActionsProvider value={actions}>
    <StudioEntryTaskProvider value={task}><StudioCommandFlowProvider value={renderOnlyCommandFlow()}>
      {children}
    </StudioCommandFlowProvider></StudioEntryTaskProvider>
  </StudioTaskActionsProvider>);
}

function renderPeople(game: GameState, task: 'hire-staff' | 'assign-staff', selection: StudioStaffingSelection, canAct = true) {
  return renderTask(task, <StudioStaffingSelectionProvider value={selection}>
    <PeoplePanel {...props(game, canAct)} />
  </StudioStaffingSelectionProvider>);
}

function renderStaffingDraft(game: GameState, task: 'hire-staff' | 'assign-staff', draft: StaffingDraft, canAct = true) {
  return renderTask(task, <StudioStaffingForm {...props(game, canAct)} draft={draft} onChange={noAction} />);
}

function studioFixture(): GameState {
  const loaded = deserializeState(readFileSync(new URL('./fixtures/wave24-browser.json', import.meta.url), 'utf8'));
  if (!loaded.ok) throw new Error(loaded.error);
  return loaded.state;
}

test('W31B-M01: the named hire entry exposes the chosen role and its own disabled review when recruitment is locked', () => {
  const game = createInitialState(), before = serializeState(game);
  const html = renderPeople(game, 'hire-staff', { intentId: 1, mode: 'hire', role: 'hardware' });
  assert.equal(selectedValue(html, 'hire-role'), 'hardware');
  assert.match(html, /data-staffing-mode="hire"/);
  assert.match(html, />Hire staff<\/button>/);
  assert.match(html, />Team output<\/button>/);
  assert.match(html, /aria-label="Hiring cost and start date"/);
  assert.match(textOnly(html), /Start Chip feasibility research before recruiting this specialist/);
  const controls = namedControls(html, 'hire-staff');
  assert.equal(controls.length, 1);
  assert.equal(attribute(controls[0], 'data-studio-review'), 'hire_staff');
  assert.match(controls[0], /disabled=""/);
  assert.equal(namedControls(html, 'assign-staff').length, 0);
  assert.doesNotMatch(html, /id="staffing-person"|id="founder-ml"/);
  assert.equal(serializeState(game), before);
});

test('W31B-M02: the Team output task inspects each person without queuing point assignments', () => {
  const game = studioFixture(), before = serializeState(game);
  const member = Object.values(game.slices.company.staff).find(person => person.companyId === game.playerCompanyId);
  assert.ok(member);
  for (const target of ['founder', member.id]) {
    const draft = createStaffingDraft();
    draft.mode = 'assign'; draft.target = target;
    const html = renderStaffingDraft(game, 'assign-staff', draft);
    assert.equal(selectedValue(html, 'staffing-person'), target);
    assert.match(html, /aria-label="Team contributions"/);
    assert.equal(namedControls(html, 'assign-staff').length, 0);
    assert.equal(namedControls(html, 'hire-staff').length, 0);
    assert.doesNotMatch(html, /id="hire-role"|id="founder-|set_staff_allocation|assign_founder/);
    if (target === 'founder') assert.match(html, /data-staff-output="founder"/);
    else assert.ok(html.includes('data-selected-staff-output="' + member.id + '"'));
  }
  assert.equal(serializeState(game), before);
});

test('W31B-M04: a missing selected employee stays unavailable in the named assignment task', () => {
  const game = studioFixture(), before = serializeState(game);
  const html = renderPeople(game, 'assign-staff', { intentId: 4, mode: 'assign', staffId: 'missing-exact-employee' });
  assert.equal(selectedValue(html, 'staffing-person'), '');
  assert.match(textOnly(html), /Choose an available person/);
  assert.equal(namedControls(html, 'assign-staff').length, 0, 'An unavailable exact target cannot become a founder command');
  assert.equal(namedControls(html, 'hire-staff').length, 0);
  assert.doesNotMatch(html, /data-assignment-staff=|id="founder-ml"/);
  assert.equal(serializeState(game), before);
});

test('W31B-M05: named hire and assignment remain readable but disabled for an observer', () => {
  const game = createInitialState(), before = serializeState(game);
  for (const mode of ['hire', 'assign'] as const) {
    const task = mode === 'hire' ? 'hire-staff' : 'assign-staff';
    const html = renderPeople(game, task, { intentId: 5, mode }, false);
    const controls = namedControls(html, task);
    if (mode === 'hire') {
      assert.equal(controls.length, 1);
      assert.match(controls[0], /disabled=""/);
      assert.match(html, /<select id="hire-role" disabled=""/);
      assert.match(textOnly(html), /Recruitment cost/);
    } else {
      assert.equal(controls.length, 0);
      assert.equal(selectedValue(html, 'staffing-person'), 'founder');
      assert.match(textOnly(html), /founder automatically helps/);
    }
  }
  assert.equal(serializeState(game), before);
});
