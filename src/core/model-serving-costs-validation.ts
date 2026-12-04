import { MODEL_SERVING_WORK_KINDS } from '../contracts/model-serving-costs';
import type { GameState } from '../contracts/types';
import { checkedAdd } from './math';

function check(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error('Model serving costs: ' + message);
}

function text(value: unknown, max: number): value is string {
  return typeof value === 'string' && value.trim().length > 0 && value.length <= max && !/[\u0000-\u001f\u007f]/.test(value);
}

export function assertModelServingCosts(state: GameState): void {
  const record = state.slices.compute.modelServingCosts;
  if (record === undefined) return;
  check(record && record.companyId === state.playerCompanyId && Number.isSafeInteger(record.week) && record.week > 0
    && record.week === state.week && Array.isArray(record.lines) && record.lines.length <= 10_000,
  'record must describe the player’s latest completed week');
  const identities = new Set<string>();
  let physical = 0, cloud = 0, owned = 0, electricity = 0;
  for (const line of record.lines) {
    check(line && MODEL_SERVING_WORK_KINDS.includes(line.kind) && text(line.sourceId, 160) && text(line.label, 240)
      && Array.isArray(line.modelIds) && line.modelIds.length > 0 && line.modelIds.length <= 2
      && line.modelIds.every((id, index) => text(id, 160) && state.slices.models.versions[id]?.companyId === record.companyId
        && (index === 0 || line.modelIds[index - 1] < id)), 'a model, source or work kind is invalid');
    const key = JSON.stringify([line.kind, line.sourceId, line.modelIds]);
    check(!identities.has(key), 'a workload attribution appears more than once');
    identities.add(key);
    check([line.physicalCUw, line.cloudCents, line.ownedWorkCents, line.electricityCents, line.totalCents]
      .every(value => Number.isSafeInteger(value) && value >= 0) && line.physicalCUw > 0
      && line.totalCents === checkedAdd(checkedAdd(line.cloudCents, line.ownedWorkCents), line.electricityCents),
    'a workload has invalid physical work or costs');
    physical = checkedAdd(physical, line.physicalCUw);
    cloud = checkedAdd(cloud, line.cloudCents);
    owned = checkedAdd(owned, line.ownedWorkCents);
    electricity = checkedAdd(electricity, line.electricityCents);
  }
  check(physical <= state.slices.compute.fleets[record.companyId].lastWork.serving, 'attribution exceeds the physical serving grant');
  const { ledger, postedFacts } = state.slices.company;
  for (const [suffix, attributed, sourceId] of [
    ['cloud-rent', cloud, 'general-cloud-reservation'], ['owned-variable', owned, 'owned-gpu-work'], ['energy', electricity, 'industry-energy'],
  ] as const) {
    if (!attributed) continue;
    const factId = `${record.companyId}:${suffix}:${record.week}`;
    const charge = ledger.find(entry => entry.id === factId);
    check(postedFacts[factId] === true && (!charge || charge.companyId === record.companyId && charge.week === record.week
      && charge.sourceId === sourceId && charge.kind === 'expense' && charge.amountCents >= attributed), 'attribution exceeds or lacks its settled charge');
  }
  const bill = state.slices.industry.companies[record.companyId]?.energyBills.at(-1);
  check(!electricity || bill?.week === record.week && electricity <= bill.chargedCents, 'electricity attribution exceeds its settled bill');
}
