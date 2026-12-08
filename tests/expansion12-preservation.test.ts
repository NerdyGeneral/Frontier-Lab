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

const cases = [
  { feature: 'fleet', commandId: 'command-3098', kind: 'set_slot_paused' },
  { feature: 'loan', commandId: 'command-3231', kind: 'repay_term_loan' },
  { feature: 'incident', commandId: 'command-3226', kind: 'respond_to_incident' },
] as const;

for (const scenario of cases) test(`the alpha.11 ${scenario.feature} save keeps its paid history and pending order`, () => {
  // Exported by released alpha.11 from an ordinary browser session after approving the command.
  const text = readFileSync(join(__dirname, 'fixtures', `expansion12-alpha11-${scenario.feature}-queued.json`), 'utf8');
  const envelope = JSON.parse(text);
  const original = JSON.parse(gunzipSync(Buffer.from(envelope.snapshot.payload, 'base64')).toString('utf8')).state as GameState;
  assert.equal(original.contentVersion, '1.0.0-alpha.11');
  assert.equal(original.buildVersion, '1.0.0-alpha.11');
  assert.equal(original.queuedCommands.find(command => command.id === scenario.commandId)?.payload.kind, scenario.kind);

  const loaded = deserializePortableSave(text);
  assert.ok(loaded.ok, loaded.ok ? undefined : loaded.error);
  assert.equal(loaded.migratedFrom, original.contentVersion);
  assert.deepEqual(loaded.state, {
    ...original,
    contentVersion: CONTENT.version,
    buildVersion: CONTENT.buildVersion,
    slices: {
      ...original.slices,
      models: alpha16Models({ ...original.slices.models, sandboxRuns: {} }),
      company: alpha16Company(original.slices.company),
      compute: alpha16Compute(original.slices.compute),
      fleet: alpha16Fleet(original.slices.fleet),
      products: alpha16Products(original.slices.products),
      industry: emptyIndustrySlice(original.seed, original.week),
      world: createInitialWorld(original.playerCompanyId, Object.keys(original.slices.company.companies)),
      research: { ...original.slices.research, technologyTrials: {}, patents: {}, patentLicences: {} },
    },
  });
  assert.ok(loaded.workspace);
  assert.deepEqual(loaded.workspace, envelope.workspace);
  assert.deepEqual(validateState(loaded.state), []);

  const tick = advanceWeek(loaded.state, CONTENT, undefined, { recover: false });
  assert.ok(tick.accepted, tick.reason?.message);
  const receipt = tick.state.commandReceipts[scenario.commandId];
  assert.equal(receipt?.status, 'accepted', receipt?.reason?.message);
  assert.equal(receipt?.week, original.week + 1);
  const reloaded = deserializePortableSave(serializePortableSave(tick.state, loaded.workspace, CONTENT));
  assert.ok(reloaded.ok, reloaded.ok ? undefined : reloaded.error);
  assert.deepEqual(reloaded.state, tick.state);
  assert.deepEqual(advanceWeek(reloaded.state), advanceWeek(tick.state));
});
