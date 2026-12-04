import { CONSORTIUMS } from '../content/governance/tenders-consortiums';
import { DEFENDER_RULES } from '../content/governance/containment';
import { FACTION_IDS } from '../content/governance/factions-defense';
import { INTEL_TOPICS } from '../content/governance/intelligence';
import { JURISDICTION_IDS } from '../content/governance/jurisdictions';
import type { WorldCommandPayload } from '../contracts/world';

const isId = (value: unknown): value is string => typeof value === 'string' && !!value.trim() && value.length <= 160
  && !['__proto__', 'constructor', 'prototype'].includes(value);

export function assertWorldCommandShape(payload: WorldCommandPayload): void {
  const has = (...fields: string[]) => Object.keys(payload).sort().join() === ['kind', ...fields].sort().join();
  let valid: boolean;
  switch (payload.kind) {
    case 'certify_model': case 'claim_government_grant':
      valid = has('jurisdictionId', 'modelId') && JURISDICTION_IDS.includes(payload.jurisdictionId) && isId(payload.modelId); break;
    case 'bid_tender':
      valid = has('tenderId', 'modelId', 'priceBps') && isId(payload.tenderId) && isId(payload.modelId)
        && Number.isSafeInteger(payload.priceBps) && payload.priceBps >= 7000 && payload.priceBps <= 10000 && payload.priceBps % 100 === 0; break;
    case 'cancel_tender_bid': valid = has('tenderId') && isId(payload.tenderId); break;
    case 'set_tender_programme_paused': valid = has('tenderId', 'paused') && isId(payload.tenderId) && typeof payload.paused === 'boolean'; break;
    case 'join_consortium': valid = has('consortiumId', 'modelId') && Object.hasOwn(CONSORTIUMS, payload.consortiumId) && isId(payload.modelId); break;
    case 'set_defender_limit': valid = has('limitCU') && Number.isSafeInteger(payload.limitCU)
      && payload.limitCU >= DEFENDER_RULES.minLimitCU && payload.limitCU <= DEFENDER_RULES.maxLimitCU; break;
    case 'restore_model_integrity': valid = has('modelId') && isId(payload.modelId); break;
    case 'open_faction_channel': case 'cancel_faction_channel': case 'propose_faction_accord': case 'cancel_faction_accord':
      valid = has('factionId') && FACTION_IDS.includes(payload.factionId); break;
    case 'fund_defense_partnership': valid = has('partnerCompanyId') && isId(payload.partnerCompanyId); break;
    case 'commission_intelligence_report':
      valid = isId(payload.targetCompanyId) && Object.hasOwn(INTEL_TOPICS, payload.topic) && (payload.topic === 'tender'
        ? has('targetCompanyId', 'topic', 'tenderId') && isId(payload.tenderId) : has('targetCompanyId', 'topic')); break;
  }
  if (!valid) throw new Error('Choose valid options for this Governance order.');
}
