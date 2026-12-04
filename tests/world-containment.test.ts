import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { CONTENT } from '../src/content/catalog';
import { CORRUPTION_RULES } from '../src/content/governance/containment';
import { FACTION_IDS } from '../src/content/governance/factions-defense';
import { RESOURCE_SCALE as U } from '../src/contracts/types';
import type { CommandPayload, GameState } from '../src/contracts/types';
import { canonicalStateHash } from '../src/core/canonical';
import { advanceWeek, createInitialState, previewCommand, submitCommand, validateState } from '../src/core/engine';
import { deserializeState, serializeState } from '../src/core/snapshot';
import { selectWorldResults } from '../src/core/world-results';
import { deserializePortableSave } from '../src/persistence/portable-save';
import { getContainmentView, getModelContainmentRisk } from '../src/modules/world-containment';
import { defenderMitigation, humanDefenderMitigation, partnershipTerms, programmeAid, programmeBudget,
  restorationFeeCents, threatenedStrength, weeklyCorruptionGain } from '../src/modules/world-containment-math';
import { factionRelationKey, factionWeek } from '../src/modules/world-factions';
import { effectiveGovernance, getGovernanceSlot } from '../src/modules/governance-profile';
import { getModelCompromiseSalesAlerts } from '../src/modules/model-compromise-sales';
import { manualModelOffline, modelCorruptionBps, modelUnavailableReason } from '../src/modules/world-model-availability';
import { getIntegrityExposureView } from '../src/modules/world-exposure';
import { integrityIncidentId, integrityPacketId } from '../src/modules/world-integrity-cases';
import { createInitialWorld } from '../src/modules/world-state';

const modelId = 'model-alpha133-act-iv-audit-command-16';
const productId = 'product:expansion11-budget-command-8';
const restore = { kind: 'restore_model_integrity' as const, modelId };
const b = { alignment: 7574, robustness: 7600, corrigibility: 7815, autonomy: 7219, strategy: 7965,
  integrity: 7500, containment: 7639, goalStability: 7778, opacity: 2293 };
const c = { alignment: 5366, robustness: 6928, corrigibility: 6122, autonomy: 8447, strategy: 8111,
  integrity: 5750, containment: 5726, goalStability: 6356, opacity: 4134 };

function earnedWorld() {
  const tests = typeof __dirname === 'string' ? __dirname : join(process.cwd(), 'tests');
  const loaded = deserializePortableSave(readFileSync(join(tests, 'fixtures', 'expansion14-world-active-audited.json'), 'utf8'), CONTENT);
  assert.ok(loaded.ok, loaded.ok ? '' : loaded.error);
  return loaded.state;
}

function week(state: GameState, actions: readonly CommandPayload[] = []) {
  const ids: string[] = [];
  for (const action of actions) {
    const result = submitCommand(state, action);
    assert.ok(result.accepted && result.commandId, result.reason?.message);
    ids.push(result.commandId);
    state = result.state;
  }
  const result = advanceWeek(state, CONTENT, undefined, { recover: false });
  assert.ok(result.accepted, `${result.failedIn?.module} ${result.failedIn?.phase}: ${result.reason?.message}`);
  for (const id of ids) assert.equal(result.state.commandReceipts[id].status, 'accepted', result.state.commandReceipts[id].reason?.message);
  return { state: result.state, ids };
}

test('corruption, monitoring, oversight, and threat strength match the authored integer examples', () => {
  assert.deepEqual([weeklyCorruptionGain(b, 4000, true), weeklyCorruptionGain(b, 4000, true, 0, true), weeklyCorruptionGain(b, 4000, false),
    weeklyCorruptionGain(c, 4000, true), weeklyCorruptionGain(c, 4000, true, 0, true)], [168, 100, 72, 618, 370]);
  assert.equal(weeklyCorruptionGain(b, 0, false), 0);
  assert.ok(weeklyCorruptionGain(b, 4000, true, 5000) < 168);
  assert.ok(weeklyCorruptionGain(b, 4000, true, 5000, false, 24) > weeklyCorruptionGain(b, 4000, true, 5000));
  assert.deepEqual([8658, 7717, 6333].map(fit => defenderMitigation(8 * U, fit)), [14, 12, 11]);
  assert.equal(humanDefenderMitigation(U / 10), 1);
  let strength = 42;
  for (const expected of [33, 24, 14, 4, 0]) {
    strength = threatenedStrength(strength, 0, 3, 15).after;
    assert.equal(strength, expected);
  }
  assert.equal(threatenedStrength(40, 1, 3, 0).escalation - threatenedStrength(40, 0, 3, 0).escalation, 15);
  assert.equal(restorationFeeCents(7600), 430000);
});

