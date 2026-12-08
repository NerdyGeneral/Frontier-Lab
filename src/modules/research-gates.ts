import { CONTENT } from '../content/catalog';
import { SLOT_DEFINITIONS } from '../content/slots';
import { FOUNDATION_EVIDENCE_GATES, HARDWARE_TIER_RULES, hardwareTierRule } from '../content/research-era-rules';
import { ERA_GATE_IDS, technologyOf } from '../content/research-eras';
import { STUDIO_RESEARCH_EVIDENCE } from '../content/training-studio-research';
import type { EraGateProof, EraId, HardwareTierId } from '../contracts/research-eras';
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

/** The technology that opens `era`, with its evidence terms. */
export function eraGateTechnology(era: EraId, content: GameContent = CONTENT) {
  const id = era >= 3 ? ERA_GATE_IDS[era - 3] : undefined;
  return id ? technologyOf(id, content) : undefined;
}

/** A plain list of what opening `era` needs: the gate technology, its report and its hardware tier. */
export function eraRequirementText(era: EraId, content: GameContent = CONTENT): string | null {
  const gate = eraGateTechnology(era, content);
  if (!gate) return null;
  const report = gate.evidence?.report, tier = gate.evidence?.hardwareTier;
  const parts = [`complete ${gate.name}`];
  if (report) parts.push(`${report.qualified ? 'a qualifying ' : 'a '}Frontier capability report${report.eraSized ? ` on an era-${report.eraSized}-sized model` : ''} averaging at least ${report.minAverageBps / 100}`);
  if (tier) parts.push(hardwareTierText(tier));
  return `Open era ${era}: ${parts.join('; ')}.`;
}

export function eraLockedReason(state: Readonly<GameState>, companyId: string, era: EraId, content: GameContent = CONTENT): string | null {
  if (era <= openResearchEra(state, companyId)) return null;
  const id = ERA_GATE_IDS[era - 3];
  return `Open era ${era} first: complete ${content.research.find(row => row.id === id)?.name ?? id}.`;
}

/** What a hardware tier needs, in the player's words. */
export function hardwareTierText(tier: HardwareTierId): string {
  const rule = hardwareTierRule(tier);
  const parts = [`${formatUnits(rule.minimumCU)} owned CU behind fast fabric at one location`];
  if (rule.minimumTotalCU > rule.minimumCU) parts.push(`${formatUnits(rule.minimumTotalCU)} CU behind fast fabric in total`);
  if (rule.minimumOwnChipCU) parts.push(`${formatUnits(rule.minimumOwnChipCU)} CU of your own chip designs installed`);
  return `hardware tier ${tier}: ${parts.join(', ')}`;
}

function installedTierCompute(state: Readonly<GameState>, companyId: string, content?: GameContent) {
  const byLocation = new Map<string, number>();
  let ownChipCU = 0;
  for (const rack of Object.values(state.slices.compute.racks)) {
    if (rack.companyId !== companyId || rack.status !== 'installed') continue;
    const capacity = getRackCapacity(rack, content);
    byLocation.set(rack.location, checkedAdd(byLocation.get(rack.location) ?? 0, capacity));
    if (rack.chipDesignId) ownChipCU = checkedAdd(ownChipCU, capacity);
  }
  const locations = [...byLocation].map(([location, capacityCU]) => ({ location, capacityCU, fastFabric: hasFastFabric(state, companyId, location) }));
  const fabricCU = locations.filter(row => row.fastFabric).reduce((sum, row) => checkedAdd(sum, row.capacityCU), 0);
  return { locations, fabricCU, ownChipCU };
}

