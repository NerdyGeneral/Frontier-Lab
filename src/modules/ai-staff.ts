import { CONTENT } from '../content/catalog';
import { INDUSTRY_SLOT_EFFECTS } from '../content/industry/industry-slots';
import { ROBOT_RULES } from '../content/industry/fabs';
import { ACCORD_RULES } from '../content/governance/factions-defense';
import { INTEL_RULES } from '../content/governance/intelligence';
import { AI_STAFF_RULES, REVIEW_RULES, SLOT_DEFINITIONS, SLOT_EFFECT_RULES, SLOT_IDS } from '../content/slots';
import type { SlotDefinition, SlotId } from '../content/slots';
import { isGovernanceSlot, isRetiredSlot } from '../contracts/fleet';
import { RESOURCE_SCALE as U } from '../contracts/types';
import type { GameContent, GameState, ModelVersion, StaffRole } from '../contracts/types';
import { formatMoney, mulDiv } from '../core/math';
import { isCapabilitySuite } from './evaluation-classification';
import { modelWorkBps } from './model-runtime';
import { slotCorruptionBps, slotDimensions, slotEligibility, slotFitBps, slotOutputBps, slotReviewFactorBps, slotSafetyBps, slotUnlockReason } from './slot-math';

const BPS = 10_000;
const percent = (bps: number) => `${(bps / 100).toLocaleString('en-US', { maximumFractionDigits: 1 })}%`;
const staffWeeks = (units: number) => (units / U).toLocaleString('en-US', { maximumFractionDigits: 2 });

/** What one CU-week of a slot model costs and produces, in the units a hire is measured in. */
export interface SlotUnitEconomics {
  fitBps: number;
  outputBps: number;
  /** Output (RESOURCE_SCALE units, e.g. staff-weeks) per CU-week of physical compute. */
  unitsPerCUw: number;
  computeCentsPerCUw: number;
  /** Oversight staff-weeks (RESOURCE_SCALE) per CU-week. */
  oversightStaffPerCUw: number;
  oversightCentsPerCUw: number;
  /** Compute plus oversight cost per whole unit of output (one staff-week for AI staff). */
  costPerUnitCents: number;
}

/**
 * The price of a slot's output at a given fit and safety: cloud rent for the compute, plus the
 * oversight role's pay for the review it needs at `oversightBps`. Mirrors slotFootprint.
 */
export function slotUnitEconomics(slot: SlotDefinition, fitBps: number, safetyBps: number, content: GameContent = CONTENT,
  servingWorkBps = BPS, oversightBps: number = AI_STAFF_RULES.comparisonOversightBps): SlotUnitEconomics {
  const outputBps = slotOutputBps(fitBps);
  const unitsPerCUw = mulDiv(mulDiv(slot.parityUnitsPerCUw, outputBps, BPS), BPS, servingWorkBps);
  const computeCentsPerCUw = content.opening.rentCentsPerCUWeek;
  const reviewPerCUw = mulDiv(REVIEW_RULES.baseReviewPerCUw, slotReviewFactorBps(safetyBps), BPS);
  const oversightStaffPerCUw = Math.max(1, mulDiv(reviewPerCUw, oversightBps, BPS, 'ceil'));
  const pay = content.staff.find(role => role.id === slot.oversightRole)?.weeklyCents ?? 0;
  const oversightCentsPerCUw = mulDiv(oversightStaffPerCUw, pay, U, 'ceil');
  const costPerUnitCents = unitsPerCUw ? mulDiv(computeCentsPerCUw + oversightCentsPerCUw, U, unitsPerCUw, 'ceil') : Number.MAX_SAFE_INTEGER;
  return { fitBps, outputBps, unitsPerCUw, computeCentsPerCUw, oversightStaffPerCUw, oversightCentsPerCUw, costPerUnitCents };
}

/** The latest held-out capability report of each model the company owns. */
function evaluatedModels(state: Readonly<GameState>, companyId: string): { model: ModelVersion; reportId: string }[] {
  const latest = new Map<string, { week: number; id: string }>();
  for (const report of Object.values(state.slices.models.reports)) {
    if (report.companyId !== companyId || !report.heldOut || report.week > state.week || !isCapabilitySuite(report.suiteId)) continue;
    const current = latest.get(report.modelId);
    if (!current || report.week > current.week || report.week === current.week && report.id > current.id) latest.set(report.modelId, { week: report.week, id: report.id });
  }
  return [...latest].flatMap(([modelId, report]) => {
    const model = state.slices.models.versions[modelId];
    return model?.companyId === companyId && !model.archived ? [{ model, reportId: report.id }] : [];
  }).sort((a, b) => a.model.id.localeCompare(b.model.id));
}

