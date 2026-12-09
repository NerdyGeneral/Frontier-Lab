import assert from 'node:assert/strict';
import test from 'node:test';
import { CONTENT } from '../src/content/catalog';
import { FAB_TYPES } from '../src/content/industry/fabs';
import { ERA_OPERATIONS_LIMITS } from '../src/content/era-operations';
import { HARDWARE_TIER_RULES } from '../src/content/research-era-rules';
import { CAPSTONE_TECHNOLOGY_ID, ERA_TECHNOLOGIES, RESEARCH_ERAS, technologyOf } from '../src/content/research-eras';
import type { EraId, FrontierReportReceipt, OperationsModifierKey, TechnologyEffect } from '../src/contracts/research-eras';
import type { EvaluationReport, GameState, HardwareRack } from '../src/contracts/types';
import { RESOURCE_SCALE as U } from '../src/contracts/types';
import type { FastFabricProject } from '../src/contracts/wave4-hardware';
import { getComputePools, getPoolMultiplierBps, getSiteEnvelope } from '../src/modules/compute-pools';
import { eraOperationsModifiers, NEUTRAL_OPERATIONS, researchTreeComplete } from '../src/modules/era-technology-effects';
import { companyEnergyBasisBps } from '../src/modules/industry-energy';
import { fabOrderTerms, fabWeeklyWork } from '../src/modules/industry-fabs';
import { DEFAULT_MODEL_DESIGN, getModelDesignForecast } from '../src/modules/model-design';
import { eraRequirementText, openResearchEra, qualifyResearchGate, researchHardwareTier } from '../src/modules/research-gates';
import { getEraJourney } from '../src/core/studio-journey';
import { createPlayerOnlyState } from './fixtures/player-only';

const ERAS = [2, 3, 4, 5, 6, 7] as const;
const other = 'company-without-research';

function knowing(...ids: string[]) {
  const state = createPlayerOnlyState();
  const known = new Set<string>();
  const add = (id: string) => {
    if (known.has(id)) return;
    known.add(id);
    CONTENT.research.find(row => row.id === id)?.requires.forEach(add);
  };
  ids.forEach(add);
  state.slices.research.completedByCompany[state.playerCompanyId] = [...known];
  return { state, owner: state.playerCompanyId };
}

function operationsRow(key: OperationsModifierKey) {
  return ERA_TECHNOLOGIES.find(row => row.effects.some(effect => effect.kind === 'operations' && effect[key] !== undefined))!;
}

test('every era is a full playable tree with a gate chain to one capstone', () => {
  const ids = new Set(ERA_TECHNOLOGIES.map(row => row.id));
  assert.equal(ids.size, ERA_TECHNOLOGIES.length, 'Technology ids are unique.');
  const all = new Map(CONTENT.research.map(row => [row.id, row]));
  for (const row of ERA_TECHNOLOGIES) {
    assert.ok(row.implemented && row.effects.length > 0, `${row.id} is researchable and does something.`);
    assert.ok(!row.effects.some(effect => (effect.kind as string) === 'inert'), `${row.id} has no inert effect.`);
    assert.ok(row.requires.every(id => all.has(id)), `${row.id} prerequisites exist.`);
  }
  // Acyclic: a depth-first walk never meets a row it is still visiting.
  const state = new Map<string, 'visiting' | 'done'>();
  const visit = (id: string) => {
    assert.notEqual(state.get(id), 'visiting', `Cycle through ${id}.`);
    if (state.get(id) === 'done') return;
    state.set(id, 'visiting');
    all.get(id)?.requires.forEach(visit);
    state.set(id, 'done');
  };
  ids.forEach(visit);
  for (const era of [3, 4, 5, 6, 7] as const) {
    const gate = technologyOf(`frontier${era - 1}`)!;
    assert.deepEqual(gate.effects, [{ kind: 'era-gate', opensEra: era }]);
    assert.equal(gate.evidence?.report?.eraSized, era - 1);
    assert.equal(gate.evidence?.hardwareTier, `H${era - 1}`);
    assert.ok(era === 3 || gate.requires.includes(`frontier${era - 2}`));
    assert.match(eraRequirementText(era) ?? '', new RegExp(`Open era ${era}: complete ${gate.name}`));
    assert.equal(RESEARCH_ERAS[era].name.length > 0, true);
  }
  const capstone = technologyOf(CAPSTONE_TECHNOLOGY_ID)!;
  assert.ok(capstone.effects.some(effect => effect.kind === 'capstone'));
  assert.ok(capstone.requires.includes('frontier6'));
  assert.ok(!CONTENT.research.some(row => row.requires.includes(CAPSTONE_TECHNOLOGY_ID)));
  // Each era costs more than the one before, in step with the company's growth.
  const fees = ERAS.map(era => ERA_TECHNOLOGIES.filter(row => row.era === era).reduce((sum, row) => sum + row.feeCents, 0));
  assert.deepEqual(fees, [26_796_000, 59_071_600, 130_671_200, 294_135_000, 751_614_000, 1_691_387_600]);
  for (let index = 1; index < fees.length; index++) assert.ok(fees[index] > fees[index - 1]);
});

