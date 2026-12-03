import type { GameState, ProductOffer, WeeklyUsage } from '../contracts/types';
import type { EvidenceCheckUsage, EvidenceCheckView } from '../contracts/wave6-evidence';
import type { ProductEfficiencyInstall } from '../contracts/wave4-research';
import { EVIDENCE_LINKS } from '../content/wave6-evidence';
import { checkedInteger, mulDiv } from '../core/math';

const check = (condition: unknown, message: string): void => { if (!condition) throw new Error(message); };
const identifier = (value: unknown): boolean => typeof value === 'string' && value.length > 0 && value.length <= 200 && !/[\u0000-\u001f\u007f]/.test(value);
const key = (productId: string) => productId + ':evidence-links';

/** Source/model identities are captured at rollout. A future index replacement needs a new rollout. */
export function evidenceInputsMatch(state: Readonly<GameState>, installation: ProductEfficiencyInstall): boolean {
  const product = state.slices.products.offers[installation.productId];
  const retrieval = state.slices.products.retrievalInstalls?.[installation.productId];
  return !!product && product.kind === 'business-docs' && product.companyId === installation.companyId
    && state.slices.products.deployments[product.deploymentId]?.modelId === installation.modelId
    && retrieval?.status === 'active' && retrieval.companyId === installation.companyId
    && retrieval.id === installation.retrievalId && retrieval.evidence.packetId === installation.evidencePacketId;
}

export function activeEvidenceCheck(state: Readonly<GameState>, productId: string): ProductEfficiencyInstall | null {
  const installation = state.slices.products.efficiencyInstalls?.[key(productId)];
  return installation?.kind === 'evidence-links' && installation.status === 'active' && installation.enabled && evidenceInputsMatch(state, installation)
    ? installation : null;
}

export function evidenceSupportBps(qualityBps: number, documentCoverageBps: number, freshnessBps: number): number {
  return mulDiv(mulDiv(qualityBps, documentCoverageBps, 10000), freshnessBps, 10000);
}

/** The fixed check is additional work after every inference, route and cache adjustment. */
export function evidenceWorkPerRequest(state: Readonly<GameState>, productId: string): number {
  return activeEvidenceCheck(state, productId) ? EVIDENCE_LINKS.workPerRequestCUw : 0;
}

/** Request counts and checking work follow from the week's served work and its own stored meter. */
function evidenceCheckCounts(meter: Pick<EvidenceCheckUsage, 'requestWorkCUw' | 'checkWorkPerRequest'>, requestedWork: number, executedWork: number) {
  return { requestedRequests: mulDiv(requestedWork, 1, meter.requestWorkCUw, 'ceil'),
    // A partial request can consume work but cannot provide a completed support check.
    checkedRequests: mulDiv(executedWork, 1, meter.requestWorkCUw),
    checkWorkCUw: mulDiv(executedWork, meter.checkWorkPerRequest, meter.requestWorkCUw) };
}

function measuredEvidence(input: Pick<EvidenceCheckUsage, 'installationId' | 'retrievalId' | 'packetId' | 'qualityBps' | 'documentCoverageBps' | 'freshnessBps' | 'requestWorkCUw' | 'checkWorkPerRequest'>,
  requestedWork: number, executedWork: number): EvidenceCheckUsage {
  const supportBps = evidenceSupportBps(input.qualityBps, input.documentCoverageBps, input.freshnessBps);
  const { requestedRequests, checkedRequests, checkWorkCUw } = evidenceCheckCounts(input, requestedWork, executedWork);
  const supportedRequests = mulDiv(checkedRequests, supportBps, 10000);
  return { ...input, supportBps, requestedRequests, checkedRequests, supportedRequests,
    withheldRequests: checkedRequests - supportedRequests, uncheckedRequests: requestedRequests - checkedRequests, checkWorkCUw };
}

export function measureEvidenceChecks(state: Readonly<GameState>, product: ProductOffer, requestedWork: number, executedWork: number, requestWorkCUw: number): EvidenceCheckUsage | undefined {
  const installation = activeEvidenceCheck(state, product.id);
  if (!installation) return;
  const retrieval = state.slices.products.retrievalInstalls[product.id];
  return measuredEvidence({ installationId: installation.id, retrievalId: retrieval.id, packetId: retrieval.evidence.packetId,
    qualityBps: retrieval.evidence.qualityBps, documentCoverageBps: retrieval.evidence.documentCoverageBps,
    freshnessBps: retrieval.lastFreshnessBps, requestWorkCUw, checkWorkPerRequest: EVIDENCE_LINKS.workPerRequestCUw }, requestedWork, executedWork);
}

export function evidenceWithheldBps(usage: EvidenceCheckUsage | undefined): number {
  return usage?.checkedRequests ? mulDiv(usage.withheldRequests, 10000, usage.checkedRequests) : 0;
}

export function evidenceGoodForTrust(usage: EvidenceCheckUsage | undefined): boolean {
  return !usage || usage.checkedRequests > 0 && mulDiv(usage.supportedRequests, 10000, usage.checkedRequests) >= EVIDENCE_LINKS.trustSupportFloorBps;
}

