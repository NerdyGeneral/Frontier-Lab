import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { CONTENT } from '../src/content/catalog';
import type { GameState } from '../src/contracts/types';
import { advanceWeek, previewCommand, submitCommand } from '../src/core/engine';
import { deserializeState, serializeState } from '../src/core/snapshot';
import { getModelServingCost } from '../src/modules/model-serving-costs';
import { activeEfficiency, efficiencyInstall } from '../src/modules/product-efficiency';
import { getCharacterTestReport } from '../src/modules/studio-character-test';
import { usableCertificate } from '../src/modules/world-certificates';
import { getIntegrityExposureView } from '../src/modules/world-exposure';
import { deserializePortableSave, serializePortableSave } from '../src/persistence/portable-save';

const fixtureDirectory = typeof __dirname === 'string'
  ? join(__dirname, 'fixtures')
  : join(process.cwd(), 'tests', 'fixtures');

function openPublished(name: string) {
  const loaded = deserializePortableSave(readFileSync(join(fixtureDirectory, name), 'utf8'));
  assert.ok(loaded.ok, loaded.ok ? undefined : loaded.error);
  assert.equal(loaded.migratedFrom, '1.0.0-alpha.15');
  return loaded;
}

function advance(state: GameState, commandId?: string) {
  const tick = advanceWeek(state, CONTENT, undefined, { recover: false });
  assert.ok(tick.accepted, tick.reason?.message);
  assert.equal(tick.recovered, undefined, tick.recovered?.cause.message);
  if (commandId) assert.equal(tick.state.commandReceipts[commandId]?.status, 'accepted', tick.state.commandReceipts[commandId]?.reason?.message);
  return tick.state;
}

function reload(state: GameState, workspace?: ReturnType<typeof openPublished>['workspace']) {
  const loaded = workspace
    ? deserializePortableSave(serializePortableSave(state, workspace))
    : deserializeState(serializeState(state, CONTENT, { compress: true }));
  assert.ok(loaded.ok, loaded.ok ? undefined : loaded.error);
  assert.deepEqual(loaded.state, state);
  if (workspace) {
    assert.ok('workspace' in loaded);
    assert.deepEqual(loaded.workspace, workspace);
  }
  return loaded.state;
}

function queuePower(state: GameState, modelId: string, offline: boolean, commandId: string) {
  const payload = { kind: 'set_model_offline', modelId, offline } as const;
  const quote = previewCommand(state, payload, CONTENT);
  assert.ok(quote.accepted, quote.reason?.message);
  assert.equal(quote.upfrontCostCents, 0);
  const queued = submitCommand(state, payload, CONTENT, commandId);
  assert.ok(queued.accepted, queued.reason?.message);
  assert.deepEqual(queued.state.slices.models.versions[modelId], state.slices.models.versions[modelId]);
  assert.equal(queued.state.queuedCommands.find(command => command.id === commandId)?.reservedCents, 0);
  return queued.state;
}

const primary = 'model-alpha133-act-iv-audit-command-16';
const secondary = 'model-expansion11-budget-command-4';
const chat = 'product:expansion11-budget-command-8';
const api = 'product:expansion11-budget-command-77';
const auditReport = 'report-evaluation-alpha133-act-iv-audit-command-19';

function costAt(state: GameState, week = state.week) {
  const report = state.slices.compute.costReports?.[state.playerCompanyId]?.find(item => item.week === week);
  assert.ok(report, 'This company has a settled compute report.');
  return report;
}

