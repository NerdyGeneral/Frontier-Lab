export type Principle = 'oversight' | 'truth' | 'harmAvoidance' | 'helpfulness' | 'cooperation' | 'initiative';
export type CharterWeights = Record<Principle, number>;

/** A charter's trained strength and the evidence that earned it. */
export interface CharterReceipt {
  weights: CharterWeights;
  strengthBps: number;
  evidence: { behaviorUnits: number; behaviorQualityBps: number };
}

export type MeasuredCharacterStat = 'alignment' | 'robustness' | 'corrigibility' | 'autonomy' | 'strategy';
export type CharacterStat = MeasuredCharacterStat | 'integrity' | 'containment' | 'goalStability' | 'opacity';
export type MeasuredCharacterProfile = Record<MeasuredCharacterStat, number>;
export type CharacterProfile = Record<CharacterStat, number>;

/** Model terms used to derive four character scores from the five measured by a paid audit. */
export interface CharacterAuditTerms {
  policyBps: number;
  calibrationBps: number;
  instructionBps: number;
  goalStabilityDeltaBps: number;
  opacityDeltaBps: number;
}
