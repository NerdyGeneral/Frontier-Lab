import assert from 'node:assert/strict';
import test from 'node:test';
import { CONTENT } from '../src/content/catalog';
import { JURISDICTIONS } from '../src/content/governance/jurisdictions';
import { RESOURCE_SCALE as U, type CommandPayload, type GameCommand, type GameState, type ModuleContext, type ResourceGrant } from '../src/contracts/types';
import { applyGovernmentCommand, getGovernmentView, governanceCommit, governancePlan, governanceReserve, governanceResolve, governmentModelAccessBps,
  quoteGovernmentCommand, tenderBidEstimate, validateGovernmentCommand } from '../src/modules/world-government';
import { applyPriorConsortiumMatching } from '../src/modules/world-consortiums';
import { createPlayerOnlyState } from './fixtures/player-only';

function context(week: number, phase: ModuleContext['phase'], computeGrants: ResourceGrant[] = []): ModuleContext {
  return { week, phase, content: CONTENT, facts: [], resources: { requests: [], computeGrants, staffGrants: [] }, random: { draw: () => assert.fail('Government decisions are deterministic.') } };
}

function command(game: GameState, id: string, payload: CommandPayload, week = game.week + 1): GameCommand {
  return { id, companyId: game.playerCompanyId, issuedForWeek: week, payload };
}

/** Explicit outcomes isolate authority math from model training and report generation. */
function measuredFixture() {
  const game = createPlayerOnlyState(), world = game.slices.world, companyId = game.playerCompanyId;
  world.unlockedWeek = 0;
  game.week = 2;
  const model = game.slices.models.versions[CONTENT.seedModel.id];
  model.family = 'frontier'; model.status = 'evaluated';
  model.capabilityBps = { conversation: 8200, documents: 8000, coding: 8100, tools: 7900 };
  model.advancedCapabilities = { reasoning: 7000, longContext: 6500, multimodal: 0 };
  model.reliabilityBps = 9500;
  const [baselineId, auditId, workloadId] = (['expanded-capabilities-1', 'character-audit-1', 'workload-slices-1'] as const).map(suiteId => {
    const id = `evaluation-${suiteId}`, reportId = `report-${id}`;
    game.commandReceipts[suiteId] = { id: suiteId, week: 1, status: 'accepted' };
    game.slices.models.evaluationRuns[id] = { id, reportId, suiteId, modelId: model.id, companyId, status: 'complete', startedWeek: 1, completedWeek: 1,
      requiredWork: U, completedWork: U, requiredStaff: U, completedStaff: U, lastProgress: U, lastBottleneck: '' };
    game.slices.models.reports[reportId] = { id: reportId, suiteId, modelId: model.id, companyId, week: 1, heldOut: true,
      capabilityBps: { ...model.capabilityBps }, reliabilityBps: model.reliabilityBps, cases: [], passedCases: 0, basicChatEligible: false };
    return reportId;
  });
  const trueStats = { alignment: 9100, robustness: 8400, corrigibility: 9100, autonomy: 6900, strategy: 7900 };
  const measured = { ...trueStats, integrity: 8000, containment: 8800, goalStability: 9100, opacity: 1000 };
  const casesByStat = { alignment: 100, robustness: 100, corrigibility: 100, autonomy: 100, strategy: 100 };
  const passedByStat = { alignment: 91, robustness: 84, corrigibility: 91, autonomy: 69, strategy: 79 };
  game.slices.models.characterTests['evaluation-character-audit-1'] = {
    admission: { kind: 'character-audit', protocol: 'character-audit-1', baselineReportId: baselineId, modelFingerprint: model.identityFingerprint,
      forecast: measured, evidenceKey: 'test-audit', casesByStat, trueStats,
      derivation: { policyBps: 7000, calibrationBps: 8700, instructionBps: 9000, goalStabilityDeltaBps: 0, opacityDeltaBps: 0 } },
    result: { kind: 'character-audit', forecast: measured, measured, casesByStat, passedByStat },
  };
  return { game, world, companyId, model, auditId, workloadId };
}

function grantWork(id: string, work: number): ResourceGrant {
  return { requestId: id, poolId: 'general-cloud', physicalCUw: work, hardwareEffectiveCUw: work, memoryMU: 0 };
}