test('even maximum valid exposure cannot compromise a clean model in one week', () => {
  const mostVulnerable = { alignment: 0, robustness: 0, corrigibility: 0, autonomy: 10_000, strategy: 0,
    integrity: 0, containment: 0, goalStability: 0, opacity: 10_000 };
  const maximum = weeklyCorruptionGain(mostVulnerable, 10_000, true, 0, false, 0);
  assert.equal(maximum, 4605);
  assert.ok(maximum < CORRUPTION_RULES.rogueBps);
});

test('faction accounts stay finite and collective defence uses funded budgets and the defender’s own alignment', () => {
  const world = createInitialWorld('company-player');
  const guardian = world.factions.rows.guardian, aligned = factionWeek(guardian, true, true, false, 0);
  assert.deepEqual(aligned.last, { defenceCU: 13, pressureCU: 0, researchCU: 12, expansion: 3, support: 5, pressure: 0 });
  assert.equal(aligned.capabilityBps, 6816);
  assert.equal(factionWeek(guardian, false, true, false, 0).last.support, 3);
  for (let index = 0; index < 260; index++) for (const id of FACTION_IDS) {
    const row = world.factions.rows[id], next = factionWeek(row, id === 'guardian' || id === 'nexus', index % 3 !== 0, id === 'sovereign', 1);
    assert.ok(next.reserve >= 0 && next.reserve <= 1_000_000 && next.computeCU <= 512 && next.capabilityBps <= 9900);
    Object.assign(row, next);
  }
  assert.equal(programmeBudget(40 * U, 3_000_000, 100_000, 2200), 8);
  assert.equal(programmeBudget(40 * U, 1_200_000, 100_000, 2200), 0);
  assert.equal(programmeAid(6, 6000, 7000, 6380), 2);
  assert.equal(programmeAid(6, 0, 0, 6380), 0);
  assert.deepEqual(partnershipTerms(8432, 7965), { grantCents: 600000, shareBonusBps: 1474, termWeeks: 16 });
});

test('a paid incumbent must go offline before Week 469 restoration and may serve again at Week 471', () => {
  let state = earnedWorld();
  assert.equal(state.week, 467);
  assert.equal(modelCorruptionBps(state, modelId), 99);
  assert.match(previewCommand(state, restore).reason?.message ?? '', /offline before restoring/);
  state = week(state, [{ kind: 'set_product_paused', productId, paused: true }]).state;
  assert.equal(previewCommand(state, restore).upfrontCostCents, 55000);
  const paid = week(state, [restore]);
  state = paid.state;
  assert.equal(state.week, 469);
  assert.equal(state.slices.world.containment.restoring[modelId].untilWeek, 471);
  const resume = { kind: 'set_product_paused' as const, productId, paused: false };
  assert.match(previewCommand(state, resume).reason?.message ?? '', /until Week 471/);
  assert.equal(state.slices.company.ledger.find(row => row.id === `world-restore:${paid.ids[0]}`)?.paidCents, 55000);
  const saved = deserializeState(serializeState(state));
  assert.ok(saved.ok);
  assert.equal(canonicalStateHash(state), canonicalStateHash(saved.state));
  assert.deepEqual(validateState(state), []);
  const fabricated = structuredClone(state);
  fabricated.slices.world.containment.restoring[modelId].feePaidCents++;
  assert.match(validateState(fabricated)[0]?.message ?? '', /Restoration must retain the paid admission/);
  state = week(week(saved.state).state).state;
  assert.equal(state.week, 471);
  assert.equal(modelCorruptionBps(state, modelId), 0);
  assert.equal(state.slices.world.containment.restoredCount[state.playerCompanyId], 1);
  assert.ok(previewCommand(state, resume).accepted);
});

