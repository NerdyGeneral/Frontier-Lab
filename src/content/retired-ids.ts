/** Content ids that a save may still name after they were removed from the live tables.
 * When a research program, recipe, suite, order, buyer, profile or segment is removed, add
 * its id here instead of deleting it outright, so saves that recorded it stay valid. Game
 * rules never offer a retired id again; validators only use this to resolve history. */
export type RetiredIdKind = 'research' | 'recipes' | 'suites' | 'orders' | 'buyers' | 'profiles' | 'segments';

export const RETIRED_IDS: Readonly<Record<RetiredIdKind, readonly string[]>> = {
  research: [],
  recipes: [],
  suites: [],
  orders: [],
  buyers: [],
  profiles: [],
  segments: [],
};

/** True when `id` is in today's table (`known`) or was retired from it. */
export function isKnownOrRetired(kind: RetiredIdKind, id: string, known: ReadonlySet<string> | readonly string[],
  retired: Readonly<Record<RetiredIdKind, readonly string[]>> = RETIRED_IDS): boolean {
  return (known instanceof Set ? known.has(id) : (known as readonly string[]).includes(id)) || retired[kind].includes(id);
}
