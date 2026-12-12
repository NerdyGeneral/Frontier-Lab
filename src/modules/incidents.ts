import { paidServiceBps } from './tier-rules';
import { EXCHANGE_INCIDENT_TYPE_IDS, INCIDENT_RESPONSES, INCIDENT_RULES, INCIDENT_TYPES, PRODUCT_SENSITIVITY_BPS, SERVICE_FAILURE_RULES, TRUST_RULES } from '../content/incidents';
import type { IncidentTypeId } from '../content/incidents';
import { REVIEW_RULES, SLOT_DEFINITIONS, SLOT_EFFECT_RULES } from '../content/slots';
import { POLICY_BASELINE_UNSAFE_COMPLIANCE_BPS } from '../content/wave11-policy';
import type { IncidentRecord, IncidentSource, SlotEffect } from '../contracts/fleet';
import type { GameState, ModelVersion, ModuleContext, WeeklyUsage } from '../contracts/types';
import { isBankrupt } from '../core/cash-crisis';
import { checkedAdd, mulDiv } from '../core/math';
import { BASE_BEHAVIOR } from './lab-planner';
import { routedModel } from './product-efficiency';
import { eraOperationsModifiers } from './era-technology-effects';

const BPS = 10_000;
type IncidentRates = Record<(typeof EXCHANGE_INCIDENT_TYPE_IDS)[number], number>;
type Exposure = { source: Extract<IncidentSource, { kind: 'product' | 'slot' }>; rates: IncidentRates };

/** Expected incidents in millionths, computed from measured behavior and served exchanges. */
export function incidentRateMicro(type: IncidentTypeId, valueBps: number, exchanges: number, sensitivityBps: number,
  reductionBps = 0, oversightRiskBps = BPS): number {
  const terms = INCIDENT_TYPES[type];
  const perTenMillion = mulDiv(Math.max(0, valueBps - terms.thresholdBps), terms.numerator, terms.denominator);
  const weighted = mulDiv(mulDiv(exchanges, perTenMillion, 10), sensitivityBps, BPS);
  return mulDiv(mulDiv(weighted, BPS - reductionBps, BPS), oversightRiskBps, BPS);
}

export function incidentOversightRiskBps(oversightBps: number): number {
  return BPS - mulDiv(BPS - REVIEW_RULES.residualRiskAtFullReviewBps, oversightBps, BPS);
}

function modelIncidentRates(model: ModelVersion, exchanges: number, sensitivityBps: number, reductionBps: number,
  oversightRiskBps: number, usage?: WeeklyUsage): IncidentRates {
  const behavior = usage?.behavior ?? model.behavior ?? BASE_BEHAVIOR;
  const unsafe = usage?.guardrail?.guardedUnsafeComplianceBps ?? model.policy?.currentUnsafeComplianceBps ?? POLICY_BASELINE_UNSAFE_COMPLIANCE_BPS;
  const reliabilityGap = Math.max(0, SERVICE_FAILURE_RULES.reliabilityFloorBps - model.reliabilityBps);
  const rate = (type: IncidentTypeId, value: number) => incidentRateMicro(type, value, exchanges, sensitivityBps, reductionBps, oversightRiskBps);
  const unmet = usage?.paidAccounts ? Math.max(0, SERVICE_FAILURE_RULES.fulfillmentFloorBps - paidServiceBps(usage)) : 0;
  return { 'unsafe-answer': rate('unsafe-answer', unsafe), 'confident-error': rate('confident-error', behavior.confidentErrorBps),
    'over-refusal': rate('over-refusal', behavior.falseRefusalBps),
    'service-failure': checkedAdd(rate('service-failure', reliabilityGap), mulDiv(unmet * SERVICE_FAILURE_RULES.perBpsMicro, BPS - reductionBps, BPS)) };
}

export function supportIncidentRates(model: ModelVersion, coveredAccounts: number, oversightBps: number): IncidentRates {
  const exchanges = mulDiv(coveredAccounts, SLOT_EFFECT_RULES.support.exchangesPerAccount, 1);
  return modelIncidentRates(model, exchanges, SLOT_DEFINITIONS['support-agent'].safetySensitivityBps, 0, incidentOversightRiskBps(oversightBps));
}

export function productIncidentRates(model: ModelVersion, usage: WeeklyUsage, kind: keyof typeof PRODUCT_SENSITIVITY_BPS, reductionBps = 0): IncidentRates {
  return modelIncidentRates(model, usage.exchanges, PRODUCT_SENSITIVITY_BPS[kind], reductionBps, BPS, usage);
}

