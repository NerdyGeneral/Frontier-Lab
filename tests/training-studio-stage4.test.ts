import test from 'node:test';
import assert from 'node:assert/strict';
import { CONTENT } from '../src/content/catalog';
import { COMPRESS_RULES, REINFORCE_RULES } from '../src/content/training-studio-curriculum';
import { STUDIO_TEMPLATES } from '../src/content/training-studio-templates';
import type { ModelDesignSpec } from '../src/contracts/model-design';
import type { StudioStageSpec } from '../src/contracts/training-studio';
import { RESOURCE_SCALE as U } from '../src/contracts/types';
import { createInitialState } from '../src/core/engine';
import { mulDiv } from '../src/core/math';
import { DEFAULT_MODEL_DESIGN, getAISystemForecastModel, getModelDesignForBase, getModelDesignForecast, modelDesignShapeRejection, studioResearchIds } from '../src/modules/model-design';
import { customReinforceEvidenceRejection } from '../src/modules/model-design-training';
import { buildTrainingPlan } from '../src/modules/lab-planner';
import { distilledCeilingBps, studioBehaviorOutcome, studioModelResidentMU } from '../src/modules/studio-curriculum';

const state = createInitialState();
const owner = state.playerCompanyId;
const base = CONTENT.seedModel.id;
const stage = (kind: StudioStageSpec['kind'], shareBps: number): StudioStageSpec => ({ kind, shareBps, focus: null, strengthBps: 0, teacherModelId: null });
const design = (stages: StudioStageSpec[], overrides?: Partial<ModelDesignSpec>): ModelDesignSpec => ({
  ...DEFAULT_MODEL_DESIGN, name: 'Stage 4 test', mode: 'foundation', curriculum: { version: 1, schedule: 'even', stages }, ...overrides,
});
const forecast = (spec: ModelDesignSpec) => getModelDesignForecast(state, owner, base, [], spec);

test('full Reinforce trades conversation capacity for reasoning and tool capacity, with a checkable error penalty', () => {
  const broad = forecast(design([stage('broad', 10000)]));
  const spec = design([stage('broad', 7500), stage('reinforce', 2500)]);
  const reinforced = forecast(spec);
  assert.ok(studioResearchIds(spec).includes('T7'));
  assert.equal(reinforced.advancedCeilings.reasoning, mulDiv(broad.advancedCeilings.reasoning, REINFORCE_RULES.ceilingBps.reasoning, 10000, 'nearest'));
  assert.equal(reinforced.ceilings.tools, mulDiv(broad.ceilings.tools, REINFORCE_RULES.ceilingBps.tools, 10000, 'nearest'));
  assert.equal(reinforced.ceilings.conversation, mulDiv(broad.ceilings.conversation, REINFORCE_RULES.ceilingBps.conversation, 10000, 'nearest'));
  const start = reinforced.studio.stages[1].startWork;
  const behavior = { confidentErrorBps: 1000, falseRefusalBps: 700 };
  assert.equal(studioBehaviorOutcome(reinforced.studio.stages, behavior, undefined, start)?.confidentErrorBps, behavior.confidentErrorBps);
  assert.equal(studioBehaviorOutcome(reinforced.studio.stages, behavior, undefined, reinforced.workCUw)?.confidentErrorBps, 1100);
  const checked = forecast(design([stage('broad', 6500), stage('reinforce', 2500), stage('red-team', 1000)]));
  assert.equal(studioBehaviorOutcome(checked.studio.stages, behavior, undefined, checked.workCUw)?.confidentErrorBps, behavior.confidentErrorBps);
  const independent = forecast({ ...spec, system: { version: 1, kind: 'adaptive', maxPasses: 2, search: 'single', verifier: 'independent', stopping: 'fixed' } });
  assert.equal(independent.studio.stages[1].behaviorBps.confidentErrorBps, 10000);
});

test('Reinforce admission needs task examples and reviewed cases', () => {
  const spec = design([stage('broad', 7500), stage('reinforce', 2500)]);
  const { plan } = buildTrainingPlan(state, owner, { baseModelId: base, packetId: CONTENT.starterData.id, recipeId: 'custom-model-foundation', modelDesign: spec }, CONTENT);
  assert.match(customReinforceEvidenceRejection(spec, plan)?.message ?? '', /reviewed behavior cases/);
  plan.corpus.behaviorUnits = REINFORCE_RULES.requiredBehaviorUnits;
  assert.ok(customReinforceEvidenceRejection(spec, plan), 'reviewed cases alone do not demonstrate the tasks');
  plan.corpus.relevantUnits.tools = U;
  assert.equal(customReinforceEvidenceRejection(spec, plan), undefined);
  assert.ok(customReinforceEvidenceRejection({ ...spec, dataMix: { ...spec.dataMix, tools: 0 } }, plan), 'task examples must have a positive weight');
});

