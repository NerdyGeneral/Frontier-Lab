import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { CONTENT } from '../src/content/catalog';
import * as eraData from '../src/content/era-data';
import * as eraDesign from '../src/content/era-design';
import * as facilityRegions from '../src/content/facility-regions';
import * as finance from '../src/content/finance';
import * as frontierEvaluation from '../src/content/frontier-evaluation';
import * as actIv from '../src/content/governance/act-iv';
import * as containment from '../src/content/governance/containment';
import * as factions from '../src/content/governance/factions-defense';
import * as governanceProfile from '../src/content/governance/governance-profile';
import * as intelligence from '../src/content/governance/intelligence';
import * as jurisdictions from '../src/content/governance/jurisdictions';
import * as governanceSlots from '../src/content/governance/slots';
import * as tenders from '../src/content/governance/tenders-consortiums';
import * as incidents from '../src/content/incidents';
import * as chipFit from '../src/content/industry/chip-fit';
import * as chipLicensing from '../src/content/industry/chip-licensing';
import * as cloudMarket from '../src/content/industry/cloud-market';
import * as energyMarket from '../src/content/industry/energy-market';
import * as fabs from '../src/content/industry/fabs';
import * as industryResearch from '../src/content/industry/industry-research';
import * as industrySlots from '../src/content/industry/industry-slots';
import * as reliability from '../src/content/industry/reliability';
import * as rivalIndustry from '../src/content/industry/rival-industry';
import * as sandbox from '../src/content/industry/sandbox-environments';
import * as worldRegions from '../src/content/industry/world-regions';
import * as patents from '../src/content/patents';
import * as eraRules from '../src/content/research-era-rules';
import * as eraIndustry from '../src/content/research-era-industry';
import * as eraLate from '../src/content/research-era-late';
import * as eraTechnologies from '../src/content/research-era-technologies';
import * as eraOperations from '../src/content/era-operations';
import * as researchEras from '../src/content/research-eras';
import * as rivalParity from '../src/content/rival-parity';
import * as rivalResearchEras from '../src/content/rival-research-eras';
import * as rivalStudio from '../src/content/rival-studio';
import * as slots from '../src/content/slots';
import * as studioModelExperiments from '../src/content/studio-model-experiments';
import * as commodities from '../src/content/supply/commodities';
import * as freight from '../src/content/supply/freight';
import * as technologyTrials from '../src/content/technology-trials';
import * as studioArchitecture from '../src/content/training-studio-architecture';
import * as studioConsequences from '../src/content/training-studio-character-consequences';
import * as studioCharacter from '../src/content/training-studio-character';
import * as studioCurriculum from '../src/content/training-studio-curriculum';
import * as studioExperimentalDesign from '../src/content/training-studio-experimental-design';
import * as studioExperiments from '../src/content/training-studio-experiments';
import * as studioQuirks from '../src/content/training-studio-quirks';
import * as studioRecipes from '../src/content/training-studio-recipes';
import * as studioResearch from '../src/content/training-studio-research';
import * as studioSchedule from '../src/content/training-studio-schedule';
import * as studioTemplates from '../src/content/training-studio-templates';
import * as wave4Research from '../src/content/wave4-research';
import { SLOT_IDS } from '../src/contracts/fleet';
import type { CommandPayload, GameContent, GameState } from '../src/contracts/types';
import { advanceWeek, submitCommand, validateState } from '../src/core/engine';
import { deserializePortableSave } from '../src/persistence/portable-save';
import { NaturalBusinessCampaign } from './fixtures/wave5-business';

// Expansion balance patch: every number in the content tables of the systems added since
// 1.0.0-alpha.7 (finance, fleet, industry, supply, world, research eras, the training studio) is
// moved up or down, one area at a time, and every new catalog gains an entry. Saves made before
// the change keep the terms they stored, so each one must still load and validate. A failure names
// the area, the direction, the content module and the save, and the first validation message.

