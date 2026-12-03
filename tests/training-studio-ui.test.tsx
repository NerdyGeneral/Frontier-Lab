import assert from 'node:assert/strict';
import test from 'node:test';
import { renderToStaticMarkup } from 'react-dom/server';
import { CONTENT } from '../src/content/catalog';
import { DEFAULT_STUDIO_RUN } from '../src/content/training-studio-curriculum';
import { RESOURCE_SCALE as U, type GameState } from '../src/contracts/types';
import type { ModelDesignSpec } from '../src/contracts/model-design';
import { STUDIO_TEMPLATES } from '../src/content/training-studio-templates';
import { advanceWeek, createInitialState, submitCommand } from '../src/core/engine';
import { canonicalStateHash } from '../src/core/canonical';
import { DEFAULT_MODEL_DESIGN, getModelDesignForecast } from '../src/modules/model-design';
import { getDesignChoiceContributions, getStageForecast } from '../src/modules/training-insights';
import { withCaution } from '../src/modules/studio-architecture';
import { ModelDesigner, ModelDesignForecast } from '../src/ui/model-designer';
import { applyStudioTemplate, describeDesignEdit } from '../src/ui/model-design-draft';
import { CautionDial, ContextWindowChoices, NetworkShapeChoices, StagePlanEditor } from '../src/ui/studio-design-controls';
import { StudioStageStrip, WhatChanged } from '../src/ui/studio-stage-strip';
import { DesignChoicesView } from '../src/ui/training-insight-views';

const noAction = () => undefined;
const text = (html: string) => html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
/** The attributes of the button whose accessible name starts with `label`. */
function button(html: string, label: string): string {
  const found = [...html.matchAll(/<button\b([^>]*)>/g)].map(match => match[1]).find(attributes => attributes.includes(`aria-label="${label}`));
  assert.ok(found, 'Missing button: ' + label); return found;
}
const foundation = (patch: Partial<ModelDesignSpec> = {}): ModelDesignSpec => ({ ...structuredClone(DEFAULT_MODEL_DESIGN), name: 'Studio draft', mode: 'foundation', ...patch });
const staged = (): ModelDesignSpec => withCaution(foundation({ curriculum: { version: 1, stages: [{ kind: 'broad', shareBps: 7000, focus: null, strengthBps: 0 }, { kind: 'align', shareBps: 3000, focus: null, strengthBps: 0 }] },
  run: { ...DEFAULT_STUDIO_RUN, checkpoints: 'stage-ends' } }), 3000);
let preparedGame: GameState | null = null;
/** A new lab whose starter dataset is prepared through ordinary commands. */
function prepared(): GameState {
  if (preparedGame) return preparedGame;
  let game = submitCommand(createInitialState(), { kind: 'prepare_data', packetId: CONTENT.starterData.id }).state;
  game = submitCommand(game, { kind: 'allocate_compute', serving: 0, development: 4 * U, research: 0 }).state;
  for (let week = 0; week < 20 && !game.slices.data.packets[CONTENT.starterData.id].prepared; week++) game = advanceWeek(game).state;
  assert.ok(game.slices.data.packets[CONTENT.starterData.id].prepared);
  return preparedGame = game;
}

test('a new lab offers the three complete builds in the simple view, and a build needs no new control to start', () => {
  const game = createInitialState(), before = canonicalStateHash(game);
  const starter = applyStudioTemplate(foundation(), STUDIO_TEMPLATES[0]);
  const html = renderToStaticMarkup(<ModelDesigner game={game} baseModelId={CONTENT.seedModel.id} packetIds={[]} value={starter} onChange={noAction} canAct showForecast={false} />);
  for (const template of STUDIO_TEMPLATES) assert.match(html, new RegExp(`aria-label="Apply ${template.name} build`));
  assert.match(button(html, 'Apply Balanced starter build"'), /aria-pressed="true"/, 'the starter is the neutral design and needs no research');
  assert.match(html, /aria-label="Apply Coding partner build · \d research unlocks needed"/);
  assert.match(html, /aria-label="Apply Assured guardian build · \d research unlocks needed"/);
  assert.match(html, /<button[^>]*aria-pressed="true"[^>]*>Simple<\/button>/, 'the simple view is the default');
  assert.doesNotMatch(html, /Layers &amp; attention heads/, 'the network shape waits in the advanced view');
  assert.doesNotMatch(html, /aria-label="Stage settings"/);
  assert.equal(starter.name, 'Studio draft'); assert.deepEqual(starter.curriculum.stages, [{ kind: 'broad', shareBps: 10000, focus: null, strengthBps: 0 }]);
  assert.equal(canonicalStateHash(game), before);
});

