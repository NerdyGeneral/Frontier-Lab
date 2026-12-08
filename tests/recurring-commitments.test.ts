import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { advanceWeek } from '../src/core/engine';
import { getKnownWeeklyBaseCost } from '../src/core/selectors';
import { deserializeState } from '../src/core/snapshot';
import { getRecurringCommitments } from '../src/modules/recurring-commitments';

// Usage-driven charges that a company controls week to week: they are not commitments.
const VARIABLE_SOURCES = new Set(['owned-gpu-work', 'public-incidents']);
const variable = (id: string, sourceId: string) => VARIABLE_SOURCES.has(sourceId) || id.includes(':world-defence:') || id.includes(':owned-variable:');

test('the known weekly base cost matches the recurring expenses a late-game lab actually pays', () => {
  const directory = typeof __dirname === 'string' ? join(__dirname, 'fixtures') : join(process.cwd(), 'tests', 'fixtures');
  const imported = deserializeState(readFileSync(join(directory, 'act-iii-complete.json'), 'utf8'));
  assert.ok(imported.ok, imported.ok ? undefined : imported.error);
  let state = imported.state;
  const owner = state.playerCompanyId;
  const commitments = getRecurringCommitments(state, owner);
  // This lab runs a fab on contracted electricity, so the old base cost (wages, rent, overhead) missed both.
  assert.ok(commitments.fabUpkeepCents > 0);
  for (let week = 0; week < 3; week++) {
    const known = getKnownWeeklyBaseCost(state, undefined, { companyId: owner, commands: [] });
    const advanced = advanceWeek(state);
    assert.ok(advanced.accepted, advanced.reason?.message);
    state = advanced.state;
    const paid = state.slices.company.ledger.filter(fact => fact.companyId === owner && fact.week === state.week && fact.kind === 'expense');
    const recurring = paid.filter(fact => !variable(fact.id, fact.sourceId)).reduce((sum, fact) => sum + fact.amountCents, 0);
    assert.ok(paid.some(fact => fact.id.includes(':fab-upkeep:')) && paid.some(fact => fact.id.includes(':energy:')));
    assert.equal(known, recurring, `week ${state.week}`);
  }
});
