import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import * as React from 'react';
import type { ReactElement } from 'react';
import ts from 'typescript';
import type { CommandPayload, GameState } from '../src/contracts/types';
import { CONTENT } from '../src/content/catalog';
import { createInitialState } from '../src/core/index';
import type { StudioCommandAcknowledgement } from '../src/core/studio-tasks';
import type { StudioCommandFlow } from '../src/ui/studio-interaction-context';

// ActionControl acts in place: one press schedules through the Studio command
// flow, a confirmation opens under the button, and outcomes show inline.
type Element = ReactElement<Record<string, unknown>>;
type Frame = { slots: unknown[]; effects: Array<() => void>; index: number; changed: boolean };
const PREPARE: CommandPayload = { kind: 'prepare_data', packetId: CONTENT.starterData.id };

function elements(node: unknown): Element[] {
  if (Array.isArray(node)) return node.flatMap(elements);
  if (!React.isValidElement(node)) return [];
  const element = node as Element;
  return [element, ...elements(element.props.children)];
}
function text(node: unknown): string {
  if (Array.isArray(node)) return node.map(text).join('');
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  return React.isValidElement(node) ? text((node as Element).props.children) : '';
}
function button(node: unknown, label: string) {
  const found = elements(node).find(element => element.type === 'button' && text(element.props.children).startsWith(label));
  assert.ok(found, 'Missing button: ' + label);
  return found;
}
function byClass(node: unknown, className: string) { return elements(node).find(element => element.props.className === className); }
const settle = () => new Promise(resolve => setImmediate(resolve));

function harness(options: { reviewReason?: string; acknowledgement?: StudioCommandAcknowledgement } = {}) {
  let game: GameState = createInitialState();
  const frame: Frame = { slots: [], effects: [], index: 0, changed: false };
  const focused: string[] = [], calls: string[] = [], submitted: CommandPayload[] = [];
  const ref = (name: string) => ({ current: { focus: () => focused.push(name) } });
  let refIndex = 0;
  function useState(initial: unknown) {
    const index = frame.index++;
    if (!(index in frame.slots)) frame.slots[index] = typeof initial === 'function' ? initial() : initial;
    return [frame.slots[index], (update: unknown) => {
      const next = typeof update === 'function' ? update(frame.slots[index]) : update;
      if (!Object.is(next, frame.slots[index])) { frame.slots[index] = next; frame.changed = true; }
    }];
  }
  const refNames = ['button', 'confirm', 'status'];
  const hooks = { ...React, useState,
    useId: () => useState(() => 'inline-test')[0],
    useRef: () => useState(() => ref(refNames[refIndex++ % 3]))[0],
    useEffect: (effect: () => void, dependencies?: unknown[]) => {
      const index = frame.index++, previous = frame.slots[index] as unknown[] | undefined;
      if (!previous || !dependencies || dependencies.some((value, i) => !Object.is(value, previous[i]))) frame.effects.push(effect);
      frame.slots[index] = dependencies;
    },
  };
  const flow: StudioCommandFlow = {
    submit: (payload, quotedState) => {
      assert.equal(quotedState, game, 'The press is checked against the state the player saw');
      submitted.push(structuredClone(payload));
      const acknowledgement = options.acknowledgement ?? { status: 'accepted', commandId: 'cmd-1', effectiveWeek: game.week + 1 };
      if (acknowledgement.status === 'accepted') game = { ...game, queuedCommands: [...game.queuedCommands, { id: acknowledgement.commandId, payload } as GameState['queuedCommands'][number]] };
      return Promise.resolve(acknowledgement);
    },
    pause: () => calls.push('pause'),
    viewQueue: () => calls.push('view-queue'),
    withdraw: id => calls.push('withdraw:' + id),
    renderReview: ({ payload, stale }) => <div data-test-review={payload.kind} data-stale={String(stale)} />,
  };
  const file = new URL('../src/ui/components.tsx', import.meta.url), require = createRequire(file);
  const code = ts.transpileModule(readFileSync(file, 'utf8'), { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true } }).outputText;
  const module = { exports: {} as Record<string, unknown> };
  new Function('require', 'module', 'exports', code)((id: string) => id === 'react' ? hooks
    : id === './studio-interaction-context' ? { useStudioCommandFlow: () => flow }
    : id === './studio-command-flow' ? { getStudioCommandReviewReason: () => options.reviewReason }
    : require(id), module, module.exports);
  const ActionControl = module.exports.ActionControl as (props: Record<string, unknown>) => unknown;
  function render(payload: CommandPayload = PREPARE) {
    for (let pass = 0; pass < 10; pass++) {
      frame.index = 0; frame.effects = []; frame.changed = false; refIndex = 0;
      const output = ActionControl({ game, payload, label: 'Prepare training data', canAct: true, onQueue: () => assert.fail('Studio never bypasses its command flow') });
      for (const effect of frame.effects) effect();
      if (!frame.changed) return output;
    }
    assert.fail('ActionControl must settle without a render loop');
  }
  return { render, focused, calls, submitted, game: () => game };
}

