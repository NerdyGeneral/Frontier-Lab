import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { gunzipSync } from 'node:zlib';
import { CONTENT } from '../src/content/catalog';
import type { GameState } from '../src/contracts/types';
import { advanceWeek, validateState } from '../src/core/engine';
import { emptyIndustrySlice } from '../src/modules/industry-state';
import { createInitialWorld } from '../src/modules/world-state';
import { deserializePortableSave, serializePortableSave } from '../src/persistence/portable-save';
import { alpha16Company, alpha16Compute, alpha16Fleet, alpha16Models, alpha16Products } from './fixtures/alpha16-fields';

const orders = [
  ['trial', 'command-4189', 'start_technology_trial'],
  ['patent-licence', 'command-3178', 'license_patent_to_rival'],
  ['chip-foundry', 'command-3396', 'order_chip_batch'],
  ['chip-install', 'command-3428', 'install_rack'],
] as const;

for (const [feature, commandId, kind] of orders) test(`alpha.13 carries the queued alpha.12 ${feature} and its original accounting through settlement`, () => {
  const text = readFileSync(join(__dirname, 'fixtures', `expansion13-alpha12-${feature}-queued.json`), 'utf8');
  const envelope = JSON.parse(text);
  const original = JSON.parse(gunzipSync(Buffer.from(envelope.snapshot.payload, 'base64')).toString('utf8')).state as GameState;
  assert.equal(original.contentVersion, '1.0.0-alpha.12');
  assert.equal(original.queuedCommands.find(row => row.id === commandId)?.payload.kind, kind);
  const loaded = deserializePortableSave(text);
  assert.ok(loaded.ok, loaded.ok ? undefined : loaded.error);
  assert.deepEqual(loaded.state, {
    ...original,
    buildVersion: CONTENT.buildVersion,
    contentVersion: CONTENT.version,
    slices: {
      ...original.slices,
      models: alpha16Models({ ...original.slices.models, sandboxRuns: {} }),
      company: alpha16Company(original.slices.company),
      fleet: alpha16Fleet(original.slices.fleet),
      products: alpha16Products(original.slices.products),
      compute: alpha16Compute(original.slices.compute),
      industry: emptyIndustrySlice(original.seed, original.week),
      world: createInitialWorld(original.playerCompanyId, Object.keys(original.slices.company.companies)),
    },
  });
  assert.deepEqual(loaded.workspace, envelope.workspace);
  assert.ok(loaded.workspace);
  const tick = advanceWeek(loaded.state, CONTENT, undefined, { recover: false });
  assert.ok(tick.accepted, tick.reason?.message);
  const receipt = tick.state.commandReceipts[commandId];
  // Since alpha.16 a rival only takes a licence for a technology it is researching. This queued
  // alpha.12 licence is for one the rival already knows, so it settles as a refusal and costs nothing.
  if (feature === 'patent-licence') {
    assert.equal(receipt.status, 'rejected');
    assert.match(receipt.reason?.message ?? '', /already knows this technology/);
  } else assert.equal(receipt.status, 'accepted', receipt.reason?.message);
  assert.equal(receipt.week, original.week + 1);
  assert.deepEqual(validateState(tick.state), []);
  const saved = deserializePortableSave(serializePortableSave(tick.state, loaded.workspace, CONTENT));
  assert.ok(saved.ok, saved.ok ? undefined : saved.error);
  assert.deepEqual(saved.state, tick.state);
});
