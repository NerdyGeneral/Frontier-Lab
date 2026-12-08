import type { GameState } from '../../src/contracts/types';

// What the 1.0.0-alpha.16 upgrade step adds to the model slice of an older save, spelled out so
// preservation tests can compare a loaded save with the release that wrote it.

/** Variant effects a deployment variant was admitted with in every release before alpha.16. */
const VARIANT_TERMS = {
  compression: { servingWorkBps: 8000, memoryBps: 10000, scorePenaltyBps: 300 },
  'memory-format': { servingWorkBps: 10000, memoryBps: 5000, scorePenaltyBps: 500 },
} as const;

/** The model slice of an older save as the alpha.16 step fills it. */
export function alpha16Models(models: GameState['slices']['models']): GameState['slices']['models'] {
  const old = models as Partial<GameState['slices']['models']>;
  return {
    ...models,
    applicationRuns: Object.fromEntries(Object.entries(models.applicationRuns).map(([id, run]) => [id, { ...run, terms: run.terms ?? { ...VARIANT_TERMS[run.variant] } }])),
    sandboxRuns: old.sandboxRuns ?? {},
    developmentPlans: old.developmentPlans ?? {},
    developmentPlanArchive: old.developmentPlanArchive ?? {},
  };
}

/** A copy of `state` without the fields the alpha.16 step adds, for digests of older releases. */
export function withoutAlpha16Fields(state: GameState): GameState {
  const copy = structuredClone(state);
  const models = copy.slices.models as Partial<GameState['slices']['models']>;
  for (const run of Object.values(models.applicationRuns ?? {})) delete (run as Partial<typeof run>).terms;
  if (models.developmentPlans && !Object.keys(models.developmentPlans).length) delete models.developmentPlans;
  if (models.developmentPlanArchive && !Object.keys(models.developmentPlanArchive).length) delete models.developmentPlanArchive;
  const world = copy.slices.world as GameState['slices']['world'] | undefined;
  for (const row of Object.values(world?.containment?.restoring ?? {})) delete (row as Partial<typeof row>).startedWeek;
  for (const tender of Object.values(world?.governance?.tenders ?? {})) if (tender.award) delete (tender.award as Partial<typeof tender.award>).requiredPoints;
  // Companies gained an equity buyback history, and sites a record of the kits their order may buy.
  for (const company of Object.values(copy.slices.company.companies)) {
    const finance = company.finance as Partial<typeof company.finance>;
    if (finance.buybacks && !finance.buybacks.length) delete finance.buybacks;
  }
  for (const site of Object.values(copy.slices.compute.facilities ?? {})) {
    const materials = site.materials as Partial<NonNullable<typeof site.materials>> | undefined;
    if (materials && materials.purchase === null) delete materials.purchase;
  }
  // Chip successors gained `lineage`; an older successor's lineage is its one improvement.
  const designs = (copy.slices.compute as Partial<GameState['slices']['compute']>).chipDesigns ?? {};
  for (const design of Object.values(designs)) {
    const successor = design.successor as { improvement: string; lineage?: string[] } | undefined;
    if (successor?.lineage?.length === 1 && successor.lineage[0] === successor.improvement) delete successor.lineage;
  }
  // Era design receipts gained `scaleCostBps`; an older receipt charged every parameter in full.
  const seen = new Set<object>();
  const visit = (value: unknown): void => {
    if (!value || typeof value !== 'object' || seen.has(value)) return;
    seen.add(value);
    if (Array.isArray(value)) { for (const item of value) visit(item); return; }
    const record = value as Record<string, unknown>;
    if (record.version === 1 && Array.isArray(record.researchIds) && typeof record.computeEfficiencyBps === 'number'
      && typeof record.checkpointOverheadBps === 'number' && record.scaleCostBps === 10_000) delete record.scaleCostBps;
    for (const child of Object.values(record)) visit(child);
  };
  visit(copy.slices);
  return copy;
}

/** The compute slice of an older save as the alpha.16 step fills it. */
export function alpha16Compute(compute: GameState['slices']['compute']): GameState['slices']['compute'] {
  return {
    ...compute,
    chipDesigns: Object.fromEntries(Object.entries(compute.chipDesigns ?? {}).map(([id, design]) => [id, design.successor
      ? { ...design, successor: { ...design.successor, lineage: design.successor.lineage ?? [design.successor.improvement] } } : design])),
    facilities: Object.fromEntries(Object.entries(compute.facilities ?? {}).map(([id, site]) => [id, site.materials
      ? { ...site, materials: { ...site.materials, purchase: site.materials.purchase ?? null } } : site])),
  };
}

/** The company slice of an older save as the alpha.16 step fills it. */
export function alpha16Company(company: GameState['slices']['company']): GameState['slices']['company'] {
  return {
    ...company,
    companies: Object.fromEntries(Object.entries(company.companies).map(([id, row]) => [id,
      { ...row, finance: { ...row.finance, buybacks: row.finance.buybacks ?? [] } }])),
  };
}
