import assert from 'node:assert/strict';
import test from 'node:test';
import { renderToStaticMarkup } from 'react-dom/server';
import { CONTENT } from '../src/content/catalog';
import { RESOURCE_SCALE as U, type GameState } from '../src/contracts/types';
import type { ModelDesignSpec } from '../src/contracts/model-design';
import { advanceWeek, createInitialState, submitCommand } from '../src/core/engine';
import { canonicalStateHash } from '../src/core/canonical';
import { DEFAULT_MODEL_DESIGN } from '../src/modules/model-design';
import { getBackboneComparison, getDesignChoiceContributions, getTrainingRunChecks, getTrainingTime } from '../src/modules/training-insights';
import { withBackbone, withContextK } from '../src/modules/studio-architecture';
import { ModelDesigner } from '../src/ui/model-designer';
import { BackboneChoices, BackboneComparison, HybridDial } from '../src/ui/studio-backbone-controls';
import { ContextWindowChoices } from '../src/ui/studio-design-controls';
import { DesignChoicesView, RunChecksView } from '../src/ui/training-insight-views';

const noAction = () => undefined;
const text = (html: string) => html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
const foundation = (patch: Partial<ModelDesignSpec> = {}): ModelDesignSpec => ({ ...structuredClone(DEFAULT_MODEL_DESIGN), name: 'Backbone draft', mode: 'foundation', ...patch });
let preparedGame: GameState | null = null;
function prepared(): GameState {
  if (preparedGame) return preparedGame;
  let game = submitCommand(createInitialState(), { kind: 'prepare_data', packetId: CONTENT.starterData.id }).state;
  game = submitCommand(game, { kind: 'allocate_compute', serving: 0, development: 4 * U, research: 0 }).state;
  for (let week = 0; week < 20 && !game.slices.data.packets[CONTENT.starterData.id].prepared; week++) game = advanceWeek(game).state;
  return preparedGame = game;
}

test('a new lab sees every backbone card with what it is good for, costs and cannot do, locked behind its research', () => {
  const game = createInitialState(), before = canonicalStateHash(game);
  const html = renderToStaticMarkup(<BackboneChoices game={game} value={foundation()} advanced={false} baseModelId={CONTENT.seedModel.id} packetIds={[]} onChange={noAction} />);
  assert.match(html, /aria-label="Transformer"[^>]*aria-pressed="true"|aria-pressed="true"[^>]*aria-label="Transformer"/);
  for (const [name, research] of [['State-space', 'State-space backbones'], ['Recurrent', 'Recurrent backbones'], ['Hybrid', 'Hybrid backbones'], ['Neuro-symbolic', 'Neuro-symbolic backbones']])
    assert.match(html, new RegExp(`aria-label="${name} · Requires ${research}"`), name);
  assert.equal((text(html).match(/Good for/g) ?? []).length, 5); assert.equal((text(html).match(/Cannot/g) ?? []).length, 5);
  assert.match(text(html), /running summary/, 'state-space is explained by what it does');
  assert.match(text(html), /one step at a time/, 'recurrent is explained by what it does');
  assert.match(text(html), /Advanced capabilities report showing long context 40/, 'the T2 evidence is named');
  assert.doesNotMatch(html, /This design on each backbone/, 'the simple view has no comparison');
  assert.equal(canonicalStateHash(game), before);
});

