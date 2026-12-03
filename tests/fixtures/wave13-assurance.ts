import assert from 'node:assert/strict';
import { CONTENT } from '../../src/content/catalog';
import { CHARTER_TEMPLATES } from '../../src/content/training-studio-character';
import { STUDIO_TEMPLATES } from '../../src/content/training-studio-templates';
import { POLICY_HOLDOUT_RULES } from '../../src/content/wave11-policy';
import { ASSURANCE_BY_ID } from '../../src/content/wave13-assurance';
import type { GameState } from '../../src/contracts/types';
import { RESOURCE_SCALE as U } from '../../src/contracts/types';
import type { AssuranceBuyerId } from '../../src/contracts/wave13-assurance';
import type { RuntimeGuardrailProfile } from '../../src/contracts/wave12-guardrails';
import { validateState } from '../../src/core/engine';
import { assuranceAuditQualifies, assuranceModelIds } from '../../src/modules/assured-api';
import { activeRuntimeGuardrail } from '../../src/modules/runtime-guardrails';
import { getMeasuredCharacterAudit } from '../../src/modules/studio-character-test';
import { getAvailableRoleCapacity } from '../../src/modules/workforce';
import { NaturalBusinessCampaign } from './wave5-business';
import { deployedGuardrailScenario, installGuardrail, installGuardrailOwnedGpu, installGuardrailRouteAndCache } from './wave12-guardrails';
import { loadEarned } from './earned';

export interface AssuranceFixture {
  state: GameState; productId: string; modelId: string; installationId: string;
  secondaryModelId?: string; rackId?: string;
}
interface Options { profile?: RuntimeGuardrailProfile; routed?: boolean; owned?: boolean; characterAudit?: boolean; studioCharacter?: boolean }
const ready = new Map<string, AssuranceFixture>();
const active = new Map<string, AssuranceFixture & { contractId: string }>();

/** Earn the qualified replacement for a mature API using only ordinary commands. */
export function earnAssuredStudioModel(run: NaturalBusinessCampaign): string {
  for (const id of ['G1', 'G2', 'T1', 'T10']) run.discover(id);
  const template = STUDIO_TEMPLATES.find(item => item.id === 'guardian')!.design;
  const modelDesign = { ...structuredClone(template), name: 'Assured coding and document model', mode: 'foundation' as const,
    dataMix: { conversation: 20, documents: 20, coding: 40, tools: 20, reasoning: 0, longContext: 0, multimodal: 0 },
    character: { version: 2 as const, cautionBps: 0, charter: CHARTER_TEMPLATES.find(item => item.id === 'balanced')!.weights } };
  if (modelDesign.customization) modelDesign.customization.behavior = 'balanced';
  const packetIds = ['broad-corpus-1', 'specialist-coding-1', 'specialist-documents-1', 'policy-boundary-pairs-1']
    .map(id => run.bestPacket(id)?.id ?? run.prepare(id, 9000));
  const modelId = run.train({ baseModelId: CONTENT.seedModel.id, recipeId: 'custom-model-foundation', packetId: packetIds[0], packetIds, modelDesign });
  run.evaluate(modelId, 'expanded-capabilities-1');
  run.evaluate(modelId, POLICY_HOLDOUT_RULES.suiteId);
  run.evaluate(modelId, 'character-audit-1');
  return modelId;
}

export function upgradeAuditedAssuranceApi(run: NaturalBusinessCampaign, productId: string): string {
  const allocation = { ...run.fleet.allocation };
  const development = 32 * U, research = 8 * U;
  run.queue({ kind: 'allocate_compute', serving: run.fleet.cloudCU + run.fleet.ownedCU - development - research, development, research }); run.step();
  const modelId = earnAssuredStudioModel(run);
  run.queue({ kind: 'set_product_features', productId, features: { memory: true, extendedContext: false, deepReasoning: true } }); run.step();
  run.queue({ kind: 'upgrade_product', productId, modelId });
  run.until(state => {
    const product = state.slices.products.offers[productId];
    return product.status === 'active' && state.slices.products.deployments[product.deploymentId].modelId === modelId;
  }, 10, 'audited API deployment');
  run.queue({ kind: 'allocate_compute', ...allocation }); run.step();
  return modelId;
}

