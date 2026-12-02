import assert from 'node:assert/strict';
import test from 'node:test';
import { renderToStaticMarkup } from 'react-dom/server';
import { createInitialState } from '../src/core/engine';
import type { GameState, ModelVersion } from '../src/contracts/types';
import type { DevelopmentMetricRow } from '../src/modules/model-development';
import { ModelVersionHistoryChart, SkillBars, TrainingBaselineChart, TrainingForecastChart } from '../src/ui/model-development-charts';

function seed(game: GameState) {
  return Object.values(game.slices.models.versions).find(model => model.companyId === game.playerCompanyId)!;
}

function child(game: GameState, parent: ModelVersion, id: string, name: string, conversation: number, createdWeek: number) {
  const model = { ...parent, id, name, createdWeek, parentModelId: parent.id, capabilityBps: { ...parent.capabilityBps, conversation } };
  game.slices.models.versions[id] = model;
  return model;
}

test('skill bars draw each score to scale and write every number beside its bar', () => {
  const rows = [
    { id: 'conversation', label: 'Conversation', currentBps: 4000, minBps: 5125, maxBps: 5200 },
    { id: 'documents', label: 'Documents', currentBps: 2100, minBps: 2010, maxBps: 2010 },
    { id: 'coding', label: 'Coding', currentBps: 3000, minBps: 3000, maxBps: 3000 },
    { id: 'errors', label: 'Confident errors', currentBps: 900, minBps: 700, maxBps: 700, lowerIsBetter: true },
  ];
  const html = renderToStaticMarkup(<SkillBars rows={rows} label="Expected skills" />);
  assert.equal((html.match(/class="mdc-bar-row"/g) ?? []).length, rows.length);
  // The bar ends at the lowest expected score, the paler part runs to the highest, and the tick marks the start.
  assert.match(html, /data-bar-skill="conversation" data-change="gain"[^>]*>.*?style="--start:40%;--low:51\.25%;--high:52%"/);
  assert.match(html, /Start <\/span>40.*?expected <\/span><strong>51\.25–52<\/strong>.*?Change <\/span>\+11\.25 to \+12/);
  assert.match(html, /data-bar-skill="documents" data-change="loss"/);
  assert.match(html, /data-bar-skill="coding" data-change="flat"/); assert.match(html, /No change/);
  assert.match(html, /data-bar-skill="errors" data-change="gain"/, 'a lower score is the improvement where lower is better');
  assert.match(html, /title="Conversation: start 40, expected 51\.25–52 \(\+11\.25 to \+12\)"/);
  assert.match(html, /Possible range/);
  assert.doesNotMatch(renderToStaticMarkup(<SkillBars rows={rows.slice(1)} label="Expected skills" />), /Possible range/, 'the key only names a range when one is drawn');

  // Before there is a forecast, each bar is simply the saved score.
  const pending = renderToStaticMarkup(<SkillBars rows={rows} pending label="Saved skills" />);
  assert.match(pending, /data-pending="true"/);
  assert.match(pending, /style="--start:40%;--low:40%;--high:40%"/);
  assert.match(pending, /<strong>40<span class="visually-hidden"> out of 100<\/span><\/strong>/);
  assert.doesNotMatch(pending, /mdc-bar-start|mdc-bar-change|Expected/);
});

