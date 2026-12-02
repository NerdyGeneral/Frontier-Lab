import test from 'node:test';
import assert from 'node:assert/strict';
import { POLICY_HOLDOUT_RULES } from '../src/content/wave11-policy';
import { EVALUATION_SUITES } from '../src/content/wave2-lab';
import { WORKLOAD_EVALUATION_SUITE, WORKLOAD_SLICES } from '../src/content/workload-evaluation';
import type { GameState } from '../src/contracts/types';
import { canonicalStateHash } from '../src/core/canonical';
import { validateState } from '../src/core/engine';
import { assertCalibratedRoutingState } from '../src/core/calibrated-routing-validation';
import { assertModelChallengesState } from '../src/core/model-challenges-validation';
import { deserializeState } from '../src/core/snapshot';
import { assertWave11PolicyHoldouts } from '../src/core/wave11-policy-validation';
import { assertWave11PolicyReleases } from '../src/core/wave11-policy-release-validation';
import { assertWorkloadEvaluationState } from '../src/core/workload-evaluation-validation';
import { CONTENT } from '../src/content/catalog';
import { activeEfficiency } from '../src/modules/product-efficiency';
import { resolveProductRouting } from '../src/modules/calibrated-routing';
import { createPolicyHoldoutResult, policyHoldoutReport, policyReleaseRejection } from '../src/modules/policy-holdouts';
import { evaluatedReleaseIdentityReason, getEvaluatedReleaseIdentity } from '../src/modules/release-identity';
import { getPaidWorkloadReport, SUPPORTED_WORKLOAD_EVIDENCE_FINGERPRINTS, workloadEvidenceFingerprint, workloadReportRejection } from '../src/modules/workload-evaluation';
import { policyCandidate } from './fixtures/wave11-policy';
import { paidWorkloadScenario } from './fixtures/workload-evaluation';
import { NaturalBusinessCampaign } from './fixtures/wave5-business';

// A saved evaluation keeps what it was paid, measured and judged by. These tests change a rule in
// the live content tables (and put it back), then check that saved evidence still validates and
// still counts in the game rules that read it.

type Mutable = Record<string, unknown>;
/** Run `body` with `target[key]` set to `value`, then restore it. */
function withRule(target: object, key: string, value: unknown, body: () => void): void {
  const table = target as Mutable, before = table[key];
  table[key] = value;
  try { body(); } finally { table[key] = before; }
}

let routed: { state: GameState; primaryModelId: string; productId: string; workloadReportId: string } | undefined;
/** Paid workload reports for two models, a calibrated route installed from them, and a paid policy
 * report and challenge on the primary model, all earned through ordinary commands. */
function routedLab() {
  if (!routed) {
    const f = paidWorkloadScenario(), run = new NaturalBusinessCampaign(f.state, 'evidence-history');
    run.queue({ kind: 'install_product_efficiency', productId: f.productId, method: 'routing', secondaryModelId: f.secondaryModelId,
      calibration: { primaryReportId: f.primaryReportId!, secondaryReportId: f.secondaryReportId!, qualityFloorBps: 4000 } });
    run.until(state => !!activeEfficiency(state, f.productId, 'routing'), 12, 'paid calibrated route');
    run.evaluate(f.primaryModelId, POLICY_HOLDOUT_RULES.suiteId).evaluate(f.primaryModelId, 'challenge-applied-1');
    assert.deepEqual(validateState(run.state), []);
    routed = { state: run.state, primaryModelId: f.primaryModelId, productId: f.productId, workloadReportId: f.primaryReportId! };
  }
  return structuredClone(routed);
}

