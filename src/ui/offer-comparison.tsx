'use client';

import { useEffect, useRef, useState } from 'react';
import type { CommandPayload, ProductOffer } from '../contracts/types';
import { formatMoney, formatUnits } from '../core/math';
import { compareOfferChange, servingComparisonChange } from '../modules/offer-comparison';
import { SimulationClient } from '../persistence/simulation-client';
import { ActionControl } from './components';
import type { PanelProps } from './panels';

type Mode = 'reallocate' | 'rent' | 'terms' | 'model' | 'signups';
type Comparison = Awaited<ReturnType<typeof compareOfferChange>>;

export function OfferComparison({ game, offer, canAct, onQueue }: Pick<PanelProps, 'game' | 'canAct' | 'onQueue'> & { offer: ProductOffer }) {
  const pro = game.slices.products.contracts[offer.contractId];
  const servingModel = game.slices.products.deployments[offer.deploymentId].modelId;
  const [mode, setMode] = useState<Mode>('reallocate');
  const [price, setPrice] = useState(String(pro.weeklyPriceCents / 100));
  const [allowance, setAllowance] = useState(String(pro.allowance));
  const [modelId, setModelId] = useState('');
  const [trialCap, setTrialCap] = useState(String(offer.trialLimit ?? 10));
  const [status, setStatus] = useState<{ game: typeof game; text: string }>();
  const [preview, setPreview] = useState<{ game: typeof game; command: CommandPayload; result: Comparison }>();
  const pending = useRef<AbortController | null>(null);
  const simulation = useRef(new SimulationClient());
  useEffect(() => () => { pending.current?.abort(); simulation.current.close(); }, [game, mode, price, allowance, modelId, trialCap]);

  const reports = new Set(Object.values(game.slices.models.reports).filter(report => report.companyId === game.playerCompanyId).map(report => report.modelId));
  const models = mode === 'model' ? Object.values(game.slices.models.versions).filter(model => model.id !== servingModel && reports.has(model.id) && model.status !== 'checkpoint') : [];
  const change: CommandPayload | null = mode === 'reallocate' || mode === 'rent' ? servingComparisonChange(game, mode === 'rent')
    : mode === 'model' ? (modelId ? { kind: 'upgrade_product', productId: offer.id, modelId } : null)
    : mode === 'signups' ? (trialCap && Number.isInteger(Number(trialCap))
      ? { kind: 'set_offer_access', productId: offer.id, trialLimit: Number(trialCap), starter: offer.starter ?? null } : null)
      : price && allowance && Number.isInteger(Number(allowance)) && Number.isFinite(Number(price))
        && (Math.round(Number(price) * 100) !== pro.weeklyPriceCents || Number(allowance) !== pro.allowance)
        ? { kind: 'set_product_terms', productId: offer.id, priceCents: Math.round(Number(price) * 100), allowance: Number(allowance) } : null;
  const result = preview?.game === game && JSON.stringify(preview.command) === JSON.stringify(change) ? preview.result : undefined;
  function run() {
    if (!change) return;
    pending.current?.abort();
    const controller = new AbortController();
    pending.current = controller;
    setPreview(undefined);
    setStatus({ game, text: 'Forecasting two weeks…' });
    void compareOfferChange(game, offer.id, change, controller.signal, simulation.current).then(outcome => {
      if (!controller.signal.aborted) { setPreview({ game, command: change, result: outcome }); setStatus(undefined); }
    }).catch((error: Error) => { if (!controller.signal.aborted) setStatus({ game, text: error.message }); });
  }

  return <details className="offer-more">
    <summary>Compare an offer change</summary>
    <label className="line-control">Change to compare<select value={mode} onChange={event => { setMode(event.target.value as Mode); setStatus(undefined); }}>
      <option value="reallocate">Reallocate 1 CU to serving</option><option value="rent">Rent 1 CU for serving</option>
      <option value="signups">Cap new trials</option><option value="terms">Change price and allowance</option><option value="model">Replace the serving model</option>
    </select></label>
    {mode === 'signups' && <label className="line-control">New trials per week<input type="number" min={0} max={5000} value={trialCap} onChange={event => { setTrialCap(event.target.value); setStatus(undefined); }} /></label>}
    {mode === 'terms' && <>
      <label className="line-control">Price ($)<input type="number" min={1} step={.01} value={price} onChange={event => { setPrice(event.target.value); setStatus(undefined); }} /></label>
      <label className="line-control">Requests per account per week<input type="number" min={25} value={allowance} onChange={event => { setAllowance(event.target.value); setStatus(undefined); }} /></label>
    </>}
    {mode === 'model' && <label className="line-control">Replacement model<select value={modelId} onChange={event => { setModelId(event.target.value); setStatus(undefined); }}><option value="">Choose a tested model</option>
      {models.map(model => <option key={model.id} value={model.id}>{model.name}</option>)}
    </select><span className="small-note">The forecast includes deployment downtime.</span></label>}
    <button type="button" disabled={!change} onClick={run}>Preview two weeks</button>
    {status?.game === game && <p role="status" className="small-note">{status.text}</p>}
    {result && <>
      <table className="compact-table"><caption>Forecast from Week {game.week + 1} to {game.week + 2}</caption>
        <thead><tr><th scope="col">Metric</th><th scope="col">Current plan</th><th scope="col">With change</th></tr></thead>
        <tbody>{([
          ['Lowest paid fulfillment', (row: Comparison['current']) => row.minPaidService === null ? 'No paid traffic' : (row.minPaidService / 100).toFixed(1) + '%'],
          ['New trials', row => String(row.totalTrials)],
          ['Offer revenue after credits', row => formatMoney(row.bills)],
          ['Average weekly cash change', row => formatMoney(Math.round(row.cash / 2))],
          ['Unpaid bills at end', row => formatMoney(row.arrears)],
          ['Serving / training at end', row => formatUnits(row.serving) + ' / ' + formatUnits(row.training) + ' CU'],
          ['Training and evaluation work', row => formatUnits(row.trainingWork) + ' CUw'],
          ['Estimated training weeks remaining', row => row.trainingWeeks === null ? '—' : String(row.trainingWeeks)],
        ] satisfies [string, (row: Comparison['current']) => string][]).map(([label, show]) => <tr key={label}><th scope="row">{label}</th><td>{show(result.current)}</td><td>{show(result.alternative)}</td></tr>)}</tbody>
      </table>
      <ActionControl game={game} canAct={canAct} onQueue={onQueue} payload={change} label="Schedule compared change" compact />
    </>}
  </details>;
}
