import type { ComputeSlice, DomainResult, GameContent, GameState } from '../contracts/types';
import { RESOURCE_SCALE as U } from '../contracts/types';
import { mulDiv } from '../core/math';

/** Only Compute adds physical inventory. Production was already paid when the batch was ordered. */
export function mirrorFabDeliveries(state: Readonly<GameState>, compute: ComputeSlice, week: number, content: GameContent): NonNullable<DomainResult['messages']> {
  const messages: NonNullable<DomainResult['messages']> = [];
  for (const batch of Object.values(state.slices.industry?.fabBatches ?? {}).sort((a, b) => a.id.localeCompare(b.id))) {
    if (batch.status !== 'complete' || batch.completedWeek === null || batch.completedWeek >= week || Object.hasOwn(compute.chipBatches, batch.id)) continue;
    const rackIds: string[] = [], usableCU = mulDiv(batch.rackFootprintCU, batch.yieldBps, 10000), memoryMU = mulDiv(usableCU, batch.memoryMUPerCU, U);
    const fleet = compute.fleets[batch.companyId], arrived = batch.completedWeek + 1;
    for (let index = 0; index < batch.racks; index++) {
      const id = `rack-${batch.id.slice('chip-batch-'.length)}-${index + 1}`;
      if (Object.hasOwn(compute.racks, id)) throw new Error('A fab delivery reused a rack identity.');
      rackIds.push(id);
      compute.racks[id] = { id, companyId: batch.companyId, hardwareId: batch.designId, location: batch.location,
        status: 'inventory', orderedWeek: batch.orderedWeek, arrivalWeek: arrived, installationStartedWeek: null, completedInstallStaff: 0,
        readyWeek: null, installedWeek: null, purchaseCents: batch.unitCents, referencePurchaseCents: batch.referenceUnitCents,
        lastBottleneck: 'Fabricated rack arrived in inventory and needs installation.', usableCU, memoryMU,
        requiredInstallStaff: content.infrastructure.installationStaffWeeks, chipDesignId: batch.designId, chipBatchId: batch.id };
      fleet.deliveredEquipmentIds.push(id);
      fleet.inventory[id] = { cu: usableCU, memoryMU, arrivedWeek: arrived };
    }
    compute.chipBatches[batch.id] = { id: batch.id, companyId: batch.companyId, designId: batch.designId,
      location: batch.location, racks: batch.racks, rackIds, attemptedCU: batch.racks * batch.rackFootprintCU, usableCU: batch.racks * usableCU,
      yieldBps: batch.yieldBps, orderedWeek: batch.orderedWeek, arrivalWeek: arrived, deliveredWeek: arrived, status: 'delivered',
      purchaseCents: batch.paidCents, paymentId: batch.paymentFactId, fabBatchId: batch.id,
      fabrication: { fabId: batch.fabId, unitCents: batch.unitCents, setupCents: batch.setupCents, referenceUnitCents: batch.referenceUnitCents,
        completedWeek: batch.completedWeek, memoryMUPerCU: batch.memoryMUPerCU } };
    messages.push({ companyId: batch.companyId, category: 'delivery', message: `${batch.racks} fab-made rack${batch.racks === 1 ? '' : 's'} arrived in inventory. Install them before use.` });
  }
  return messages;
}
