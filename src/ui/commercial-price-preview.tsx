import type { ModelVersion } from '../contracts/types';
import { DEFAULT_FEATURES, SEGMENT_BY_ID } from '../content/wave2-market';
import { formatMoney } from '../core/math';
import { apiQuote, commercialPressure } from '../modules/commercial-pricing';
import { requestMeter } from '../modules/product-models';
import type { ProductDetails } from './offer-forms';

export function CommercialPricePreview({ kind, current, model, cents, limit }: {
  kind: 'developer-api' | 'business-docs'; current?: ProductDetails; model?: ModelVersion; cents: number | null; limit: number | null;
}) {
  if (cents === null || cents < 100 || cents > 100000 || limit === null || limit < 25 || limit > 5000) return null;
  const offer = current ?? (model && { model, features: DEFAULT_FEATURES, meter: requestMeter(model, DEFAULT_FEATURES) });
  if (!offer) return null;
  const api = kind === 'developer-api';
  const segment = api ? SEGMENT_BY_ID.developers : SEGMENT_BY_ID.business;
  const pressure = commercialPressure(cents, segment, offer);
  const raised = current && cents > current.contract.weeklyPriceCents;
  const requests = Math.min(limit, segment.exchanges);
  const previousRequests = current && Math.min(segment.exchanges, current.contract.allowance);
  const changed = current && (cents !== current.contract.weeklyPriceCents || limit !== current.contract.allowance);
  return <div aria-live="polite">
    {api && <p className="small-note">At {requests} completed requests per account, the estimated weekly bill is <strong>{formatMoney(apiQuote(cents, offer.meter, requests))}</strong>.
      {changed && previousRequests && <> Current bill at {previousRequests} requests is {formatMoney(apiQuote(current.contract.weeklyPriceCents, current.meter, previousRequests))}.</>}
      {requests < segment.exchanges && <> Buyers compare rates for 600 requests, which would cost {formatMoney(apiQuote(cents, offer.meter, segment.exchanges))}.</>}</p>}
    {(pressure > 0 || raised) && <p className="workload-warning">
      {pressure === 10000 ? 'No buyers at this rate. Existing public subscribers will leave before billing and new trials will stop.'
        : <>{raised && 'Subscribers can decline this increase before billing. '}{pressure > 0 && 'This rate will reduce conversions and renewals.'}</>}
      {!api && ' Signed private contracts keep their agreed rates.'}
    </p>}
  </div>;
}
