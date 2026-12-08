import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { CONTENT } from '../src/content/catalog';
import { INCIDENT_RESPONSES, INCIDENT_RULES, INCIDENT_TYPES } from '../src/content/incidents';
import type { GameState } from '../src/contracts/types';
import { advanceWeek, previewCommand, submitCommand, validateState } from '../src/core/engine';
import { deserializeState, serializeState } from '../src/core/snapshot';
import { getPublicTrustOverview, incidentExposureActive, promptTrustCostBps, weeklyIncidentTrust } from '../src/modules/incidents';

function weekLater(state: GameState): GameState {
  const result = advanceWeek(state, CONTENT, undefined, { recover: false });
  assert.ok(result.accepted, result.reason?.message);
  return result.state;
}

test('a paid lab gets a seeded incident after grace and can investigate, compensate, or let it close', () => {
  const directory = typeof __dirname === 'string' ? __dirname : join(process.cwd(), 'tests');
  const old = deserializeState(readFileSync(join(directory, 'fixtures', 'wave26-published.json'), 'utf8'));
  assert.ok(old.ok, old.ok ? undefined : old.error);
  let state = old.state;
  const companyId = state.playerCompanyId, openingWeek = state.week;
  assert.ok(state.slices.markets.payingConsumers > 0);
  assert.equal(incidentExposureActive(state, companyId, openingWeek), false);
  assert.deepEqual(getPublicTrustOverview(state).incidents, []);
  for (let week = 1; week <= INCIDENT_RULES.graceWeeksAfterFirstRevenue; week++) {
    state = weekLater(state);
    assert.equal(incidentExposureActive(state, companyId, state.week), false);
    assert.deepEqual(getPublicTrustOverview(state).incidents, []);
  }
  assert.equal(getPublicTrustOverview(state).graceUntilWeek, openingWeek + INCIDENT_RULES.graceWeeksAfterFirstRevenue + 1);
  for (let week = 0; week < 24 && !getPublicTrustOverview(state).incidents.length; week++) state = weekLater(state);
  const overview = getPublicTrustOverview(state), incident = overview.incidents[0];
  assert.ok(incident && overview.leadingRisk && overview.expectedIncidentsMicro > 0);
  assert.equal(incident.status, 'open');
  assert.equal(incident.respondByWeek, state.week + INCIDENT_RULES.respondWeeks);
  // Since the prompt-response rule (owner decision 2026-12-08) a new incident's trust waits for a response.
  assert.equal(incident.trustCharge, null);
  assert.equal(overview.latestLossBps, weeklyIncidentTrust(overview.incidents, state.week).lossBps);
  const charge = state.slices.company.ledger.find(row => row.id === `${companyId}:incident-response:${incident.week}`);
  assert.equal(charge?.amountCents, overview.incidents.filter(row => row.week === incident.week).reduce((sum, row) => sum + row.responseCostCents, 0));
  assert.equal(state.slices.company.companies[companyId].finance.revenueWindow.at(-1)?.incidentCostCents, charge?.amountCents);

  const investigate = { kind: 'respond_to_incident' as const, incidentId: incident.id, response: 'investigate' as const };
  const compensate = { ...investigate, response: 'compensate' as const };
  const queuedInvestigation = submitCommand(state, investigate, CONTENT, 'tested-investigation');
  assert.ok(queuedInvestigation.accepted, queuedInvestigation.reason?.message);
  assert.equal(previewCommand(queuedInvestigation.state, compensate).reason?.code, 'ALREADY_ACTIVE');
  let investigated = weekLater(queuedInvestigation.state);
  assert.equal(investigated.slices.fleet.incidents[incident.id].status, 'investigating');
  assert.ok(investigated.slices.fleet.incidents[incident.id].investigation!.completedStaff <= INCIDENT_RESPONSES.investigate.maxStaffPerWeek);
  for (let week = 0; week < 10 && investigated.slices.fleet.incidents[incident.id].status === 'investigating'; week++) investigated = weekLater(investigated);
  const result = investigated.slices.fleet.incidents[incident.id];
  assert.equal(result.status, 'investigated');
  assert.ok(result.resolvedWeek! > result.investigation!.startedWeek);
  // Answered at once: the smaller prompt charge replaces the late recovery.
  assert.equal(result.trustCharge?.prompt, true);
  assert.equal(result.trustCharge?.bps, promptTrustCostBps(incident, 'investigate'));
  assert.equal(result.trustRecoveredBps, 0);
  assert.equal(result.caseUnits, INCIDENT_TYPES[incident.type].caseUnits);
  assert.deepEqual(investigated.slices.data.operationalLogs[companyId]['incident-cases'], {
    units: result.caseUnits, qualityUnits: result.caseUnits * 8500, lastWeek: result.resolvedWeek,
  });
  const reloaded = deserializeState(serializeState(investigated));
  assert.ok(reloaded.ok, reloaded.ok ? undefined : reloaded.error);
  assert.deepEqual(reloaded.state.slices.fleet.incidents, investigated.slices.fleet.incidents);

  assert.equal(previewCommand(state, compensate).upfrontCostCents, 2 * incident.responseCostCents);
  const queuedCompensation = submitCommand(state, compensate, CONTENT, 'tested-compensation');
  assert.ok(queuedCompensation.accepted, queuedCompensation.reason?.message);
  const compensated = weekLater(queuedCompensation.state), paid = compensated.slices.fleet.incidents[incident.id];
  assert.equal(paid.status, 'compensated');
  assert.equal(paid.trustCharge?.bps, promptTrustCostBps(incident, 'compensate'));
  assert.equal(paid.trustRecoveredBps, 0);
  assert.equal(paid.caseUnits, 0);
  assert.equal(compensated.slices.company.ledger.find(row => row.id === 'compensation:tested-compensation')?.amountCents, 2 * incident.responseCostCents);
  assert.deepEqual(validateState(compensated), []);

  let ignored = state;
  let chargedExplanation = '';
  while (ignored.week <= incident.respondByWeek) {
    ignored = weekLater(ignored);
    if (ignored.week === incident.promptUntilWeek + 1) chargedExplanation = ignored.slices.markets.lastExplanation;
  }
  const closed = ignored.slices.fleet.incidents[incident.id];
  assert.equal(closed.status, 'closed');
  assert.equal(closed.resolvedWeek, incident.respondByWeek + 1);
  assert.equal(closed.trustRecoveredBps, 0);
  assert.deepEqual(closed.trustCharge, { week: incident.promptUntilWeek + 1, bps: incident.trustLossBps, prompt: false });
  assert.match(chargedExplanation, /trust points/);
  assert.equal(previewCommand(ignored, investigate).reason?.code, 'NOT_READY');
});
