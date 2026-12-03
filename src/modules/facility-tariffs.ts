import { CONTENT } from '../content/catalog';
import { standardHardware } from '../content/retired-ids';
import { chipDesignValues } from '../content/wave4-hardware';
import type { ComputePool, GameContent, GameState } from '../contracts/types';
import type { FacilityWorkRequest } from '../contracts/wave28-facilities';
import type { FacilityTariffFields } from '../contracts/wave28-tariffs';
import { facilityWorkClass, getHistoricalPoolWorkCostRate } from './compute-pools';
import { getFacilitySpecializationAtWeek } from './facility-specialization';

/** Different sites and paid profile generations keep distinct cumulative buckets. */
export function facilityTariffBinding(pool: ComputePool, request: FacilityWorkRequest): FacilityTariffFields {
  return pool.ownership === 'owned' && pool.specialization?.profile === 'serving' && facilityWorkClass(request) === 'serving'
    ? { facilityTariff: { poolId: pool.id, specializationId: pool.specialization.id } } : {};
}

/** Conditional spread preserves every pre-Campus receipt key. */
export function facilityTariffIdentity(receipt: FacilityTariffFields): FacilityTariffFields {
  return Object.hasOwn(receipt, 'facilityTariff') ? { facilityTariff: receipt.facilityTariff } : {};
}

export function assertFacilityTariffPool(receipt: FacilityTariffFields, poolId: string): void {
  if (receipt.facilityTariff && receipt.facilityTariff.poolId !== poolId) throw new Error('Facility tariff receipt changed its actual connected pool.');
}

/** Largest conversion a work receipt may record: 10x useful work per physical CUw. A hard
 * limit on what any version may have granted, not today's hardware table. */
export const MAX_WORK_MULTIPLIER_BPS = 100_000;

/** The arithmetic every hardware work receipt must satisfy on its own, whatever the hardware
 * and tariff tables say today: a conversion in 1..100000 bps, a non-negative integer rate, and
 * useful work that reconciles exactly with the physical grants and the integer remainder. */
export function assertWorkReceiptBounds(receipt: { multiplierBps: number; rateCentsPerCUw: number; physicalCUw: number; effectiveCUw: number; conversionRemainder: number; grants?: number },
  label = 'Work receipt'): void {
  const grants = receipt.grants ?? 1;
  for (const value of [receipt.multiplierBps, receipt.rateCentsPerCUw, receipt.physicalCUw, receipt.effectiveCUw, receipt.conversionRemainder, grants]) {
    if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0) throw new Error(label + ' quantity is invalid.');
  }
  if (receipt.multiplierBps < 1 || receipt.multiplierBps > MAX_WORK_MULTIPLIER_BPS) throw new Error(label + ' hardware conversion is outside its limits.');
  if (BigInt(receipt.physicalCUw) * BigInt(receipt.multiplierBps) !== BigInt(receipt.effectiveCUw) * BigInt(10000) + BigInt(receipt.conversionRemainder)
    || BigInt(receipt.conversionRemainder) >= BigInt(Math.max(receipt.multiplierBps, 10000)) * BigInt(grants)) {
    throw new Error(label + ' useful work does not reconcile with its physical grants and integer conversion.');
  }
}

/** A retained actual grant closes the optional-proof omission path, even when
 * its cumulative bucket began before the site's profile was activated. The
 * receipt keeps the rate it was charged; this checks its proof, not its price. */
export function assertFacilityTariffGrant(state: Readonly<GameState>,
  receipt: FacilityTariffFields & { ownership: 'cloud' | 'owned'; hardwareId: string; rateCentsPerCUw: number },
  companyId: string, poolId: string, week: number, request: FacilityWorkRequest, content: GameContent = CONTENT): void {
  assertFacilityTariffPool(receipt, poolId);
  const hardware = standardHardware(content, receipt.hardwareId);
  const design = state.slices.compute.chipDesigns?.[receipt.hardwareId];
  // Today's base rate is only a reference for whether the pool was discounted at that week.
  const base = receipt.ownership === 'cloud' ? content.opening.rentCentsPerCUWeek
    : hardware?.variableCentsPerCUw ?? (design ? chipDesignValues(design).variableCentsPerCUw : receipt.rateCentsPerCUw);
  validatedFacilityRate(state, receipt, companyId, base, week, week, request, poolId);
}

/** Validate the paid profile that was active for the entire receipt interval.
 * A later switch cannot change old service costs or grant a foreign site a discount.
 * A receipt that carries its rate keeps it: the stored rate is returned once it is a
 * non-negative integer and its profile proof holds, so a later change to the base rate or
 * a profile's discount never re-prices history. Without a stored rate (a quote for new
 * work), the rate is derived from `baseRateCentsPerCUw` and the pool's profile. */
export function validatedFacilityRate(state: Readonly<GameState>,
  receipt: FacilityTariffFields & { ownership: 'cloud' | 'owned' | null; hardwareId: string | null; rateCentsPerCUw?: number },
  companyId: string, baseRateCentsPerCUw: number, firstWeek: number, lastWeek: number,
  request: FacilityWorkRequest, capturedPoolId?: string | null): number {
  const stored = receipt.rateCentsPerCUw;
  if (stored !== undefined && (typeof stored !== 'number' || !Number.isSafeInteger(stored) || stored < 0)) throw new Error('Facility tariff rate is invalid.');
  if (!Object.hasOwn(receipt, 'facilityTariff')) {
    if (capturedPoolId && receipt.hardwareId && receipt.ownership === 'owned'
      && getHistoricalPoolWorkCostRate(state, capturedPoolId, receipt.hardwareId, firstWeek, baseRateCentsPerCUw, request) !== baseRateCentsPerCUw) {
      throw new Error('Discounted facility work is missing its paid profile receipt.');
    }
    return stored ?? baseRateCentsPerCUw;
  }
  const binding = receipt.facilityTariff;
  if (!binding || typeof binding !== 'object' || Array.isArray(binding)
    || Object.keys(binding).sort().join() !== 'poolId,specializationId'
    || typeof binding.poolId !== 'string' || typeof binding.specializationId !== 'string'
    || receipt.ownership !== 'owned' || !receipt.hardwareId || facilityWorkClass(request) !== 'serving') {
    throw new Error('Facility tariff proof is invalid for this workload.');
  }
  const profile = state.slices.compute.facilitySpecializations?.[binding.specializationId];
  if (!profile || profile.companyId !== companyId || profile.profile !== 'serving'
    || binding.poolId !== `owned:${profile.facilityId}:${receipt.hardwareId}`
    || state.slices.compute.facilities[profile.facilityId]?.companyId !== companyId
    || profile.activatedWeek === null || firstWeek < profile.activatedWeek || lastWeek < firstWeek
    || lastWeek > state.week || (profile.retiredWeek !== null && lastWeek >= profile.retiredWeek)
    || getFacilitySpecializationAtWeek(state, profile.facilityId, firstWeek)?.id !== profile.id
    || getFacilitySpecializationAtWeek(state, profile.facilityId, lastWeek)?.id !== profile.id
    || (capturedPoolId != null && capturedPoolId !== binding.poolId)) {
    throw new Error('Facility tariff does not match its paid site profile and actual service weeks.');
  }
  return stored ?? getHistoricalPoolWorkCostRate(state, binding.poolId, receipt.hardwareId, firstWeek, baseRateCentsPerCUw, request);
}
