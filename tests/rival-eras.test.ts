import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { CONTENT } from '../src/content/catalog';
import { technologyOf } from '../src/content/research-eras';
import type { CommandPayload, GameState } from '../src/contracts/types';
import { RESOURCE_SCALE as U } from '../src/contracts/types';
import { advanceWeek, createInitialState, previewCommand, validateState } from '../src/core/engine';
import { createDefaultModules } from '../src/core/foundation-modules';
import { deserializeState, serializeState } from '../src/core/snapshot';
import { getPaidFrontierReports, validateFrontierEvaluationAdmission } from '../src/modules/frontier-evaluation';
import { patentFeeCents, patentFeeFactId, patentId } from '../src/modules/patents';
import { getResearchView, hasResearch } from '../src/modules/research';
import { openResearchEra, qualifyResearchGate, researchHardwareTier } from '../src/modules/research-gates';
import { proposeRivalResearchEraStep, proposeStalledRivalEraResearchStaff } from '../src/modules/rival-research-eras';
import { planRivals, rivalOperatingBudget } from '../src/modules/rivals';
import { findTechnologyTrialProof, getTechnologyTrialCandidates, previewTechnologyTrial } from '../src/modules/technology-trials';
import { getAvailableRoleCapacity } from '../src/modules/workforce';
import { deserializePortableSave } from '../src/persistence/portable-save';

const swift = 'rival-swift', atlas = 'rival-atlas';
const verify = 'verify2', experiment = 'trial-verify2';

function earnedRivals() {
  const directory = typeof __dirname === 'string' ? join(__dirname, 'fixtures') : join(process.cwd(), 'tests', 'fixtures');
  const fixture = deserializePortableSave(readFileSync(join(directory, 'training-studio-alpha8-portable.json'), 'utf8'));
  assert.ok(fixture.ok, fixture.ok ? undefined : fixture.error);
  // Keep the same paid models and prerequisites. Give these labs enough operating
  // surplus to exercise their discretionary research policy and preserve the economy.
  for (const companyId of [swift, atlas]) fixture.state.slices.company.companies[companyId].cashCents = 25_000_000;
  return fixture.state;
}

type RivalDecision = 'era' | 'staff';

function candidateCommand(state: Readonly<GameState>, companyId: string, budget = rivalOperatingBudget(state, companyId, CONTENT).budget,
  decision: RivalDecision = 'era') {
  const rival = state.slices.markets.rivals[companyId], live = state.slices.models.versions[rival.campaign!.startingModelId!];
  let command: CommandPayload | undefined;
  const propose = (payload: CommandPayload) => {
    const module = createDefaultModules(CONTENT).find(item => item.commandKinds?.includes(payload.kind));
    assert.ok(module?.validateCommand && module.quoteCommand);
    const order = { id: 'rival-era-preview', companyId, issuedForWeek: state.week + 1, payload };
    if (module.validateCommand(state, order, CONTENT)) return false;
    const quote = module.quoteCommand(state, order, CONTENT);
    if (quote.upfrontCostCents + 8 * Math.max(0, quote.weeklyCostDeltaCents) > budget) return false;
    command = payload;
    return true;
  };
  if (decision === 'staff') proposeStalledRivalEraResearchStaff(state, companyId, CONTENT, propose);
  else proposeRivalResearchEraStep(state, companyId, live, rival.campaign!, CONTENT, budget, propose);
  return command;
}

function week(state: GameState, companyId?: string, action?: CommandPayload | RivalDecision) {
  // Control when a lab reaches its era fallback. The real Markets module keeps its
  // accounting, and all proposed commands still pass engine admission and settlement.
  const modules = createDefaultModules(CONTENT).map(module => module.id === 'markets'
    ? { ...module, handlers: { ...module.handlers, plan: (current: Readonly<GameState>) => {
      const payload = companyId && (typeof action === 'string' ? candidateCommand(current, companyId, undefined, action) : action);
      return payload && companyId ? { commands: [{ companyId, payload }] } : {};
    } } } : module);
  const result = advanceWeek(state, CONTENT, modules);
  assert.ok(result.accepted, result.reason?.message);
  assert.equal(result.recovered, undefined, result.recovered?.cause.message);
  return result.state;
}

function waitFor(state: GameState, ready: (state: GameState) => boolean, limit: number, label: string) {
  const lastWeek = state.week + limit;
  while (!ready(state) && state.week < lastWeek) state = week(state);
  assert.ok(ready(state), `${label} by Week ${state.week}`);
  return state;
}