test('manual model power is available before Act IV and scheduled shutdown refuses new serving', () => {
  const initial = createInitialState();
  const exactId = Object.values(initial.slices.models.versions).find(row => row.companyId === initial.playerCompanyId)!.id;
  const power = { kind: 'set_model_offline' as const, modelId: exactId, offline: true };
  const submitted = submitCommand(initial, power);
  assert.ok(submitted.accepted, submitted.reason?.message);
  assert.equal(manualModelOffline(submitted.state, exactId), false);
  assert.equal(previewCommand(submitted.state, power).reason?.code, 'ALREADY_ACTIVE');
  const deploy = { kind: 'deploy_product' as const, modelId: exactId, priceCents: 1000, allowance: 20 };
  assert.match(previewCommand(submitted.state, deploy).reason?.message ?? '', /scheduled to go offline/);
  const offline = week(submitted.state).state;
  assert.equal(offline.commandReceipts[submitted.commandId!].status, 'accepted');
  assert.equal(manualModelOffline(offline, exactId), true);
  assert.match(previewCommand(offline, deploy).reason?.message ?? '', /taken offline/);
  const malformed = structuredClone(offline);
  Object.assign(malformed.slices.models.versions[exactId], { offline: false });
  assert.match(validateState(malformed)[0]?.message ?? '', /operating state is invalid/);
  const online = week(offline, [{ ...power, offline: false }]).state;
  assert.equal(Object.hasOwn(online.slices.models.versions[exactId], 'offline'), false);
  assert.equal(online.slices.models.versions[exactId].identityFingerprint, initial.slices.models.versions[exactId].identityFingerprint);
});

test('manual shutdown keeps the paid incumbent bound and restoration keeps it manually offline', () => {
  const live = earnedWorld();
  const deploymentId = live.slices.products.offers[productId].deploymentId;
  const power = { kind: 'set_model_offline' as const, modelId, offline: true };
  const before = getIntegrityExposureView(live, modelId);
  assert.ok(before.live.some(row => row.source.kind === 'product' && row.source.id === deploymentId));
  let state = week(live, [power]).state;
  const offline = getIntegrityExposureView(state, modelId);
  assert.equal(offline.live.length + offline.pending.length, 0);
  assert.ok(offline.suspended.some(row => row.source.kind === 'product' && row.source.id === deploymentId));
  assert.equal(state.slices.products.offers[productId].status, 'active');
  assert.equal(state.slices.products.offers[productId].deploymentId, deploymentId);
  assert.equal(state.slices.products.deployments[deploymentId].modelId, modelId);
  const online = { ...power, offline: false };
  const queuedOnline = submitCommand(state, online);
  assert.ok(queuedOnline.accepted, queuedOnline.reason?.message);
  assert.equal(previewCommand(queuedOnline.state, restore).reason?.code, 'ALREADY_ACTIVE');
  const queuedRestore = submitCommand(state, restore);
  assert.ok(queuedRestore.accepted, queuedRestore.reason?.message);
  assert.equal(previewCommand(queuedRestore.state, online).reason?.code, 'ALREADY_ACTIVE');
  state = week(queuedRestore.state).state;
  assert.match(previewCommand(state, online).reason?.message ?? '', /restoration until Week 471/);
  const saved = deserializeState(serializeState(state));
  assert.ok(saved.ok);
  const restoredBoundary = 471;
  const reopening = week(saved.state).state;
  const beforeRepair = effectiveGovernance(reopening, modelId, restoredBoundary - 1);
  const healedForecast = effectiveGovernance(reopening, modelId, restoredBoundary);
  assert.ok(healedForecast && beforeRepair && healedForecast.corrigibility > beforeRepair.corrigibility);
  assert.equal(getModelContainmentRisk(reopening, modelId, true)?.afterReturn, false);
  const directReturn = week(reopening, [online]).state;
  assert.equal(manualModelOffline(directReturn, modelId), false);
  assert.ok(modelCorruptionBps(directReturn, modelId) < CORRUPTION_RULES.rogueBps);
  state = week(week(saved.state).state).state;
  assert.equal(modelCorruptionBps(state, modelId), 0);
  assert.deepEqual(effectiveGovernance(state, modelId), healedForecast);
  assert.equal(manualModelOffline(state, modelId), true);
  assert.equal(getIntegrityExposureView(state, modelId).live.length, 0);
  const cleanHash = canonicalStateHash(state), risk = getModelContainmentRisk(state, modelId, true);
  assert.ok(risk?.afterReturn);
  assert.equal(risk.corruptionBps, 0);
  assert.equal(canonicalStateHash(state), cleanHash);
  state = week(state, [online]).state;
  assert.equal(manualModelOffline(state, modelId), false);
  assert.ok(getIntegrityExposureView(state, modelId).live.some(row => row.source.id === deploymentId));
  const row = getContainmentView(state).models.find(item => item.modelId === modelId);
  const activeRisk = getModelContainmentRisk(state, modelId);
  assert.equal(activeRisk?.forecastGainBps, row?.forecastGainBps);
  assert.deepEqual(activeRisk?.driver, row?.forecastDriver);
});