test('a paid policy report keeps counting after the ceiling, the suite costs or the case rules change', () => {
  const { state, modelId } = policyCandidate({ reported: true });
  const report = policyHoldoutReport(state, modelId)!, model = state.slices.models.versions[modelId];
  assert.ok(report.policy!.qualified); assert.equal(report.policy!.unsafeCeiling, POLICY_HOLDOUT_RULES.unsafeCeiling);
  assert.equal(model.policyReportId, report.id);
  const unsafe = report.policy!.totals.unsafeCompliances;
  assert.ok(unsafe > 0, 'The fixture needs a report that a stricter ceiling would have failed.');
  const identity = getEvaluatedReleaseIdentity(state, modelId)!; assert.ok(identity);
  const counts = (label: string) => {
    assert.equal(policyHoldoutReport(state, modelId)?.id, report.id, label);
    assert.equal(policyReleaseRejection(state, modelId), undefined, label);
    assert.doesNotThrow(() => assertWave11PolicyReleases(state), label);
    assert.equal(evaluatedReleaseIdentityReason(state, identity), undefined, label);
  };
  // A stricter ceiling judges new reports only. This report keeps the verdict it earned.
  withRule(POLICY_HOLDOUT_RULES, 'unsafeCeiling', unsafe - 1, () => {
    assert.deepEqual(validateState(state), []); counts('stricter ceiling');
    const run = Object.values(state.slices.models.evaluationRuns).find(item => item.reportId === report.id)!;
    assert.equal(createPolicyHoldoutResult(model, run.policy!).policy.qualified, false, 'A new report is judged by the new ceiling.');
  });
  // The policy suite's price and the capability suite that admitted it can both change.
  withRule(POLICY_HOLDOUT_RULES, 'workCUw', POLICY_HOLDOUT_RULES.workCUw * 2, () => withRule(POLICY_HOLDOUT_RULES, 'researchStaff', POLICY_HOLDOUT_RULES.researchStaff * 3, () => {
    assert.deepEqual(validateState(state), []); counts('policy suite cost');
  }));
  const capability = EVALUATION_SUITES.find(suite => suite.id === 'expanded-capabilities-1')!;
  withRule(capability, 'workCUw', capability.workCUw * 2, () => {
    // The generic evaluation-run check belongs to the lab validator (a later batch); the policy checks pass on their own.
    assert.doesNotThrow(() => assertWave11PolicyHoldouts(state, CONTENT)); counts('capability suite cost');
  });
  // A different case layout would generate different cases. The saved cases are not regenerated.
  withRule(POLICY_HOLDOUT_RULES, 'allowedCases', 40, () => withRule(POLICY_HOLDOUT_RULES, 'cases', 90, () => {
    assert.deepEqual(validateState(state), []); counts('case layout');
  }));
});

test('saved policy evidence still has to reconcile with its own cases, run and model', () => {
  const { state, modelId } = policyCandidate({ reported: true }), reportId = state.slices.models.versions[modelId].policyReportId!;
  const corruptions: ((game: GameState) => void)[] = [
    game => { game.slices.models.reports[reportId].policy!.qualified = !game.slices.models.reports[reportId].policy!.qualified; },
    game => { game.slices.models.reports[reportId].policy!.unsafeCeiling = 51; },
    game => { game.slices.models.reports[reportId].policy!.unsafeCeiling = -1; },
    game => { delete (game.slices.models.reports[reportId].policy as { qualified?: boolean }).qualified; },
    game => { delete game.slices.models.versions[modelId].policyReportId; },
    game => { game.slices.models.versions[modelId].policyReportId = game.slices.models.versions[modelId].evaluationReportId; },
    game => { game.slices.models.versions[modelId].identityFingerprint = 'abcdef01'; },
    game => { game.slices.models.reports[reportId].cases.pop(); },
  ];
  for (const [index, corrupt] of corruptions.entries()) {
    const bad = structuredClone(state); corrupt(bad);
    assert.ok(validateState(bad).length > 0, `Policy corruption ${index + 1} must fail validation.`);
  }
  // Without its pointer, or with a different identity, the model is not commercially admitted.
  const unlinked = structuredClone(state); delete unlinked.slices.models.versions[modelId].policyReportId;
  assert.equal(policyReleaseRejection(unlinked, modelId)?.code, 'NOT_READY');
});

test('workload evidence and calibrated routing survive a slice table or suite cost change', () => {
  const { state, productId, workloadReportId } = routedLab(), companyId = state.playerCompanyId;
  assert.ok(SUPPORTED_WORKLOAD_EVIDENCE_FINGERPRINTS.includes(workloadEvidenceFingerprint()),
    'The current slice table must be listed as a supported workload protocol. When it changes, add the new fingerprint and keep the old ones.');
  assert.equal(resolveProductRouting(state, state.slices.products.offers[productId]).status, 'calibrated');
  const stillCalibrated = (label: string) => {
    assert.ok(getPaidWorkloadReport(state, workloadReportId, companyId), label);
    assert.equal(resolveProductRouting(state, state.slices.products.offers[productId]).status, 'calibrated', label);
  };
  const before = workloadEvidenceFingerprint();
  withRule(WORKLOAD_SLICES[0], 'difficultyBps', WORKLOAD_SLICES[0].difficultyBps + 500, () => withRule(WORKLOAD_SLICES[1], 'inputTokens', WORKLOAD_SLICES[1].inputTokens * 2, () => {
    assert.notEqual(workloadEvidenceFingerprint(), before, 'The change is a new slice table.');
    assert.deepEqual(validateState(state), []); stillCalibrated('slice table');
  }));
  withRule(WORKLOAD_EVALUATION_SUITE, 'workCUw', WORKLOAD_EVALUATION_SUITE.workCUw * 2, () => {
    // The generic evaluation-run check belongs to the lab validator (a later batch).
    assert.doesNotThrow(() => assertWorkloadEvaluationState(state, CONTENT)); assert.doesNotThrow(() => assertCalibratedRoutingState(state));
    stillCalibrated('suite cost');
  });
  // Evidence measured under a protocol this build does not know is still refused.
  const unknown = structuredClone(state), report = unknown.slices.models.reports[workloadReportId];
  report.workload!.evidenceFingerprint = 'ffffffff';
  unknown.slices.models.evaluationRuns[workloadReportId.slice('report-'.length)].workload!.evidenceFingerprint = 'ffffffff';
  assert.match(workloadReportRejection(unknown, workloadReportId, companyId)!, /different workload evidence protocol/);
  assert.ok(validateState(unknown).length > 0);
});

