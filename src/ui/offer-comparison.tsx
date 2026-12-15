'use client';

import { useEffect, useRef, useState } from 'react';
import type { CommandPayload, ProductOffer } from '../contracts/types';
import { formatMoney, formatUnits } from '../core/math';
import { CONTENT } from '../content/catalog';
import { getProductView } from '../modules/products';
import { CommercialPricePreview } from './commercial-price-preview';
import { forecastTotals } from '../modules/offer-results';
import { compareOfferChange, servingComparisonChange, type Horizon } from '../modules/offer-comparison';
import { SimulationClient } from '../persistence/simulation-client';
import { ActionControl } from './components';
import type { PanelProps } from './panels';

type Mode = 'draft' | 'reallocate' | 'rent' | 'terms' | 'model' | 'signups';
type Comparison = Awaited<ReturnType<typeof compareOfferChange>>;

export function OfferComparison({ game, offer, canAct, onQueue, draft, title, payback, expanded }: Pick<PanelProps, 'game' | 'canAct' | 'onQueue'> & { offer: ProductOffer; draft?: CommandPayload | null; title?: string; payback?: boolean; expanded?: boolean }) {
  const pro = game.slices.products.contracts[offer.contractId];
  const servingModel = game.slices.products.deployments[offer.deploymentId].modelId;
  const [mode, setMode] = useState<Mode>(payback ? 'model' : draft !== undefined ? 'draft' : 'reallocate');
  const [weeks, setWeeks] = useState<Horizon>(payback ? 8 : draft?.kind==='set_product_terms'?13:2);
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

  return <details className="offer-more offer-compare" open={expanded}>
    <summary>{payback ? 'Estimate model payback' : mode === 'draft' ? title ?? 'Compare these plan settings' : 'Compare an offer change'}</summary>
    <div className="forecast-controls">
    {mode !== 'draft' && <>
    {!payback && <label className="line-control">Change to compare<select value={mode} onChange={event => { setMode(event.target.value as Mode); setStatus(undefined); }}>
      <option value="reallocate">Reallocate 1 CU to serving</option><option value="rent">Rent 1 CU for serving</option>
      <option value="signups">Cap new trials</option><option value="terms">Change price and allowance</option><option value="model">Replace the serving model</option>
    </select></label>}
    {mode === 'signups' && <label className="line-control">New trials per week<input type="number" min={0} max={5000} value={trialCap} onChange={event => { setTrialCap(event.target.value); setStatus(undefined); }} /></label>}
    {mode === 'terms' && <>
      <label className="line-control">{offer.kind === 'developer-api' ? 'Reference bill per 600 requests ($)' : 'Price ($)'}<input type="number" min={1} step={.01} value={price} onChange={event => { setPrice(event.target.value); setStatus(undefined); }} /></label>
      <label className="line-control">Requests per account per week<input type="number" min={25} value={allowance} onChange={event => { setAllowance(event.target.value); setStatus(undefined); }} /></label>
    </>}
    {mode === 'model' && <label className="line-control">Replacement model<select value={modelId} onChange={event => { setModelId(event.target.value); setStatus(undefined); }}><option value="">Choose a tested model</option>
      {models.map(model => <option key={model.id} value={model.id}>{model.name}</option>)}
    </select><span className="small-note">The forecast includes deployment downtime.</span></label>}
    </>}
    <div role="group" aria-label="Forecast length" className="forecast-length">{([2, 4, 8, 13] as const).map(n =>
      <button type="button" key={n} aria-pressed={weeks === n} onClick={() => setWeeks(n)}>{n} weeks</button>)}</div>
    <button type="button" disabled={!change || !!visibleStatus?.pending} onClick={run}>Preview {duration}</button>
    </div>
    {mode === 'terms' && offer.kind === 'developer-api' && change?.kind === 'set_product_terms' &&
      <CommercialPricePreview kind="developer-api" current={getProductView(game, offer.id, CONTENT)} cents={change.priceCents} limit={change.allowance} />}
    {visibleStatus && <p role="status" className="small-note">{visibleStatus.text}</p>}
    {result && <>
      <p className="ceo-option"><strong>{result.alternative.accounts-result.current.accounts>=0?'+':''}{result.alternative.accounts-result.current.accounts} customers</strong> · {formatMoney(result.alternative.profit-result.current.profit)} operating profit vs current plan over {weeks} weeks</p>
      <ForecastTable comparison={result} week={game.week} chat={offer.kind === 'basic-chat'} />
      <ActionControl game={game} canAct={canAct} onQueue={onQueue} review={{
        offerId: offer.id, weeks, projected: forecastTotals(result.alternative),
      }} payload={change} label="Schedule compared change" compact />
      <p className="small-note">Find the actual outcome in Results after Week {game.week + weeks}. The last six scheduled forecasts are saved. Later decisions can change the outcome.</p>
    </>}
  </details>;
}

