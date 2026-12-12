import type { ModelVersion, ProductFeatures, SegmentDefinition } from '../contracts/types';
import { mulDiv } from '../core/math';
import { type requestMeter, taskScore } from './product-models';

export function tokenRates(referenceCents: number) {
  return { inputPrice: mulDiv(referenceCents, 5, 3), outputPrice: mulDiv(referenceCents, 25, 3) };
}

export function meteredBill(inputTokens: number, outputTokens: number, internalTokens: number, inputPrice: number, outputPrice: number, carry = 0) {
  const numerator = BigInt(inputTokens) * BigInt(inputPrice) + BigInt(outputTokens + internalTokens) * BigInt(outputPrice) + BigInt(carry);
  return { cents: Number(numerator / BigInt(1_000_000)), remainder: Number(numerator % BigInt(1_000_000)) };
}

export function apiQuote(referenceCents: number, meter: ReturnType<typeof requestMeter>, requests: number) {
  const { inputPrice, outputPrice } = tokenRates(referenceCents);
  return meteredBill(requests * meter.inputTokens, requests * meter.outputTokens, requests * meter.internalTokens, inputPrice, outputPrice).cents;
}

interface PublicOffer {
  model: ModelVersion;
  meter: ReturnType<typeof requestMeter>;
  features: ProductFeatures;
  documentBonusBps?: number;
}

/** Public subscriptions only. Buyers compare the same workload across APIs,
 * even when the weekly request cap is smaller. A useful feature mix can
 * justify up to twice the ordinary token spend for that workload. */
export function commercialPressure(price: number, segment: SegmentDefinition, offer: PublicOffer) {
  if (segment.market === 'consumer' || price <= segment.referencePriceCents) return 0;
  const api = segment.market === 'developer';
  const quality = Math.max(0, taskScore(offer.model, segment, offer.features, offer.documentBonusBps)
    - (api ? segment.minCodingBps : segment.minDocumentsBps));
  const reliability = Math.max(0, offer.model.reliabilityBps - segment.minReliabilityBps);
  const budget = mulDiv(segment.referencePriceCents, 10000 + Math.min(4000, quality + reliability), 10000);
  const rate = api ? Math.max(price, Math.ceil(apiQuote(price, offer.meter, segment.exchanges) / 2)) : price;
  // Price resistance starts at 140% of the quality-adjusted budget.
  // At 225% even the least price-sensitive buyers walk away.
  return Math.min(10000, mulDiv(Math.max(0, mulDiv(rate, 10000, budget) - 14000), 10000, 8500));
}
