import { RESOURCE_SCALE as U } from '../contracts/types';
import { AI_SYSTEM_PASS_OPTIONS, AI_SYSTEM_SLOT_OPTIONS } from './ai-systems';
import { ERA_DESIGN_COMPUTE_EFFICIENCY_MAX_BPS, ERA_DESIGN_DELTA_LIMITS, ERA_DESIGN_MULTIPLIER_MINIMUMS, ERA_FRONTIER_MAX_MILLIONS } from './era-design';
import { ERA_MIN_RESEARCH_FACTOR_BPS, HARDWARE_TIER_RULES } from './research-era-rules';
import { ERA_OPERATIONS_LIMITS } from './era-operations';
import { CAPSTONE_TECHNOLOGY_ID, ERA_GATE_IDS, isIndustryResearch } from './research-eras';

type Fields = Record<string, unknown>;
const TRACKS = ['arch', 'learn', 'reason', 'memory', 'vision', 'verify', 'hardware', 'energy', 'auto', 'frontier', 'planet'];
const LANES = ['data', 'evaluation', 'models', 'agents', 'operations'];
const TIERS = HARDWARE_TIER_RULES.map(rule => rule.tier) as string[];
const DOMAINS = ['conversation', 'documents', 'coding', 'tools', 'reasoning', 'longContext', 'multimodal'];
const FAMILY_MAXIMUMS = [1_024_000, 4_096_000, 16_384_000, 65_536_000, ERA_FRONTIER_MAX_MILLIONS];
/** [stacked minimum, stacked maximum]. Every stacked product of a key must stay inside these bounds, so each technology changes something. */
const MULTIPLIER_CAPS: Readonly<Record<string, readonly [number, number]>> = {
  ...Object.fromEntries(Object.entries(ERA_DESIGN_MULTIPLIER_MINIMUMS).map(([key, min]) => [key, [min, 10_000]])),
  computeEfficiencyBps: [10_000, ERA_DESIGN_COMPUTE_EFFICIENCY_MAX_BPS],
  researchStaffBps: [ERA_MIN_RESEARCH_FACTOR_BPS, 10_000], trialWorkBps: [ERA_MIN_RESEARCH_FACTOR_BPS, 10_000], trialNoiseBps: [ERA_MIN_RESEARCH_FACTOR_BPS, 10_000],
  preparationStaffBps: [2000, 10_000],
  ...Object.fromEntries(Object.entries(ERA_OPERATIONS_LIMITS.multipliers).map(([key, bounds]) => [key, bounds])),
};
const DELTA_CAPS: Readonly<Record<string, number>> = { ...ERA_DESIGN_DELTA_LIMITS, ...ERA_OPERATIONS_LIMITS.deltas };
/** One technology's own multiplier stays within these bounds. */
const SINGLE_MULTIPLIER = { computeEfficiencyBps: [10_000, 25_000], scaleCostBps: [4000, 10_000], sitePowerBps: [10_000, 15_000],
  siteCoolingBps: [10_000, 15_000], fabWorkBps: [10_000, 15_000] } as const;
const MULTIPLIERS: readonly string[] = [...Object.keys(MULTIPLIER_CAPS), 'fabricCrossRackBps'];
const DELTAS: readonly string[] = [...Object.keys(DELTA_CAPS), 'purchaseQualityDeltaBps'];
const EFFECT_KEYS: Readonly<Record<string, readonly string[]>> = {
  'design-option': ['field', 'value', 'family'],
  'design-modifier': ['servingWorkBps', 'residentMemoryBps', 'computeEfficiencyBps', 'capacityBonusBps', 'reliabilityFailureBps', 'evidenceBps',
    'checkpointOverheadBps', 'reasoningCeilingDeltaBps', 'scaleCostBps'],
  'system-metric': ['when', 'verifiedDeltaBps', 'retentionDeltaBps', 'sessionMemoryBps'],
  'report-bonus': ['controlDeltaBps', 'methodBonus'],
  data: ['catalogIds', 'purchaseQualityDeltaBps', 'purchaseQualityWhen', 'preparationStaffBps'],
  'research-throughput': ['researchStaffBps', 'trialWorkBps', 'trialNoiseBps'],
  'evaluation-suite': ['suiteId'],
  'hardware-tier': ['tier', 'fabricCrossRackBps'],
  'assistant-upgrade': ['maxBonusBps', 'minScienceBps', 'minControlBps'],
  'era-gate': ['opensEra'],
  operations: [...Object.keys(ERA_OPERATIONS_LIMITS.multipliers), ...Object.keys(ERA_OPERATIONS_LIMITS.deltas)],
  'pool-link': [],
  capstone: [],
};

