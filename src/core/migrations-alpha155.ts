import type { CommandPayload, GameState } from '../contracts/types';
import { checkedAdd, formatMoney } from './math';
import { assertQueuedCommand } from './validation';

function retiredMaintenanceCommand(payload: CommandPayload): boolean {
  switch (payload.kind) {
    case 'start_overhaul': case 'start_overhaul_batch': case 'set_overhaul_threshold':
      return true;
    case 'assign_model_slot': case 'configure_model_slot': case 'set_slot_paused':
      return payload.slotId === 'hardware.maintenance-planner';
    case 'set_slot_automation':
      return payload.slotId === 'hardware.maintenance-planner' || payload.automationId === 'overhaul-scheduling';
    default:
      return false;
  }
}

export function migrateHardwareUpkeep(state: GameState): GameState {
  const next = structuredClone(state);
  const reason = { code: 'NOT_READY', message: 'Routine maintenance is included in hardware upkeep. This queued change was cancelled with no charge.' } as const;
  const queued = new Set<string>();
  let cancelled = 0, released = 0;
  next.queuedCommands = next.queuedCommands.filter(command => {
    if (queued.has(command.id) || Object.hasOwn(next.commandReceipts, command.id)) throw new Error('Duplicate queued command.');
    queued.add(command.id);
    if (!retiredMaintenanceCommand(command.payload)) return true;
    assertQueuedCommand(command, next.week);
    if (!Object.hasOwn(next.slices.company.companies, command.companyId)) throw new Error('Unknown maintenance company.');
    next.commandReceipts[command.id] = { id: command.id, week: next.week, status: 'rejected', reason };
    if (command.companyId === next.playerCompanyId) {
      cancelled++;
      released = checkedAdd(released, command.reservedCents ?? 0);
    }
    return false;
  });
  if (cancelled) {
    const orders = cancelled === 1 ? '1 queued maintenance change' : `${cancelled} queued maintenance changes`;
    const message = `Routine maintenance is included in existing upkeep. Cancelled ${orders} without charge.`
      + (released ? ` Released ${formatMoney(released)} in reservations.` : '');
    next.journal.push({ id: 'event-' + next.nextId, week: next.week, category: 'system', message });
    next.nextId = checkedAdd(next.nextId, 1);
    next.journal = next.journal.slice(-120);
  }
  return next;
}
