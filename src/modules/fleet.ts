import type { FleetSlice } from '../contracts/fleet';
import type { DomainModule } from '../contracts/types';

export function emptyFleetSlice(): FleetSlice {
  return { assignments: {}, receipts: {}, incidents: {}, automationLog: [], archive: [] };
}

export function createFleetModule(): DomainModule {
  return { id: 'fleet', owns: ['fleet'], handlers: {} };
}
