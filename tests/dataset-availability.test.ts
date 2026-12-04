import assert from 'node:assert/strict';
import test from 'node:test';
import { CONTENT } from '../src/content/catalog';
import type { CommandPayload } from '../src/contracts/types';
import { createInitialState, previewCommand, submitCommand } from '../src/core/engine';
import { getBusinessView, retrievalEvidence } from '../src/modules/business';
import { syntheticSourceReason } from '../src/modules/synthetic-evidence';

test('archived inputs are refused across new dataset and training uses, with historical retrieval preserved', () => {
  const state = createInitialState(), owner = state.playerCompanyId, packetId = CONTENT.starterData.id;
  const packet = state.slices.data.packets[packetId];
  packet.prepared = true;
  packet.readyUnits = packet.rawUnits;
  const retrieval = retrievalEvidence(state, packetId, owner);
  assert.ok(retrieval);
  packet.archived = true;
  assert.deepEqual(retrievalEvidence(state, packetId, owner), retrieval);
  assert.equal(getBusinessView(state, CONTENT).packets.some(item => item.id === packetId), false);
  assert.match(syntheticSourceReason(state, owner, packetId) ?? '', /Restore the dataset/);

  const main = 'another-ready-packet';
  const training = { kind: 'start_training', baseModelId: CONTENT.seedModel.id, packetId: main } as const;
  const commands: CommandPayload[] = [
    { kind: 'prepare_data', packetId }, { kind: 'curate_data', packetId }, { kind: 'deduplicate_data', packetId },
    { ...training, packetId }, { ...training, packetIds: [main, packetId] },
    { ...training, replay: { domain: 'documents', shareBps: 2500, packetIds: [packetId] } },
    { ...training, curriculum: { shareBps: 5000, tracks: [{ domain: 'documents', packetIds: [main] }, { domain: 'coding', packetIds: [packetId] }] } },
  ];
  for (const command of commands) {
    const refusal = previewCommand(state, command);
    assert.equal(refusal.reason?.code, 'NOT_READY');
    assert.match(refusal.reason?.message ?? '', /Restore the dataset/);
  }
});

test('archive queues exactly one zero-cost update for an owned dataset', () => {
  const state = createInitialState(), packetId = CONTENT.starterData.id;
  const archive = { kind: 'set_dataset_archived', packetId, archived: true } as const;
  const accepted = submitCommand(state, archive);
  assert.ok(accepted.accepted, accepted.reason?.message);
  assert.equal(accepted.state.queuedCommands[0].reservedCents, 0);
  assert.equal(previewCommand(accepted.state, { ...archive, archived: false }).reason?.code, 'ALREADY_ACTIVE');
  const foreign = Object.values(state.slices.data.packets).find(packet => packet.companyId !== state.playerCompanyId);
  assert.ok(foreign);
  assert.equal(previewCommand(state, { ...archive, packetId: foreign.id }).reason?.code, 'NOT_READY');
});
