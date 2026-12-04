import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { CONTENT } from '../src/content/catalog';
import type { CommandPayload, GameState, ModuleContext } from '../src/contracts/types';
import { RESOURCE_SCALE as U } from '../src/contracts/types';
import { advanceWeek, submitCommand, validateState } from '../src/core/engine';
import { createDefaultModules } from '../src/core/foundation-modules';
import { deserializeState } from '../src/core/snapshot';
import { getComputePools, getInfrastructureOperatingStaff, infrastructureOperationsId } from '../src/modules/compute-pools';
import { licensedChipProductionTerms } from '../src/modules/industry-licensing';
import { emptyIndustryCompany } from '../src/modules/industry-state';
import { proposeRivalIndustryStep, rivalIdleOwnedPool } from '../src/modules/rival-industry';
import { buyerBudget } from '../src/modules/rival-deals';

const rivalId = 'rival-atlas';

function load(name: string): GameState {
  const directory = typeof __dirname === 'string' ? join(__dirname, 'fixtures') : join(process.cwd(), 'tests', 'fixtures');
  const loaded = deserializeState(readFileSync(join(directory, name), 'utf8'));
  assert.ok(loaded.ok, loaded.ok ? undefined : loaded.error);
  return loaded.state;
}

function step(state: GameState, industryFallback = false): GameState {
  const modules = createDefaultModules(CONTENT).map(module => module.id !== 'markets' ? module : {
    ...module,
    handlers: { ...module.handlers, plan(snapshot: Readonly<GameState>, ctx: ModuleContext) {
      if (!industryFallback) return {};
      const budget = buyerBudget(snapshot, rivalId, CONTENT, ctx.facts);
      let action: CommandPayload | undefined;
      proposeRivalIndustryStep(snapshot, rivalId, ctx, budget, false, payload => { action = payload; return true; });
      return action ? { commands: [{ companyId: rivalId, payload: action }] } : {};
    } },
  });
  const result = advanceWeek(state, CONTENT, modules, { recover: false });
  assert.ok(result.accepted && !result.recovered, result.reason?.message);
  return result.state;
}

function settlePlayerCommand(state: GameState, payload: CommandPayload, id: string): GameState {
  const queued = submitCommand(state, payload, CONTENT, id);
  assert.ok(queued.accepted, queued.reason?.message);
  const applied = step(queued.state);
  assert.equal(applied.commandReceipts[id]?.status, 'accepted');
  return applied;
}

function context(state: GameState): ModuleContext {
  return { week: state.week, phase: 'plan', content: CONTENT, facts: [], random: { draw: () => 0.5 },
    resources: { requests: [], computeGrants: [], staffGrants: [] } };
}

test('a solvent rival buys exactly one paid licensed rack through the shared planner and respects its investment reserve and cadence', () => {
  let state = load('wave27-appliance-published.json');
  const designId = 'chip-26f7c851', design = state.slices.compute.chipDesigns[designId];
  assert.equal(design.status, 'validated');
  state.slices.company.companies[rivalId].cashCents = 55_000_000;
  const order = { kind: 'order_chip_batch', designId, racks: 1, location: 'colocation', foundry: 'standard' } as const;
  state = settlePlayerCommand(state, order, 'deliver-chip-before-rival-fallback');
  const ownedBatch = 'chip-batch-deliver-chip-before-rival-fallback';
  for (let tries = 0; state.slices.compute.chipBatches[ownedBatch].status !== 'delivered' && tries < 12; tries++) state = step(state);
  assert.equal(state.slices.compute.chipBatches[ownedBatch].status, 'delivered');
  state = settlePlayerCommand(state, { kind: 'license_chip_design', designId, rivalId }, 'licence-before-rival-fallback');
  const licence = Object.values(state.slices.industry.chipLicenses).find(row => row.designId === designId && row.licenseeId === rivalId);
  assert.ok(licence);
  const purchaseCents = licensedChipProductionTerms(design, 1, CONTENT.infrastructure.rackCU, 'standard').costCents;
  const calls: CommandPayload[] = [];
  assert.equal(proposeRivalIndustryStep(state, rivalId, context(state), purchaseCents * 4 - 1, false, payload => { calls.push(payload); return true; }), false);
  assert.deepEqual(calls, []);

  state = step(state, true);
  const planned = state.queuedCommands.filter(command => command.companyId === rivalId);
  assert.equal(planned.length, 1);
  assert.deepEqual(planned[0].payload, order);
  assert.equal(planned[0].reservedCents, purchaseCents);
  state = step(state, true);
  assert.equal(state.commandReceipts[planned[0].id]?.status, 'accepted');
  const batch = state.slices.compute.chipBatches[`chip-batch-${planned[0].id}`];
  assert.equal(batch.companyId, rivalId);
  assert.equal(batch.licenseId, licence.id);
  assert.ok(state.slices.company.ledger.some(fact => fact.id === batch.paymentId && fact.companyId === rivalId && fact.paidCents === purchaseCents));
  assert.ok(state.queuedCommands.every(command => command.companyId !== rivalId || command.payload.kind !== 'order_chip_batch'));
  assert.deepEqual(validateState(state), []);
});

