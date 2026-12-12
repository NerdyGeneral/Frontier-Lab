import type { MarketSegmentId } from './types';

export interface OperatingRules {
  rent: boolean;
  release: boolean;
  protect: boolean;
  ceilingCU: number;
  reserveCents: number;
}
export interface CapacityPolicy extends OperatingRules {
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

export function validRules(rules: OperatingRules) {
  return !!rules && ['rent','release','protect'].every(key => typeof rules[key as keyof OperatingRules] === 'boolean')
    && (rules.rent || rules.release || rules.protect)
    && Number.isSafeInteger(rules.ceilingCU) && rules.ceilingCU >= 1 && rules.ceilingCU <= 128
    && Number.isSafeInteger(rules.reserveCents) && rules.reserveCents >= 0 && rules.reserveCents <= 1_000_000_000;
}
