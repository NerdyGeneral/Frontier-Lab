import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import type { ReactNode } from 'react';
import { RESOURCE_SCALE as U } from '../src/contracts/types';
import type { GameState } from '../src/contracts/types';
import { CONTENT } from '../src/content/catalog';
import { canonicalStateHash, getGameView } from '../src/core/index';
import { createInitialState, previewCommand } from '../src/core/engine';
import { deserializeState } from '../src/core/snapshot';
import { getQualifiedReleaseRehearsal } from '../src/modules/release-rehearsals';
import { ProductControlHistory, ProductControlSectionsProvider } from '../src/ui/product-control-section';
import { ReleaseOperationsControls } from '../src/ui/release-operations-controls';
import { ProductEfficiencyControls } from '../src/ui/applied-research-panel';
import { RuntimeGuardrailsPanel } from '../src/ui/runtime-guardrails-panel';
import { AssuredApiPanel } from '../src/ui/assured-api-panel';
import { BatchInferencePanel } from '../src/ui/batch-inference-panel';
import { BatchPlanningPanel } from '../src/ui/batch-planning-panel';
import { FeedbackPanel } from '../src/ui/feedback-panel';
import { FeedbackReviewPanel } from '../src/ui/feedback-review-panel';
import { batchScenario } from './fixtures/wave14-batch';
import { NaturalBusinessCampaign } from './fixtures/wave5-business';

function props(game: GameState, productId: string) {
  return { game, productId, view: getGameView(game), canAct: true, onQueue: () => assert.fail('Rendering must not submit a command') };
}
function render(children: ReactNode, flat = true) {
  return renderToStaticMarkup(<ProductControlSectionsProvider value={flat}>{children}</ProductControlSectionsProvider>);
}

test('progressed hosted controls expose every routine section without nested disclosures and leave game state unchanged', () => {
  const { state, productId } = batchScenario({ protectedApi: true });
  const panel = props(state, productId), before = canonicalStateHash(state);
  const children = <>
    <ReleaseOperationsControls {...panel} />
    <ProductEfficiencyControls {...panel} />
    <RuntimeGuardrailsPanel {...panel} />
    <AssuredApiPanel {...panel} />
    <BatchInferencePanel {...panel} />
    <FeedbackPanel {...panel} />
    <FeedbackReviewPanel {...panel} />
  </>;
  const html = render(children);
  assert.doesNotMatch(html, /<details\b|<summary\b/);
  for (const title of ['Manage model releases', 'Rehearse a model release', 'Serving efficiency',
    'Runtime guardrails', 'Audit setup and costs', 'What the checker covers', 'Assured API contracts',
    'Batch inference', 'Placement and cost forecast', 'Study rules']) {
    assert.match(html, new RegExp('class="product-control-heading">' + title + '</h4>'), title);
  }
  assert.match(html, /<label[^>]*>Secondary model<select\b/, 'The exact secondary model remains directly selectable');
  for (const label of ['Install and audit guardrails', 'Accept batch order', 'Start four-week feedback study']) {
    assert.ok(html.includes(label), label + ' remains available');
  }
  const original = render(children, false);
  assert.match(original, /<details\b/);
  assert.match(original, /<summary>Manage model releases<\/summary>/);
  assert.equal(canonicalStateHash(state), before);
});

test('flat batch planning calculates its forecast immediately without a removed disclosure toggle', () => {
  const { state, productId, modelId } = batchScenario();
  const panel = <BatchPlanningPanel {...props(state, productId)}
    options={{ productId, modelId, orderId: 'archive-tagging', weeklyWorkCapCUw: 4 * U }}
    poolId="auto" onPoolChange={() => {}} />;
  const flat = render(panel);
  assert.match(flat, /Placement comparison at the selected capacity/);
  assert.match(flat, /Inspect \/ select pool/);
  assert.match(flat, /Forecast assumptions/);
  assert.doesNotMatch(flat, /<details\b/);
  const original = render(panel, false);
  assert.match(original, /<summary>Placement and cost forecast<\/summary>/);
  assert.doesNotMatch(original, /Placement comparison at the selected capacity/);
});

test('feedback review progress and controls stay visible after a real study and paid review are started', () => {
  const { state, productId } = batchScenario();
  const run = new NaturalBusinessCampaign(state, 'flat-feedback-controls');
  const studyId = 'feedback-study:' + run.queue({ kind: 'start_feedback_study', productId, sampling: 'representative', consent: 'hosted-only' });
  run.step(5);
  assert.ok(run.state.slices.data.feedbackStudies![studyId].totalCases > 0);
  run.queue({ kind: 'start_feedback_review', studyId, mode: 'verified' }); run.step();
  const html = render(<FeedbackReviewPanel {...props(run.state, productId)} />);
  assert.doesNotMatch(html, /<details\b/);
  assert.match(html, /Data review/);
  assert.match(html, /Pause feedback review|Dataset ready|Available Week/);
  const original = render(<FeedbackReviewPanel {...props(run.state, productId)} />, false);
  assert.match(original, /<details\b/);
});

test('hosted report history keeps all records mounted while exposing only one selected report', () => {
  const history = <ProductControlHistory label="Inspect prior work" records={[
    { id: 'newest', label: 'Week 12', content: <input aria-label="Newest record draft" defaultValue="retained" /> },
    { id: 'older', label: 'Week 8', content: <p>Older record</p> },
  ]} />;
  const flat = render(history);
  assert.match(flat, /Inspect prior work/);
  assert.match(flat, /<option value="newest" selected="">Week 12/);
  assert.match(flat, /<div hidden=""><p>Older record<\/p><\/div>/);
  assert.match(flat, /Newest record draft/);
  const original = render(history, false);
  assert.doesNotMatch(original, /hidden=|<select\b/);
  assert.match(original, /Older record/);
});