test('stepped context, the caution dial and the network shape show every step with its research', () => {
  const game = createInitialState();
  const context = renderToStaticMarkup(<ContextWindowChoices game={game} value={foundation()} onChange={noAction} />);
  assert.equal((context.match(/<button/g) ?? []).length, 8, 'eight steps, 8K to 1M');
  assert.match(button(context, 'Standard context, 32K tokens"'), /aria-pressed="true"/);
  assert.match(context, /aria-label="64K tokens · Requires Extended context"/);
  assert.match(context, /aria-label="Ultra context, 512K tokens · Requires Ultra-long context"/);
  const caution = renderToStaticMarkup(<CautionDial game={game} value={withCaution(foundation(), -3000)} onChange={noAction} />);
  assert.match(caution, /aria-valuetext="Caution −30% \(more expressive\)"/);
  assert.match(caution, /min="-100" max="100" step="10"/);
  assert.match(text(caution), /Research needed: Expressive responses/);
  const shape = renderToStaticMarkup(<NetworkShapeChoices game={game} value={foundation()} onChange={noAction} />);
  assert.equal((shape.match(/<button/g) ?? []).length, 9 + 7);
  assert.match(button(shape, '24 layers"'), /aria-pressed="true"/); assert.match(button(shape, '16 heads"'), /aria-pressed="true"/);
  assert.match(shape, /aria-label="64 layers · Requires Deep and wide networks"/);
  assert.doesNotMatch(shape, /aria-label="48 layers · Requires/);
});

test('the stage editor offers plans in the simple view and every share, focus and strength in the advanced view', () => {
  const game = createInitialState();
  const simple = renderToStaticMarkup(<StagePlanEditor game={game} value={staged()} advanced={false} onChange={noAction} />);
  assert.match(simple, /aria-label="Align stage plan · Requires Staged training"/);
  assert.match(text(simple), /Research needed for more than one stage: Staged training/);
  assert.doesNotMatch(simple, /Stage settings/);
  const specialise = foundation({ curriculum: { version: 1, stages: [{ kind: 'broad', shareBps: 5500, focus: null, strengthBps: 0 }, { kind: 'specialise', shareBps: 1500, focus: 'conversation', strengthBps: 5000 }, { kind: 'align', shareBps: 3000, focus: null, strengthBps: 0 }] }, run: { ...DEFAULT_STUDIO_RUN, checkpoints: 'stage-ends' } });
  const advanced = renderToStaticMarkup(<StagePlanEditor game={game} value={specialise} advanced onChange={noAction} />);
  assert.match(advanced, /aria-label="Stage settings"/);
  assert.match(text(advanced), /1\. Broad training 55% · the rest of the budget/);
  assert.match(text(advanced), /2\. Specialize .*15%/); assert.match(text(advanced), /3\. Align .*30%/);
  assert.match(advanced, /aria-label="Five points more for Align"/);
  assert.match(advanced, /Focus skill<select/); assert.match(advanced, /aria-valuetext="50% strength"/);
  assert.match(advanced, /aria-pressed="true"[^>]*><span>At every stage end/);
  const adaptation = renderToStaticMarkup(<StagePlanEditor game={game} value={{ ...specialise, mode: 'adaptation' }} advanced onChange={noAction} />);
  assert.match(text(adaptation), /1\. Continued training/);
});

test('the forecast shows the stage strip with each stage as text, a table alternative and the model after each stage', () => {
  const game = prepared(), spec = staged(), packetIds = [CONTENT.starterData.id];
  const options = { baseModelId: CONTENT.seedModel.id, packetId: packetIds[0], packetIds, recipeId: 'custom-model-foundation', modelDesign: spec };
  const forecast = getStageForecast(game, game.playerCompanyId, options)!;
  assert.equal(forecast.stages.length, 2);
  assert.equal(forecast.stages[0].feeCents + forecast.stages[1].feeCents, getModelDesignForecast(game, game.playerCompanyId, CONTENT.seedModel.id, packetIds, spec).feeCents, 'the stage fee shares add up to the setup fee');
  assert.ok(forecast.stages[1].after.reliabilityBps > forecast.stages[0].after.reliabilityBps, 'align raises reliability in its own stage');
  assert.ok(forecast.stages[1].after.behavior.confidentErrorBps < forecast.stages[0].after.behavior.confidentErrorBps, 'the response style is earned in the Align stage');
  const html = renderToStaticMarkup(<StudioStageStrip forecast={forecast} mode="foundation" />);
  assert.equal((html.match(/--stage-share:/g) ?? []).length, 2);
  assert.match(html, /aria-label="Broad training: 70% of the budget, 16\.8 CUw, [^"]*saves a model at its end/);
  assert.match(html, /aria-label="Align: 30% of the budget, 7\.2 CUw/);
  assert.match(button(html, 'Align:'), /aria-pressed="true"/, 'the last stage is chosen first');
  assert.match(html, /Show skills as/); assert.match(html, /<table/);
  assert.match(text(html), /After align · 0–100/);
  assert.match(text(html), /Confident errors/);
  assert.doesNotMatch(html, /NaN|undefined/);
  const page = renderToStaticMarkup(<ModelDesignForecast game={game} baseModelId={CONTENT.seedModel.id} packetIds={packetIds} value={spec} />);
  assert.match(page, /class="studio-stage-strip"/); assert.match(page, /What changed/);
});

test('what changed names each edit and its effect with signs and words, and choices list stages and caution', () => {
  const game = prepared(), packetIds = [CONTENT.starterData.id];
  const before = foundation(), after = { ...before, architecture: { ...before.architecture, layers: 48 } };
  assert.deepEqual(describeDesignEdit(before, after), ['Layers 24 → 48']);
  assert.deepEqual(describeDesignEdit(before, staged()), ['Caution 0% → +30%', 'Stages: Broad training 100% → Broad training 70%, Align 30%', 'Checkpoints at 50% → at stage ends']);
  const html = renderToStaticMarkup(<WhatChanged game={game} baseModelId={CONTENT.seedModel.id} packetIds={packetIds} edits={[{ before, after }, { before: after, after: staged() }]} domains={['conversation', 'documents', 'coding', 'tools']} />);
  const items = [...html.matchAll(/<li>([\s\S]*?)<\/li>/g)].map(match => text(match[1]));
  assert.equal(items.length, 2); assert.match(items[1], /^ ?Layers 24 → 48/, 'newest first');
  assert.match(html, /data-change="(gain|loss)">[^<]*[+−]\d/, 'a coloured change always carries its sign');
  assert.match(html, /Setup fee \+/);
  const empty = renderToStaticMarkup(<WhatChanged game={game} baseModelId={CONTENT.seedModel.id} packetIds={packetIds} edits={[]} domains={['conversation']} />);
  assert.match(text(empty), /Your next five edits will appear here/);
  const spec = staged(), rows = getDesignChoiceContributions(game, game.playerCompanyId, CONTENT.seedModel.id, packetIds, spec);
  assert.deepEqual(rows.map(row => row.id).sort(), ['behavior', 'stage-align']);
  const align = rows.find(row => row.id === 'stage-align')!;
  assert.ok(align.reliabilityDelta > 0 && align.feeCentsDelta > 0);
  const choices = text(renderToStaticMarkup(<DesignChoicesView rows={rows} spec={spec} domains={['conversation', 'documents', 'coding', 'tools']} />));
  assert.match(choices, /Align stage: 30% of the budget/); assert.match(choices, /Caution: \+30% \(more careful\)/);
  assert.match(choices, /Confident errors −\d/);
});