function modelFit(state: Readonly<GameState>, slot: SlotDefinition, model: ModelVersion) {
  const dimensions = slotDimensions(state, model);
  return { fitBps: slotFitBps(slot, dimensions, slotCorruptionBps(state, model.id, slot.id)), safetyBps: slotSafetyBps(dimensions) };
}

export interface HumanStaffOption {
  role: StaffRole; name: string; hireCents: number; weeklyCents: number; onboardingWeeks: number;
  /** Staff-weeks (RESOURCE_SCALE) of work per week. */
  outputPerWeek: number;
  costPerUnitCents: number;
}
export interface AiStaffModelOption extends SlotUnitEconomics {
  modelId: string; reportId: string; name: string; safetyBps: number;
  /** At the slot's default and maximum compute. */
  outputPerWeek: number; maxOutputPerWeek: number;
  computeCentsPerWeek: number; oversightCentsPerWeek: number;
  /** Why this exact model cannot be assigned yet, or null. */
  blocker: string | null;
}
export interface AiStaffOption {
  slotId: SlotId; name: string; defaultCU: number; maxCU: number;
  /** AI work on a job may reach this share of the human effort granted to it the same week. */
  capOfHumanBps: number;
  /** Setup still missing before any model can work (research, rollout), or empty. */
  missing: string[];
  assignedModelId: string | null;
  /** Cheapest per unit first. */
  models: AiStaffModelOption[];
}
export interface StaffingComparisonRow { role: StaffRole; human: HumanStaffOption; ai: AiStaffOption | null }

/**
 * One row per staff role for the Team screen: the human hire and, where a model can do the job,
 * the AI-staff option, both priced per staff-week of output so they compare in one table.
 */
export function getStaffingComparison(state: Readonly<GameState>, companyId = state.playerCompanyId, content: GameContent = CONTENT): StaffingComparisonRow[] {
  const models = evaluatedModels(state, companyId);
  return content.staff.map(role => {
    const human: HumanStaffOption = { role: role.id, name: role.name, hireCents: role.recruitmentCents, weeklyCents: role.weeklyCents,
      onboardingWeeks: role.onboardingWeeks, outputPerWeek: U, costPerUnitCents: role.weeklyCents };
    const slotId = (AI_STAFF_RULES.slots as Partial<Record<StaffRole, SlotId>>)[role.id];
    if (!slotId) return { role: role.id, human, ai: null };
    const slot = SLOT_DEFINITIONS[slotId], unlock = slotUnlockReason(state, companyId, slotId);
    const options = models.map(({ model, reportId }) => {
      const { fitBps, safetyBps } = modelFit(state, slot, model);
      const economics = slotUnitEconomics(slot, fitBps, safetyBps, content, modelWorkBps(model));
      const perWeek = (cu: number) => mulDiv(economics.unitsPerCUw, cu, U);
      return { ...economics, modelId: model.id, reportId, name: model.name, safetyBps,
        outputPerWeek: perWeek(slot.scale.defaultCU), maxOutputPerWeek: perWeek(slot.scale.maxCU),
        computeCentsPerWeek: mulDiv(economics.computeCentsPerCUw, slot.scale.defaultCU, U),
        oversightCentsPerWeek: mulDiv(economics.oversightCentsPerCUw, slot.scale.defaultCU, U),
        blocker: slotEligibility(state, companyId, slotId, model.id, reportId) };
    }).sort((a, b) => a.costPerUnitCents - b.costPerUnitCents || a.modelId.localeCompare(b.modelId));
    const missing = [...(unlock ? [unlock] : []), ...(!models.length ? ['Evaluate a model with a held-out capability report.'] : [])];
    return { role: role.id, human, ai: { slotId, name: slot.name, defaultCU: slot.scale.defaultCU, maxCU: slot.scale.maxCU, capOfHumanBps: slot.demandCapBps,
      missing, assignedModelId: state.slices.fleet.assignments[`${companyId}:${slotId}`]?.modelId ?? null, models: options } };
  });
}

