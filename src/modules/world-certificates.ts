import type { GameState, ModelVersion, ProductOffer, Rejection } from '../contracts/types';
import type { Certificate, JurisdictionId, JurisdictionState, LawLevel } from '../contracts/world';
import type { SlotSkill } from '../content/governance/types';
import { AI_LAWS, GRANT_RULES, JURISDICTION_IDS, JURISDICTIONS, MARKET_ACCESS_RULES } from '../content/governance/jurisdictions';
import { CORRUPTION_RULES } from '../content/governance/containment';
import { GOVERNANCE_SLOTS } from '../content/governance/slots';
import { mulDiv } from '../core/math';
import { resolveProductRouting } from './calibrated-routing';
import { isPaidChallengeReport } from './model-challenges';
import { effectiveGovernance, getGovernanceSlot, governanceAudit, governanceCorruptionBps, hasEnhancedMonitoring, isGovernanceFrontierModel,
  isGovernanceProtected, isGovernanceRestoring } from './governance-profile';

const BPS = 10_000;

export function governmentRejection(message: string, code: Rejection['code'] = 'NOT_READY'): Rejection {
  return { code, message };
}

export function governmentModel(state: Readonly<GameState>, companyId: string, modelId: string): ModelVersion | undefined {
  const model = state.slices.models.versions[modelId];
  return model?.companyId === companyId && (model.status === 'evaluated' || model.status === 'released') ? model : undefined;
}

export function certificationLevel(jurisdiction: JurisdictionState): 1 | 2 {
  return jurisdiction.level === 2 || jurisdiction.proposal?.level === 2 ? 2 : 1;
}

export function usableCertificate(state: Readonly<GameState>, jurisdictionId: JurisdictionId, companyId: string, modelId: string,
  minimumLevel: LawLevel = 1): Certificate | undefined {
  return Object.values(state.slices.world.governance.certificates).find(item => item.jurisdictionId === jurisdictionId
    && item.companyId === companyId && item.modelId === modelId && item.status === 'valid' && item.level >= minimumLevel);
}

export function certificationEvidenceIssue(state: Readonly<GameState>, model: ModelVersion, level: 1 | 2, atWeek: number): string | null {
  const law = AI_LAWS[level], profile = effectiveGovernance(state, model.id, atWeek);
  if (!profile) return 'Run a Character audit on this exact model.';
  if (law.requiresWorkloadReport && !Object.values(state.slices.models.reports).some(report => report.companyId === model.companyId
    && report.modelId === model.id && report.suiteId === 'workload-slices-1' && isPaidChallengeReport(state, report, atWeek))) {
    return 'Run the Workload slices evaluation on this exact model.';
  }
  if (profile.alignment < law.minAlignmentBps || profile.robustness < law.minRobustnessBps) {
    return `Requires alignment at least ${law.minAlignmentBps / 100} and robustness at least ${law.minRobustnessBps / 100} after corruption.`;
  }
  const corruption = governanceCorruptionBps(state, model.id);
  if (law.requiresProtected && !isGovernanceProtected(state, model.id, atWeek)) return 'This model must be protected before it can receive a tier 2 certificate.';
  if (law.maxCorruptionBps !== null && corruption > law.maxCorruptionBps) return `Tier 2 requires corruption at or below ${law.maxCorruptionBps / 100}.`;
  if (law.requiresEnhancedMonitoring && !hasEnhancedMonitoring(state, model.companyId, atWeek)) return 'Tier 2 requires Service monitor coverage of 80% or more in the preceding week.';
  if (isGovernanceRestoring(state, model.id) || corruption >= CORRUPTION_RULES.rogueBps) return 'Restore this model and wait for it to return to service before certifying it.';
  return null;
}

export function certificationIssue(state: Readonly<GameState>, jurisdiction: JurisdictionState, model: ModelVersion, atWeek: number): string | null {
  const level = certificationLevel(jurisdiction);
  return certificationEvidenceIssue(state, model, level, atWeek)
    ?? (usableCertificate(state, jurisdiction.id, model.companyId, model.id, level) ? 'This exact model already holds a sufficient certificate.' : null);
}

export function grantKey(jurisdictionId: JurisdictionId, companyId: string): string {
  return `${jurisdictionId}:${companyId}`;
}

export function governmentGrantIssue(state: Readonly<GameState>, jurisdiction: JurisdictionState, model: ModelVersion, atWeek: number): string | null {
  if (!usableCertificate(state, jurisdiction.id, model.companyId, model.id)) return 'This exact model needs a valid certificate in this jurisdiction.';
  const profile = effectiveGovernance(state, model.id, atWeek);
  if (!profile || profile.alignment < GRANT_RULES.minAlignmentBps) return `The model needs effective alignment of at least ${GRANT_RULES.minAlignmentBps / 100}.`;
  if (!isGovernanceFrontierModel(state, model.id, atWeek)) return 'Choose a frontier-class model with its own Expanded capabilities evaluation.';
  if (state.slices.world.governance.grants[grantKey(jurisdiction.id, model.companyId)]) return 'Your company already claimed this jurisdiction’s grant.';
  if (jurisdiction.budgetCents < JURISDICTIONS[jurisdiction.id].grantCents + GRANT_RULES.budgetReserveCents) return 'The jurisdiction needs more uncommitted grant funds.';
  return null;
}

const policyAnalyst = GOVERNANCE_SLOTS.find(slot => slot.id === 'world.policy-analyst')!;

