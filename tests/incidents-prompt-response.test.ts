import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { CONTENT } from '../src/content/catalog';
import { INCIDENT_RESPONSES, INCIDENT_RULES } from '../src/content/incidents';
import type { IncidentRecord } from '../src/contracts/fleet';
import type { CommandPayload, GameState } from '../src/contracts/types';
import { advanceWeek, previewCommand, submitCommand, validateState } from '../src/core/engine';
import { backfillIncidentTrustCharges } from '../src/core/migrations-alpha16-incidents';
import { deserializeState, serializeState } from '../src/core/snapshot';
import { deserializePortableSave } from '../src/persistence/portable-save';
import { lateTrustRecoveryBps, promptResponseOpen, promptTrustCostBps, weeklyIncidentTrust } from '../src/modules/incidents';

// Owner decision 2026-12-08: a well-handled incident (answered inside the prompt window) costs less trust
// and keeps the week's trust gain; an ignored incident keeps its full cost and the lost gain.

const directory = typeof __dirname === 'string' ? __dirname : join(process.cwd(), 'tests');
const fixture = (name: string) => readFileSync(join(directory, 'fixtures', name), 'utf8');

function weekLater(state: GameState, actions: CommandPayload[] = []): GameState {
  for (const [index, action] of actions.entries()) {
    const queued = submitCommand(state, action, CONTENT, `prompt-test-${state.week}-${index}`);
    assert.ok(queued.accepted, queued.reason?.message);
    state = queued.state;
  }
  const result = advanceWeek(state, CONTENT, undefined, { recover: false });
  assert.ok(result.accepted, result.reason?.message);
  return result.state;
}
const trust = (state: GameState, companyId = state.playerCompanyId) => state.slices.markets.companyTrustBps[companyId] ?? 5000;
const respond = (incident: IncidentRecord, response: 'investigate' | 'compensate'): CommandPayload =>
  ({ kind: 'respond_to_incident', incidentId: incident.id, response });

let opened: { state: GameState; incident: IncidentRecord } | undefined;
/** A played lab in the week its first incident becomes public (only that incident is new this week). */
function firstIncident() {
  if (opened) return opened;
  const saved = deserializeState(fixture('wave26-published.json'));
  assert.ok(saved.ok, saved.ok ? undefined : saved.error);
  let state = saved.state;
  const mine = (row: IncidentRecord) => row.companyId === state.playerCompanyId;
  for (let week = 0; week < 40 && !Object.values(state.slices.fleet.incidents).some(mine); week++) state = weekLater(state);
  const incidents = Object.values(state.slices.fleet.incidents).filter(mine);
  assert.ok(incidents.length > 0, 'the lab drew an incident');
  const incident = incidents.sort((a, b) => b.trustLossBps - a.trustLossBps || a.id.localeCompare(b.id))[0];
  opened = { state, incident };
  return opened;
}

test('a new incident waits for a response: no trust is charged and no gain is lost in its own week', () => {
  const { state, incident } = firstIncident();
  assert.equal(incident.week, state.week);
  assert.equal(incident.trustCharge, null);
  assert.equal(incident.promptUntilWeek, incident.week + INCIDENT_RULES.promptResponseWeeks);
  assert.ok(incident.promptUntilWeek <= incident.respondByWeek);
  const change = weeklyIncidentTrust(Object.values(state.slices.fleet.incidents).filter(row => row.companyId === state.playerCompanyId), state.week);
  assert.deepEqual([change.count, change.unanswered, change.lossBps], [0, 0, 0]);
  assert.ok(promptResponseOpen(incident, state.week + 1), 'a response chosen at the stop where the incident appears is prompt');
  assert.match(previewCommand(state, respond(incident, 'compensate')).summary ?? '', /Prompt response: costs .* instead of .*trust gain is kept/);
  assert.deepEqual(validateState(state), []);
});

