import assert from 'node:assert/strict';
import test from 'node:test';
import { CONTENT } from '../src/content/catalog';
import { ERA_TECHNOLOGIES, FOUNDATION_RESEARCH_LANES, researchEraOf, technologyOf } from '../src/content/research-eras';
import { validateContent } from '../src/content/validate';
import { getResearchView } from '../src/modules/research';
import { createPlayerOnlyState } from './fixtures/player-only';

test('the era catalog preserves every Foundations discovery and ports only the authored playable technologies', () => {
  const foundationIds = CONTENT.research.filter(row => researchEraOf(row) === 1).map(row => row.id).sort();
  assert.equal(foundationIds.filter(id => id !== 'G3' && id !== 'G4').length, 87);
  assert.deepEqual(foundationIds.filter(id => id === 'G3' || id === 'G4'), ['G3', 'G4']);
  assert.deepEqual(Object.values(FOUNDATION_RESEARCH_LANES).flat().sort(), foundationIds);
  assert.deepEqual([2, 3, 4, 5, 6, 7].map(era => ERA_TECHNOLOGIES.filter(row => row.era === era).length), [34, 35, 34, 34, 36, 35]);
  assert.ok(ERA_TECHNOLOGIES.every(row => row.implemented && row.effects.length > 0));
  assert.deepEqual([2, 3, 4, 5, 6, 7].map(era => ERA_TECHNOLOGIES.filter(row => row.era === era && row.trial).length), [17, 17, 20, 20, 22, 21]);
  assert.equal(technologyOf('arch2'), undefined);
  assert.ok(technologyOf('arch3')?.requires.includes('T2'));
  assert.ok(technologyOf('frontier2')?.requires.includes('T2'));
  assert.ok(technologyOf('trial-arch2')?.requires.includes('T2'));
  assert.deepEqual(validateContent(CONTENT), []);

  const state = createPlayerOnlyState();
  const view = getResearchView(state, state.playerCompanyId);
  assert.equal(view.find(row => row.id === 'energy2')?.status, 'locked');
  assert.ok(view.every(row => (row.status as string) !== 'planned'));
  assert.equal(view.find(row => row.id === 'verify2')?.status, 'locked');
  assert.ok(view.find(row => row.id === 'arch3')?.missingPrerequisites.some(reason => reason.includes('Open era 3')));
});

test('the catalog rejects invalid era dependencies, unbounded terms and malformed effects', () => {
  const changed = structuredClone(CONTENT);
  const row = changed.research.find(item => item.id === 'reason3')!;
  Object.assign(row, { requires: ['A9'], workCUw: 0, effects: [{ kind: 'design-modifier', evidenceBps: 1501 }] });
  const errors = validateContent(changed);
  assert.ok(errors.some(message => /reason3.*does not reach the gate/.test(message)));
  assert.ok(errors.some(message => /reason3.*compute is outside authored bounds/.test(message)));
  assert.ok(errors.some(message => /reason3.*effects are invalid/.test(message)));
});