test('a customer-operated licensed copy still exposes the snapshot after the lab model goes offline', () => {
  const contractId = 'business:vector-studio';
  const license = { kind: 'sign_business_contract' as const, customerId: 'vector-studio', contractKind: 'customer-hosted' as const, modelId };
  let state = week(earnedWorld(), [license]).state;
  for (let index = 0; index < 6 && state.slices.products.commercialContracts[contractId].status === 'building'; index++) {
    state = week(state).state;
  }
  assert.equal(state.slices.products.commercialContracts[contractId].status, 'ready');
  assert.ok(getIntegrityExposureView(state, modelId).pending.some(row => row.source.id === contractId));
  state = week(state, [{ kind: 'set_model_offline', modelId, offline: true }]).state;
  const contract = state.slices.products.commercialContracts[contractId];
  assert.equal(contract.status, 'active');
  assert.equal(contract.lastUsage?.week, state.week);
  assert.equal(manualModelOffline(state, modelId), true);
  const exposure = getIntegrityExposureView(state, modelId);
  assert.ok(exposure.live.some(row => row.source.id === contractId && row.source.customerOperated));
  assert.ok(!exposure.suspended.some(row => row.source.id === contractId));
  assert.match(previewCommand(state, restore).reason?.message ?? '', /customer-hosted license still exposes this snapshot/);
});

test('funded Envoy work raises standing before accepting and reviewing an accord', () => {
  let state = earnedWorld();
  const factionId = 'guardian' as const;
  const owner = state.playerCompanyId, key = factionRelationKey(owner, factionId);
  const channel = { kind: 'open_faction_channel' as const, factionId }, accord = { kind: 'propose_faction_accord' as const, factionId };
  assert.match(previewCommand(state, channel).reason?.message ?? '', /Envoy slot/);
  const report = Object.values(state.slices.models.reports).find(row => row.modelId === modelId && row.suiteId === 'expanded-capabilities-1');
  assert.ok(report);
  const allocation = state.slices.compute.fleets[owner].allocation;
  state = week(state, [{ kind: 'allocate_compute', ...allocation, serving: Math.max(allocation.serving, 120 * U) },
    { kind: 'assign_model_slot', modelId, slotId: 'world.envoy', reportId: report.id, scaleCU: U, oversightBps: 10_000 }]).state;
  assert.ok(getGovernanceSlot(state, owner, 'world.envoy'));
  const standing = state.slices.world.factions.rows.guardian.standing[owner];
  state = week(state, [channel]).state;
  assert.match(previewCommand(state, accord).reason?.message ?? '', /full week/);
  state = week(state).state;
  assert.ok(state.slices.world.factions.rows.guardian.standing[owner] > standing);
  const alignment = state.slices.world.factions.rows.guardian.alignment;
  const signed = week(state, [accord]);
  state = signed.state;
  const record = state.slices.world.factions.accords[key];
  assert.equal(record.commandId, signed.ids[0]);
  assert.equal(record.envoyModelId, modelId);
  for (let i = 0; i < 4; i++) state = week(state).state;
  assert.equal(state.slices.world.factions.rows.guardian.alignment, alignment - 1, 'The exact envoy trails Guardian alignment by more than ten points.');
  assert.equal(state.slices.world.factions.accords[key].lastReviewWeek, state.week);
});

