import assert from 'node:assert/strict';
import test from 'node:test';
import { renderToStaticMarkup } from 'react-dom/server';
import { CONTENT } from '../src/content/catalog';
import { RESOURCE_SCALE as U } from '../src/contracts/types';
import { systemApplied } from '../src/modules/applied-research';
import { canonicalStateHash, createInitialState, getGameView } from '../src/core/index';
import { STUDIO_TASKS, resolveStudioIntent } from '../src/core/studio-tasks';
import { resolveStudioHash } from '../src/core/studio-navigation';
import { isDevelopmentGoal } from '../src/contracts/development-objectives';
import { FleetPanel } from '../src/ui/fleet-panel';
import { ModelSlotCard } from '../src/ui/model-slot-card';
import { StudioFleetSelectionProvider, StudioEntryTaskProvider } from '../src/ui/studio-interaction-context';
import { developmentGoalName } from '../src/ui/development-goals';
import { getGameSectionVisibility } from '../src/ui/guide-links';
import { getStudioPanelLock, getStudioWorkspaceSections } from '../src/ui/studio-navigation';
import { CompanyNavigation } from '../src/ui/player-guide';
import { createPlayerOnlyState } from './fixtures/player-only';
import { NaturalBusinessCampaign } from './fixtures/wave5-business';
import { withPassiveWorkforce } from '../src/modules/workforce';

const noAction = () => assert.fail('Browsing Fleet must not queue an action.');
const visibleText = (html: string) => html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');

test('Fleet and Trust preserve the six destinations and route known slot and exact saved model identities', () => {
  const game = createInitialState(), view = getGameView(game), sections = getGameSectionVisibility(game, view);
  assert.equal(getStudioWorkspaceSections('projects').find(item => item.id === 'fleet')?.label, 'Fleet');
  assert.equal(getStudioWorkspaceSections('company').find(item => item.id === 'public-trust')?.label, 'Public trust');
  assert.equal(getStudioPanelLock('fleet', sections), null);
  assert.match(getStudioPanelLock('public-trust', sections) ?? '', /four weeks/);
  assert.match(renderToStaticMarkup(<CompanyNavigation sections={sections} />), /href="#fleet">Fleet/);
  assert.deepEqual(resolveStudioHash('#fleet/data-curator'), { screen: 'projects', panel: 'fleet', intent: { kind: 'slot', slotId: 'data-curator' } });
  assert.equal(resolveStudioHash('#fleet/missing-slot'), null);
  const owned = resolveStudioHash('#fleet/model/' + encodeURIComponent(CONTENT.seedModel.id))!;
  assert.deepEqual(resolveStudioIntent(game, owned.intent!), { ok: true, panel: 'fleet', target: { kind: 'fleet-model', modelId: CONTENT.seedModel.id } });
  assert.equal(resolveStudioIntent(game, { kind: 'incident', incidentId: 'unavailable' }).ok, false);
  assert.deepEqual(resolveStudioHash('#public-trust/' + encodeURIComponent('incident:own:9')), {
    screen: 'company', panel: 'public-trust', intent: { kind: 'incident', incidentId: 'incident:own:9' },
  });
  assert.equal(STUDIO_TASKS['fill-slot'].owner, 'fleet');
  assert.equal(STUDIO_TASKS['raise-capital'].owner, 'business');
});

test('a new lab sees its Seed model and an exact requested slot opens the ordinary commitment form', () => {
  const game = createInitialState(), props = { game, view: getGameView(game), onQueue: noAction, canAct: true };
  const before = canonicalStateHash(game);
  const initial = renderToStaticMarkup(<FleetPanel {...props} />);
  assert.match(initial, /Saved model versions with current uses/);
  assert.match(initial, /Seed 0/);
  assert.match(visibleText(initial), /Models working 0.*Serving CU on slots 0 of 0/);
  const exact = renderToStaticMarkup(<StudioFleetSelectionProvider value={{ intentId: 1, kind: 'slot', slotId: 'data-curator' }}>
    <StudioEntryTaskProvider value="fill-slot"><FleetPanel {...props} /></StudioEntryTaskProvider>
  </StudioFleetSelectionProvider>);
  assert.match(exact, /<h3[^>]*>Data curator<\/h3>/);
  assert.match(exact, /data-studio-primary-for="fill-slot"/);
  assert.match(visibleText(exact), /This job produces no extra work until a model is assigned/);
  assert.equal(canonicalStateHash(game), before);
});