export function getEvidenceCheckView(state: Readonly<GameState>, productId: string): EvidenceCheckView {
  const product = state.slices.products.offers[productId], installation = state.slices.products.efficiencyInstalls?.[key(productId)] ?? null;
  const retrieval = state.slices.products.retrievalInstalls?.[productId], active = !!activeEvidenceCheck(state, productId);
  const researched = !!product && (state.slices.research.completedByCompany[product.companyId] ?? []).includes('R6A');
  const capturedInputsMatch = !!installation && evidenceInputsMatch(state, installation);
  const last = state.slices.products.lastUsage[productId];
  return { researched, installation, active, capturedInputsMatch, retrievalReady: retrieval?.status === 'active',
    status: !researched ? 'Research Evidence links (R6A).' : !installation ? 'Install a checker for the current model and active retrieval index.'
      : installation.status === 'building' ? 'Implementation needs ML staff and development work.'
        : installation.status === 'ready' ? 'Implementation finished; activation is next week.'
          : !capturedInputsMatch ? 'The model or retrieval index changed. Install a new checker for these inputs.'
            : !installation.enabled ? 'Evidence checks are disabled.'
              : product.status !== 'active' ? 'Evidence checks are ready; the product is not serving.' : 'Check each completed query; withhold outputs without source support.',
    supportBps: retrieval?.status === 'active' ? evidenceSupportBps(retrieval.evidence.qualityBps, retrieval.evidence.documentCoverageBps, retrieval.lastFreshnessBps) : 0,
    usage: last?.evidence ?? null, usageWeek: last?.evidence ? last.week : null };
}

/**
 * A week's meter is history: it reconciles with the week's own served work and with the
 * request cost and check work it stored, whatever the evidence table or the support formula
 * say later. The counts add up, support stays within the captured source quality, coverage
 * and freshness, and a later index change never rewrites an earlier result. The current
 * week must also come from the active matching checker and the actual data upkeep.
 */
export function assertEvidenceCheckUsage(state: Readonly<GameState>, usage: WeeklyUsage): void {
  const product = state.slices.products.offers[usage.productId], evidence = usage.evidence;
  const active = activeEvidenceCheck(state, usage.productId);
  if (!evidence) {
    check(usage.week !== state.week || !active, 'An active evidence checker lost its settled support meter.');
    return;
  }
  check(product?.kind === 'business-docs', 'Only Business Documents can record citation support.');
  check(typeof evidence === 'object' && !Array.isArray(evidence), 'Evidence checking must retain a structured meter.');
  const identities = ['installationId', 'retrievalId', 'packetId'] as const;
  for (const name of identities) check(identifier(evidence[name]), 'Evidence checking lost a captured input identity.');
  check(evidence.installationId.startsWith('efficiency:') && evidence.retrievalId.startsWith('retrieval:'), 'Evidence checking lost its rollout or retrieval provenance.');
  const numericFields = ['qualityBps', 'documentCoverageBps', 'freshnessBps', 'supportBps', 'requestWorkCUw', 'checkWorkPerRequest', 'checkWorkCUw', 'requestedRequests', 'checkedRequests', 'supportedRequests', 'withheldRequests', 'uncheckedRequests'] as const;
  check(Object.keys(evidence).length === identities.length + numericFields.length, 'Evidence checking contains an unknown or missing field.');
  for (const name of numericFields) checkedInteger(evidence[name], 'Evidence checking ' + name);
  for (const name of ['qualityBps', 'documentCoverageBps', 'freshnessBps', 'supportBps'] as const) check(evidence[name] <= 10000, 'Evidence checking rate exceeds 100%.');
  check(evidence.checkWorkPerRequest > 0 && evidence.requestWorkCUw > evidence.checkWorkPerRequest, 'Evidence checking erased normal inference work.');
  const packet = state.slices.data.packets[evidence.packetId];
  check(packet && (packet.companyId ?? state.playerCompanyId) === product.companyId && packet.prepared && packet.rights.hosted
    && packet.qualityBps === evidence.qualityBps && packet.coverageBps.documents === evidence.documentCoverageBps, 'Evidence support differs from its owned prepared source.');
  const counts = evidenceCheckCounts(evidence, usage.requestedWork, usage.executedWork);
  check(evidence.requestedRequests === counts.requestedRequests && evidence.checkedRequests === counts.checkedRequests && evidence.checkWorkCUw === counts.checkWorkCUw
    && evidence.uncheckedRequests === evidence.requestedRequests - evidence.checkedRequests
    && evidence.withheldRequests === evidence.checkedRequests - evidence.supportedRequests
    && evidence.supportedRequests === mulDiv(evidence.checkedRequests, evidence.supportBps, 10000)
    && evidence.supportBps <= Math.min(evidence.qualityBps, evidence.documentCoverageBps, evidence.freshnessBps),
  'Evidence checking counts or work do not reconcile with actually executed requests.');
  check(evidence.checkWorkCUw <= usage.executedWork && evidence.checkWorkCUw >= evidence.checkedRequests * evidence.checkWorkPerRequest,
    'Evidence support was claimed without its executed checking work.');
  if (usage.week === state.week) {
    const retrieval = state.slices.products.retrievalInstalls[usage.productId];
    check(active && evidence.installationId === active.id && evidence.retrievalId === active.retrievalId && evidence.packetId === active.evidencePacketId,
      'Current evidence support has no active matching implementation.');
    check(retrieval?.lastUpkeepWeek === usage.week && evidence.freshnessBps === retrieval.lastFreshnessBps,
      'Current evidence support ignored the actual data upkeep.');
  }
}