test('prompt compensation charges the smaller share once, keeps the gain, and costs less than ignoring', () => {
  const { state, incident } = firstIncident();
  const answered = weekLater(state, [respond(incident, 'compensate')]);
  const ignored = weekLater(state);
  const paid = answered.slices.fleet.incidents[incident.id];
  const share = promptTrustCostBps(incident, 'compensate');
  assert.ok(share > 0 && share < incident.trustLossBps);
  assert.equal(paid.status, 'compensated');
  assert.deepEqual(paid.trustCharge, { week: answered.week, bps: share, prompt: true });
  assert.equal(paid.trustRecoveredBps, 0, 'the prompt saving replaces the late recovery');
  assert.equal(paid.compensation!.costCents, previewCommand(state, respond(incident, 'compensate')).upfrontCostCents);
  // The ignored branch is not charged yet; both branches earn the same pacing, so the only difference is the charge.
  assert.equal(ignored.slices.fleet.incidents[incident.id].trustCharge, null);
  // (Trust is clamped to 0..10000, so near the ceiling the prompt branch can sit closer.)
  assert.ok(trust(answered) < trust(ignored) && trust(answered) >= trust(ignored) - share);
  const mine = Object.values(answered.slices.fleet.incidents).filter(row => row.companyId === answered.playerCompanyId);
  assert.equal(weeklyIncidentTrust(mine, answered.week).unanswered, 0);
  assert.deepEqual(validateState(answered), []);
  const reloaded = deserializeState(serializeState(answered));
  assert.ok(reloaded.ok, reloaded.ok ? undefined : reloaded.error);
  assert.deepEqual(reloaded.state.slices.fleet.incidents[incident.id], paid);
});

test('a prompt investigation charges its share when it starts and restores nothing extra when it completes', () => {
  const { state, incident } = firstIncident();
  let investigated = weekLater(state, [respond(incident, 'investigate')]);
  const started = investigated.slices.fleet.incidents[incident.id];
  assert.equal(started.status, 'investigating');
  assert.deepEqual(started.trustCharge, { week: investigated.week, bps: promptTrustCostBps(incident, 'investigate'), prompt: true });
  for (let week = 0; week < 10 && investigated.slices.fleet.incidents[incident.id].status === 'investigating'; week++) investigated = weekLater(investigated);
  const done = investigated.slices.fleet.incidents[incident.id];
  assert.equal(done.status, 'investigated');
  assert.equal(done.trustRecoveredBps, 0);
  assert.ok(done.caseUnits > 0);
  assert.deepEqual(done.trustCharge, started.trustCharge);
  assert.deepEqual(validateState(investigated), []);
});

test('an ignored incident is charged in full the week after its prompt window, losing that week\'s gain; a late answer restores part', () => {
  const { state, incident } = firstIncident();
  let ignored = state;
  while (ignored.week < incident.promptUntilWeek) ignored = weekLater(ignored);
  assert.equal(ignored.slices.fleet.incidents[incident.id].trustCharge, null);
  assert.equal(promptResponseOpen(ignored.slices.fleet.incidents[incident.id], ignored.week + 1), false);
  assert.match(previewCommand(ignored, respond(incident, 'compensate')).summary ?? '', /Late response/);
  const before = trust(ignored);
  const charged = weekLater(ignored);
  const record = charged.slices.fleet.incidents[incident.id];
  assert.deepEqual(record.trustCharge, { week: charged.week, bps: incident.trustLossBps, prompt: false });
  const change = weeklyIncidentTrust(Object.values(charged.slices.fleet.incidents).filter(row => row.companyId === charged.playerCompanyId), charged.week);
  assert.ok(change.unanswered >= 1 && change.lossBps >= incident.trustLossBps);
  // The gain is blocked: trust can only fall by the week's charge (less any recovery).
  assert.ok(trust(charged) <= Math.max(0, before + change.recoveryBps - change.lossBps));

  // A late response inside the full response window restores the late share on the full charge.
  const late = weekLater(charged, [respond(incident, 'compensate')]);
  const paid = late.slices.fleet.incidents[incident.id];
  assert.equal(paid.status, 'compensated');
  assert.deepEqual(paid.trustCharge, record.trustCharge);
  assert.equal(paid.trustRecoveredBps, lateTrustRecoveryBps(incident, 'compensate'));
  assert.ok(incident.trustLossBps - paid.trustRecoveredBps > promptTrustCostBps(incident, 'compensate'), 'late still costs more than prompt');
  assert.deepEqual(validateState(late), []);

  let closed = charged;
  while (closed.week <= incident.respondByWeek) closed = weekLater(closed);
  assert.equal(closed.slices.fleet.incidents[incident.id].status, 'closed');
  assert.deepEqual(closed.slices.fleet.incidents[incident.id].trustCharge, record.trustCharge, 'charged once, never again');
});

test('rivals answer through the same command and get the same prompt charge', () => {
  let { state } = firstIncident();
  const rivalPrompt = () => Object.values(state.slices.fleet.incidents).find(row => row.companyId !== state.playerCompanyId && row.trustCharge?.prompt);
  for (let week = 0; week < 80 && !rivalPrompt(); week++) state = weekLater(state);
  const incident = rivalPrompt();
  assert.ok(incident, 'a rival answered an incident promptly');
  const response = incident.compensation ? 'compensate' : 'investigate';
  const commandId = incident.compensation?.commandId ?? incident.investigation!.commandId;
  assert.equal(state.commandReceipts[commandId]?.status, 'accepted');
  assert.equal(incident.trustCharge!.bps, promptTrustCostBps(incident, response));
  assert.ok(incident.trustCharge!.week <= incident.promptUntilWeek);
});

