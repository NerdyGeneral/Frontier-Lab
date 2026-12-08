import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { renderToStaticMarkup } from 'react-dom/server';
import { canonicalStateHash, createInitialState, deserializeState, getGameView } from '../src/core/index';
import { capacityForecastAvailability, getCapacityForecast } from '../src/modules/capacity-forecast';
import { getComputeCostView } from '../src/modules/compute-costs';
import { getAppliedResearchView } from '../src/modules/applied-research';
import { AppliedResearchPanel, OtherApplications } from '../src/ui/applied-research-panel';
import { CapacityForecastPanel, CapacityForecastScenarioView } from '../src/ui/capacity-forecast-panel';
import { ComputeCostsPanel } from '../src/ui/compute-costs-panel';
import { StudioWorkbenchPanel, StudioWorkbenchProvider, retainedWorkbenchPropsEqual } from '../src/ui/studio-workbench-context';
import type { PanelProps } from '../src/ui/panels';
import { RESOURCE_SCALE as U } from '../src/contracts/types';
import { acceptBatch, batchScenario } from './fixtures/wave14-batch';
import { NaturalBusinessCampaign } from './fixtures/wave5-business';

const noAction = () => assert.fail('Reading capacity reports must not submit an action');
function establishedLab() {
  const loaded = deserializeState(readFileSync(new URL('./fixtures/wave27-canary-published.json', import.meta.url), 'utf8'));
  assert.ok(loaded.ok, loaded.ok ? undefined : loaded.error);
  return loaded.state;
}
function renderCapacity(props: PanelProps, mode: 'classic' | 'studio', panel: string | null) {
  return renderToStaticMarkup(<StudioWorkbenchProvider value={{ mode, panel, standalone: null, epoch: 0 }}>
    <StudioWorkbenchPanel panelId="capacity-forecast"><CapacityForecastPanel {...props} /></StudioWorkbenchPanel>
    <StudioWorkbenchPanel panelId="compute-costs"><ComputeCostsPanel {...props} /></StudioWorkbenchPanel>
  </StudioWorkbenchProvider>);
}

test('the dedicated Studio forecast opens its twelve-week tool while hidden and closed Classic forecasts stay lazy', () => {
  const game = establishedLab(), before = canonicalStateHash(game);
  const props = { game, view: getGameView(game), canAct: true, onQueue: noAction };
  assert.equal(capacityForecastAvailability(game).available, true);
  const returningCustomers = game.slices.markets.returnedNextWeek;
  let customerProjectionReads = 0;
  Object.defineProperty(game.slices.markets, 'returnedNextWeek', { configurable: true, enumerable: true, get: () => { customerProjectionReads++; return returningCustomers; } });

  assert.equal(renderCapacity(props, 'studio', null), '');
  assert.equal(customerProjectionReads, 0, 'Unvisited panels must not calculate forecasts');
  const classic = renderCapacity(props, 'classic', null);
  assert.ok(classic.includes('<summary>Plan the next twelve weeks</summary>'));
  assert.ok(!classic.includes('id="forecast-base-growth"'));
  assert.equal(customerProjectionReads, 0, 'The closed Classic disclosure must not project customer demand');

  const focused = renderCapacity(props, 'studio', 'capacity-forecast');
  assert.ok(focused.includes('aria-label="Twelve-week capacity planning"'));
  assert.equal((focused.match(/id="forecast-base-growth"/g) ?? []).length, 1);
  assert.ok(focused.includes('Base case: twelve-week customer-service plan'));
  assert.ok(!focused.includes('<summary>Plan the next twelve weeks</summary>'));
  assert.doesNotMatch(focused, /<details\b/, 'The focused capacity forecast must not hide scenarios or week details in disclosures.');
  assert.equal((focused.match(/role="tabpanel"/g) ?? []).length, 3);
  assert.equal((focused.match(/role="tabpanel" tabindex="0"/g) ?? []).length, 3, 'Forecast panels are keyboard focusable');
  assert.equal((focused.match(/role="tabpanel"[^>]*hidden=""/g) ?? []).length, 2);
  assert.ok(!focused.includes('id="compute-costs"'), 'The adjacent Costs route stays unmounted');
  assert.ok(customerProjectionReads > 0, 'The selected route calculates the actual forecast immediately');
  assert.equal(canonicalStateHash(game), before);
});

test('active batch work stays visible without disclosures in focused Forecast while Classic keeps its lazy wrappers', () => {
  const { state, productId, modelId } = batchScenario();
  const run = new NaturalBusinessCampaign(state, 'capacity-active-batch-ui');
  run.queue({ kind: 'start_system_rollout', method: 'capacity-forecast' });
  run.until(game => capacityForecastAvailability(game).available, 8, 'installed capacity forecast');
  const jobId = acceptBatch(run, productId, modelId, 'archive-tagging', 2 * U);
  run.step();
  const game = run.state, job = game.slices.products.batchJobs![jobId];
  assert.equal(job.status, 'active');
  assert.ok(job.completedWork < job.requiredWork, 'The regression must exercise an unfinished batch');
  const before = canonicalStateHash(game), props = { game, view: getGameView(game), canAct: true, onQueue: noAction };
  const returned = game.slices.markets.returnedNextWeek;
  let forecastReads = 0;
  Object.defineProperty(game.slices.markets, 'returnedNextWeek', { configurable: true, enumerable: true, get: () => { forecastReads++; return returned; } });

  const classic = renderCapacity(props, 'classic', null);
  assert.match(classic, /<summary>Batch jobs waiting · 1<\/summary>/);
  assert.match(classic, /<summary>Plan the next twelve weeks<\/summary>/);
  assert.doesNotMatch(classic, /id="forecast-base-growth"/);
  assert.equal(forecastReads, 0, 'Batch history must not eagerly calculate a closed Classic forecast');

  const focused = renderCapacity(props, 'studio', 'capacity-forecast');
  assert.match(focused, /class="product-control-heading">Batch jobs waiting · 1<\/h4>/);
  assert.match(focused, /Remaining one-time work/);
  assert.match(focused, /Archive tagging/);
  assert.doesNotMatch(focused, /<details\b|<summary\b/, 'The active batch summary must inherit the focused presentation');
  assert.equal((focused.match(/role="tabpanel" tabindex="0"/g) ?? []).length, 3);
  assert.ok(forecastReads > 0);
  assert.equal(canonicalStateHash(game), before);
});

