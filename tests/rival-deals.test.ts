import test from 'node:test';
import assert from 'node:assert/strict';
import { CONTENT } from '../src/content/catalog';
import type { CommandPayload, DomainModule, GameState } from '../src/contracts/types';
import { RESOURCE_SCALE as U } from '../src/contracts/types';
import { advanceWeek, createInitialState, previewCommand, submitCommand, validateState } from '../src/core/engine';
import { createDefaultModules } from '../src/core/foundation-modules';
import { deserializeState, serializeState } from '../src/core/snapshot';
import { licenseRoyalty, rivalLicenseFactIds, rivalRackFactIds, rackSalePrice } from '../src/modules/rival-deals';
import { RIVAL_DEAL_RULES } from '../src/content/rival-deals';
import { canonicalStateHash } from '../src/core/canonical';
import { emptyRoleAllocation } from '../src/modules/workforce';

function submit(state: GameState, payload: CommandPayload, id: string): GameState {
  const result = submitCommand(state, payload, CONTENT, id);
  assert.ok(result.accepted, result.reason?.message);
  return result.state;
}

function step(state: GameState, modules?: readonly DomainModule[]): GameState {
  const result = advanceWeek(state, CONTENT, modules);
  assert.ok(result.accepted, result.reason?.message);
  return result.state;
}

function opening() {
  const state = createInitialState();
  state.slices.company.companies[state.playerCompanyId].cashCents = 10_000_000;
  return state;
}

test('a surplus rack sale settles once and the rival commissions the purchased hardware', () => {
  let state = opening();
  const player = state.playerCompanyId, buyer = 'rival-harbor';
  state = submit(state, { kind: 'order_rack', hardwareId: 'general', location: 'colocation' }, 'surplus-hardware');
  const rackId = 'rack-surplus-hardware';
  while (state.slices.compute.racks[rackId]?.status !== 'inventory') state = step(state);

  const price = rackSalePrice(state.slices.compute.racks[rackId]);
  const payload = { kind: 'sell_rack_to_rival', rackId, rivalId: buyer } as const;
  assert.equal(previewCommand(state, { ...payload, rivalId: 'unlisted-buyer' }).accepted, false);
  state = submit(state, payload, 'rival-hardware-sale');
  assert.equal(previewCommand(state, { kind: 'install_rack', rackId }).accepted, false);
  assert.equal(previewCommand(state, { ...payload, rivalId: 'rival-atlas' }).accepted, false);
  state = step(state);

  const sale = state.slices.compute.rivalRackSales![rackId], { receipt, payment } = rivalRackFactIds(sale);
  assert.equal(sale.settled, true);
  assert.equal(state.slices.compute.racks[rackId].companyId, buyer);
  assert.equal(state.slices.compute.fleets[player].inventory[rackId], undefined);
  assert.equal(state.slices.compute.fleets[buyer].inventory[rackId].cu, 8 * U);
  assert.equal(state.slices.compute.fleets[buyer].ownedCU, 0);
  assert.equal(state.slices.company.ledger.find(fact => fact.id === receipt)?.amountCents, price);
  assert.equal(state.slices.company.ledger.find(fact => fact.id === payment)?.paidCents, price);

  for (let remaining = 12; remaining && state.slices.compute.racks[rackId].status !== 'installed'; remaining--) state = step(state);
  assert.equal(state.slices.compute.racks[rackId].status, 'installed');
  assert.equal(state.slices.compute.fleets[buyer].ownedCU, 8 * U);
  assert.equal(state.slices.company.ledger.filter(fact => fact.id === receipt).length, 1);
  assert.ok(deserializeState(serializeState(state)).ok);
  const invalid = structuredClone(state);
  invalid.slices.compute.rivalRackSales![rackId].priceCents++;
  assert.ok(validateState(invalid).length > 0);
  const resold = structuredClone(state);
  resold.slices.compute.rivalRackSales![rackId].priceCents = resold.slices.compute.racks[rackId].purchaseCents + 1;
  assert.ok(validateState(resold).some(reason => /rack transfer/.test(reason.message)), 'a resale above what the rack cost is refused');
});

