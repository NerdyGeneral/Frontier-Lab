import assert from 'node:assert/strict';
import test from 'node:test';
import { CONTENT } from '../src/content/catalog';
import { CHARACTER_AUDIT_SUITE, MEASURED_STATS } from '../src/content/training-studio-character';
import { PROBE_SUITE, QUIRK_RULES, QUIRKS } from '../src/content/training-studio-quirks';
import { RESOURCE_SCALE as U, type EvaluationRun, type ModelVersion, type TrainingRun } from '../src/contracts/types';
import { createInitialState, previewCommand, validateState } from '../src/core/engine';
import { mulDiv } from '../src/core/math';
import { stampModelIdentity } from '../src/core/model-identity';
import { drawOnce } from '../src/core/random';
import { deserializeState, serializeState } from '../src/core/snapshot';
import { DEFAULT_MODEL_DESIGN } from '../src/modules/model-design';
import { buildTrainingPlan, expectedTrainingOutcome } from '../src/modules/lab-planner';
import { paidPolicyCapabilityBaseline } from '../src/modules/policy-holdouts';
import { getCharacterTestReport, getMeasuredCharacterAudit, getModelCharacterView } from '../src/modules/studio-character-test';
import { effectiveGovernance, governanceAudit, governanceCorruptionBps, isGovernanceRestoring } from '../src/modules/governance-profile';
import { slotCorruptionBps, slotDimensions, slotEligibility } from '../src/modules/slot-math';
import { trainingEvidenceFingerprint } from '../src/modules/replay-curriculum';
import { applyStudioQuirk, effectiveStudioSkill, getRevealedStudioQuirk, inheritedStudioQuirk, revealStudioQuirk } from '../src/modules/studio-quirks';
import { getCustomizationReadyFixture } from './fixtures/model-customization';
import { NaturalBusinessCampaign } from './fixtures/wave5-business';

test('paid character audit and probe are separate from capability evidence and survive a save', () => {
  const { state } = getCustomizationReadyFixture(['G2', 'T11']), owner = state.playerCompanyId;
  const campaign = new NaturalBusinessCampaign(state, 'character-evaluation');
  const baseline = Object.values(state.slices.models.reports).find(report => report.companyId === owner
    && paidPolicyCapabilityBaseline(state, state.slices.models.versions[report.modelId], report.id, state.week))!;
  assert.ok(baseline);
  const model = state.slices.models.versions[baseline.modelId];
  const audit = { kind: 'evaluate_model' as const, modelId: model.id, suiteId: CHARACTER_AUDIT_SUITE.id };
  const probe = { ...audit, suiteId: PROBE_SUITE.id };
  assert.equal(getMeasuredCharacterAudit(state, model.id), null);
  assert.match(previewCommand(state, { ...audit, modelId: CONTENT.seedModel.id }).reason!.message, /paid capability test/);
  const auditRunId = 'evaluation-' + campaign.queue(audit);
  const probeRunId = 'evaluation-' + campaign.queue(probe);
  const run = (id: string): EvaluationRun => campaign.state.slices.models.evaluationRuns[id];
  campaign.until(() => run(auditRunId)?.status === 'complete' && run(probeRunId)?.status === 'complete', 20, 'paid character tests');
  const result = getCharacterTestReport(campaign.state, run(auditRunId).reportId!);
  assert.ok(result?.kind === 'character-audit');
  for (const stat of MEASURED_STATS) assert.equal(result.measured[stat], mulDiv(result.passedByStat[stat], 10000, result.casesByStat[stat]));
  assert.equal(campaign.state.slices.models.reports[run(auditRunId).reportId!].basicChatEligible, false);
  assert.equal(run(auditRunId).completedWork, run(auditRunId).requiredWork);
  assert.equal(run(probeRunId).completedStaff, run(probeRunId).requiredStaff);
  assert.equal(campaign.state.slices.models.versions[model.id].evaluationReportId, model.evaluationReportId);
  assert.equal(previewCommand(campaign.state, audit).accepted, false);
  assert.equal(previewCommand(campaign.state, probe).accepted, false);
  assert.equal(getModelCharacterView(campaign.state, model.id)?.rangeBps, PROBE_SUITE.narrowedRangeBps);
  assert.equal(getMeasuredCharacterAudit(campaign.state, model.id, run(auditRunId).completedWeek! - 1), null);
  const saved = deserializeState(serializeState(campaign.state));
  assert.ok(saved.ok, saved.ok ? undefined : saved.error);
  assert.deepEqual(getMeasuredCharacterAudit(saved.state, model.id), { reportId: run(auditRunId).reportId, ...result.measured });
  assert.deepEqual(effectiveGovernance(saved.state, model.id), result.measured);
  assert.equal(slotEligibility(saved.state, owner, 'world.policy-analyst', model.id, baseline.id), null);
  const exposed = structuredClone(saved.state);
  exposed.slices.world.unlockedWeek = exposed.week;
  exposed.slices.world.containment.corruptionBps[model.id] = 2000;
  const effective = effectiveGovernance(exposed, model.id);
  assert.ok(effective);
  assert.equal(effective.alignment, Math.max(0, result.measured.alignment - 1300));
  assert.equal(effective.robustness, Math.max(0, result.measured.robustness - 1000));
  assert.equal(effective.corrigibility, Math.max(0, result.measured.corrigibility - 1100));
  assert.deepEqual(governanceAudit(exposed, model.id), { reportId: run(auditRunId).reportId, ...result.measured });
  assert.equal(slotDimensions(exposed, model).alignment, effective.alignment);
  assert.equal(slotCorruptionBps(exposed, model.id, 'world.defender'), 0);
  assert.equal(slotCorruptionBps(exposed, model.id, 'research-assistant'), 500);
  const variant = { ...model, id: 'test-corruption-variant', runtimeVariant: { sourceModelId: model.id } } as ModelVersion;
  exposed.slices.models.versions[variant.id] = variant;
  assert.equal(governanceCorruptionBps(exposed, variant.id), 2000);
  assert.equal(effectiveGovernance(exposed, variant.id), null, 'Shared runtime corruption does not transfer an exact-model audit.');
  exposed.slices.world.containment.restoring[model.id] = { startedWeek: exposed.week - 1, untilWeek: exposed.week + 1, feePaidCents: 0, commandId: 'test-restore' };
  assert.equal(isGovernanceRestoring(exposed, variant.id), true);
  assert.match(slotEligibility(exposed, owner, 'world.policy-analyst', model.id, baseline.id) ?? '', /offline for integrity restoration/);
  const forged = structuredClone(saved.state);
  const edited = forged.slices.models.characterTests[auditRunId].result!;
  assert.ok(edited.kind === 'character-audit');
  edited.passedByStat.alignment++;
  assert.ok(validateState(forged).some(error => /measured scores/.test(error.message)));
  const orphan = structuredClone(saved.state);
  delete orphan.slices.models.characterTests[auditRunId];
  delete orphan.slices.models.evaluationRuns[auditRunId];
  assert.ok(validateState(orphan).some(error => /no completed paid evaluation/.test(error.message)));
});

