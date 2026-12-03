import type { GameState } from '../contracts/types';

/* Runtime guardrails gain, in content version
 * 1.0.0-alpha.4, the terms their validators used to read from the live tables. This fills them
 * on an older state. Every number below is a copy of the table it came from in alpha.3; it must
 * never be edited, so that this step gives the same result however the live tables change later. */

const U = 1_000_000_000;
/** RUNTIME_GUARDRAIL_RULES weekly rollout caps in alpha.3: one CUw and one ML staff-week. */
const ALPHA_3_GUARDRAIL_WEEKLY_WORK = U, ALPHA_3_GUARDRAIL_WEEKLY_STAFF = U;
/** RUNTIME_GUARDRAIL_PROFILES check work per request in alpha.3, in CUw. */
const ALPHA_3_GUARDRAIL_CHECK_WORK: Readonly<Record<string, number>> = { balanced: 20_000, strict: 50_000 };

type Fill<T> = { -readonly [K in keyof T]?: T[K] };

/** Fills, in place, the fields that content version 1.0.0-alpha.4 stores on these records:
 * - each runtime guardrail installation's weekly rollout caps and check work per request (by its profile);
 * A record whose profile this
 * version did not know is left alone for validation to refuse. Safe on a state that holds none
 * of these records. */
export function backfillAlpha4Guardrails(state: GameState): void {
  const products = state.slices.products;
  for (const installation of Object.values(products.runtimeGuardrails ?? {}) as Fill<NonNullable<typeof products.runtimeGuardrails>[string]>[]) {
    installation.weeklyWorkCap ??= ALPHA_3_GUARDRAIL_WEEKLY_WORK;
    installation.weeklyStaffCap ??= ALPHA_3_GUARDRAIL_WEEKLY_STAFF;
    const checkWork = installation.profile !== undefined ? ALPHA_3_GUARDRAIL_CHECK_WORK[installation.profile] : undefined;
    if (installation.checkWorkPerRequest === undefined && checkWork !== undefined) installation.checkWorkPerRequest = checkWork;
  }
}
