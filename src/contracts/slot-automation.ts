import type { AutomationId, SlotId } from './fleet';

export interface SetSlotAutomationCommand {
  kind: 'set_slot_automation';
  slotId: SlotId;
  automationId: AutomationId;
  enabled: boolean;
  targetResearchId?: string;
  maxFeeCents?: number;
}
