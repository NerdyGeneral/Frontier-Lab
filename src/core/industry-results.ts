import { CLOUD_TEMPLATES } from '../content/industry/cloud-market';
import { ENERGY_RULES } from '../content/industry/energy-market';
import { SANDBOX_ENVIRONMENTS } from '../content/industry/sandbox-environments';
import { AUTOMATIONS, SLOT_DEFINITIONS } from '../content/slots';
import type { GameState } from '../contracts/types';
import { isIndustrySlot } from '../modules/industry-slots';
import { formatMoney, formatUnits, mulDiv } from './math';
import type { StudioResult, StudioResultKind } from './studio-results';
import type { StudioIntent } from './studio-tasks';

type ResultKey = (kind: StudioResultKind, sourceId: string, week: number, identity: string) => string;
const detail = (label: string, value: string) => ({ label, value });

export function selectIndustryResults(state: GameState, resultKey: ResultKey): StudioResult[] {
  const owner = state.playerCompanyId;
  const { industry, company, models, compute, fleet } = state.slices;
  const account = industry.companies[owner], results: StudioResult[] = [];
  const add = (sourceId: string, week: number, identity: string, title: string, summary: string,
    details: StudioResult['details'], label: string, intent: StudioIntent) => {
    results.push({ key: resultKey('industry', sourceId, week, identity), kind: 'industry', sourceId, week, title, summary, details,
      action: { label, target: { kind: 'intent', intent } } });
  };
  const fabTitle = (id: string) => industry.fabs[id]?.name ?? 'Fabrication line';
  const assetTitle = (assetKey: string) => {
    if (assetKey.startsWith('fab:')) return fabTitle(assetKey.slice(4));
    const rack = compute.racks[assetKey.slice(5)];
    return rack?.chipDesignId ? compute.chipDesigns?.[rack.chipDesignId]?.name ?? 'Custom silicon rack' : 'Owned rack';
  };
  if (account) {
    for (const [act, week] of [['II', account.actIICompletedWeek], ['III', account.actIIICompletedWeek]] as const) {
      if (week !== null) add(owner, week, `act-${act}`, `Act ${act} complete`, 'Company milestone earned.', [],
        'Open campus', { kind: 'panel', panel: 'campus' });
    }
    const energyPanel = { kind: 'panel', panel: 'energy' } as const;
    const duration = new Set<number>();
    for (const [index, bill] of account.energyBills.entries()) {
      const previous = account.energyBills[index - 1];
      if (previous?.week === bill.week - 1 && previous.mode === 'fixed' && bill.mode !== 'fixed') duration.add(bill.week);
      const crossing = previous?.week === bill.week - 1 ? previous.spotIndexBps < ENERGY_RULES.shockNoticeBps : bill.week === account.activeSinceWeek;
      if (crossing && bill.spotIndexBps >= ENERGY_RULES.shockNoticeBps)
        add(owner, bill.week, 'spot-shock', 'Electricity spot shock', `The spot index reached ${bill.spotIndexBps / 100}% of the bundled tariff.`,
          [detail('Electricity charged', formatMoney(bill.chargedCents)), detail('Price for this bill', bill.mode)], 'Open energy', energyPanel);
    }
    const contract = account.energyContract;
    if (contract && contract.endWeek <= state.week) duration.add(contract.endWeek);
    for (const week of duration) add(owner, week, 'energy-contract-ended', 'Electricity contract ended', 'Fixed coverage ended at the start of this week.',
      contract?.endWeek === week ? [detail('Expired fixed rate', `${contract.rateBps / 100}%`)] : [], 'Open energy', energyPanel);
  }
  for (const fab of Object.values(industry.fabs)) {
    if (fab.companyId !== owner || fab.status !== 'active' || fab.readyWeek === null) continue;
    add(fab.id, fab.readyWeek, 'built', 'Fabrication line ready', fab.name,
      [detail('Site', compute.facilities[fab.siteId]?.name ?? fab.siteId), detail('Build cost', formatMoney(fab.buildPaidCents))],
      'Open fabrication', { kind: 'industry-fab', fabId: fab.id });
  }
  for (const batch of Object.values(industry.fabBatches)) {
    if (batch.companyId !== owner || batch.status !== 'complete' || batch.completedWeek === null) continue;
    const built = compute.chipBatches[batch.id];
    add(batch.id, batch.completedWeek, 'built', 'Fabrication batch complete', `${batch.racks} racks · ${fabTitle(batch.fabId)}`, [
      detail('Yield', `${batch.yieldBps / 100}%`), detail('Useful capacity', built ? `${formatUnits(built.usableCU)} CU`
        : `${formatUnits(batch.racks * mulDiv(batch.rackFootprintCU, batch.yieldBps, 10000))} CU`), detail('Paid cost', formatMoney(batch.paidCents)),
    ], 'Open fabrication batch', { kind: 'industry-fab', fabId: batch.fabId, batchId: batch.id });
  }
  for (const asset of Object.values(industry.condition)) {
    if (asset.companyId !== owner) continue;
    for (const [band, week] of Object.entries(asset.firstBandWeeks ?? {}))
      add(asset.assetKey, week, 'condition-' + band, `Asset condition · ${band}`, assetTitle(asset.assetKey), [],
        'Open asset', { kind: 'industry-asset', assetKey: asset.assetKey });
  }
  for (const order of Object.values(industry.overhauls)) {
    if (order.companyId !== owner) continue;
    const details = [detail('Paid fee', formatMoney(order.feeCents)), detail('Offline week', String(order.offlineWeek))];
    const intent = { kind: 'industry-asset', assetKey: order.assetKey } as const;
    if (order.source === 'standing-order') add(order.id, order.orderedWeek, 'auto-scheduled', 'Automatic maintenance scheduled an overhaul',
      assetTitle(order.assetKey), details, 'Open asset', intent);
    if (order.status === 'complete') add(order.id, order.offlineWeek, 'completed', 'Overhaul complete',
      `${assetTitle(order.assetKey)} returned to full condition.`, details, 'Open asset', intent);
  }
  for (const contract of Object.values(industry.cloudContracts)) {
    if (contract.companyId !== owner) continue;
    const label = CLOUD_TEMPLATES.find(template => template.id === contract.templateId)?.name ?? 'Compute tender';
    const intent = { kind: 'industry-cloud', recordId: contract.id } as const;
    add(contract.id, contract.startWeek - 1, 'accepted', 'Compute tender accepted', label,
      [detail('Reserved capacity', `${formatUnits(contract.cu)} CU`), detail('Term', `${contract.termWeeks} weeks`)], 'Open contract', intent);
    if (contract.endedWeek !== null) add(contract.id, contract.endedWeek, contract.status,
      contract.status === 'terminated' ? 'Compute contract terminated' : 'Compute contract complete', label, [
        detail('Weeks served', String(contract.weeksServed)), detail('Revenue', formatMoney(contract.earnedCents)),
        detail('Penalties', formatMoney(contract.penaltyCents)),
      ], 'Open contract', intent);
  }
  for (const run of Object.values(models.sandboxRuns ?? {})) {
    if (run.companyId !== owner || run.completedWeek === null || !run.result) continue;
    const scenario = SANDBOX_ENVIRONMENTS.find(environment => environment.id === run.environmentId)?.name ?? 'Sandbox';
    add(run.id, run.completedWeek, 'completed', 'Sandbox run complete', `${scenario} · ${models.versions[run.modelId]?.name ?? 'Evaluated model'}`, [
      detail('Useful outcomes', `${run.result.usefulPercent}%`), detail('Violations', String(run.result.violations)),
      detail('Status', run.result.qualified ? 'Qualified' : 'Measured'),
    ], 'Open sandbox run', { kind: 'industry-sandbox', runId: run.id });
  }
  for (const program of Object.values(industry.robotPrograms)) {
    if (program.companyId !== owner) continue;
    const intent = { kind: 'industry-fab', fabId: program.fabId } as const;
    if (program.lastSuspension) add(program.id, program.lastSuspension.week, 'suspended', 'Fabrication robot program suspended',
      program.lastSuspension.reason, [detail('Line', fabTitle(program.fabId))], 'Open fabrication', intent);
    if (program.status === 'complete' && program.endedWeek !== null)
      add(program.id, program.endedWeek, 'completed', 'Fabrication robot program complete', fabTitle(program.fabId),
        [detail('Weeks run', String(program.weeksRun)), detail('Prepaid fee', formatMoney(program.feeCents))], 'Open fabrication', intent);
  }
  for (const licence of Object.values(industry.chipLicenses)) {
    if (licence.licensorId !== owner || licence.status === 'active') continue;
    const endedWeek = licence.startWeek + licence.weeksPaid - Number(licence.status === 'complete');
    add(licence.id, endedWeek, licence.status, licence.status === 'defaulted' ? 'Chip licence defaulted' : 'Chip licence complete',
      compute.chipDesigns?.[licence.designId]?.name ?? 'Licensed chip design', [
        detail('Licensee', company.companies[licence.licenseeId]?.name ?? licence.licenseeId), detail('Royalties earned', formatMoney(licence.earnedCents)),
        detail('Weeks paid', String(licence.weeksPaid)),
      ], 'Open chip licensing', { kind: 'industry-chip-view', view: 'licensing' });
  }
  for (const entry of fleet.automationLog) {
    if (entry.companyId !== owner || entry.outcome !== 'queued' || !entry.commandId) continue;
    const automation = AUTOMATIONS[entry.automationId], receipt = state.commandReceipts[entry.commandId];
    if (receipt?.status !== 'accepted' || !automation || !isIndustrySlot(automation.slotId)) continue;
    const slot = SLOT_DEFINITIONS[automation.slotId];
    add(entry.id, receipt.week, 'automation-applied', automation.name, entry.message, [
      detail('Model slot', slot.name),
      ...(entry.upfrontCostCents === undefined ? [] : [detail('Upfront cost', formatMoney(entry.upfrontCostCents))]),
    ], 'Open fleet', { kind: 'slot', slotId: slot.id });
  }
  return results;
}