test('the hybrid dial at both ends and the middle, and the 1M window on the right and wrong backbone', () => {
  for (const share of [1000, 5000, 9000]) {
    const html = renderToStaticMarkup(<HybridDial value={withBackbone(foundation(), 'hybrid', share)} onChange={noAction} />);
    assert.match(html, new RegExp(`aria-valuetext="${share / 100}% of layers use attention"`));
  }
  const game = createInitialState();
  const transformer = renderToStaticMarkup(<ContextWindowChoices game={game} value={withContextK(foundation(), 1024)} onChange={noAction} />);
  assert.match(transformer, /aria-label="1M tokens · Requires Ultra/); assert.match(text(transformer), /state-space or recurrent backbone pays half/);
  const stateSpace = renderToStaticMarkup(<ContextWindowChoices game={game} value={withBackbone(withContextK(foundation(), 1024), 'state-space')} onChange={noAction} />);
  assert.match(text(stateSpace), /This backbone pays half/); assert.match(text(stateSpace), /larger long-context bonus/);
});

test('the comparison row shows the design on every backbone in one table, and the readouts name the backbone', () => {
  const game = prepared(), packetIds = [CONTENT.starterData.id], spec = withBackbone(foundation({ computeBudgetCUw: 24 * U }), 'recurrent');
  const comparison = getBackboneComparison(game, game.playerCompanyId, CONTENT.seedModel.id, packetIds, spec)!;
  assert.deepEqual(comparison.rows.map(row => row.backbone), ['transformer', 'state-space', 'recurrent', 'hybrid', 'neuro-symbolic']);
  const recurrent = comparison.rows.find(row => row.current)!, transformer = comparison.rows[0];
  assert.ok(recurrent.servingCUwPer1000 < transformer.servingCUwPer1000 && recurrent.residentMU < transformer.residentMU && recurrent.responseTimeBps < transformer.responseTimeBps);
  assert.equal(recurrent.weeklyCapCUw, 16 * U);
  const html = renderToStaticMarkup(<BackboneComparison game={game} value={spec} baseModelId={CONTENT.seedModel.id} packetIds={packetIds} />);
  // One table, not bars plus a table: each trained skill is a column.
  assert.match(html, /This design on each backbone/); assert.match(html, /<th scope="col">Conversation<\/th>/);
  assert.equal((html.match(/<tbody>[\s\S]*?<\/tbody>/)?.[0].match(/<tr\b/g) ?? []).length, 5, 'every backbone has a row');
  assert.match(text(html), /Recurrent · this design/); assert.match(text(html), /16 CUw a week/); assert.match(html, /<table/);
  const rows = getDesignChoiceContributions(game, game.playerCompanyId, CONTENT.seedModel.id, packetIds, spec);
  const backbone = rows.find(row => row.id === 'backbone')!;
  assert.ok(backbone.servingCUwPer1000Delta < 0 && backbone.responseTimeDelta < 0);
  assert.match(text(renderToStaticMarkup(<DesignChoicesView rows={rows} spec={spec} domains={['conversation', 'documents', 'coding', 'tools']} />)), /Backbone: Recurrent instead of Transformer.*Response time −25% \(faster\)/);
  const checks = getTrainingRunChecks(game, game.playerCompanyId, { requiredMemory: U, feeCents: 1, preparationStaff: 0, fixedResult: true, design: { ...spec, computeBudgetCUw: 48 * U }, workCUw: 48 * U });
  assert.match(text(renderToStaticMarkup(<RunChecksView checks={checks} />)), /trains at most 16 CUw a week, so this one takes at least 3 weeks/);
  assert.equal(getTrainingTime(game, game.playerCompanyId, 48 * U, U).weeksNow, 48, "the weekly cap limits the weeks when it is below the fleet");
});

test('the designer shows the backbone inside its Architecture tab, and the build templates on the Plan tab', () => {
  const game = createInitialState();
  const html = renderToStaticMarkup(<ModelDesigner game={game} baseModelId={CONTENT.seedModel.id} packetIds={[]} value={withBackbone(foundation(), 'hybrid', 2500)} onChange={noAction} canAct showForecast={false} />);
  const architecture = html.match(/<section class="develop-form-section"[^>]*data-section="architecture"[\s\S]*?(?=<section class="develop-form-section")/)?.[0] ?? '';
  assert.match(html, /role="tab"[^>]*aria-controls="[^"]+-section-architecture"[^>]*>Architecture<\/button>/); assert.match(text(architecture), /Hybrid \(25% attention\)/, 'the backbone sits in the Architecture section');
  assert.doesNotMatch(html, /<option value="backbone"/, 'no view menu picks the layer');
  assert.match(text(html), /Hybrid \(25% attention\)/); assert.match(html, /aria-valuetext="25% of layers use attention"/);
  assert.match(html, /aria-label="Apply Support desk build/); assert.match(html, /aria-label="Apply Long-context analyst build/);
});
