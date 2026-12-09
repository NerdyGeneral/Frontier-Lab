import assert from 'node:assert/strict';
import test from 'node:test';
import { renderToStaticMarkup } from 'react-dom/server';
import { CONTENT } from '../src/content/catalog';
import { RESOURCE_SCALE as U, type CommandPayload, type GameState } from '../src/contracts/types';
import type { ModelDesignSpec } from '../src/contracts/model-design';
import { advanceWeek, submitCommand } from '../src/core/engine';
import { canonicalStateHash } from '../src/core/canonical';
import { DEFAULT_MODEL_DESIGN } from '../src/modules/model-design';
import type { TrainingOptions } from '../src/modules/lab-planner';
import { getDatasetContributions, getSkillLimits, getTrainingCurve, getTrainingRunChecks, type RivalBenchmarks } from '../src/modules/training-insights';
import { ProgressCurve, ScoreBars } from '../src/ui/model-development-charts';
import { ModelDesignForecast } from '../src/ui/model-designer';
import { DatasetContributionsView, DesignChoicesView, RivalComparisonView, RunChecksView, SkillLimitsView, TrainingCurveView, TrainingRecordSummary,
  TrainingRunProgressView, TrainingValueView } from '../src/ui/training-insight-views';
import { createPlayerOnlyState } from './fixtures/player-only';

const text = (html: string) => html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
function queue(game: GameState, payload: CommandPayload, id: string): GameState {
  const result = submitCommand(game, payload, CONTENT, id); assert.ok(result.accepted, result.reason?.message); return result.state;
}
function until(game: GameState, predicate: (state: GameState) => boolean, max = 60): GameState {
  for (let week = 0; week < max && !predicate(game); week++) { const result = advanceWeek(game); assert.ok(result.accepted, result.reason?.message); game = result.state; }
  assert.ok(predicate(game)); return game;
}
let cached: GameState | null = null;
function prepared() {
  if (cached) return structuredClone(cached);
  let game = createPlayerOnlyState();
  game = queue(game, { kind: 'prepare_data', packetId: CONTENT.starterData.id }, 'insight-data');
  game = queue(game, { kind: 'allocate_compute', serving: 0, development: 4 * U, research: 0 }, 'insight-compute');
  cached = until(game, state => state.slices.data.packets[CONTENT.starterData.id].prepared);
  return structuredClone(cached);
}
const spec: ModelDesignSpec = { ...structuredClone(DEFAULT_MODEL_DESIGN), name: 'Insight check', computeBudgetCUw: 24 * U };
const options = (design = spec): TrainingOptions => ({ baseModelId: CONTENT.seedModel.id, packetId: CONTENT.starterData.id, packetIds: [CONTENT.starterData.id],
  recipeId: `custom-model-${design.mode}`, modelDesign: design });

test('score bars draw a score, a reachable end and a reference tick, and write each value beside its bar', () => {
  const html = renderToStaticMarkup(<ScoreBars label="Limits" legend={{ value: 'Expected', reach: 'With complete data', mark: 'Design ceiling' }} rows={[
    { id: 'conversation', label: 'Conversation', note: '40 of 95 examples', title: 'Conversation: expected 52', valueBps: 5200, reachBps: 6100, markBps: 6990, values: <strong>52</strong>, change: 'Missing examples', tone: 'mixed' },
    { id: 'coding', label: 'Coding', title: 'Coding: expected 30', valueBps: 3000, values: <strong>30</strong>, tone: 'flat' },
  ]} />);
  assert.match(html, /data-bar-skill="conversation" data-change="mixed" title="Conversation: expected 52"/);
  assert.match(html, /style="--start:69\.9%;--low:52%;--high:61%"/);
  assert.match(html, /mdc-bar-start/);
  assert.match(html, /style="--start:0%;--low:30%;--high:30%"/, 'a row without a reach or tick draws the score alone');
  assert.equal((html.match(/mdc-bar-start/g) ?? []).length, 1, 'only rows with a reference get a tick');
  assert.match(text(html), /Design ceiling Expected With complete data/);
  assert.match(text(html), /40 of 95 examples/); assert.match(text(html), /Missing examples/);
  const plain = renderToStaticMarkup(<ScoreBars label="Plain" legend={{ value: 'Expected', reach: 'With complete data', mark: 'Design ceiling' }} rows={[
    { id: 'coding', label: 'Coding', title: 'Coding', valueBps: 3000, values: '30' }]} />);
  assert.doesNotMatch(plain, /With complete data|Design ceiling/, 'the key names only marks that are drawn');
});

