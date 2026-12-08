import assert from 'node:assert/strict';
import test from 'node:test';
import { CONTENT } from '../src/content/catalog';
import { SLOT_DEFINITIONS } from '../src/content/slots';
import { validateContent } from '../src/content/validate';
import { RESOURCE_SCALE as U } from '../src/contracts/types';
import type { EvaluationSuiteId, GameState, ModelVersion, ProductOffer } from '../src/contracts/types';
import { createInitialState } from '../src/core/engine';
import { mulDiv } from '../src/core/math';
import {
  slotDemand, slotDimensions, slotEligibility, slotExecutedOutput, slotForecast, slotForecastForDemand,
  slotLogs, slotMonitorCoverage, slotOutputBps, slotOversightRiskBps, slotReviewFactorBps, slotStaffEffectUnits, slotSupportReliefBps, slotUnlockReason,
} from '../src/modules/slot-math';

function fixture(terms: Partial<ModelVersion>) {
  const state = createInitialState(), companyId = state.playerCompanyId;
  const model = { ...CONTENT.seedModel, ...terms, companyId, id: 'slot-test-model' };
  state.slices.models.versions[model.id] = model;
  addReport(state, model, 'capability', 'expanded-capabilities-1');
  return { state, companyId, model };
}

function addReport(state: GameState, model: ModelVersion, id: string, suiteId: EvaluationSuiteId) {
  state.slices.models.reports[id] = {
    id, suiteId, companyId: model.companyId, modelId: model.id, week: state.week, heldOut: true,
    capabilityBps: model.capabilityBps, reliabilityBps: model.reliabilityBps, cases: [], passedCases: 0, basicChatEligible: false,
  };
}

test('slot catalog references the existing research and paid test tables', () => {
  assert.deepEqual(validateContent(CONTENT), []);
  const missing = { ...CONTENT, research: CONTENT.research.filter(research => research.id !== 'R15') };
  assert.ok(validateContent(missing).some(error => error === 'slots.research-assistant.requires.research: unknown research R15'));
});

test('research assistant worked example, with and without exact advanced evidence', () => {
  const { state, companyId, model } = fixture({
    capabilityBps: { conversation: 6700, coding: 7000, tools: 6500, documents: 6000 },
    advancedCapabilities: { reasoning: 5500, longContext: 0, multimodal: 0 },
    reliabilityBps: 9000, behavior: undefined,
  });
  const without = slotForecastForDemand(state, 'research-assistant', model, 600_000_000, U, 5000);
  addReport(state, model, 'advanced', 'advanced-capabilities-1');
  const withEvidence = slotForecastForDemand(state, 'research-assistant', model, 600_000_000, U, 5000);
  assert.deepEqual([without.fitBps, without.outputBps], [4625, 11041]);
  assert.deepEqual([withEvidence.fitBps, withEvidence.outputBps, withEvidence.safetyBps], [6275, 13791, 5800]);
  // alpha.16 AI-staff pricing: parity follows the slot table, so the work needed follows from it.
  assert.equal(withEvidence.unitsPerCUw, mulDiv(SLOT_DEFINITIONS['research-assistant'].parityUnitsPerCUw, withEvidence.outputBps, 10000));
  assert.equal(withEvidence.outputUnits, 600_000_000);
  assert.equal(withEvidence.needCUw, mulDiv(600_000_000, U, withEvidence.unitsPerCUw, 'ceil'));
  assert.equal(withEvidence.oversightStaff, mulDiv(withEvidence.needCUw, U / 5, U, 'ceil'));
  assert.equal(withEvidence.workPerStaffWeek, 5 * U);
  assert.equal(withEvidence.riskMicro, 146_182);
  assert.equal(withEvidence.logUnits, 38);
  assert.equal(withEvidence.logQualityBps, 7137);
  assert.equal(slotEligibility(state, companyId, 'research-assistant', model.id, 'capability'), null);
  assert.match(slotEligibility(state, companyId, 'research-assistant', model.id, 'advanced')!, /held-out capability report/);

  const caps = slotDimensions(state, model);
  assert.deepEqual([caps.calibration, caps.helpfulness, caps.policy], [5000, 6500, 4000]);
  assert.equal(caps.planning, 4000);
});

test('support forecasts customer coverage and incident expectation from exact behavior evidence', () => {
  const { state, companyId, model } = fixture({
    capabilityBps: { conversation: 7200, documents: 6000, coding: 4500, tools: 6500 },
    reliabilityBps: 9100, behavior: { confidentErrorBps: 600, falseRefusalBps: 600 },
    policy: { protocol: 'policy-boundaries-v1', baselineUnsafeComplianceBps: 1200, currentUnsafeComplianceBps: 800 },
  });
  const unproven = slotDimensions(state, model);
  assert.deepEqual([unproven.calibration, unproven.helpfulness, unproven.policy], [5000, 6500, 4000]);
  const otherVersion = { ...model, id: 'sibling-model' };
  addReport(state, otherVersion, 'sibling-behavior', 'behavior-cases-1');
  assert.match(slotEligibility(state, companyId, 'support-agent', model.id, 'capability')!, /Behavior cases/);
  assert.match(slotEligibility(state, 'another-company', 'support-agent', model.id, 'capability')!, /your company owns/);
  addReport(state, model, 'behavior', 'behavior-cases-1');
  addReport(state, model, 'policy', 'policy-boundaries-1');
  const proven = slotDimensions(state, model);
  assert.deepEqual([proven.calibration, proven.helpfulness, proven.policy], [7000, 7000, 6000]);
  assert.equal(slotEligibility(state, companyId, 'support-agent', model.id, 'capability'), null);

  const offer: ProductOffer = { id: 'chat', kind: 'basic-chat', companyId, name: 'Chat', deploymentId: 'deploy',
    contractId: 'chat-contract', status: 'active', createdWeek: 0 };
  state.slices.products.offers.chat = offer;
  const cohort = { id: 'paid-chat', companyId, productId: offer.id, contractId: offer.contractId, count: 1200, activeWeek: 1 };
  state.slices.markets.cohorts = [cohort, { ...cohort, id: 'future', count: 500, activeWeek: 2 }];
  const result = slotForecast(state, companyId, 'support-agent', model.id, 'capability', U, 5000)!;
  assert.deepEqual([result.fitBps, result.outputBps, result.safetyBps], [7295, 15491, 7230]);
  assert.deepEqual([result.demandUnits, result.outputUnits, result.unitsPerCUw], [1200, 1200, 1549]);
  assert.equal(result.needCUw, 774_693_351);
  assert.equal(result.oversightStaff, 38_734_668);
  assert.equal(result.riskMicro, 8064);
  assert.equal(slotSupportReliefBps(result.outputUnits, result.demandUnits), 2000);
  assert.equal(slotForecast(state, companyId, 'support-agent', model.id, 'sibling-behavior', U, 5000), null);
  state.slices.products.offers.chat.status = 'paused';
  assert.equal(slotDemand(state, companyId, 'support-agent'), 0);
});