export function governmentModelFit(model: ModelVersion, profile: NonNullable<ReturnType<typeof effectiveGovernance>>,
  weights: Partial<Record<SlotSkill, number>>): number {
  const dimensions: Partial<Record<SlotSkill, number>> = { ...model.capabilityBps, ...model.advancedCapabilities,
    ...profile, reliability: model.reliabilityBps };
  let sum = 0;
  for (const [key, weight] of Object.entries(weights)) sum += (dimensions[key as SlotSkill] ?? 0) * weight;
  return Math.floor(sum / 100);
}

export function governmentAnalystFit(state: Readonly<GameState>, companyId: string, atWeek: number): number {
  const analyst = getGovernanceSlot(state, companyId, 'world.policy-analyst', atWeek);
  if (!analyst?.profile) return 0;
  const model = state.slices.models.versions[analyst.assignment.modelId];
  return model ? governmentModelFit(model, analyst.profile, policyAnalyst.weights) : 0;
}

export function certificationFeeCents(state: Readonly<GameState>, companyId: string, level: 1 | 2, atWeek: number): number {
  const discount = Math.min(3000, Math.max(0, Math.floor((governmentAnalystFit(state, companyId, atWeek) - 4000) / 2)));
  return mulDiv(AI_LAWS[level].certificationFeeCents, BPS - discount, BPS);
}

export function governmentModelAccessBps(state: Readonly<GameState>, companyId: string, modelId: string,
  levels?: Partial<Record<JurisdictionId, LawLevel>>): number {
  if (state.slices.world?.unlockedWeek == null) return BPS;
  let weight = 0;
  for (const id of JURISDICTION_IDS) {
    const level = levels?.[id] ?? state.slices.world.governance.jurisdictions[id].level;
    if (level === 0 || usableCertificate(state, id, companyId, modelId, level)) weight += JURISDICTIONS[id].marketWeight;
  }
  return MARKET_ACCESS_RULES.floorBps + mulDiv(MARKET_ACCESS_RULES.spanBps, weight, 100);
}

export function governmentProductAccessBps(state: Readonly<GameState>, product: ProductOffer,
  levels?: Partial<Record<JurisdictionId, LawLevel>>): number {
  if (state.slices.world?.unlockedWeek == null) return BPS;
  const deployment = state.slices.products.deployments[product.deploymentId];
  const primaryId = product.publicModelId ?? deployment?.modelId;
  if (!primaryId) return BPS;
  const primary = governmentModelAccessBps(state, product.companyId, primaryId, levels);
  const routing = resolveProductRouting(state, product);
  if (!routing.secondaryModelId || !routing.secondaryShareBps) return primary;
  const secondary = governmentModelAccessBps(state, product.companyId, routing.secondaryModelId, levels);
  return Math.floor((primary * (BPS - routing.secondaryShareBps) + secondary * routing.secondaryShareBps) / BPS);
}

export function governmentJurisdictionAccessBps(state: Readonly<GameState>, product: ProductOffer, jurisdictionId: JurisdictionId): number {
  if (state.slices.world?.unlockedWeek == null) return BPS;
  const level = state.slices.world.governance.jurisdictions[jurisdictionId].level;
  if (level === 0) return BPS;
  const primary = product.publicModelId ?? state.slices.products.deployments[product.deploymentId]?.modelId;
  const routing = resolveProductRouting(state, product), share = routing.secondaryShareBps;
  const primaryShare = primary && usableCertificate(state, jurisdictionId, product.companyId, primary, level) ? BPS - share : 0;
  const secondaryShare = routing.secondaryModelId && share && usableCertificate(state, jurisdictionId, product.companyId, routing.secondaryModelId, level) ? share : 0;
  return primaryShare + secondaryShare;
}

export function getGovernmentView(state: Readonly<GameState>, jurisdictionId: JurisdictionId, companyId = state.playerCompanyId) {
  const definition = JURISDICTIONS[jurisdictionId], jurisdiction = state.slices.world.governance.jurisdictions[jurisdictionId];
  const requestedLevel = certificationLevel(jurisdiction), atWeek = state.week;
  const certificates = Object.values(state.slices.world.governance.certificates)
    .filter(item => item.jurisdictionId === jurisdictionId && item.companyId === companyId)
    .sort((a, b) => b.issuedWeek - a.issuedWeek || a.id.localeCompare(b.id));
  const models = Object.values(state.slices.models.versions).filter(model => governmentModel(state, companyId, model.id))
    .map(model => ({ modelId: model.id, name: model.name,
      certificationReason: certificationIssue(state, jurisdiction, model, atWeek), certificationFeeCents: certificationFeeCents(state, companyId, requestedLevel, atWeek),
      grantReason: governmentGrantIssue(state, jurisdiction, model, atWeek), accessBps: governmentModelAccessBps(state, companyId, model.id),
      auditReportId: governanceAudit(state, model.id, atWeek)?.reportId ?? null,
    }));
  const productAccess = Object.values(state.slices.products.offers).filter(product => product.companyId === companyId && product.status === 'active')
    .map(product => ({ productId: product.id, name: product.name, accessBps: governmentProductAccessBps(state, product),
      jurisdictionAccessBps: governmentJurisdictionAccessBps(state, product, jurisdictionId) }));
  return { definition, jurisdiction, requestedLevel, certificates, models, productAccess, accessBps: productAccess.length ? Math.max(...productAccess.map(row => row.accessBps)) : null,
    jurisdictionAccessBps: productAccess.length ? Math.max(...productAccess.map(row => row.jurisdictionAccessBps)) : null,
    grant: state.slices.world.governance.grants[grantKey(jurisdictionId, companyId)] ?? null };
}
