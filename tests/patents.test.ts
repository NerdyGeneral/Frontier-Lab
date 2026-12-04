import assert from 'node:assert/strict';
import test from 'node:test';
import { CONTENT } from '../src/content/catalog';
import { PATENT_RULES } from '../src/content/patents';
import { RESOURCE_SCALE as U, type CommandPayload, type DomainModule, type GameState } from '../src/contracts/types';
import { advanceWeek, createInitialState, previewCommand, submitCommand, validateState } from '../src/core/engine';
import { createDefaultModules } from '../src/core/foundation-modules';
import { deserializeState, serializeState } from '../src/core/snapshot';
import { commitPatents, getPatentOverview, patentFeeCents, patentFeeFactId, patentId, patentLicenceEndedWeek, patentLicenceFactIds, patentRoyaltyCents } from '../src/modules/patents';
import { buyerBudget } from '../src/modules/rival-deals';
import { emptyRoleAllocation } from '../src/modules/workforce';

function readyLab(): GameState {
  const state = createInitialState(), owner = state.playerCompanyId;
  state.slices.company.companies[owner].cashCents = 10_000_000;
  state.slices.company.founderAssignments[owner] = { ...emptyRoleAllocation(), research: U };
  state.slices.compute.fleets[owner].allocation = { serving: 0, development: 0, research: 4 * U };
  for (const rival of Object.values(state.slices.markets.rivals)) {
    rival.nextPlanWeek = 1000;
    state.slices.compute.fleets[rival.companyId].allocation.research = U / 4;
    state.slices.company.founderAssignments[rival.companyId].research = U / 4;
  }
  for (const member of Object.values(state.slices.company.staff)) member.assignedFte = U / 4;
  return state;
}

function queue(state: GameState, payload: CommandPayload, id: string): GameState {
  const result = submitCommand(state, payload, CONTENT, id);
  assert.ok(result.accepted, result.reason?.message);
  return result.state;
}

function step(state: GameState, modules?: readonly DomainModule[]): GameState {
  const result = advanceWeek(state, CONTENT, modules, { recover: false });
  assert.ok(result.accepted, result.reason?.message);
  return result.state;
}

function discover(state: GameState, researchId: string): GameState {
  if (state.slices.research.completedByCompany[state.playerCompanyId].includes(researchId)) return state;
  state = queue(state, { kind: 'start_research', researchId }, `discover-${researchId}`);
  for (let week = 0; week < 16 && !state.slices.research.completedByCompany[state.playerCompanyId].includes(researchId); week++) {
    state = step(state);
  }
  assert.ok(state.slices.research.completedByCompany[state.playerCompanyId].includes(researchId));
  return state;
}

function planRivalCommands(state: GameState, proposals: { companyId: string; payload: CommandPayload }[]): GameState {
  const plan: DomainModule = { id: 'patent-fixture-rival-plan', owns: ['markets'], handlers: { plan: () => ({ commands: proposals }) } };
  return step(state, [...createDefaultModules(CONTENT).filter(module => !module.owns.includes('markets')), plan]);
}

function checkPayment(state: GameState, recordId: string) {
  const licence = state.slices.research.patentLicences[recordId], row = licence.payments.at(-1)!;
  const { payment, receipt } = patentLicenceFactIds(licence, state.week);
  const paid = state.slices.company.ledger.find(fact => fact.id === payment);
  const earned = state.slices.company.ledger.find(fact => fact.id === receipt);
  assert.deepEqual([paid?.companyId, paid?.paidCents, paid?.unpaidCents], [licence.licenseeId, licence.royaltyCents, 0]);
  assert.deepEqual([earned?.companyId, earned?.paidCents], [licence.licensorId, licence.royaltyCents]);
  assert.equal(row.week, state.week);
  return row;
}

test('patent fees and standing royalties match the published financial example', () => {
  assert.equal(patentFeeCents(700_000), 280_000);
  assert.equal(patentRoyaltyCents(700_000, 10_000_000), 30_000);
  assert.equal(patentRoyaltyCents(700_000, 1_000_000), 8_000);
  assert.equal(patentRoyaltyCents(100_000, 10_000_000), 8_000);
});