test('quirks are fixed by model fingerprint and hidden talent applies before a reveal', () => {
  const state = createInitialState(), model = state.slices.models.versions[CONTENT.seedModel.id];
  const forecast = { alignment: 5000, robustness: 5000, corrigibility: 5000, autonomy: 5000, strategy: 5000,
    integrity: 5000, containment: 5000, goalStability: 5000, opacity: 5000 };
  const designed = { ...model, modelDesign: { studio: { characterForecast: forecast } } } as ModelVersion;
  const spec = { ...DEFAULT_MODEL_DESIGN, dataMix: { conversation: 50, documents: 0, coding: 0, tools: 0, reasoning: 0, longContext: 0, multimodal: 0 } };
  const run = { plan: { kind: 'adaptation', modelDesign: { spec, studio: { characterForecast: forecast } } } } as TrainingRun;
  const keys: string[] = [];
  const totalWeight = QUIRKS.reduce((sum, item) => sum + item.weight, 0);
  const talent = QUIRKS.find(item => item.id === 'hidden-talent')!;
  const priorWeight = QUIRKS.slice(0, QUIRKS.indexOf(talent)).reduce((sum, item) => sum + item.weight, 0);
  const random = { draw(key: string) { keys.push(key); return key.startsWith('quirk-kind:') ? (priorWeight + talent.weight / 2) / totalWeight : 0; } };
  const hidden = applyStudioQuirk(designed, run, { random });
  assert.equal(hidden.studioQuirk?.id, talent.id);
  assert.equal(hidden.studioQuirk?.chanceBps, QUIRK_RULES.baseChanceBps);
  assert.ok(keys.every(key => key.endsWith(':' + model.identityFingerprint)));
  assert.equal(getRevealedStudioQuirk(hidden), null);
  assert.equal(effectiveStudioSkill(hidden, 'conversation'), designed.capabilityBps.conversation + talent.effects.skillDeltaBps!);
  assert.equal(revealStudioQuirk(hidden, { by: 'customers', week: 2, reportId: null, paidExchanges: 5000, minimumExchanges: 5000 }), hidden);
  const renamed = applyStudioQuirk({ ...designed, name: 'Renamed' }, run, { random });
  assert.deepEqual(hidden.studioQuirk, renamed.studioQuirk);
  const shown = revealStudioQuirk(hidden, { by: 'capability-report', week: 3, reportId: 'report-capabilities', paidExchanges: 0, minimumExchanges: 0 });
  assert.equal(getRevealedStudioQuirk(shown)?.revealedWeek, 3);
  assert.equal(shown.identityFingerprint, hidden.identityFingerprint);
  assert.equal(effectiveStudioSkill(shown, 'conversation'), effectiveStudioSkill(hidden, 'conversation'));
  const copied = { ...model, studioQuirk: inheritedStudioQuirk(run, shown) };
  assert.deepEqual(copied.studioQuirk, shown.studioQuirk);
  assert.notEqual(copied.studioQuirk, shown.studioQuirk);
  assert.equal(applyStudioQuirk(copied, run, { random: { draw: () => { throw new Error('Inherited quirks never reroll.'); } } }), copied);
});