const FIXTURES = ['act-iii-complete.json', 'expansion14-world-active-audited.json',
  'expansion15-alpha143-act-iv-fab-queued.json', 'expansion15-alpha143-archived-live-and-evaluation-queued.json', 'expansion15-alpha143-rack-queued.json',
  'expansion13-alpha12-chip-foundry-queued.json', 'expansion13-alpha12-chip-install-queued.json', 'expansion13-alpha12-factory-ready.json',
  'expansion13-alpha12-patent-licence-queued.json', 'expansion13-alpha12-trial-queued.json',
  'expansion12-alpha11-fleet-queued.json', 'expansion12-alpha11-incident-queued.json', 'expansion12-alpha11-loan-queued.json',
  'alpha15-paid-canary-scheduled.json', 'alpha15-shared-live-model-and-route.json', 'alpha154-paid-hardware-overhaul-batch.json',
  'expansion11-alpha10-training.json', 'training-studio-alpha9-experimental-training.json'];

/** Content modules by area. Each area's tables are moved together. */
const AREAS: Record<string, Record<string, object>> = {
  finance: { finance },
  fleet: { slots, incidents, governanceSlots, industrySlots },
  industry: { chipFit, chipLicensing, cloudMarket, energyMarket, fabs, industryResearch, reliability, rivalIndustry, sandbox, worldRegions, facilityRegions },
  supply: { commodities, freight },
  world: { actIv, containment, factions, governanceProfile, intelligence, jurisdictions, tenders },
  research: { eraData, eraDesign, eraRules, eraTechnologies, eraIndustry, eraLate, eraOperations, researchEras, rivalResearchEras, rivalParity, technologyTrials, patents, frontierEvaluation },
  studio: { studioArchitecture, studioConsequences, studioCharacter, studioCurriculum, studioExperimentalDesign, studioExperiments, studioQuirks, studioRecipes,
    studioResearch, studioSchedule, studioTemplates, studioModelExperiments, rivalStudio, wave4Research },
};

const fixtureText = (name: string) => readFileSync(join(__dirname, 'fixtures', name), 'utf8');
function load(text: string, label: string, content: GameContent = CONTENT): GameState {
  const loaded = deserializePortableSave(text, content);
  assert.ok(loaded.ok, loaded.ok ? '' : label + ': ' + loaded.error);
  return loaded.state;
}
function week(state: GameState, actions: CommandPayload[] = []): GameState {
  for (const action of actions) { const result = submitCommand(state, action); assert.ok(result.accepted, action.kind + ': ' + result.reason?.message); state = result.state; }
  const result = advanceWeek(state, CONTENT, undefined, { recover: false });
  assert.ok(result.accepted, String(result.reason?.message)); return result.state;
}

/** States made by play rather than by fixture: a paid integrity restoration and freight in transit. */
function builtStates(): Record<string, GameState> {
  let restoration = load(fixtureText('expansion14-world-active-audited.json'), 'restoration');
  restoration = week(restoration, [{ kind: 'set_product_paused', productId: 'product:expansion11-budget-command-8', paused: true } as CommandPayload]);
  restoration = week(restoration, [{ kind: 'restore_model_integrity', modelId: 'model-alpha133-act-iv-audit-command-16' } as CommandPayload]);
  assert.ok(Object.keys(restoration.slices.world.containment.restoring).length > 0, 'the built state holds a paid restoration');
  const lab = new NaturalBusinessCampaign(load(fixtureText('expansion15-alpha143-act-iv-fab-queued.json'), 'supply'), 'balance-supply');
  const company = lab.state.playerCompanyId;
  const done = (id: string) => Object.values(lab.state.slices.research.projects).some(row => row.companyId === company && row.researchId === id && row.status === 'complete');
  lab.founder('commercial');
  lab.queue({ kind: 'start_research', researchId: 'SUP1' } as CommandPayload);
  lab.until(() => done('SUP1'), 15, 'supply research');
  lab.queue({ kind: 'buy_materials', region: 'africa', commodity: 'kits', quantity: 80, useContract: false } as CommandPayload);
  lab.step();
  lab.queue({ kind: 'start_research', researchId: 'FRT1' } as CommandPayload);
  lab.until(() => done('FRT1'), 15, 'freight research');
  lab.step();
  lab.queue({ kind: 'dispatch_freight', from: 'africa', to: 'europe', commodity: 'kits', quantity: 65 } as CommandPayload);
  lab.step();
  assert.ok(Object.keys(lab.state.slices.industry.supply?.shipments ?? {}).length > 0, 'the built state holds freight in transit');
  return { 'built: paid restoration': restoration, 'built: freight in transit': lab.state };
}