test('one fee files each non-exclusive patent and ordinary licences pay for direct, dependent and idle research', () => {
  let state = readyLab();
  const owner = state.playerCompanyId, atlas = 'rival-atlas', swift = 'rival-swift';
  const root = 'R1', child = 'R1A';
  assert.equal(previewCommand(state, { kind: 'file_patent', researchId: child }).accepted, false);
  state = discover(discover(state, root), child);
  const file = { kind: 'file_patent', researchId: child } as const;
  const preview = previewCommand(state, file), id = patentId(owner, child);
  assert.ok(preview.accepted);
  state = queue(state, file, 'file-direct-patent');
  assert.equal(previewCommand(state, file).reason?.code, 'ALREADY_ACTIVE');
  state = step(queue(state, { kind: 'file_patent', researchId: root }, 'file-parent-patent'));
  const patent = state.slices.research.patents[id];
  assert.equal(patent.expiresWeek, patent.filedWeek + 156);
  assert.equal(patent.feeCents, preview.upfrontCostCents);
  assert.equal(state.slices.company.ledger.find(fact => fact.id === patentFeeFactId(id))?.paidCents, patent.feeCents);
  assert.equal(previewCommand(state, file).reason?.code, 'ALREADY_ACTIVE');

  const direct = { kind: 'license_patent_to_rival', patentId: id, rivalId: atlas } as const;
  const dependent = { kind: 'license_patent_to_rival', patentId: patentId(owner, root), rivalId: swift } as const;
  assert.ok(getPatentOverview(state).own.find(entry => entry.patent.id === id)?.rivals.find(rival => rival.rivalId === atlas)?.interested);
  state = queue(state, direct, 'licence-direct');
  assert.equal(previewCommand(state, direct).reason?.code, 'ALREADY_ACTIVE');
  state = step(queue(state, dependent, 'licence-dependent'));
  const directId = 'patent-licence:licence-direct', dependentId = 'patent-licence:licence-dependent';
  const licence = state.slices.research.patentLicences[directId];
  assert.equal(licence.startWeek, state.week + 1);
  assert.equal(licence.termWeeks, 26);
  assert.equal(licence.weeksPaid, 0);

  const unfunded = structuredClone(state);
  unfunded.slices.company.companies[atlas].cashCents = 0;
  const defaulted = step(unfunded), unpaid = defaulted.slices.research.patentLicences[directId];
  assert.deepEqual([unpaid.status, unpaid.weeksPaid, unpaid.weeksElapsed], ['defaulted', 0, 1]);
  assert.equal(defaulted.slices.company.postedFacts[patentLicenceFactIds(unpaid, defaulted.week).receipt], undefined);
  assert.equal(patentLicenceEndedWeek(unpaid, patent), defaulted.week);

  state = planRivalCommands(state, [atlas, swift].map(companyId => ({ companyId, payload: { kind: 'start_research', researchId: child } })));
  const idle = checkPayment(state, directId);
  assert.deepEqual([idle.projectId, idle.computeBonus, idle.staffBonus], [null, 0, 0]);
  checkPayment(state, dependentId);
  assert.equal(state.queuedCommands.filter(command => [atlas, swift].includes(command.companyId)).length, 2);
  state = step(state);
  for (const [key, buyer] of [[directId, atlas], [dependentId, swift]]) {
    const payment = checkPayment(state, key);
    const project = state.slices.research.projects[payment.projectId!];
    assert.ok(project, 'A relevant paid project received the bonus.');
    assert.equal(project.companyId, buyer);
    assert.equal(project.researchId, child);
    assert.equal(payment.computeBonus, U / 8);
    assert.ok(payment.staffBonus > 0);
  }

  for (let weeks = 2; weeks < 26; weeks++) state = step(state);
  const closed = state.slices.research.patentLicences[directId];
  assert.equal(closed.status, 'complete');
  assert.equal(closed.weeksPaid, 26);
  assert.equal(closed.earnedCents, 26 * licence.royaltyCents);
  assert.equal(patentLicenceEndedWeek(closed, patent), state.week);
  assert.equal(state.slices.company.postedFacts[patentLicenceFactIds(closed, closed.startWeek).receipt], undefined);
  assert.equal(state.slices.company.postedFacts[patentFeeFactId(id)], true);
  assert.equal(previewCommand(state, direct).reason?.code, 'ALREADY_ACTIVE');
  const restored = deserializeState(serializeState(state));
  assert.ok(restored.ok, restored.ok ? undefined : restored.error);
  assert.deepEqual(restored.state.slices.research.patentLicences, state.slices.research.patentLicences);
  const invalid = structuredClone(state);
  invalid.slices.research.patentLicences[directId].earnedCents++;
  assert.ok(validateState(invalid).some(reason => /royalty total/.test(reason.message)));

  const sameTechnology = step(planRivalCommands(state, [{ companyId: atlas, payload: { kind: 'file_patent', researchId: root } }]));
  assert.ok(sameTechnology.slices.research.patents[patentId(owner, root)]);
  assert.ok(sameTechnology.slices.research.patents[patentId(atlas, root)]);
  assert.ok(getPatentOverview(sameTechnology, CONTENT, patentId(atlas, root)).rival.find(entry => entry.patent.companyId === atlas));
});

