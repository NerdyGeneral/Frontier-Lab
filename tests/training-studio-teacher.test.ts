import assert from 'node:assert/strict';
import test from 'node:test';
import { CONTENT } from '../src/content/catalog';
import { FAMILY_SERVING_MULTIPLIER } from '../src/content/model-designs';
import { DISTILLATION_RULES } from '../src/content/wave4-research';
import type { DesignDomain, ModelDesignSpec } from '../src/contracts/model-design';
import { RESOURCE_SCALE as U } from '../src/contracts/types';
import { previewCommand, validateState } from '../src/core/engine';
import { mulDiv } from '../src/core/math';
import { deserializeState, serializeState } from '../src/core/snapshot';
import { trainingRunProgress } from '../src/core/selectors';
import { buildTrainingPlan, getTrainingPreview } from '../src/modules/lab-planner';
import { getTrainingRunProgress } from '../src/modules/training-insights';
import { DEFAULT_MODEL_DESIGN } from '../src/modules/model-design';
import { modelWorkBps } from '../src/modules/model-runtime';
import { studioCompressionTeacher, studioTeacherOptions, teacherStartWork, teacherWorkPending } from '../src/modules/studio-teacher';
import { trainingTeacherForModel } from '../src/modules/training-teacher-work';
import { getCustomizationReadyFixture } from './fixtures/model-customization';
import { NaturalBusinessCampaign } from './fixtures/wave5-business';

function compressionDesign(teacherModelId: string | null, focus: DesignDomain | null = teacherModelId ? 'conversation' : null): ModelDesignSpec {
  return { ...structuredClone(DEFAULT_MODEL_DESIGN), mode: 'adaptation', name: 'Small student', computeBudgetCUw: 24 * U,
    run: { ...DEFAULT_MODEL_DESIGN.run, checkpoints: 'every-10' },
    curriculum: { version: 1, schedule: 'even', stages: [
      { kind: 'broad', shareBps: 8000, focus: null, strengthBps: 0, teacherModelId: null },
      { kind: 'compress', shareBps: 2000, focus, strengthBps: 0, teacherModelId },
    ] } };
}

function setup() {
  const { state, packetId } = getCustomizationReadyFixture(['T1', 'T8']);
  const owner = state.playerCompanyId, baseId = CONTENT.seedModel.id;
  const candidates = studioTeacherOptions(state, owner, CONTENT);
  const teacherId = candidates.filter(candidate => !candidate.reason).sort((a, b) => b.skills[0].scoreBps - a.skills[0].scoreBps)[0].id;
  return { state, owner, baseId, packetId, teacherId, model: state.slices.models.versions[teacherId] };
}

test('compression teacher must be owned, tested for the selected skill and licensed for transfer', () => {
  const { state, owner, baseId, teacherId, model } = setup();
  const selection = (spec: ModelDesignSpec) => studioCompressionTeacher(state, owner, spec, CONTENT);
  assert.equal(selection(compressionDesign(teacherId)).teacher?.model.id, teacherId);
  assert.match(selection(compressionDesign(baseId)).reason!.message, /test/i);
  assert.match(selection(compressionDesign(teacherId, 'reasoning')).reason!.message, /Reasoning, context & multimodal/);
  const foreign = Object.values(state.slices.models.versions).find(candidate => candidate.companyId !== owner)!;
  assert.match(selection(compressionDesign(foreign.id)).reason!.message, /your own models/);
  const before = structuredClone(state);
  before.slices.research.completedByCompany[owner] = before.slices.research.completedByCompany[owner].filter(id => id !== DISTILLATION_RULES.researchId);
  assert.match(studioCompressionTeacher(before, owner, compressionDesign(teacherId), CONTENT).reason!.message, /R13/);
  const restricted = structuredClone(state);
  restricted.slices.models.trainingRuns[model.trainingRunId!].plan!.corpus.rights.weights = false;
  assert.match(studioCompressionTeacher(restricted, owner, compressionDesign(teacherId), CONTENT).reason!.message, /weight transfer/);
});