function proposed(state: GameState, companyId: string, payload: CommandPayload, action?: CommandPayload | RivalDecision) {
  state = week(state, companyId, action ?? 'era');
  const command = state.queuedCommands.find(item => item.companyId === companyId);
  assert.ok(command, `Expected ${JSON.stringify(payload)} from ${companyId}.`);
  assert.deepEqual(command.payload, payload);
  const applied = week(state);
  assert.equal(applied.commandReceipts[command.id]?.status, 'accepted');
  return { state: applied, command };
}

const discovery = (researchId: string) => ({ kind: 'start_research', researchId }) as const;
const filing = (researchId: string) => ({ kind: 'file_patent', researchId }) as const;

test('rivals earn the verify prerequisite, patent a first discovery, and fund only a certain Controlled trial', () => {
  let state = earnedRivals();
  assert.equal(state.slices.markets.rivals[swift].campaign?.kind, 'value-expansion');
  assert.equal(state.slices.markets.rivals[swift].campaign?.tactics?.focus, 'reach');
  const view = () => getResearchView(state, swift);
  assert.equal(view().find(row => row.id === 'R1B')?.status, 'available');
  assert.deepEqual(view().find(row => row.id === verify)?.missingPrerequisites, ['R1B']);
  assert.deepEqual(candidateCommand(state, swift), discovery('R1B'));

  const hire = { kind: 'hire_staff', role: 'research' } as const;
  state = proposed(state, swift, hire, hire).state;
  state = proposed(state, swift, discovery('R1B')).state;
  state = waitFor(state, current => hasResearch(current, swift, 'R1B'), 12, 'Swift earns Workload-slice evaluation');
  const funded = proposed(state, swift, discovery(verify));
  assert.equal(funded.command.reservedCents, technologyOf(verify)!.feeCents);
  state = waitFor(funded.state, current => hasResearch(current, swift, verify), 16, 'Swift earns Frontier capability suite');
  const patentFee = patentFeeCents(technologyOf(verify)!.feeCents), patent = patentId(swift, verify);
  assert.equal(candidateCommand(state, swift, 10 * patentFee), undefined);
  assert.deepEqual(candidateCommand(state, swift, 10 * patentFee + 1), filing(verify));
  const filed = proposed(state, swift, filing(verify));
  state = filed.state;
  assert.equal(filed.command.reservedCents, patentFee);
  assert.equal(state.slices.research.patents[patent].companyId, swift);
  assert.equal(state.slices.company.ledger.find(row => row.id === patentFeeFactId(patent))?.amountCents, patentFee);
  assert.ok(previewCommand(state, { kind: 'buy_patent_licence', patentId: patent }).accepted);
  const swiftModel = getTechnologyTrialCandidates(state, experiment, swift).find(row => row.baselineReportId);
  assert.equal(swiftModel?.expectedBps, 4800);
  const trial = (modelId: string) => ({ kind: 'start_technology_trial', researchId: experiment, modelId, method: 'controlled' }) as const;
  assert.ok(swiftModel);
  const uncertain = previewTechnologyTrial(state, trial(swiftModel.modelId), swift);
  assert.ok(uncertain.accepted);
  assert.ok(uncertain.probabilityBps !== null && uncertain.probabilityBps > 0 && uncertain.probabilityBps < 10_000);
  assert.equal(candidateCommand(state, swift), undefined, 'Swift cannot spend on a plausible but uncertain result.');

  // Atlas begins with a different, paid held-out model. It earns the same
  // technology after Swift and may use it, but its planner does not claim first filing.
  for (const id of ['R1B', verify]) {
    state = proposed(state, atlas, discovery(id), discovery(id)).state;
    state = waitFor(state, current => hasResearch(current, atlas, id), 16, `Atlas earns ${id}`);
  }
  const atlasModel = getTechnologyTrialCandidates(state, experiment, atlas).find(row => row.baselineReportId);
  assert.equal(atlasModel?.expectedBps, 6400);
  assert.ok(atlasModel);
  const quote = previewTechnologyTrial(state, trial(atlasModel.modelId), atlas);
  assert.equal(quote.probabilityBps, 10_000);
  const started = proposed(state, atlas, trial(atlasModel.modelId));
  assert.equal(started.command.reservedCents, quote.feeCents);
  const trialId = 'trial:' + started.command.id;
  state = waitFor(started.state, current => findTechnologyTrialProof(current, atlas, experiment)?.id === trialId, 16, 'Atlas proves confidence calibration');
  const proof = state.slices.research.technologyTrials[trialId];
  assert.equal(proof.baselineReportId, atlasModel.baselineReportId);
  assert.equal(proof.completedWork, proof.requiredWork);
  assert.equal(proof.completedStaff, proof.requiredStaff);
  assert.equal(state.slices.company.ledger.find(row => row.id === trialId + ':fee')?.amountCents, quote.feeCents);
  state = proposed(state, atlas, discovery(experiment)).state;
  assert.equal(Object.values(state.slices.research.projects).find(project => project.companyId === atlas && project.researchId === experiment)?.technologyTrialId, trialId);
  assert.deepEqual(validateState(state), []);
  const restored = deserializeState(serializeState(state));
  assert.ok(restored.ok, restored.ok ? undefined : restored.error);
  assert.deepEqual(restored.state.slices.research.technologyTrials[trialId], proof);
});

