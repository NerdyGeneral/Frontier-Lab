import assert from 'node:assert/strict';
import test from 'node:test';
import { renderToStaticMarkup } from 'react-dom/server';
import { CONTENT } from '../src/content/catalog';
import { DEFAULT_STUDIO_RUN } from '../src/content/training-studio-curriculum';
import { STUDIO_TEMPLATES } from '../src/content/training-studio-templates';
import { RESOURCE_SCALE as U, type GameState } from '../src/contracts/types';
import type { ModelDesignSpec } from '../src/contracts/model-design';
import type { StudioRunSpec, StudioStageSpec } from '../src/contracts/training-studio';
import { advanceWeek, createInitialState, submitCommand } from '../src/core/engine';
import { canonicalStateHash } from '../src/core/canonical';
import { DEFAULT_MODEL_DESIGN } from '../src/modules/model-design';
import { getDesignChoiceContributions, getStageForecast, getTrainingRunChecks } from '../src/modules/training-insights';
import { withCaution } from '../src/modules/studio-architecture';
import { ModelDesigner } from '../src/ui/model-designer';
import { applyStudioTemplate, describeDesignEdit } from '../src/ui/model-design-draft';
import { RunChoices, StagePlanEditor, runSummary } from '../src/ui/studio-design-controls';
import { StudioStageStrip } from '../src/ui/studio-stage-strip';
import { DesignChoicesView, RunChecksView, TrainingValueView } from '../src/ui/training-insight-views';

const noAction = () => undefined;
const text = (html: string) => html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
const stage = (kind: StudioStageSpec['kind'], shareBps: number, strengthBps = 0): StudioStageSpec => ({ kind, shareBps, focus: null, strengthBps, teacherModelId: null });
const run = (patch: Partial<StudioRunSpec> = {}): StudioRunSpec => ({ ...DEFAULT_STUDIO_RUN, ...patch });
const foundation = (patch: Partial<ModelDesignSpec> = {}): ModelDesignSpec => ({ ...structuredClone(DEFAULT_MODEL_DESIGN), name: 'Run draft', mode: 'foundation', ...patch });
function button(html: string, label: string): string {
  const found = [...html.matchAll(/<button\b([^>]*)>/g)].map(match => match[1]).find(attributes => attributes.includes(`aria-label="${label}`));
  assert.ok(found, 'Missing button: ' + label); return found;
}
let preparedGame: GameState | null = null;
function prepared(): GameState {
  if (preparedGame) return preparedGame;
  let game = submitCommand(createInitialState(), { kind: 'prepare_data', packetId: CONTENT.starterData.id }).state;
  game = submitCommand(game, { kind: 'allocate_compute', serving: 0, development: 4 * U, research: 0 }).state;
  for (let week = 0; week < 20 && !game.slices.data.packets[CONTENT.starterData.id].prepared; week++) game = advanceWeek(game).state;
  return preparedGame = game;
}

