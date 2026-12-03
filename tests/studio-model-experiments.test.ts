import assert from 'node:assert/strict';
import test from 'node:test';
import { EDIT_RULES, MERGE_RULES } from '../src/content/studio-model-experiments';
import { previewCommand, validateState } from '../src/core/engine';
import { mulDiv } from '../src/core/math';
import { deserializeState, serializeState } from '../src/core/snapshot';
import { inheritedModelRights } from '../src/modules/model-runtime';
import { CONTENT } from '../src/content/catalog';
import { mergeSkillBps } from '../src/modules/studio-model-experiments';
import { studioModelExperimentForOutput, studioModelExperimentJobId } from '../src/modules/studio-model-lineage';
import { syntheticModelAncestry } from '../src/modules/synthetic-evidence';
import { getStudioOperationReadyFixture } from './fixtures/studio-model-experiments';

test('merge uses the authored coding and conversation examples', () => {
  assert.equal(mergeSkillBps(8154, 6000, MERGE_RULES.gapLossBps, 200), 7416);
  assert.equal(mergeSkillBps(5637, 6400, MERGE_RULES.gapLossBps, 200), 6010);
});

test('paid merge and edit settle fixed work and preserve independent provenance', () => {
  const { run, modelIdA, modelIdB } = getStudioOperationReadyFixture();
  const models = () => run.state.slices.models.versions, operation = (id: string) => run.state.slices.models.studioModelExperiments[id];
  const [a, b] = [models()[modelIdA], models()[modelIdB]];
  const merge = { kind: 'merge_models' as const, modelIdA, modelIdB, name: 'Combined model' };
  const edit = { kind: 'edit_model' as const, modelId: modelIdA, quirkId: a.studioQuirk!.id };
  const quoted = previewCommand(run.state, merge);
  assert.ok(quoted.accepted, quoted.reason?.message);
  assert.equal(quoted.upfrontCostCents, MERGE_RULES.feeBaseCents + mulDiv(a.modelDesign!.spec.parameterMillions, MERGE_RULES.feePerBillionCents, 1000));
  assert.equal(previewCommand(run.state, edit).upfrontCostCents, EDIT_RULES.feeCents);
  const mergeId = studioModelExperimentJobId(run.queue(merge));
  assert.match(previewCommand(run.state, { ...merge, modelIdA: modelIdB, modelIdB: modelIdA, name: 'Renamed merge' }).reason!.message, /already has a merge/);
  const editId = studioModelExperimentJobId(run.queue(edit));
  run.until(() => operation(mergeId)?.status === 'complete' && operation(editId)?.status === 'complete', 20, 'paid model operations');
  const mergeRun = operation(mergeId), editRun = operation(editId), merged = models()[mergeRun.outputModelId], edited = models()[editRun.outputModelId];
  for (const job of [mergeRun, editRun]) {
    assert.equal(job.completedWork, job.requiredWork);
    assert.ok(job.physicalWork > 0);
    assert.equal(run.state.slices.company.ledger.find(entry => entry.id === job.id + ':fee')?.amountCents, job.feeCents);
    assert.equal(models()[job.outputModelId].evaluationReportId, undefined);
  }
  assert.equal(studioModelExperimentForOutput(run.state, merged.id)?.id, mergeId);
  assert.equal(merged.reliabilityBps, Math.min(a.reliabilityBps, b.reliabilityBps));
  assert.equal(merged.capabilityBps.documents, mergeSkillBps(a.capabilityBps.documents, b.capabilityBps.documents, MERGE_RULES.gapLossBps, mergeRun.result!.sideEffectBps));
  assert.ok(merged.modelDesign?.studio.experimental.some(use => use.researchId === 'T12' && !use.proven));
  assert.equal(merged.studioQuirk?.chanceBps, 10000);
  assert.ok([modelIdA, modelIdB].every(id => syntheticModelAncestry(run.state, merged.id).includes(id)));
  const rights = inheritedModelRights(run.state, merged.id, CONTENT), first = inheritedModelRights(run.state, a.id, CONTENT), second = inheritedModelRights(run.state, b.id, CONTENT);
  assert.deepEqual(rights, { hosted: first.hosted && second.hosted, weights: first.weights && second.weights });
  assert.match(previewCommand(run.state, { ...merge, modelIdA: merged.id }).reason!.message, /merged back into its own ancestry/);
  assert.equal(edited.residentMU, a.residentMU);
  assert.deepEqual(edited.policy, a.policy);
  assert.notEqual(edited.studioQuirk?.id, a.studioQuirk?.id);
  assert.equal(edited.capabilityBps.documents, Math.max(0, a.capabilityBps.documents - editRun.result!.sideEffectBps));
  assert.equal(models()[a.id].studioQuirk?.id, a.studioQuirk?.id);
  const saved = deserializeState(serializeState(run.state));
  assert.ok(saved.ok, saved.ok ? undefined : saved.error);
  const changed = structuredClone(saved.state);
  changed.slices.models.versions[merged.id].capabilityBps.documents++;
  assert.ok(validateState(changed).some(error => /result differs from its frozen input/.test(error.message)));
});