/** Progress toward one hardware tier (H2 by default), naming the strongest location. */
export function researchHardwareTierProgress(state: Readonly<GameState>, companyId: string, content: GameContent = CONTENT, tier: HardwareTierId = 'H2') {
  const rule = hardwareTierRule(tier);
  const { locations, fabricCU, ownChipCU } = installedTierCompute(state, companyId, content);
  locations.sort((a, b) => Number(b.fastFabric && b.capacityCU >= rule.minimumCU) - Number(a.fastFabric && a.capacityCU >= rule.minimumCU)
    || b.capacityCU - a.capacityCU || Number(b.fastFabric) - Number(a.fastFabric) || a.location.localeCompare(b.location));
  return { tier: rule.tier, minimumCU: rule.minimumCU, minimumTotalCU: rule.minimumTotalCU, minimumOwnChipCU: rule.minimumOwnChipCU,
    researched: researchKnownAt(state, companyId, rule.requiredResearch), fabricCU, ownChipCU,
    ...(locations[0] ?? { location: null, capacityCU: 0, fastFabric: false }) };
}

function tierMet(progress: ReturnType<typeof researchHardwareTierProgress>): boolean {
  return progress.researched && !!progress.location && progress.fastFabric && progress.capacityCU >= progress.minimumCU
    && progress.fabricCU >= progress.minimumTotalCU && progress.ownChipCU >= progress.minimumOwnChipCU;
}

/** The highest tier the company holds now, or only the named tier when `tier` is given. */
export function researchHardwareTier(state: Readonly<GameState>, companyId: string, content?: GameContent, tier?: HardwareTierId) {
  const rules = tier ? [hardwareTierRule(tier)] : [...HARDWARE_TIER_RULES].reverse();
  for (const rule of rules) {
    const progress = researchHardwareTierProgress(state, companyId, content, rule.tier);
    if (tierMet(progress)) return { tier: progress.tier, location: progress.location!, capacityCU: progress.capacityCU };
  }
  return null;
}

/** A gated project can resume at another qualifying site. Its admission report remains the original one. */
export function researchTierBottleneck(state: Readonly<GameState>, companyId: string, tier: EraGateProof['tier'], content: GameContent = CONTENT): string | null {
  if (!tier || researchHardwareTier(state, companyId, content, tier)) return null;
  return `Hardware tier ${tier} lost: restore ${hardwareTierText(tier).replace(/^hardware tier H\d: /, '')}.`;
}

export function researchAssistantUpgrade(state: Readonly<GameState>, companyId: string, modelId: string | undefined, atWeek: number, content?: GameContent) {
  if (!modelId) return null;
  const upgrade = technologyEffects(state, companyId, atWeek, content).find(row => row.effect.kind === 'assistant-upgrade')?.effect;
  if (upgrade?.kind !== 'assistant-upgrade') return null;
  const report = getPaidFrontierReports(state, companyId, atWeek - 1).find(candidate => candidate.modelId === modelId);
  return report && report.frontier.dimensions[5] >= upgrade.minScienceBps && report.frontier.dimensions[6] >= upgrade.minControlBps
    ? { reportId: report.id, week: atWeek, capBps: SLOT_DEFINITIONS['research-assistant'].demandCapBps + upgrade.maxBonusBps, minScienceBps: upgrade.minScienceBps, minControlBps: upgrade.minControlBps } : null;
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
  const tier = tierRule ? researchHardwareTier(state, companyId, content, tierRule) : null;
  if (tierRule && !tier) return { reason: `Reach ${hardwareTierText(tierRule)}.`, proof: null, trialId: null };
  const proof = rule && report && frontier ? { reportId: report.id, averageBps: frontier.averageBps, thresholdBps: rule.minAverageBps,
    eraSized: frontier.eraSized, tier: tier?.tier ?? null, tierLocation: tier?.location ?? null, tierCU: tier?.capacityCU ?? 0 } : null;
  return { reason: null, proof, trialId: trial?.id ?? null };
}

export function researchEvidenceGate(state: Readonly<GameState>, companyId: string, researchId: string, content: GameContent = CONTENT): string | null {
  if ((researchId === 'G3' || researchId === 'G4') && state.slices.world?.unlockedWeek == null) return 'Act IV Governance must be open.';
  return qualifyResearchGate(state, companyId, researchId, content).reason;
}