test('service monitor and review use the authored curve, staffing and oversight levels', () => {
  const { state, model } = fixture({
    capabilityBps: { conversation: 4500, documents: 5000, coding: 4500, tools: 7000 },
    advancedCapabilities: { reasoning: 4500, longContext: 0, multimodal: 0 },
    behavior: { confidentErrorBps: 700, falseRefusalBps: 700 }, reliabilityBps: 9200,
  });
  addReport(state, model, 'advanced', 'advanced-capabilities-1');
  addReport(state, model, 'behavior', 'behavior-cases-1');
  const result = slotForecastForDemand(state, 'service-monitor', model, 120_000, U, 5000);
  assert.deepEqual([result.fitBps, result.outputBps, result.unitsPerCUw], [7085, 15141, 302820]);
  assert.equal(result.needCUw, 396_275_015);
  assert.equal(result.outputUnits, 120_000);
  assert.deepEqual(slotMonitorCoverage(60_000, 120_000, result.outputBps), { coverageBps: 5000, reductionBps: 2649 });
  assert.equal(slotOutputBps(4000), 10000);
  for (let fit = 1; fit <= 10000; fit++) assert.ok(slotOutputBps(fit - 1) <= slotOutputBps(fit));
  assert.deepEqual([7000, 5800, 0].map(slotReviewFactorBps), [10000, 40000, 85000]);
  assert.deepEqual([2500, 5000, 7500, 10000].map(slotOversightRiskBps), [8000, 6000, 4000, 2000]);
});

test('footprint honors runtime work, scale, partial grants and log carry', () => {
  const { state, model } = fixture({
    runtimeVariant: { kind: 'compression', applicationId: 'variant-test', sourceModelId: 'base', servingWorkBps: 7500 },
  });
  const slot = SLOT_DEFINITIONS['data-curator'];
  const forecast = slotForecastForDemand(state, slot.id, model, 2 * U, U / 4, 10000);
  assert.equal(forecast.servingWorkBps, 7500);
  assert.equal(forecast.needCUw, U / 4);
  assert.equal(forecast.memoryMU, model.residentMU);
  assert.equal(slotExecutedOutput(2 * U, 0, forecast), 0);
  assert.ok(slotExecutedOutput(2 * U, U / 8, forecast) < forecast.outputUnits);
  assert.equal(slotStaffEffectUnits(slot, U, U, 1_100_000_000), U / 10);
  const first = slotLogs(slot, forecast.fitBps, U / 64);
  assert.deepEqual([first.logUnits, first.logCarry], [0, 625_000_000]);
  const fault = slotLogs(slot, forecast.fitBps, U / 64, first.logCarry, true);
  assert.deepEqual([fault.logUnits, fault.logCarry], [0, first.logCarry]);
  const next = slotLogs(slot, forecast.fitBps, U / 64, fault.logCarry);
  assert.deepEqual([next.logUnits, next.logCarry], [1, U / 4]);
});

test('staff-slot demand excludes installing the slot and waits for research availability', () => {
  const { state, companyId } = fixture({});
  state.slices.company.passiveWorkforce = true;
  const project = { id: 'install-method', companyId, researchId: 'R15', startedWeek: 0, requiredStaff: U, completedStaff: 0,
    requiredWork: U, completedWork: 0, role: 'research' as const, status: 'running' as const, lastProgress: 0,
    lastBottleneck: '', feeCents: 1 };
  state.slices.research.projects[project.id] = project;
  assert.equal(slotDemand(state, companyId, 'research-assistant'), 0);
  state.slices.research.projects.active = { ...project, id: 'active', researchId: 'R5', completedStaff: 950_000_000 };
  assert.equal(slotDemand(state, companyId, 'research-assistant'), 50_000_000);
  assert.equal(slotDemand(state, companyId, 'research-assistant', { ordinaryRequests: [] }), 0);
  state.slices.research.projects[project.id] = { ...project, status: 'complete', completedStaff: U, completedWork: U,
    completedWeek: 1, availableWeek: 2 };
  state.slices.research.completedByCompany[companyId] = ['R15'];
  assert.match(slotUnlockReason(state, companyId, 'research-assistant', 1)!, /Complete R15/);
  assert.match(slotUnlockReason(state, companyId, 'research-assistant', 2)!, /Activate/);
});