function fundedAtlas() {
  const state = createInitialState();
  // Start the focused scenario with solvent labs while the player sits idle.
  // All further staffing, licenses, engineering and upkeep use ordinary charges.
  state.slices.company.companies[atlas].cashCents = 200_000_000;
  state.slices.company.companies[state.playerCompanyId].cashCents = 100_000_000;
  const result = planRivals(state, { phase: 'plan', content: CONTENT, week: state.week, facts: [],
    resources: { requests: [], computeGrants: [], staffGrants: [] }, random: { draw: () => 0.5 } });
  state.slices.markets.rivals[atlas].campaign = result.updates?.markets?.rivals[atlas].campaign;
  assert.equal(state.slices.markets.rivals[atlas].campaign?.kind, 'quality-leadership');
  return state;
}

test('rival tactics filter the affordable era options before deterministic fee and id ordering', () => {
  const state = fundedAtlas(), campaign = state.slices.markets.rivals[atlas].campaign!;
  state.slices.research.completedByCompany[atlas].push('R1A', 'R1B', 'R4C', 'M11');
  const available = getResearchView(state, atlas).filter(row => row.era === 2 && row.status === 'available');
  for (const id of ['learn2', 'verify2', 'vision2']) assert.equal(available.find(row => row.id === id)?.feeCents, 700_000);
  campaign.tactics = { version: 1, focus: 'efficiency' };
  assert.deepEqual(candidateCommand(state, atlas, 700_000), discovery('learn2'));
  campaign.tactics = { version: 1, focus: 'reach' };
  assert.deepEqual(candidateCommand(state, atlas, 700_000), discovery('verify2'));
});

test('funded era hardware research can hire its missing role without hiring twice during onboarding', () => {
  let state = fundedAtlas();
  const hardware = technologyOf('hardware2')!;
  state.slices.research.completedByCompany[atlas].push(...hardware.requires);
  state.slices.markets.rivals[atlas].campaign!.tactics = { version: 1, focus: 'efficiency' };
  const hire = { kind: 'hire_staff', role: 'infrastructure' } as const;
  assert.equal(getAvailableRoleCapacity(state, atlas, hire.role), 0);
  assert.deepEqual(candidateCommand(state, atlas), hire);

  // Exercise an ordinary project already funded before any Infra staff were ready.
  const funded = proposed(state, atlas, discovery(hardware.id), discovery(hardware.id));
  const projectId = `research-${funded.command.id}`;
  assert.equal(funded.state.slices.research.projects[projectId].completedStaff, 0);
  assert.equal(candidateCommand(funded.state, atlas, 0, 'staff'), undefined);
  const hired = proposed(funded.state, atlas, hire, 'staff');
  assert.ok(hired.state.slices.company.staff[`staff:${hired.command.id}`].readyWeek > hired.state.week);
  assert.equal(candidateCommand(hired.state, atlas, undefined, 'staff'), undefined);
  state = waitFor(hired.state, current => hasResearch(current, atlas, hardware.id), 12, 'Atlas earns High-bandwidth superclusters');
  const project = state.slices.research.projects[projectId];
  assert.equal(project.completedStaff, project.requiredStaff);
  assert.equal(project.completedWork, project.requiredWork);
  assert.equal(researchHardwareTier(state, atlas), null, 'The learned technology does not substitute for physically installed H2.');
});