test('selecting a forecast week reveals its resource findings directly and stale selections recover to the first week', () => {
  const game = establishedLab(), before = canonicalStateHash(game);
  const scenario = getCapacityForecast(game).scenarios[0];
  const selected = scenario.rows.at(-1)!;
  const html = renderToStaticMarkup(<CapacityForecastScenarioView scenario={scenario} selectedWeek={selected.week} onSelect={noAction} />);
  assert.match(html, new RegExp('aria-label="Week ' + selected.week + ' resources and bottlenecks"'));
  assert.match(html, new RegExp('aria-label="Inspect Week ' + selected.week + '" aria-pressed="true"'));
  assert.equal((html.match(/aria-label="Inspect Week /g) ?? []).length, 12);
  assert.doesNotMatch(html, /<details\b/);
  const recovered = renderToStaticMarkup(<CapacityForecastScenarioView scenario={scenario} selectedWeek={-1} onSelect={noAction} />);
  assert.match(recovered, new RegExp('aria-label="Week ' + scenario.rows[0].week + ' resources and bottlenecks"'));
  assert.equal(canonicalStateHash(game), before);
});

test('the dedicated Studio costs route shows its report immediately while the Classic report stays collapsed and lazy', () => {
  const game = establishedLab(), before = canonicalStateHash(game);
  const props = { game, view: getGameView(game), canAct: true, onQueue: noAction };
  const report = getComputeCostView(game).latest;
  assert.ok(report);
  const activities = report.activities;
  let reportReads = 0;
  Object.defineProperty(report, 'activities', { configurable: true, enumerable: true, get: () => { reportReads++; return activities; } });
  const classic = renderCapacity(props, 'classic', null);
  assert.ok(classic.includes('<summary>View compute costs · Week ' + report.week + '</summary>'));
  assert.ok(!classic.includes('Billed compute and infrastructure'));
  assert.equal(reportReads, 0, 'Closed Classic reports do not render the detailed accounting');

  const focused = renderCapacity(props, 'studio', 'compute-costs');
  assert.ok(focused.includes('aria-label="Compute costs for Week ' + report.week + '"'));
  assert.equal((focused.match(/id="compute-cost-week"/g) ?? []).length, 1);
  assert.ok(focused.includes('Billed compute and infrastructure'));
  assert.ok(!focused.includes('<summary>View compute costs'));
  assert.doesNotMatch(focused, /<details\b/, 'Routine cost reports must be visible within flat report views.');
  assert.equal((focused.match(/role="tabpanel"/g) ?? []).length, 4);
  assert.equal((focused.match(/role="tabpanel" tabindex="0"/g) ?? []).length, 4, 'Cost report panels are keyboard focusable');
  assert.equal((focused.match(/role="tabpanel"[^>]*hidden=""/g) ?? []).length, 3);
  assert.ok(!focused.includes('id="capacity-forecast"'), 'The adjacent Forecast route stays unmounted');
  assert.ok(reportReads > 0);
  assert.equal(canonicalStateHash(game), before);
});

test('focused report presentation preserves installation gates and the applied research handoff reaches Forecast', () => {
  const game = createInitialState(), before = canonicalStateHash(game);
  const props = { game, view: getGameView(game), canAct: true, onQueue: noAction };
  for (const panel of ['capacity-forecast', 'compute-costs']) {
    const html = renderCapacity(props, 'studio', panel);
    assert.ok(html.includes('Research Capacity forecast (R12A)'));
    assert.ok(!html.includes('id="forecast-base-growth"') && !html.includes('id="compute-cost-week"'));
  }
  assert.equal(canonicalStateHash(game), before);
  const established = establishedLab();
  const applied = renderToStaticMarkup(<AppliedResearchPanel game={established} view={getGameView(established)} canAct onQueue={noAction} />);
  assert.match(applied, /Other applications/);
  const applications = getAppliedResearchView(established, established.playerCompanyId);
  const pages = [0, 1, 2].map(page => renderToStaticMarkup(<OtherApplications applied={applications} page={page} onPage={noAction} />)).join('');
  assert.match(pages, /href="#capacity-forecast"><strong>Capacity forecast<\/strong>/);
});

test('changing presentation wakes an active retained panel but does not wake hidden report panels', () => {
  const children = <span>Retained report</span>;
  const previous = { active: true, epoch: 1, presentation: 'classic' as const, children };
  assert.equal(retainedWorkbenchPropsEqual(previous, { ...previous, presentation: 'studio' }), false);
  assert.equal(retainedWorkbenchPropsEqual(previous, { ...previous, presentation: 'studio', active: false }), true);
});