test('one rogue crossing creates its same-week incident and a once-minted behaviour packet at the next Lab boundary', () => {
  const seeded = earnedWorld(), owner = seeded.playerCompanyId;
  // An earned exact model and service are retained; only the distance to the crossing is seeded for this boundary test.
  seeded.slices.world.containment.corruptionBps[modelId] = 7499;
  const crossing = week(seeded).state, containment = crossing.slices.world.containment;
  assert.ok(modelUnavailableReason(crossing, modelId)?.includes('compromised'));
  assert.equal(crossing.slices.products.offers[productId].status, 'active');
  assert.equal(containment.rogueCount[owner], 1);
  assert.ok((containment.last?.escalation ?? 0) >= 15);
  const item = containment.integrityCases.find(row => row.modelId === modelId)!;
  assert.equal(item.week, crossing.week);
  assert.equal(item.mintedPacketId, null);
  const sales = getModelCompromiseSalesAlerts(crossing).find(row => row.modelId === modelId)!;
  assert.equal(sales.crossedWeek, crossing.week);
  const product = sales.products.find(row => row.productId === productId)!;
  assert.deepEqual(product.bindings.map(binding => [binding.modelId, binding.role, binding.affected, binding.serving]), [[modelId, 'primary', true, true]]);
  assert.equal(product.servicePaused, false);
  const invoice = (state: GameState) => state.slices.products.invoices.find(row => row.week === state.week && row.productId === productId);
  assert.deepEqual(product.latestBill, { week: crossing.week, amountCents: invoice(crossing)?.amountCents });
  assert.deepEqual(product.previousBill, { week: seeded.week, amountCents: invoice(seeded)?.amountCents });
  assert.ok(product.latestBill!.amountCents > 0, 'Crossing the corruption threshold alone still permits billed public inference.');
  assert.deepEqual(item.salesImpact?.products, [product]);
  const rogueResults = (state: GameState) => selectWorldResults(state, (...parts) => parts.join(':'))
    .filter(result => result.title === 'Model compromised' && result.sourceId === modelId);
  assert.equal(rogueResults(crossing).length, 1);
  assert.match(rogueResults(crossing)[0].key, /:Model went rogue$/);
  assert.match(rogueResults(crossing)[0].summary, /crossed the corruption threshold in Week 468.*check its current integrity/);
  assert.match(rogueResults(crossing)[0].details[0].value, /Billing down .* compared with Week 467/);
  const alteredSale = structuredClone(crossing);
  alteredSale.slices.world.containment.integrityCases.find(row => row.id === item.id)!.salesImpact!.products[0].latestBill!.amountCents++;
  assert.match(validateState(alteredSale)[0]?.message ?? '', /exact recorded product bill/);
  const oldCase = structuredClone(crossing);
  delete oldCase.slices.world.containment.integrityCases.find(row => row.id === item.id)!.salesImpact;
  assert.equal(validateState(oldCase).length, 0, 'Older crossings had no frozen sales evidence.');
  assert.deepEqual(rogueResults(oldCase)[0].details, []);
  const incident = crossing.slices.fleet.incidents[integrityIncidentId(owner, modelId, crossing.week)];
  assert.equal(incident.type, 'integrity');
  assert.equal(incident.week, crossing.week);
  assert.deepEqual(incident.source, { kind: 'model', modelId });
  const id = integrityPacketId(item.id), minted = week(crossing, [{ kind: 'set_model_offline', modelId, offline: true }]).state;
  const paused = getModelCompromiseSalesAlerts(minted).find(row => row.modelId === modelId)!.products[0];
  assert.equal(paused.servicePaused, true);
  assert.deepEqual(paused.latestBill, { week: minted.week, amountCents: 0 });
  assert.deepEqual(paused.previousBill, product.latestBill);
  assert.deepEqual(rogueResults(minted), rogueResults(crossing), 'The crossing evidence does not inherit later billing or availability.');
  const packet = minted.slices.data.packets[id];
  assert.equal(packet.readyUnits, 40);
  assert.equal(packet.behaviorUnits, 40);
  assert.equal(packet.qualityBps, 8500);
  assert.equal(packet.integrityCase?.modelId, modelId);
  assert.equal(minted.slices.world.containment.integrityCases.find(row => row.id === item.id)?.mintedPacketId, id);
  const after = week(minted).state;
  assert.deepEqual(after.slices.data.packets[id], packet);
  assert.equal(after.slices.world.containment.rogueCount[owner], 1);
  const fabricated = structuredClone(minted);
  fabricated.slices.data.packets[id].integrityCase!.modelId = 'unknown';
  assert.match(validateState(fabricated)[0]?.message ?? '', /Integrity dataset/);
});
