'use client';

import { useState } from 'react';
import { CHIP_FIT_RULES } from '../content/industry/chip-fit';
import type { GameState } from '../contracts/types';
import { formatMoney, formatUnits } from '../core/math';
import { getHardwarePurchasePreview } from '../modules/hardware-purchase-preview';
import type { HardwarePurchasePayload, HardwarePurchasePreview as PurchaseFacts } from '../modules/hardware-purchase-preview';
import { formatWorkPoints } from '../modules/workforce-points';
import { chipFitExplanation } from './chip-fit-matrix';
import { Metric, Metrics } from './components';
import { useFitRows } from './fit-rows';
import { researchPercent } from './research-era-view';
import { WorkspacePager } from './workspace-views';

type Workload = PurchaseFacts['workloads'][number];
type FitFacts = Pick<Workload, 'newPoolCompatible' | 'fitBps' | 'weakest' | 'compatibilityReason'>;

const WORKLOADS_PER_PAGE = 5;
const OUTCOME_TEXT: Record<PurchaseFacts['outcome'], string> = {
  'not-orderable': 'Resolve the order requirement to preview installation.',
  'waiting-site': 'The destination needs to finish commissioning before its racks can run.',
  'no-active-work': 'Current workload throughput appears when your lab has work to allocate.',
  'relieves-bottleneck': 'This placement improves throughput or memory grants for one or more workloads.',
  unchanged: 'Compared workloads keep their current throughput.',
  tradeoff: 'This placement reduces throughput or memory grants for one or more workloads.',
  unavailable: 'This placement adds no usable capacity with current operating resources.',
};

const cu = (value: number) => formatUnits(value) + ' CU';
const mu = (value: number) => formatUnits(value) + ' MU';
const work = (value: number) => formatUnits(value) + ' CUw';
const capacity = (compute: number, memory: number) => cu(compute) + ' / ' + mu(memory);
const FIT_BLOCKERS = {
  'pinned-elsewhere': 'Fixed to another pool', 'requires-fabric': 'Needs fast fabric', workload: 'Unsupported workload or architecture', 'model-fit': 'Fit refused',
};

function HardwareFit({ newPoolCompatible, fitBps, weakest, compatibilityReason }: FitFacts) {
  const refused = fitBps !== null && fitBps < CHIP_FIT_RULES.minimumFitBps;
  const reduced = fitBps !== null && newPoolCompatible && fitBps < CHIP_FIT_RULES.warningFitBps;
  const fit = fitBps === null ? '' : researchPercent(fitBps) + ' fit';
  const blocker = compatibilityReason ? FIT_BLOCKERS[compatibilityReason] : 'Placement unavailable';
  const label = !newPoolCompatible ? [fit, blocker].filter(Boolean).join(' · ') : reduced ? fit + ' · Reduced' : fit || 'Compatible';
  return <span className="hardware-fit" data-fit={refused || !newPoolCompatible ? 'refused' : reduced ? 'reduced' : 'compatible'}>
    {label}{weakest && <small>{chipFitExplanation({ weakest })}</small>}
  </span>;
}

function workloadGain(row: Workload): string | null {
  const previouslyShort = row.beforeCUw < row.requestedCUw || row.beforeMemoryMU < row.memoryMU;
  if (previouslyShort && row.afterRequestedCUw === row.requestedCUw && row.afterCUw >= row.requestedCUw && row.afterMemoryMU >= row.memoryMU)
    return 'Current demand fully granted';
  if (row.beforeCUw === 0 && row.afterCUw > 0) return 'GPU work becomes available';
  return null;
}

export function HardwarePurchasePreview({ game, payload, active = true, emptyReason = 'Choose a destination to preview installation.', fit = false }: {
  game: GameState; payload: HardwarePurchasePayload | null; active?: boolean; emptyReason?: string;
  /** On a desktop screen, page the workloads to the rows that fit under the table instead of a fixed five. */
  fit?: boolean;
}) {
  const [page, setPage] = useState(0);
  if (!active) return null;
  const preview = payload ? getHardwarePurchasePreview(game, payload) : null;
  if (!preview) return <section className="hardware-purchase-preview operations-card" aria-label="Purchase preview"><h3>Purchase preview</h3><p className="small-note">{emptyReason}</p></section>;
  // Keyed on whether the workload table is there, so its rows are measured from the moment they exist.
  return <PurchasePreviewBody key={preview.workloads.length && (!preview.reason || preview.reason.code === 'INSUFFICIENT_FUNDS') ? 'workloads' : 'none'} preview={preview} fit={fit} page={page} onPage={setPage} />;
}

