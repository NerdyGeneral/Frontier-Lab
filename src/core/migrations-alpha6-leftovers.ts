import type { GameState } from '../contracts/types';
import type { RoutingPolicy } from '../contracts/strategic-variety';
import type { ProductEfficiencyInstall } from '../contracts/wave4-research';

/* Fields added in content version 1.0.0-alpha.6 while closing the validator audit, filled on an
 * older save. Every number below is a copy of the table it came from in 1.0.0-alpha.5; it must
 * never be edited, so that this step gives the same result however the live tables change later. */

/** ROUTING_POLICIES secondary request shares in alpha.5 (src/content/strategic-variety.ts). */
const ALPHA_5_ROUTING_SHARES: Readonly<Record<RoutingPolicy, number>> = { economy: 8000, balanced: 6000, quality: 2000 };

type Fill<T> = { -readonly [K in keyof T]?: T[K] };

/** Fills, in place:
 * - each routing installation's preset request share, from its product's routing policy
 *   (balanced when none was chosen).
 * Safe on a state that holds none of these records. */
export function backfillAlpha6Leftovers(state: GameState): void {
  const products = state.slices.products;
  for (const install of Object.values(products?.efficiencyInstalls ?? {}) as Fill<ProductEfficiencyInstall>[]) {
    if (!install || typeof install !== 'object' || install.kind !== 'routing' || install.presetShareBps !== undefined) continue;
    const policy = products.offers?.[install.productId ?? '']?.strategy?.routingPolicy ?? 'balanced';
    if (Object.hasOwn(ALPHA_5_ROUTING_SHARES, policy)) install.presetShareBps = ALPHA_5_ROUTING_SHARES[policy];
  }
}
