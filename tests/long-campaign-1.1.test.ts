import assert from 'node:assert/strict';
import test from 'node:test';
import { GOVERNANCE_SLOT_IDS, INDUSTRY_SLOT_IDS, SLOT_IDS } from '../src/contracts/fleet';
import { canonicalStateHash } from '../src/core/canonical';
import { assertRoundTrip } from './fixtures/campaign-budget';
import { EXPANSION_CAMPAIGN_WEEKS, EXPANSION_RESEARCH_PATH } from './fixtures/expansion11-campaign';
import { playExpansionOperations } from './fixtures/expansion11-operations-campaign';
import { serializeState } from '../src/core/snapshot';

// The archived alpha.10.1 engine at 0face4a runs the identical shared playbook.
const RELEASED_SCENARIO_SAVE_BYTES = 855_943;
const SAVE_LIMIT_BYTES = Math.floor(RELEASED_SCENARIO_SAVE_BYTES * 1.15);
const FLEET_LIMIT_BYTES = 64 * 1024;
const POSTED_FACT_LIMIT = 2_000;
const JOURNAL_LIMIT = 120;

test('an ordinary 260-week garage campaign funds all four slots, drives consequences and fits the Expansion budget', context => {
  const oldStrict = process.env.FRONTIER_ENGINE_STRICT;
  process.env.FRONTIER_ENGINE_STRICT = '0';
  try {
    const played = playExpansionOperations();
    const { run } = played, { state } = run, owner = state.playerCompanyId;
    const research = run.commands.flatMap(({ payload }) => payload.kind === 'start_research'
      && EXPANSION_RESEARCH_PATH.some(id => id === payload.researchId) ? [payload.researchId] : []);
    assert.deepEqual(research, EXPANSION_RESEARCH_PATH);
    assert.equal(state.week, EXPANSION_CAMPAIGN_WEEKS);
    assert.equal(run.cpuTickMs.length, EXPANSION_CAMPAIGN_WEEKS);
    const save = serializeState(state);
    const rawBytes = Buffer.byteLength(save), normalizedBytes = Buffer.byteLength(JSON.stringify(JSON.parse(save)));
    const fleetBytes = Buffer.byteLength(JSON.stringify(state.slices.fleet));
    const trust = state.slices.markets.companyTrustBps[owner];
    const tickWindow = run.cpuTickMs.slice(199);
    const meanTick = tickWindow.reduce((sum, elapsed) => sum + elapsed, 0) / tickWindow.length;
    context.diagnostic(JSON.stringify({ week: state.week, rawBytes, normalizedBytes, fleetBytes, trust, incidents: played.incidents.size,
      playerIncidents: played.ownIncidents.size, investigated: played.investigated.size, meanTickMs: meanTick, paidSlots: [...played.paidSlots],
      automationCommands: played.acceptedAutomation.size, rivalAssignment: played.rivalAssignment }));
    assert.ok(rawBytes <= SAVE_LIMIT_BYTES, `Save ${rawBytes} bytes exceeds ${SAVE_LIMIT_BYTES}.`);
    assert.ok(fleetBytes <= FLEET_LIMIT_BYTES, `Fleet ${fleetBytes} bytes exceeds ${FLEET_LIMIT_BYTES}.`);
    assert.ok(Object.keys(state.slices.company.postedFacts).length <= POSTED_FACT_LIMIT);
    assert.ok(state.journal.length <= JOURNAL_LIMIT);
    // Incidents keep trust off the ceiling; since the 2026-12-08 prompt-response rule a lab that answers
    // incidents promptly loses less trust to them, so the band's top moved from 9000 to 9500.
    assert.ok(trust >= 5_000 && trust <= 9_500, `Player trust ended at ${trust}.`);
    assert.ok(played.incidents.size >= 10 && played.incidents.size <= 120, `${played.incidents.size} total incidents.`);
    // The garage campaign never opens the Industry (Expansion 1.3) or Governance (1.4) roles; it funds the four 1.1 model slots.
    const modelSlots = SLOT_IDS.filter(id => !(INDUSTRY_SLOT_IDS as readonly string[]).includes(id) && !(GOVERNANCE_SLOT_IDS as readonly string[]).includes(id));
    assert.equal(modelSlots.length, 4);
    assert.deepEqual([...played.paidSlots].sort(), [...modelSlots].sort());
    const finance = state.slices.company.companies[owner].finance;
    assert.ok(finance.rounds.length > 0, 'The player funded at least one round.');
    assert.ok(finance.termLoan || finance.closedLoans.length > 0, 'The player took an offered term loan.');
    assert.ok(played.investigated.size > 0, 'Player investigations consumed ordinary paid work.');
    assert.ok(played.acceptedAutomation.size > 0, 'An ordinary automated command queued and applied.');
    assert.ok(played.rivalAssignment, 'At least one rival earned a real slot assignment.');
    assertRoundTrip(state);
    const replay = playExpansionOperations(false);
    assert.equal(canonicalStateHash(replay.run.state), canonicalStateHash(state));
  } finally {
    if (oldStrict === undefined) delete process.env.FRONTIER_ENGINE_STRICT;
    else process.env.FRONTIER_ENGINE_STRICT = oldStrict;
  }
});