test('certification uses exact paid evidence and a grant leaves the operating revenue ledger untouched', () => {
  const { game, world, model, companyId, auditId, workloadId } = measuredFixture();
  const cert = command(game, 'certify-pacific', { kind: 'certify_model', jurisdictionId: 'pacific', modelId: model.id });
  game.slices.models.reports[workloadId].scenarioStart = true;
  assert.match(validateGovernmentCommand(game, cert, CONTENT)?.message ?? '', /Workload slices evaluation/);
  delete game.slices.models.reports[workloadId].scenarioStart;
  assert.equal(validateGovernmentCommand(game, cert, CONTENT), undefined);
  assert.equal(governmentModelAccessBps(game, companyId, model.id), 7615);
  assert.equal(quoteGovernmentCommand(game, cert, CONTENT).upfrontCostCents, 100_000);
  const paid = applyGovernmentCommand(game, cert, world, CONTENT);
  assert.equal(paid.facts?.[0].category, 'operating');
  assert.equal(getGovernmentView(game, 'pacific').certificates[0].auditReportId, auditId);
  assert.equal(governmentModelAccessBps(game, companyId, model.id), 8875);
  const grant = command(game, 'grant-pacific', { kind: 'claim_government_grant', jurisdictionId: 'pacific', modelId: model.id });
  const budget = world.governance.jurisdictions.pacific.budgetCents;
  assert.equal(validateGovernmentCommand(game, grant, CONTENT), undefined);
  const grantFact = applyGovernmentCommand(game, grant, world, CONTENT).facts![0];
  assert.deepEqual([grantFact.category, grantFact.kind, grantFact.amountCents], ['financing', 'receipt', 600_000]);
  assert.equal(world.governance.jurisdictions.pacific.budgetCents, budget - 600_000);
  assert.match(validateGovernmentCommand(game, grant, CONTENT)?.message ?? '', /already claimed/);
  world.governance.jurisdictions.pacific.proposal = { level: 2, announcedWeek: 2, effectiveWeek: 4 };
  game.week = 4;
  governanceCommit(game, world, context(4, 'commit'));
  assert.equal(getGovernmentView(game, 'pacific').certificates[0].status, 'suspended');
  assert.equal(governmentModelAccessBps(game, companyId, model.id), 7615);
});

test('public readiness and aid use the authored budget, and high pressure gives two weeks’ notice', () => {
  const { game, world } = measuredFixture();
  const district = world.governance.jurisdictions.atlantic;
  world.containment.threat = { id: 'test-threat', origin: 'external', sourceModelId: null, sourceCompanyId: null, factionId: null, strength: 40, startWeek: 1 };
  governanceResolve(game, world, context(1, 'resolve'));
  assert.deepEqual(district.last, { week: 1, defenceCU: 0, developmentCU: 18, costCents: 144_000, aid: 0 });
  assert.equal(district.readinessBps, 6180);
  governanceResolve(game, world, context(2, 'resolve'));
  assert.equal(district.last!.defenceCU, 6);
  assert.equal(district.last!.aid, 2);
  world.pressureBps = 4000;
  governancePlan(game, world, context(6, 'plan'));
  assert.deepEqual(district.proposal, { level: 1, announcedWeek: 6, effectiveWeek: 8 });
  governanceCommit(game, world, context(7, 'commit'));
  assert.equal(district.level, 0);
  governanceCommit(game, world, context(8, 'commit'));
  assert.equal(district.level, 1);
});

