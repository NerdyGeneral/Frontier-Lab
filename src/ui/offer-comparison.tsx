'use client';

import { useEffect, useRef, useState } from 'react';
import type { CommandPayload, ProductOffer } from '../contracts/types';
import { formatMoney, formatUnits } from '../core/math';
import { compareOfferChange, servingComparisonChange, type Horizon } from '../modules/offer-comparison';
import { SimulationClient } from '../persistence/simulation-client';
import { ActionControl } from './components';
import type { PanelProps } from './panels';

type Mode = 'draft' | 'reallocate' | 'rent' | 'terms' | 'model' | 'signups';
type Comparison = Awaited<ReturnType<typeof compareOfferChange>>;

export function OfferComparison({ game, offer, canAct, onQueue, draft }: Pick<PanelProps, 'game' | 'canAct' | 'onQueue'> & { offer: ProductOffer; draft?: CommandPayload | null }) {
  const pro = game.slices.products.contracts[offer.contractId];
  const servingModel = game.slices.products.deployments[offer.deploymentId].modelId;
  const [mode, setMode] = useState<Mode>(draft !== undefined ? 'draft' : 'reallocate');
  const [weeks, setWeeks] = useState<Horizon>(2);
  const [price, setPrice] = useState(String(pro.weeklyPriceCents / 100));
  const [allowance, setAllowance] = useState(String(pro.allowance));
  const [modelId, setModelId] = useState('');
  const [trialCap, setTrialCap] = useState(String(offer.trialLimit ?? 10));
  const [status, setStatus] = useState<{ game: typeof game; text: string; key: string; pending?: AbortSignal }>();
  const [preview, setPreview] = useState<{ game: typeof game; command: CommandPayload; result: Comparison }>();
  const pending = useRef<AbortController | null>(null);
  const simulation = useRef(new SimulationClient());
  useEffect(() => {
    const client = simulation.current;
    return () => client.close();
  }, []);

  const reports = new Set(Object.values(game.slices.models.reports).filter(report => report.companyId === game.playerCompanyId).map(report => report.modelId));
  const models = mode === 'model' ? Object.values(game.slices.models.versions).filter(model => model.id !== servingModel && reports.has(model.id) && model.status !== 'checkpoint') : [];
  const change: CommandPayload | null = mode === 'draft' ? draft ?? null : mode === 'reallocate' || mode === 'rent' ? servingComparisonChange(game, mode === 'rent')
    : mode === 'model' ? (modelId ? { kind: 'upgrade_product', productId: offer.id, modelId } : null)
    : mode === 'signups' ? (trialCap && Number.isInteger(Number(trialCap))
      ? { kind: 'set_offer_access', productId: offer.id, trialLimit: Number(trialCap), starter: offer.starter ?? null } : null)
      : price && allowance && Number.isInteger(Number(allowance)) && Number.isFinite(Number(price))
        && (Math.round(Number(price) * 100) !== pro.weeklyPriceCents || Number(allowance) !== pro.allowance)
        ? { kind: 'set_product_terms', productId: offer.id, priceCents: Math.round(Number(price) * 100), allowance: Number(allowance) } : null;
  const key = JSON.stringify([weeks, change]);
  useEffect(() => {
    const client = simulation.current;
    return () => {
      if (pending.current) {
        pending.current.abort();
        pending.current = null;
        client.close();
      }
    };
  }, [game, key]);
  const result = preview?.game === game && preview.result.weeks === weeks && JSON.stringify(preview.command) === JSON.stringify(change) ? preview.result : undefined;
  const visibleStatus = status?.game === game && status.key === key && !status.pending?.aborted ? status : null;
  const duration = weeks === 2 ? 'two weeks' : weeks + ' weeks';
  function run() {
    if (!change) return;
    pending.current?.abort();
    const controller = new AbortController();
    pending.current = controller;
    setPreview(undefined);
    setStatus({ game, key, pending: controller.signal, text: 'Forecasting ' + duration + '…' });
    void compareOfferChange(game, offer.id, change, controller.signal, simulation.current, weeks).then(outcome => {
      if (!controller.signal.aborted) { setPreview({ game, command: change, result: outcome }); setStatus(undefined); }
    }).catch((error: Error) => { if (!controller.signal.aborted) setStatus({ game, key, text: error.message }); })
      .finally(() => { if (pending.current === controller) { pending.current = null; } });
  }

  return <details className="offer-more offer-compare">
    <summary>{mode === 'draft' ? 'Compare these plan settings' : 'Compare an offer change'}</summary>
    <div className="forecast-controls">
    {mode !== 'draft' && <>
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
    </>}
    <div role="group" aria-label="Forecast length" className="forecast-length">{([2, 4, 8] as const).map(n =>
      <button type="button" key={n} aria-pressed={weeks === n} onClick={() => setWeeks(n)}>{n} weeks</button>)}</div>
    <button type="button" disabled={!change || !!visibleStatus?.pending} onClick={run}>Preview {duration}</button>
    </div>
    {visibleStatus && <p role="status" className="small-note">{visibleStatus.text}</p>}
    {result && <>
      <ForecastTable comparison={result} week={game.week} />
      <ActionControl game={game} canAct={canAct} onQueue={onQueue} payload={change} label="Schedule compared change" compact />
    </>}
  </details>;
}

