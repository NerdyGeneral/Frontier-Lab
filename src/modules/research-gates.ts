import { CONTENT } from '../content/catalog';
import { FOUNDATION_EVIDENCE_GATES, H2_RULE } from '../content/research-era-rules';
import { ERA_GATE_IDS, technologyOf } from '../content/research-eras';
import { STUDIO_RESEARCH_EVIDENCE } from '../content/training-studio-research';
import type { EraGateProof, EraId } from '../contracts/research-eras';
import type { GameContent, GameState } from '../contracts/types';
import { checkedAdd, formatUnits } from '../core/math';
import { getServingHistoryWeeks } from './chips';
import { getComputePools, getRackCapacity, hasFastFabric } from './compute-pools';
import { researchKnownAt, technologyEffects } from './era-technology-effects';
import { getPaidFrontierReports } from './frontier-evaluation';
import { isPaidChallengeReport } from './model-challenges';
import { hasCapabilityEvaluation, inheritedModelRights } from './model-runtime';
import { findTechnologyTrialProof } from './technology-trials';

export { researchThroughput, technologyEffects } from './era-technology-effects';

export function openResearchEra(state: Readonly<GameState>, companyId: string, atWeek = state.week): EraId {
  let open: EraId = 2;
  for (const gate of ERA_GATE_IDS) {
    if (!researchKnownAt(state, companyId, gate, atWeek)) break;
    open = (open + 1) as EraId;
  }
  return open;
}

export function eraLockedReason(state: Readonly<GameState>, companyId: string, era: EraId, content: GameContent = CONTENT): string | null {
  if (era <= openResearchEra(state, companyId)) return null;
  const id = ERA_GATE_IDS[era - 3];
  return `Open era ${era} first: complete ${content.research.find(row => row.id === id)?.name ?? id}.`;
}

export function researchHardwareTierProgress(state: Readonly<GameState>, companyId: string, content: GameContent = CONTENT) {
  const byLocation = new Map<string, number>();
  for (const rack of Object.values(state.slices.compute.racks)) {
    if (rack.companyId !== companyId || rack.status !== 'installed') continue;
    byLocation.set(rack.location, checkedAdd(byLocation.get(rack.location) ?? 0, getRackCapacity(rack, content)));
  }
  const locations = [...byLocation].map(([location, capacityCU]) => ({ location, capacityCU, fastFabric: hasFastFabric(state, companyId, location) }));
  locations.sort((a, b) => Number(b.fastFabric && b.capacityCU >= H2_RULE.minimumCU) - Number(a.fastFabric && a.capacityCU >= H2_RULE.minimumCU)
    || b.capacityCU - a.capacityCU || Number(b.fastFabric) - Number(a.fastFabric) || a.location.localeCompare(b.location));
  return { tier: H2_RULE.tier, minimumCU: H2_RULE.minimumCU, researched: researchKnownAt(state, companyId, H2_RULE.requiredResearch),
    ...(locations[0] ?? { location: null, capacityCU: 0, fastFabric: false }) };
}

export function researchHardwareTier(state: Readonly<GameState>, companyId: string, content?: GameContent) {
  const progress = researchHardwareTierProgress(state, companyId, content);
  return progress.researched && progress.location && progress.fastFabric && progress.capacityCU >= progress.minimumCU
    ? { tier: progress.tier, location: progress.location, capacityCU: progress.capacityCU } : null;
}

/** A gated project can resume at another qualifying site. Its admission report remains the original one. */
export function researchTierBottleneck(state: Readonly<GameState>, companyId: string, tier: EraGateProof['tier'], content: GameContent = CONTENT): string | null {
  if (!tier || (tier === H2_RULE.tier && researchHardwareTier(state, companyId, content))) return null;
  return `Hardware tier ${tier} lost: restore ${formatUnits(H2_RULE.minimumCU)} CU behind fast fabric at one location.`;
}

export function researchAssistantUpgrade(state: Readonly<GameState>, companyId: string, modelId: string | undefined, atWeek: number, content?: GameContent) {
  if (!modelId) return null;
  const upgrade = technologyEffects(state, companyId, atWeek, content).find(row => row.effect.kind === 'assistant-upgrade')?.effect;
  if (upgrade?.kind !== 'assistant-upgrade') return null;
  const report = getPaidFrontierReports(state, companyId, atWeek - 1).find(candidate => candidate.modelId === modelId);
  return report && report.frontier.dimensions[5] >= upgrade.minScienceBps && report.frontier.dimensions[6] >= upgrade.minControlBps
    ? { reportId: report.id, week: atWeek, capBps: upgrade.maxBonusBps, minScienceBps: upgrade.minScienceBps, minControlBps: upgrade.minControlBps } : null;
}

