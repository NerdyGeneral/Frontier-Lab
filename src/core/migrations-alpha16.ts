import type { GameState } from '../contracts/types';
import { backfillEraScaleCost } from './migrations-alpha16-era-scale-cost';
import { backfillChipSuccessorLineage } from './migrations-alpha16-chip-generations';
import { backfillModelCollections } from './migrations-alpha16-model-collections';
import { backfillVariantTerms } from './migrations-alpha16-variants';
import { backfillWorldTerms } from './migrations-alpha16-world';
import { backfillEquityBuybacks } from './migrations-alpha16-equity-buybacks';
import { backfillFacilityMaterialPurchases } from './migrations-alpha16-order-materials';
import { backfillIncidentTrustCharges } from './migrations-alpha16-incidents';
import { backfillAlpha16Models } from './migrations-alpha16-models';
import { backfillSafeRolloutChoice } from './migrations-alpha16-safe-rollout';

/** What the 1.0.0-alpha.15.6 to 1.0.0-alpha.16 step fills in. A playable 1.0.0-alpha.15.6
 * build has been given out, so its step is closed: every saved field added after it
 * is filled here. Each piece of work adds one function, kept in its own file
 * (migrations-alpha16-<name>.ts), that fills its new fields in place. A function must be
 * safe to run on a state that holds none of the records it cares about, and must not
 * depend on the order of the others.
 *
 * A released version's step never changes. Once a build with this version has been
 * given to a player, new saved fields need the next version and a new list. */
export const ALPHA_16_BACKFILLS: readonly ((state: GameState) => void)[] = [
  backfillEraScaleCost,
  backfillChipSuccessorLineage,
  backfillWorldTerms,
  backfillVariantTerms,
  backfillModelCollections,
  backfillEquityBuybacks,
  backfillFacilityMaterialPurchases,
  backfillIncidentTrustCharges,
  backfillAlpha16Models,
  backfillSafeRolloutChoice,
];
