/** Additive, opt-in research for Connected Company campaigns. Existing paid
 * reports and installations keep their original protocols and saved values. */
export const EVIDENCE_RESEARCH_IDS = ['R1B', 'R8B'] as const;
export const isEvidenceResearch = (id: string): boolean => (EVIDENCE_RESEARCH_IDS as readonly string[]).includes(id);

/** Reject new evidence hidden under a historical header before migration has
 * an opportunity to change that header. Ordinary product workloads are older
 * features and are intentionally not a match here. */
export function containsEvidenceResearchFeatures(value: unknown): boolean {
  if (!value || typeof value !== 'object') return false;
  const item = value as Record<string, unknown>;
  if (item.suiteId === 'workload-slices-1'
    || typeof item.researchId === 'string' && isEvidenceResearch(item.researchId)
    || (item.kind === 'install_product_efficiency' || item.kind === 'routing') && Object.hasOwn(item, 'calibration')
    || Object.hasOwn(item, 'routingMode')
    || Object.hasOwn(item, 'calibrationFingerprint')
    || Object.hasOwn(item, 'calibrationContext')
    || Object.hasOwn(item, 'calibratedRouting')
    || Array.isArray(item.completed) && item.completed.some(id => typeof id === 'string' && isEvidenceResearch(id))
    || item.completedByCompany && typeof item.completedByCompany === 'object'
      && Object.values(item.completedByCompany).some(ids => Array.isArray(ids) && ids.some(id => typeof id === 'string' && isEvidenceResearch(id)))) return true;
  return Object.values(item).some(containsEvidenceResearchFeatures);
}
