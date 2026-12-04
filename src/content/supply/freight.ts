/**
 * Release 1.5: freight lanes between the eight world regions. One lane per unordered
 * pair (28); both directions and all companies share its weekly departure slots.
 *
 * Source: Standalone R1.13B transportSpec (engine.js L1068-L1074): distance on the
 * 1000x500 schematic (planetary-content.js x/y), transit weeks = clamp(ceil(d/240), 1, 4),
 * fee = 100 + weight * (2 + weeks) dollars, kits weigh 20 slots and substrate 1,
 * 2,000 slots per lane per week scaled by the lower endpoint's unprotected availability,
 * travel advances by that availability (10000 work per transit week), 64 active
 * shipments. linkDistanceBps = (1 + d/180) x 10000 is the planetary link distance factor
 * (engine.js L1209). Fee converted at the 1.5 factor: 1 dollar = 25 cents. Generated.
 */
import type { WorldRegionId } from '../industry/world-regions';

export interface FreightLane { id: string; a: WorldRegionId; b: WorldRegionId; distance: number; transitWeeks: number; linkDistanceBps: number }

export const FREIGHT_LANES: readonly FreightLane[] = [
  { id: 'north-america|south-america', a: 'north-america', b: 'south-america', distance: 233, transitWeeks: 1, linkDistanceBps: 22958 },
  { id: 'north-america|europe', a: 'north-america', b: 'europe', distance: 315, transitWeeks: 2, linkDistanceBps: 27520 },
  { id: 'north-america|africa', a: 'north-america', b: 'africa', distance: 357, transitWeeks: 2, linkDistanceBps: 29808 },
  { id: 'north-america|middle-east', a: 'north-america', b: 'middle-east', distance: 428, transitWeeks: 2, linkDistanceBps: 33753 },
  { id: 'north-america|south-asia', a: 'north-america', b: 'south-asia', distance: 522, transitWeeks: 3, linkDistanceBps: 38985 },
  { id: 'north-america|east-asia', a: 'north-america', b: 'east-asia', distance: 626, transitWeeks: 3, linkDistanceBps: 44793 },
  { id: 'north-america|oceania', a: 'north-america', b: 'oceania', distance: 718, transitWeeks: 3, linkDistanceBps: 49894 },
  { id: 'south-america|europe', a: 'south-america', b: 'europe', distance: 290, transitWeeks: 2, linkDistanceBps: 26125 },
  { id: 'south-america|africa', a: 'south-america', b: 'africa', distance: 220, transitWeeks: 1, linkDistanceBps: 22213 },
  { id: 'south-america|middle-east', a: 'south-america', b: 'middle-east', distance: 323, transitWeeks: 2, linkDistanceBps: 27951 },
  { id: 'south-america|south-asia', a: 'south-america', b: 'south-asia', distance: 400, transitWeeks: 2, linkDistanceBps: 32236 },
  { id: 'south-america|east-asia', a: 'south-america', b: 'east-asia', distance: 530, transitWeeks: 3, linkDistanceBps: 39430 },
  { id: 'south-america|oceania', a: 'south-america', b: 'oceania', distance: 557, transitWeeks: 3, linkDistanceBps: 40935 },
  { id: 'europe|africa', a: 'europe', b: 'africa', distance: 151, transitWeeks: 1, linkDistanceBps: 18375 },
  { id: 'europe|middle-east', a: 'europe', b: 'middle-east', distance: 142, transitWeeks: 1, linkDistanceBps: 17867 },
  { id: 'europe|south-asia', a: 'europe', b: 'south-asia', distance: 232, transitWeeks: 1, linkDistanceBps: 22868 },
  { id: 'europe|east-asia', a: 'europe', b: 'east-asia', distance: 315, transitWeeks: 2, linkDistanceBps: 27491 },
  { id: 'europe|oceania', a: 'europe', b: 'oceania', distance: 444, transitWeeks: 2, linkDistanceBps: 34671 },
  { id: 'africa|middle-east', a: 'africa', b: 'middle-east', distance: 105, transitWeeks: 1, linkDistanceBps: 15860 },
  { id: 'africa|south-asia', a: 'africa', b: 'south-asia', distance: 182, transitWeeks: 1, linkDistanceBps: 20096 },
  { id: 'africa|east-asia', a: 'africa', b: 'east-asia', distance: 310, transitWeeks: 2, linkDistanceBps: 27218 },
  { id: 'africa|oceania', a: 'africa', b: 'oceania', distance: 362, transitWeeks: 2, linkDistanceBps: 30117 },
  { id: 'middle-east|south-asia', a: 'middle-east', b: 'south-asia', distance: 95, transitWeeks: 1, linkDistanceBps: 15270 },
  { id: 'middle-east|east-asia', a: 'middle-east', b: 'east-asia', distance: 209, transitWeeks: 1, linkDistanceBps: 21604 },
  { id: 'middle-east|oceania', a: 'middle-east', b: 'oceania', distance: 304, transitWeeks: 2, linkDistanceBps: 26874 },
  { id: 'south-asia|east-asia', a: 'south-asia', b: 'east-asia', distance: 135, transitWeeks: 1, linkDistanceBps: 17479 },
  { id: 'south-asia|oceania', a: 'south-asia', b: 'oceania', distance: 213, transitWeeks: 1, linkDistanceBps: 21844 },
  { id: 'east-asia|oceania', a: 'east-asia', b: 'oceania', distance: 211, transitWeeks: 1, linkDistanceBps: 21723 },
];

export const FREIGHT_RULES = {
  laneSlotsPerWeek: 2_000,
  weightPerUnit: { kits: 20, substrate: 1 } as const,
  /** fee = baseFeeCents + weight * (2 + transitWeeks) * perSlotWeekCents */
  baseFeeCents: 2_500, perSlotWeekCents: 25,
  workPerTransitWeek: 10_000,
  maxActiveShipmentsPerCompany: 16,
  maxActiveShipmentsTotal: 64,
  completedKept: 40,
} as const;

export function freightLane(from: WorldRegionId, to: WorldRegionId): FreightLane | undefined {
  return FREIGHT_LANES.find(lane => (lane.a === from && lane.b === to) || (lane.a === to && lane.b === from));
}