test('incidents in an old save keep the old rule: charged in their own week, any response is late', () => {
  const loaded = deserializePortableSave(fixture('expansion12-alpha11-incident-queued.json'), CONTENT);
  assert.ok(loaded.ok, loaded.ok ? '' : loaded.error);
  let state = loaded.state;
  const incidents = Object.values(state.slices.fleet.incidents);
  assert.ok(incidents.length > 0);
  for (const row of incidents) {
    assert.equal(row.promptUntilWeek, row.week);
    assert.deepEqual(row.trustCharge, { week: row.week, bps: row.trustLossBps, prompt: false });
  }
  const queued = state.queuedCommands.find(command => command.payload.kind === 'respond_to_incident')!;
  assert.ok(queued.payload.kind === 'respond_to_incident');
  const target = queued.payload.incidentId;
  const current = incidents.find(row => row.companyId === state.playerCompanyId && row.week === state.week && row.status === 'open')!;
  assert.ok(current, 'the save holds an incident from its own week');
  assert.match(previewCommand(state, respond(current, 'compensate')).summary ?? '', /Late response/);
  state = weekLater(state);
  const investigating = state.slices.fleet.incidents[target];
  assert.equal(investigating.status, 'investigating');
  assert.equal(investigating.trustCharge!.prompt, false, 'the queued response is late under the old rule');
  for (const row of incidents) assert.deepEqual(state.slices.fleet.incidents[row.id]?.trustCharge ?? row.trustCharge, row.trustCharge,
    'an old incident is never charged a second time');
  assert.deepEqual(validateState(state), []);

  // The backfill is idempotent and safe without incidents.
  const again = structuredClone(state);
  backfillIncidentTrustCharges(again);
  assert.deepEqual(again.slices.fleet.incidents, state.slices.fleet.incidents);
  const empty = structuredClone(state);
  empty.slices.fleet.incidents = {};
  backfillIncidentTrustCharges(empty);
  assert.deepEqual(empty.slices.fleet.incidents, {});
});

test('the validator rejects forged trust charges and accepts saved charges after a rebalance', () => {
  const { state, incident } = firstIncident();
  const answered = weekLater(state, [respond(incident, 'compensate')]);
  const forge = (change: (row: IncidentRecord) => void) => {
    const copy = structuredClone(answered);
    change(copy.slices.fleet.incidents[incident.id]);
    return validateState(copy).map(error => error.message).join(' ');
  };
  assert.match(forge(row => { row.trustCharge!.bps = row.trustLossBps + 1; }), /trust charge is invalid/);
  assert.match(forge(row => { row.compensation = null; row.status = 'open'; row.resolvedWeek = null; }), /prompt incident charge has no response/);
  assert.match(forge(row => { row.trustCharge = { week: row.trustCharge!.week, bps: 1, prompt: false }; }), /not charged its recorded trust loss/);
  assert.match(forge(row => { row.trustRecoveredBps = row.trustCharge!.bps + 1; }), /restored more trust than it cost|invalid/);
  assert.match(forge(row => { row.promptUntilWeek = row.respondByWeek + 1; }), /prompt-response window is invalid/);
  assert.match(forge(row => { row.trustCharge = null; }), /past its prompt window has no trust charge/);

  // A rebalance of the prompt numbers never invalidates what was charged.
  const rules = INCIDENT_RULES as { promptResponseWeeks: number };
  const shares = INCIDENT_RESPONSES as unknown as Record<'compensate' | 'investigate', { promptTrustShareBps: number; recoveryShareBps: number }>;
  const saved = [rules.promptResponseWeeks, shares.compensate.promptTrustShareBps, shares.investigate.promptTrustShareBps, shares.compensate.recoveryShareBps];
  try {
    rules.promptResponseWeeks = 1;
    shares.compensate.promptTrustShareBps = 9_000;
    shares.investigate.promptTrustShareBps = 1_000;
    shares.compensate.recoveryShareBps = 1_000;
    assert.deepEqual(validateState(structuredClone(answered)), []);
    assert.deepEqual(validateState(structuredClone(state)), []);
  } finally {
    [rules.promptResponseWeeks, shares.compensate.promptTrustShareBps, shares.investigate.promptTrustShareBps, shares.compensate.recoveryShareBps] = saved;
  }
});
