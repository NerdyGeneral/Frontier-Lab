import assert from 'node:assert/strict';
import test from 'node:test';
import { CONTENT } from '../src/content/catalog';
import { WORLD_REGIONS } from '../src/content/industry/world-regions';
import { commodityDefinition, SUPPLY_TYPES } from '../src/content/supply/commodities';
import { freightLane, FREIGHT_LANES } from '../src/content/supply/freight';
import { validateSupplyContent } from '../src/content/supply/validate';

test('both commodities and all 28 bidirectional freight lanes use the shared world regions', () => {
  assert.deepEqual(SUPPLY_TYPES.map(commodity => commodity.id), ['kits', 'substrate']);
  assert.equal(commodityDefinition('kits').basePriceCents, 45_000);
  assert.equal(commodityDefinition('substrate').marketCapacityUnits, 20_000);
  assert.equal(FREIGHT_LANES.length, 28);
  for (const [index, a] of WORLD_REGIONS.entries()) {
    assert.equal(freightLane(a.id, a.id), undefined);
    for (const b of WORLD_REGIONS.slice(index + 1)) {
      const lane = freightLane(a.id, b.id);
      assert.ok(lane);
      assert.equal(freightLane(b.id, a.id), lane);
    }
  }
  assert.equal(freightLane('europe', 'africa')?.transitWeeks, 1);
  assert.equal(freightLane('north-america', 'east-asia')?.transitWeeks, 3);
  const ids = new Set(CONTENT.research.map(item => item.id));
  assert.deepEqual(validateSupplyContent(ids), []);
  ids.delete('FRT1');
  assert.deepEqual(validateSupplyContent(ids), ['supply.research: missing discovery FRT1']);
});
