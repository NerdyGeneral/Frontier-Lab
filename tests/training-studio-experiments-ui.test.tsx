import assert from 'node:assert/strict';
import test from 'node:test';
import { renderToStaticMarkup } from 'react-dom/server';
import { CONTENT } from '../src/content/catalog';
import { STUDIO_EXPERIMENT_RULES } from '../src/content/training-studio-experiments';
import type { ModelDesignSpec } from '../src/contracts/model-design';
import type { StudioExperimentOutcome } from '../src/contracts/studio-experiments';
import { canonicalStateHash } from '../src/core/canonical';
import { createInitialState } from '../src/core/engine';
import { getGameView } from '../src/core/selectors';
import { DEFAULT_MODEL_DESIGN } from '../src/modules/model-design';
import { withBackbone } from '../src/modules/studio-architecture';
import { studioExperimentKey } from '../src/modules/experimental-models';
import { ModelDesignForecast, ModelDesigner } from '../src/ui/model-designer';
import { AllDisclosuresOpen } from '../src/ui/develop-page';
import { ExperimentalArchitectureChoices, OverTrainingChoice } from '../src/ui/studio-experimental-design-controls';
import { StudioExperimentsPanel } from '../src/ui/studio-experiments-panel';
import { StudioModelOperations } from '../src/ui/studio-model-operations';
import { StudioCommandReview } from '../src/ui/studio-command-review';
import { getStudioCommandReviewReason } from '../src/ui/studio-command-flow';

const noAction = () => assert.fail('Rendering must not submit a choice');
const readable = (html: string) => html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
const foundation = (): ModelDesignSpec => ({ ...structuredClone(DEFAULT_MODEL_DESIGN), name: 'Experimental foundation', mode: 'foundation' });

test('Designer exposes research requirements, incompatible retrieval, the gambling terms, and the Verified analyst build', () => {
  const game = createInitialState(), value = foundation(), before = canonicalStateHash(game);
  const html = renderToStaticMarkup(<ModelDesigner game={game} baseModelId={CONTENT.seedModel.id} packetIds={[]} value={value} onChange={noAction} canAct showForecast={false} />);
  assert.match(html, /aria-label="Apply Verified analyst build/);
  assert.match(readable(html), /Prototype · trial required/);
  const design = readable(renderToStaticMarkup(<ExperimentalArchitectureChoices game={game} value={withBackbone(value, 'recurrent')} advanced onChange={noAction} />));
  assert.match(design, /Recurrent designs cannot use it/);
  assert.match(design, /Start without transfer/);
  assert.match(design, /Complete Cross-architecture transfer/);
  const overTraining = readable(renderToStaticMarkup(<OverTrainingChoice game={game} value={value} onChange={noAction} />));
  assert.match(overTraining, /50% more compute.*30% chance of up to 6.*70% chance of no jump/);
  assert.equal(canonicalStateHash(game), before);
});

test('prototype forecast is identical across hidden company outcomes', () => {
  const trialRules = STUDIO_EXPERIMENT_RULES;
  function forecast(outcome: StudioExperimentOutcome) {
    const game = createInitialState(), companyId = game.playerCompanyId;
    game.slices.research.completedByCompany[companyId].push('T16');
    game.slices.research.experiments[studioExperimentKey(companyId, 'T16')] = {
      researchId: 'T16', companyId, outcome, outcomeScaleBps: trialRules.outcomes[outcome].scaleBps, status: 'prototype',
      outcomeWeightsBps: { strong: trialRules.outcomes.strong.weightBps, asForecast: trialRules.outcomes['as-forecast'].weightBps },
      failureScaleBps: trialRules.outcomes.weak.scaleBps, failureTerms: trialRules.failure,
      drawnWeek: game.week - 1, failedWeek: null, failureSource: null, discount: null, provenWeek: null, trialIds: [],
    };
    const value = foundation(), packetId = CONTENT.starterData.id;
    value.architecture.retrievalNative = true;
    game.slices.data.packets[packetId].prepared = true;
    // Every expandable row open, so the resource row's serving comparison is part of the reading.
    return readable(renderToStaticMarkup(<AllDisclosuresOpen><ModelDesignForecast game={game} baseModelId={CONTENT.seedModel.id} packetIds={[packetId]} value={value} /></AllDisclosuresOpen>));
  }
  const strong = forecast('strong');
  assert.equal(strong, forecast('weak'));
  assert.match(strong, /Prototype The ranges include uncertainty/);
  assert.match(strong, /Serving vs family reference \d+\.\d+–\d+\.\d+/);
});

test('Experimental work shows locked trials and operations with explanations and uses the existing paid review', () => {
  const game = createInitialState(), model = game.slices.models.versions[CONTENT.seedModel.id];
  const props = { game, view: getGameView(game), canAct: true, onQueue: noAction };
  const trials = readable(renderToStaticMarkup(<StudioExperimentsPanel {...props} selectedModelId={model.id} />));
  assert.match(trials, /Research needed/);
  assert.match(trials, /Plan a trial.*Trial records/);
  assert.match(trials, /Complete Neuro-symbolic backbones research/);
  const operations = readable(renderToStaticMarkup(<StudioModelOperations {...props} model={model} onInspect={noAction} />));
  assert.match(operations, /Complete Model merging/);
  assert.match(operations, /Complete Model editing/);
  assert.match(operations, /Discover a quirk on this model first/);
  const payload = { kind: 'start_technology_trial' as const, researchId: 'T5' as const, modelId: model.id, method: 'replication' as const };
  assert.match(getStudioCommandReviewReason(payload) ?? '', /one attempt on this exact version/);
  const review = renderToStaticMarkup(<StudioCommandReview game={game} payload={payload} label="Start technology trial" stale={false} onRefresh={noAction} canRefresh busy={false} />);
  assert.match(review, /studio-experimental-review/);
  assert.match(readable(review), /Technology Neuro-symbolic backbones.*Tested model Seed 0.*Trial method Replication trial/);
});