type Leaf = { holder: Record<string | number, number>; key: string | number; table: string };
/** Every writable number inside a module's exported tables. */
function numbers(modules: Record<string, object>): Leaf[] {
  const out: Leaf[] = [], seen = new Set<object>();
  const walk = (value: unknown, table: string) => {
    if (!value || typeof value !== 'object' || seen.has(value)) return;
    seen.add(value);
    for (const key of Array.isArray(value) ? [...value.keys()] : Object.keys(value)) {
      const child = (value as Record<string | number, unknown>)[key];
      if (typeof child === 'number' && Number.isFinite(child) && !Object.isFrozen(value)) out.push({ holder: value as Record<string | number, number>, key, table });
      else walk(child, table);
    }
  };
  for (const [file, module] of Object.entries(modules)) for (const value of Object.values(module)) walk(value, file);
  return out;
}
/** Fields whose scale is fixed by the game rather than by balance: a preferred law level names one
 * of the three AI law levels, and a faction's alignment and capability are percentages. A patch
 * can move them within that scale but not past it. */
const SCALE_CEILINGS: Readonly<Record<string, number>> = { preferredLevel: 2, alignment: 99, capability: 99 };
/** Move each number by a quarter (at least one) in one direction; returns the undo. */
function nudge(leaves: readonly Leaf[], direction: 1 | -1): () => void {
  const before = leaves.map(leaf => leaf.holder[leaf.key]);
  for (const leaf of leaves) {
    const value = leaf.holder[leaf.key], step = Math.max(1, Math.round(Math.abs(value) / 4));
    const ceiling = SCALE_CEILINGS[String(leaf.key)] ?? Number.MAX_SAFE_INTEGER;
    leaf.holder[leaf.key] = direction === 1 ? Math.min(ceiling, value + step) : Math.max(0, value - step);
  }
  return () => leaves.forEach((leaf, index) => { leaf.holder[leaf.key] = before[index]; });
}

let saves: { name: string; text: string; state: GameState }[] | undefined;
function savedStates() {
  saves ??= [
    ...FIXTURES.map(name => ({ name, text: fixtureText(name), state: load(fixtureText(name), name) })),
    ...Object.entries(builtStates()).map(([name, state]) => ({ name, text: '', state })),
  ];
  return saves;
}
/** Names of the saves that no longer load or validate, with their first message. */
function broken(content: GameContent = CONTENT): string[] {
  const out: string[] = [];
  for (const save of savedStates()) {
    let message: string | undefined;
    try {
      if (save.text) { const loaded = deserializePortableSave(save.text, content); if (!loaded.ok) message = 'load: ' + loaded.error; }
      message ??= validateState(structuredClone(save.state), content)[0]?.message;
    } catch (error) { message = 'threw: ' + (error as Error).message; }
    if (message) out.push(`${save.name}: ${message}`);
  }
  return out;
}

test('every save in the expansion corpus loads and validates before the patch', () => {
  assert.deepEqual(broken(), []);
});

for (const [area, modules] of Object.entries(AREAS)) {
  test(`saves load and validate when every ${area} number moves up or down`, () => {
    savedStates();
    const leaves = numbers(modules);
    assert.ok(leaves.length > 0, `${area} has numbers to move`);
    const problems: string[] = [];
    for (const direction of [1, -1] as const) {
      const undo = nudge(leaves, direction);
      let failures: string[];
      try { failures = broken(); } finally { undo(); }
      if (!failures.length) continue;
      // Name the content modules that break a save on their own.
      const tables = [...new Set(leaves.map(leaf => leaf.table))];
      for (const table of tables) {
        const undoTable = nudge(leaves.filter(leaf => leaf.table === table), direction);
        let tableFailures: string[];
        try { tableFailures = broken(); } finally { undoTable(); }
        if (tableFailures.length) problems.push(`${direction > 0 ? 'up' : 'down'} ${table} -> ${tableFailures[0]}`);
      }
      if (!problems.length) problems.push(`${direction > 0 ? 'up' : 'down'} (tables together) -> ${failures[0]}`);
    }
    assert.deepEqual(problems, [], `${area} rebalance broke saved games`);
    assert.deepEqual(broken(), [], `${area} tables are restored`);
  });
}

