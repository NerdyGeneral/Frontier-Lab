import assert from 'node:assert/strict';
import test from 'node:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { technologyOf } from '../src/content/research-eras';
import { canonicalStateHash, getGameView } from '../src/core/index';
import { getTechnologyTrialCandidates } from '../src/modules/technology-trials';
import { SandboxesTrialsPanel } from '../src/ui/sandboxes-trials-panel';
import { StudioTechnologyTrialSelectionProvider } from '../src/ui/studio-interaction-context';
import { getCustomizationReadyFixture } from './fixtures/model-customization';
import { NaturalBusinessCampaign } from './fixtures/wave5-business';

const noAction = () => assert.fail('Inspecting a trial must not submit it.');

test('paid candidate odds, used methods and exact completed history share one trial workspace', () => {
  const researchId = 'trial-verify2';
  const { state } = getCustomizationReadyFixture(technologyOf(researchId)!.requires);
  const candidate = getTechnologyTrialCandidates(state, researchId).find(model => model.baselineReportId);
  assert.ok(candidate);
  const lab = new NaturalBusinessCampaign(state, 'technology-trials-ui');
  const trialId = 'trial:' + lab.queue({ kind: 'start_technology_trial', researchId, modelId: candidate.modelId, method: 'pilot' });
  lab.until(() => lab.state.slices.research.technologyTrials[trialId]?.status === 'complete', 12, 'paid trial for view');
  const game = lab.state, before = canonicalStateHash(game);
  const render = (selection: { researchId: string } | { trialId: string }) => renderToStaticMarkup(
    <StudioTechnologyTrialSelectionProvider value={{ intentId: 1, kind: 'technology-trial', ...selection }}>
      <SandboxesTrialsPanel game={game} view={getGameView(game)} canAct={true} onQueue={noAction} />
    </StudioTechnologyTrialSelectionProvider>,
  );
  const plan = render({ researchId });
  assert.match(plan, /aria-label="Sandbox and technology test views"/);
  assert.match(plan, /role="tab"[^>]+aria-selected="false"[^>]*>Sandboxes<\/button>/);
  assert.match(plan, /Exact versions with a paid baseline/);
  assert.match(plan, /P\(accept\)/);
  assert.match(plan, /data-used-method="(inconclusive|negative)"/);
  assert.match(plan, /type="radio"[^>]+disabled=""/);
  assert.match(plan, /data-studio-review="start_technology_trial"/);
  const history = render({ trialId });
  assert.match(history, /aria-label="Selected trial"/);
  assert.match(history, /Observed score/);
  assert.match(history, /Fee paid/);
  assert.match(history, /Research compute/);
  assert.match(history, /Pilot trial/);
  assert.equal(canonicalStateHash(game), before);
});