test('the forecast separates stored starting values, forecast bounds, direction and unchanged scores', () => {
  const rows: DevelopmentMetricRow[] = [
    { id: 'conversation', label: 'Conversation', currentBps: 4000, minBps: 5125, maxBps: 5200, lowerIsBetter: false },
    { id: 'documents', label: 'Documents', currentBps: 2100, minBps: 2010, maxBps: 2010, lowerIsBetter: false },
    { id: 'coding', label: 'Coding', currentBps: 3000, minBps: 3000, maxBps: 3000, lowerIsBetter: false },
    { id: 'tools', label: 'Tool use', currentBps: 3500, minBps: 3400, maxBps: 3600, lowerIsBetter: false },
  ];
  const html = renderToStaticMarkup(<TrainingForecastChart rows={rows} />);
  assert.match(html, /Expected skill changes/);
  assert.match(html, /Starting score/);
  assert.match(html, /Forecast range/);
  assert.match(html, /51.25–52/);
  assert.match(html, /Change \+11.25 to \+12 points/);
  assert.match(html, /Change −0.9 points/);
  assert.match(html, /No change/);
  assert.match(html, /data-change="mixed"/);
  const compact = renderToStaticMarkup(<TrainingForecastChart rows={rows} compact />);
  assert.match(compact, /<th scope="col">Start<\/th><th scope="col">Expected<\/th><th scope="col">Change<\/th>/);
  assert.match(compact, /Conversation<\/th><td>40<\/td><td><strong>51.25–52<\/strong><\/td><td class="mdc-delta">\+11.25 to \+12/);
  assert.match(compact, /data-change="loss"/); assert.match(compact, /data-change="mixed"/);
  assert.equal((compact.match(/class="mdc-skill-row"/g) ?? []).length, rows.length);
  // The sidebar shows the same rows as bars first; the exact table stays one click away.
  assert.equal((compact.match(/class="mdc-bar-row"/g) ?? []).length, rows.length);
  assert.match(compact, /<table class="mdc-forecast-table" hidden="">/);
  assert.match(compact, /aria-pressed="true"[^>]*>Bars<\/button>/);
  const blank = renderToStaticMarkup(<TrainingForecastChart rows={[]} />);
  assert.match(blank, /prepared data to see a forecast/);
  assert.doesNotMatch(blank, /mdc-track/);
});

test('the first version has all recorded capabilities and no fabricated improvement', () => {
  const game = createInitialState(), model = seed(game);
  const html = renderToStaticMarkup(<ModelVersionHistoryChart game={game} model={model} />);
  assert.match(html, /1 saved version/);
  for (const label of ['Conversation', 'Documents', 'Coding', 'Tool use', 'Reliability']) assert.match(html, new RegExp(label));
  assert.equal((html.match(/class="mdc-baseline-track"/g) ?? []).length, 5);
  assert.match(html, /first recorded version/);
  assert.doesNotMatch(html, /<polyline|Skill changes from/);
  const waiting = renderToStaticMarkup(<TrainingBaselineChart model={model} />);
  assert.match(waiting, /Starting scores/);
  assert.equal((waiting.match(/class="mdc-baseline-track"/g) ?? []).length, 5);
  assert.doesNotMatch(waiting, /Forecast range/);
});

test('history connects only the selected branch in version order and compares exact saved scores', () => {
  const game = createInitialState(), root = seed(game);
  const first = child(game, root, 'c1', 'Support one', 5200, 4);
  child(game, root, 'other', 'Sibling draft', 8500, 6);
  const second = child(game, first, 'c2', 'Support two', 6333, 10);
  const html = renderToStaticMarkup(<ModelVersionHistoryChart game={game} model={second} />);
  assert.match(html, /3 saved versions/);
  assert.match(html, /\+11.33 points/);
  assert.match(html, /Skill changes from Support one/);
  assert.match(html, /Version scores for conversation/);
  assert.match(html, /Support two/);
  assert.doesNotMatch(html, /Sibling draft/);
  assert.equal((html.match(/class="mdc-history-point"/g) ?? []).length, 3);
});

test('historical gaps and other companies cannot invent an ancestor', () => {
  const game = createInitialState(), root = seed(game);
  const model = child(game, root, 'c3', 'Old import', 5100, 8);
  model.parentModelId = 'missing-base';
  assert.match(renderToStaticMarkup(<ModelVersionHistoryChart game={game} model={model} />), /1 saved version/);
  model.parentModelId = 'elsewhere';
  game.slices.models.versions.elsewhere = { ...root, id: 'elsewhere', name: 'Another lab', companyId: 'foreign' };
  assert.doesNotMatch(renderToStaticMarkup(<ModelVersionHistoryChart game={game} model={model} />), /Another lab/);
});

test('calibration and policy improvements appear even when every general skill stays flat', () => {
  const game = createInitialState(), root = seed(game);
  root.behavior = { confidentErrorBps: 1200, falseRefusalBps: 700 };
  const model = child(game, root, 'calibration', 'Calibrated version', root.capabilityBps.conversation, 5);
  model.behavior = { ...root.behavior, confidentErrorBps: 600 };
  const html = renderToStaticMarkup(<ModelVersionHistoryChart game={game} model={model} />);
  assert.match(html, /Confident mistakes/);
  assert.match(html, /data-change="gain">−6 points from/);
  assert.match(html, /Lower is better/);
  assert.match(html, /Version scores for confident mistakes/);
});
