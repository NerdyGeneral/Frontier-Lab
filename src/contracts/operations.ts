import type { MarketSegmentId } from './types';

export const PRESETS = {
  conservative: { label:'Conservative', busy:97, target:96, release:78, wait:2 },
  balanced: { label:'Balanced', busy:94, target:91, release:72, wait:3 },
  growth: { label:'Growth', busy:86, target:80, release:60, wait:3 },
} as const;
export interface OperatingRules {
  preset?: keyof typeof PRESETS;
  evaluations?:boolean;
  serviceFloor?:number;
  rent: boolean;
  release: boolean;
  protect: boolean;
  ceilingCU: number;
  reserveCents: number;
}
export interface CapacityPolicy extends OperatingRules {
  evaluationLoan?:{command:string;rented:boolean};
  baselineCU?: number;
  rentSavedCents?: number;
  quiet: number;
  note: string;
}
export interface AudienceWeek {
  departures: Partial<Record<MarketSegmentId, number>>;
  returned: number;
  won: number;
  switched: number;
  saved: number;
}
export type OperationsCommand =
  | { kind: 'set_operating_rules'; rules: OperatingRules | null }
  | { kind: 'win_back'; productId: string };

export function validRuleCommand(rules: OperatingRules){
 return validRules(rules)&&Object.keys(rules).every(k=>['preset','rent','release','protect','ceilingCU','reserveCents','evaluations','serviceFloor'].includes(k))
   &&(!rules.evaluations||rules.rent&&rules.release);
}
export function validRules(rules: OperatingRules) {
  return !!rules && (rules.serviceFloor===undefined || Number.isInteger(rules.serviceFloor) && rules.serviceFloor>=90 && rules.serviceFloor<=100) && (!Object.hasOwn(rules,'evaluations')||typeof rules.evaluations==='boolean') && (!Object.hasOwn(rules,'preset') || typeof rules.preset==='string' && Object.hasOwn(PRESETS,rules.preset)) && ['rent','release','protect'].every(key => typeof rules[key as keyof OperatingRules] === 'boolean')
    && (rules.rent || rules.release || rules.protect)
    && Number.isSafeInteger(rules.ceilingCU) && rules.ceilingCU >= 1 && rules.ceilingCU <= 128
    && Number.isSafeInteger(rules.reserveCents) && rules.reserveCents >= 0 && rules.reserveCents <= 1_000_000_000;
}
