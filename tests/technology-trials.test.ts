import assert from 'node:assert/strict';
import test from 'node:test';
import { CONTENT } from '../src/content/catalog';
import { technologyOf } from '../src/content/research-eras';
import { TECHNOLOGY_TRIAL_RULES } from '../src/content/technology-trials';
import type { TechnologyTrial } from '../src/contracts/technology-trials';
import { RESOURCE_SCALE as U } from '../src/contracts/types';
import { previewCommand, submitCommand, validateState } from '../src/core/engine';
import { deserializeState, serializeState } from '../src/core/snapshot';
import { assertTechnologyTrials } from '../src/core/technology-trial-validation';
import { resolveStudioTrialResult, studioTrialChanceBps, studioTrialFingerprint } from '../src/modules/experiments';
import { researchAssistantTrialTargets } from '../src/modules/slot-math';
import { findTechnologyTrialProof, getTechnologyTrialCandidates, previewTechnologyTrial, technologyTrialDrawKey,
  technologyTrialRequests, technologyTrialTerms } from '../src/modules/technology-trials';
import { getCustomizationReadyFixture } from './fixtures/model-customization';
import { createPlayerOnlyState } from './fixtures/player-only';
import { NaturalBusinessCampaign } from './fixtures/wave5-business';

const discovery = 'trial-verify2';

test('technology trial methods reproduce the authored fixed-point worked example', () => {
  const initial = technologyOf(discovery)!.trial!;
  const [pilot, controlled, replication] = (['pilot', 'controlled', 'replication'] as const)
    .map(method => technologyTrialTerms(initial, method));
  assert.deepEqual([pilot.feeCents, pilot.points, pilot.requiredStaff, pilot.requiredWork, pilot.uncertaintyBps], [77000, 18, U, 3 * U, 1200]);
  assert.deepEqual([controlled.feeCents, controlled.points, controlled.requiredStaff, controlled.requiredWork, controlled.uncertaintyBps],
    [140000, 32, 2 * U, 6 * U, 500]);
  assert.deepEqual([replication.feeCents, replication.points, replication.requiredStaff, replication.requiredWork, replication.uncertaintyBps],
    [245000, 48, 3 * U, 8 * U, 200]);
  const faster = technologyTrialTerms(initial, 'controlled', { researchStaffBps: 8333, trialWorkBps: 9200, trialNoiseBps: 9000 });
  assert.deepEqual([faster.points, faster.requiredStaff, faster.requiredWork, faster.uncertaintyBps], [29, 1_666_600_000, 5 * U, 450]);
  assert.equal(studioTrialChanceBps(4700, 4200, 500, 'controlled'), 5005);
  assert.equal(studioTrialChanceBps(4700, 4200, 200, 'replication'), 10000);
  assert.equal(studioTrialChanceBps(9900, 4200, 1200, 'pilot'), 0);
  assert.deepEqual(resolveStudioTrialResult(4700, 4200, 500, 'controlled', 0.3),
    { observedBps: 4500, lowerBps: 4000, accepted: false, outcome: 'inconclusive' });
  assert.deepEqual(resolveStudioTrialResult(4700, 4200, 200, 'replication', 0.3),
    { observedBps: 4620, lowerBps: 4420, accepted: true, outcome: 'accepted' });
  assert.equal(technologyTrialTerms(initial, 'replication', { researchStaffBps: 10000, trialWorkBps: 10000, trialNoiseBps: 1000 }).uncertaintyBps, 50);
  let accepted = 0;
  for (let sample = 0; sample < 2001; sample++) {
    if (resolveStudioTrialResult(4700, 4200, 1000, 'controlled', (sample + 0.5) / 2001).accepted) accepted++;
  }
  assert.equal(accepted, 501);
  assert.equal(studioTrialChanceBps(4700, 4200, 1000, 'controlled'), Math.round(10000 * accepted / 2001));
  assert.notEqual(technologyTrialDrawKey('company', discovery, 'version', 'controlled'), technologyTrialDrawKey('company', discovery, 'version', 'replication'));
});