test('a rival patent can be bought with the same budget terms and stops at expiry', () => {
  const rules = PATENT_RULES as { termWeeks: number }, usualTerm = rules.termWeeks;
  rules.termWeeks = 4;
  try {
    let state = readyLab();
    const owner = state.playerCompanyId, atlas = 'rival-atlas';
    state = planRivalCommands(state, [{ companyId: atlas, payload: { kind: 'file_patent', researchId: 'R1' } }]);
    state = step(state);
    const id = patentId(atlas, 'R1');
    const patent = state.slices.research.patents[id], purchase = { kind: 'buy_patent_licence', patentId: id } as const;
    assert.ok(patent, 'The rival filed its ordinary paid patent command.');
    const definition = CONTENT.research.find(row => row.id === 'R1')!;
    const expected = patentRoyaltyCents(definition.feeCents, buyerBudget(state, owner, CONTENT));
    const quote = previewCommand(state, purchase);
    assert.ok(quote.accepted, quote.reason?.message);
    assert.equal(quote.weeklyCostDeltaCents, expected);
    state = step(queue(state, purchase, 'buy-rival-licence'));
    const licenceId = 'patent-licence:buy-rival-licence', licence = state.slices.research.patentLicences[licenceId];
    assert.equal(licence.termWeeks, 2);
    assert.equal(licence.royaltyCents, expected);
    assert.equal(licence.licenseeId, owner);
    assert.equal(licence.licensorId, atlas);
    state = queue(state, { kind: 'allocate_compute', serving: 0, development: 0, research: U }, 'limited-licence-compute');
    state = step(queue(state, { kind: 'start_research', researchId: 'R1' }, 'licensed-discovery'));
    assert.ok(checkPayment(state, licenceId).computeBonus > 0);
    state = step(state);
    assert.equal(state.slices.research.patentLicences[licenceId].status, 'complete');
    assert.equal(state.week, patent.expiresWeek - 1);

    const extended = structuredClone(state.slices.research);
    extended.patentLicences[licenceId].termWeeks = 3;
    extended.patentLicences[licenceId].status = 'active';
    assert.equal(commitPatents(extended, patent.expiresWeek).length, 2);
    assert.equal(extended.patentLicences[licenceId].status, 'patent-expired');
    assert.equal(patentLicenceEndedWeek(extended.patentLicences[licenceId], patent), patent.expiresWeek);

    state = step(state);
    assert.equal(state.slices.research.patents[id].status, 'expired');
    assert.equal(state.slices.research.patentLicences[licenceId].weeksPaid, 2);
    assert.equal(previewCommand(state, purchase).accepted, false);
  } finally {
    rules.termWeeks = usualTerm;
  }
});
