/**
 * Release 1.4 (Governance) — shared content types.
 * Destination: src/contracts/world-governance.ts (types) — the tables in this folder go to src/content/world-*.ts.
 *
 * Conventions (from the 1.0 foundation): money is integer cents, rates and scores are basis points
 * (0..10000, displayed as 0..100 with two decimals dropped), compute is RESOURCE_SCALE (1e9) units.
 * Every table is a pure constant: no table is compared by equality against a saved record (saved
 * records store what was paid; validators check bounds only — see SPEC.md "Validation rules").
 */

/** Capability and advanced skill domains that already exist on ModelVersion (src/contracts/types.ts:118,
 * src/contracts/advanced-skills.ts:2). */
export type CapabilityDomain = 'conversation' | 'documents' | 'coding' | 'tools';
export type AdvancedDomain = 'reasoning' | 'longContext' | 'multimodal';

/** New in 1.4. Derived model statistics (see governance-profile.ts and SPEC.md section 3). */
export type GovernanceStat =
  | 'alignment' | 'robustness' | 'corrigibility' | 'autonomy' | 'strategy'
  | 'integrity' | 'containment' | 'goalStability' | 'opacity';
/** The five statistics the governance audit measures directly; the other four are recomputed from them. */
export type MeasuredGovernanceStat = 'alignment' | 'robustness' | 'corrigibility' | 'autonomy' | 'strategy';

export type CharterPriority = 'oversight' | 'truth' | 'cooperation' | 'initiative';
export type CharterWeights = Record<CharterPriority, number>; // whole numbers summing to 100

export type JurisdictionId = 'atlantic' | 'pacific' | 'continental' | 'southern';
export type LawLevel = 0 | 1 | 2;
export type FactionId = 'guardian' | 'nexus' | 'sovereign' | 'architect';
export type ConsortiumId = 'open-systems' | 'assurance';
export type IntelTopic = 'fleet' | 'governance' | 'roadmap' | 'tender';
export type TenderKind = 'research' | 'operations';
export type StaffRole = 'research' | 'ml' | 'data' | 'infrastructure' | 'commercial' | 'hardware';

/**
 * ASSUMED FROM RELEASE 1.1 (slot framework). Reproduced here so this folder type-checks alone.
 * 1.4 adds GovernanceStat to the SlotSkill union; nothing else in the schema changes.
 */
export type SlotSkill = CapabilityDomain | AdvancedDomain | 'reliability' | 'planning' | GovernanceStat;
export type SlotEvidence =
  | { kind: 'suite'; suiteId: string }
  | { kind: 'certification'; minimumLevel: LawLevel }
  | { kind: 'none' };
export interface SlotDefinition {
  id: string;
  system: string;
  name: string;
  /** Whole-number weights that sum to 100. */
  weights: Partial<Record<SlotSkill, number>>;
  /** 0..10000. How much the behaviour profile matters to incident risk and review cost (1.1). */
  safetySensitivityBps: number;
  requires: readonly SlotEvidence[];
  installStep: string | null;
  baseline: { role: StaffRole; staffPoints: number };
  automates: readonly { id: string; name: string; minPlanningBps: number }[];
  logs: { domain: CapabilityDomain | AdvancedDomain; unitsPerWeek: number } | null;
  /** Serving-class work this slot requests each week, RESOURCE_SCALE units (serving category tagged `workClass: 'operations'`, 1.1 §3.2).
   * `null` means the player sets it with a command (the defender's compute limit). */
  workCUwPerWeek: number | null;
  /** New 1.4 flag: whether a model in this slot counts as *operating* (autonomous) for corruption stress. */
  operating: boolean;
  /** The same slot in the release 1.1 draft's richer schema (release-1.1/content/slots.ts `SlotDefinition`). */
  release11: Release11SlotFields;
}
/** Fields of the 1.1 draft's SlotDefinition that the DD 3.2 schema does not have. Unit values are whole output units per CUw
 * (the 1.1 staff units are RESOURCE_SCALE-scaled; these 1.4 units are plain points). */
export interface Release11SlotFields {
  unit: 'mitigation' | 'standing' | 'intel' | 'civic';
  parityUnitsPerCUw: number;
  demandCapBps: number;
  scale: { minCU: number; maxCU: number; stepCU: number; defaultCU: number };
  oversightRole: StaffRole;
  priority: number;
  riskOutcome: 'fault' | 'incident';
  faultsPerCUwAtFullRiskMicro: number;
  logsUnitsPerCUw: number;
}