test('a direct action schedules on one press and shows an inline status with queue and withdraw', async () => {
  const ui = harness();
  const render = () => ui.render();
  let body = render();
  const primary = button(body, 'Prepare training data');
  assert.equal(primary.props['data-studio-action-flow'], 'direct');
  assert.equal(primary.props['aria-expanded'], undefined);
  const status = byClass(body, 'studio-inline-status');
  assert.ok(status); assert.equal(status.props.role, 'status'); assert.equal(status.props['aria-live'], 'polite'); assert.equal(status.props.hidden, true);
  (primary.props.onClick as () => void)();
  await settle(); body = render();
  assert.deepEqual(ui.submitted, [PREPARE]);
  assert.deepEqual(ui.calls, [], 'A direct action does not pause the clock');
  const shown = byClass(body, 'studio-inline-status');
  assert.ok(shown); assert.equal(shown.props.hidden, false);
  assert.match(text(shown.props.children), new RegExp('Scheduled for Week ' + (ui.game().week + 1) + ' '));
  assert.equal(byClass(body, 'studio-inline-confirm'), undefined, 'No second screen or confirmation opens');
  (button(body, 'View work queue').props.onClick as () => void)();
  (button(body, 'Withdraw').props.onClick as () => void)();
  assert.deepEqual(ui.calls, ['view-queue', 'withdraw:cmd-1']);
});

test('a rejected action keeps the form and shows the reason inline', async () => {
  const ui = harness({ acknowledgement: { status: 'rejected', reason: 'The lab cannot afford this.' } });
  let body = ui.render();
  (button(body, 'Prepare training data').props.onClick as () => void)();
  await settle(); body = ui.render();
  const error = elements(body).find(element => element.props.role === 'alert');
  assert.ok(error); assert.equal(text(error.props.children), 'The lab cannot afford this.');
  assert.equal(byClass(body, 'studio-inline-status')?.props.hidden, true);
  assert.equal(button(body, 'Prepare training data').props.disabled, false);
});

test('an action that needs confirmation expands inline, focuses the block, and Cancel or Escape restores the button', async () => {
  const ui = harness({ reviewReason: 'This fixes the choices for the run.' });
  let body = ui.render();
  const primary = button(body, 'Prepare training data');
  assert.equal(primary.props['data-studio-action-flow'], 'confirm');
  assert.equal(primary.props['aria-expanded'], false);
  (primary.props.onClick as () => void)();
  body = ui.render();
  assert.deepEqual(ui.calls, ['pause']);
  assert.deepEqual(ui.submitted, [], 'Opening the confirmation never submits');
  const block = byClass(body, 'studio-inline-confirm');
  assert.ok(block); assert.equal(block.props.role, 'group'); assert.equal(block.props.tabIndex, -1);
  assert.equal(button(body, 'Prepare training data').props['aria-expanded'], true);
  assert.match(text(block.props.children), /This fixes the choices for the run\./);
  assert.ok(elements(block).some(element => element.props['data-test-review'] === 'prepare_data'));
  assert.equal(ui.focused.at(-1), 'confirm');
  (button(body, 'Cancel').props.onClick as () => void)();
  body = ui.render();
  assert.equal(byClass(body, 'studio-inline-confirm'), undefined);
  assert.equal(ui.focused.at(-1), 'button');
  (button(body, 'Prepare training data').props.onClick as () => void)(); body = ui.render();
  let prevented = false;
  (byClass(body, 'studio-inline-confirm')!.props.onKeyDown as (event: unknown) => void)({ key: 'Escape', preventDefault: () => { prevented = true; }, stopPropagation: () => undefined });
  body = ui.render();
  assert.ok(prevented); assert.equal(byClass(body, 'studio-inline-confirm'), undefined); assert.equal(ui.focused.at(-1), 'button');
  (button(body, 'Prepare training data').props.onClick as () => void)(); body = ui.render();
  (button(body, 'Confirm').props.onClick as () => void)();
  await settle(); body = ui.render();
  assert.deepEqual(ui.submitted, [PREPARE]);
  assert.equal(byClass(body, 'studio-inline-confirm'), undefined);
  assert.match(text(byClass(body, 'studio-inline-status')!.props.children), new RegExp('Scheduled for Week ' + (ui.game().week + 1) + ' '));
});

test('editing the form retires an open confirmation instead of confirming other choices', () => {
  const ui = harness({ reviewReason: 'Check this.' });
  let body = ui.render();
  (button(body, 'Prepare training data').props.onClick as () => void)(); body = ui.render();
  assert.ok(byClass(body, 'studio-inline-confirm'));
  body = ui.render({ kind: 'prepare_data', packetId: CONTENT.starterData.id + '-edited' });
  assert.equal(byClass(body, 'studio-inline-confirm'), undefined);
});
