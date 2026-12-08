'use client';

import { formatMoney } from '../core/math';
import type { OrderMaterialsPlan } from '../modules/industry-supply';
import { Metric, Metrics } from './components';

/** The "Include materials" choice on a construction or fabrication order, with the three prices it changes. */
export function IncludeMaterialsChoice({ checked, onChange, plan }: { checked: boolean; onChange: (value: boolean) => void; plan: OrderMaterialsPlan | undefined }) {
  if (!plan) return null;
  return <div className="order-materials">
    <label><input type="checkbox" checked={checked} onChange={event => onChange(event.target.checked)} /> Include materials</label>
    <Metrics><Metric label="Price without materials">{formatMoney(plan.withoutCents)}</Metric><Metric label="Materials cost">{formatMoney(plan.materialsCents)}</Metric>
      <Metric label="Net price">{formatMoney(plan.netCents)}</Metric></Metrics>
    <p className="small-note">{plan.note}</p>
  </div>;
}