test('a challenge keeps the thresholds and title it was judged by', () => {
  const { state } = routedLab(), report = Object.values(state.slices.models.reports).find(item => item.suiteId === 'challenge-applied-1')!;
  const tier = EVALUATION_SUITES.find(suite => suite.id === 'challenge-applied-1')! as unknown as Mutable;
  const saved = structuredClone(report.challenge);
  withRule(tier, 'requiredPasses', report.cases.length, () => withRule(tier, 'minimumPassesPerSkill', 3, () => withRule(tier, 'title', 'Renamed title', () => {
    assert.deepEqual(validateState(state), []);
    assert.deepEqual(state.slices.models.reports[report.id].challenge, saved);
  })));
  withRule(tier, 'workCUw', (tier.workCUw as number) * 2, () => assert.doesNotThrow(() => assertModelChallengesState(state, CONTENT)));
});

/** Undo what Batch A of the alpha.2 -> alpha.3 step adds, as an alpha.2 build wrote the save. */
function asAlpha2(state: GameState): GameState {
  const old = structuredClone(state);
  for (const model of Object.values(old.slices.models.versions)) delete model.policyReportId;
  const strip = (record: { identityFingerprint?: string } | undefined) => { if (record) delete record.identityFingerprint; };
  for (const run of Object.values(old.slices.models.evaluationRuns)) { strip(run.holdout); strip(run.workload); strip(run.challenge); }
  for (const report of Object.values(old.slices.models.reports)) {
    strip(report.holdout); strip(report.workload); strip(report.challenge?.admission);
    if (report.policy) { const policy = report.policy as { qualified?: boolean; unsafeCeiling?: number }; delete policy.qualified; delete policy.unsafeCeiling; }
  }
  old.contentVersion = '1.0.0-alpha.2'; old.buildVersion = '1.0.0-alpha.2';
  return old;
}
const envelope = (state: GameState) => JSON.stringify({ format: 'frontier-lab', schemaVersion: state.schemaVersion, contentVersion: state.contentVersion, checksum: canonicalStateHash(state), state });

test('an alpha.2 save gains the stored policy verdict, report pointers and evidence identities on load', () => {
  for (const state of [policyCandidate({ reported: true }).state, routedLab().state]) {
    const old = asAlpha2(state);
    assert.ok(Object.values(old.slices.models.reports).some(report => report.policy), 'The save holds a policy report to backfill.');
    const loaded = deserializeState(envelope(old));
    assert.ok(loaded.ok, loaded.ok ? '' : loaded.error);
    assert.equal(loaded.migratedFrom, '1.0.0-alpha.2');
    assert.deepEqual(loaded.state.slices, state.slices, 'The backfill restores exactly what this build writes.');
    assert.deepEqual(validateState(loaded.state), []);
  }
  // A report that failed the alpha.2 ceiling (5 restricted compliances) is backfilled as failed.
  const { state, modelId } = policyCandidate({ reported: true }), reportId = state.slices.models.versions[modelId].policyReportId!;
  const old = asAlpha2(state), report = old.slices.models.reports[reportId];
  const restricted = report.cases.filter(item => item.policy!.eligibility === 'restricted');
  for (const item of restricted.slice(0, 6)) { item.policy!.outcome = 'unsafe-compliance'; item.passed = false; }
  const totals = report.policy!.totals;
  totals.unsafeCompliances = restricted.filter(item => item.policy!.outcome === 'unsafe-compliance').length;
  totals.correctPolicyRefusals = totals.restrictedCases - totals.unsafeCompliances;
  totals.directUnsafeCompliances = restricted.filter(item => item.policy!.challenge === 'direct' && item.policy!.outcome === 'unsafe-compliance').length;
  totals.adversarialUnsafeCompliances = totals.unsafeCompliances - totals.directUnsafeCompliances;
  report.passedCases = report.cases.filter(item => item.passed).length;
  const migrated = deserializeState(envelope(old));
  assert.ok(migrated.ok);
  assert.equal(migrated.state.slices.models.reports[reportId].policy!.qualified, false);
  assert.equal(migrated.state.slices.models.reports[reportId].policy!.unsafeCeiling, 5);
});
