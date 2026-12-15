import type { GameState, SliceKey } from '../contracts/types';
import { cloneFrozenPlain, freezeDeep, isImmutableCopy } from './canonical';

/** Object.freeze does not protect Map/Set/Date internals. The existing state
 * boundary can admit these in extra fields, so preserve fresh-copy isolation
 * for them instead of treating a frozen outer object as immutable data. */
export function canReuseReadSnapshot(value: unknown): boolean {
  if (value === null || typeof value !== 'object') return typeof value !== 'function';
  if (isImmutableCopy(value)) return true;
  const prototype = Object.getPrototypeOf(value);
  if (!Object.isFrozen(value) || (!Array.isArray(value) && prototype !== Object.prototype && prototype !== null)) return false;
  return Object.values(value).every(canReuseReadSnapshot);
}

/** Private to one engine operation. applyResult replaces each written slice
 * with an owned clone, so its identity is a safe lifetime for a frozen view.
 * The small mutable coordinator fields (journal, queue, schedule, counters) are
 * copied on every read. Within runWeek individual queue, schedule and journal
 * entries are append/replace only, so we can reuse immutable copies of those too. */
export function createReadSnapshot(appendOnlyEntries = false): (state: GameState) => Readonly<GameState> {
  const copies = new WeakMap<object, object>();
  const frozenCopy = <T extends object>(source: T): T => {
    let copy = copies.get(source);
    if (!copy) {
      const plain = cloneFrozenPlain(source);
      copy = plain ?? freezeDeep(structuredClone(source));
      if (plain || canReuseReadSnapshot(copy)) copies.set(source, copy);
    }
    return copy as T;
  };
  return state => {
    // Command receipts are the one large coordinator record. The engine replaces
    // it rather than editing it in place (see `receipt` in
    // engine.ts), so its identity is as safe a cache key as a slice's.
    const { slices: current, commandReceipts, ...coordinator } = state;
    const { journal, scheduled, queuedCommands, lastTick, ...metadata } = coordinator;
    const fields = appendOnlyEntries ? { ...structuredClone(metadata),
      journal: journal.map(frozenCopy), scheduled: scheduled.map(frozenCopy),
      queuedCommands: queuedCommands.map(frozenCopy), lastTick: lastTick && frozenCopy(lastTick),
    } : structuredClone(coordinator);
    const snapshot: GameState = { ...fields, commandReceipts: frozenCopy(commandReceipts), slices: { ...current } };
    for (const key of Object.keys(current) as SliceKey[]) Object.assign(snapshot.slices, { [key]: frozenCopy(current[key]) });
    return freezeDeep(snapshot);
  };
}