test('the progress curve plots one score on a 0–100 scale with saved checkpoints as titled points', () => {
  const html = renderToStaticMarkup(<ProgressCurve label="Conversation across training" nowBps={4000} points={[
    { atBps: 0, minBps: 4000, maxBps: 4000, checkpoint: false, label: 'start' },
    { atBps: 5000, minBps: 4600, maxBps: 4600, checkpoint: true, label: 'Saved checkpoint at 50%: Conversation 46' },
    { atBps: 10000, minBps: 5200, maxBps: 5200, checkpoint: true, label: 'Finished model: Conversation 52' },
  ]} />);
  assert.match(html, /role="img" aria-label="Conversation across training"/);
  assert.match(html, /points="0,60 50,54 100,48"/);
  assert.match(html, /title="Saved checkpoint at 50%: Conversation 46"/);
  assert.match(html, /title="Finished model: Conversation 52"/);
  assert.match(html, /class="mdc-curve-now"/);
  assert.doesNotMatch(html, /mdc-curve-high/, 'a fixed result draws no range');
});

test('the explanation views write every number as text and name each limit in words', () => {
  const game = prepared(), before = canonicalStateHash(game);
  const rows = getSkillLimits(game, game.playerCompanyId, options());
  const limits = renderToStaticMarkup(<SkillLimitsView rows={rows} custom />);
  // The bars live in the summary's skills table; this expandable row is the exact table behind them.
  assert.match(limits, /<th scope="col">Limit<\/th>/);
  assert.equal((limits.match(/data-limit-skill=/g) ?? []).length, 7, 'the exact table lists every skill');
  assert.doesNotMatch(limits, /data-skill=/, 'the limits table never claims the forecast table rows');
  assert.match(text(limits), /limits \d of \d trained skills/);
  for (const row of rows) assert.ok(text(limits).includes((row.expectedBps / 100).toLocaleString('en-US', { maximumFractionDigits: 1 })), row.domain);
  assert.match(text(limits), /Not trained/);

  const contributions = renderToStaticMarkup(<DatasetContributionsView rows={getDatasetContributions(game, game.playerCompanyId, options())} domains={['conversation', 'documents', 'coding', 'tools']} />);
  assert.ok(text(contributions).includes(game.slices.data.packets[CONTENT.starterData.id].name));
  assert.match(text(contributions), /Adds Conversation \+/);
  assert.match(text(renderToStaticMarkup(<DesignChoicesView rows={[]} spec={spec} domains={['conversation']} />)), /Default design choices/);

  const curve = getTrainingCurve(game, game.playerCompanyId, options());
  const progress = renderToStaticMarkup(<TrainingCurveView curve={curve} />);
  assert.equal((progress.match(/<tr>/g) ?? []).length - 1, curve.points.length, 'the table has one row per progress point');
  assert.match(text(progress), /Saved at 50%: \S+ Finished: \S+/);
  assert.match(text(progress), /100% \S+ Finished model/);
  const checks = renderToStaticMarkup(<RunChecksView checks={getTrainingRunChecks(game, game.playerCompanyId, { requiredMemory: 4 * U, feeCents: 1, preparationStaff: 0, fixedResult: true })} />);
  assert.match(text(checks), /Nothing blocks this run/);
  assert.match(checks, /data-status="ok"><strong>Ready<\/strong>/);
  assert.equal(canonicalStateHash(game), before, 'explanations never change the lab');
});

