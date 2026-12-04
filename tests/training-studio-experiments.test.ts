import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { CONTENT } from '../src/content/catalog';
import { RESOURCE_SCALE as U } from '../src/contracts/types';
import { previewCommand, validateState } from '../src/core/engine';
import { drawOnce } from '../src/core/random';
import { deserializeState, serializeState } from '../src/core/snapshot';
import { prototypeReleaseRejection, studioExperimentStatus, studioExperimentUse } from '../src/modules/experimental-models';
import { availableExperimentDiscount, experimentLogPacketId, getStudioExperimentView, previewStudioTrial, resolveStudioTrialResult,
  studioExperimentDrawKey, studioExperimentOutcome, studioTrialChanceBps, studioTrialFingerprint, studioTrialTerms } from '../src/modules/experiments';
import { deserializePortableSave } from '../src/persistence/portable-save';
import { NaturalBusinessCampaign } from './fixtures/wave5-business';

function liveLab(prefix: string) {
  const directory = typeof __dirname === 'string' ? join(__dirname, 'fixtures') : join(process.cwd(), 'tests', 'fixtures');
  const save = deserializePortableSave(readFileSync(join(directory, 'training-studio-alpha8-portable.json'), 'utf8'));
  assert.ok(save.ok, save.ok ? undefined : save.error);
  const lab = new NaturalBusinessCampaign(save.state, prefix);
  lab.queue({ kind: 'allocate_compute', serving: lab.fleet.cloudCU + lab.fleet.ownedCU - 40 * U, development: 32 * U, research: 8 * U });
  lab.step();
  return lab;
}

test('trial methods keep their worked costs, acceptance boundaries and exact odds', () => {
  assert.deepEqual(studioTrialTerms('pilot'), { feeCents: 77_000, requiredWork: 3 * U, requiredStaff: U, uncertaintyBps: 1200 });
  assert.deepEqual(studioTrialTerms('controlled'), { feeCents: 140_000, requiredWork: 6 * U, requiredStaff: 2 * U, uncertaintyBps: 500 });
  assert.deepEqual(studioTrialTerms('replication'), { feeCents: 245_000, requiredWork: 8 * U, requiredStaff: 3 * U, uncertaintyBps: 200 });
  assert.deepEqual(resolveStudioTrialResult(6090, 5690, 200, 'replication', 0), { observedBps: 5890, lowerBps: 5690, outcome: 'accepted', accepted: true });
  assert.equal(resolveStudioTrialResult(9990, 3000, 1200, 'pilot', 0.99).outcome, 'inconclusive');
  assert.equal(resolveStudioTrialResult(4990, 5690, 200, 'replication', 0.99).outcome, 'negative');
  assert.equal(studioTrialChanceBps(6090, 5690, 200, 'replication'), 10000);
  assert.equal(studioTrialChanceBps(5690, 5690, 200, 'replication'), 25);
  assert.equal(studioTrialChanceBps(9900, 9850, 200, 'replication'), 0);
  assert.deepEqual([0, 0.2499, 0.25, 0.7499, 0.75].map(draw => studioExperimentOutcome(draw, { strong: 2500, asForecast: 5000 })),
    ['strong', 'strong', 'as-forecast', 'as-forecast', 'weak']);
});

