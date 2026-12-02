import type { GameContent, GameState } from '../contracts/types';

/** Tests set FRONTIER_ENGINE_STRICT=1. Strict mode keeps every full validation and
 * turns off weekly recovery, so a state that only passes because a check was
 * skipped, or a week that only finishes by cancelling commands, still fails. */
export const strictEngine = (): boolean => typeof process !== 'undefined' && process.env?.FRONTIER_ENGINE_STRICT === '1';

// A state object the engine itself produced or loaded has already passed full
// validation against this content. States are immutable values: every engine
// operation returns a new object, so a remembered object cannot have changed.
const validated = new WeakMap<GameState, GameContent>();
export function rememberValid<T extends GameState>(state: T, content: GameContent): T { validated.set(state, content); return state; }
/** True only outside strict mode, for the exact object and content validated before. */
export function knownValid(state: GameState, content: GameContent): boolean { return !strictEngine() && validated.get(state) === content; }
