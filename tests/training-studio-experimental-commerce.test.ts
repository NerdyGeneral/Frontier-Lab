import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { CONTENT } from '../src/content/catalog';
import type { CommandPayload, GameState } from '../src/contracts/types';
import { RESOURCE_SCALE as U } from '../src/contracts/types';
import { canonicalStateHash } from '../src/core/canonical';
import { previewCommand, submitCommand, validateState } from '../src/core/engine';
import { getAgentView } from '../src/modules/agents';
import { studioExperimentStatus } from '../src/modules/experimental-models';
import { productDemand } from '../src/modules/products';
import { activeRuntimeGuardrail } from '../src/modules/runtime-guardrails';
import { deserializePortableSave } from '../src/persistence/portable-save';
import { NaturalBusinessCampaign } from './fixtures/wave5-business';

const matureModel = 'model-assurance-studio-setup-command-6';
const api = 'product:natural-business-command-67';
const documents = 'product:natural-business-command-163';
const proofMessage = 'Prove this design in a trial before customers use it.';

function customerCommands(state: GameState, modelId: string): CommandPayload[] {
  const order = getAgentView(state, state.playerCompanyId).orders[0];
  assert.ok(order, 'An unclaimed customer intake is available.');
  return [
    { kind: 'deploy_product', modelId, productKind: 'developer-api', priceCents: 400, allowance: 100 },
    { kind: 'upgrade_product', productId: api, modelId },
    { kind: 'install_product_efficiency', productId: documents, method: 'routing', secondaryModelId: modelId },
    { kind: 'start_release_rehearsal', productId: api, candidateModelId: modelId },
    { kind: 'sign_business_contract', customerId: 'aster-services', contractKind: 'private-hosted', modelId, packetId: 'curated-natural-business-command-111' },
    { kind: 'start_agent_job', orderId: order.id, modelId, mode: 'draft', verification: 'basic',
      tools: ['read_ticket', 'search_docs', 'send_reply', 'issue_credit'], maxSteps: 24, maxRetries: 0, workBudget: 8 * U },
    { kind: 'accept_batch_job', productId: api, orderId: 'archive-tagging', modelId, weeklyWorkCapCUw: 4 * U },
  ];
}

function assertBoundProductRequiresProof(state: GameState, payload: CommandPayload): void {
  const qualified = previewCommand(state, payload);
  assert.ok(qualified.accepted, `${payload.kind}: ${qualified.reason?.message}`);
  // A valid command cannot introduce an unproven model into this deployment. Use
  // the real paid binding and omit only proof on a separate quote-time input.
  const withoutProof = structuredClone(state);
  const experiment = withoutProof.slices.research.experiments[`${state.playerCompanyId}:T16`];
  experiment.provenWeek = null;
  experiment.status = 'prototype';
  assert.deepEqual(previewCommand(withoutProof, payload).reason, { code: 'NOT_READY', message: proofMessage });
}

