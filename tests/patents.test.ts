import assert from 'node:assert/strict';
import test from 'node:test';
import { CONTENT } from '../src/content/catalog';
import { PATENT_RULES } from '../src/content/patents';
import { RESOURCE_SCALE as U, type CommandPayload, type DomainModule, type GameState } from '../src/contracts/types';
import { advanceWeek, createInitialState, previewCommand, submitCommand, validateState } from '../src/core/engine';
import { createDefaultModules } from '../src/core/foundation-modules';
import { deserializeState, serializeState } from '../src/core/snapshot';
import { mulDiv } from '../src/core/math';
import { getWeeklyBaseCost } from '../src/core/selectors';
import { getRecurringCommitments } from '../src/modules/recurring-commitments';
import { commitPatents, getPatentOverview, licensedResearchToStart, patentFeeCents, patentFeeFactId, patentId, patentLicenceEndedWeek, patentLicenceFactIds, patentResearchCostToBuyer, patentRoyaltyCents } from '../src/modules/patents';
import { lastRoyaltyDefaultWeek, royaltyLimitRejection } from '../src/modules/royalty-limits';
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

test('patent fees and standing royalties follow the published formula', () => {
  // Royalty rule changed in alpha.16: the weekly rate is now 4% of the research fee (was 8%)
  // and a licence lasts at most PATENT_RULES.maxLicenceWeeks weeks (was 26).
  assert.equal(patentFeeCents(700_000), 280_000);
  assert.equal(patentRoyaltyCents(700_000, 10_000_000), mulDiv(700_000, PATENT_RULES.royaltyFeeBps, 10_000));
  assert.equal(patentRoyaltyCents(700_000, 10_000_000), 28_000);
  assert.equal(patentRoyaltyCents(700_000, 1_000_000), PATENT_RULES.minRoyaltyCents);
  assert.equal(patentRoyaltyCents(100_000, 10_000_000), PATENT_RULES.minRoyaltyCents);
});

