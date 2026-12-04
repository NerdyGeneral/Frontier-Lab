import assert from 'node:assert/strict';
import test from 'node:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { technologyOf } from '../src/content/research-eras';
import { canonicalStateHash, createInitialState, getGameView } from '../src/core/index';
import { getTechnologyTrialCandidates } from '../src/modules/technology-trials';
import { SandboxesTrialsPanel } from '../src/ui/sandboxes-trials-panel';
import { StudioIndustrySelectionProvider, StudioTechnologyTrialSelectionProvider } from '../src/ui/studio-interaction-context';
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
  const render = (selection: { researchId: string } | { trialId: string }, state = game) => renderToStaticMarkup(
    <StudioTechnologyTrialSelectionProvider value={{ intentId: 1, kind: 'technology-trial', ...selection }}>
      <SandboxesTrialsPanel game={state} view={getGameView(state)} canAct={true} onQueue={noAction} />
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
  assert.match(plan, /Use trial evidence to reduce the failure share of newly designed models/);
  assert.match(plan, /Accepted proof becomes available the following week/);
  assert.match(plan, /href="#technology\/trial-verify2"/);
  for (const [method, benefit, range] of [
    ['pilot', 'low-cost scouting estimate', 12],
    ['controlled', 'Earn research proof at the standard cost', 5],
    ['replication', 'narrowest score range', 2],
  ] as const) {
    const id = plan.match(new RegExp(`aria-describedby="([^"]+-benefit-${method})"`))?.[1];
    assert.ok(id, method + ' radio should refer to its benefit');
    const description = plan.match(new RegExp(`id="${id}"[^>]*>([\\s\\S]*?)<\\/small>`))?.[1];
    assert.ok(description?.includes(benefit), method);
    assert.ok(description?.includes(`±${range} points before research bonuses`), method);
  }
  const history = render({ trialId });
  assert.match(history, /aria-label="Selected trial"/);
  assert.match(history, /Observed score/);
  assert.match(history, /Fee paid/);
  assert.match(history, /Research compute/);
  assert.match(history, /Pilot trial/);
  assert.match(history, /This scouting result records the observed score/);
  lab.queue({ kind: 'set_model_archived', modelId: candidate.modelId, archived: true });
  lab.step();
  assert.ok(!getTechnologyTrialCandidates(lab.state, researchId).some(model => model.modelId === candidate.modelId));
  assert.match(render({ trialId }, lab.state), /This scouting result records the observed score/);
  assert.equal(canonicalStateHash(game), before);
});

test('factory sandbox benefits stay visible before research and name the exact qualification and export', () => {
  const game = createInitialState(), before = canonicalStateHash(game);
  const html = renderToStaticMarkup(<StudioIndustrySelectionProvider value={{ intentId: 1, kind: 'industry-sandbox' }}>
    <SandboxesTrialsPanel game={game} view={getGameView(game)} canAct={false} onQueue={noAction} />
  </StudioIndustrySelectionProvider>);
  assert.match(html, /role="tab"[^>]+aria-selected="true"[^>]*>Sandboxes<\/button>/);
  assert.match(html, /Sandbox environment/);
  assert.match(html, /Robotic fabrication twin/);
  assert.match(html, /<a href="#technology\/IND7">Robotic fabrication<\/a>/);
  assert.match(html, /70% useful and zero violations/);
  assert.match(html, /<a href="#fabs">Fab automation<\/a>/);
  assert.match(html, /up to 30% more fab throughput/);
  assert.match(html, /up to 900 units of reviewed training data/);
  assert.match(html, /Prepare the exported dataset before training/);
  assert.match(html, /Tools 95%, Coding 65%, Reasoning 85%, Multimodal 80%, Documents 20%/);
  assert.equal(canonicalStateHash(game), before);
});