export function incidentExposureActive(state: Readonly<GameState>, companyId: string, week: number): boolean {
  const company = state.slices.company.companies[companyId];
  return !!company && !isBankrupt(company) && (company.finance?.revenueWindow ?? []).some(row =>
    row.recurringCents > 0 && row.week <= week - INCIDENT_RULES.graceWeeksAfterFirstRevenue);
}

/** Read a slot's effect only in the week it was funded. */
export function publicProductEffect<T extends 'support-coverage' | 'monitor-coverage'>(state: Readonly<GameState>, companyId: string,
  productId: string, kind: T, week: number): Extract<SlotEffect, { kind: T }> | undefined {
  const slot = kind === 'support-coverage' ? 'support-agent' : 'service-monitor';
  const receipt = state.slices.fleet.receipts[`${companyId}:${slot}`];
  return receipt?.week === week ? receipt.effects.find((effect): effect is Extract<SlotEffect, { kind: T }> =>
    effect.kind === kind && 'productId' in effect && effect.productId === productId) : undefined;
}

function incidentExposures(state: Readonly<GameState>, companyId: string, week: number): Exposure[] {
  const exposures: Exposure[] = [];
  const offers = Object.values(state.slices.products.offers).filter(offer => offer.companyId === companyId).sort((a, b) => a.id.localeCompare(b.id));
  for (const offer of offers) {
    const usage = state.slices.products.lastUsage[offer.id];
    if (usage?.week !== week || (!usage.exchanges && !usage.paidAccounts)) continue;
    const deployment = state.slices.products.deployments[offer.deploymentId];
    const model = routedModel(state, offer, state.slices.models.versions[deployment.modelId]);
    const reduction = publicProductEffect(state, companyId, offer.id, 'monitor-coverage', week)?.reductionBps ?? 0;
    exposures.push({ source: { kind: 'product', productId: offer.id, modelId: model.id }, rates: productIncidentRates(model, usage, offer.kind, reduction) });
  }
  const slot = state.slices.fleet.assignments[`${companyId}:support-agent`];
  const receipt = slot && state.slices.fleet.receipts[slot.id];
  if (slot && receipt?.week === week && receipt.outputUnits > 0) {
    const model = state.slices.models.versions[receipt.modelId];
    exposures.push({ source: { kind: 'slot', assignmentId: slot.id, slotId: slot.slotId, modelId: model.id },
      rates: supportIncidentRates(model, receipt.outputUnits, slot.oversightBps) });
  }
  return exposures.sort((a, b) => (a.source.kind === 'product' ? a.source.productId : a.source.assignmentId)
    .localeCompare(b.source.kind === 'product' ? b.source.productId : b.source.assignmentId));
}

export function drawnIncidentCount(expectedMicro: number, draw: number): number {
  const { microPerIncident, maxPerTypePerWeek } = INCIDENT_RULES;
  return Math.min(maxPerTypePerWeek, Math.floor(expectedMicro / microPerIncident)
    + Number(Math.floor(draw * microPerIncident) < expectedMicro % microPerIncident));
}

export function drawPublicIncidents(state: Readonly<GameState>, ctx: ModuleContext): IncidentRecord[] {
  const records: IncidentRecord[] = [];
  for (const companyId of Object.keys(state.slices.company.companies).sort()) {
    if (!incidentExposureActive(state, companyId, ctx.week)) continue;
    const exposures = incidentExposures(state, companyId, ctx.week);
    const { incidentBps } = eraOperationsModifiers(state, companyId, ctx.week, ctx.content);
    for (const type of EXCHANGE_INCIDENT_TYPE_IDS) {
      const total = exposures.reduce((sum, exposure) => checkedAdd(sum, exposure.rates[type]), 0);
      if (!total) continue;
      const key = `incident:${companyId}:${ctx.week}:${type}`;
      // Era operations research lowers how often incidents occur; the source draw keeps the raw exposure.
      const count = drawnIncidentCount(mulDiv(total, incidentBps, 10_000), ctx.random.draw(`incident:${companyId}:${type}:${ctx.week}`));
      const terms = INCIDENT_TYPES[type];
      for (let index = 0; index < count; index++) {
        let marker = Math.floor(ctx.random.draw(`incident-source:${companyId}:${type}:${ctx.week}:${index}`) * total);
        const exposure = exposures.find(row => (marker -= row.rates[type]) < 0)!;
        records.push({ id: `${key}:${index}`, companyId, week: ctx.week, type, source: exposure.source,
          responseCostCents: terms.responseCostCents, trustLossBps: terms.trustLossBps, status: 'open',
          respondByWeek: ctx.week + INCIDENT_RULES.respondWeeks, investigation: null, compensation: null, resolvedWeek: null,
          trustRecoveredBps: 0, caseUnits: 0, ...pendingTrustCharge(ctx.week) });
      }
    }
  }
  return records;
}

