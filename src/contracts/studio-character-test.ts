import type { CharacterAuditTerms, CharacterProfile, MeasuredCharacterStat } from './studio-character';

export type StudioCharacterSuiteId = 'character-audit-1' | 'interpretability-probe-1';
export type CharacterCaseCounts = Record<MeasuredCharacterStat, number>;
interface CharacterTestBaseline {
  baselineReportId: string;
  modelFingerprint: string;
  forecast: CharacterProfile;
}
export type CharacterTestAdmission = CharacterTestBaseline & (
  { kind: 'character-audit'; protocol: 'character-audit-1'; evidenceKey: string; casesByStat: CharacterCaseCounts; trueStats: CharacterCaseCounts; derivation: CharacterAuditTerms }
  | { kind: 'probe'; protocol: 'interpretability-probe-1'; revealChanceBps: number; narrowedRangeBps: number });
export type CharacterTestResult =
  { kind: 'character-audit'; forecast: CharacterProfile; measured: CharacterProfile; casesByStat: CharacterCaseCounts; passedByStat: CharacterCaseCounts }
  | { kind: 'probe'; forecast: CharacterProfile; rangeBps: number; foundQuirk: boolean };
export interface CharacterTestRecord { admission: CharacterTestAdmission; result: CharacterTestResult | null }