test('operations research changes each system for its company only', () => {
  const keys = Object.keys(NEUTRAL_OPERATIONS) as OperationsModifierKey[];
  for (const key of keys) {
    const row = operationsRow(key);
    assert.ok(row, `A technology carries ${key}.`);
    const { state, owner } = knowing(row.id);
    const after = eraOperationsModifiers(state, owner);
    assert.notEqual(after[key], NEUTRAL_OPERATIONS[key], `${row.id} changes ${key}.`);
    assert.deepEqual(eraOperationsModifiers(state, other), NEUTRAL_OPERATIONS);
    assert.deepEqual(eraOperationsModifiers(createPlayerOnlyState(), owner), NEUTRAL_OPERATIONS);
  }
  // Stacking stays inside the content bounds.
  const { state, owner } = knowing(...ERA_TECHNOLOGIES.map(row => row.id));
  const everything = eraOperationsModifiers(state, owner);
  for (const [key, [min, max]] of Object.entries(ERA_OPERATIONS_LIMITS.multipliers)) {
    assert.ok(everything[key as OperationsModifierKey] >= min && everything[key as OperationsModifierKey] <= max, key);
  }

  // Energy: the regional basis used for bills and serving attribution.
  const energy = knowing(operationsRow('energyBps').id);
  assert.ok(companyEnergyBasisBps(energy.state, energy.owner, 10_000, energy.state.week) < 10_000);
  assert.equal(companyEnergyBasisBps(energy.state, other, 10_000, energy.state.week), 10_000);

  // Site envelopes: the same site gets a larger power and cooling limit for the researching owner.
  const sites = knowing(operationsRow('sitePowerBps').id, operationsRow('siteCoolingBps').id);
  const site = (companyId: string) => ({ id: `site-${companyId}`, companyId, name: 'Test site', status: 'active' as const, paused: false,
    stageIndex: 0, stages: [], slotsCU: 64 * U, startedWeek: 0, readyWeek: 1, lastBottleneck: '' });
  sites.state.slices.compute.facilities[`site-${sites.owner}`] = site(sites.owner);
  sites.state.slices.compute.facilities[`site-${other}`] = site(other);
  const researched = getSiteEnvelope(sites.state, `site-${sites.owner}`), plain = getSiteEnvelope(sites.state, `site-${other}`);
  assert.ok(researched.powerLimit > plain.powerLimit && researched.coolingLimit > plain.coolingLimit);

  // Fabs: yield and weekly fabrication work.
  const fab = knowing(operationsRow('fabYieldDeltaBps').id, operationsRow('fabWorkBps').id);
  const fabEffects = eraOperationsModifiers(fab.state, fab.owner);
  const [pilot] = FAB_TYPES;
  const design = { spec: { architecture: 'dense', target: 'inference', memory: 'balanced' } as const, qualifiedYieldBps: 8000, designFeeCents: 2_000_000 };
  assert.ok(fabOrderTerms(pilot, design, 1, 8 * U, 0, 0, fabEffects.fabYieldDeltaBps).yieldBps > fabOrderTerms(pilot, design, 1, 8 * U, 0, 0).yieldBps);
  assert.ok(fabEffects.fabYieldDeltaBps > 0);
  assert.ok(fabWeeklyWork(2, 10_000, 10_000, 10_000, 0, 0, fabEffects.fabWorkBps) > fabWeeklyWork(2, 10_000, 10_000, 10_000, 0, 0));

  // Fast fabric: cross-rack training loses less for the researching owner.
  const fabric = knowing(operationsRow('fabricDeltaBps').id);
  addColocation(fabric.state, fabric.owner, 2, 64);
  const pool = getComputePools(fabric.state, fabric.owner).find(row => row.ownership === 'owned')!;
  const without = { ...pool };
  delete without.fabricBonusBps;
  assert.ok(pool.fastFabric && (pool.fabricBonusBps ?? 0) > 0);
  assert.ok(getPoolMultiplierBps(pool, 'development', true) > getPoolMultiplierBps(without, 'development', true));

  // Incidents and freight read the same selector.
  assert.ok(eraOperationsModifiers(knowing(operationsRow('incidentBps').id).state, energy.owner).incidentBps < 10_000);
  assert.ok(eraOperationsModifiers(knowing(operationsRow('freightBps').id).state, energy.owner).freightBps < 10_000);
});

