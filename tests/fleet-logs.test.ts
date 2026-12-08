import assert from 'node:assert/strict';
import test from 'node:test';
import { CONTENT } from '../src/content/catalog';
import { RESOURCE_SCALE as U } from '../src/contracts/types';
import { advanceWeek, previewCommand, validateState } from '../src/core/engine';
import { deserializeState, serializeState } from '../src/core/snapshot';
import { resolveFleetData } from '../src/modules/operational-logs';
import { withPassiveWorkforce } from '../src/modules/workforce';
import { createPlayerOnlyState } from './fixtures/player-only';
import { NaturalBusinessCampaign } from './fixtures/wave5-business';

test('operational logs package into frozen evidence and require ordinary preparation before training', () => {
  const lab = new NaturalBusinessCampaign(withPassiveWorkforce(createPlayerOnlyState()), 'ops-logs');
  const company = lab.state.playerCompanyId;
  const packageLogs = { kind: 'package_operational_logs' as const, source: 'conversation' as const };
  lab.step();
  assert.equal(previewCommand(lab.state, packageLogs).reason?.code, 'NOT_READY');
  lab.state.slices.data.operationalLogs[company] = {
    conversation: { units: 120, qualityUnits: 1_080_050, lastWeek: lab.week },
    'incident-cases': { units: 100, qualityUnits: 850_000, lastWeek: lab.week },
  };
  const quoted = previewCommand(lab.state, packageLogs);
  assert.ok(quoted.accepted, quoted.reason?.message);
  assert.equal(quoted.upfrontCostCents, 0);
  assert.match(quoted.summary, /120 conversation units at quality 90/);
  const conversationId = 'oplog:' + lab.queue(packageLogs);
  assert.equal(previewCommand(lab.state, packageLogs).reason?.code, 'ALREADY_ACTIVE');
  const caseId = 'oplog:' + lab.queue({ ...packageLogs, source: 'incident-cases' });
  lab.step();

  const packet = lab.state.slices.data.packets[conversationId];
  assert.deepEqual(packet.operationalLog, { source: 'conversation', units: 120, qualityUnits: 1_080_050,
    lastWeek: lab.week - 1, packagedWeek: lab.week });
  assert.deepEqual(packet.sourceIds, [`oplog-source:${company}:conversation`]);
  assert.deepEqual(packet.coverageBps, { conversation: 8000, documents: 1500, coding: 1500, tools: 1500 });
  assert.deepEqual(packet.rights, { hosted: true, weights: true, feedback: false });
  assert.equal(packet.readyUnits, 0);
  const cases = lab.state.slices.data.packets[caseId];
  assert.equal(cases.behaviorUnits, 100);
  assert.deepEqual(cases.coverageBps, { conversation: 3000, documents: 1500, coding: 1500, tools: 1500 });
  assert.equal(lab.state.slices.data.operationalLogs[company], undefined);
  const start = { kind: 'start_training' as const, baseModelId: CONTENT.seedModel.id, packetId: conversationId };
  assert.equal(previewCommand(lab.state, start).accepted, false);
  const forged = structuredClone(lab.state);
  forged.slices.data.packets[conversationId].sourceIds = [`oplog-source:other:conversation`];
  assert.match(validateState(forged)[0]?.message ?? '', /exact owner, origin/);

  lab.queue({ kind: 'prepare_data', packetId: conversationId });
  lab.until(state => state.slices.data.packets[conversationId].prepared, 5, 'prepare operations logs');
  assert.equal(lab.state.slices.data.packets[conversationId].readyUnits, 120);
  lab.queue({ kind: 'allocate_compute', serving: 0, development: 4 * U, research: 0 });
  lab.step();
  const runId = 'training-' + lab.queue(start);
  lab.step();
  const run = lab.state.slices.models.trainingRuns[runId];
  assert.deepEqual(run.evidence.operationalLog, packet.operationalLog);
  assert.ok(run.plan?.corpus.sourceIds.includes(`oplog-source:${company}:conversation`));
  const forgedEvidence = structuredClone(lab.state);
  forgedEvidence.slices.models.trainingRuns[runId].evidence.operationalLog!.qualityUnits++;
  assert.match(validateState(forgedEvidence)[0]?.message ?? '', /training evidence changed its operational log lineage/i);
  const restored = deserializeState(serializeState(lab.state));
  assert.ok(restored.ok);
  assert.deepEqual(advanceWeek(restored.state), advanceWeek(lab.state));
});

test('investigated cases are pooled once per resolving week and capped at the bucket boundary', () => {
  const state = createPlayerOnlyState();
  const company = state.playerCompanyId, modelId = CONTENT.seedModel.id;
  const data = structuredClone(state.slices.data);
  data.operationalLogs[company] = { 'incident-cases': { units: 49_980, qualityUnits: 49_980 * 8000, lastWeek: 1 } };
  state.slices.fleet.incidents.investigated = {
    id: 'investigated', companyId: company, week: 1, type: 'over-refusal',
    source: { kind: 'product', productId: 'case-source', modelId },
    responseCostCents: 35_000, trustLossBps: 100, status: 'investigated', respondByWeek: 5,
    investigation: { commandId: 'open-investigation', startedWeek: 2, requiredStaff: U, completedStaff: U },
    compensation: null, resolvedWeek: 3, trustRecoveredBps: 30, caseUnits: 40,
    promptUntilWeek: 1, trustCharge: { week: 1, bps: 100, prompt: false },
  };
  const messages = resolveFleetData(data, state, 3);
  assert.equal(messages.length, 1);
  assert.deepEqual(data.operationalLogs[company]['incident-cases'], {
    units: 50_000, qualityUnits: 49_980 * 8000 + 20 * 8500, lastWeek: 3,
  });
  assert.deepEqual(resolveFleetData(data, state, 4), []);
  assert.equal(data.operationalLogs[company]['incident-cases']?.lastWeek, 3);
});
