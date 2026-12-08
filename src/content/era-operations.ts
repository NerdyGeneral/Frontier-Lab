import type { OperationsModifierKey } from '../contracts/research-eras';

/** Bounds on the combined operations effects of every researched technology.
 * Multipliers are basis points of the normal value; deltas are added basis points. */
export const ERA_OPERATIONS_LIMITS: {
  multipliers: Readonly<Partial<Record<OperationsModifierKey, readonly [number, number]>>>;
  deltas: Readonly<Partial<Record<OperationsModifierKey, number>>>;
} = {
  multipliers: {
    energyBps: [2000, 10_000],
    sitePowerBps: [10_000, 40_000],
    siteCoolingBps: [10_000, 40_000],
    fabWorkBps: [10_000, 40_000],
    incidentBps: [5000, 10_000],
    freightBps: [2500, 10_000],
  },
  deltas: {
    fabYieldDeltaBps: 1500,
    /** Fast fabric already keeps 9500 bps of cross-rack training; research can recover the rest. */
    fabricDeltaBps: 500,
  },
};
