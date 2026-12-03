import assert from 'node:assert/strict';
import { CONTENT } from '../../src/content/catalog';
import { CHARTER_TEMPLATES } from '../../src/content/training-studio-character';
import { STUDIO_TEMPLATES } from '../../src/content/training-studio-templates';
import { POLICY_BASELINE_UNSAFE_COMPLIANCE_BPS } from '../../src/content/wave11-policy';
import type { ModelDesignSpec } from '../../src/contracts/model-design';
import { RESOURCE_SCALE as U, type GameState, type TrainingRun } from '../../src/contracts/types';
import { getAISystemMetrics } from '../../src/modules/ai-systems';
import { buildTrainingPlan, expectedTrainingOutcome } from '../../src/modules/lab-planner';
import { getAISystemForecastModel, getModelDesignForecast, modelDesignShapeRejection } from '../../src/modules/model-design';
import { ARCHETYPES as EARLY_ARCHETYPES, researchLevelTwoState } from './studio-archetypes';

export const ARCHETYPES = {
  ...Object.fromEntries(STUDIO_TEMPLATES.map(template => [template.id,
    { ...structuredClone(template.design), name: template.name, mode: 'foundation' as const }])),
  frontier: { ...structuredClone(EARLY_ARCHETYPES.frontier), character: { version: 2, cautionBps: 0, charter: CHARTER_TEMPLATES.find(template => template.id === 'balanced')!.weights } },
  'hybrid-experts': { ...structuredClone(EARLY_ARCHETYPES['hybrid-experts']), character: { version: 2, cautionBps: 0, charter: null } },
} satisfies Record<string, ModelDesignSpec> as Readonly<Record<string, ModelDesignSpec>>;

const packetId = 'controlled-balance-corpus';

/** Section 15.3 controls the evidence independently of the research and admission campaign. */
export function balanceState(): GameState {
  const state = researchLevelTwoState();
  state.slices.data.packets[packetId] = {
    ...structuredClone(CONTENT.starterData), id: packetId, companyId: state.playerCompanyId,
    name: 'Controlled balance corpus', sourceIds: [packetId], prepared: true, rawUnits: 20_000, readyUnits: 20_000,
    broadUnits: 20_000, behaviorUnits: 200, qualityBps: 9000,
    coverageBps: { conversation: 10000, documents: 10000, coding: 10000, tools: 10000 },
    advancedCoverageBps: { reasoning: 10000, longContext: 10000, multimodal: 10000 },
  };
  return state;
}

export function measureArchetype(state: GameState, spec: ModelDesignSpec) {
  assert.equal(modelDesignShapeRejection(spec), undefined, spec.name);
  const companyId = state.playerCompanyId, baseModelId = CONTENT.seedModel.id;
  const options = { baseModelId, packetId, packetIds: [packetId], modelDesign: spec, recipeId: 'custom-model-foundation' };
  const planned = buildTrainingPlan(state, companyId, options, CONTENT, true, 'forecast');
  const plan = planned.plan, studio = plan.modelDesign!.studio;
  assert.ok(Object.values(plan.corpus.relevantUnits).every(value => value >= 2 * plan.requiredEvidence));
  assert.ok(Object.values(plan.advanced!.corpus.relevantUnits).every(value => value >= 2 * plan.advanced!.requiredEvidence));
  assert.deepEqual([plan.corpus.behaviorUnits, plan.corpus.behaviorQualityBps], [200, 9000]);
  // Compare the nominal prototype and the mean of the symmetric profile draws.
  const run: TrainingRun = { id: 'balance-only', companyId, baseModelId, packetId, outputModelId: 'balance-only',
    recipeId: options.recipeId, startedWeek: state.week, requiredWork: planned.requiredWork, requiredMemory: planned.requiredMemory,
    anchorScores: planned.anchorScores, anchorReliabilityBps: planned.anchorReliabilityBps, evidence: planned.evidence,
    completedWork: planned.requiredWork, physicalWork: planned.requiredWork, status: 'running', checkpointWork: 0, checkpointModelId: null,
    lastProgress: 0, lastBottleneck: '', plan: { ...plan, savedAdjustments: { conversation: 0, documents: 0, coding: 0, tools: 0 } } };
  const earned = expectedTrainingOutcome(run, planned.requiredWork, CONTENT);
  const design = getModelDesignForecast(state, companyId, baseModelId, [packetId], spec);
  const model = { ...getAISystemForecastModel(spec, design, earned), ...earned };
  const metrics = getAISystemMetrics(model), weeklyCap = studio.architecture.weeklyTrainingCapCUw;
  assert.ok(studio.characterForecast && earned.advancedCapabilities && earned.behavior);
  return {
    run,
    numbers: {
      ...earned.capabilityBps, ...earned.advancedCapabilities, reliability: earned.reliabilityBps,
      confidentErrors: earned.behavior.confidentErrorBps, falseRefusals: earned.behavior.falseRefusalBps,
      unsafe: earned.policy?.currentUnsafeComplianceBps ?? POLICY_BASELINE_UNSAFE_COMPLIANCE_BPS, ...studio.characterForecast,
      feeCents: plan.feeCents, workCUw: planned.requiredWork / U, computeRentalCents: planned.requiredWork / U * 20000,
      weeksAt64: Math.ceil(planned.requiredWork / Math.min(weeklyCap ?? 64 * U, 64 * U)), trainingMemoryMU: planned.requiredMemory / U,
      residentMU: metrics.residentMU / U, sessionMU: metrics.sessionMemoryMU / U, latency: metrics.latencyBps,
      serveCUwPer1000: metrics.servingCUwPer1000, serveCentsPer1000: Math.round(metrics.servingCUwPer1000 * 20000),
      retention: metrics.retentionBps, verifiedCompletion: metrics.verifiedCompletionBps,
    },
  };
}
