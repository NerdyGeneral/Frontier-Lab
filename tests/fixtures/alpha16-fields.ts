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
  return copy;
}