test('paid T16 proof releases the exact existing prototype to customer commands on the following boundary', () => {
  // A real alpha.8 lab supplies the paid API, old commercial terms, and ordinary
  // chartered design. Every Stage 6 change here goes through ordinary commands.
  const saved = readFileSync(join(__dirname, 'fixtures', 'training-studio-alpha8-portable.json'), 'utf8');
  const loaded = deserializePortableSave(saved);
  assert.ok(loaded.ok, loaded.ok ? undefined : loaded.error);
  const run = new NaturalBusinessCampaign(loaded.state, 'stage6-admission');
  const total = run.fleet.cloudCU + run.fleet.ownedCU;
  run.queue({ kind: 'allocate_compute', serving: total - 40 * U, development: 32 * U, research: 8 * U });
  run.step();
  run.discover('T16');
  run.queue({ kind: 'install_batch_scheduler' });

  const existing = run.state.slices.models.versions[matureModel];
  assert.ok(existing.modelDesign && existing.trainingRunId);
  const design = structuredClone(existing.modelDesign.spec);
  design.name = 'Internal retrieval trial';
  design.architecture.retrievalNative = true;
  const trained = run.state.slices.models.trainingRuns[existing.trainingRunId];
  const packetIds = trained.plan!.corpus.packetIds;
  const modelId = run.train({ baseModelId: CONTENT.seedModel.id, packetId: packetIds[0], packetIds, recipeId: 'custom-model-foundation', modelDesign: design });
  run.evaluate(modelId, 'expanded-capabilities-1');
  run.evaluate(modelId, 'policy-boundaries-1');
  run.evaluate(modelId, 'character-audit-1');
  run.discover('R8');

  const companyId = run.state.playerCompanyId;
  assert.equal(studioExperimentStatus(run.state, companyId, 'T16'), 'prototype');
  const prototype = run.state.slices.models.versions[modelId];
  assert.equal(prototype.modelDesign?.studio.experimental.find(use => use.researchId === 'T16')?.proven, false);
  assert.ok(prototype.modelDesign?.studio.retrievalNative);
  const modelHash = canonicalStateHash(prototype);
  const before = canonicalStateHash(run.state);
  const blockedCommands = customerCommands(run.state, modelId);
  for (const payload of blockedCommands) {
    const preview = previewCommand(run.state, payload);
    const submission = submitCommand(run.state, payload);
    assert.equal(preview.accepted, false, payload.kind);
    assert.equal(submission.accepted, false, payload.kind);
    assert.deepEqual(preview.reason, { code: 'NOT_READY', message: proofMessage }, payload.kind);
    assert.deepEqual(submission.reason, preview.reason, payload.kind);
    assert.equal(canonicalStateHash(submission.state), before, payload.kind);
  }
  assert.equal(canonicalStateHash(run.state), before);
  const legacy = previewCommand(run.state, { kind: 'deploy_product', modelId: existing.id, productKind: 'developer-api', priceCents: 400, allowance: 100 });
  assert.ok(legacy.accepted, legacy.reason?.message);

  const trialId = 'trial:' + run.queue({ kind: 'start_technology_trial', researchId: 'T16', modelId, method: 'controlled' });
  run.until(state => state.slices.research.trials[trialId]?.status === 'complete', 8, 'paid Controlled trial completion');
  const trial = run.state.slices.research.trials[trialId];
  assert.equal(trial.result?.accepted, true);
  assert.equal(trial.availableWeek, run.week + 1);
  assert.equal(studioExperimentStatus(run.state, companyId, 'T16'), 'prototype');
  assert.equal(previewCommand(run.state, blockedCommands[0]).reason?.message, proofMessage);

  run.step();
  assert.equal(studioExperimentStatus(run.state, companyId, 'T16'), 'proven');
  assert.equal(canonicalStateHash(run.state.slices.models.versions[modelId]), modelHash);
  for (const payload of customerCommands(run.state, modelId)) {
    const preview = previewCommand(run.state, payload);
    const submission = submitCommand(run.state, payload);
    assert.ok(preview.accepted, `${payload.kind}: ${preview.reason?.message}`);
    assert.ok(submission.accepted, `${payload.kind}: ${submission.reason?.message}`);
  }

  run.queue({ kind: 'upgrade_product', productId: api, modelId });
  run.until(state => {
    const product = state.slices.products.offers[api];
    return product.status === 'active' && state.slices.products.deployments[product.deploymentId].modelId === modelId;
  }, 8, 'deployment of the proven model');
  const product = run.state.slices.products.offers[api];
  const store = Object.values(run.state.slices.products.studioNativeStores).find(row => row.productId === api && row.modelId === modelId)!;
  assert.equal(store.requiredStaff, U / 4);
  assert.equal(store.grantedStaff, U / 4);
  const fresh = productDemand(run.state, product, CONTENT, run.week);
  const withoutUpkeep = structuredClone(run.state);
  const clonedStore = Object.values(withoutUpkeep.slices.products.studioNativeStores).find(row => row.productId === api && row.modelId === modelId)!;
  clonedStore.grantedStaff = 0;
  const stale = productDemand(withoutUpkeep, product, CONTENT, run.week);
  assert.equal(fresh.memory, fresh.model.residentMU + (fresh.accounts + fresh.trialAccounts) * fresh.meter.sessionMemory + 2 * U);
  assert.equal(fresh.model.capabilityBps.documents, prototype.capabilityBps.documents);
  assert.ok(stale.model.capabilityBps.documents < fresh.model.capabilityBps.documents);
  assert.ok(stale.model.behavior!.confidentErrorBps > fresh.model.behavior!.confidentErrorBps);
  const deployed = run.state.slices.models.versions[modelId];
  assert.equal(deployed.identityFingerprint, prototype.identityFingerprint);
  assert.deepEqual(deployed.capabilityBps, prototype.capabilityBps);
  assert.deepEqual(deployed.behavior, prototype.behavior);
  assert.deepEqual(deployed.modelDesign, prototype.modelDesign);
  assert.deepEqual(withoutUpkeep.slices.models.versions[modelId], deployed);
  const guardrail = { kind: 'install_runtime_guardrail', productId: api, profile: 'strict' } as const;
  assertBoundProductRequiresProof(run.state, guardrail);
  run.queue(guardrail);
  run.until(state => !!activeRuntimeGuardrail(state, api), 8, 'paid audit of the replacement route');
  assertBoundProductRequiresProof(run.state, { kind: 'sign_assurance_contract', productId: api, buyerId: 'sentinel-services' });
  assert.deepEqual(validateState(run.state), []);
});