test('compression reuses the guided target and pays metered teacher serving only between stages', () => {
  const { state, owner, baseId, packetId, teacherId, model } = setup();
  const scenario = new NaturalBusinessCampaign(state, 'studio-teacher');
  const payload = { kind: 'start_training' as const, baseModelId: baseId, packetId, recipeId: 'custom-model-adaptation', modelDesign: compressionDesign(teacherId) };
  const guided = buildTrainingPlan(state, owner, { baseModelId: baseId, packetId, recipeId: 'compact-distillation', teacherModelId: teacherId, teacherDomain: 'conversation' });
  const compression = buildTrainingPlan(state, owner, payload);
  const plain = buildTrainingPlan(state, owner, { ...payload, modelDesign: compressionDesign(null) });
  const marginTarget = model.capabilityBps.conversation - DISTILLATION_RULES.targetMarginBps;
  assert.equal(guided.plan.targets.conversation, Math.min(guided.plan.ceilings.conversation, marginTarget));
  assert.equal(compression.plan.targets.conversation, Math.max(plain.plan.targets.conversation, Math.min(compression.plan.ceilings.conversation, marginTarget)));
  assert.ok(compression.plan.targets.conversation > plain.plan.targets.conversation);
  assert.deepEqual(compression.plan.teacher, guided.plan.teacher);
  const preview = getTrainingPreview(state, owner, payload);
  assert.deepEqual(preview.teacher, compression.plan.teacher);
  const withoutStudentMix = { ...payload.modelDesign, dataMix: { ...payload.modelDesign.dataMix, conversation: 0 } };
  const fromTeacher = getTrainingPreview(state, owner, { ...payload, modelDesign: withoutStudentMix });
  assert.ok(fromTeacher.capabilityRange.minimum.conversation > state.slices.models.versions[baseId].capabilityBps.conversation, 'a teacher can lift an unweighted skill with suitable prepared evidence');
  const quote = previewCommand(state, payload);
  assert.ok(quote.accepted, quote.reason?.message);
  const runId = 'training-' + scenario.queue(payload);
  const run = () => scenario.state.slices.models.trainingRuns[runId];
  scenario.step();
  const boundary = teacherStartWork(run()), work = run().plan!.teacher!.requiredWork;
  assert.equal(work, mulDiv(DISTILLATION_RULES.teacherBaseWorkCUw * FAMILY_SERVING_MULTIPLIER[model.family], modelWorkBps(model), 10000));
  assert.ok(run().completedWork < boundary);
  assert.equal(run().teacherWorkCompleted, 0);
  assert.match(trainingRunProgress(run()).detail, /Train before compression/);
  const early = structuredClone(scenario.state);
  early.slices.models.trainingRuns[runId].teacherWorkCompleted = 1;
  early.slices.models.trainingRuns[runId].teacherPhysicalWork = 1;
  assert.ok(validateState(early).some(error => /Teacher generation preceded/.test(error.message)));
  scenario.until(() => teacherWorkPending(run()) > 0, 20, 'compression boundary');
  assert.equal(run().completedWork, boundary);
  assert.equal(run().teacherWorkCompleted, 0);
  assert.equal(run().checkpointWork, boundary, 'a preceding stage checkpoint can be saved before the teacher serves');
  assert.match(trainingRunProgress(run()).detail, /Generate teacher examples/);
  assert.equal(trainingTeacherForModel(run(), run().checkpointModelId!), undefined);
  const bypassed = structuredClone(scenario.state);
  bypassed.slices.models.trainingRuns[runId].completedWork++;
  assert.ok(validateState(bypassed).some(error => /Compression began before/.test(error.message)));
  const saved = deserializeState(serializeState(scenario.state));
  assert.ok(saved.ok, saved.ok ? undefined : saved.error);
  scenario.state = saved.state;
  scenario.queue({ kind: 'set_job_paused', jobId: runId, paused: true });
  scenario.step();
  assert.equal(run().teacherWorkCompleted, 0);
  scenario.queue({ kind: 'set_job_paused', jobId: runId, paused: false });
  scenario.until(() => run().teacherWorkCompleted === work, 20, 'teacher inference');
  assert.equal(run().completedWork, boundary);
  assert.ok(run().teacherPhysicalWork! > 0);
  assert.ok(scenario.fleet.lastGrants.some(grant => grant.requestId === 'teacher-work:' + runId && grant.grantedWork > 0));
  const progress = getTrainingRunProgress(scenario.state, runId)!;
  assert.equal(progress.stage, 'training');
  assert.equal(progress.lastWeekWork, 0, 'serving work does not count toward the development pace');
  assert.equal(progress.weeksLeft, null);
  scenario.until(() => run().status === 'complete', 20, 'student version');
  const final = scenario.state.slices.models.versions[run().outputModelId];
  const checkpoint = scenario.state.slices.models.versions['checkpoint-' + runId + '-8000'];
  assert.equal(final.capabilityBps.conversation, preview.capabilityRange.minimum.conversation);
  assert.equal(trainingTeacherForModel(run(), final.id)?.modelId, teacherId);
  assert.ok(final.residentMU < checkpoint.residentMU);
  assert.ok(modelWorkBps(final) < modelWorkBps(checkpoint));
  assert.equal(scenario.state.slices.company.ledger.find(entry => entry.id === runId + ':setup')?.amountCents, quote.upfrontCostCents);
});