function ForecastTable({ comparison, week }: { comparison: Comparison; week: number }) {
  const { current, alternative, weeks, breakEvenWeek, unchangedProfit } = comparison;
  type Row = Comparison['current'];
  type Display = (value: number) => string;
  const cu: Display = n => formatUnits(n) + ' CU';
  const metrics: [string, (row: Row) => number | null, Display, Display?][] = [
    ['Paying customers at end', row => row.accounts, String],
    ['New trials', row => row.totalTrials, String],
    ['Average new trials per week', row => row.totalTrials / weeks, n => n.toLocaleString('en-US', { maximumFractionDigits: 2 })],
    ['Lowest paid fulfillment', row => row.minPaidService, n => (n / 100).toFixed(1) + '%', n => (n / 100).toFixed(1) + ' pp'],
    ['Offer revenue after credits', row => row.bills, formatMoney],
    ['Cumulative operating profit', row => row.profit, formatMoney],
    ['Average weekly cash change', row => Math.round(row.cash / weeks), formatMoney],
    ['Unpaid bills at end', row => row.arrears, formatMoney],
    ['Serving at end', row => row.serving, cu],
    ['Training at end', row => row.training, cu],
    ['Training and evaluation work', row => row.trainingWork, n => formatUnits(n) + ' CUw'],
    ['Estimated training weeks remaining', row => row.trainingWeeks, String],
  ];
  return <>
    <p className="forecast-payback"><strong>{unchangedProfit ? 'Same cumulative profit throughout' : breakEvenWeek
      ? 'Break-even in Week ' + breakEvenWeek : 'No sustained break-even within ' + weeks + ' weeks'}</strong>
      {' · '}Compared with keeping your current plan. Operating profit covers the whole lab and excludes financing and capital purchases.</p>
    <table className="compact-table forecast-table"><caption>Forecast from Week {week + 1} to {week + weeks}</caption>
      <thead><tr><th scope="col">Metric</th><th scope="col">Current plan</th><th scope="col">With change</th><th scope="col">Difference</th></tr></thead>
      <tbody>{metrics.map(([label, value, show, delta = show]) => {
        const a = value(current), b = value(alternative);
        const diff = a === null || b === null ? null : b - a;
        return <tr key={label}><th scope="row">{label}</th><td>{a === null ? '—' : show(a)}</td><td>{b === null ? '—' : show(b)}</td>
          <td data-changed={!!diff || undefined}>{diff === null ? '—' : diff === 0 ? '0' : (diff > 0 ? '+' : '−') + delta(Math.abs(diff))}</td></tr>;
      })}</tbody>
    </table>
  </>;
}