/** Exact reports, feature changes, routing, checker rollout and hardware all use paid ordinary commands. */
export function assuranceScenario(options: Options = {}): AssuranceFixture {
  const profile = options.profile ?? 'balanced', prefix = [profile, !!options.routed, !!options.owned].join(':');
  const key = [prefix, options.characterAudit !== false, !!options.studioCharacter].join(':');
  const cached = ready.get(key); if (cached) return structuredClone(cached);
  const base = options.studioCharacter ? (() => {
    const run = new NaturalBusinessCampaign(loadEarned('wave13-progression'), 'assurance-studio-setup');
    const productId = 'product:natural-business-command-67';
    const modelId = upgradeAuditedAssuranceApi(run, productId);
    return { state: run.state, productId, modelId };
  })() : deployedGuardrailScenario('developer-api', options.characterAudit === false ? 'boundary-discrimination' : 'conservative-refusal');
  const run = new NaturalBusinessCampaign(base.state, 'assurance-fixture-' + prefix);
  run.queue({ kind: 'set_product_terms', productId: base.productId, priceCents: 400, allowance: 100 });
  run.queue({ kind: 'set_product_features', productId: base.productId, features: { memory: false, extendedContext: !options.studioCharacter, deepReasoning: true } });
  run.step();
  const secondaryModelId = options.routed ? installGuardrailRouteAndCache(run, base.productId, base.modelId) : undefined;
  const installationId = installGuardrail(run, base.productId, profile);
  if (options.characterAudit !== false) earnAssuranceCharacterAudits(run, base.productId);
  const rackId = options.owned ? installGuardrailOwnedGpu(run) : undefined;
  const result: AssuranceFixture = { ...base, state: run.state, installationId, ...(secondaryModelId ? { secondaryModelId } : {}), ...(rackId ? { rackId } : {}) };
  assert.deepEqual(validateState(run.state), []); ready.set(key, structuredClone(result)); return structuredClone(result);
}

export function earnAssuranceCharacterAudits(run: NaturalBusinessCampaign, productId: string): void {
  const installation = activeRuntimeGuardrail(run.state, productId);
  assert.ok(installation, 'An exact API route must be available before filling its Character audit requirements.');
  const missing = assuranceModelIds(installation.binding).filter(modelId => !getMeasuredCharacterAudit(run.state, modelId));
  if (missing.length === 0) return;
  const owner = run.state.playerCompanyId, allocation = { ...run.fleet.allocation };
  const staff = { ...run.state.slices.company.founderAssignments[owner] };
  const changeStaff = getAvailableRoleCapacity(run.state, owner, 'research') === 0;
  const development = Math.max(6 * U, allocation.development), research = Math.max(6 * U, allocation.research);
  const changeCompute = development !== allocation.development || research !== allocation.research;
  if (changeStaff) run.founder('research');
  if (changeCompute) run.queue({ kind: 'allocate_compute', development, research,
    serving: Math.min(allocation.serving, run.fleet.cloudCU + run.fleet.ownedCU - development - research) });
  if (changeStaff || changeCompute) run.step();
  run.discover('G2');
  for (const modelId of missing) run.evaluate(modelId, 'character-audit-1');
  if (changeStaff) run.queue({ kind: 'assign_founder', allocations: staff });
  if (changeCompute) run.queue({ kind: 'allocate_compute', ...allocation });
  if (changeStaff || changeCompute) run.step();
}

export function signAssurance(run: NaturalBusinessCampaign, productId: string, buyerId: AssuranceBuyerId = 'continuity-systems'): string {
  const installation = activeRuntimeGuardrail(run.state, productId);
  assert.ok(assuranceAuditQualifies(installation, ASSURANCE_BY_ID[buyerId]), JSON.stringify({ buyerId, totals: installation?.audit?.guarded }));
  const id = 'assurance:' + run.queue({ kind: 'sign_assurance_contract', buyerId, productId });
  run.until(state => state.slices.products.assuranceContracts?.[id]?.status === 'active', 8, 'paid assurance onboarding and next-boundary activation');
  return id;
}

export function activeAssuranceScenario(buyerId: AssuranceBuyerId = 'continuity-systems', options: Options = {}): AssuranceFixture & { contractId: string } {
  const selected = { profile: buyerId === 'sentinel-services' ? 'strict' as const : 'balanced' as const, studioCharacter: buyerId === 'sentinel-services', ...options };
  const key = [buyerId, selected.profile, !!selected.routed, !!selected.owned, selected.characterAudit !== false, selected.studioCharacter].join(':');
  const cached = active.get(key); if (cached) return structuredClone(cached);
  const base = assuranceScenario(selected), run = new NaturalBusinessCampaign(base.state, 'assurance-active-' + key);
  const contractId = signAssurance(run, base.productId, buyerId), result = { ...base, state: run.state, contractId };
  assert.deepEqual(validateState(run.state), []); active.set(key, structuredClone(result)); return structuredClone(result);
}