test('scale research lowers the cost of an era-4-sized model and the capstone completes the tree', () => {
  const design = { ...structuredClone(DEFAULT_MODEL_DESIGN), name: 'Era four', mode: 'foundation' as const, family: 'frontier' as const,
    parameterMillions: 1_024_000, computeBudgetCUw: 20_000 * U,
    dataMix: { conversation: 15, documents: 15, coding: 15, tools: 15, reasoning: 15, longContext: 15, multimodal: 10 } };
  const scale = ERA_TECHNOLOGIES.filter(row => row.era <= 3 && row.effects.some(effect => effect.kind === 'design-modifier' && effect.scaleCostBps));
  assert.ok(scale.length > 0);
  const without = knowing('arch3'), withScale = knowing('arch3', ...scale.map(row => row.id));
  const before = getModelDesignForecast(without.state, without.owner, CONTENT.seedModel.id, [], design);
  const after = getModelDesignForecast(withScale.state, withScale.owner, CONTENT.seedModel.id, [], design);
  assert.equal(before.era?.scaleCostBps ?? 10_000, 10_000);
  assert.ok((after.era?.scaleCostBps ?? 10_000) < 10_000);
  assert.ok(after.feeCents < before.feeCents && after.requiredMemory < before.requiredMemory && after.preparationStaff < before.preparationStaff);
  assert.ok(after.targets.documents >= before.targets.documents);

  const { state, owner } = knowing(CAPSTONE_TECHNOLOGY_ID);
  assert.equal(openResearchEra(state, owner), 7);
  assert.ok(researchTreeComplete(state, owner));
  assert.ok(!researchTreeComplete(state, other));
  state.slices.campaign.milestones.push('first-paid-customer');
  const journey = getEraJourney(state);
  assert.ok(journey.some(step => step.id === 'research-capstone' && step.complete));
});

function addColocation(state: GameState, companyId: string, racks: number, cuPerRack: number, chip?: string) {
  for (let index = 0; index < racks; index++) {
    const rack: HardwareRack = { id: `late-rack-${chip ?? 'std'}-${Object.keys(state.slices.compute.racks).length}`, companyId, hardwareId: 'general', location: 'colocation',
      status: 'installed', orderedWeek: 1, arrivalWeek: 2, installationStartedWeek: 2, completedInstallStaff: U, readyWeek: 3, installedWeek: 3,
      usableCU: cuPerRack * U, memoryMU: 2 * cuPerRack * U, purchaseCents: 100_000, requiredInstallStaff: U, lastBottleneck: '',
      ...(chip ? { chipDesignId: chip } : {}) };
    state.slices.compute.racks[rack.id] = rack;
  }
  if (!Object.values(state.slices.compute.fabricProjects).some(project => project.companyId === companyId && project.location === 'colocation')) {
    const fabric: FastFabricProject = { id: `late-fabric-${companyId}`, companyId, location: 'colocation', status: 'active', paused: false, startedWeek: 1,
      requiredWeeks: 1, elapsedWeeks: 1, requiredStaff: U, completedStaff: U, requiredWorkCUw: U, completedWorkCUw: U, completedWeek: 2, readyWeek: 3,
      purchaseCents: 1_000_000, paymentId: `late-fabric-${companyId}-payment`, lastBottleneck: '' };
    state.slices.compute.fabricProjects[fabric.id] = fabric;
  }
}

function frontierReport(state: GameState, companyId: string, eraSized: EraId, averageBps: number, qualified: boolean) {
  const model = state.slices.models.versions[CONTENT.seedModel.id];
  const receipt = state.commandReceipts['late-gate'] = { id: 'late-gate', week: state.week - 2, status: 'accepted' };
  const report: EvaluationReport & { frontier: FrontierReportReceipt } = {
    id: `late-report-${eraSized}`, modelId: model.id, companyId, week: state.week - 1, heldOut: true, suiteId: 'frontier-capability-1',
    capabilityBps: model.capabilityBps, reliabilityBps: model.reliabilityBps, cases: [], passedCases: 0, basicChatEligible: false,
    frontier: { protocol: 1, modelFingerprint: model.identityFingerprint, averageBps, qualified, eraSized,
      dimensions: Array(8).fill(averageBps) as FrontierReportReceipt['dimensions'], design: { parameterMillions: 64_000, contextWindow: '64K', architectureIds: [] } },
  };
  state.slices.models.reports[report.id] = report;
  const runId = `evaluation-${receipt.id}`;
  state.slices.models.evaluationRuns[runId] = { id: runId, modelId: model.id, companyId, suiteId: report.suiteId,
    startedWeek: state.week - 2, status: 'complete', completedWeek: state.week - 1, lastProgress: 0, lastBottleneck: '',
    requiredWork: 16 * U, completedWork: 16 * U, requiredStaff: 3 * U, completedStaff: 3 * U, reportId: report.id };
}

