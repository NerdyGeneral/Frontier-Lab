'use client';

import { useMemo } from 'react';
import { CircleAlert } from 'lucide-react';
import type { GameState } from '../contracts/types';
import { getModelCompromiseSalesAlerts } from '../modules/model-compromise-sales';

export function WorldCrisisNotice({ game }: { game: GameState }) {
  const alerts = useMemo(() => getModelCompromiseSalesAlerts(game), [game]);
  const threatActive = game.slices.world.containment.threat !== null;
  if (!alerts.length && !threatActive) return null;
  const affected = new Set(alerts.flatMap(alert => alert.products.map(product => product.productId)));
  const reduced = new Set(alerts.flatMap(alert => alert.products.filter(product => product.latestBill?.week === game.week
    && product.previousBill && product.latestBill.amountCents < product.previousBill.amountCents).map(product => product.productId)));
  return <aside className="world-crisis-notice" aria-label="World crisis notice">
    <CircleAlert aria-hidden="true" size={17} />
    <div role="status" aria-live="polite">
      <strong>{alerts.length ? (alerts.length === 1 ? alerts[0].modelName + ' is compromised' : alerts.length + ' compromised models') : 'Active containment threat'}</strong>
      {reduced.size > 0 && <span>Billing fell for {reduced.size} affected {reduced.size === 1 ? 'product' : 'products'} this week.</span>}
      {reduced.size === 0 && affected.size > 0 && <span>{affected.size} assigned {affected.size === 1 ? 'product' : 'products'} at risk.</span>}
    </div>
    <a href="#world-crisis">Open crisis response</a>
  </aside>;
}