function ForecastTable({ comparison, week, chat }: { comparison: Comparison; week: number; chat: boolean }) {
  const { current, alternative, weeks, breakEvenWeek, unchangedProfit } = comparison;
  type Row = Comparison['current'];
  type Display = (value: number) => string;
  const cu: Display = n => formatUnits(n) + ' CU';
  const pct: Display = n => (n / 100).toFixed(1) + '%';
  const points: Display = n => (n / 100).toFixed(1) + ' pp';
  const work: Display = n => formatUnits(n) + ' CUw';
  const progress = (item: Row['projects'][number] | undefined) => !item ? '—' : item.finish !== null ? 'Finished W' + item.finish + (item.available ? ' · usable W' + item.available : '')
    : item.blocked ? 'No compute progress' : item.progress + '% of compute done';
  const projects = [...new Set([...current.projects, ...alternative.projects].map(row => row.id))].map(id => ({
    before: current.projects.find(row => row.id === id), after: alternative.projects.find(row => row.id === id),
  }));
  const metrics: [string, (row: Row) => number | null, Display, Display?][] = [
    ['Paying customers at end', row => row.accounts, String],
    ['New trials', row => row.totalTrials, String],
    ['Average new trials per week', row => row.totalTrials / weeks, n => n.toLocaleString('en-US', { maximumFractionDigits: 2 })],
    ['Lowest paid fulfillment', row => row.minPaidService, n => (n / 100).toFixed(1) + '%', n => (n / 100).toFixed(1) + ' pp'],
    ['Lowest Starter satisfaction', row => row.starter, pct, points],
    ['Lowest Pro fulfillment', row => row.pro, pct, points],
    ['Lowest paid answer accuracy', row => row.quality, pct, points],
    ['Left before price increase', row => row.exitCount, String],
    ['Switched to Starter at renewal', row => chat ? row.downgrades : null, String],
    ['Offer revenue after credits', row => row.bills, formatMoney],
    ['Cumulative operating profit', row => row.profit, formatMoney],
    ['Average weekly cash change', row => Math.round(row.cash / weeks), formatMoney],
    ['Unpaid bills at end', row => row.arrears, formatMoney],
    ['Serving at end', row => row.serving, cu],
    ['Spare trial slots at end', row => row.slots, n => String(n) + (n >= 5000 ? '+' : '')],
    ['Work per 1,000 paid requests at end', row => row.workPerThousand, work],
    ['Weeks on fallback', row => chat ? row.fallbackWeeks : null, String],
    ['Work saved with compact models', row => chat ? row.workSaved : null, work],
    ['Research at end', row => row.research, cu],
    ['Research work', row => row.researchWork, work],
    ['Training at end', row => row.training, cu],
    ['Training and evaluation work', row => row.trainingWork, n => formatUnits(n) + ' CUw'],
    ['Estimated training weeks remaining', row => row.trainingWeeks, String],
  ];
  return <>
    <p className="forecast-payback"><strong>{unchangedProfit ? 'Same cumulative profit throughout' : breakEvenWeek
      ? 'Break-even in Week ' + breakEvenWeek : 'No sustained break-even within ' + weeks + ' weeks'}</strong>
      {' · '}Compared with keeping your current plan. Operating profit covers the whole lab and excludes financing and capital purchases.</p>
    {comparison.modelPayback && <p className="small-note"><strong>Model payback · </strong>{breakEvenWeek
      ? 'The switch recovers its deployment cost in Week ' + breakEvenWeek + '.'
      : comparison.modelPayback.projectedWeek ? 'Estimated Week ' + comparison.modelPayback.projectedWeek + ' if the final two weeks’ average advantage of ' + formatMoney(Math.round(comparison.modelPayback.runRate)) + '/week holds.'
      : 'No payback visible at the recent rate.'} Includes deployment interruption. Past training costs are already paid.</p>}
    {projects.map(({ before, after }) => after?.blocked && before && !before.blocked ?
      <p key={after.id} className="workload-warning">{after.name} would receive no research compute during these {weeks} weeks. Current plan · {progress(before)}.</p> : null)}
    <table className="compact-table forecast-table"><caption>Forecast from Week {week + 1} to {week + weeks}</caption>
      <thead><tr><th scope="col">Metric</th><th scope="col">Current plan</th><th scope="col">With change</th><th scope="col">Difference</th></tr></thead>
      <tbody>{metrics.map(([label, value, show, delta = show]) => {
        const a = value(current), b = value(alternative);
        if (a === null && b === null || (!a && !b && ['Weeks on fallback', 'Work saved with compact models', 'Left before price increase', 'Switched to Starter at renewal'].includes(label))) return null;
        const diff = a === null || b === null ? null : b - a;
        return <tr key={label}><th scope="row">{label}</th><td>{a === null ? '—' : show(a)}</td><td>{b === null ? '—' : show(b)}</td>
          <td data-changed={!!diff || undefined}>{diff === null ? '—' : diff === 0 ? '0' : (diff > 0 ? '+' : '−') + delta(Math.abs(diff))}</td></tr>;
      })}{projects.map(({ before, after }) => <tr key={before?.id ?? after?.id}>
        <th scope="row">{before?.name ?? after?.name}</th><td>{progress(before)}</td><td>{progress(after)}</td>
        <td data-changed={before?.work !== after?.work || undefined}>{before && after ? work(after.work - before.work) : '—'}</td>
      </tr>)}</tbody>
    </table>
  </>;
}