test('gates frontier3 to frontier6 need a larger, better report and the next hardware tier', () => {
  for (const era of [3, 4, 5, 6] as const) {
    const gate = technologyOf(`frontier${era}`)!;
    const { state, owner } = knowing(...gate.requires);
    state.week = 20;
    assert.equal(openResearchEra(state, owner), era);
    const rule = gate.evidence!.report!;
    // A report one era too small, then one too weak, are each named.
    frontierReport(state, owner, (era - 1) as EraId, 9000, true);
    assert.match(qualifyResearchGate(state, owner, gate.id).reason ?? '', new RegExp(`era-${era}-sized model averaging at least ${rule.minAverageBps / 100}`));
    frontierReport(state, owner, era, rule.minAverageBps - 1, true);
    assert.match(qualifyResearchGate(state, owner, gate.id).reason ?? '', /Frontier capability report/);
    if (rule.qualified) {
      frontierReport(state, owner, era, rule.minAverageBps, false);
      assert.match(qualifyResearchGate(state, owner, gate.id).reason ?? '', /qualifying Frontier capability report/);
    }
    frontierReport(state, owner, era, rule.minAverageBps, true);
    const tier = HARDWARE_TIER_RULES.find(row => row.tier === gate.evidence!.hardwareTier)!;
    assert.match(qualifyResearchGate(state, owner, gate.id).reason ?? '', new RegExp(`hardware tier ${tier.tier}`));
    // Install the tier: enough fabric compute at one location, in total, and of the company's own chips.
    const ownChipRacks = tier.minimumOwnChipCU / U / 64, totalRacks = Math.max(tier.minimumCU, tier.minimumTotalCU) / U / 64;
    addColocation(state, owner, Math.max(0, totalRacks - ownChipRacks - 1), 64);
    if (ownChipRacks) addColocation(state, owner, ownChipRacks, 64, 'own-chip');
    assert.equal(researchHardwareTier(state, owner, CONTENT, tier.tier), null, 'One rack short of the total.');
    addColocation(state, owner, 1, 64);
    assert.equal(researchHardwareTier(state, owner, CONTENT, tier.tier)?.tier, tier.tier);
    const qualified = qualifyResearchGate(state, owner, gate.id);
    assert.equal(qualified.reason, null);
    assert.equal(qualified.proof?.tier, tier.tier);
    assert.equal(qualified.proof?.eraSized, era);
  }
});

test('hardware tiers H3 to H7 each need their research, a fabric location, total fabric compute and own chips', () => {
  for (const tier of HARDWARE_TIER_RULES.slice(1)) {
    const { state, owner } = knowing(tier.requiredResearch);
    const ownChipRacks = tier.minimumOwnChipCU / U / 64, totalRacks = Math.max(tier.minimumCU, tier.minimumTotalCU) / U / 64;
    addColocation(state, owner, totalRacks - ownChipRacks, 64);
    if (ownChipRacks) {
      assert.equal(researchHardwareTier(state, owner, CONTENT, tier.tier), null, `${tier.tier} needs own chips.`);
      addColocation(state, owner, ownChipRacks, 64, 'own-chip');
    }
    assert.equal(researchHardwareTier(state, owner, CONTENT, tier.tier)?.tier, tier.tier);
    assert.equal(researchHardwareTier(state, owner)?.tier, tier.tier, 'The highest met tier is reported.');
    const unresearched = createPlayerOnlyState();
    unresearched.slices.compute = state.slices.compute;
    assert.equal(researchHardwareTier(unresearched, owner, CONTENT, tier.tier), null, `${tier.tier} needs ${tier.requiredResearch}.`);
  }
});

test('the home guide names the next era requirement for every era', () => {
  for (const era of [3, 4, 5, 6, 7] as const) {
    const { state, owner } = knowing(...(era > 3 ? [`frontier${era - 2}`] : technologyOf('frontier2')!.requires));
    state.slices.campaign.milestones.push('first-paid-customer');
    assert.equal(openResearchEra(state, owner), era - 1);
    const step = getEraJourney(state).find(row => !row.complete && row.title === 'Open ' + RESEARCH_ERAS[era].name);
    assert.ok(step, `Era ${era} has a guide step.`);
    assert.equal(step.detail, eraRequirementText(era));
  }
  const effect: TechnologyEffect = { kind: 'capstone' };
  assert.equal(effect.kind, 'capstone');
});