test('locked API services explain their research requirements in the hosted workspace', () => {
  const state = createInitialState(CONTENT, 'release'), panel = props(state, 'not-deployed');
  const children = <><AssuredApiPanel {...panel} /><BatchInferencePanel {...panel} /></>;
  const html = render(children);
  assert.match(html, /Assured API contracts/);
  assert.match(html, /Enterprise operations \(R12\), Behavior cases \(R1A\), Preference tuning \(R5\)/);
  assert.match(html, /Batch inference/);
  assert.match(html, /install the batch scheduler/);
  assert.match(html, /recent paid token invoice/);
  assert.doesNotMatch(html, /<details\b/);
  assert.equal(render(children, false), '', 'Unrelated workbenches retain their existing locked presentation');
});

test('release views keep comparison and preparation mounted while paused, ready and stopped status stays above the selector', () => {
  const loaded = deserializeState(readFileSync(new URL('./fixtures/wave7-snapshot.json', import.meta.url), 'utf8'));
  assert.ok(loaded.ok, loaded.ok ? '' : loaded.error);
  const run = new NaturalBusinessCampaign(loaded.state, 'release-section-ui');
  const productId = 'product:natural-business-command-8', candidateModelId = 'model-wave7-natural-command-9';
  run.queue({ kind: 'start_release_rehearsal', productId, candidateModelId });
  run.until(state => !!getQualifiedReleaseRehearsal(state, productId, candidateModelId), 10, 'completed model comparison');
  const releaseId = 'prepared-release:' + run.queue({ kind: 'start_prepared_release', productId, candidateModelId });
  run.step(); run.queue({ kind: 'set_prepared_release_paused', releaseId, paused: true }); run.step();
  const paused = render(<ReleaseOperationsControls {...props(run.state, productId)} />);
  assert.match(paused, /Release preparation paused/);
  assert.ok(paused.indexOf('Release preparation paused') < paused.indexOf('aria-label="Release workflow"'));
  assert.match(paused, /class="product-release-panel"[^>]*hidden=""/);
  assert.match(paused, /Rehearse a model release/);
  assert.match(paused, /Resume preparation/);
  assert.doesNotMatch(paused, /<details\b/);

  const stopped = new NaturalBusinessCampaign(structuredClone(run.state), 'release-stopped-ui');
  stopped.queue({ kind: 'discard_prepared_release', releaseId }); stopped.step();
  const stoppedHtml = render(<ReleaseOperationsControls {...props(stopped.state, productId)} />);
  assert.match(stoppedHtml, /Last release preparation stopped/);
  assert.ok(stoppedHtml.indexOf('Last release preparation stopped') < stoppedHtml.indexOf('aria-label="Release workflow"'));

  run.queue({ kind: 'set_prepared_release_paused', releaseId, paused: false });
  run.until(state => state.slices.products.preparedReleases![releaseId].status === 'ready', 6, 'ready model preparation'); run.step();
  const ready = render(<ReleaseOperationsControls {...props(run.state, productId)} canAct={false} />);
  assert.match(ready, /Release preparation ready to switch/);
  assert.ok(ready.indexOf('Release preparation ready to switch') < ready.indexOf('aria-label="Release workflow"'));
  const selector = ready.match(/<div class="product-service-choices"[^>]*>([\s\S]*?)<\/div>/)?.[1];
  assert.ok(selector); assert.doesNotMatch(selector, /disabled/, 'Observers can inspect either release view');
  assert.match(selector, /aria-pressed="true"[^>]*>Prepare release/);
  const original = render(<ReleaseOperationsControls {...props(run.state, productId)} />, false);
  assert.match(original, /<summary>Manage model releases<\/summary>/);
  assert.doesNotMatch(original, /aria-label="Release workflow"/);
});

test('the Week 553 stopped canary overrides a ready bundle in the release status strip', () => {
  const loaded = deserializeState(readFileSync(new URL('./fixtures/wave27-canary-published.json', import.meta.url), 'utf8'));
  assert.ok(loaded.ok, loaded.ok ? '' : loaded.error);
  const game = loaded.state, before = canonicalStateHash(game);
  assert.equal(game.week, 553);
  const canary = Object.values(game.slices.products.canaryReleases ?? {}).find(item => item.status === 'stopped');
  assert.ok(canary);
  assert.equal(game.slices.products.preparedReleases![canary.releaseId].status, 'ready');
  const quote = previewCommand(game, { kind: 'promote_prepared_release', releaseId: canary.releaseId });
  assert.equal(quote.accepted, false);
  assert.match(quote.reason!.message, /This canary stopped/);
  const html = render(<ReleaseOperationsControls {...props(game, canary.productId)} />);
  const strip = html.match(/<div class="product-release-status" role="status">([\s\S]*?)<\/div>/)?.[1];
  assert.ok(strip);
  assert.match(strip, /Canary stopped · handover blocked/);
  assert.ok(strip.includes(quote.reason!.message), 'The visible strip must explain the same gate as the handover action');
  assert.doesNotMatch(strip, /ready to switch|Open Prepare release to review the handover/);
  assert.equal(canonicalStateHash(game), before);
});