test('an exact paid baseline funds a trial, supports pause and produces next-week discovery proof', () => {
  const { state } = getCustomizationReadyFixture(technologyOf(discovery)!.requires);
  const lab = new NaturalBusinessCampaign(state, 'technology-trial');
  const owner = state.playerCompanyId, currentBudget = { ...lab.fleet.allocation };
  const candidates = getTechnologyTrialCandidates(state, discovery);
  const candidate = candidates.find(row => (row.expectedBps ?? 0) >= 4600 && row.baselineReportId);
  assert.ok(candidate, 'The published campaign owns a paid model above the Replication certainty threshold.');
  const start = { kind: 'start_technology_trial' as const, researchId: discovery, modelId: candidate.modelId, method: 'pilot' as const };
  const wrongModel = candidates.find(row => row.baselineReportId === null);
  assert.ok(wrongModel);
  assert.match(previewTechnologyTrial(state, { ...start, modelId: wrongModel.modelId }).reason?.message ?? '', /paid held-out/);
  assert.match(previewCommand(state, { kind: 'start_research', researchId: discovery }).reason?.message ?? '', /trial/i);
  const preview = previewTechnologyTrial(state, start);
  assert.ok(preview.accepted, preview.reason?.message);
  assert.equal(preview.baselineReportId, candidate.baselineReportId);
  assert.equal(preview.probabilityBps, 0);
  assert.equal(previewCommand(state, start).upfrontCostCents, preview.feeCents);
  lab.queue({ kind: 'allocate_compute', ...currentBudget, research: 0 });
  const pilotId = 'trial:' + lab.queue(start);
  assert.equal(previewCommand(lab.state, { ...start, method: 'controlled' }).reason?.code, 'ALREADY_ACTIVE');
  lab.step();

  const pilot = () => lab.state.slices.research.technologyTrials[pilotId];
  assert.equal(pilot().completedWork, 0);
  assert.equal(pilot().baselineReportId, candidate.baselineReportId);
  assert.equal(pilot().drawKey, technologyTrialDrawKey(owner, discovery, candidate.modelFingerprint, 'pilot'));
  assert.equal(lab.state.slices.company.ledger.filter(row => row.id === pilotId + ':fee')[0].amountCents, preview.feeCents);
  const request = technologyTrialRequests(lab.state).find(row => row.id === pilotId + ':work')!;
  assert.deepEqual([request.category, request.workloadKind, request.priority, request.memoryMU], ['research', 'inference', 55, preview.memoryMU]);
  lab.queue({ kind: 'set_technology_trial_paused', trialId: pilotId, paused: true });
  lab.step();
  assert.equal(pilot().status, 'paused');
  assert.equal(technologyTrialRequests(lab.state).some(row => row.id === request.id), false);

  const interrupted = new NaturalBusinessCampaign(lab.state, 'cancel-era-trial');
  const cancelId = interrupted.queue({ kind: 'cancel_research_job', jobId: pilotId });
  interrupted.step();
  const cancelled = interrupted.state.slices.research.technologyTrials[pilotId];
  assert.equal(cancelled.status, 'cancelled');
  assert.deepEqual(cancelled.cancellation, { week: interrupted.week, commandId: cancelId });
  assert.equal(cancelled.result, null);
  assert.equal(cancelled.completedStaff, pilot().completedStaff);
  assert.equal(cancelled.feeCents, pilot().feeCents);
  assert.equal(findTechnologyTrialProof(interrupted.state, owner, discovery), undefined);
  assert.equal(previewTechnologyTrial(interrupted.state, start).reason?.code, 'ALREADY_ACTIVE');
  assert.equal(previewCommand(interrupted.state, { kind: 'set_technology_trial_paused', trialId: pilotId, paused: false }).accepted, false);
  interrupted.queue({ ...start, method: 'controlled' });
  interrupted.step();
  assert.deepEqual(validateState(interrupted.state), []);

  lab.queue({ kind: 'allocate_compute', ...currentBudget });
  lab.queue({ kind: 'set_technology_trial_paused', trialId: pilotId, paused: false });
  lab.until(() => pilot().status === 'complete', 10, 'paid Pilot trial');
  assert.equal(pilot().result?.accepted, false);
  assert.equal(findTechnologyTrialProof(lab.state, owner, discovery), undefined);
  assert.equal(previewTechnologyTrial(lab.state, start).reason?.code, 'ALREADY_ACTIVE');

  const replication = { ...start, method: 'replication' as const };
  assert.equal(previewTechnologyTrial(lab.state, replication).probabilityBps, 10000);
  const proofId = 'trial:' + lab.queue(replication);
  const proof = () => lab.state.slices.research.technologyTrials[proofId];
  lab.until(() => proof()?.status === 'complete', 10, 'accepted Replication trial');
  assert.equal(proof().result?.accepted, true);
  assert.equal(proof().availableWeek, lab.week + 1);
  assert.equal(findTechnologyTrialProof(lab.state, owner, discovery), undefined);
  assert.equal(previewTechnologyTrial(lab.state, { ...start, method: 'controlled' }).reason?.code, 'NO_IMPROVEMENT');
  lab.step();
  assert.equal(findTechnologyTrialProof(lab.state, owner, discovery)?.id, proofId);
  assert.ok(previewCommand(lab.state, { kind: 'start_research', researchId: discovery }).accepted);
  assert.equal(getTechnologyTrialCandidates(lab.state, discovery).find(row => row.modelId === candidate.modelId)?.usedMethods.pilot?.id, pilotId);
  const discoveryId = 'research-' + lab.queue({ kind: 'start_research', researchId: discovery });
  lab.step();
  assert.equal(lab.state.slices.research.projects[discoveryId].technologyTrialId, proofId);

  const save = deserializeState(serializeState(lab.state));
  assert.ok(save.ok);
  assert.deepEqual(save.state.slices.research.technologyTrials, lab.state.slices.research.technologyTrials);
  const forged = structuredClone(lab.state);
  forged.slices.research.technologyTrials[proofId].expectedBps++;
  assert.match(validateState(forged)[0]?.message ?? '', /exact paid baseline/);
  const repriced = { ...CONTENT, research: CONTENT.research.map(definition =>
    definition.id === discovery ? { ...definition, trial: { ...technologyOf(discovery)!.trial!, baseFeeCents: 180000, thresholdBps: 4500 } } : definition) };
  assert.doesNotThrow(() => assertTechnologyTrials(lab.state, repriced));

  // Admission counts archived attempts across technologies, and reserves the last slot
  // against another same-week submission. These synthetic rows exercise the quote only.
  const capped = structuredClone(state), template = pilot();
  for (let index = 0; index < TECHNOLOGY_TRIAL_RULES.archiveLimit - 1; index++) {
    const id = `trial:archived-${index}`;
    capped.slices.research.technologyTrials[id] = { ...template, id, researchId: 'trial-arch2' };
  }
  assert.ok(previewTechnologyTrial(capped, start).accepted);
  capped.queuedCommands.push({ id: 'last-archive-slot', companyId: owner, issuedForWeek: capped.week + 1,
    payload: { ...start, researchId: 'trial-arch2' } });
  assert.equal(previewTechnologyTrial(capped, start).reason?.code, 'CAPACITY_EXCEEDED');
});

