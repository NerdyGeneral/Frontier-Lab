import test from 'node:test';
import assert from 'node:assert/strict';
import { CONTENT } from '../src/content/catalog';
import { AGENT_ORDERS } from '../src/content/wave3-agents';
import type { AgentConfiguration } from '../src/contracts/wave3-agents';
import { createInitialState } from '../src/core/engine';
import { agentCharacterTermsForModel, agentStageNeeds } from '../src/modules/agents';
import { DEFAULT_MODEL_DESIGN, getAISystemForecastModel, getModelDesignForecast } from '../src/modules/model-design';
import { characterForecast } from '../src/modules/studio-character';

test('P3 and P4 follow the worked bounded, approval and strategic planner examples', () => {
  const state = createInitialState(), spec = DEFAULT_MODEL_DESIGN;
  const forecast = getModelDesignForecast(state, state.playerCompanyId, CONTENT.seedModel.id, [], spec);
  const model = getAISystemForecastModel(spec, forecast);
  const termsFor = (corrigibility: number, autonomy: number, confidentErrorBps: number) => {
    const studio = { ...model.modelDesign!.studio, characterForecast: { ...characterForecast(model), corrigibility, autonomy, strategy: 7740 } };
    return agentCharacterTermsForModel({ ...model, behavior: { confidentErrorBps, falseRefusalBps: 700 }, modelDesign: { ...model.modelDesign!, studio } })!;
  };
  const operator = termsFor(6370, 7660, 960), guardian = termsFor(7050, 1800, 915);
  assert.equal(operator.boundedOverreachBps, 340);
  assert.equal(guardian.boundedOverreachBps, 303);
  assert.equal(operator.plannerRepeatBps, 9130);
  assert.equal(operator.reviewStaffMultiplierBps, 7340);
  assert.equal(guardian.reviewStaffMultiplierBps, 12000);
  assert.equal(agentCharacterTermsForModel(state.slices.models.versions[CONTENT.seedModel.id]), null);

  const terms = AGENT_ORDERS[0];
  const configuration: AgentConfiguration = { mode: 'approval', verification: 'independent', tools: [], maxSteps: 12, maxRetries: 0, workBudget: 1 };
  const review = { stage: 'review' as const, terms, configuration, plannedTools: [], lookupIndex: 0, model };
  const oldReview = agentStageNeeds(review).staff;
  assert.equal(agentStageNeeds({ ...review, model: { ...model, characterTerms: operator } }).staff, Math.floor(oldReview * 0.734));
  assert.equal(agentStageNeeds({ ...review, model: { ...model, characterTerms: guardian }, configuration: { ...configuration, mode: 'draft' } }).staff, oldReview);
});