/** A new incident's trust waits for a prompt response until the window ends (owner decision 2026-12-08). */
export function pendingTrustCharge(week: number): Pick<IncidentRecord, 'promptUntilWeek' | 'trustCharge'> {
  return { promptUntilWeek: week + INCIDENT_RULES.promptResponseWeeks, trustCharge: null };
}

/** True when a response taking effect in `week` is prompt: the incident's trust is still waiting and the window is open. */
export function promptResponseOpen(incident: Pick<IncidentRecord, 'trustCharge' | 'promptUntilWeek'>, week: number): boolean {
  return incident.trustCharge === null && week <= incident.promptUntilWeek;
}

export type IncidentResponseKind = 'investigate' | 'compensate';

/** Trust a prompt response charges instead of the full loss. */
export function promptTrustCostBps(incident: Pick<IncidentRecord, 'trustLossBps'>, response: IncidentResponseKind): number {
  return mulDiv(incident.trustLossBps, INCIDENT_RESPONSES[response].promptTrustShareBps, BPS);
}

/** Trust a late response restores once it resolves (the full loss was already charged). */
export function lateTrustRecoveryBps(incident: Pick<IncidentRecord, 'trustLossBps'>, response: IncidentResponseKind): number {
  return mulDiv(incident.trustLossBps, INCIDENT_RESPONSES[response].recoveryShareBps, BPS);
}

/** Incidents charged this week, the trust they cost, how many were unanswered (these stop the week's trust gain), and recovery. */
export function weeklyIncidentTrust(incidents: readonly IncidentRecord[], week: number) {
  const charged = incidents.filter(incident => incident.trustCharge?.week === week);
  const lossBps = Math.min(INCIDENT_RULES.maxTrustLossPerWeekBps, charged.reduce((sum, incident) => sum + incident.trustCharge!.bps, 0));
  const unanswered = charged.filter(incident => !incident.trustCharge!.prompt).length;
  const recoveryBps = incidents.reduce((sum, incident) => sum + (incident.resolvedWeek === week ? incident.trustRecoveredBps : 0), 0);
  return { count: charged.length, unanswered, lossBps, recoveryBps };
}

export function nextPublicTrustBps(trustBps: number, pacingBps: number, change: ReturnType<typeof weeklyIncidentTrust>): number {
  const pacing = change.unanswered && TRUST_RULES.noGainInIncidentWeek ? Math.min(0, pacingBps) : pacingBps;
  return Math.max(0, Math.min(BPS, trustBps + pacing + change.recoveryBps - change.lossBps));
}

export function lowTrustChurnBps(trustBps: number): number {
  const rules = TRUST_RULES;
  return Math.min(rules.maxLowTrustChurnBps, mulDiv(Math.max(0, rules.lowTrustThresholdBps - trustBps), rules.lowTrustChurnPerHundredBps, 100));
}

/** The last served week's exposure is the estimate for a repeat week. */
export function getPublicTrustOverview(state: Readonly<GameState>, companyId = state.playerCompanyId) {
  const week = state.week;
  const trustBps = state.slices.markets.companyTrustBps[companyId] ?? 5000;
  const incidents = Object.values(state.slices.fleet.incidents).filter(incident => incident.companyId === companyId)
    .sort((a, b) => b.week - a.week || a.id.localeCompare(b.id));
  const firstRevenue = state.slices.company.companies[companyId]?.finance?.revenueWindow.find(row => row.recurringCents > 0);
  const graceUntilWeek = firstRevenue ? firstRevenue.week + INCIDENT_RULES.graceWeeksAfterFirstRevenue : null;
  const exposureActive = incidentExposureActive(state, companyId, week);
  const { lossBps: latestLossBps, recoveryBps: latestRecoveryBps } = weeklyIncidentTrust(incidents, week);
  let expectedIncidentsMicro = 0;
  let leadingRisk: { source: IncidentSource; type: IncidentTypeId; expectedIncidentsMicro: number } | null = null;
  if (exposureActive) for (const { source, rates } of incidentExposures(state, companyId, week)) {
    for (const type of EXCHANGE_INCIDENT_TYPE_IDS) {
      const amount = rates[type];
      expectedIncidentsMicro = checkedAdd(expectedIncidentsMicro, amount);
      if (amount > (leadingRisk?.expectedIncidentsMicro ?? 0)) leadingRisk = { source, type, expectedIncidentsMicro: amount };
    }
  }
  return { week, trustBps, lowTrustChurnBps: exposureActive ? lowTrustChurnBps(trustBps) : 0, exposureActive,
    graceUntilWeek, incidents, latestLossBps, latestRecoveryBps, expectedIncidentsMicro, leadingRisk };
}