const fields = (value: unknown): value is Fields => !!value && typeof value === 'object' && !Array.isArray(value);
const bounded = (value: unknown, min: number, max: number): value is number => typeof value === 'number' && Number.isSafeInteger(value) && value >= min && value <= max;
const member = (value: unknown, choices: readonly string[]): value is string => typeof value === 'string' && choices.includes(value);

function validMultiplier(key: string, value: unknown): boolean {
  const [min, max] = (SINGLE_MULTIPLIER as Record<string, readonly [number, number]>)[key] ?? [5000, 10_000];
  return bounded(value, min, max) && value !== 10_000;
}

function validEffect(effect: Fields): boolean {
  const kind = effect.kind;
  if (typeof kind !== 'string' || !Object.hasOwn(EFFECT_KEYS, kind)) return false;
  const entries = Object.entries(effect).filter(([key]) => key !== 'kind');
  if ((kind !== 'capstone' && kind !== 'pool-link' && !entries.length) || entries.some(([key, value]) => !EFFECT_KEYS[kind].includes(key)
    || (MULTIPLIERS.includes(key) && key !== 'fabricCrossRackBps' && !validMultiplier(key, value))
    || (DELTAS.includes(key) && !bounded(value, 1, 1500)))) return false;
  switch (kind) {
    case 'design-option':
      return (effect.field === 'contextK' && effect.value === 2048)
        || (effect.field === 'stateSlots' && AI_SYSTEM_SLOT_OPTIONS.some(option => option.researchId && option.value === effect.value))
        || (effect.field === 'maxPasses' && AI_SYSTEM_PASS_OPTIONS.some(option => option.researchId && option.value === effect.value))
        || (effect.field === 'familyMaxMillions' && effect.family === 'frontier' && FAMILY_MAXIMUMS.includes(effect.value as number));
    case 'system-metric': return member(effect.when, ['adaptive', 'stateful']) && entries.length > 1;
    case 'report-bonus': return effect.methodBonus === undefined || (fields(effect.methodBonus)
      && bounded(effect.methodBonus.bps, 0, 1500) && member(effect.methodBonus.when, ['adaptation-mode', 'reinforce-stage']));
    case 'data': return (effect.catalogIds === undefined || (Array.isArray(effect.catalogIds) && effect.catalogIds.length > 0
      && effect.catalogIds.every(id => typeof id === 'string' && id.length > 0)))
      && ((effect.purchaseQualityDeltaBps !== undefined) === (effect.purchaseQualityWhen === 'multimodal-coverage-5000'));
    case 'evaluation-suite': return effect.suiteId === 'frontier-capability-1';
    case 'hardware-tier': return member(effect.tier, TIERS);
    case 'assistant-upgrade': return bounded(effect.maxBonusBps, 2000, 10_000) && bounded(effect.minScienceBps, 0, 9900) && bounded(effect.minControlBps, 0, 9900);
    case 'era-gate': return bounded(effect.opensEra, 3, 7);
    default: return true;
  }
}

function validEvidence(evidence: Fields): boolean {
  const { report, hardwareTier } = evidence;
  return (hardwareTier === undefined || member(hardwareTier, TIERS))
    && (report === undefined || (fields(report) && report.suiteId === 'frontier-capability-1' && typeof report.qualified === 'boolean'
      && bounded(report.minAverageBps, report.qualified ? 7200 : 0, 9900) && (report.eraSized === null || bounded(report.eraSized, 1, 7))));
}