test('a paid retrieval trial remains internal until both resource meters deliver exact proof', () => {
  const lab = liveLab('paid-retrieval-trial'), owner = lab.state.playerCompanyId;
  const researchId = 'T16', key = owner + ':' + researchId;
  const projectId = 'research-' + lab.queue({ kind: 'start_research', researchId });
  lab.until(state => state.slices.research.projects[projectId]?.status === 'complete', 20, 'paid retrieval research');
  const firstDraw = lab.state.slices.research.experiments[key];
  assert.equal(firstDraw.outcome, studioExperimentOutcome(drawOnce(lab.state.seed, 'research:' + studioExperimentDrawKey(owner, researchId)), firstDraw.outcomeWeightsBps));
  assert.equal(studioExperimentStatus(lab.state, owner, researchId), 'locked');
  lab.step();
  assert.equal(studioExperimentStatus(lab.state, owner, researchId), 'prototype');
  assert.equal(getStudioExperimentView(lab.state).options.find(row => row.researchId === researchId)!.outcome, null);

  const source = lab.state.slices.models.versions['model-assurance-studio-setup-command-6'];
  assert.ok(source.modelDesign?.spec.architecture && source.trainingRunId);
  const design = structuredClone(source.modelDesign.spec);
  design.name = 'Internal retrieval trial'; design.architecture!.retrievalNative = true;
  const packetIds = lab.state.slices.models.trainingRuns[source.trainingRunId].plan!.corpus.packetIds;
  const modelId = lab.train({ baseModelId: CONTENT.seedModel.id, packetId: packetIds[0], packetIds, recipeId: 'custom-model-foundation', modelDesign: design });
  const model = lab.state.slices.models.versions[modelId];
  const fingerprint = studioTrialFingerprint(model);
  const renamed = structuredClone(model); renamed.name = 'Same skills and design'; renamed.modelDesign!.spec.name = renamed.name;
  assert.equal(studioTrialFingerprint(renamed), fingerprint);
  const choice = { kind: 'start_technology_trial', researchId, modelId, method: 'controlled' } as const;
  assert.match(previewStudioTrial(lab.state, choice).reason?.message ?? '', /paid capability evaluation/);
  assert.match(prototypeReleaseRejection(lab.state, modelId)?.message ?? '', /Prove this design/);
  assert.ok(model.studioQuirk, 'an actual prototype always has a quirk');
  lab.evaluate(modelId);
  const quote = previewStudioTrial(lab.state, choice);
  assert.equal(quote.accepted, true);
  assert.ok(quote.probabilityBps && quote.probabilityBps > 0);
  assert.equal(quote.memoryMU, model.residentMU);

  const allocation = { ...lab.fleet.allocation };
  lab.queue({ kind: 'allocate_compute', ...allocation, research: 0 });
  const trialId = 'trial:' + lab.queue(choice);
  lab.step();
  assert.equal(lab.state.slices.research.trials[trialId].completedWork, 0);
  assert.equal(lab.state.slices.research.trials[trialId].result, null);
  assert.equal(lab.state.slices.company.ledger.find(row => row.id === trialId + ':fee')?.amountCents, quote.feeCents);
  lab.queue({ kind: 'set_technology_trial_paused', trialId, paused: true });
  lab.queue({ kind: 'allocate_compute', ...allocation });
  lab.step();
  assert.equal(lab.state.slices.research.trials[trialId].completedWork, 0);
  assert.match(previewCommand(lab.state, choice).reason?.message ?? '', /already/);

  const interrupted = new NaturalBusinessCampaign(lab.state, 'cancel-prototype-trial');
  interrupted.queue({ kind: 'cancel_research_job', jobId: trialId });
  interrupted.step();
  const cancelled = interrupted.state.slices.research.trials[trialId];
  assert.equal(cancelled.status, 'cancelled');
  assert.equal(cancelled.result, null);
  assert.equal(cancelled.feeCents, quote.feeCents);
  assert.equal(studioExperimentStatus(interrupted.state, owner, researchId), 'prototype');
  assert.match(previewStudioTrial(interrupted.state, choice).reason?.message ?? '', /already used/);
  interrupted.queue({ ...choice, method: 'pilot' });
  interrupted.step();
  assert.deepEqual(validateState(interrupted.state), []);
  assert.ok(deserializeState(serializeState(interrupted.state)).ok);

  lab.queue({ kind: 'set_technology_trial_paused', trialId, paused: false });
  lab.until(state => state.slices.research.trials[trialId]?.status === 'complete', 10, 'paid trial work');
  const trial = lab.state.slices.research.trials[trialId];
  assert.equal(trial.completedWork, quote.requiredWork);
  assert.equal(trial.completedStaff, quote.requiredStaff);
  assert.ok(trial.physicalWork > 0);
  assert.equal(trial.result?.accepted, true);
  assert.equal(trial.availableWeek, lab.week + 1);
  assert.ok(prototypeReleaseRejection(lab.state, modelId));
  lab.step();
  assert.equal(studioExperimentStatus(lab.state, owner, researchId), 'proven');
  assert.equal(prototypeReleaseRejection(lab.state, modelId), undefined);
  assert.deepEqual(lab.state.slices.models.versions[modelId].modelDesign, model.modelDesign);
  assert.equal(lab.state.slices.research.experiments[key].outcome, firstDraw.outcome);
  assert.ok(deserializeState(serializeState(lab.state)).ok);
  const forged = structuredClone(lab.state);
  forged.slices.research.trials[trialId].result!.observedBps++;
  assert.match(validateState(forged)[0]?.message ?? '', /deterministic draw/);
});

test('abandoning a paid merge discovery recovers one reviewed packet and one same-line staff discount', () => {
  const lab = liveLab('abandon-studio-experiment'), owner = lab.state.playerCompanyId;
  lab.discover('R4C').discover('T9').discover('T12');
  const key = owner + ':T12';
  lab.queue({ kind: 'abandon_studio_experiment', researchId: 'T12' });
  lab.step();
  const experiment = lab.state.slices.research.experiments[key], packetId = experimentLogPacketId(experiment);
  assert.equal(experiment.status, 'failed');
  assert.equal(studioExperimentUse(lab.state, owner, 'T12', 6000)?.scaleBps, 5000);
  assert.equal(Object.hasOwn(lab.state.slices.data.packets, packetId), false);
  assert.equal(availableExperimentDiscount(lab.state.slices.research, owner, 'T16', lab.week + 1), undefined);
  assert.equal(previewCommand(lab.state, { kind: 'abandon_studio_experiment', researchId: 'T12' }).accepted, false);
  const next = { kind: 'start_research', researchId: 'T17' } as const;
  assert.match(previewCommand(lab.state, next).summary ?? '', /25%/);
  const projectId = 'research-' + lab.queue(next);
  lab.step();
  const packet = lab.state.slices.data.packets[packetId];
  assert.ok(packet.prepared);
  assert.deepEqual([packet.readyUnits, packet.behaviorUnits, packet.qualityBps], [60, 60, 8000]);
  assert.deepEqual(lab.state.slices.research.experiments[key].discount, { projectId, requiredStaffBeforeDiscount: 4 * U });
  assert.equal(lab.state.slices.research.projects[projectId].requiredStaff, 3 * U);
  assert.equal(availableExperimentDiscount(lab.state.slices.research, owner, 'T17', lab.week + 1), undefined);
  lab.step(2);
  assert.deepEqual(lab.state.slices.data.packets[packetId], packet);
  lab.queue({ kind: 'set_dataset_archived', packetId, archived: true });
  lab.step();
  assert.deepEqual(lab.state.slices.data.packets[packetId], { ...packet, archived: true });
  assert.deepEqual(validateState(lab.state), []);
  const missing = structuredClone(lab.state); delete missing.slices.data.packets[packetId];
  assert.match(validateState(missing)[0]?.message ?? '', /Trial logs/);
  const unrelated = structuredClone(lab.state);
  unrelated.slices.research.experiments[key].failureSource = projectId.slice('research-'.length);
  assert.match(validateState(unrelated)[0]?.message ?? '', /abandonment/);
});