test('ordinary and custom adaptation checkpoints keep a known quirk from their exact parent', () => {
  const { state, packetId } = getCustomizationReadyFixture(['G2', 'T11']), companyId = state.playerCompanyId;
  const seedId = CONTENT.seedModel.id;
  const initial = { baseModelId: seedId, packetId, recipeId: 'custom-model-adaptation', modelDesign: { ...structuredClone(DEFAULT_MODEL_DESIGN), name: 'Quirk source' } };
  const planned = buildTrainingPlan(state, companyId, initial, CONTENT, true);
  const previewRun = { plan: planned.plan, requiredWork: planned.requiredWork, anchorScores: planned.anchorScores, anchorReliabilityBps: planned.anchorReliabilityBps } as TrainingRun;
  const outcome = expectedTrainingOutcome(previewRun, planned.requiredWork), talent = QUIRKS.find(item => item.id === 'hidden-talent')!;
  const priorWeight = QUIRKS.slice(0, QUIRKS.indexOf(talent)).reduce((sum, item) => sum + item.weight, 0);
  const totalWeight = QUIRKS.reduce((sum, item) => sum + item.weight, 0);
  // Pick a deterministic campaign prefix that yields a talent. Only one actual source run is admitted.
  const prefix = Array.from({ length: 400 }, (_, index) => `studio-lineage-${index}`).find(candidate => {
    const model = stampModelIdentity({ id: `model-${candidate}-command-1`, name: 'Quirk source', companyId, status: 'checkpoint', source: '',
      family: planned.plan.family, architecture: planned.plan.architecture, residentMU: planned.plan.residentMU, ...outcome,
      parentModelId: seedId, trainingEvidenceId: trainingEvidenceFingerprint(planned.plan) });
    const kind = drawOnce(state.seed, 'lab:quirk-kind:' + model.identityFingerprint) * totalWeight;
    return drawOnce(state.seed, 'lab:quirk:' + model.identityFingerprint) * 10000 < QUIRK_RULES.baseChanceBps && kind >= priorWeight && kind < priorWeight + talent.weight;
  });
  assert.ok(prefix);
  const lab = new NaturalBusinessCampaign(state, prefix), modelId = lab.train(initial);
  const original = () => lab.state.slices.models.versions[modelId];
  assert.equal(original().studioQuirk?.id, 'hidden-talent');
  assert.equal(getRevealedStudioQuirk(original()), null);
  lab.evaluate(modelId);
  const known = original().studioQuirk!;
  assert.equal(known.reveal?.modelId, modelId);
  const ordinary = lab.train({ baseModelId: modelId, packetId, recipeId: 'document-adaptation' });
  const custom = lab.train({ ...initial, baseModelId: modelId, modelDesign: { ...initial.modelDesign, name: 'Quirk adaptation', computeBudgetCUw: 32 * U,
    dataMix: { ...initial.modelDesign.dataMix, documents: 70 } } });
  for (const id of [ordinary, custom]) {
    const model = lab.state.slices.models.versions[id], checkpoint = lab.state.slices.models.versions['checkpoint-' + model.trainingRunId];
    assert.deepEqual(model.studioQuirk, known);
    assert.deepEqual(checkpoint.studioQuirk, known);
    assert.notEqual(model.identityFingerprint, original().identityFingerprint);
  }
  const loaded = deserializeState(serializeState(lab.state));
  assert.ok(loaded.ok, loaded.ok ? undefined : loaded.error);
  const forged = structuredClone(loaded.state);
  forged.slices.models.versions[ordinary].studioQuirk = null;
  assert.ok(validateState(forged).some(error => /lost its inherited quirk/.test(error.message)));
  const forgedDiscovery = structuredClone(loaded.state);
  forgedDiscovery.slices.models.versions[custom].studioQuirk!.reveal!.modelId = ordinary;
  assert.ok(validateState(forgedDiscovery).some(error => /changed the quirk discovery it inherited/.test(error.message)));
});