/** Add one entry to a record or list table and return the undo. */
function addRecord<T extends object>(table: Record<string, T>, id: string, from: string, extra: Partial<T> = {}): () => void {
  (table as Record<string, T>)[id] = { ...structuredClone(table[from]), id, ...extra };
  return () => { delete (table as Record<string, T>)[id]; };
}
function addListed<T extends { id: string }>(list: readonly T[], id: string, extra: Partial<T> = {}): () => void {
  (list as T[]).push({ ...structuredClone(list[0]), id, ...extra });
  return () => { (list as T[]).splice((list as T[]).findIndex(item => item.id === id), 1); };
}
function addId(list: readonly string[], id: string): () => void {
  (list as string[]).push(id);
  return () => { (list as string[]).splice((list as string[]).indexOf(id), 1); };
}

const ADDITIONS: Record<string, (content: GameContent) => (() => void)[]> = {
  jurisdiction: () => [addRecord(jurisdictions.JURISDICTIONS as never, 'patch-jurisdiction', 'atlantic'), addId(jurisdictions.JURISDICTION_IDS, 'patch-jurisdiction')],
  faction: () => [addRecord(factions.AI_FACTIONS as never, 'patch-faction', 'guardian'), addId(factions.FACTION_IDS, 'patch-faction')],
  region: () => {
    const regions = worldRegions.WORLD_REGION_JURISDICTIONS as Record<string, string>;
    regions['patch-region'] = 'atlantic';
    return [addListed(worldRegions.WORLD_REGIONS as never, 'patch-region'), () => { delete regions['patch-region']; }];
  },
  commodity: () => [addListed(commodities.SUPPLY_TYPES as never, 'patch-commodity')],
  slot: () => [addRecord(slots.SLOT_DEFINITIONS as never, 'patch-slot', 'research-assistant'), addId(SLOT_IDS, 'patch-slot')],
  technology: content => {
    const technology = { ...structuredClone(eraTechnologies.IMPLEMENTED_ERA_TECHNOLOGIES[0]), id: 'patch-technology', standaloneId: 'patch-technology', requires: ['R1'] };
    (content.research as unknown[]).push(technology);
    (researchEras.ERA_TECHNOLOGIES as unknown[]).push(structuredClone(technology));
    return [() => { (researchEras.ERA_TECHNOLOGIES as unknown as { id: string }[]).splice(researchEras.ERA_TECHNOLOGIES.findIndex(item => item.id === 'patch-technology'), 1); }];
  },
};

for (const [kind, add] of Object.entries(ADDITIONS)) {
  test(`adding a ${kind} to its catalog keeps every save loadable`, () => {
    savedStates();
    const content = structuredClone(CONTENT);
    const undo = add(content);
    let failures: string[];
    try { failures = broken(content); } finally { undo.reverse().forEach(step => step()); }
    assert.deepEqual(failures, [], `a new ${kind} broke saved games`);
  });
}

test('a new jurisdiction and faction are filled in for a live Act IV save at the next week', () => {
  const content = structuredClone(CONTENT);
  const undo = [...ADDITIONS.jurisdiction(content), ...ADDITIONS.faction(content)];
  try {
    const state = load(fixtureText('expansion14-world-active-audited.json'), 'world', content);
    const result = advanceWeek(state, content, undefined, { recover: false });
    assert.ok(result.accepted, String(result.reason?.message));
    const world = result.state.slices.world;
    assert.ok((world.governance.jurisdictions as Record<string, unknown>)['patch-jurisdiction'], 'the new jurisdiction has a record');
    assert.ok((world.factions.rows as Record<string, unknown>)['patch-faction'], 'the new faction has a record');
    assert.deepEqual(validateState(result.state, content), []);
  } finally { undo.reverse().forEach(step => step()); }
});