test('one fee files each non-exclusive patent and a rival licenses only technology it is researching and values', () => {
  let state = readyLab();
  const owner = state.playerCompanyId, atlas = 'rival-atlas', swift = 'rival-swift';
  const root = 'R1', child = 'R7';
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

  // Every rival already knows R1: a licence would give it nothing, so it refuses.
  const known = { kind: 'license_patent_to_rival', patentId: patentId(owner, root), rivalId: swift } as const;
  assert.match(previewCommand(state, known).reason?.message ?? '', /already knows/);
  // Nobody is researching R7 yet: an earlier technology has no track, so no rival wants it.
  const direct = { kind: 'license_patent_to_rival', patentId: id, rivalId: atlas } as const;
  assert.match(previewCommand(state, direct).reason?.message ?? '', /not researching/);
  assert.equal(getPatentOverview(state).own.find(entry => entry.patent.id === id)?.rivals.find(rival => rival.rivalId === atlas)?.interested, false);

  state = planRivalCommands(state, [atlas, swift].map(companyId => ({ companyId, payload: { kind: 'start_research', researchId: child } })));
  state = step(state);
  assert.ok(getPatentOverview(state).own.find(entry => entry.patent.id === id)?.rivals.find(rival => rival.rivalId === atlas)?.interested);
  const quote = previewCommand(state, direct);
  assert.ok(quote.accepted, quote.reason?.message);
  const definition = CONTENT.research.find(row => row.id === child)!;
  const offer = getPatentOverview(state).own.find(entry => entry.patent.id === id)!.rivals.find(rival => rival.rivalId === atlas)!;
  assert.equal(offer.totalCents, offer.royaltyCents! * PATENT_RULES.maxLicenceWeeks);
  assert.equal(offer.ownCostCents, patentResearchCostToBuyer(state, atlas, definition, CONTENT).costCents);
  assert.ok(offer.totalCents! * 10_000 <= offer.ownCostCents! * PATENT_RULES.maxShareOfOwnCostBps, 'The rival pays clearly less than its own research would cost.');
  state = step(queue(state, direct, 'licence-direct'));
  const directId = 'patent-licence:licence-direct';
  const licence = state.slices.research.patentLicences[directId];
  assert.equal(licence.startWeek, state.week + 1);
  assert.equal(licence.termWeeks, PATENT_RULES.maxLicenceWeeks);
  assert.equal(licence.weeksPaid, 0);
  assert.equal(previewCommand(state, direct).reason?.code, 'ALREADY_ACTIVE');
  // The royalty is a known weekly commitment of the licensee from its first week.
  assert.equal(getRecurringCommitments(state, atlas).patentRoyaltyCents, licence.royaltyCents);

  const unfunded = structuredClone(state);
  unfunded.slices.company.companies[atlas].cashCents = 0;
  const defaulted = step(unfunded), unpaid = defaulted.slices.research.patentLicences[directId];
  assert.deepEqual([unpaid.status, unpaid.weeksPaid, unpaid.weeksElapsed], ['defaulted', 0, 1]);
  assert.equal(defaulted.slices.company.postedFacts[patentLicenceFactIds(unpaid, defaulted.week).receipt], undefined);
  assert.equal(patentLicenceEndedWeek(unpaid, patent), defaulted.week);
  // After a missed royalty the same licensee signs nothing new until the cool-down ends.
  assert.equal(lastRoyaltyDefaultWeek(defaulted, atlas), defaulted.week);
  assert.match(royaltyLimitRejection(defaulted, atlas, 1, defaulted.week + 1, CONTENT)?.message ?? '', /missed a royalty/);
  assert.equal(royaltyLimitRejection(state, atlas, 1, state.week + 1, CONTENT), undefined);
  // All royalties together may take only a bounded share of the licensee's other weekly costs.
  assert.equal(royaltyLimitRejection(state, atlas, getWeeklyBaseCost(state, CONTENT, atlas), state.week + 1, CONTENT)?.code, 'CAPACITY_EXCEEDED');

  // The rival compares the whole term's royalties with its own cost of the research; a rival
  // that values the work less than the price declines (shown here with a stricter share).
  const offerSwift = { kind: 'license_patent_to_rival', patentId: id, rivalId: swift } as const;
  const rules = PATENT_RULES as { maxShareOfOwnCostBps: number }, usualShare = rules.maxShareOfOwnCostBps;
  rules.maxShareOfOwnCostBps = 1000;
  try {
    assert.match(previewCommand(state, offerSwift).reason?.message ?? '', /declines/);
  } finally {
    rules.maxShareOfOwnCostBps = usualShare;
  }
  // Swift researches R7 without a licence: near the end it is about to finish it itself, and
  // afterwards it already knows it.
  const refusals = new Set<string>();
  let probe = state;
  for (let week = 0; week < 40 && !probe.slices.research.completedByCompany[swift].includes(child); week++) {
    const reason = previewCommand(probe, offerSwift).reason?.message;
    if (reason) refusals.add(reason);
    probe = step(probe);
  }
  assert.ok([...refusals].some(reason => /about to finish/.test(reason)), [...refusals].join(' | '));
  assert.match(previewCommand(probe, offerSwift).reason?.message ?? '', /already knows/);

  const first = state.slices.research.patentLicences[directId];
  state = step(state);
  const payment = checkPayment(state, directId);
  const project = state.slices.research.projects[payment.projectId!];
  assert.ok(project, 'The licensee’s paid project received the bonus.');
  assert.equal(project.companyId, atlas);
  assert.equal(project.researchId, child);
  assert.ok(payment.computeBonus > 0);
  assert.equal(first.weeksPaid, 0);

  while (state.slices.research.patentLicences[directId].status === 'active') state = step(state);
  const closed = state.slices.research.patentLicences[directId];
  assert.equal(closed.status, 'complete');
  assert.equal(closed.weeksPaid, PATENT_RULES.maxLicenceWeeks);
  assert.equal(closed.earnedCents, PATENT_RULES.maxLicenceWeeks * licence.royaltyCents);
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
  // The player buys under the same rules: no licence for a technology it already knows.
  assert.match(previewCommand(sameTechnology, { kind: 'buy_patent_licence', patentId: patentId(atlas, root) }).reason?.message ?? '', /already knows/);
});

test('a rival that accepts a licence starts the licensed research so the licence is used', () => {
  let state = readyLab();
  const owner = state.playerCompanyId, atlas = 'rival-atlas', child = 'R7', id = patentId(owner, child);
  state = discover(discover(state, 'R1'), child);
  state = step(queue(state, { kind: 'file_patent', researchId: child }, 'file-r7'));
  state = planRivalCommands(state, [{ companyId: atlas, payload: { kind: 'start_research', researchId: child } }]);
  state = step(state);
  state = step(queue(state, { kind: 'license_patent_to_rival', patentId: id, rivalId: atlas }, 'licence-r7'));
  // The rival cancels its project; with an active licence and no project, its own planner restarts it.
  const project = Object.values(state.slices.research.projects).find(row => row.companyId === atlas && row.researchId === child)!;
  state = step(planRivalCommands(state, [{ companyId: atlas, payload: { kind: 'cancel_research_job', jobId: project.id } }]));
  assert.equal(licensedResearchToStart(state, atlas), child);
  const rival = state.slices.markets.rivals[atlas];
  rival.nextPlanWeek = state.week;
  state = step(state);
  assert.ok(state.queuedCommands.some(command => command.companyId === atlas && command.payload.kind === 'start_research'
    && command.payload.researchId === child) || Object.values(state.slices.research.projects).some(row => row.companyId === atlas
    && row.researchId === child && row.status === 'running'), 'The licensee restarted the licensed research.');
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