test('a quality leader funds its 64,000M foundation, exact Frontier evidence and owned H2 installation to open era 3', () => {
  let state = fundedAtlas();
  const frontier = technologyOf('frontier2')!;
  // Isolate late-era planning. The exact evaluation suite still requires a completed paid project.
  state.slices.research.completedByCompany[atlas].push(...frontier.requires.filter(id => id !== verify), 'R1B', 'R12', 'R14');
  state = proposed(state, atlas, discovery(verify), discovery(verify)).state;
  state = waitFor(state, current => hasResearch(current, atlas, verify), 16, 'Atlas earns Frontier capability suite');
  state = proposed(state, atlas, filing(verify)).state;
  assert.match(qualifyResearchGate(state, atlas, frontier.id).reason ?? '', /era-2-sized model/);
  const rental = { kind: 'set_cloud_capacity', cu: 96 * U } as const;
  state = proposed(state, atlas, rental, rental).state;
  const purchase = { kind: 'buy_data', catalogId: 'advanced-broad-1' } as const;
  state = proposed(state, atlas, purchase).state;
  const packetId = `data-${atlas}-${purchase.catalogId}`;
  state = proposed(state, atlas, { kind: 'prepare_data', packetId }).state;
  state = waitFor(state, current => current.slices.data.packets[packetId].prepared, 12, 'Atlas prepares its paid corpus');
  const training = candidateCommand(state, atlas);
  assert.equal(training?.kind, 'start_training');
  assert.equal(training.modelDesign?.mode, 'foundation');
  assert.equal(training.modelDesign?.family, 'large');
  assert.equal(training.modelDesign?.parameterMillions, 64_000);
  const funded = proposed(state, atlas, training);
  state = funded.state;
  assert.ok((funded.command.reservedCents ?? 0) > 0);
  const run = state.slices.models.trainingRuns[`training-${funded.command.id}`];
  assert.equal(run.plan?.modelDesign?.spec.parameterMillions, 64_000);
  assert.equal(run.companyId, atlas);
  assert.match(qualifyResearchGate(state, atlas, frontier.id).reason ?? '', /era-2-sized model/);

  const allocate = { kind: 'allocate_compute', serving: 12 * U, development: 68 * U, research: 16 * U } as const;
  state = proposed(state, atlas, allocate, allocate).state;
  const hire = { kind: 'hire_staff', role: 'ml' } as const;
  for (let index = 0; index < 4; index++) state = proposed(state, atlas, hire, hire).state;
  state = waitFor(state, current => current.slices.models.trainingRuns[run.id].status === 'complete', 95, 'Atlas completes its Large foundation');
  assert.ok(Object.values(state.slices.models.versions).some(model => model.trainingRunId === run.id && model.id !== run.outputModelId));
  for (const suiteId of ['expanded-capabilities-1', 'frontier-capability-1'] as const) {
    const evaluation = proposed(state, atlas, { kind: 'evaluate_model', modelId: run.outputModelId, suiteId });
    state = waitFor(evaluation.state, current => Object.values(current.slices.models.reports).some(report => report.modelId === run.outputModelId
      && report.suiteId === suiteId), 18, suiteId);
  }
  const [report] = getPaidFrontierReports(state, atlas);
  assert.ok(report, 'Atlas earns a paid report on its exact final model.');
  assert.equal(report.modelId, run.outputModelId);
  assert.equal(report.frontier.eraSized, 2);
  assert.ok(report.frontier.averageBps >= 4000);
  assert.match(validateFrontierEvaluationAdmission(state, swift, report.modelId)?.message ?? '', /owned, available model/);
  assert.match(qualifyResearchGate(state, atlas, frontier.id).reason ?? '', /hardware tier H2/);

  const fabricCommands = new Set(['hire_staff', 'order_rack', 'install_rack', 'install_fast_fabric']);
  for (let count = 0; count < 80 && !researchHardwareTier(state, atlas); count++) {
    const candidate = candidateCommand(state, atlas);
    state = candidate && fabricCommands.has(candidate.kind) ? proposed(state, atlas, candidate, candidate).state : week(state);
  }
  assert.deepEqual(researchHardwareTier(state, atlas), { tier: 'H2', location: 'colocation', capacityCU: 64 * U });
  const milestone = proposed(state, atlas, discovery(frontier.id));
  assert.equal(milestone.state.slices.research.projects[`research-${milestone.command.id}`].eraGate?.reportId, report.id);
  state = waitFor(milestone.state, current => openResearchEra(current, atlas) === 3, 14, 'Atlas opens Era 3');
  assert.deepEqual(validateState(state), []);
});