test('rival compute offers rely on four consecutive spare weeks and exclude incompatible tenders', () => {
  const state = load('wave26-published.json'), owner = state.playerCompanyId;
  // Isolate the planning inputs with existing operating hardware. No economy state is advanced or billed here.
  state.slices.markets.rivals[owner] = { ...state.slices.markets.rivals[rivalId], companyId: owner };
  const account = state.slices.industry.companies[owner] = { ...emptyIndustryCompany(owner), activeSinceWeek: state.week };
  state.slices.research.completedByCompany[owner].push('IND6');
  const verified = getInfrastructureOperatingStaff(state, owner, CONTENT);
  const ctx = context(state), staff = { requestId: infrastructureOperationsId(owner), grants: [{ role: 'infrastructure' as const, staffWeeks: verified }] };
  ctx.resources.staffGrants.push(staff);
  const pool = getComputePools(state, owner, CONTENT, [staff]).find(row => row.ownership === 'owned' && !row.chipPrecision && row.capacityCU >= 8 * U)!;
  assert.ok(pool);
  state.slices.compute.fleets[owner].allocation.serving = pool.capacityCU;
  const sample = rivalIdleOwnedPool(state, owner, ctx, [pool]);
  assert.deepEqual(sample, { poolId: pool.id, usableCU: pool.capacityCU, idleCU: pool.capacityCU });
  const history = (weeks: number) => Array.from({ length: weeks }, (_, index) => ({
    week: state.week - weeks + index + 1, energyCents: 0, fabUpkeepCents: 0, robotFeesCents: 0, overhaulCents: 0,
    cloudRevenueCents: 0, cloudPenaltyCents: 0, licenseRoyaltyCents: 0, derateLostCU: 0, fabRacksCompleted: 0, spareOwnedPool: sample,
  }));
  const cloudActions = (): CommandPayload[] => {
    const seen: CommandPayload[] = [];
    proposeRivalIndustryStep(state, owner, ctx, 1_000_000_000, false, payload => {
      if (payload.kind !== 'set_cloud_spot_offer' && payload.kind !== 'accept_cloud_tender') return false;
      seen.push(payload); return true;
    });
    return seen;
  };
  account.history = history(3);
  assert.deepEqual(cloudActions(), []);
  account.history = history(4);
  assert.deepEqual(cloudActions(), [{ kind: 'set_cloud_spot_offer', poolId: pool.id, priceCents: 11_400, maxCU: pool.capacityCU }]);
  account.spotOffer = { poolId: pool.id, priceCents: 11_400, maxCU: pool.capacityCU, setBy: 'player' };
  const expiry = state.week + 3;
  state.slices.industry.cloud.tenders = { lab: { id: 'lab', templateId: 'lab', epoch: 1, expiresWeek: expiry, claimedBy: null } };
  assert.deepEqual(cloudActions(), [], 'A generic pool cannot promise the native FP8 tender.');
  state.slices.industry.cloud.tenders.startup = { id: 'startup', templateId: 'startup', epoch: 1, expiresWeek: expiry, claimedBy: null };
  assert.deepEqual(cloudActions(), [{ kind: 'accept_cloud_tender', tenderId: 'startup', poolId: pool.id }]);
  account.history[1].week--;
  assert.deepEqual(cloudActions(), [], 'A historical gap restarts the observation requirement.');
});
