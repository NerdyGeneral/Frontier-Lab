import { CORRUPTION_RULES as DRIFT, DEFENDER_RULES, RESTORE_RULES, THREAT_RULES } from '../content/governance/containment';
import { ACCORD_RULES, DEFENSE_PROGRAMME_RULES as DEFENSE, PARTNERSHIP_RULES } from '../content/governance/factions-defense';
import type { GovernanceStat } from '../content/governance/types';
import { RESOURCE_SCALE as U } from '../contracts/types';
import { mulDiv } from '../core/math';
import { slotOutputBps } from './slot-math';
import { WORK_POINTS_PER_UNIT } from './workforce-points';

const BPS = 10_000;
const clamp = (value: number, low: number, high: number) => Math.min(high, Math.max(low, value));

export function weeklyCorruptionGain(profile: Record<GovernanceStat, number>, pressureBps: number, operating: boolean,
  oversightBps = 0, enhanced = false, factionAlignment?: number): number {
  const stress = operating ? mulDiv(Math.max(0, profile.autonomy + DRIFT.autonomyMarginBps - profile.corrigibility), DRIFT.autonomyFactorPercent, 100)
    + mulDiv(Math.max(0, DRIFT.alignmentFloorBps - profile.alignment), DRIFT.alignmentFactorPercent, 100) : 0;
  const oversightFactor = BPS - mulDiv(oversightBps, DRIFT.oversightRelief.numerator, DRIFT.oversightRelief.denominator);
  const vulnerability = BPS - profile.integrity;
  const hostility = factionAlignment === undefined ? 0 : Math.max(0, DRIFT.hostileChannelBelowBps - factionAlignment * 100);
  const operatingStress = mulDiv(stress, oversightFactor, BPS)
    + mulDiv(hostility * DRIFT.hostileChannelFactorPercent, vulnerability, 100 * BPS);
  const pressure = mulDiv(pressureBps, vulnerability, DRIFT.pressureDivisor * BPS);
  const goalFactor = clamp(DRIFT.goalStabilityOffsetBps - profile.goalStability, DRIFT.goalStabilityMinBps, DRIFT.goalStabilityMaxBps);
  const opacityFactor = clamp(DRIFT.opacityOffsetBps + profile.opacity, DRIFT.opacityMinBps, DRIFT.opacityMaxBps);
  const gain = mulDiv(operatingStress, goalFactor, BPS) + mulDiv(pressure, opacityFactor, BPS);
  return enhanced ? mulDiv(gain, DRIFT.enhancedMonitoringBps, BPS) : gain;
}

export function restorationFeeCents(corruptionBps: number): number {
  return RESTORE_RULES.baseFeeCents + RESTORE_RULES.feeCentsPerCorruptionPoint * Math.ceil(corruptionBps / 100);
}

export function defenderMitigation(grantedCUw: number, fitBps: number): number {
  return mulDiv(grantedCUw, slotOutputBps(fitBps) * DEFENDER_RULES.pointsPerCUAtBaseline, U * BPS);
}

export function humanDefenderMitigation(grantedStaffWeeks: number): number {
  const ratio = DEFENDER_RULES.emptySlotPointsPerStaffPoint;
  return mulDiv(grantedStaffWeeks, WORK_POINTS_PER_UNIT * ratio.numerator, U * ratio.denominator);
}

export function threatenedStrength(strength: number, rogues: number, factionPressure: number, mitigation: number) {
  const escalation = strength ? THREAT_RULES.escalationBase + Math.floor(strength / THREAT_RULES.escalationPerStrength)
    + THREAT_RULES.escalationPerNewRogue * rogues + factionPressure : 0;
  return { escalation, after: clamp(strength + escalation - mitigation, 0, THREAT_RULES.maxStrength) };
}

export function standingGain(envoyFitBps: number, envoyAlignmentBps: number, factionAlignment: number): number {
  const gain = Math.floor(slotOutputBps(envoyFitBps) / ACCORD_RULES.standingDivisorBps);
  return Math.abs(envoyAlignmentBps - factionAlignment * 100) > ACCORD_RULES.compatibilityGapPoints * 100 ? Math.floor(gain / 2) : gain;
}

export function accordTermWeeks(envoyStrategyBps: number): number {
  return ACCORD_RULES.baseTermWeeks + Math.floor(envoyStrategyBps / (100 * ACCORD_RULES.termBonusStrategyDivisor));
}

export function partnershipTerms(envoyFitBps: number, envoyStrategyBps: number) {
  return { grantCents: PARTNERSHIP_RULES.grantCents,
    shareBonusBps: PARTNERSHIP_RULES.shareBonusBaseBps + mulDiv(envoyFitBps, PARTNERSHIP_RULES.shareBonusSpanBps, BPS),
    termWeeks: PARTNERSHIP_RULES.baseTermWeeks + Math.floor(envoyStrategyBps / (100 * PARTNERSHIP_RULES.termBonusStrategyDivisor)) };
}

export function programmeBudget(totalCU: number, cashCents: number, weeklyBaseCents: number, shareBps: number) {
  return Math.max(0, Math.min(DEFENSE.maxCUPerWeek, mulDiv(totalCU, shareBps, U * BPS),
    Math.floor((cashCents - DEFENSE.reserveWeeksOfBaseCost * weeklyBaseCents) / DEFENSE.costPerCUCents)));
}

export function programmeAid(defenceCU: number, defenderFitBps: number, alignmentBps: number, readinessBps: number): number {
  const capability = Math.floor((DEFENSE.capabilityWeights.fit * defenderFitBps + DEFENSE.capabilityWeights.readiness * readinessBps) / 100);
  return mulDiv(defenceCU * capability, alignmentBps * DEFENSE.aidFactorPercent, BPS ** 2 * 100);
}