function foundationEvidenceGate(state: Readonly<GameState>, companyId: string, researchId: string, content: GameContent): string | null {
  const gate = FOUNDATION_EVIDENCE_GATES[researchId];
  if (gate?.kind === 'teacher') {
    const models = Object.values(state.slices.models.versions).filter(model => model.companyId === companyId);
    const students = models.filter(model => model.family === 'compact' && model.architecture === 'dense' && !model.runtimeVariant);
    const qualifies = models.some(teacher => hasCapabilityEvaluation(state, teacher.id) && inheritedModelRights(state, teacher.id, content).weights
      && students.some(student => Object.entries(teacher.capabilityBps).some(([domain, score]) => {
        const anchor = student.foundationAnchor ?? content.seedModel.capabilityBps;
        return score >= gate.minimumBps && score >= anchor[domain as keyof typeof anchor] + gate.leadBps;
      })));
    return qualifies ? null : gate.message;
  }
  if (gate?.kind === 'sparse-compute') {
    const capacity = getComputePools(state, companyId, content).filter(pool => !pool.architectures || pool.architectures.includes('sparse'))
      .reduce((sum, pool) => checkedAdd(sum, pool.capacityCU), 0);
    return capacity >= gate.minimumCU ? null : gate.message;
  }
  if (gate?.kind === 'assistant-capability') return Object.values(state.slices.models.versions).some(model => model.companyId === companyId
    && hasCapabilityEvaluation(state, model.id) && model.capabilityBps.coding >= gate.codingBps && model.capabilityBps.tools >= gate.toolsBps) ? null : gate.message;
  if (gate?.kind === 'owned-site') return Object.values(state.slices.compute.facilities)
    .some(site => site.companyId === companyId && site.status === 'active') ? null : gate.message;
  if (gate?.kind === 'shipped-accelerator') return Object.values(state.slices.compute.hardwareSales ?? {})
    .some(sale => sale.companyId === companyId && sale.shippedWeek !== null && sale.shippedWeek <= state.week) ? null : gate.message;
  if (gate?.kind === 'serving-history') return getServingHistoryWeeks(state, companyId) >= gate.minimumWeeks ? null : gate.message;
  const studio = STUDIO_RESEARCH_EVIDENCE[researchId];
  return studio && !Object.values(state.slices.models.reports).some(report => report.companyId === companyId && !report.scenarioStart && report.week <= state.week
    && report.suiteId === studio.suiteId && (report.advancedCapabilities?.[studio.domain] ?? 0) >= studio.minimumBps
    && (!studio.paid || isPaidChallengeReport(state, report, state.week))) ? studio.message : null;
}

export function qualifyResearchGate(state: Readonly<GameState>, companyId: string, researchId: string, content: GameContent = CONTENT): {
  reason: string | null; proof: EraGateProof | null; trialId: string | null;
} {
  const definition = technologyOf(researchId, content);
  if (!definition) return { reason: foundationEvidenceGate(state, companyId, researchId, content), proof: null, trialId: null };
  const locked = eraLockedReason(state, companyId, definition.era, content);
  if (locked) return { reason: locked, proof: null, trialId: null };
  const trial = definition.trial ? findTechnologyTrialProof(state, companyId, researchId) : null;
  if (definition.trial && !trial) return { reason: 'Complete a successful Controlled or Replication trial for this technology first.', proof: null, trialId: null };
  const rule = definition.evidence?.report;
  const tierRule = definition.evidence?.hardwareTier;
  const report = rule ? getPaidFrontierReports(state, companyId).find(candidate => candidate.frontier
    && candidate.frontier.averageBps >= rule.minAverageBps && (!rule.qualified || candidate.frontier.qualified)
    && (rule.eraSized === null || candidate.frontier.eraSized >= rule.eraSized)) : undefined;
  const frontier = report?.frontier;
  if (rule && !frontier) {
    const size = rule.eraSized === null ? '' : ` on an era-${rule.eraSized}-sized model`;
    const qualification = rule.qualified ? 'qualifying ' : '';
    return { reason: `Earn a ${qualification}Frontier capability report${size} averaging at least ${rule.minAverageBps / 100}.`, proof: null, trialId: null };
  }
  const tier = tierRule === H2_RULE.tier ? researchHardwareTier(state, companyId, content) : null;
  if (tierRule && !tier) {
    return { reason: `Reach hardware tier ${tierRule}: install ${formatUnits(H2_RULE.minimumCU)} owned CU behind fast fabric at one location.`, proof: null, trialId: null };
  }
  const proof = rule && report && frontier ? { reportId: report.id, averageBps: frontier.averageBps, thresholdBps: rule.minAverageBps,
    eraSized: frontier.eraSized, tier: tier?.tier ?? null, tierLocation: tier?.location ?? null, tierCU: tier?.capacityCU ?? 0 } : null;
  return { reason: null, proof, trialId: trial?.id ?? null };
}

export function researchEvidenceGate(state: Readonly<GameState>, companyId: string, researchId: string, content: GameContent = CONTENT): string | null {
  if ((researchId === 'G3' || researchId === 'G4') && state.slices.world?.unlockedWeek == null) return 'Act IV Governance must be open.';
  return qualifyResearchGate(state, companyId, researchId, content).reason;
}