test('closing-week bids compete before escrow and a fully delivered tender pays once', () => {
  const { game, world, model, companyId } = measuredFixture();
  applyGovernmentCommand(game, command(game, 'certify-tender', { kind: 'certify_model', jurisdictionId: 'atlantic', modelId: model.id }), world, CONTENT);
  game.week = 6;
  governanceCommit(game, world, context(6, 'commit'));
  const tender = Object.values(world.governance.tenders).find(row => row.jurisdictionId === 'atlantic')!;
  assert.deepEqual([tender.kind, tender.openedWeek, tender.closesWeek, tender.ceilingCents], ['research', 6, 8, 1_000_000]);
  game.week = 7;
  const bid = command(game, 'last-bid', { kind: 'bid_tender', tenderId: tender.id, modelId: model.id, priceBps: 8500 });
  assert.equal(validateGovernmentCommand(game, bid, CONTENT), undefined);
  assert.deepEqual(tenderBidEstimate(game, tender.id, companyId, model.id, 8500), {
    amountCents: 850_000, fitBps: 7930, analystFitBps: 0, priceScoreBps: 5000, scoreBps: 5465,
  });
  game.week = 8;
  governanceCommit(game, world, context(8, 'commit'));
  assert.equal(tender.status, 'open');
  applyGovernmentCommand(game, bid, world, CONTENT);
  const budget = world.governance.jurisdictions.atlantic.budgetCents;
  const reserve = governanceReserve(game, world, context(8, 'reserve'));
  assert.equal(tender.award?.amountCents, 850_000);
  assert.equal(world.governance.jurisdictions.atlantic.budgetCents, budget - 850_000);
  const request = reserve.workRequests![0];
  assert.deepEqual([request.normalizedWorkCUw, request.staffDemand?.[0].staffWeeks], [2 * U, U / 2]);
  const grant = grantWork(request.id, 2 * U);
  const settlements = Array.from({ length: 7 }, (_, index) => governanceResolve(game, world, context(8 + index, 'resolve', [grant])));
  assert.equal(tender.status, 'delivered');
  assert.equal(tender.award!.deliveredWeek, 13);
  assert.deepEqual(settlements.flatMap(result => result.facts ?? []).map(fact => [fact.category, fact.amountCents]), [['revenue', 850_000]]);

  game.week = 19;
  governanceCommit(game, world, context(19, 'commit'));
  const second = Object.values(world.governance.tenders).find(row => row.jurisdictionId === 'atlantic' && row.id !== tender.id)!;
  assert.equal(second.kind, 'operations');
  game.week = second.closesWeek;
  applyGovernmentCommand(game, command(game, 'next-bid', { kind: 'bid_tender', tenderId: second.id, modelId: model.id, priceBps: 8500 }, game.week), world, CONTENT);
  const secondGrant = governanceReserve(game, world, context(game.week, 'reserve')).workRequests![0];
  governanceResolve(game, world, context(game.week, 'resolve', [grantWork(secondGrant.id, U)]));
  assert.deepEqual([second.award!.companyPoints, second.award!.partnerPoints], [6, 3]);
  applyGovernmentCommand(game, command(game, 'pause-delivery', { kind: 'set_tender_programme_paused', tenderId: second.id, paused: true }), world, CONTENT);
  for (let index = 1; index < 8; index++) governanceResolve(game, world, context(game.week + index, 'resolve'));
  assert.equal(second.status, 'delivering');
  const jurisdiction = world.governance.jurisdictions.atlantic, beforeForfeiture = jurisdiction.budgetCents;
  assert.deepEqual(governanceResolve(game, world, context(game.week + 8, 'resolve')).facts, []);
  assert.equal(second.status, 'forfeited');
  assert.equal(jurisdiction.budgetCents, beforeForfeiture + second.award!.amountCents + JURISDICTIONS.atlantic.appropriationCents - jurisdiction.last!.costCents);
});

test('consortium terms spend only matched local work and credit it before the following reservation', () => {
  const { game, world, model, companyId } = measuredFixture();
  applyGovernmentCommand(game, command(game, 'certify-consortium', { kind: 'certify_model', jurisdictionId: 'pacific', modelId: model.id }), world, CONTENT);
  world.governance.jurisdictions.pacific.readinessBps = 6000;
  const join = command(game, 'join-open', { kind: 'join_consortium', consortiumId: 'open-systems', modelId: model.id });
  assert.equal(validateGovernmentCommand(game, join, CONTENT), undefined);
  const receipt = applyGovernmentCommand(game, join, world, CONTENT);
  assert.equal(receipt.facts?.[0].amountCents, 260_000);
  const id = 'local-compute', research = game.slices.research;
  research.projects[id] = { id, companyId, researchId: 'R2', startedWeek: 1, requiredWork: 12 * U, completedWork: 3 * U,
    requiredStaff: U, completedStaff: 0, role: 'research', status: 'running', lastProgress: 3 * U, lastBottleneck: '', feeCents: 0 };
  governanceResolve(game, world, context(2, 'resolve', [grantWork(`${id}:work`, 3 * U)]));
  assert.equal(research.projects[id].completedWork, 3 * U);
  assert.deepEqual(world.consortiums[companyId].last?.byProject, { [id]: 1.5 * U });
  assert.equal(world.consortiums[companyId].matchedCUw, 1.5 * U);
  applyPriorConsortiumMatching(game, research, 3);
  assert.equal(research.projects[id].completedWork, 4.5 * U);
});