test('taking one exact model offline suspends both public assignments and retains the live route configuration', () => {
  const { state, workspace } = openPublished('alpha15-shared-live-model-and-route.json');
  const original = state.slices.models.versions[primary];
  const route = efficiencyInstall(state, chat, 'routing');
  assert.ok(route?.enabled);
  assert.equal(route.secondaryModelId, secondary);
  assert.equal(state.slices.products.offers[chat].publicModelId, primary);
  assert.equal(state.slices.products.offers[api].publicModelId, primary);
  assert.equal(getModelServingCost(state, primary), null);
  const paidReport = state.slices.models.reports[auditReport];
  const character = getCharacterTestReport(state, auditReport);
  assert.equal(character?.kind, 'character-audit');
  assert.equal(state.slices.world.actIV.completedWeek, 462);
  const certificates = Object.values(state.slices.world.governance.certificates).filter(certificate => certificate.modelId === primary);
  assert.deepEqual(certificates.map(certificate => certificate.jurisdictionId).sort(), ['atlantic', 'pacific']);
  for (const certificate of certificates) {
    assert.equal(certificate.status, 'valid');
    assert.equal(certificate.auditReportId, auditReport);
    assert.ok(certificate.feePaidCents > 0);
  }
  const exposed = getIntegrityExposureView(state, primary);
  for (const productId of [chat, api]) {
    assert.ok(exposed.live.some(binding => binding.source.productId === productId && binding.modelId === primary));
  }
  const priorInvoices = state.slices.products.invoices.filter(row => row.week === state.week && [chat, api].includes(row.productId));
  assert.equal(priorInvoices.length, 2);
  const otherSlots = Object.values(state.slices.fleet.assignments).filter(slot => slot.companyId === state.playerCompanyId && slot.status === 'active');
  assert.equal(otherSlots.length, 2);
  assert.ok(otherSlots.every(slot => slot.modelId !== primary));

  const offlineId = 'qa-power-primary-off';
  const pending = queuePower(state, primary, true, offlineId);
  const offline = advance(reload(pending, workspace), offlineId);
  assert.deepEqual(offline.slices.models.versions[primary], { ...original, offline: true });
  assert.deepEqual(offline.slices.models.reports[auditReport], paidReport);
  assert.deepEqual(getCharacterTestReport(offline, auditReport), character);
  for (const certificate of certificates) {
    assert.deepEqual(usableCertificate(offline, certificate.jurisdictionId, offline.playerCompanyId, primary), certificate);
    assert.equal(offline.slices.company.postedFacts['government-certification:' + certificate.commandId], true);
  }
  assert.deepEqual(offline.slices.products.invoices.filter(row => row.week === state.week && [chat, api].includes(row.productId)), priorInvoices);
  for (const productId of [chat, api]) {
    const offer = offline.slices.products.offers[productId];
    assert.equal(offer.deploymentId, state.slices.products.offers[productId].deploymentId);
    assert.equal(offer.status, 'active');
    assert.equal(offer.publicModelId, primary);
    const usage = offline.slices.products.lastUsage[productId];
    assert.equal(usage.week, offline.week);
    assert.equal(usage.paidExecutedWork, 0);
    assert.equal(usage.executedWork, 0);
    assert.equal(usage.billedCents, 0);
  }
  assert.ok(offline.slices.products.lastUsage[chat].grossBillCents > 0);
  assert.equal(offline.slices.products.lastUsage[chat].creditsCents, offline.slices.products.lastUsage[chat].grossBillCents);
  assert.deepEqual(efficiencyInstall(offline, chat, 'routing'), route);
  const blocked = getIntegrityExposureView(offline, primary);
  assert.deepEqual(blocked.live, []);
  assert.deepEqual(blocked.pending, []);
  const suspendedProducts = blocked.suspended.filter(binding => binding.source.kind === 'product');
  assert.deepEqual(suspendedProducts.map(binding => binding.source.productId).sort(), [chat, api].sort());
  assert.ok(!getIntegrityExposureView(offline, secondary).live.some(binding => binding.source.id === route.id));
  for (const slot of otherSlots) {
    assert.equal(offline.slices.fleet.assignments[slot.id].modelId, slot.modelId);
    assert.equal(offline.slices.fleet.assignments[slot.id].status, 'active');
  }
  const noServing = getModelServingCost(offline, primary);
  assert.ok(noServing);
  assert.equal(noServing.week, offline.week);
  assert.equal(noServing.physicalCUw, 0);
  assert.equal(noServing.totalCents, 0);
  assert.deepEqual(noServing.workloads, []);
  assert.deepEqual(noServing.sharedWorkloads, []);
  const localAudit = previewCommand(offline, { kind: 'evaluate_model', modelId: primary }, CONTENT);
  assert.ok(localAudit.accepted, localAudit.reason?.message);

  const onlineId = 'qa-power-primary-on';
  const online = advance(queuePower(reload(offline, workspace), primary, false, onlineId), onlineId);
  assert.deepEqual(online.slices.models.versions[primary], original);
  for (const certificate of certificates) {
    assert.deepEqual(usableCertificate(online, certificate.jurisdictionId, online.playerCompanyId, primary), certificate);
  }
  for (const productId of [chat, api]) {
    assert.equal(online.slices.products.offers[productId].publicModelId, primary);
    assert.ok(online.slices.products.lastUsage[productId].paidExecutedWork > 0);
  }
  assert.deepEqual(activeEfficiency(online, chat, 'routing'), route);
  const exposureRestored = getIntegrityExposureView(online, primary);
  assert.ok(exposureRestored.live.some(binding => binding.source.productId === chat));
  assert.ok(exposureRestored.live.some(binding => binding.source.productId === api));
  const settled = getModelServingCost(reload(online, workspace), primary);
  assert.ok(settled);
  const directApi = settled.workloads.find(row => row.kind === 'product' && row.sourceId === api);
  const sharedRoute = settled.sharedWorkloads.find(row => row.kind === 'product' && row.sourceId === chat);
  assert.ok(directApi && directApi.physicalCUw > 0 && directApi.totalCents > 0);
  assert.ok(sharedRoute && sharedRoute.physicalCUw > 0 && sharedRoute.totalCents > 0);
  assert.deepEqual(sharedRoute.modelIds, [primary, secondary].sort());
  assert.deepEqual(getModelServingCost(online, secondary)?.sharedWorkloads, [sharedRoute]);
  assert.equal(settled.physicalCUw, settled.workloads.reduce((sum, row) => sum + row.physicalCUw, 0));
  assert.equal(settled.totalCents, settled.workloads.reduce((sum, row) => sum + row.totalCents, 0));
});