export function validateResearchEraContent(definitions: ReadonlyMap<string, Fields>, prerequisites: ReadonlyMap<string, readonly string[]>): string[] {
  const errors: string[] = [], eraFees = new Map<number, number[]>(), orderedEffects: { id: string; effect: Fields }[] = [];
  const eraOf = (id: string) => definitions.get(id)?.era ?? 1;
  const reaches = (id: string, target: string, visited = new Set<string>()): boolean => {
    if (visited.has(id)) return false;
    visited.add(id);
    return (prerequisites.get(id) ?? []).some(parent => parent === target || reaches(parent, target, visited));
  };
  const gates = new Map<number, string>(), capstones: string[] = [];
  for (const [id, definition] of definitions) {
    const fail = (message: string) => errors.push(`research.${id}: ${message}`);
    const { era, track, lane, effects, evidence, trial, feeCents, staffWeeks, workCUw, consortiumEligible } = definition;
    if (era === undefined) {
      if (!isIndustryResearch(id) && bounded(feeCents, 1, Number.MAX_SAFE_INTEGER)) eraFees.set(1, [...(eraFees.get(1) ?? []), feeCents]);
      continue;
    }
    if (!bounded(era, 2, 7) || !member(track, TRACKS) || !member(lane, LANES)
      || typeof definition.standaloneId !== 'string' || !definition.standaloneId || typeof consortiumEligible !== 'boolean') {
      fail('technology era, track, lane or source is invalid');
      continue;
    }
    if (definition.implemented !== true) fail('every technology must be researchable');
    if (bounded(feeCents, 50_000, 2_000_000_000)) eraFees.set(era, [...(eraFees.get(era) ?? []), feeCents]);
    else fail('technology fee is outside authored bounds');
    if (!bounded(staffWeeks, 1, 400) || !bounded(workCUw, U, 2000 * U)) fail('technology staff or compute is outside authored bounds');
    if ((prerequisites.get(id) ?? []).some(parent => Number(eraOf(parent)) > era)) fail('a prerequisite is in a later era');
    if (era >= 3 && !reaches(id, `frontier${era - 1}`)) fail('the prerequisite graph does not reach the gate that opens this era');
    if (!Array.isArray(effects) || effects.length === 0 || effects.some(effect => !fields(effect) || !validEffect(effect))) fail('technology effects are invalid');
    else for (const effect of effects) {
      orderedEffects.push({ id, effect });
      if (effect.kind === 'era-gate') gates.set(effect.opensEra as number, id);
      if (effect.kind === 'capstone') capstones.push(id);
    }
    if (evidence !== undefined && (!fields(evidence) || !validEvidence(evidence))) fail('technology report or hardware gate is invalid');
    if (trial !== undefined && (!fields(trial) || !member(trial.metric, DOMAINS) || !bounded(trial.thresholdBps, 3000, 9500)
      || !bounded(trial.baseFeeCents, 100, Number.MAX_SAFE_INTEGER) || !bounded(trial.baseWork, 1, Number.MAX_SAFE_INTEGER))) fail('technology trial terms are invalid');
    if (consortiumEligible !== (trial === undefined && track !== 'planet')) fail('consortium eligibility must reflect trial and planetary research');
  }
  // Each gate opens the next era, needs the previous gate and its own era's tier; the capstone ends the tree.
  if (definitions.size > 0 && [...definitions.values()].some(definition => definition.era !== undefined)) {
    ERA_GATE_IDS.forEach((gateId, index) => {
      const era = index + 3;
      if (gates.get(era) !== gateId) errors.push(`research.${gateId}: must be the only technology that opens era ${era}`);
      if (index > 0 && !reaches(gateId, ERA_GATE_IDS[index - 1])) errors.push(`research.${gateId}: does not require the previous era gate`);
    });
    if (capstones.length !== 1 || capstones[0] !== CAPSTONE_TECHNOLOGY_ID || !reaches(CAPSTONE_TECHNOLOGY_ID, ERA_GATE_IDS.at(-1)!))
      errors.push(`research.${CAPSTONE_TECHNOLOGY_ID}: the tree must end in exactly one capstone after the last era gate`);
    for (const [id, list] of prerequisites) if (list.includes(CAPSTONE_TECHNOLOGY_ID)) errors.push(`research.${id}: nothing may follow the capstone`);
  }
  const average = (list: number[]) => list.reduce((sum, fee) => sum + fee, 0) / list.length;
  for (const [era, fees] of eraFees) {
    const previous = eraFees.get(era - 1);
    if (previous && average(fees) < average(previous)) errors.push(`research.era${era}: the average fee is lower than the preceding era`);
  }
  orderedEffects.sort((a, b) => a.id.localeCompare(b.id, 'en', { numeric: true }));
  for (const [key, [min, max]] of Object.entries(MULTIPLIER_CAPS)) {
    const total = orderedEffects.reduce((factor, { effect }) => Math.floor(factor * (Number(effect[key] ?? 10_000)) / 10_000), 10_000);
    if (total < min || total > max) errors.push(`research.effects.${key}: stacked technology effects exceed the cap`);
  }
  for (const [key, max] of Object.entries(DELTA_CAPS)) {
    const total = orderedEffects.reduce((sum, { effect }) => sum + Number(effect[key] ?? 0), 0);
    if (total > max) errors.push(`research.effects.${key}: stacked technology effects exceed the cap`);
  }
  return errors;
}