/** The preview once its numbers exist. With `fit`, the workload table holds the rows that fit the screen; a row is two or three lines. */
function PurchasePreviewBody({ preview, fit, page, onPage: setPage }: { preview: PurchaseFacts; fit: boolean; page: number; onPage: (page: number) => void }) {
  const [rowsRef, fitted] = useFitRows<HTMLTableSectionElement>({ rowPx: 58, reservePx: 118, fallback: WORKLOADS_PER_PAGE, min: 2, max: WORKLOADS_PER_PAGE });
  const perPage = fit ? fitted : WORKLOADS_PER_PAGE;
  const { before, after } = preview.pools;
  const hasTerms = !preview.reason || preview.reason.code === 'INSUFFICIENT_FUNDS';
  const currentPage = Math.min(page, Math.max(0, Math.ceil(preview.workloads.length / perPage) - 1));
  const siteReady = preview.siteReadyWeek === null ? 'Finish commissioning' : 'Week ' + preview.siteReadyWeek;
  const arrival = preview.arrivalWeek === null ? 'Awaiting estimate' : (preview.arrivalKind === 'estimated' ? 'Estimated Week ' : 'Week ') + preview.arrivalWeek;
  const poolChanges = after ? [
    { label: 'Destination total', before: capacity(before.destinationCU, before.destinationMU), after: capacity(after.destinationCU, after.destinationMU) },
    { label: 'Company total', before: capacity(before.capacityCU, before.memoryMU), after: capacity(after.capacityCU, after.memoryMU) },
    { label: 'Operations needed each week', before: formatWorkPoints(before.operatingStaff) + ' points', after: formatWorkPoints(after.operatingStaff) + ' points' },
  ] : [];
  return <section className="hardware-purchase-preview operations-card" aria-label="Purchase preview" data-purchase-outcome={preview.outcome}>
    <header className="hardware-purchase-heading"><h3>Purchase preview</h3><span>{preview.destination.name}{preview.fabricActive && ' · Fast fabric'}</span></header>
    {preview.reason && <p className="bottleneck" role="status">{preview.reason.message}</p>}
    {hasTerms && <>
      <Metrics>
        <Metric label="Purchase price">{formatMoney(preview.upfrontCostCents)}</Metric>
        <Metric label="Racks and space">{preview.racks} · {cu(preview.footprintCU)}</Metric>
        <Metric label="Capacity in this order">{capacity(preview.hardwareCU, preview.hardwareMU)}</Metric>
        <Metric label="Delivery">{arrival}</Metric>
        <Metric label="Installation work">{formatWorkPoints(preview.installStaff)} Operations points</Metric>
        <Metric label="Earliest installed">{preview.earliestInstalledWeek !== null ? 'Week ' + preview.earliestInstalledWeek : 'Awaiting estimate'}</Metric>
        <Metric label="Earliest usable">{preview.earliestOnlineWeek !== null ? 'Week ' + preview.earliestOnlineWeek : 'Awaiting operating capacity'}</Metric>
        {preview.outcome === 'waiting-site' && <Metric label="Destination readiness">{siteReady}</Metric>}
      </Metrics>
      {!preview.reason && <p className="small-note" role="status">{OUTCOME_TEXT[preview.outcome]}</p>}
      {preview.destinationBottleneck && <p className="bottleneck">{preview.destinationBottleneck}</p>}
      {!!poolChanges.length && <div className="table-scroll"><table className="compact-table hardware-purchase-table"><caption>Usable capacity at current operating levels</caption>
        <thead><tr><th scope="col">Resource</th><th scope="col">Now</th><th scope="col">After installation</th></tr></thead>
        <tbody>{poolChanges.map(row => <tr key={row.label}><th scope="row">{row.label}</th><td>{row.before}</td><td>{row.after}</td></tr>)}</tbody>
      </table></div>}
      {preview.destinationPool && <p className="small-note hardware-purchase-pool"><strong>Connected pool after installation</strong> {preview.destinationPool.name} · {capacity(preview.destinationPool.capacityCU, preview.destinationPool.memoryMU)}</p>}
      {!!preview.workloads.length && <>
        <div className="table-scroll"><table className="compact-table hardware-purchase-table"><caption>Fit and throughput for current workloads</caption>
          <thead><tr><th scope="col">Workload</th><th scope="col">Now</th><th scope="col">After installation</th><th scope="col">Fit on this order</th></tr></thead>
          <tbody ref={rowsRef}>{preview.workloads.slice(currentPage * perPage, (currentPage + 1) * perPage).map(row => {
            const gain = workloadGain(row);
            return <tr key={row.id}>
              <th scope="row">{row.label}<small>{work(row.requestedCUw)} requested · {mu(row.memoryMU)}</small></th>
              <td>{work(row.beforeCUw)}{row.memoryMU > 0 && ' · ' + mu(row.beforeMemoryMU)}{row.beforeReason && <small>{row.beforeReason}</small>}</td>
              <td>{work(row.afterCUw)}{row.memoryMU > 0 && ' · ' + mu(row.afterMemoryMU)}
                {gain && <small className="hardware-purchase-gain">{gain}</small>}
                {row.afterRequestedCUw !== null && row.afterRequestedCUw !== row.requestedCUw && <small>{work(row.afterRequestedCUw)} requested after installation</small>}
                {row.afterReason && <small>{row.afterReason}</small>}</td>
              <td><HardwareFit {...row} /></td>
            </tr>;
          })}</tbody>
        </table></div>
        <WorkspacePager label="Purchase preview workloads" page={currentPage} count={preview.workloads.length} size={perPage} onChange={setPage} />
      </>}
      {preview.testedModel && <p className="hardware-purchase-tested-model"><a href={'#fleet/model/' + encodeURIComponent(preview.testedModel.id)}>{preview.testedModel.name}</a> · Paid model fit · {mu(preview.testedModel.memoryMU)} resident <HardwareFit {...preview.testedModel} /></p>}
      <p className="small-note">Totals add separate pools. Each workload uses one compatible pool under current allocations, power, cooling and Operations coverage.</p>
    </>}
  </section>;
}
