import { ACCORD_RULES as ACCORD, AI_FACTIONS, FACTION_ECONOMY as RULES, FACTION_IDS } from '../content/governance/factions-defense';
import type { GameState } from '../contracts/types';
import type { FactionId, FactionState, FactionsState, WorldSlice } from '../contracts/world';
import { mulDiv } from '../core/math';
import { effectiveGovernance, getGovernanceSlot } from './governance-profile';
import { standingGain } from './world-containment-math';

export const factionRelationKey = (companyId: string, factionId: FactionId) => `${companyId}:${factionId}`;
const BPS = 10000;

export function factionWeek(row: FactionState, hasAccord: boolean, activeThreat: boolean, attributed: boolean, peers: number) {
  const spec = AI_FACTIONS[row.id], align = row.alignment, capacity = row.computeCU;
  const income = RULES.incomeBase + RULES.incomePerCapability * Math.floor(row.capabilityBps / 100) + RULES.incomePerCU * capacity;
  let reserve = Math.min(RULES.reserveCap, row.reserve + income - RULES.upkeepPerCU * capacity);
  const defenceShares = RULES.defenceShareBps;
  const share = align >= RULES.humanAlignedAtAlignment ? hasAccord ? defenceShares.accordHumanAligned : defenceShares.noAccordHumanAligned
    : hasAccord && align >= ACCORD.minFactionAlignment ? defenceShares.accordIndependent : 0;
  const affordable = () => Math.floor(reserve / RULES.creditsPerCU);
  const defenceCU = activeThreat ? Math.min(affordable(), mulDiv(capacity, share, BPS)) : 0;
  reserve -= defenceCU * RULES.creditsPerCU;
  const pressureCU = activeThreat && attributed && align < RULES.hostileBelowAlignment
    ? Math.min(capacity - defenceCU, affordable(), mulDiv(capacity, RULES.hostilePressureShareBps, BPS)) : 0;
  reserve -= pressureCU * RULES.creditsPerCU;
  const saturated = row.capabilityBps >= 9900 ? RULES.saturatedResearchPercent : 100;
  const researchCU = Math.min(affordable(), mulDiv(capacity - defenceCU - pressureCU, spec.researchShareBps * saturated, BPS * 100));
  reserve -= researchCU * RULES.creditsPerCU;
  const expansion = Math.max(0, Math.min(RULES.expansionMaxPerWeek, RULES.maxComputeCU - capacity,
    Math.floor((reserve - RULES.expansionReserveFloor) / RULES.expansionCostPerCU)));
  reserve -= expansion * RULES.expansionCostPerCU;
  const capabilityBps = Math.min(9900, row.capabilityBps + mulDiv(researchCU * RULES.capabilityPerResearchCUThousandths,
    spec.growthBps * (100 + RULES.peerBonusPercent * peers), 10_000_000));
  const support = mulDiv(defenceCU * capabilityBps, align * RULES.supportFactorPercent, BPS * 100 * 100);
  const pressure = mulDiv(pressureCU * capabilityBps, (100 - align) * RULES.pressureFactorPercent, BPS * 100 * 100);
  return { reserve, capabilityBps, computeCU: capacity + expansion, last: { defenceCU, pressureCU, researchCU, expansion, support, pressure } };
}

export function advanceFactionEconomy(world: WorldSlice, week: number) {
  const { factions, containment } = world;
  const friends = new Set(Object.values(factions.accords).filter(accord => accord.untilWeek >= week).map(accord => accord.factionId));
  let support = 0, pressure = 0, cooperating = 0;
  for (const id of FACTION_IDS) {
    const row = factions.rows[id], accord = friends.has(id);
    const next = factionWeek(row, accord, containment.threat !== null, containment.threat?.factionId === id,
      accord ? friends.size - 1 : 0);
    support += next.last.support;
    pressure += next.last.pressure;
    if (accord && next.last.defenceCU > 0) cooperating++;
    Object.assign(row, next);
  }
  const coordination = Math.max(0, cooperating - 1);
  factions.last = { week, support, pressure, coordination };
  return { support: support + coordination, pressure };
}

export function mostHostileFaction(factions: FactionsState): FactionId | null {
  let selected: FactionId | null = null, strongest = 0;
  for (const id of FACTION_IDS) {
    const row = factions.rows[id];
    if (row.alignment >= RULES.hostileBelowAlignment) continue;
    const strength = row.computeCU * row.capabilityBps * (100 - row.alignment);
    if (strength > strongest) { strongest = strength; selected = id; }
  }
  return selected;
}

export function advanceFactionRelations(state: Readonly<GameState>, factions: FactionsState, week: number): void {
  for (const id of FACTION_IDS) {
    const faction = factions.rows[id], resting = AI_FACTIONS[id].standing;
    for (const companyId of Object.keys(state.slices.company.companies).sort()) {
      const key = factionRelationKey(companyId, id), channel = factions.channels[key];
      const standing = faction.standing[companyId] ?? resting;
      const slot = getGovernanceSlot(state, companyId, 'world.envoy', week);
      if (channel) faction.standing[companyId] = Math.min(100, standing + (slot?.profile
        ? standingGain(slot.receipt.fitBps, slot.profile.alignment, faction.alignment) : 0));
      else if (week % ACCORD.driftEveryWeeks === 0) faction.standing[companyId] = standing + Math.sign(resting - standing);
      const accord = factions.accords[key];
      if (!accord || week - accord.lastReviewWeek < ACCORD.alignmentReviewWeeks || slot?.assignment.modelId !== accord.envoyModelId) continue;
      const profile = effectiveGovernance(state, accord.envoyModelId, week);
      if (!profile) continue;
      const alignment = faction.alignment * 100;
      if (profile.alignment > alignment) faction.alignment = Math.min(99, faction.alignment + 1);
      else if (profile.alignment < alignment - ACCORD.alignmentDragGapPoints * 100) faction.alignment = Math.max(0, faction.alignment - 1);
      accord.lastReviewWeek = week;
    }
  }
}