test('rival and value views compare in words as well as marks', () => {
  const benchmarks: RivalBenchmarks = { models: 1, reliability: { scoreBps: 9000, modelName: 'Atlas', companyName: 'Harbor AI' }, skills: {
    conversation: { scoreBps: 6000, modelName: 'Atlas', companyName: 'Harbor AI' }, documents: { scoreBps: 4000, modelName: 'Atlas', companyName: 'Harbor AI' },
    coding: { scoreBps: 3000, modelName: 'Atlas', companyName: 'Harbor AI' }, tools: null } };
  const rivals = text(renderToStaticMarkup(<RivalComparisonView benchmarks={benchmarks} expected={{ conversation: 5000, documents: 4500, coding: 3000, tools: 2000 }} reliabilityBps={9100} />));
  assert.match(rivals, /Ahead in 2 of 5/);
  assert.match(rivals, /50 vs 60 −10 behind/); assert.match(rivals, /45 vs 40 \+5 ahead/); assert.match(rivals, /30 vs 30 Level/);
  assert.match(rivals, /No rival score/);
  assert.match(text(renderToStaticMarkup(<RivalComparisonView benchmarks={{ ...benchmarks, models: 0 }} expected={{}} reliabilityBps={0} />)), /No rival model to compare yet/);
  const value = text(renderToStaticMarkup(<TrainingValueView start={{ conversation: 4000, documents: 3000 }} expected={{ conversation: 5000, documents: 2500 }} feeCents={50_000}
    workCUw={10 * U} time={{ allocatedCU: 4 * U, totalCU: 8 * U, weeksNow: 3, weeksAllCompute: 2 }} />));
  assert.match(value, /\+10 points across 1 skill · −5 across 1 that fall/);
  assert.match(value, /Setup fee per point gained \$50/);
  assert.match(value, /At current development share 3 weeks 4 CU/);
  assert.match(value, /With all lab compute 2 weeks 8 CU/);
});

test('a running run shows progress, pace and the finish, and the finished model keeps a training record', () => {
  let game = prepared();
  game = queue(game, { kind: 'assign_founder', allocations: { research: 0, ml: U, data: 0, infrastructure: 0, commercial: 0, hardware: 0 } }, 'insight-ml');
  game = queue(game, { kind: 'start_training', ...options() } as CommandPayload, 'insight-run');
  const runId = 'training-insight-run';
  game = until(game, state => (state.slices.models.trainingRuns[runId]?.completedWork ?? 0) > 0);
  const live = text(renderToStaticMarkup(<TrainingRunProgressView game={game} runId={runId} />));
  assert.match(live, /\d+(\.\d+)?% About \d+ weeks? left at last week’s pace · Week \d+/);
  assert.match(live, /Next saved checkpoint 50%/);
  assert.match(live, /Now At finish/);
  assert.match(live, /Setup fee paid \$/);
  assert.equal(renderToStaticMarkup(<TrainingRunProgressView game={game} runId="missing" />), '');
  game = until(game, state => state.slices.models.trainingRuns[runId].status === 'complete');
  const model = game.slices.models.versions[game.slices.models.trainingRuns[runId].outputModelId];
  const record = text(renderToStaticMarkup(<TrainingRecordSummary game={game} model={model} />));
  assert.match(record, /matches its forecast/);
  assert.match(record, /Before Finished/);
  assert.match(record, /Training work 24 CUw/);
  const finished = text(renderToStaticMarkup(<TrainingRunProgressView game={game} runId={runId} />));
  assert.match(finished, /100% Finished in Week \d+/); assert.match(finished, /Next saved checkpoint None left/);
});

test('the custom forecast keeps every explanation as an expandable row inside its three tabs and leads with the net change', () => {
  const game = prepared();
  const html = renderToStaticMarkup(<ModelDesignForecast game={game} baseModelId={CONTENT.seedModel.id} packetIds={[CONTENT.starterData.id]} value={spec} />);
  assert.doesNotMatch(html, /<select/, 'The forecast has no view menus.');
  assert.deepEqual([...html.matchAll(/role="tab"[^>]*>([^<]+)<\/button>/g)].map(match => match[1]), ['Skills', 'Cost and time', 'Behaviour'], 'One row of tabs, with no tabs inside a tab.');
  assert.equal((html.match(/class="develop-summary-panel" role="tabpanel"/g) ?? []).length, 3, 'Every tab stays mounted.');
  for (const label of ['What limits each skill', 'What each dataset adds', 'What each design choice changes', 'Progress by checkpoint', 'Skills after each training stage', 'Against rival models',
    'Resources', 'Value and time', 'Run checks', 'Stages and assumptions', 'Reliability and responses', 'Character forecast']) assert.ok(new RegExp('<summary[^>]*><span>' + label + '</span>').test(html), label);
  assert.match(html, /class="develop-skill-table"/, 'The skills table is always visible.');
  assert.match(html, /<th scope="col">Limited by<\/th>/);
  assert.match(text(html), /\+\d+(\.\d+)? points across \d skills?/);
  assert.match(text(html), /\dB active of 4B/, 'serving cost, memory and active size sit beside the skills for every design');
});
