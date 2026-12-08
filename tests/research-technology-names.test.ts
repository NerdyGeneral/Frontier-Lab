import assert from 'node:assert/strict';
import test from 'node:test';
import { CONTENT } from '../src/content/catalog';
import { ERA_TECHNOLOGIES } from '../src/content/research-eras';
import type { TechnologyDefinition } from '../src/contracts/research-eras';

/* Owner decision 2026-12-08 (docs/expansion/DECISIONS.md): a technology is named for what it does today.
 * Space, orbital, planetary-network and megaproject names are reserved for the systems they describe
 * (docs/expansion/release-1.7/RESERVED_NAMES.md). */
const RESERVED = /\b(orbit|orbital|space|planetary|interplanetary|continental|megaprojects?|off-world|stellar)\b/i;

/** Effects that only adjust an existing system. A row made only of these cannot carry a reserved name. */
function onlyAdjustsExistingSystems(technology: TechnologyDefinition): boolean {
  return technology.effects.every(effect => effect.kind === 'operations' || effect.kind === 'research-throughput'
    || effect.kind === 'design-modifier' || effect.kind === 'system-metric' || effect.kind === 'report-bonus'
    // A data effect that unlocks a named dataset is named after that dataset.
    || (effect.kind === 'data' && !effect.catalogIds?.length));
}

test('every discovery and technology has its own name', () => {
  const seen = new Map<string, string>();
  for (const row of CONTENT.research) {
    const key = row.name.trim().toLocaleLowerCase('en');
    assert.ok(row.name.trim(), row.id + ' needs a name');
    assert.equal(seen.get(key), undefined, row.id + ' shares the name "' + row.name + '" with ' + seen.get(key));
    seen.set(key, row.id);
  }
  assert.ok(ERA_TECHNOLOGIES.every(row => seen.get(row.name.trim().toLocaleLowerCase('en')) === row.id));
});

test('technologies that only adjust existing systems do not use names reserved for future systems', () => {
  const adjusting = ERA_TECHNOLOGIES.filter(onlyAdjustsExistingSystems);
  assert.ok(adjusting.some(row => row.id === 'pc-orbit6') && adjusting.some(row => row.id === 'pc-mega-grid6'));
  for (const row of adjusting) {
    assert.doesNotMatch(row.name, RESERVED, row.id + ' is named for a system that does not exist yet');
    assert.doesNotMatch(row.description, RESERVED, row.id + ' describes a system that does not exist yet');
  }
});
