'use client';

import { useState } from 'react';
import type { CommandPayload, ProductOffer } from '../contracts/types';
import { formatMoney } from '../core/math';
import { ActionControl } from './components';
import type { PanelProps } from './panels';

export function OfferAccessControls({ game, offer, canAct, onQueue }: Pick<PanelProps, 'game' | 'canAct' | 'onQueue'> & { offer: ProductOffer }) {
  const contract = game.slices.products.contracts[offer.contractId];
  const [mode, setMode] = useState(offer.trialLimit === undefined ? 'automatic' : offer.trialLimit ? 'capped' : 'closed');
  const [trialCount, setTrialCount] = useState(String(offer.trialLimit || 10));
  const [starter, setStarter] = useState(!!offer.starter);
  const [price, setPrice] = useState(String((offer.starter?.weeklyPriceCents ?? Math.max(100, Math.floor(contract.weeklyPriceCents * .4))) / 100));
  const [allowance, setAllowance] = useState(String(offer.starter?.allowance ?? Math.min(30, contract.allowance - 1)));
  const [invite, setInvite] = useState<'' | 'starter' | 'pro'>('');
  const trialLimit = mode === 'automatic' ? null : mode === 'closed' ? 0 : Number(trialCount);
  const tracked = game.slices.markets.cohorts.filter(cohort => cohort.productId === offer.id && cohort.starter).reduce((sum, cohort) => sum + cohort.count, 0);
  const invalid = mode === 'capped' && (!trialCount || !Number.isInteger(trialLimit) || trialLimit! < 1 || trialLimit! > 5000)
    || (starter && (!price || !allowance || !Number.isFinite(Number(price)) || !Number.isInteger(Number(allowance))));
  const payload: CommandPayload | null = invalid ? null : { kind: 'set_offer_access', productId: offer.id, trialLimit,
    starter: starter ? { weeklyPriceCents: Math.round(Number(price) * 100), allowance: Number(allowance) } : null,
    ...(invite === 'pro' || (starter && invite === 'starter') ? { invite } : {}) };
  return <details className="offer-more">
    <summary>Signups and rate limits</summary>
    <label className="line-control">New trials<select aria-label="New trials" value={mode} disabled={!canAct} onChange={event => setMode(event.target.value)}>
      <option value="automatic">Automatic</option><option value="capped">Cap new trials</option><option value="closed">Close signups</option>
    </select></label>
    {mode === 'capped' && <label className="line-control">New trials per week<input type="number" min={1} max={5000} value={trialCount} disabled={!canAct} onChange={event => setTrialCount(event.target.value)} /></label>}
    {offer.kind === 'basic-chat' && <>
      <label className="line-control"><input type="checkbox" checked={starter} disabled={!canAct} onChange={event => setStarter(event.target.checked)} /> Offer a lower-priced Starter plan</label>
      {starter && <>
        <p className="small-note">Pro is {formatMoney(contract.weeklyPriceCents)} and {contract.allowance} requests per account each week. Starter uses the same deployment with a smaller weekly request budget. Requests above the limit are turned away.</p>
        <label className="line-control">Starter price per week ($)<input type="number" min={1} step={.01} value={price} disabled={!canAct} onChange={event => setPrice(event.target.value)} /></label>
        <label className="line-control">Starter requests per week<input type="number" min={10} max={49} value={allowance} disabled={!canAct} onChange={event => setAllowance(event.target.value)} /></label>

      </>}
      {(starter || tracked > 0) && <label className="line-control">Offer a plan switch<select aria-label="Offer a plan switch" value={starter || invite !== 'starter' ? invite : ''} disabled={!canAct} onChange={event => setInvite(event.target.value as typeof invite)}>
        <option value="">No invitation</option>{starter && <option value="starter">Invite casual customers to Starter</option>}{tracked > 0 && <option value="pro">Invite Starter customers to Pro</option>}
      </select></label>}
      {tracked > 0 && <p className="small-note">{tracked} Starter subscribers keep their signed prices and limits when you edit or close the plan.</p>}
    </>}
    <ActionControl game={game} canAct={canAct} onQueue={onQueue} payload={payload} label="Schedule signup settings" compact />
  </details>;
}
