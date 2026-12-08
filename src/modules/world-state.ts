import { AI_FACTIONS, DEFENSE_PROGRAMMES, FACTION_IDS } from '../content/governance/factions-defense';
import { JURISDICTIONS, JURISDICTION_IDS } from '../content/governance/jurisdictions';
import type { FactionId, JurisdictionId } from '../content/governance/types';
import type { DefenseProgrammeState, WorldSlice } from '../contracts/world';

function jurisdictionRow(id: JurisdictionId) {
  const definition = JURISDICTIONS[id];
  return { id, level: definition.preferredLevel, proposal: null, budgetCents: definition.reserveCents,
    readinessBps: definition.initialReadinessBps, aidTotal: 0, last: null };
}
function factionRow(id: FactionId, companyIds: readonly string[]) {
  const faction = AI_FACTIONS[id];
  return { id, alignment: faction.alignment, capabilityBps: faction.capability * 100, computeCU: faction.computeCU,
    reserve: faction.reserve, standing: Object.fromEntries(companyIds.map(company => [company, faction.standing])), last: null };
}

/** True when content names a jurisdiction or faction that the saved world has no record for. */
export function worldMissesContentRecords(world: WorldSlice): boolean {
  return JURISDICTION_IDS.some(id => !Object.hasOwn(world.governance.jurisdictions, id))
    || FACTION_IDS.some(id => !Object.hasOwn(world.factions.rows, id));
}

/** Give a jurisdiction or faction that content added after the save was made its starting record. */
export function addMissingWorldRecords(world: WorldSlice, companyIds: readonly string[]): void {
  for (const id of JURISDICTION_IDS) if (!Object.hasOwn(world.governance.jurisdictions, id)) world.governance.jurisdictions[id] = jurisdictionRow(id);
  for (const id of FACTION_IDS) if (!Object.hasOwn(world.factions.rows, id)) world.factions.rows[id] = factionRow(id, companyIds);
}

export function createInitialWorld(playerId: string, companyIds: readonly string[] = [playerId]): WorldSlice {
  const jurisdictions = Object.fromEntries(JURISDICTION_IDS.map(id => [id, jurisdictionRow(id)])) as WorldSlice['governance']['jurisdictions'];
  const rows = Object.fromEntries(FACTION_IDS.map(id => [id, factionRow(id, companyIds)])) as WorldSlice['factions']['rows'];
  const programmes: Record<string, DefenseProgrammeState> = {};
  for (const programme of DEFENSE_PROGRAMMES) {
    const companyId = programme.companyKey === 'player' ? playerId : programme.companyKey;
    if (companyIds.includes(companyId)) programmes[companyId] = { companyId, readinessBps: programme.initialReadinessBps, totalAid: 0, last: null };
  }
  return { schema: 1, unlockedWeek: null, actIV: { streak: 0, completedWeek: null }, pressureBps: 0, stabilityBps: 10_000,
    rogueAlertUntilWeek: 0, governance: { jurisdictions, certificates: {}, grants: {}, tenders: {}, nextTenderSerial: 1 }, consortiums: {},
    containment: { corruptionBps: {}, restoring: {}, threat: null, nextCrisisWeek: 0, resolvedCount: 0, defenderLimitCU: {}, integrityCases: [],
      rogueCount: {}, restoredCount: {}, recentRogue: [], last: null }, factions: { rows, channels: {}, accords: {}, last: null },
    defense: { programmes, partnerships: {} }, intelligence: { pointsByCompany: {}, reports: {}, nextSerial: 1 }, history: [] };
}