test('licensing a discovery earns paired royalties only when a funded rival gains real research progress', () => {
  let state = opening();
  const owner = state.playerCompanyId, buyer = 'rival-atlas';
  const researchId = 'R1A', original = CONTENT.research.find(method => method.id === researchId)!;
  for (const rival of Object.values(state.slices.markets.rivals)) rival.nextPlanWeek = 1000;
  state.slices.company.founderAssignments[owner] = { ...emptyRoleAllocation(), research: U };
  state.slices.compute.fleets[owner].allocation = { serving: 0, development: 0, research: 4 * U };
  state.slices.compute.fleets[buyer].allocation = { serving: 12 * U, development: 2 * U, research: U };
  if (!state.slices.research.completedByCompany[owner].includes('R1')) {
    state = submit(state, { kind: 'start_research', researchId: 'R1' }, 'player-prerequisite');
    for (let i = 0; i < 12 && !state.slices.research.completedByCompany[owner].includes('R1'); i++) state = step(state);
  }
  state = submit(state, { kind: 'start_research', researchId }, 'player-discovery');
  for (let i = 0; i < 12 && !state.slices.research.completedByCompany[owner].includes(researchId); i++) state = step(state);
  assert.ok(state.slices.research.completedByCompany[owner].includes(researchId));

  const rivalController: DomainModule = { id: 'fixture-rival-controller', owns: ['markets'], handlers: { plan: () => ({
    commands: [{ companyId: buyer, payload: { kind: 'start_research', researchId } }],
  }) } };
  const makeRivalChooseResearch = [...createDefaultModules(CONTENT).filter(module => !module.owns.includes('markets')), rivalController];
  state = step(state, makeRivalChooseResearch);
  state = step(state);
  const rivalProject = Object.values(state.slices.research.projects).find(project => project.companyId === buyer && project.researchId === researchId);
  assert.ok(rivalProject);
  assert.ok(rivalProject.completedWork < rivalProject.requiredWork);
  const projectId = rivalProject.id;
  const baseline = step(state), beforeLicense = state;
  state = step(submit(state, { kind: 'license_research_to_rival', projectId }, 'rival-method-license'));
  const license = state.slices.research.rivalLicenses![projectId];
  const completion = state.slices.research.projects[projectId].completedWork;
  assert.ok(completion > baseline.slices.research.projects[projectId].completedWork);
  const ids = rivalLicenseFactIds(license, state.week);
  const price = licenseRoyalty(original.feeCents);
  assert.equal(state.slices.company.ledger.find(fact => fact.id === ids.receipt)?.amountCents, price);
  assert.equal(state.slices.company.ledger.find(fact => fact.id === ids.payment)?.paidCents, price);
  assert.equal(previewCommand(state, { kind: 'license_research_to_rival', projectId }).accepted, false);
  assert.ok(deserializeState(serializeState(state)).ok);
  const invalid = structuredClone(state);
  invalid.slices.research.rivalLicenses![projectId].payments[0].computeBonus = rivalProject.requiredWork;
  assert.ok(validateState(invalid).length > 0);

  // The license keeps the term it was sold for when the license table changes; one sold now
  // gets the new term.
  assert.equal(license.termWeeks, RIVAL_DEAL_RULES.licenseWeeks);
  const rules = RIVAL_DEAL_RULES as { licenseWeeks: number }, sold = rules.licenseWeeks;
  try {
    rules.licenseWeeks = 1;
    assert.deepEqual(validateState(state), []);
    const next = step(state), kept = next.slices.research.rivalLicenses![projectId];
    assert.equal(kept.termWeeks, sold);
    assert.ok(kept.payments.some(payment => payment.week === next.week), 'a royalty is still due in the second week of the four-week term');
    const later = step(submit(beforeLicense, { kind: 'license_research_to_rival', projectId }, 'rival-method-license'));
    assert.equal(later.slices.research.rivalLicenses![projectId].termWeeks, 1);
  } finally { rules.licenseWeeks = sold; }

  // An alpha.3 save, which did not store the term, is backfilled with alpha.3's four weeks.
  const old = structuredClone(state);
  delete (old.slices.research.rivalLicenses![projectId] as { termWeeks?: number }).termWeeks;
  old.contentVersion = '1.0.0-alpha.3'; old.buildVersion = '1.0.0-alpha.3';
  const loaded = deserializeState(JSON.stringify({ format: 'frontier-lab', schemaVersion: old.schemaVersion, contentVersion: old.contentVersion, checksum: canonicalStateHash(old), state: old }));
  assert.ok(loaded.ok, loaded.ok ? '' : loaded.error);
  assert.deepEqual(loaded.state.slices.research, state.slices.research);
});
