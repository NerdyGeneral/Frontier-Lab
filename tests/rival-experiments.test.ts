import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { CONTENT } from '../src/content/catalog';
import { RIVAL_EXPERIMENT_RULES } from '../src/content/rival-studio';
import { STUDIO_RESEARCH_EVIDENCE } from '../src/content/training-studio-research';
import type { CommandPayload } from '../src/contracts/types';
import { createInitialState, validateState } from '../src/core/engine';
import { deserializeState, serializeState } from '../src/core/snapshot';
import { prototypeReleaseRejection, studioExperimentStatus } from '../src/modules/experimental-models';
import { isPaidChallengeReport } from '../src/modules/model-challenges';
import { atlasExperimentPolicy, proposeRivalExperimentStep } from '../src/modules/rival-experiments';
import { rivalOperatingBudget } from '../src/modules/rivals';
import { deserializePortableSave } from '../src/persistence/portable-save';
import { NaturalBusinessCampaign } from './fixtures/wave5-business';

const OWNER = 'rival-atlas';
const T5_FEE = CONTENT.research.find(row => row.id === 'T5')!.feeCents;

test('Atlas observes the operating surplus and 26-week interval between paid experimental starts', () => {
  const state = createInitialState(), rival = state.slices.markets.rivals[OWNER], product = state.slices.products.offers[OWNER + '-product'];
  const policy = atlasExperimentPolicy(), minimum = T5_FEE * RIVAL_EXPERIMENT_RULES.entryFeeMultiple;
  const proposals: CommandPayload[] = [];
  const propose = (payload: CommandPayload) => { proposals.push(payload); return true; };
  const submit = (budget: number, selectedPolicy = policy) => proposeRivalExperimentStep(state, rival, product, CONTENT, { base: 100_000, budget }, propose, selectedPolicy);
  // Isolate the admission arithmetic from the paid prerequisites exercised in the playthrough.
  const founding = state.slices.research.completedByCompany[OWNER];
  state.slices.research.completedByCompany[OWNER] = CONTENT.research.filter(row => row.id !== 'T5').map(row => row.id);
  assert.equal(submit(minimum - 1, { ...policy, baseline: undefined }), false);
  assert.equal(proposals.length, 0);
  assert.equal(submit(minimum, { ...policy, baseline: undefined }), true);
  assert.deepEqual(proposals.pop(), { kind: 'start_research', researchId: 'T5' });
  state.slices.research.completedByCompany[OWNER] = founding;
  // The calendar calculation is isolated from the existing paid discovery protocol.
  const id = 'research-earlier-bet', startedWeek = 10;
  state.slices.research.projects[id] = { id, companyId: OWNER, researchId: 'T12', startedWeek, feeCents: 900_000,
    requiredStaff: 1, completedStaff: 1, requiredWork: 1, completedWork: 1, role: 'ml', status: 'complete',
    completedWeek: 11, availableWeek: 12, lastProgress: 0, lastBottleneck: '' };
  state.week = startedWeek + RIVAL_EXPERIMENT_RULES.intervalWeeks - 2;
  assert.equal(submit(minimum), false);
  assert.equal(proposals.length, 0);
  state.week++;
  assert.equal(submit(minimum), true);
  assert.ok(proposals[0]?.kind === 'start_research' && proposals[0].researchId !== 'T5', 'Paid reasoning and the research prerequisites must come first.');
});

