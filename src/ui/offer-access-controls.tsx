'use client';

import { useState } from 'react';
import type { CommandPayload, ProductOffer } from '../contracts/types';
import type { TierPolicy } from '../contracts/wave1';
import { formatMoney } from '../core/math';
import { compactModelReason } from '../modules/tier-routing';
import { nextProInvite } from '../modules/offer-access';
import { effectiveTerms } from '../modules/tier-rules';
import { ActionControl } from './components';
import { OfferComparison } from './offer-comparison';
import type { PanelProps } from './panels';

export function OfferAccessControls({ game, offer, canAct, onQueue }: Pick<PanelProps, 'game' | 'canAct' | 'onQueue'> & { offer: ProductOffer }) {
  const contract = game.slices.products.contracts[offer.contractId];
  const policy = offer.tierPolicy;
  const chat = offer.kind === 'basic-chat';
  const [mode, setMode] = useState(offer.trialLimit === undefined ? 'automatic' : offer.trialLimit ? 'capped' : 'closed');
  const [trialCount, setTrialCount] = useState(String(offer.trialLimit || 10));
  const [starter, setStarter] = useState(!!offer.starter);
  const [price, setPrice] = useState(String((offer.starter?.weeklyPriceCents ?? Math.max(100, Math.floor(contract.weeklyPriceCents * .4))) / 100));
  const [allowance, setAllowance] = useState(String(offer.starter?.allowance ?? Math.min(30, contract.allowance - 1)));
  const [overage, setOverage] = useState(String(offer.starter?.overageCents ?? 0));
  const [autoInvite, setAutoInvite] = useState(offer.proInviteStart !== undefined);
  const nextInvite = nextProInvite(offer.proInviteStart ?? game.week + 1, game.week + 1);
  const [invite, setInvite] = useState<'' | 'starter' | 'pro'>('');
  const [protectPro, setProtectPro] = useState(!!policy?.protectPro);
  const [throttle, setThrottle] = useState<TierPolicy['throttlePercent']>(policy?.throttlePercent ?? 0);
  const [modelId, setModelId] = useState(policy?.compactModelId ?? '');
  const [starterOnCompact, setStarterOnCompact] = useState(!!policy?.starterOnCompact);
  const [fallback, setFallback] = useState(!!policy?.fallback);
  const models = game.slices.models.versions;
  const primary = models[game.slices.products.deployments[offer.deploymentId].modelId];
  const available = chat ? Object.values(models).filter(m => m.companyId === offer.companyId && m.status === 'released' && !compactModelReason(game, offer, m.id)) : [];
  const trialLimit = mode === 'automatic' ? null : mode === 'closed' ? 0 : Number(trialCount);
  const tracked = game.slices.markets.cohorts.filter(cohort => cohort.productId === offer.id && cohort.starter).reduce((sum, cohort) => sum + cohort.count, 0);
  const invalid = mode === 'capped' && (!trialCount || !Number.isInteger(trialLimit) || trialLimit! < 1 || trialLimit! > 5000)
    || (starter && (!price || !allowance || !Number.isFinite(Number(price)) || !Number.isInteger(Number(allowance))
      || !Number.isInteger(Number(overage)) || Number(overage) < 0 || Number(overage) > 20));
  const terms = starter && !invalid ? { weeklyPriceCents: Math.round(Number(price) * 100), allowance: Number(allowance),
    ...(Number(overage) ? { overageCents: Number(overage) } : {}) } : null;
  const max = terms && effectiveTerms(terms);
  const compactModelId = modelId && (starterOnCompact || fallback) ? modelId : null;
  const tierPolicy = protectPro || throttle || compactModelId ? { compactModelId, protectPro, throttlePercent: throttle,
    starterOnCompact: !!compactModelId && starterOnCompact, fallback: !!compactModelId && fallback } : null;
  const schedule = autoInvite || offer.proInviteStart !== undefined ? { autoInvite: starter && autoInvite } : {};
  const payload: CommandPayload | null = invalid ? null : { kind: 'set_offer_access', productId: offer.id, trialLimit,
    starter: terms, ...(chat ? { tierPolicy, ...schedule } : {}),
    ...(invite === 'pro' || (starter && invite === 'starter') ? { invite } : {}) };
  const unavailable = modelId && compactModelReason(game, offer, modelId);
  return <div className="plan-editor">
    <div className="plan-columns">
      <section className="plan-block">
        <h4>Signups and rate limits</h4>
        <div role="group" aria-label="New trials" className="offer-choice-row">
          {['Automatic', 'Cap new trials', 'Close signups'].map((label, i) => {
            const value = ['automatic', 'capped', 'closed'][i];
            return <button key={value} type="button" aria-pressed={mode === value} disabled={!canAct} onClick={() => setMode(value)}>{label}</button>;
          })}
        </div>
        {mode === 'capped' && <label className="line-control">New trials per week<input type="number" min={1} max={5000} value={trialCount} disabled={!canAct} onChange={event => setTrialCount(event.target.value)} /></label>}
        <p className="small-note">{mode === 'capped' ? 'Trial places are shared across eligible customer groups.' : 'Closing signups keeps current trials and paid service running.'}</p>
        {chat && <>
          <label className="plan-check"><input type="checkbox" checked={starter} disabled={!canAct} onChange={event => setStarter(event.target.checked)} /> Offer a lower-priced Starter plan</label>
          {starter && <>
            <label className="line-control">Starter price per week ($)<input type="number" min={1} step={.01} value={price} disabled={!canAct} onChange={event => setPrice(event.target.value)} /></label>
            <label className="line-control">Starter requests per week<input type="number" min={10} max={49} value={allowance} disabled={!canAct} onChange={event => setAllowance(event.target.value)} /></label>
            <label className="line-control">Extra request (¢, 0–20)<input type="number" min={0} max={20} value={overage} disabled={!canAct} onChange={event => setOverage(event.target.value)} /></label>
            <p className="small-note">{max && terms && max.allowance > terms.allowance
              ? 'Up to ' + (max.allowance - terms.allowance) + ' delivered extras per account. Maximum weekly bill ' + formatMoney(max.weeklyPriceCents) + '.'
              : 'A zero rate stops requests at the limit. Extras require room in the $8 casual budget.'}</p>
            <label className="plan-check"><input type="checkbox" checked={autoInvite} disabled={!canAct} onChange={event => setAutoInvite(event.target.checked)} /> Invite Starter subscribers to Pro every four weeks</label>
            {autoInvite && <p className="small-note">Next check in Week {nextInvite}. Skip if paused or either plan delivers less than 95%. A one-time invitation takes priority.</p>}
          </>}
          {(starter || tracked > 0) && <><h4>{starter && autoInvite ? 'One-time invitation' : 'Offer a plan switch'}</h4>
            <div className="offer-choice-row" role="group" aria-label="Offer a plan switch">
              <button type="button" disabled={!canAct} aria-pressed={!invite || (!starter && invite === 'starter')} onClick={() => setInvite('')}>{starter && autoInvite ? 'Use schedule' : 'No invitation'}</button>
              {starter && <button type="button" disabled={!canAct} aria-pressed={invite === 'starter'} onClick={() => setInvite('starter')}>Invite to Starter</button>}
              {tracked > 0 && <button type="button" disabled={!canAct} aria-pressed={invite === 'pro'} onClick={() => setInvite('pro')}>Invite to Pro</button>}
            </div></>}
          {tracked > 0 && <p className="small-note">{tracked} Starter subscribers keep their signed prices and limits. Customers hitting limits are more likely to accept a Pro invitation.</p>}
        </>}
      </section>
      {chat && <section className="plan-block">
        <h4>Model routing</h4>
        <p className="small-note">Pro and trials use {primary.name}. A smaller model saves compute but may lower quality. Both must fit in connected memory.</p>
        {available.length || modelId ? <>
          <label className="line-control">Lower-cost model<select disabled={!canAct} value={modelId} onChange={event => {
            const id = event.target.value;
            setModelId(id);
            if (id && !modelId) setStarterOnCompact(true);
            if (!id) { setStarterOnCompact(false); setFallback(false); }
          }}><option value="">Use primary only</option>
            {unavailable && <option value={modelId}>{models[modelId]?.name} · unavailable</option>}
            {available.map(m => <option key={m.id} value={m.id}>{m.name}</option>)}
          </select></label>
          {unavailable && <p className="small-note" role="status">{unavailable} Traffic stays on the primary.</p>}
          {modelId && <>
            <label className="plan-check"><input type="checkbox" checked={starterOnCompact} disabled={!canAct} onChange={event => setStarterOnCompact(event.target.checked)} /> Use this model for Starter</label>
            <label className="plan-check"><input type="checkbox" checked={fallback} disabled={!canAct} onChange={event => setFallback(event.target.checked)} /> Switch paid traffic to this model under load</label>
          </>}
        </> : <p className="small-note">Fallback unlocks with a second tested, released model that costs less per request and fits alongside {primary.name}.</p>}
        <h4>When paid demand exceeds capacity</h4>
        <label className="plan-check"><input type="checkbox" checked={protectPro} disabled={!canAct} onChange={event => setProtectPro(event.target.checked)} /> Serve contracts first, then Pro before Starter</label>
        <div className="offer-choice-row" role="group" aria-label="Reduce Starter requests">
          {([0, 25, 50] as const).map(n => <button type="button" key={n} disabled={!canAct} aria-pressed={n === throttle} onClick={() => setThrottle(n)}>{n ? 'Cut ' + n + '%' : 'No throttling'}</button>)}
        </div>
        <p className="small-note">Fallback runs first. Throttling cuts extras first. Missed included requests earn credits, increase cancellations and can lower trust.</p>
      </section>}
    </div>
    {invalid && <p role="status">Check the trial cap, Starter price, request limit and extra rate.</p>}
    <ActionControl game={game} canAct={canAct} onQueue={onQueue} payload={payload} label="Schedule signup settings" compact />
    {offer.status === 'active' && <OfferComparison game={game} offer={offer} canAct={canAct} onQueue={onQueue} draft={payload} />}
  </div>;
}
