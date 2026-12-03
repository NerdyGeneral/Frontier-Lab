import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { CONTENT } from '../src/content/catalog';
import type { SlotAssignment, SlotId } from '../src/contracts/fleet';
import { RESOURCE_SCALE as U, type ModuleContext } from '../src/contracts/types';
import { deserializeState } from '../src/core/snapshot';
import { createFleetModule, slotAssignmentId } from '../src/modules/fleet';
import { getPublicTrustOverview, publicProductEffect } from '../src/modules/incidents';
import { createMarketsModule } from '../src/modules/markets';

test('funded support and monitoring cover paid accounts and served exchanges, and Markets consumes support relief', () => {
  const directory = typeof __dirname === 'string' ? __dirname : join(process.cwd(), 'tests');
  const saved = deserializeState(readFileSync(join(directory, 'fixtures', 'wave26-published.json'), 'utf8'));
  assert.ok(saved.ok, saved.ok ? undefined : saved.error);
  const state = saved.state, companyId = state.playerCompanyId, week = state.week + 1;
  const offers = Object.values(state.slices.products.offers).filter(offer => offer.companyId === companyId && offer.status === 'active');
  const chat = offers.find(offer => offer.kind === 'basic-chat')!;
  const model = state.slices.models.versions[state.slices.products.deployments[chat.deploymentId].modelId];
  const slots = ['support-agent', 'service-monitor'] as const;
  const assignment = (slotId: SlotId): SlotAssignment => ({ id: slotAssignmentId(companyId, slotId), companyId, slotId,
    siteId: null, modelId: model.id, reportId: model.evaluationReportId!, assignedWeek: state.week, commandId: 'slot-coverage-fixture',
    status: 'active', scaleCU: 64 * U, oversightBps: 5000, automation: {}, logCarry: 0, firstOutputWeek: null, previous: null,
    totals: { outputUnits: 0, executedCUw: 0, faults: 0, incidents: 0, logUnits: 0 } });
  for (const slot of slots) state.slices.fleet.assignments[slotAssignmentId(companyId, slot)] = assignment(slot);
  const context: ModuleContext = { week, phase: 'reserve', content: CONTENT, facts: [], random: { draw: () => 0.999 },
    resources: { requests: [], staffGrants: [], computeGrants: [] } };
  const fleet = createFleetModule(), requests = fleet.handlers.reserve!(state, context).workRequests!;
  assert.equal(requests.length, 2);
  const funded: ModuleContext = { ...context, phase: 'execute', resources: { requests,
    staffGrants: requests.map(request => ({ requestId: request.id, companyId, grants: request.staffDemand! })),
    computeGrants: requests.map(request => ({ requestId: request.id, poolId: 'fixture-pool', memoryMU: request.memoryMU,
      hardwareEffectiveCUw: request.normalizedWorkCUw, physicalCUw: request.normalizedWorkCUw })) } };
  const effects = fleet.handlers.execute!(state, funded).updates!.fleet!;
  const support = effects.receipts[slotAssignmentId(companyId, 'support-agent')];
  const monitor = effects.receipts[slotAssignmentId(companyId, 'service-monitor')];
  assert.equal(support.outputUnits, support.demandUnits);
  assert.equal(monitor.outputUnits, monitor.demandUnits);
  assert.equal(support.effects.length, 2, 'Support serves chat and API paid accounts.');
  assert.equal(monitor.effects.length, offers.length, 'Monitoring follows previously served exchanges on all product kinds.');
  for (const effect of support.effects) {
    assert.equal(effect.kind, 'support-coverage');
    assert.equal(effect.coveredAccounts, effect.accounts);
    assert.equal(effect.reliefBps, 2000);
  }
  for (const effect of monitor.effects) {
    assert.equal(effect.kind, 'monitor-coverage');
    assert.equal(effect.coverageBps, 10000);
    assert.ok(effect.reductionBps > 0);
  }
  const baseline = structuredClone(state), supported = structuredClone(state);
  for (const fixed of [baseline, supported]) {
    fixed.week = week;
    for (const usage of Object.values(fixed.slices.products.lastUsage)) usage.week = week;
    fixed.slices.markets.companyTrustBps[companyId] = 3000;
  }
  supported.slices.fleet = effects;
  assert.equal(publicProductEffect(supported, companyId, chat.id, 'support-coverage', week - 1), undefined);
  const market = createMarketsModule(CONTENT).handlers.market!;
  const unfunded = { ...context, phase: 'market' as const };
  const oldChurn = market(baseline, unfunded).updates!.markets!.lastLost;
  const relievedChurn = market(supported, unfunded).updates!.markets!.lastLost;
  assert.ok(relievedChurn < oldChurn, `Funded support reduced churn from ${oldChurn} to ${relievedChurn}.`);
  assert.equal(getPublicTrustOverview(baseline).lowTrustChurnBps, 0, 'New trust consequences are in grace.');
  baseline.slices.company.companies[companyId].finance.revenueWindow = [{ week: week - 4, recurringCents: 1000, incidentCostCents: 0 }];
  assert.equal(getPublicTrustOverview(baseline).lowTrustChurnBps, 60);
  const lowTrustChurn = market(baseline, unfunded).updates!.markets!.lastLost;
  assert.ok(lowTrustChurn > oldChurn, `A mature lab with low trust lost ${lowTrustChurn} instead of ${oldChurn}.`);
});
