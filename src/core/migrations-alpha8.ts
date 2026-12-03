import type { GameState } from '../contracts/types';
import { backfillAlpha8CharacterConsequences } from './migrations-alpha8-character-consequences';
import { backfillPolicyCharacterThresholds } from './migrations-alpha8-policy-character';
import { backfillCharacterTests } from './migrations-alpha8-character-tests';
import { backfillAlpha8StudioCharacter } from './migrations-alpha8-studio-character';
import { backfillAlpha8OrdinaryCharter } from './migrations-alpha8-ordinary-charter';

/** Fields introduced after the playable alpha.7 release are filled here, from alpha.7
 * records. Each backfill is independent and lives in migrations-alpha8-<name>.ts.
 * Close this list once a playable alpha.8 build is released. */
export const ALPHA_8_BACKFILLS: readonly ((state: GameState) => void)[] = [backfillAlpha8StudioCharacter, backfillCharacterTests, backfillAlpha8CharacterConsequences, backfillPolicyCharacterThresholds, backfillAlpha8OrdinaryCharter];
