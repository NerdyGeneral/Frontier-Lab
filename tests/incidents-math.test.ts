import assert from 'node:assert/strict';
import test from 'node:test';
import { CONTENT } from '../src/content/catalog';
import { EXCHANGE_INCIDENT_TYPE_IDS } from '../src/content/incidents';
import type { WeeklyUsage } from '../src/contracts/types';
import { drawOnce } from '../src/core/random';
import { drawnIncidentCount, incidentRateMicro, lowTrustChurnBps, nextPublicTrustBps, productIncidentRates, supportIncidentRates } from '../src/modules/incidents';
import { slotMonitorCoverage, slotSupportReliefBps } from '../src/modules/slot-math';

const usage: WeeklyUsage = {
  productId: 'math-offer', week: 1, paidAccounts: 1000, trialAccounts: 0,
  requestedWork: 0, executedWork: 0, paidRequestedWork: 0, paidExecutedWork: 0, trialRequestedWork: 0, trialExecutedWork: 0,
  exchanges: 100_000, fulfillmentBps: 9900, errorBps: 1000, behavior: { confidentErrorBps: 1000, falseRefusalBps: 700 },
  trialCompletedIds: [], grossBillCents: 0, creditsCents: 0, billedCents: 0,
};
const evaluated = { ...CONTENT.seedModel, reliabilityBps: 8800, behavior: usage.behavior };

test('expected incidents use measured behavior, traffic, product sensitivity, and funded monitoring', () => {
  const expected = productIncidentRates(evaluated, usage, 'basic-chat');
  assert.deepEqual(Object.values(expected), [50000, 60000, 40000, 10000]);
  const { coverageBps, reductionBps } = slotMonitorCoverage(100000, 100000, 15141);
  assert.deepEqual([coverageBps, reductionBps], [10000, 5299]);
  const monitored = productIncidentRates(evaluated, usage, 'basic-chat', reductionBps);
  assert.equal(Object.values(monitored).reduce((sum, row) => sum + row, 0), 75216);
  assert.equal(productIncidentRates(evaluated, usage, 'developer-api')['confident-error'], 69000);
  assert.equal(productIncidentRates(evaluated, { ...usage, exchanges: 0, fulfillmentBps: 7000 }, 'basic-chat')['service-failure'], 500000);
  assert.equal(incidentRateMicro('confident-error', 500, 100000, 10000), 10000);
  assert.equal(incidentRateMicro('unsafe-answer', 200, 100000, 10000), 0);
  assert.deepEqual(Object.values(supportIncidentRates(evaluated, 5000, 2500)), [32000, 38400, 25600, 6400]);
});

test('week-keyed fractional draws, caps, and payments to trust terms are stable', () => {
  assert.equal(drawnIncidentCount(60000, 0.031), 1);
  assert.equal(drawnIncidentCount(60000, 0.060), 0);
  assert.equal(drawnIncidentCount(1_030_000, 0.029), 2);
  assert.equal(drawnIncidentCount(9_030_000, 0), 3);
  const rates = productIncidentRates(evaluated, usage, 'basic-chat');
  const observation = () => Array.from({ length: 52 }, (_, week) => EXCHANGE_INCIDENT_TYPE_IDS.map(type =>
    drawnIncidentCount(rates[type], drawOnce('tested-exposure', `fleet:incident:company:${type}:${week}`))));
  assert.deepEqual(observation(), observation());
  assert.ok(observation().flat().some(count => count > 0));
  assert.equal(lowTrustChurnBps(3000), 60);
  assert.equal(lowTrustChurnBps(0), 240);
  assert.equal(lowTrustChurnBps(4000), 0);
  assert.equal(slotSupportReliefBps(1000, 1000), 2000);
  assert.equal(nextPublicTrustBps(5600, 25, { count: 2, unanswered: 2, lossBps: 170, recoveryBps: 0 }), 5430);
  // A prompt response's smaller charge keeps the week's gain (owner decision 2026-12-08).
  assert.equal(nextPublicTrustBps(5600, 25, { count: 2, unanswered: 0, lossBps: 70, recoveryBps: 0 }), 5555);
  assert.equal(nextPublicTrustBps(5430, 25, { count: 0, unanswered: 0, lossBps: 0, recoveryBps: 36 }), 5491);
  assert.equal(nextPublicTrustBps(50, -25, { count: 1, unanswered: 1, lossBps: 120, recoveryBps: 20 }), 0);
});