/** A slot's effect in numbers at a fit, at its default compute. An empty slot has none. */
export function slotEffectAtFit(slotId: SlotId, fitBps: number): { magnitudeBps: number; text: string } {
  const slot = SLOT_DEFINITIONS[slotId], outputBps = slotOutputBps(fitBps), q = outputBps - BPS;
  const perWeek = (parity: number) => mulDiv(mulDiv(parity, outputBps, BPS), slot.scale.defaultCU, U);
  const signed = (bonus: number, penalty: number) => q >= 0 ? mulDiv(q, bonus, BPS) : -mulDiv(-q, penalty, BPS);
  switch (slotId) {
    case 'support-agent': {
      const accounts = perWeek(slot.parityUnitsPerCUw);
      return { magnitudeBps: SLOT_EFFECT_RULES.support.maxChurnReliefBps,
        text: `Supports ${accounts.toLocaleString('en-US')} paid accounts a week, cutting their ordinary churn by ${percent(SLOT_EFFECT_RULES.support.maxChurnReliefBps)}.` };
    }
    case 'service-monitor': {
      const strength = Math.min(SLOT_EFFECT_RULES.monitor.maxReductionBps, mulDiv(outputBps, SLOT_EFFECT_RULES.monitor.strengthPerOutputBps, BPS));
      return { magnitudeBps: strength, text: `Watches ${perWeek(slot.parityUnitsPerCUw).toLocaleString('en-US')} served exchanges a week, cutting incidents on them by ${percent(strength)}.` };
    }
    case 'chips.design-copilot': {
      const effect = signed(INDUSTRY_SLOT_EFFECTS['chips.design-copilot'].designWorkReductionBps, INDUSTRY_SLOT_EFFECTS['chips.design-copilot'].penaltyBps);
      return { magnitudeBps: effect, text: effect >= 0 ? `Cuts chip design compute and hardware staff work by ${percent(effect)}.` : `Adds ${percent(-effect)} to chip design work.` };
    }
    case 'fabs.yield-controller': {
      const effect = signed(INDUSTRY_SLOT_EFFECTS['fabs.yield-controller'].yieldBonusBps, INDUSTRY_SLOT_EFFECTS['fabs.yield-controller'].penaltyBps);
      return { magnitudeBps: effect, text: `${effect >= 0 ? 'Raises' : 'Lowers'} batch yield by ${(Math.abs(effect) / 100).toFixed(2)} percentage points at this fab.` };
    }
    case 'energy.grid-dispatcher': {
      const effect = signed(INDUSTRY_SLOT_EFFECTS['energy.grid-dispatcher'].trainingEnergyDiscountBps, INDUSTRY_SLOT_EFFECTS['energy.grid-dispatcher'].penaltyBps);
      return { magnitudeBps: effect, text: `${effect >= 0 ? 'Cuts' : 'Raises'} the training electricity bill by ${percent(Math.abs(effect))}.` };
    }
    case 'sites.capacity-planner': {
      const error = mulDiv(INDUSTRY_SLOT_EFFECTS['sites.capacity-planner'].spotForecastErrorAtZeroBps, BPS - Math.max(0, q), BPS);
      return { magnitudeBps: INDUSTRY_SLOT_EFFECTS['sites.capacity-planner'].spotForecastErrorAtZeroBps - error,
        text: `Takes over tenders, spot pricing and allocation (by planning score) and prices spot compute within ±${percent(error)} of demand.` };
    }
    case 'fabs.automation':
      return { magnitudeBps: ROBOT_RULES.baseBps, text: `Runs the fab's robot program: ${percent(ROBOT_RULES.baseBps)} to ${percent(ROBOT_RULES.capBps)} more fab work, set by the factory sandbox result.` };
    case 'world.policy-analyst': {
      const discount = Math.min(3000, Math.max(0, Math.floor((fitBps - 4000) / 2)));
      return { magnitudeBps: discount, text: `Cuts certification fees by ${percent(discount)} and produces ${(perWeek(slot.parityUnitsPerCUw * U) / U).toFixed(1)} civic points a week.` };
    }
    case 'world.defender': {
      const mitigation = Math.floor(mulDiv(slot.parityUnitsPerCUw, outputBps, BPS) * slot.scale.defaultCU / U);
      return { magnitudeBps: outputBps, text: `Mitigates ${mitigation} threat points a week at ${slot.scale.defaultCU / U} CU.` };
    }
    case 'world.envoy': {
      const gain = Math.floor(outputBps / ACCORD_RULES.standingDivisorBps);
      return { magnitudeBps: gain * 100, text: `Builds up to ${gain} faction standing a week through an open channel.` };
    }
    case 'market.intelligence-analyst': {
      const points = Math.floor(INTEL_RULES.basePointsPerWeek * outputBps / BPS);
      const band = Math.max(INTEL_RULES.minBandBps, Math.min(INTEL_RULES.maxBandBps, Math.floor((BPS - fitBps) / INTEL_RULES.bandDivisor)));
      return { magnitudeBps: points * 100, text: `Earns ${points} intelligence points a week (${INTEL_RULES.emptySlotPoints} without a model); reports are accurate to ±${percent(band)}.` };
    }
    default: {
      const units = perWeek(slot.parityUnitsPerCUw);
      return { magnitudeBps: outputBps, text: `Adds ${staffWeeks(units)} staff-weeks of ${slot.baselineRole} work a week.` };
    }
  }
}

