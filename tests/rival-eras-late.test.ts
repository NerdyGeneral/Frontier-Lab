import assert from 'node:assert/strict';
import test from 'node:test';
import { CONTENT } from '../src/content/catalog';
import { technologyOf } from '../src/content/research-eras';
import type { CommandPayload, GameState } from '../src/contracts/types';
import { RESOURCE_SCALE as U } from '../src/contracts/types';
import { advanceWeek, createInitialState, validateState } from '../src/core/engine';
import { createDefaultModules } from '../src/core/foundation-modules';
import { getPaidFrontierReports } from '../src/modules/frontier-evaluation';
import { openResearchEra, qualifyResearchGate, researchHardwareTier } from '../src/modules/research-gates';
import { proposeRivalResearchEraStep } from '../src/modules/rival-research-eras';
import { planRivals, rivalOperatingBudget } from '../src/modules/rivals';

const atlas = 'rival-atlas';

function candidate(state: Readonly<GameState>) {
  const rival = state.slices.markets.rivals[atlas], live = state.slices.models.versions[rival.campaign!.startingModelId!];
  const budget = rivalOperatingBudget(state, atlas, CONTENT).budget;
  let command: CommandPayload | undefined;
  proposeRivalResearchEraStep(state, atlas, live, rival.campaign!, CONTENT, budget, payload => {
    const module = createDefaultModules(CONTENT).find(item => item.commandKinds?.includes(payload.kind));
    const order = { id: 'rival-era-preview', companyId: atlas, issuedForWeek: state.week + 1, payload };
    if (!module?.validateCommand || module.validateCommand(state, order, CONTENT)) return false;
    command = payload;
    return true;
  });
  return command;
}

/** Run the real engine with only this rival's era planner choosing its commands, plus the
 * ordinary staffing and allocation a running lab keeps. Every command still passes admission. */
function week(state: GameState, payloads: readonly CommandPayload[]) {
  const modules = createDefaultModules(CONTENT).map(module => module.id === 'markets'
    ? { ...module, handlers: { ...module.handlers, plan: () => ({ commands: payloads.map(payload => ({ companyId: atlas, payload })) }) } } : module);
  const result = advanceWeek(state, CONTENT, modules);
  assert.ok(result.accepted, result.reason?.message);
  return result.state;
}

function eraThreeAtlas() {
  const state = createInitialState();
  state.slices.company.companies[atlas].cashCents = 4_000_000_000;
  state.slices.company.companies[state.playerCompanyId].cashCents = 100_000_000;
  const result = planRivals(state, { phase: 'plan', content: CONTENT, week: state.week, facts: [],
    resources: { requests: [], computeGrants: [], staffGrants: [] }, random: { draw: () => 0.5 } });
  state.slices.markets.rivals[atlas].campaign = result.updates?.markets?.rivals[atlas].campaign;
  assert.equal(state.slices.markets.rivals[atlas].campaign?.kind, 'quality-leadership');
  // Isolate the era 3 milestone: every prerequisite of frontier3 is already known and era 3 is open.
  // The Frontier suite itself (verify2) is earned through a paid project, as its reports require.
  const known = new Set([...state.slices.research.completedByCompany[atlas], 'verify2']);
  const add = (id: string) => {
    if (known.has(id)) return;
    known.add(id);
    CONTENT.research.find(row => row.id === id)?.requires.forEach(add);
  };
  technologyOf('frontier3')!.requires.forEach(add);
  add('R1B'); add('R3');
  known.delete('verify2');
  state.slices.research.completedByCompany[atlas] = [...known];
  assert.equal(openResearchEra(state, atlas), 3);
  return state;
}

test('a funded quality leader installs hardware tier H3, trains its era-3-sized model and opens era 4 through the ordinary engine', context => {
  let state = eraThreeAtlas();
  const staffed = { hardware: 0, ml: 0 };
  for (let index = 0; index < 260 && openResearchEra(state, atlas) < 4; index++) {
    const payloads: CommandPayload[] = [];
    const next = candidate(state);
    if (next) payloads.push(next);
    // A running lab keeps its owned capacity working on development and has engineers for the run.
    const tier = researchHardwareTier(state, atlas, CONTENT, 'H3');
    if (tier && staffed.hardware === 0) {
      payloads.push({ kind: 'allocate_compute', serving: 16 * U, development: 160 * U, research: 16 * U });
      staffed.hardware = state.week;
    }
    if (tier && staffed.ml < 6 && next?.kind !== 'hire_staff') { payloads.push({ kind: 'hire_staff', role: 'ml' }); staffed.ml++; }
    if (next) context.diagnostic(`Week ${state.week}: ${next.kind}${'researchId' in next ? ' ' + next.researchId : ''}`);
    state = week(state, payloads);
  }
  context.diagnostic(JSON.stringify({ gate: qualifyResearchGate(state, atlas, 'frontier3'),
    reports: getPaidFrontierReports(state, atlas).map(row => ({ ...row.frontier, design: undefined })) }));
  assert.equal(openResearchEra(state, atlas), 4, 'Atlas opens era 4.');
  const report = getPaidFrontierReports(state, atlas).find(row => row.frontier.eraSized >= 3);
  assert.ok(report && report.frontier.averageBps >= 5500, 'Its own paid era-3-sized report met the milestone.');
  assert.equal(researchHardwareTier(state, atlas, CONTENT, 'H3')?.tier, 'H3');
  assert.ok(state.slices.company.companies[atlas].cashCents > 0);
  assert.deepEqual(validateState(state), []);
  // Era 4 work is now on its list.
  const after = candidate(state);
  context.diagnostic(`Week ${state.week}: next ${JSON.stringify(after)}`);
});