test('an offline secondary serves no route work while the original primary still earns revenue', () => {
  const { state, workspace } = openPublished('alpha15-shared-live-model-and-route.json');
  const route = efficiencyInstall(state, chat, 'routing');
  assert.ok(route?.enabled);
  const commandId = 'qa-power-secondary-off';
  const offline = advance(queuePower(state, secondary, true, commandId), commandId);
  assert.equal(offline.slices.models.versions[secondary].offline, true);
  assert.equal(offline.slices.models.versions[primary].offline, undefined);
  assert.equal(activeEfficiency(offline, chat, 'routing'), null);
  assert.deepEqual(efficiencyInstall(offline, chat, 'routing'), route);
  for (const productId of [chat, api]) {
    const usage = offline.slices.products.lastUsage[productId];
    assert.ok(usage.paidExecutedWork > 0);
    assert.ok(usage.billedCents > 0);
  }
  const cost = getModelServingCost(offline, primary);
  assert.ok(cost);
  assert.ok(cost.workloads.some(row => row.kind === 'product' && row.sourceId === chat && row.physicalCUw > 0));
  assert.ok(!cost.sharedWorkloads.some(row => row.sourceId === chat));
  assert.equal(getModelServingCost(offline, secondary)?.physicalCUw, 0);
  const view = getIntegrityExposureView(offline, secondary);
  assert.ok(!view.live.some(binding => binding.source.id === route.id));
  assert.ok(view.suspended.some(binding => binding.modelId === secondary && binding.source.id === route.id));
  const onlineId = 'qa-power-secondary-on';
  const online = advance(queuePower(reload(offline, workspace), secondary, false, onlineId), onlineId);
  assert.equal(online.slices.models.versions[secondary].offline, undefined);
  assert.deepEqual(activeEfficiency(online, chat, 'routing'), route);
});

test('paid canary arms meter separately and an offline candidate leaves only incumbent serving', () => {
  const { state } = openPublished('alpha15-paid-canary-scheduled.json');
  const earlier = costAt(state);
  const id = 'canary:wave27-canary-regression-flow-command-1';
  const scheduled = state.slices.products.canaryReleases![id];
  const observed = advance(state);
  const receipt = observed.slices.products.canaryReleases![id].observations[0];
  assert.ok(receipt);
  const cost = costAt(observed);
  const arms = [
    { receipt: receipt.incumbent, modelId: scheduled.sourceModelId, kind: 'product', sourceId: scheduled.productId },
    { receipt: receipt.candidate, modelId: scheduled.candidateModelId, kind: 'canary', sourceId: id },
  ] as const;
  for (const arm of arms) {
    const recorded = cost.workloads.find(row => row.requestId === arm.receipt.requestId);
    const modelCost = getModelServingCost(observed, arm.modelId);
    const line = modelCost?.workloads.find(row => row.kind === arm.kind && row.sourceId === arm.sourceId);
    assert.ok(recorded && line);
    assert.deepEqual(line.modelIds, [arm.modelId]);
    assert.equal(line.physicalCUw, recorded.physicalWorkCUw);
    assert.ok(line.physicalCUw > 0);
    assert.equal(line.totalCents, line.cloudCents + line.ownedWorkCents + line.electricityCents);
  }

  const powerId = 'qa-power-canary-candidate-off';
  const offline = advance(queuePower(state, scheduled.candidateModelId, true, powerId), powerId);
  assert.deepEqual(costAt(offline, state.week), earlier);
  const stopped = offline.slices.products.canaryReleases![id];
  assert.equal(stopped.status, 'stopped');
  assert.equal(stopped.stopCode, 'configuration');
  assert.deepEqual(stopped.observations, scheduled.observations);
  assert.equal(stopped.consumedWorkCUw, scheduled.consumedWorkCUw);
  const actual = offline.slices.products.lastUsage[scheduled.productId];
  assert.equal(actual.canary, undefined);
  assert.ok(actual.paidExecutedWork > 0);
  assert.ok(actual.billedCents > 0);
  const candidate = getModelServingCost(reload(offline), scheduled.candidateModelId);
  assert.ok(candidate);
  assert.equal(candidate.totalCents, 0);
  assert.equal(candidate.physicalCUw, 0);
  assert.deepEqual(candidate.workloads, []);
  assert.deepEqual(candidate.sharedWorkloads, []);
  assert.ok(getModelServingCost(offline, scheduled.sourceModelId)?.workloads.some(row => row.kind === 'product' && row.sourceId === scheduled.productId));
});