test('a renamed copy cannot create a new draw or help measure its own fingerprint', () => {
  const state = createPlayerOnlyState(), owner = state.playerCompanyId;
  const subject = state.slices.models.versions[CONTENT.seedModel.id];
  const unregistered = submitCommand(state, { kind: 'start_technology_trial', researchId: 'not-a-technology', modelId: subject.id, method: 'pilot' });
  assert.equal(unregistered.reason?.code, 'NOT_READY');
  assert.match(unregistered.reason?.message ?? '', /experimental technology/);
  const copy = { ...subject, id: 'renamed-copy', name: 'Different name' };
  const assistant = { ...subject, id: 'separate-assistant', capabilityBps: { ...subject.capabilityBps, coding: subject.capabilityBps.coding + 1 } };
  state.slices.models.versions[copy.id] = copy;
  state.slices.models.versions[assistant.id] = assistant;
  const fingerprint = studioTrialFingerprint(subject);
  assert.equal(studioTrialFingerprint(copy), fingerprint);
  assert.notEqual(studioTrialFingerprint(assistant), fingerprint);
  const running = { id: 'trial:separate', modelId: subject.id, modelFingerprint: fingerprint,
    companyId: owner, role: 'research', status: 'running' } as TechnologyTrial;
  state.slices.research.technologyTrials[running.id] = running;
  assert.deepEqual(researchAssistantTrialTargets(state, owner, subject.id), []);
  assert.deepEqual(researchAssistantTrialTargets(state, owner, copy.id), []);
  assert.deepEqual(researchAssistantTrialTargets(state, owner, assistant.id).map(row => row.id), [running.id]);
});
