import { DEFAULT_DECISION_CLOCK_POLICY, DECISION_STOP_RULES } from '../src/core/decision-clock';
import { needsAttention } from '../src/modules/attention';
import test from 'node:test';
import assert from 'node:assert/strict';
import { CONTENT } from '../src/content/catalog';
import { RESOURCE_SCALE as U, type CommandPayload, type GameState } from '../src/contracts/types';
import { advanceWeek, submitCommand, withdrawQueuedCommand } from '../src/core/engine';
import { deserializeState, serializeState } from '../src/core/snapshot';
import { createCompanyModule } from '../src/modules/company';
import { createComputeModule } from '../src/modules/compute';
import { emptyRoleAllocation } from '../src/modules/workforce';
import { createPlayerOnlyState } from './fixtures/player-only';

const plan = { hardwareId: 'general', target: 2, reserveCents: 500_000 };
const company = (s: GameState) => s.slices.company.companies[s.playerCompanyId];
const first = (s: GameState) => Object.values(s.slices.compute.facilities)[0];
const racks = (s: GameState) => Object.values(s.slices.compute.racks);
function initial() {
  const s = createPlayerOnlyState();
  company(s).cashCents = 100_000_000;
  s.slices.company.founderAssignments[s.playerCompanyId] = { ...emptyRoleAllocation(), infrastructure: U };
  return s;
}
function queue(s: GameState, payload: CommandPayload) {
  const res = submitCommand(s, payload);
  assert.ok(res.accepted, res.reason?.message);
  return res.state;
}
function step(s: GameState, n = 1) {
  for (let i = 0; i < n; i++) {
    const res = advanceWeek(s, CONTENT, [createCompanyModule(CONTENT), createComputeModule(CONTENT)], { recover: false });
    assert.ok(res.accepted, res.reason?.message);
    s = res.state;
  }
  return s;
}
function restore(s: GameState) {
  const saved = deserializeState(serializeState(s));
  assert.ok(saved.ok);
  return saved.state;
}
function start() {
  return step(queue(initial(), { kind: 'start_facility', autoBuild: plan }), 2);
}
test('new site funds every stage once and installs its selected racks through normal delivery and work', () => {
  const pending = start();
  assert.ok(first(pending).autoBuild?.pending);
  const s = step(restore(pending), 35);
  assert.deepEqual(s, step(pending, 35));
  const site = first(s);
  assert.equal(site.status, 'active');
  assert.equal(site.autoBuild, undefined);
  assert.equal(new Set(site.stages.map((st) => st.paymentId)).size, 6);
  assert.ok(site.stages.every((st) => st.paidCents === st.costCents));
  assert.equal(racks(s).length, 2);
  for (const r of racks(s)) {
    assert.equal(r.location, site.id);
    assert.equal(r.status, 'installed');
    assert.ok(r.installationStartedWeek! >= r.orderedWeek + CONTENT.infrastructure.deliveryWeeks);
    assert.ok(r.installedWeek! > r.installationStartedWeek!);
  }
});
test('manual is the default, construction-only buys nothing, an active site counts deliveries toward the total', () => {
  let s = step(queue(initial(), { kind: 'start_facility' }), 4);
  const facilityId = first(s).id;
  assert.equal(first(s).stageIndex, 1);
  assert.equal(first(s).autoBuild, undefined);
  assert.equal(submitCommand(s, { kind: 'set_site_automation', facilityId, plan: { ...plan, target: 9 } }).accepted, false);
  s = step(queue(s, { kind: 'set_site_automation', facilityId, plan: { ...plan, target: 0 } }), 25);
  assert.equal(first(s).status, 'active');
  assert.equal(first(s).autoBuild, undefined);
  assert.equal(racks(s).length, 0);
  s = queue(s, { kind: 'order_rack', hardwareId: 'general', location: facilityId });
  s = step(queue(s, { kind: 'set_site_automation', facilityId, plan }), 20);
  assert.deepEqual(
    racks(s).map((r) => r.status),
    ['installed', 'installed']
  );
  assert.equal(first(s).autoBuild, undefined);
});
test('stopping, pausing and withdrawing an unpaid step prevent charges', () => {
  const s = start(),
    facilityId = first(s).id,
    id = first(s).autoBuild!.pending!;
  const stop = queue(s, { kind: 'set_site_automation', facilityId, plan: null });
  assert.ok(!stop.queuedCommands.some((q) => q.id === id));
  const stopped = step(stop, 5);
  assert.equal(first(stopped).autoBuild, undefined);
  assert.equal(first(stopped).stages[1].paidCents, 0);
  const paused = step(queue(s, { kind: 'set_facility_paused', facilityId, paused: true }), 4);
  assert.equal(first(paused).stages[1].paidCents, 0);
  const resumed = step(queue(paused, { kind: 'set_facility_paused', facilityId, paused: false }), 2);
  assert.ok(first(resumed).stages[1].paidCents);
  const withdrawn = withdrawQueuedCommand(s, id);
  assert.ok(withdrawn.accepted, withdrawn.reason?.message);
  assert.equal(first(step(withdrawn.state, 4)).autoBuild, undefined);
});
test('a cash hold survives saving and automatically clears with enough cash', () => {
  const s = step(queue(initial(), { kind: 'start_facility', autoBuild: { ...plan, reserveCents: 100_000_000 } }), 6);
  assert.match(first(s).autoBuild!.blocked!, /cash reserve/);
  assert.equal(first(s).stages[1].paidCents, 0);
  const resumed = structuredClone(restore(s));
  company(resumed).cashCents += 100_000_000;
  assert.ok(first(step(resumed, 2)).stages[1].paidCents);
});
test('an extra manual purchase in the same week takes precedence over a planned order', () => {
  let s = step(queue(initial(), { kind: 'start_facility', autoBuild: { ...plan, target: 1 } }));
  for (let i = 0; i < 25 && !s.queuedCommands.some((q) => q.payload.kind === 'order_rack'); i++) s = step(s);
  const auto = s.queuedCommands.find((q) => q.payload.kind === 'order_rack');
  assert.ok(auto);
  const hardwareId = CONTENT.hardware[1].id;
  s = step(queue(s, { kind: 'order_rack', location: first(s).id, hardwareId }), 18);
  assert.equal(s.commandReceipts[auto.id].status, 'rejected');
  assert.equal(racks(s).length, 1);
  assert.equal(racks(s)[0].hardwareId, hardwareId);
  assert.equal(racks(s)[0].status, 'installed');
  assert.equal(first(s).autoBuild, undefined);
});
test('only the chosen site progresses and staff holds resume automatically', () => {
  let s = initial();
  s.slices.company.founderAssignments[s.playerCompanyId] = emptyRoleAllocation();
  s = step(queue(queue(s, { kind: 'start_facility' }), { kind: 'start_facility', autoBuild: { ...plan, target: 1 } }), 3);
  const site = Object.values(s.slices.compute.facilities)[1];
  assert.match(site.autoBuild!.blocked!, /Operations/);
  s = step(queue(s, { kind: 'assign_founder', allocations: { ...emptyRoleAllocation(), infrastructure: U } }), 32);
  assert.equal(first(s).stageIndex, 1);
  assert.equal(first(s).autoBuild, undefined);
  assert.equal(s.slices.compute.facilities[site.id].status, 'active');
  assert.deepEqual(
    racks(s).map((r) => r.location),
    [site.id]
  );
});
test('recheck the reserve after a later manual purchase and never double charge', () => {
  let s = start();
  const pending = first(s).autoBuild!.pending!;
  s = structuredClone(s);
  company(s).cashCents = plan.reserveCents + 2_200_000;
  s = step(queue(s, { kind: 'order_rack', hardwareId: 'general', location: 'colocation' }));
  assert.equal(s.commandReceipts[pending].status, 'rejected');
  assert.equal(first(s).stages[1].paidCents, 0);
  assert.match(first(s).autoBuild!.blocked!, /reserve/);
  assert.equal(racks(s).length, 1);
});
test('Next decision stops once for a hold and once for completion, linking to this site', () => {
  const rule = DECISION_STOP_RULES.find((r) => r.id === 'industry-site-auto-build')!;
  const stop = (before: GameState, after: GameState) =>
    rule.check(after, CONTENT, DEFAULT_DECISION_CLOCK_POLICY, { before, startedWeek: before.week });
  const start = step(
    queue(initial(), { kind: 'start_facility', autoBuild: { ...plan, target: 0, reserveCents: 100_000_000 } })
  );
  const held = step(start);
  const target = '#sites/' + first(held).id;
  assert.equal(stop(start, held)?.target, target);
  assert.ok(needsAttention(held).some((item) => item.site === first(held).id));
  assert.equal(stop(held, step(held)), null);
  let s = structuredClone(held);
  company(s).cashCents += 100_000_000;
  for (let i = 0; i < 25; i++) {
    const next = step(s);
    if (!first(next).autoBuild) {
      assert.equal(stop(s, next)?.target, target);
      assert.equal(stop(next, step(next)), null);
      return;
    }
    s = next;
  }
  assert.fail('Site did not finish');
});
