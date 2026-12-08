import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { renderToStaticMarkup } from 'react-dom/server';
import { canonicalStateHash, createInitialState, deserializeState } from '../src/core/index';
import { capacityForecastAvailability, getCapacityForecast } from '../src/modules/capacity-forecast';
import { getComputeCostView } from '../src/modules/compute-costs';
import { getAppliedResearchView } from '../src/modules/applied-research';
import { AppliedResearchPanel, OtherApplications } from '../src/ui/applied-research-panel';
import { getGameView } from '../src/core/index';
import { CapacityForecastScenarioView, CapacityForecastSection } from '../src/ui/capacity-forecast-section';
import { CapacityCostsSection } from '../src/ui/capacity-costs-section';
import { RESOURCE_SCALE as U } from '../src/contracts/types';
import { acceptBatch, batchScenario } from './fixtures/wave14-batch';
import { NaturalBusinessCampaign } from './fixtures/wave5-business';

// Rule change: Forecast and Costs are parts of the one Capacity screen instead of separate
// tabbed panels. The expected scenario and the cost-by-use report are visible; the
// higher-growth scenario, assumptions and detailed accounting are expandable rows.

const noAction = () => assert.fail('Reading capacity reports must not submit an action');
function establishedLab() {
  const loaded = deserializeState(readFileSync(new URL('./fixtures/wave27-canary-published.json', import.meta.url), 'utf8'));
  assert.ok(loaded.ok, loaded.ok ? undefined : loaded.error);
  return loaded.state;
}

test('the forecast part shows the expected twelve weeks at once and keeps the higher-growth case one click away', () => {
  const game = establishedLab(), before = canonicalStateHash(game);
  assert.equal(capacityForecastAvailability(game).available, true);
  const html = renderToStaticMarkup(<CapacityForecastSection game={game} canAct onQueue={noAction} />);
  assert.equal((html.match(/id="forecast-base-growth"/g) ?? []).length, 1);
  assert.match(html, /Base case: twelve-week customer-service plan/);
  assert.match(html, /<summary>[^<]*growth \/ week/, 'the higher-growth case is an expandable row');
  assert.match(html, /<summary>Forecast assumptions and limits<\/summary>/);
  assert.doesNotMatch(html, /role="tab"/, 'no tabs inside the screen');
  assert.equal(canonicalStateHash(game), before);
});

test('active batch work stays visible in the forecast part', () => {
  const { state, productId, modelId } = batchScenario();
  const run = new NaturalBusinessCampaign(state, 'capacity-active-batch-ui');
  run.queue({ kind: 'start_system_rollout', method: 'capacity-forecast' });
  run.until(game => capacityForecastAvailability(game).available, 8, 'installed capacity forecast');
  const jobId = acceptBatch(run, productId, modelId, 'archive-tagging', 2 * U);
  run.step();
  const game = run.state, job = game.slices.products.batchJobs![jobId];
  assert.equal(job.status, 'active');
  const before = canonicalStateHash(game);
  const html = renderToStaticMarkup(<CapacityForecastSection game={game} canAct onQueue={noAction} />);
  assert.match(html, /Batch jobs waiting · 1/);
  assert.match(html, /Archive tagging/);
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

test('the costs part shows cost by use at once with the detailed accounting collapsed', () => {
  const game = establishedLab(), before = canonicalStateHash(game);
  const view = getComputeCostView(game), report = view.latest;
  assert.ok(report);
  const html = renderToStaticMarkup(<CapacityCostsSection game={game} canAct onQueue={noAction} />);
  assert.match(html, new RegExp('aria-label="Compute costs for Week ' + report.week + '"'));
  assert.match(html, /Billed compute and infrastructure/);
  assert.match(html, /<h4>Cost by use<\/h4>/);
  for (const summary of ['Cost by source', 'Company totals', 'How costs are split']) assert.match(html, new RegExp('<summary>' + summary));
  if (view.reports.length >= 4) assert.match(html, /id="compute-cost-week"/);
  else assert.doesNotMatch(html, /<select/, 'fewer than four weeks are buttons, not a dropdown');
  assert.equal(canonicalStateHash(game), before);
});

test('before research both parts explain the gate, and the applied research handoff reaches the forecast', () => {
  const game = createInitialState(), before = canonicalStateHash(game);
  for (const html of [renderToStaticMarkup(<CapacityForecastSection game={game} canAct onQueue={noAction} />), renderToStaticMarkup(<CapacityCostsSection game={game} canAct onQueue={noAction} />)]) {
    assert.match(html, /Research Capacity forecast \(R12A\)/);
    assert.doesNotMatch(html, /id="forecast-base-growth"|id="compute-cost-week"/);
  }
  assert.equal(canonicalStateHash(game), before);
  const established = establishedLab();
  const applied = renderToStaticMarkup(<AppliedResearchPanel game={established} view={getGameView(established)} canAct onQueue={noAction} />);
  assert.match(applied, /Other applications/);
  const applications = getAppliedResearchView(established, established.playerCompanyId);
  const pages = [0, 1, 2].map(page => renderToStaticMarkup(<OtherApplications applied={applications} page={page} onPage={noAction} />)).join('');
  assert.match(pages, /href="#capacity-forecast"><strong>Capacity forecast<\/strong>/);
});
