import { RESOURCE_SCALE as U } from '../contracts/types';
import { isIndustryResearch } from './research-eras';

type Fields = Record<string, unknown>;
const TRACKS = ['arch', 'learn', 'reason', 'memory', 'vision', 'verify', 'hardware', 'energy', 'auto', 'frontier', 'planet'];
const LANES = ['data', 'evaluation', 'models', 'agents', 'operations'];
const RELEASES = ['1.2', '1.3', '1.4', '1.5', '1.6', '1.7'];
const TIERS = ['H2', 'H3', 'H4', 'H5', 'H6', 'H7'];
const DOMAINS = ['conversation', 'documents', 'coding', 'tools', 'reasoning', 'longContext', 'multimodal'];
const MULTIPLIER_CAPS = { servingWorkBps: [3500, Infinity], residentMemoryBps: [4000, Infinity], computeEfficiencyBps: [0, 40_000],
  reliabilityFailureBps: [2500, Infinity], evidenceBps: [6000, Infinity], checkpointOverheadBps: [5000, Infinity], sessionMemoryBps: [4000, Infinity],
  researchStaffBps: [5000, Infinity], trialWorkBps: [5000, Infinity], trialNoiseBps: [5000, Infinity] } as const;
const DELTA_CAPS = { capacityBonusBps: 1500, verifiedDeltaBps: 3000, retentionDeltaBps: 3000, controlDeltaBps: 3000, reasoningCeilingDeltaBps: 3000 } as const;
const MULTIPLIERS: readonly string[] = [...Object.keys(MULTIPLIER_CAPS), 'fabricCrossRackBps', 'preparationStaffBps'];
const DELTAS: readonly string[] = [...Object.keys(DELTA_CAPS), 'purchaseQualityDeltaBps'];
const EFFECT_KEYS: Readonly<Record<string, readonly string[]>> = {
  'design-option': ['field', 'value', 'family'],
  'design-modifier': ['servingWorkBps', 'residentMemoryBps', 'computeEfficiencyBps', 'capacityBonusBps', 'reliabilityFailureBps', 'evidenceBps', 'checkpointOverheadBps', 'reasoningCeilingDeltaBps'],
  'system-metric': ['when', 'verifiedDeltaBps', 'retentionDeltaBps', 'sessionMemoryBps'],
  'report-bonus': ['controlDeltaBps', 'methodBonus'],
  data: ['catalogIds', 'purchaseQualityDeltaBps', 'purchaseQualityWhen', 'preparationStaffBps'],
  'research-throughput': ['researchStaffBps', 'trialWorkBps', 'trialNoiseBps'],
  'evaluation-suite': ['suiteId'],
  'hardware-tier': ['tier', 'fabricCrossRackBps'],
  'assistant-upgrade': ['maxBonusBps', 'minScienceBps', 'minControlBps'],
  'era-gate': ['opensEra'],
  inert: ['until', 'standaloneKey', 'text'],
};

const fields = (value: unknown): value is Fields => !!value && typeof value === 'object' && !Array.isArray(value);
const bounded = (value: unknown, min: number, max: number): value is number => typeof value === 'number' && Number.isSafeInteger(value) && value >= min && value <= max;
const member = (value: unknown, choices: readonly string[]): value is string => typeof value === 'string' && choices.includes(value);

function validEffect(effect: Fields): boolean {
  const kind = effect.kind;
  if (typeof kind !== 'string' || !Object.hasOwn(EFFECT_KEYS, kind)) return false;
  const entries = Object.entries(effect).filter(([key]) => key !== 'kind');
  if (!entries.length || entries.some(([key, value]) => !EFFECT_KEYS[kind].includes(key)
    || (MULTIPLIERS.includes(key) && !bounded(value, 5000, 15_000)) || (DELTAS.includes(key) && !bounded(value, 0, 1500)))) return false;
  switch (kind) {
    case 'design-option':
      return (effect.field === 'contextK' && effect.value === 2048)
        || (effect.field === 'stateSlots' && [1024, 4096].some(value => value === effect.value))
        || (effect.field === 'maxPasses' && [16, 32].some(value => value === effect.value))
        || (effect.field === 'familyMaxMillions' && effect.family === 'frontier' && effect.value === 1_024_000);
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
    case 'inert': return member(effect.until, RELEASES) && typeof effect.standaloneKey === 'string' && typeof effect.text === 'string';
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
  for (const [id, definition] of definitions) {
    const fail = (message: string) => errors.push(`research.${id}: ${message}`);
    const { era, track, lane, arrives, effects, evidence, trial, feeCents, staffWeeks, workCUw, consortiumEligible } = definition;
    if (era === undefined) {
      if (!isIndustryResearch(id) && bounded(feeCents, 1, Number.MAX_SAFE_INTEGER)) eraFees.set(1, [...(eraFees.get(1) ?? []), feeCents]);
      continue;
    }
    if (!bounded(era, 2, 7) || !member(track, TRACKS) || !member(lane, LANES) || !member(arrives, RELEASES)
      || typeof definition.standaloneId !== 'string' || !definition.standaloneId || typeof consortiumEligible !== 'boolean') {
      fail('technology era, track, lane, source, or release is invalid');
      continue;
    }
    if (definition.implemented !== (arrives === '1.2')) fail('the arrival release does not match research availability');
    if (bounded(feeCents, 50_000, 200_000_000)) eraFees.set(era, [...(eraFees.get(era) ?? []), feeCents]);
    else fail('technology fee is outside authored bounds');
    if (!bounded(staffWeeks, 1, 400) || !bounded(workCUw, U, 2000 * U)) fail('technology staff or compute is outside authored bounds');
    if ((prerequisites.get(id) ?? []).some(parent => Number(eraOf(parent)) > era)) fail('a prerequisite is in a later era');
    if (era >= 3 && !reaches(id, `frontier${era - 1}`)) fail('the prerequisite graph does not reach the gate that opens this era');
    if (!Array.isArray(effects) || effects.some(effect => !fields(effect) || !validEffect(effect))
      || (definition.implemented ? effects.length === 0 : effects.some(effect => fields(effect) && effect.kind !== 'inert'))) fail('technology effects are invalid for this release');
    else if (definition.implemented) for (const effect of effects) orderedEffects.push({ id, effect });
    if (evidence !== undefined && (!fields(evidence) || !validEvidence(evidence))) fail('technology report or hardware gate is invalid');
    if (trial !== undefined && (!fields(trial) || !member(trial.metric, DOMAINS) || !bounded(trial.thresholdBps, 3000, 9500)
      || !bounded(trial.baseFeeCents, 100, Number.MAX_SAFE_INTEGER) || !bounded(trial.baseWork, 1, Number.MAX_SAFE_INTEGER))) fail('technology trial terms are invalid');
    if (definition.implemented && consortiumEligible !== (trial === undefined && track !== 'planet')) fail('consortium eligibility must reflect trial and planetary research');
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
