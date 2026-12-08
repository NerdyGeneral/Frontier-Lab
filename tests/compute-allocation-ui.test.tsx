import test from 'node:test';
import assert from 'node:assert/strict';
import { renderToStaticMarkup } from 'react-dom/server';
import { ComputePanel } from '../src/ui/panels';
import { ActionControl } from '../src/ui/components';
import { StudioCommandFlowProvider, StudioEntryTaskProvider } from '../src/ui/studio-interaction-context';
import { renderOnlyCommandFlow } from './helpers/command-flow';
import { createInitialState, getGameView, submitCommand } from '../src/core/index';
import { RESOURCE_SCALE as CU } from '../src/contracts/types';

const noAction = () => assert.fail('Rendering controls cannot queue an action');

test('allocation renders three accessible bounded sliders with paired exact entry', () => {
  const game = createInitialState();
  const html = renderToStaticMarkup(<StudioEntryTaskProvider value="allocate-compute"><ComputePanel game={game} view={getGameView(game)} canAct onQueue={noAction} /></StudioEntryTaskProvider>);
  const sliders = [...html.matchAll(/<input[^>]+type="range"[^>]*>/g)].map(match => match[0]);
  assert.equal(sliders.length, 3);
  for (const slider of sliders) {
    assert.match(slider, /aria-label="[^"]+ allocation"/);
    assert.match(slider, /aria-valuetext="[\d.]+ CU"/);
    assert.match(slider, /min="0"/);
  }
  assert.match(sliders[0], /max="2"/);
  assert.match(sliders[1], /max="4"/);
  assert.match(sliders[2], /max="2"/);
  assert.equal([...html.matchAll(/aria-label="[^"]+ exact CU"/g)].length, 3);
});

test('compute application remains direct and duplicate scheduling is disabled', () => {
  const game = createInitialState();
  const payload = { kind: 'allocate_compute' as const, serving: CU, development: 2 * CU, research: CU };
  const render = (state = game) => renderToStaticMarkup(<StudioCommandFlowProvider value={renderOnlyCommandFlow()}><ActionControl game={state} payload={payload} label="Apply allocation" canAct onQueue={noAction} /></StudioCommandFlowProvider>);
  const html = render();
  assert.match(html, /data-studio-action-flow="direct"/);
  assert.doesNotMatch(html, /Review:|Preview/);
  const queued = submitCommand(game, payload);
  assert.equal(queued.accepted, true);
  assert.match(render(queued.state), /disabled=""[^>]*>Scheduled for Week 1/);
});