test('Atlas can earn a paid neuro-symbolic proof in ordinary weekly play', () => {
  const directory = typeof __dirname === 'string' ? join(__dirname, 'fixtures') : join(process.cwd(), 'tests', 'fixtures');
  const source = deserializePortableSave(readFileSync(join(directory, 'training-studio-alpha8-portable.json'), 'utf8'));
  assert.ok(source.ok, source.ok ? undefined : source.error);
  // Exercise a solvent frontier lab. Every discovery, corpus, model and test below
  // still uses ordinary commands, pays its own fee, and consumes its full resource grants.
  source.state.slices.company.companies[OWNER].cashCents = 35_000_000;
  assert.deepEqual(validateState(source.state), []);
  const lab = new NaturalBusinessCampaign(source.state, 'stage7-atlas-playthrough');
  assert.equal(studioExperimentStatus(lab.state, OWNER, 'T5'), 'locked');
  lab.queue({ kind: 'set_product_paused', productId: 'product:natural-business-command-8', paused: true });
  let sawAdmission = false, sawInternal = false, sawProofPending = false;
  const endWeek = lab.week + 400;
  while (lab.week < endWeek && studioExperimentStatus(lab.state, OWNER, 'T5') !== 'proven') {
    const state = lab.state;
    const offered = state.queuedCommands.find(command => command.companyId === OWNER && command.payload.kind === 'start_research' && command.payload.researchId === 'T5');
    if (offered) {
      sawAdmission = true;
      assert.equal(offered.reservedCents, T5_FEE);
      assert.ok(rivalOperatingBudget(state, OWNER, CONTENT).budget + T5_FEE >= T5_FEE * RIVAL_EXPERIMENT_RULES.entryFeeMultiple);
      assert.ok(Object.values(state.slices.models.reports).some(report => report.companyId === OWNER && report.suiteId === 'advanced-capabilities-1'
        && (report.advancedCapabilities?.reasoning ?? 0) >= STUDIO_RESEARCH_EVIDENCE.T5.minimumBps && isPaidChallengeReport(state, report, state.week)));
    }
    const prototype = Object.values(state.slices.models.versions).find(model => model.companyId === OWNER
      && model.modelDesign?.spec.architecture.backbone === 'neuro-symbolic' && model.trainingRunId
      && state.slices.models.trainingRuns[model.trainingRunId]?.outputModelId === model.id);
    if (prototype) {
      sawInternal = true;
      assert.match(prototypeReleaseRejection(state, prototype.id)?.message ?? '', /Prove this design/);
      assert.ok(!Object.values(state.slices.products.deployments).some(deployment => deployment.modelId === prototype.id));
    }
    const completed = Object.values(state.slices.research.trials).find(trial => trial.companyId === OWNER && trial.researchId === 'T5' && trial.result?.accepted);
    if (completed) {
      assert.equal(completed.availableWeek, state.week + 1);
      sawProofPending = true;
    }
    lab.step();
  }
  assert.ok(sawAdmission && sawInternal && sawProofPending, `Atlas progress by Week ${lab.week}: research admission ${sawAdmission}, internal model ${sawInternal}, pending proof ${sawProofPending}. ${lab.state.slices.markets.rivals[OWNER].publicActivity}`);
  assert.equal(studioExperimentStatus(lab.state, OWNER, 'T5'), 'proven');
  const trials = Object.values(lab.state.slices.research.trials).filter(trial => trial.companyId === OWNER && trial.researchId === 'T5');
  assert.equal(trials.length, 1);
  const trial = trials[0], model = lab.state.slices.models.versions[trial.modelId], report = lab.state.slices.models.reports[trial.baselineReportId];
  assert.equal(trial.method, 'controlled');
  assert.equal(report.modelId, model.id);
  assert.equal(trial.completedWork, trial.requiredWork);
  assert.equal(trial.completedStaff, trial.requiredStaff);
  assert.ok(trial.physicalWork > 0);
  assert.ok(lab.state.slices.company.postedFacts[trial.id + ':fee']);
  assert.ok(lab.state.journal.some(entry => /Atlas Systems proved neuro-symbolic/.test(entry.message)));
  assert.equal(prototypeReleaseRejection(lab.state, model.id), undefined);
  assert.deepEqual(validateState(lab.state), []);
  const restored = deserializeState(serializeState(lab.state));
  assert.ok(restored.ok, restored.ok ? undefined : restored.error);
  assert.deepEqual(restored.state.slices.research.trials[trial.id], trial);
});