test('compression is last and saves only the memory and serving reduction earned at the checkpoint', () => {
  const uncompressed = forecast(design([stage('broad', 10000)]));
  const spec = design([stage('broad', 8000), stage('compress', 2000)]);
  const compressed = forecast(spec);
  const boundary = compressed.studio.stages[1].startWork;
  assert.equal(compressed.residentMU, mulDiv(uncompressed.residentMU, COMPRESS_RULES.residentMemoryBps, 10000, 'ceil'));
  assert.equal(compressed.servingWorkBps, mulDiv(uncompressed.servingWorkBps, COMPRESS_RULES.servingWorkBps, 10000, 'nearest'));
  assert.equal(compressed.ceilings.tools, mulDiv(uncompressed.ceilings.tools, distilledCeilingBps(COMPRESS_RULES.servingWorkBps), 10000, 'nearest'));
  assert.equal(distilledCeilingBps(COMPRESS_RULES.servingWorkBps), 9700, 'a full round costs 3% of every skill limit');
  assert.equal(compressed.requiredMemory, uncompressed.requiredMemory, 'the workspace must hold the uncompressed model before finishing');
  assert.equal(studioModelResidentMU(compressed.residentMU, compressed.studio, boundary), uncompressed.residentMU);
  const halfway = studioModelResidentMU(compressed.residentMU, compressed.studio, (boundary + compressed.workCUw) / 2);
  assert.ok(halfway < uncompressed.residentMU && halfway > compressed.residentMU);
  assert.match(modelDesignShapeRejection(design([stage('broad', 7000), stage('compress', 2000), stage('align', 1000)]))?.message ?? '', /finish the run/);
});

test('an improvement keeps its distilled savings, and each further Distil and compress round saves again down to the floor', () => {
  const spec = design([stage('broad', 8000), stage('compress', 2000)]);
  const original = forecast(spec);
  const saved = getAISystemForecastModel(spec, original);
  const next = structuredClone(state);
  next.slices.models.versions[saved.id] = { ...saved, companyId: owner };
  const baseSpec = getModelDesignForBase(saved);
  const plain = getModelDesignForecast(next, owner, saved.id, [], { ...baseSpec, curriculum: { ...baseSpec.curriculum, stages: [stage('broad', 10000)] } });
  assert.equal(plain.residentMU, original.residentMU, 'training without the stage keeps the saving');
  assert.equal(plain.servingWorkBps, original.servingWorkBps);
  assert.equal(plain.studio.compression?.endServingBps, COMPRESS_RULES.servingWorkBps);
  const again = getModelDesignForecast(next, owner, saved.id, [], { ...baseSpec, curriculum: spec.curriculum });
  assert.equal(again.studio.compression?.startServingBps, COMPRESS_RULES.servingWorkBps);
  assert.equal(again.studio.compression?.endServingBps, mulDiv(COMPRESS_RULES.servingWorkBps, COMPRESS_RULES.servingWorkBps, 10000, 'nearest'));
  assert.ok(again.servingWorkBps < original.servingWorkBps && again.residentMU < original.residentMU, 'a second round saves again');
  assert.ok(again.ceilings.tools < plain.ceilings.tools, 'and costs a little more skill limit');
  // Keep distilling: the saving stops at the floor and the stage then says it saves nothing more.
  let model = { ...saved, companyId: owner };
  const ends: number[] = [];
  const chain = structuredClone(state);
  for (let round = 0; round < 8; round++) {
    chain.slices.models.versions[model.id] = model;
    const forecastRound = getModelDesignForecast(chain, owner, model.id, [], { ...getModelDesignForBase(model), curriculum: spec.curriculum });
    ends.push(forecastRound.studio.compression!.endServingBps);
    model = { ...getAISystemForecastModel({ ...getModelDesignForBase(model), curriculum: spec.curriculum }, forecastRound), id: 'distil-round-' + round, companyId: owner };
    if (round === 7) assert.match(forecastRound.notes.join(' '), /already distilled as far as it goes/, JSON.stringify(ends) + forecastRound.notes.filter(note => /istil/.test(note)).join(' '));
  }
  assert.ok(ends.every((end, index) => index === 0 || end <= ends[index - 1]) && Math.min(...ends) === COMPRESS_RULES.minServingBps, JSON.stringify(ends));
  assert.equal(distilledCeilingBps(COMPRESS_RULES.minServingBps), 9118, 'the deepest distillation costs about 9% of every skill limit');
});

test('continued training keeps extra resident memory carried by an adapter after compression', () => {
  const spec = design([stage('broad', 8000), stage('compress', 2000)]);
  const original = forecast(spec);
  const model = getAISystemForecastModel(spec, original);
  const withAdapter = { ...model, companyId: owner, residentMU: model.residentMU + U };
  const next = structuredClone(state);
  next.slices.models.versions[model.id] = withAdapter;
  const improved = getModelDesignForecast(next, owner, model.id, [], getModelDesignForBase(withAdapter));
  assert.equal(improved.residentMU, withAdapter.residentMU);
});

test('the Tool agent curriculum and the two small compressed templates expose their authored tradeoffs', () => {
  const template = (id: string) => STUDIO_TEMPLATES.find(value => value.id === id)!.design;
  assert.deepEqual(template('tool-agent').curriculum.stages.map(item => item.kind), ['broad', 'reinforce', 'red-team', 'align']);
  for (const id of ['edge', 'volume-chat']) assert.equal(template(id).curriculum.stages.at(-1)?.kind, 'compress');
  assert.equal(template('volume-chat').curriculum.schedule, 'efficient');
});
