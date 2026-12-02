import type { GameState, SliceKey } from '../contracts/types';
import { freezeDeep } from './canonical';

/** Object.freeze does not protect Map/Set/Date internals. The existing state
 * boundary can admit these in extra fields, so preserve fresh-copy isolation
 * for them instead of treating a frozen outer object as immutable data. */
export function canReuseReadSnapshot(value: unknown): boolean {
  if (value === null || typeof value !== 'object') return typeof value !== 'function';
  const prototype = Object.getPrototypeOf(value);
  if (!Object.isFrozen(value) || (!Array.isArray(value) && prototype !== Object.prototype && prototype !== null)) return false;
  return Object.values(value).every(canReuseReadSnapshot);
}

/** Private to one engine operation. applyResult replaces each written slice
 * with an owned clone, so its identity is a safe lifetime for a frozen view.
 * The small mutable coordinator fields (journal, queue, schedule, counters) are
 * copied on every read. */
export function createReadSnapshot(): (state: GameState) => Readonly<GameState> {
  const copies = new WeakMap<object, object>();
  const frozenCopy = <T extends object>(source: T): T => {
    let copy = copies.get(source);
    if (!copy) {
      copy = freezeDeep(structuredClone(source));
      if (canReuseReadSnapshot(copy)) copies.set(source, copy);
    }
    return copy as T;
  };
  return state => {
    // Saved randomness and command receipts are the two large coordinator records.
    // The engine replaces them rather than editing them in place (see `receipt` in
    // engine.ts), so their identity is as safe a cache key as a slice's.
    const { slices: current, random, commandReceipts, ...coordinator } = state;
    const snapshot: GameState = { ...structuredClone(coordinator), random: frozenCopy(random), commandReceipts: frozenCopy(commandReceipts), slices: { ...current } };
    for (const key of Object.keys(current) as SliceKey[]) Object.assign(snapshot.slices, { [key]: frozenCopy(current[key]) });
    return freezeDeep(snapshot);
  };
}
