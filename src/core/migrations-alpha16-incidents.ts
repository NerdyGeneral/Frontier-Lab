import type { IncidentRecord } from '../contracts/fleet';
import type { GameState } from '../contracts/types';

/** Incidents saved before the prompt-response rule (owner decision 2026-12-08) were charged their full trust
 * loss in their own week and stopped that week's trust gain. They keep that old rule: the charge is recorded as
 * it happened, and the prompt window is the incident week itself, which no response can reach. A late
 * response still restores part of the loss as before. */
export function backfillIncidentTrustCharges(state: GameState): void {
  for (const incident of Object.values(state.slices.fleet?.incidents ?? {})) {
    const saved = incident as Partial<IncidentRecord>;
    if (saved.promptUntilWeek === undefined) incident.promptUntilWeek = incident.week;
    if (saved.trustCharge === undefined) incident.trustCharge = { week: incident.week, bps: incident.trustLossBps, prompt: false };
  }
}
