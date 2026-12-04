import { JURISDICTIONS, JURISDICTION_IDS } from '../content/governance/jurisdictions';
import type { CommandPayload, GameState, ProductOffer } from '../contracts/types';
import { slotAssignmentId } from '../contracts/fleet';
import type { RivalState } from '../contracts/wave2-market';
import { datasetAvailableForNewWork } from './dataset-availability';
import { effectiveGovernance, governanceAudit, governanceCorruptionBps } from './governance-profile';
import { hasResearch } from './research';
import { characterProfileForModel } from './studio-character';
import { certificationIssue, usableCertificate } from './world-certificates';

type Propose = (payload: CommandPayload, label: string, speculative?: boolean) => boolean;
const bidPrices = { frontier: 9500, efficient: 8000, enterprise: 9000 } as const;

/** Mature rivals order the same paid work and use the same evidence as the player. */
export function proposeRivalGovernance(state: Readonly<GameState>, rival: RivalState, live: ProductOffer | undefined, propose: Propose): boolean {
  const world = state.slices.world;
  if (world?.unlockedWeek == null) return false;
  const owner = rival.companyId, week = state.week, models = state.slices.models.versions;
  const liveModel = live ? models[state.slices.products.deployments[live.deploymentId]?.modelId] : undefined;
  const candidates = Object.values(models).filter(model => model.companyId === owner && model.status !== 'checkpoint')
    .sort((a, b) => Number(b.id === liveModel?.id) - Number(a.id === liveModel?.id) || (b.createdWeek ?? 0) - (a.createdWeek ?? 0) || a.id.localeCompare(b.id));

  if (live && liveModel && governanceCorruptionBps(state, liveModel.id) >= 6000
    && propose({ kind: 'set_product_paused', productId: live.id, paused: true }, 'Paused a service with a drifting model.')) return true;
  if (hasResearch(state, owner, 'G4')) {
    for (const model of candidates) {
      if (governanceCorruptionBps(state, model.id) >= 6000 && propose({ kind: 'restore_model_integrity', modelId: model.id }, 'Funded restoration of an audited model.')) return true;
    }
  }

  const audited = candidates.flatMap(model => {
    const audit = governanceAudit(state, model.id);
    return audit ? [{ model, audit }] : [];
  });
  if (world.containment.threat && !state.slices.fleet.assignments[slotAssignmentId(owner, 'world.defender')]) {
    const strongest = [...audited].sort((a, b) => (effectiveGovernance(state, b.model.id)?.containment ?? 0)
      - (effectiveGovernance(state, a.model.id)?.containment ?? 0));
    for (const { model, audit } of strongest) {
      if (propose({ kind: 'assign_model_slot', slotId: 'world.defender', modelId: model.id, reportId: audit.reportId, scaleCU: 8, oversightBps: 5000 },
        'Assigned a paid audit candidate to containment.')) return true;
    }
    if (hasResearch(state, owner, 'G2') && propose({ kind: 'start_research', researchId: 'G3' }, 'Started runtime integrity research.', true)) return true;
  }

  const jurisdictions = [...JURISDICTION_IDS].sort((a, b) => JURISDICTIONS[b].marketWeight - JURISDICTIONS[a].marketWeight);
  for (const id of jurisdictions) {
    const jurisdiction = world.governance.jurisdictions[id];
    if (Math.max(jurisdiction.level, jurisdiction.proposal?.level ?? 0) === 0 && rival.style !== 'enterprise') continue;
    for (const { model } of audited.slice(0, 3)) {
      if (!certificationIssue(state, jurisdiction, model, week) && propose({ kind: 'certify_model', jurisdictionId: id, modelId: model.id },
        `Ordered certification in ${JURISDICTIONS[id].name}.`, true)) return true;
    }
  }

  for (const tender of Object.values(world.governance.tenders).sort((a, b) => a.openedWeek - b.openedWeek || a.id.localeCompare(b.id))) {
    if (tender.status !== 'open' || tender.bids[owner]) continue;
    const candidate = audited.find(row => usableCertificate(state, tender.jurisdictionId, owner, row.model.id, tender.level));
    if (!candidate) continue;
    const informed = Object.values(world.intelligence.reports).some(report => report.companyId === owner && report.targetCompanyId === state.playerCompanyId
      && report.tenderId === tender.id && report.payload?.topic === 'tender' && report.payload.filed);
    if (propose({ kind: 'bid_tender', tenderId: tender.id, modelId: candidate.model.id, priceBps: bidPrices[rival.style] - (informed ? 300 : 0) },
      'Filed a bid on an open public tender.')) return true;
  }

  if (week % 13 === 0 && propose({ kind: 'commission_intelligence_report', targetCompanyId: state.playerCompanyId, topic: 'governance' },
    'Commissioned a rival compliance file.', true)) return true;
  if (hasResearch(state, owner, 'G2')) {
    if (liveModel && characterProfileForModel(liveModel).alignment < 7000) {
      const policyData = Object.values(state.slices.data.packets).filter(packet => packet.companyId === owner && packet.prepared && packet.policy
        && datasetAvailableForNewWork(state, owner, packet.id)).sort((a, b) => b.qualityBps - a.qualityBps || a.id.localeCompare(b.id));
      for (const packet of policyData) {
        if (propose({ kind: 'start_training', baseModelId: liveModel.id, packetId: packet.id, recipeId: 'policy-boundary-discrimination' },
          'Funded a policy adaptation for government qualification.', true)) return true;
      }
    }
    for (const model of candidates.slice(0, 4)) {
      const auditedModel = audited.some(row => row.model.id === model.id);
      const suiteId = auditedModel ? 'workload-slices-1' : 'character-audit-1';
      if (!Object.values(state.slices.models.reports).some(report => report.modelId === model.id && report.suiteId === suiteId)
        && propose({ kind: 'evaluate_model', modelId: model.id, suiteId }, 'Funded an exact model evaluation for government qualification.', true)) return true;
    }
  } else {
    for (const researchId of ['G2', 'R10A', 'R1A']) {
      if (propose({ kind: 'start_research', researchId }, 'Started research for paid governance evidence.', true)) return true;
    }
  }
  return false;
}