test('the retired Maintenance Planner stays linkable as history and is absent from live model slot choices', () => {
  const game = createInitialState(), props = { game, view: getGameView(game), onQueue: noAction, canAct: true };
  const live = renderToStaticMarkup(<StudioFleetSelectionProvider value={{ intentId: 1, kind: 'slot', slotId: 'data-curator' }}>
    <FleetPanel {...props} />
  </StudioFleetSelectionProvider>);
  assert.doesNotMatch(live, /hardware\.maintenance-planner|Maintenance planner/i);
  const oldHash = '#fleet/hardware.maintenance-planner';
  const route = resolveStudioHash(oldHash);
  assert.deepEqual(route?.intent, { kind: 'slot', slotId: 'hardware.maintenance-planner' });
  const history = renderToStaticMarkup(<StudioFleetSelectionProvider value={{ intentId: 2, kind: 'slot', slotId: 'hardware.maintenance-planner' }}>
    <FleetPanel {...props} />
  </StudioFleetSelectionProvider>);
  assert.match(visibleText(history), /Maintenance Planner model slot is retired/i);
  assert.doesNotMatch(history, /Model version<select|Serving compute limit|Enable overhaul/i);
});

test('slot links keep their target through comparison and the existing pinned development objective', () => {
  const game = createInitialState();
  const ui = renderToStaticMarkup(<ModelSlotCard game={game} slotId="service-monitor" canAct={false} onQueue={noAction} />);
  assert.match(ui, /#model-corpus-compare\/slot\/service-monitor/);
  assert.match(ui, /#lab-projects\/slot\/service-monitor/);
  assert.match(ui, /<select[^>]+disabled=""/);
  assert.deepEqual(resolveStudioHash('#model-corpus-compare/slot/service-monitor')?.intent, { kind: 'slot-comparison', slotId: 'service-monitor' });
  assert.deepEqual(resolveStudioHash('#lab-projects/slot/service-monitor')?.intent, { kind: 'slot-training', slotId: 'service-monitor' });
  const objective = { kind: 'slot-fit', id: 'service-monitor' };
  assert.ok(isDevelopmentGoal(objective));
  assert.equal(developmentGoalName(objective), 'Fit for service monitor');
});

test('an older exact model opens its own page and row instead of the newest versions', () => {
  const game = createInitialState(), baseline = game.slices.models.versions[CONTENT.seedModel.id];
  for (let index = 1; index <= 8; index++) {
    const modelId = `display-model-${index}`;
    game.slices.models.versions[modelId] = { ...baseline, id: modelId, name: `Version ${index}`, createdWeek: index };
  }
  const text = renderToStaticMarkup(<StudioFleetSelectionProvider value={{ kind: 'fleet-model', modelId: baseline.id, intentId: 1 }}>
    <FleetPanel game={game} view={getGameView(game)} canAct={false} onQueue={noAction} />
  </StudioFleetSelectionProvider>);
  assert.match(text, /aria-pressed="true"[^>]+>Seed 0<\/button>/);
  assert.match(visibleText(text), /7–9 of 9/);
  assert.doesNotMatch(text, />Version 8<\/button>/);
});

test('an archived model stays configurable in its existing Fleet slot and disappears from new assignments', () => {
  const lab = new NaturalBusinessCampaign(withPassiveWorkforce(createPlayerOnlyState()), 'fleet-archived-picker');
  const owner = lab.state.playerCompanyId, modelId = CONTENT.seedModel.id;
  lab.queue({ kind: 'allocate_compute', serving: U, development: 2 * U, research: U });
  lab.step();
  lab.evaluate(modelId, 'basic-conversation-1').discover('R1').discover('R2').discover('R2A');
  lab.queue({ kind: 'start_system_rollout', method: 'deduplication' });
  lab.until(state => systemApplied(state, owner, 'deduplication'), 10, 'deduplication rollout');
  const reportId = lab.state.slices.models.versions[modelId].evaluationReportId!;
  lab.queue({ kind: 'assign_model_slot', slotId: 'data-curator', modelId, reportId, scaleCU: U / 2, oversightBps: 5000 });
  lab.step();
  lab.queue({ kind: 'set_model_archived', modelId, archived: true });
  lab.step();
  const active = renderToStaticMarkup(<ModelSlotCard game={lab.state} slotId="data-curator" canAct={true} onQueue={noAction} />);
  const elsewhere = renderToStaticMarkup(<ModelSlotCard game={lab.state} slotId="service-monitor" canAct={true} onQueue={noAction} />);
  assert.match(active, /<option value="seed-0"[^>]*selected=""/);
  assert.match(active, /data-studio-review="configure_model_slot"/);
  assert.doesNotMatch(elsewhere, /<option value="seed-0"/);
});