export interface SlotValueStatement {
  slotId: SlotId; name: string;
  current: { modelId: string; fitBps: number; text: string } | null;
  emptyText: string;
  best: { modelId: string; fitBps: number; text: string } | null;
  /** The best available model's gain over the current one, in the effect's own bps. */
  bestGainBps: number;
  /** Compute and oversight cost per week at default compute with the best (or current) model. */
  upkeepCentsPerWeek: number;
  summary: string;
}

/** One line per non-staff slot: what it does now in numbers, against an empty slot and the best available model. */
export function getSlotValueStatements(state: Readonly<GameState>, companyId = state.playerCompanyId, content: GameContent = CONTENT): SlotValueStatement[] {
  const models = evaluatedModels(state, companyId), staff = new Set<SlotId>(Object.values(AI_STAFF_RULES.slots));
  return SLOT_IDS.filter(slotId => !isRetiredSlot(slotId) && !staff.has(slotId)).map(slotId => {
    const slot = SLOT_DEFINITIONS[slotId];
    const assignment = Object.values(state.slices.fleet.assignments).filter(row => row.companyId === companyId && row.slotId === slotId)
      .sort((a, b) => a.id.localeCompare(b.id))[0];
    const assigned = assignment ? state.slices.models.versions[assignment.modelId] : undefined;
    const current = assigned ? { modelId: assigned.id, ...modelFit(state, slot, assigned) } : null;
    const candidates = models.filter(({ model, reportId }) => !slotEligibility(state, companyId, slotId, model.id, reportId))
      .map(({ model }) => ({ modelId: model.id, ...modelFit(state, slot, model) }))
      .sort((a, b) => b.fitBps - a.fitBps || a.modelId.localeCompare(b.modelId));
    const best = candidates[0] ?? null;
    const describe = (row: { modelId: string; fitBps: number } | null) => row ? { modelId: row.modelId, fitBps: row.fitBps, text: slotEffectAtFit(slotId, row.fitBps).text } : null;
    const priced = best ?? current;
    const economics = priced ? slotUnitEconomics(slot, priced.fitBps, priced.safetyBps, content) : null;
    const upkeepCentsPerWeek = economics ? mulDiv(economics.computeCentsPerCUw + economics.oversightCentsPerCUw, slot.scale.defaultCU, U) : 0;
    const bestGainBps = best ? slotEffectAtFit(slotId, best.fitBps).magnitudeBps - (current ? slotEffectAtFit(slotId, current.fitBps).magnitudeBps : 0) : 0;
    const emptyText = slotId === 'market.intelligence-analyst' ? `Without a model, commercial staff earn ${INTEL_RULES.emptySlotPoints} intelligence point a week.`
      : slotId === 'world.defender' ? 'Without a model, research staff mitigate a smaller amount of threat.' : 'An empty slot has no effect.';
    const unlock = slotUnlockReason(state, companyId, slotId);
    const summary = unlock ? unlock
      : current ? `Now (fit ${current.fitBps / 100}): ${slotEffectAtFit(slotId, current.fitBps).text}${best && best.modelId !== current.modelId && bestGainBps > 0 ? ` Your best model (fit ${best.fitBps / 100}) would do better: ${slotEffectAtFit(slotId, best.fitBps).text}` : ''}`
        : best ? `Empty. Your best model (fit ${best.fitBps / 100}) would: ${slotEffectAtFit(slotId, best.fitBps).text} About ${formatMoney(upkeepCentsPerWeek)} a week in compute and oversight.`
          : `Empty. No evaluated model qualifies yet.${isGovernanceSlot(slotId) ? ' Governance slots need a paid audit.' : ''}`;
    return { slotId, name: slot.name, current: describe(current), emptyText, best: describe(best), bestGainBps, upkeepCentsPerWeek, summary };
  });
}