test('the run layer: a one-line summary in the simple view, every choice with its research in the advanced view', () => {
  const game = createInitialState(), before = canonicalStateHash(game);
  const simple = renderToStaticMarkup(<RunChoices game={game} value={foundation()} baseModelId={CONTENT.seedModel.id} advanced={false} onChange={noAction} />);
  assert.match(text(simple), /Balanced profile · standard workspace · checkpoints at 50% and the end · normal priority/);
  assert.doesNotMatch(simple, /<button/, 'the simple view adds no controls');
  const advanced = renderToStaticMarkup(<RunChoices game={game} value={foundation({ run: run({ profile: 'ambitious' }) })} baseModelId={CONTENT.seedModel.id} advanced onChange={noAction} />);
  for (const heading of ['Risk profile', 'Training workspace', 'Saved checkpoints', 'Priority']) assert.match(text(advanced), new RegExp(heading));
  assert.match(advanced, /aria-label="Ambitious · Requires Efficient adaptation"/);
  assert.match(button(advanced, 'Ambitious'), /aria-pressed="true"/);
  assert.match(advanced, /aria-label="Recompute activations · Requires Activation recomputation"/);
  assert.match(advanced, /aria-label="Large batches · Requires Large-batch training"/);
  assert.match(advanced, /aria-label="Every 10% · Requires Checkpoint automation"/);
  assert.match(advanced, /aria-label="Rush · Rush priority needs a released product/);
  assert.doesNotMatch(advanced, /Branch from this checkpoint/, 'a branch is offered only from a saved checkpoint');
  assert.doesNotMatch(advanced, /NaN|undefined/);
  assert.equal(runSummary(foundation({ run: run({ profile: 'stable', workspace: 'large-batch', checkpoints: 'every-10', priority: 'rush' }) })),
    'Stable profile · large batches workspace · checkpoints every 10% · rush priority');
  assert.equal(canonicalStateHash(game), before);
});

test('the stage editor offers red-team to every run and replay only when improving a model', () => {
  const game = createInitialState();
  const html = renderToStaticMarkup(<StagePlanEditor game={game} value={foundation()} advanced={false} onChange={noAction} />);
  assert.match(html, /aria-label="Align and red-team stage plan · Requires Staged training and Red-team stages"/);
  assert.doesNotMatch(html, /Replay stage plan/);
  const adaptation = renderToStaticMarkup(<StagePlanEditor game={game} value={{ ...foundation(), mode: 'adaptation' }} advanced={false} onChange={noAction} />);
  assert.match(adaptation, /aria-label="Replay stage plan · Requires Staged training and Replay stages"/);
  const replay = { ...foundation(), mode: 'adaptation' as const, curriculum: { version: 1 as const, schedule: 'even' as const, stages: [stage('broad', 7000), stage('replay', 3000, 2500)] } };
  const rows = renderToStaticMarkup(<StagePlanEditor game={game} value={replay} advanced onChange={noAction} />);
  assert.match(text(rows), /2\. Replay/); assert.match(rows, /aria-valuetext="25% replay"/); assert.match(rows, /max="50" step="5"/);
  assert.match(text(rows), /Only 80% of this stage’s compute builds skills/);
  assert.match(button(rows, 'Replay stage plan'), /aria-pressed="true"/);
  const red = renderToStaticMarkup(<StagePlanEditor game={game} value={foundation({ curriculum: { version: 1, schedule: 'even', stages: [stage('broad', 6500), stage('align', 2500), stage('red-team', 1000)] }, run: run({ checkpoints: 'stage-ends' }) })} advanced onChange={noAction} />);
  assert.match(text(red), /3\. Red-team .*10%/); assert.match(text(red), /unsafe answers fall by 40%/);
  assert.match(red, /aria-label="Every 10% · Requires Checkpoint automation"/, 'the stage editor offers the same checkpoint choices');
});

test('the designer lists Enterprise documents and keeps the run choices in the Budget section', () => {
  const game = createInitialState();
  const html = renderToStaticMarkup(<ModelDesigner game={game} baseModelId={CONTENT.seedModel.id} packetIds={[]} value={applyStudioTemplate(foundation(), STUDIO_TEMPLATES[0])} onChange={noAction} canAct showForecast={false} />);
  assert.match(html, /aria-label="Apply Enterprise documents build · \d research unlocks needed"/);
  assert.match(text(html), /Broad training 55% · Align 30% · Red-team 15%/, 'Assured guardian has its red-team stage');
  const enterprise = applyStudioTemplate(foundation(), STUDIO_TEMPLATES.find(item => item.id === 'enterprise')!);
  assert.deepEqual([enterprise.architecture.backbone, enterprise.family, enterprise.run], ['hybrid', 'medium', run({ checkpoints: 'stage-ends' })]);
  // The run choices sit in the Budget section beside the budget, as headed rows of the one form.
  const budget = html.match(/<section class="develop-form-section"[^>]*data-section="budget"[\s\S]*$/)?.[0] ?? '';
  assert.match(budget, /<h4 class="develop-subheading">Run choices<\/h4>/);
  assert.match(budget, /Compare training budgets/, 'the budget comparison is an expandable row beside it');
  assert.match(text(html), /Balanced profile · standard workspace/);
});

test('readouts: the stage strip shows unsafe answers for a red-team stage, choices name the run rows, value splits the work', () => {
  const game = prepared(), packetIds = [CONTENT.starterData.id];
  const spec = withCaution(foundation({ curriculum: { version: 1, schedule: 'even', stages: [stage('broad', 6500), stage('align', 2500), stage('red-team', 1000)] }, run: run({ checkpoints: 'stage-ends' }) }), 3000);
  const options = { baseModelId: CONTENT.seedModel.id, packetId: packetIds[0], packetIds, recipeId: 'custom-model-foundation', modelDesign: spec };
  const forecast = getStageForecast(game, game.playerCompanyId, options)!;
  assert.equal(forecast.stages[1].after.unsafeComplianceBps, 1200); assert.equal(forecast.stages[2].after.unsafeComplianceBps, 880, 'a two-thirds red-team stage: 12.0% to 8.8%');
  const strip = renderToStaticMarkup(<StudioStageStrip forecast={forecast} mode="foundation" />);
  assert.match(strip, /aria-label="Red-team: 10% of the budget/);
  assert.match(text(strip), /Unsafe answers/); assert.match(text(strip), /fewer unsafe answers/);
  assert.match(strip, /<td class="model-design-skill-change">−3\.2<\/td>/, 'the change carries its sign as text');
  const choices = getDesignChoiceContributions(game, game.playerCompanyId, CONTENT.seedModel.id, packetIds, { ...spec, run: run({ checkpoints: 'stage-ends', profile: 'ambitious' }) });
  assert.ok(choices.some(row => row.id === 'stage-red-team' && row.unsafeComplianceDelta < 0));
  const view = text(renderToStaticMarkup(<DesignChoicesView rows={choices} spec={{ ...spec, run: run({ checkpoints: 'stage-ends', profile: 'ambitious' }) }} domains={['conversation', 'documents', 'coding', 'tools']} />));
  assert.match(view, /Red-team stage: 10% of the budget/); assert.match(view, /Unsafe answers −3\.2 points/);
  assert.match(view, /Risk profile: Ambitious/); assert.match(view, /Training work \+9\.6 CUw/);
  const value = text(renderToStaticMarkup(<TrainingValueView start={{ conversation: 2000 }} expected={{ conversation: 3000 }} feeCents={100_000} workCUw={34.85 * U}
    time={{ allocatedCU: 4 * U, totalCU: 4 * U, weeksNow: 9, weeksAllCompute: 9 }} workParts={{ budget: 24 * U, profile: 9.6 * U, workspace: 0, checkpoints: 1.25 * U }} />));
  assert.match(value, /24 CUw budget/); assert.match(value, /\+9\.6 CUw risk profile/); assert.match(value, /\+1\.25 CUw extra checkpoints/);
  assert.deepEqual(describeDesignEdit(foundation(), foundation({ run: run({ profile: 'ambitious', priority: 'rush' }) })), ['Risk profile balanced → ambitious', 'Priority normal → rush']);
});

test('run checks name the workspace, warn about a rush and a red-team policy report, with a word beside every status', () => {
  const game = prepared();
  const checks = getTrainingRunChecks(game, game.playerCompanyId, { requiredMemory: 6 * U, feeCents: 0, preparationStaff: 0, fixedResult: false, varianceBps: 500,
    design: foundation({ curriculum: { version: 1, schedule: 'even', stages: [stage('broad', 9000), stage('red-team', 1000)] }, run: run({ workspace: 'recompute', priority: 'rush', profile: 'ambitious' }) }) });
  assert.match(checks.find(item => item.id === 'memory')!.label, /with the recompute workspace/);
  assert.ok(checks.some(item => item.id === 'priority'));
  assert.equal(checks.find(item => item.id === 'red-team')!.status, 'warning');
  assert.match(checks.find(item => item.id === 'result')!.label, /±5 points per skill/);
  const html = renderToStaticMarkup(<RunChecksView checks={checks} />);
  assert.match(html, /data-status="warning"><strong>Check<\/strong>/);
});
