import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { gunzipSync } from 'node:zlib';
import { CONTENT } from '../src/content/catalog';
import type { GameState, ModelVersion } from '../src/contracts/types';
import { advanceWeek, validateState } from '../src/core/engine';
import { getAISystemMetrics } from '../src/modules/ai-systems';
import { getTrainingPreview } from '../src/modules/lab-planner';
import { getTrueCharacterProfile } from '../src/modules/studio-quirks';
import { workloadModelFingerprint } from '../src/modules/workload-evaluation';
import { deserializePortableSave, serializePortableSave } from '../src/persistence/portable-save';

const fixtures = join(__dirname, 'fixtures');
const activeProjectId = 'research-alpha10-patch-assistant-command-6';
const retrievalModelId = 'model-stage6-admission-command-4';

function originalFields(current: unknown, saved: unknown): unknown {
  if (Array.isArray(current) && Array.isArray(saved)) return current.map((value, index) => originalFields(value, saved[index]));
  if (current === null || saved === null || typeof current !== 'object' || typeof saved !== 'object'
    || Array.isArray(current) || Array.isArray(saved)) return current;
  const record = current as Record<string, unknown>;
  return Object.fromEntries(Object.entries(saved).map(([name, value]) => [name, originalFields(record[name], value)]));
}

function openPrevious(name: string, buildVersion: string) {
  const text = readFileSync(join(fixtures, name), 'utf8');
  const envelope = JSON.parse(text);
  const original = JSON.parse(gunzipSync(Buffer.from(envelope.snapshot.payload, 'base64')).toString('utf8')).state as GameState;
  assert.equal(original.contentVersion, '1.0.0-alpha.10');
  assert.equal(original.buildVersion, buildVersion);
  const loaded = deserializePortableSave(text);
  assert.ok(loaded.ok, loaded.ok ? undefined : loaded.error);
  assert.equal(loaded.migratedFrom, '1.0.0-alpha.10');
  assert.equal(loaded.state.contentVersion, CONTENT.version);
  assert.ok(loaded.workspace);
  assert.deepEqual(originalFields(loaded.workspace, envelope.workspace), envelope.workspace);
  const { research, ...slices } = original.slices;
  for (const key of Object.keys(slices) as (keyof typeof slices)[]) {
    assert.deepEqual(originalFields(loaded.state.slices[key], slices[key]), slices[key], key);
  }
  const { assistantsByCompany, ...originalResearch } = research as typeof research & { assistantsByCompany?: Record<string, unknown> };
  assert.deepEqual(originalFields(loaded.state.slices.research, originalResearch), originalResearch, 'research');
  for (const key of ['queuedCommands', 'commandReceipts', 'scheduled'] as const) {
    assert.deepEqual(originalFields(loaded.state[key], original[key]), original[key], key);
  }
  return { state: loaded.state, workspace: loaded.workspace, assistantsByCompany };
}

function step(state: GameState): GameState {
  const tick = advanceWeek(state, CONTENT, undefined, { recover: false });
  assert.ok(tick.accepted, tick.reason?.message);
  return tick.state;
}

function modelNumbers(model: ModelVersion) {
  const { capabilityBps, reliabilityBps, behavior, advancedCapabilities, residentMU, identityFingerprint, studioQuirk } = model;
  return { capabilityBps, reliabilityBps, behavior, advancedCapabilities, residentMU, identityFingerprint, studioQuirk,
    metrics: getAISystemMetrics(model), character: getTrueCharacterProfile(model), workload: workloadModelFingerprint(model) };
}

