import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { renderToStaticMarkup } from 'react-dom/server';
import { RESOURCE_SCALE as U } from '../src/contracts/types';
import { canonicalStateHash } from '../src/core/canonical';
import { getSiteMemory } from '../src/modules/site-memory';
import { deserializePortableSave } from '../src/persistence/portable-save';
import { SiteMemory } from '../src/ui/site-memory';
import { NaturalBusinessCampaign } from './fixtures/wave5-business';

const siteId = 'facility-wave8-scale-command-3';

function matureSite() {
  const file = join(process.cwd(), 'tests', 'fixtures', 'expansion13-alpha12-chip-foundry-queued.json');
  const result = deserializePortableSave(readFileSync(file, 'utf8'));
  assert.ok(result.ok, result.ok ? '' : result.error);
  return new NaturalBusinessCampaign(result.state, 'site-memory');
}

test('shows current memory by connected pool and never adds the free memory of different hardware', () => {
  const lab = matureSite();
  const before = canonicalStateHash(lab.state);
  const initial = getSiteMemory(lab.state, siteId);
  assert.ok(initial);
  assert.equal(initial.week, lab.week);
  assert.deepEqual(initial.rows.map(row => [row.totalMU, row.usedMU, row.freeMU]), [[112 * U, 9_440_000_000, 102_560_000_000]]);
  assert.equal(canonicalStateHash(lab.state), before);

  const rackId = 'rack-' + lab.queue({ kind: 'order_rack', hardwareId: 'general', location: siteId });
  lab.until(state => state.slices.compute.racks[rackId]?.status === 'inventory', 12, 'General rack delivery');
  assert.deepEqual(getSiteMemory(lab.state, siteId)?.rows.map(row => row.id), initial.rows.map(row => row.id));
  lab.queue({ kind: 'install_rack', rackId });
  lab.until(state => state.slices.compute.racks[rackId]?.status === 'installed', 10, 'General rack installation');

  const connected = getSiteMemory(lab.state, siteId);
  assert.ok(connected);
  assert.deepEqual(connected.rows.map(row => [row.id, row.totalMU]), [[`owned:${siteId}:general`, 16 * U], [`owned:${siteId}:training`, 112 * U]]);
  for (const row of connected.rows) {
    assert.ok(row.usedMU !== null && row.freeMU !== null);
    assert.equal(row.usedMU + row.freeMU, row.totalMU);
  }
  const free = connected.rows.map(row => row.freeMU ?? 0);
  assert.equal(connected.largestFreeMU, Math.max(...free));
  assert.ok(connected.largestFreeMU! < free.reduce((sum, value) => sum + value, 0));
  const html = renderToStaticMarkup(<SiteMemory game={lab.state} siteId={siteId} />);
  assert.match(html, /Most free in one pool/);
  assert.match(html, /Memory from separate pools cannot be combined/);
  assert.match(html, /General GPU .* Site 1/);
  assert.match(html, /Training GPU .* Site 1/);
  assert.match(html, /Total usable/);

  lab.queue({ kind: 'set_rack_parked', rackId, parked: true });
  lab.step();
  const parked = getSiteMemory(lab.state, siteId)?.rows.find(row => row.id === `owned:${siteId}:general`);
  assert.deepEqual([parked?.totalMU, parked?.usedMU, parked?.freeMU], [0, 0, 0]);
  assert.match(parked?.note ?? '', /racks in this pool are parked/);
});

test('an unfinished site clearly states why no GPU memory is available', () => {
  const lab = matureSite();
  const pending = 'facility-' + lab.queue({ kind: 'start_facility', region: 'europe' });
  lab.step();
  const view = getSiteMemory(lab.state, pending);
  assert.deepEqual(view, { rows: [], issue: 'This site is under construction.', week: null, largestFreeMU: null });
  const html = renderToStaticMarkup(<SiteMemory game={lab.state} siteId={pending} />);
  assert.match(html, /This site is under construction/);
  assert.doesNotMatch(html, /Most free in one pool/);
});
