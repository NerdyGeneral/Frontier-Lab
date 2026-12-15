'use client';

import { useState } from 'react';
import { CONTENT } from '../content/catalog';
import { RESOURCE_SCALE } from '../contracts/types';
import { formatMoney, mulDiv } from '../core/math';
import { rackPrice, siteRackProgress } from '../modules/site-build';
import { ActionControl } from './components';
import type { PanelProps } from './panels';

export const defaultReserve = '5000';

export function ReserveField({
  value,
  disabled,
  onChange,
}: {
  value: string;
  disabled: boolean;
  onChange: (v: string) => void;
}) {
  return (
    <label className="site-reserve">
      Keep in cash ($)
      <input
        type="number"
        min="0"
        max="1000000000"
        step="1"
        value={value}
        disabled={disabled}
        onChange={(e) => onChange(e.target.value)}
      />
    </label>
  );
}
export function reserveCents(value: string) {
  return /^\d{1,10}$/.test(value) && Number(value) <= 1_000_000_000 ? Number(value) * 100 : -1;
}

export function BuildEstimate({ hardwareId, count, remaining }: { hardwareId: string; count: number; remaining: number }) {
  const price = rackPrice(CONTENT, hardwareId) * count;
  const { rackCU, ownedMaintenanceCentsPerCUWeek } = CONTENT.infrastructure;
  const upkeep = mulDiv(rackCU, ownedMaintenanceCentsPerCUWeek, RESOURCE_SCALE) * count;
  return (
    <p className="small-note" aria-live="polite">
      <strong>{formatMoney(remaining + price)} planned</strong> · {formatMoney(remaining)} construction
      {count > 0 && (
        <>
          {' '}
          + {formatMoney(price)} for {count} new {count === 1 ? 'rack' : 'racks'} · {formatMoney(upkeep)}/week extra upkeep
          once installed
        </>
      )}
      .
    </p>
  );
}

export function SiteAutoBuild({
  game,
  canAct,
  onQueue,
  siteId,
}: Pick<PanelProps, 'game' | 'canAct' | 'onQueue'> & { siteId: string }) {
  const site = game.slices.compute.facilities[siteId];
  const { committed, installed, installing, racks, maximum } = siteRackProgress(game, site, CONTENT);
  const build = site.autoBuild,
    active = site.status === 'active';
  const [desired, setDesired] = useState<number | null>(null);
  const [reserve, setReserve] = useState(defaultReserve);
  const [hardwareId, setHardware] = useState(CONTENT.hardware.find((h) => h.id === racks[0]?.hardwareId)?.id ?? 'general');
  const min = active ? installed + 1 : 0;
  const target = Math.max(min, Math.min(maximum, desired ?? Math.max(committed, installed + 1)));
  const remaining = site.stages.reduce((n, s) => n + s.costCents - s.paidCents, 0);
  const change = game.queuedCommands.find(
    (q) => q.payload.kind === 'set_site_automation' && q.payload.facilityId === siteId
  );
  if (change)
    return (
      <div className="site-auto">
        Auto-build will {build ? 'stop' : 'start'} in Week {change.issuedForWeek}. You can withdraw this change from the
        queue.
      </div>
    );
  if (build) {
    const pending = game.queuedCommands.find((q) => q.id === build.pending);
    const arrival = Math.min(...racks.filter((r) => r.status === 'ordered').map((r) => r.arrivalWeek));
    const next =
      pending?.payload.kind === 'fund_facility_stage'
        ? 'Fund construction'
        : pending?.payload.kind === 'order_rack'
          ? 'Order rack'
          : 'Start installation';
    const status = site.paused
      ? 'Construction paused'
      : build.blocked
        ? 'On hold'
        : pending
          ? next + ' in Week ' + pending.issuedForWeek
          : installing
            ? 'Installing racks'
            : Number.isFinite(arrival)
              ? 'Delivery in Week ' + arrival
              : committed > installed
                ? 'Awaiting delivery'
                : active
                  ? 'Preparing orders'
                  : 'Construction in progress';
    return (
      <section className="site-auto site-auto-progress" aria-label="Site automation">
        <div>
          <strong>Auto-build · {status}</strong>
          <p className="small-note">
            {build.target > 0 ? (
              <>
                {installed} of {build.target} installed · {committed} total including orders
                {build.ordersLeft > 0 && (
                  <> · {CONTENT.hardware.find((h) => h.id === build.hardwareId)?.name} for new racks</>
                )}
              </>
            ) : (
              'Construction only'
            )}{' '}
            · {formatMoney(build.reserveCents)} cash reserve
          </p>
          {build.blocked && <p className="bottleneck">{build.blocked}</p>}
        </div>
        <ActionControl
          game={game}
          payload={{ kind: 'set_site_automation', facilityId: siteId, plan: null }}
          canAct={canAct}
          onQueue={onQueue}
          label="Stop auto-build"
          compact
        />
      </section>
    );
  }
  if (min > maximum) return null;
  const count = Math.max(0, target - committed);
  const cash = reserveCents(reserve);
  return (
    <details className="site-auto">
      <summary>{active ? 'Auto-order and install racks' : 'Auto-complete site and install racks'}</summary>
      <div className="site-auto-form">
        <div className="industry-form-row">
          <label>
            Target racks
            <select disabled={!canAct} value={target} onChange={(e) => setDesired(Number(e.target.value))}>
              {Array.from({ length: maximum - min + 1 }, (_, i) => i + min).map((n) => (
                <option key={n} value={n}>
                  {n === 0 ? 'Construction only' : n === maximum ? n + ' · Fill site' : n + ' total'}
                </option>
              ))}
            </select>
          </label>
          <label>
            New hardware
            <select disabled={!count || !canAct} value={hardwareId} onChange={(e) => setHardware(e.target.value)}>
              {CONTENT.hardware.map((h) => (
                <option key={h.id} value={h.id}>
                  {h.name}
                </option>
              ))}
            </select>
          </label>
          <ReserveField value={reserve} disabled={!canAct} onChange={setReserve} />
        </div>
        <p className="small-note">
          {installed} installed · {committed} total including orders · {maximum} slots.{' '}
          {target ? 'Existing racks and shipments count toward your target. ' : ''}Uses available Operations staff and stops
          when complete.{site.paused ? ' Resume construction to begin.' : ''}
        </p>
        <BuildEstimate hardwareId={hardwareId} count={count} remaining={remaining} />
        <ActionControl
          game={game}
          payload={
            cash < 0
              ? null
              : { kind: 'set_site_automation', facilityId: siteId, plan: { hardwareId, target, reserveCents: cash } }
          }
          emptyReason="Enter a cash reserve in whole dollars."
          canAct={canAct}
          onQueue={onQueue}
          label="Start auto-build"
          compact
        />
      </div>
    </details>
  );
}
