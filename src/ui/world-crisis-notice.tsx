'use client';

import { useMemo } from 'react';
import { CircleAlert } from 'lucide-react';
import type { GameState } from '../contracts/types';
import { getModelCompromiseSalesAlerts } from '../modules/model-compromise-sales';

export function WorldCrisisNotice({ game }: { game: GameState }) {
  const alerts = useMemo(() => getModelCompromiseSalesAlerts(game), [game]);
  const threatActive = game.slices.world.containment.threat !== null;
  if (!alerts.length && !threatActive) return null;
  const compromised = alerts.filter(alert => alert.restoringUntilWeek === null);
  const repairs = alerts.length - compromised.length;
  const affected = new Set(compromised.flatMap(alert => alert.products.map(product => product.productId)));
  const reduced = new Set(compromised.flatMap(alert => alert.products.filter(product => product.latestBill?.week === game.week
    && product.previousBill && product.latestBill.amountCents < product.previousBill.amountCents).map(product => product.productId)));
  const heading = compromised.length === 1 ? compromised[0].modelName + ' is compromised'
    : compromised.length ? compromised.length + ' compromised models'
      : repairs ? 'Integrity repair in progress' : 'Active containment threat';
  return <aside className="world-crisis-notice" aria-label="World crisis notice">
    <CircleAlert aria-hidden="true" size={17} />
    <div role="status" aria-live="polite">
      <strong>{heading}</strong>
      {repairs > 0 && <span>{repairs === 1 ? 'One model is offline for repair.' : repairs + ' models are offline for repair.'}</span>}
      {reduced.size > 0 && <span>Billing fell for {reduced.size} affected {reduced.size === 1 ? 'product' : 'products'} this week.</span>}
      {reduced.size === 0 && affected.size > 0 && <span>{affected.size} assigned {affected.size === 1 ? 'product' : 'products'} at risk.</span>}
    </div>
    <a href="#world-crisis">Open crisis response</a>
  </aside>;
}