test('a browser export from alpha.10 keeps the authorized State-space quote and exact finished model', () => {
  // The release at 0a21395 ran the normal queued browser order and supplied the expected numbers.
  const loaded = openPrevious('expansion11-alpha10-training.json', '1.0.0-alpha.10');
  const expected = JSON.parse(readFileSync(join(fixtures, 'expansion11-alpha10-training-expected.json'), 'utf8'));
  let state = loaded.state;
  const command = state.queuedCommands.find(item => item.id === 'command-4149');
  assert.ok(command?.payload.kind === 'start_training' && command.payload.modelDesign?.run.version === 2);
  const { capabilityRange, workCUw, feeCents, memoryMU } = getTrainingPreview(state, state.playerCompanyId, command.payload, CONTENT);
  assert.deepEqual({ capabilityRange, workCUw, feeCents, memoryMU }, expected.preview);
  const runId = 'training-' + command.id;
  while (state.week < expected.completedWeek) state = step(state);
  const run = state.slices.models.trainingRuns[runId];
  assert.equal(state.commandReceipts[command.id].status, 'accepted');
  assert.equal(run.status, 'complete');
  assert.equal(run.completedWeek, expected.completedWeek);
  assert.equal(run.plan?.identity, expected.runIdentity);
  assert.deepEqual(modelNumbers(state.slices.models.versions[run.outputModelId]), expected.completed);
  assert.deepEqual(validateState(state), []);
  const reloaded = deserializePortableSave(serializePortableSave(state, loaded.workspace, CONTENT));
  assert.ok(reloaded.ok, reloaded.ok ? undefined : reloaded.error);
  assert.deepEqual(reloaded.state, state);
});

const legacyAssistantCases = [
  { file: 'expansion11-alpha10.1-assistant-swap.json', wasEnabled: true, oldModel: 'model-natural-business-command-159', queueId: 'alpha10-patch-assistant-command-7' },
  { file: 'expansion11-alpha10.1-assistant-reenable.json', wasEnabled: false, oldModel: 'model-assurance-studio-setup-command-6', queueId: 'alpha10-patch-assistant-command-9' },
] as const;

for (const scenario of legacyAssistantCases) test(`alpha.10.1 keeps a paid assistant and its authorized ${scenario.wasEnabled ? 'model swap' : 're-enable'}`, () => {
  // The patched release at 0face4a paid for R15 and its rollout on a genuine
  // browser save, earned a research bonus, and queued these configuration changes.
  const loaded = openPrevious(scenario.file, '1.0.0-alpha.10.1');
  const state = loaded.state, owner = state.playerCompanyId;
  const research = state.slices.research;
  assert.ok(loaded.assistantsByCompany);
  assert.deepEqual(research.legacyAssistants[owner].assistant, loaded.assistantsByCompany[owner]);
  assert.equal(research.projects[activeProjectId].assistanceStaff, 200_000_000);
  assert.ok(Object.values(research.trials).some(trial => trial.modelId === retrievalModelId && trial.result?.accepted));
  assert.ok(Object.values(state.slices.products.studioNativeStores).some(store => store.modelId === retrievalModelId && store.grantedStaff === 250_000_000));
  const slotId = `${owner}:research-assistant`;
  const slot = state.slices.fleet.assignments[slotId];
  assert.equal(research.legacyAssistants[owner].reportId, slot.reportId);
  assert.equal(slot.modelId, scenario.oldModel);
  assert.equal(slot.status, scenario.wasEnabled ? 'active' : 'paused');
  assert.equal(state.slices.models.reports[slot.reportId].modelId, slot.modelId);
  const pending = state.queuedCommands.find(command => command.id === scenario.queueId);
  assert.ok(pending);
  const proof = research.legacyAssistantCommands[pending.id];
  assert.deepEqual(proof, { companyId: owner, issuedForWeek: pending.issuedForWeek, payload: pending.payload });

  const resumed = step(state);
  assert.equal(resumed.commandReceipts[scenario.queueId]?.status, 'accepted', resumed.commandReceipts[scenario.queueId]?.reason?.message);
  assert.equal(resumed.slices.fleet.assignments[slotId].modelId, 'model-assurance-studio-setup-command-6');
  assert.equal(resumed.slices.fleet.assignments[slotId].status, 'active');
  assert.ok((resumed.slices.research.projects[activeProjectId].assistanceStaff ?? 0) >= 200_000_000);
  assert.deepEqual(validateState(resumed), []);
  const reloaded = deserializePortableSave(serializePortableSave(resumed, loaded.workspace, CONTENT));
  assert.ok(reloaded.ok, reloaded.ok ? undefined : reloaded.error);
  assert.deepEqual(reloaded.state, resumed);
  assert.deepEqual(step(reloaded.state), step(resumed));
});
