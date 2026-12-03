import type { GameContent, HardwareDefinition } from '../contracts/types';

/** Content ids that a save may still name after they were removed from the live tables.
 * When a research program, recipe, suite, order, buyer, profile, segment, hardware kind,
 * campaign origin or chapter is removed, add its id here instead of deleting it outright, so
 * saves that recorded it stay valid. Game rules never offer a retired id again; validators only
 * use this to resolve history. */
export type RetiredIdKind = 'research' | 'recipes' | 'suites' | 'orders' | 'buyers' | 'profiles' | 'segments' | 'hardware' | 'origins' | 'chapters';

export const RETIRED_IDS: Readonly<Record<RetiredIdKind, readonly string[]>> = {
  research: [],
  recipes: [],
  suites: [],
  orders: [],
  buyers: [],
  profiles: [],
  segments: [],
  hardware: [],
  origins: [],
  chapters: [],
};

/** The last definition of each retired hardware kind. Racks bought with it keep running on it,
 * so a hardware id in RETIRED_IDS.hardware must have its definition here. */
export const RETIRED_HARDWARE: readonly HardwareDefinition[] = [];

/** True when `id` is in today's table (`known`) or was retired from it. */
export function isKnownOrRetired(kind: RetiredIdKind, id: string, known: ReadonlySet<string> | readonly string[],
  retired: Readonly<Record<RetiredIdKind, readonly string[]>> = RETIRED_IDS): boolean {
  return (known instanceof Set ? known.has(id) : (known as readonly string[]).includes(id)) || retired[kind].includes(id);
}

/** A standard hardware kind by id: today's definition, or the last one of a retired kind. */
export function standardHardware(content: Pick<GameContent, 'hardware'>, id: string): HardwareDefinition | undefined {
  return content.hardware.find(item => item.id === id)
    ?? (RETIRED_IDS.hardware.includes(id) ? RETIRED_HARDWARE.find(item => item.id === id) : undefined);
}
