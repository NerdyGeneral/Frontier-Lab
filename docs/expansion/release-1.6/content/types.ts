/**
 * Release 1.6 (World crises and the Machine War branch) — shared content types.
 * Destination: src/content/world-types.ts (appended to the 1.4 unions).
 * Money is integer cents; rates and scores are basis points; compute is RESOURCE_SCALE units.
 */

export type ConflictKind = 'systemic' | 'infrastructure' | 'institutional' | 'integrity';
export type ForceClass = 'line' | 'armor' | 'air';
export type TheatreId = 'north' | 'central' | 'east' | 'west' | 'south' | 'frontier';
/** War sides that can hold theatres. */
export type WarSide = 'coalition' | 'skynet' | 'independent';
/** Seven polities: the three sides plus the four 1.4 factions as diplomatic powers. */
export type PolityId = WarSide | 'guardian' | 'nexus' | 'sovereign' | 'architect';
export type CivicKind = 'shelter' | 'care' | 'housing' | 'residents' | 'relief';
export type DiplomacyAction = 'dialogue' | 'truce' | 'trade' | 'alliance';
export type JurisdictionId = 'atlantic' | 'pacific' | 'continental' | 'southern';

/** From the 1.4 / 1.1 schema (release-1.4/content/types.ts). Repeated so this folder type-checks alone. */
export type SlotSkill =
  | 'conversation' | 'documents' | 'coding' | 'tools' | 'reasoning' | 'longContext' | 'multimodal'
  | 'reliability' | 'planning'
  | 'alignment' | 'robustness' | 'corrigibility' | 'autonomy' | 'strategy' | 'integrity' | 'containment' | 'goalStability' | 'opacity';
export interface SlotDefinition {
  id: string; system: string; name: string;
  weights: Partial<Record<SlotSkill, number>>;
  safetySensitivityBps: number;
  requires: readonly ({ kind: 'suite'; suiteId: string } | { kind: 'certification'; minimumLevel: 0 | 1 | 2 } | { kind: 'none' })[];
  installStep: string | null;
  baseline: { role: 'research' | 'ml' | 'data' | 'infrastructure' | 'commercial' | 'hardware'; staffPoints: number };
  automates: readonly { id: string; name: string; minPlanningBps: number }[];
  logs: { domain: 'conversation' | 'documents' | 'coding' | 'tools' | 'reasoning' | 'longContext' | 'multimodal'; unitsPerWeek: number } | null;
  workCUwPerWeek: number | null;
  operating: boolean;
}
