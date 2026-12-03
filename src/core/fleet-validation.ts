import type { GameState } from '../contracts/types';

export function assertFleetState(state: GameState): void {
  const { fleet } = state.slices;
  const fields = ['assignments', 'receipts', 'incidents', 'automationLog', 'archive'] as const;
  if (Object.keys(fleet).length !== fields.length || !fields.every(field => Object.hasOwn(fleet, field))) {
    throw new Error('Fleet collections are missing or unknown.');
  }

  // Each collection stays empty until its owning phase or command can create and validate records.
  for (const field of ['assignments', 'receipts', 'incidents'] as const) {
    const records = fleet[field];
    if (!records || typeof records !== 'object' || Array.isArray(records) || Object.keys(records).length) {
      throw new Error(`Fleet ${field} must be an empty record.`);
    }
  }
  for (const field of ['automationLog', 'archive'] as const) {
    const entries = fleet[field];
    if (!Array.isArray(entries) || entries.length) throw new Error(`Fleet ${field} must be an empty list.`);
  }
}
