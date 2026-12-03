import type { GameState } from '../contracts/types';

/** Alpha.7 contracts, qualifications and agent admissions retain their original terms. */
export function backfillAlpha8CharacterConsequences(state: GameState): void {
  for (const contract of Object.values(state.slices.products.commercialContracts ?? {})) {
    if (!Object.hasOwn(contract, 'conductPremium')) contract.conductPremium = null;
  }
  for (const contract of Object.values(state.slices.products.assuranceContracts ?? {})) {
    if (!Object.hasOwn(contract, 'characterRequirements')) contract.characterRequirements = null;
    for (const qualification of contract.qualifications) qualification.characterAudits ??= [];
  }
  for (const job of Object.values(state.slices.agents.jobs)) {
    if (!Object.hasOwn(job.model, 'characterTerms')) job.model.characterTerms = null;
  }
}
