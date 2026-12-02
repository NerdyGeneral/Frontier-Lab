import test from 'node:test';
import assert from 'node:assert/strict';
import { RESOURCE_SCALE as U } from '../src/contracts/types';
import { bindingLimitMessage } from '../src/modules/compute-pools';

test('the tightest of staff, power and cooling coverage is the bottleneck a pool names', () => {
  const full = U, staff = 'Infrastructure staff coverage limits this pool to 4 CU.';
  const power = 'The site power envelope limits active capacity. Park equipment or use another site.';
  const cooling = 'The site cooling envelope limits active capacity. Park equipment or use another site.';
  assert.equal(bindingLimitMessage(full, full, full, 4 * U), '');
  assert.equal(bindingLimitMessage(U / 2, full, full, 4 * U), staff);
  // Staff is short, but power is shorter: power is what binds, so power is named.
  assert.equal(bindingLimitMessage(9 * U / 10, U / 2, full, 4 * U), power);
  assert.equal(bindingLimitMessage(9 * U / 10, 8 * U / 10, 7 * U / 10, 4 * U), cooling);
  assert.equal(bindingLimitMessage(full, 6 * U / 10, 3 * U / 10, 4 * U), cooling);
  assert.equal(bindingLimitMessage(U / 4, U / 2, 3 * U / 10, 4 * U), staff);
  // Ties name staff before power and power before cooling.
  assert.equal(bindingLimitMessage(U / 2, U / 2, U / 2, 4 * U), staff);
  assert.equal(bindingLimitMessage(full, U / 2, U / 2, 4 * U), power);
});
