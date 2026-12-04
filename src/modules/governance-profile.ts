import { CORRUPTION_RULES } from '../content/governance/containment';
import { CORRUPTION_PENALTY_FACTORS_BPS, MEASURED_STATS, PROTECTION_THRESHOLDS } from '../content/governance/governance-profile';
import { slotAssignmentId } from '../contracts/fleet';
import type { SlotId } from '../contracts/fleet';
import type { CharacterProfile, MeasuredCharacterProfile } from '../contracts/studio-character';
import type { GameState } from '../contracts/types';
import { mulDiv } from '../core/math';
import { isPaidChallengeReport } from './model-challenges';
import { deriveCharacterProfile } from './studio-character';
import { getMeasuredCharacterAudit, paidCharacterAuditEvidence } from './studio-character-test';
import { modelCorruptionBps, modelRestorationUntilWeek } from './world-model-availability';

export const governanceAudit = getMeasuredCharacterAudit;
export const governanceCorruptionBps = modelCorruptionBps;

export function isGovernanceRestoring(state: Readonly<GameState>, modelId: string, atWeek = state.week): boolean {
  return modelRestorationUntilWeek(state, modelId, atWeek) !== null;
}

/** Profile of one audited version at the requested operating boundary. No forecast is evidence. */
export function effectiveGovernance(state: Readonly<GameState>, modelId: string, atWeek = state.week): CharacterProfile | null {
  const evidence = paidCharacterAuditEvidence(state, modelId, atWeek);
  if (!evidence) return null;
  const corruption = governanceCorruptionBps(state, modelId, atWeek);
  if (!corruption) return { ...evidence.measured };
  const measured = Object.fromEntries(MEASURED_STATS.map(stat => [stat, Math.max(0,
    evidence.measured[stat] - mulDiv(corruption, CORRUPTION_PENALTY_FACTORS_BPS[stat], 10_000))])) as MeasuredCharacterProfile;
  return deriveCharacterProfile(measured, evidence.derivation);
}

export function isGovernanceProtected(state: Readonly<GameState>, modelId: string, atWeek = state.week): boolean {
  const profile = effectiveGovernance(state, modelId, atWeek);
  return !!profile && profile.alignment >= PROTECTION_THRESHOLDS.alignmentBps && profile.corrigibility >= PROTECTION_THRESHOLDS.corrigibilityBps
    && profile.integrity >= PROTECTION_THRESHOLDS.integrityBps;
}

export function isGovernanceFrontierModel(state: Readonly<GameState>, modelId: string, atWeek = state.week): boolean {
  const model = state.slices.models.versions[modelId];
  return !!model && (model.family === 'large' || model.family === 'frontier' || model.architecture === 'sparse')
    && Object.values(state.slices.models.reports).some(report => report.modelId === modelId && report.companyId === model.companyId
      && report.suiteId === 'expanded-capabilities-1' && isPaidChallengeReport(state, report, atWeek));
}

/** The latest settled monitor coverage is also usable during the following commit. */
export function hasEnhancedMonitoring(state: Readonly<GameState>, companyId: string, atWeek?: number): boolean {
  const id = slotAssignmentId(companyId, 'service-monitor');
  const receipt = state.slices.fleet.receipts[id];
  if (!receipt || (atWeek !== undefined && receipt.week !== atWeek) || receipt.week < state.week - 1 || receipt.week > state.week
    || !receipt.executedCUw || receipt.fault) return false;
  const coverage = new Map(receipt.effects.flatMap(effect => effect.kind === 'monitor-coverage' ? [[effect.productId, effect.coverageBps] as const] : []));
  let exchanges = BigInt(0), covered = BigInt(0);
  for (const usage of Object.values(state.slices.products.lastUsage)) {
    if (usage.week !== receipt.week || state.slices.products.offers[usage.productId]?.companyId !== companyId) continue;
    exchanges += BigInt(usage.exchanges);
    covered += BigInt(usage.exchanges) * BigInt(coverage.get(usage.productId) ?? 0);
  }
  return exchanges > BigInt(0) && covered >= exchanges * BigInt(CORRUPTION_RULES.enhancedCoverageBps);
}

/** Effects come from a funded, exact assignment and the receipt of the requested boundary. */
export function getGovernanceSlot(state: Readonly<GameState>, companyId: string, slotId: SlotId, atWeek = state.week) {
  const id = slotAssignmentId(companyId, slotId);
  const assignment = state.slices.fleet.assignments[id], receipt = state.slices.fleet.receipts[id];
  if (assignment?.status !== 'active' || receipt?.week !== atWeek || receipt.modelId !== assignment.modelId
    || !receipt.executedCUw || receipt.fault) return null;
  return { assignment, receipt, profile: effectiveGovernance(state, assignment.modelId, atWeek) };
}
