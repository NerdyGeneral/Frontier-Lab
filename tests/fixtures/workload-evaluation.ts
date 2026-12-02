import assert from 'node:assert/strict';
import { CONTENT } from '../../src/content/catalog';
import { WORKLOAD_EVALUATION_SUITE } from '../../src/content/workload-evaluation';
import { RESOURCE_SCALE as U } from '../../src/contracts/types';
import type { GameState } from '../../src/contracts/types';
import { isCapabilitySuite } from '../../src/modules/evaluation-classification';
import { createPlayerOnlyState } from './player-only';
import { NaturalBusinessCampaign } from './wave5-business';

export interface PaidWorkloadScenario {
  state: GameState;
  primaryModelId: string;
  secondaryModelId: string;
  primaryBaselineReportId: string;
  secondaryBaselineReportId: string;
  primaryReportId: string | null;
  secondaryReportId: string | null;
  productId: string;
}

/** Authored setup: an isolated lab starts with $1m so this is a focused mechanics
 * fixture, not an economy progression claim. Every hire, dataset, discovery,
 * trained/derived model, evaluation and deployment is subsequently paid through
 * ordinary commands. No model skill or evidence record is injected. */
export function paidWorkloadScenario({ sliceReports = true, routingResearch = true }: { sliceReports?: boolean; routingResearch?: boolean } = {}): PaidWorkloadScenario {
  const initial = createPlayerOnlyState();
  initial.slices.company.companies[initial.playerCompanyId].cashCents = 100_000_000;
  const run = new NaturalBusinessCampaign(initial, 'workload-fixture');
  run.queue({ kind: 'set_cloud_capacity', cu: 16 * U });
  for (const role of ['data', 'ml', 'research', 'commercial'] as const) run.queue({ kind: 'hire_staff', role });
  run.founder('research'); run.step(3);
  run.queue({ kind: 'allocate_compute', serving: 4 * U, development: 8 * U, research: 4 * U }); run.step();
  run.discover('R1').discover('R1A').discover('R1B').discover('D1').discover('R2').discover('R7');
  if (routingResearch) run.discover('R8').discover('R8B');
  const conversation = run.prepare('specialist-conversation-1', 9500);
  const primaryModelId = run.train({ baseModelId: CONTENT.seedModel.id, packetId: conversation, packetIds: [conversation], recipeId: 'compact-conversation-adaptation' });
  const supportModelId = run.train({ baseModelId: CONTENT.seedModel.id, packetId: conversation, packetIds: [conversation], recipeId: 'support-desk' });
  run.evaluate(primaryModelId).evaluate(supportModelId);
  const variantCommand = run.queue({ kind: 'create_model_variant', modelId: supportModelId, variant: 'compression' });
  const applicationId = 'application:' + variantCommand;
  run.until(state => state.slices.models.applicationRuns[applicationId]?.status === 'complete', 20, 'paid cheaper conversation model');
  const secondaryModelId = run.state.slices.models.applicationRuns[applicationId].outputModelId;
  run.evaluate(secondaryModelId);
  const baseline = (modelId: string) => Object.values(run.state.slices.models.reports).find(report => report.modelId === modelId && !report.scenarioStart && isCapabilitySuite(report.suiteId))!;
  assert.ok(baseline(primaryModelId).basicChatEligible, 'The paid primary model must meet the real Chat release gate');
  assert.ok(baseline(secondaryModelId).basicChatEligible, 'The paid secondary model must meet the real Chat release gate');
  if (sliceReports) run.evaluate(primaryModelId, WORKLOAD_EVALUATION_SUITE.id).evaluate(secondaryModelId, WORKLOAD_EVALUATION_SUITE.id);
  const deployment = run.queue({ kind: 'deploy_product', modelId: primaryModelId, priceCents: 1000, allowance: 200, name: 'Measured Chat' });
  run.until(state => Object.values(state.slices.products.offers).some(product => product.companyId === state.playerCompanyId && product.status === 'active'), 12, 'paid Chat deployment');
  const productId = Object.values(run.state.slices.products.offers).find(product => product.companyId === run.state.playerCompanyId && product.kind === 'basic-chat')!.id;
  assert.ok(run.state.commandReceipts[deployment]?.status === 'accepted');
  const slice = (modelId: string) => Object.values(run.state.slices.models.reports).find(report => report.modelId === modelId && report.suiteId === WORKLOAD_EVALUATION_SUITE.id)?.id ?? null;
  return { state: run.state, primaryModelId, secondaryModelId, productId,
    primaryBaselineReportId: baseline(primaryModelId).id, secondaryBaselineReportId: baseline(secondaryModelId).id,
    primaryReportId: slice(primaryModelId), secondaryReportId: slice(secondaryModelId) };
}
