import { RESOURCE_SCALE as U } from '../contracts/types';
import type { GameContent, GameState, ModelVersion, TrainingRun } from '../contracts/types';
import type { DesignDomain, ModelDesignSpec } from '../contracts/model-design';
import type { CapabilityScores } from '../contracts/wave2-lab';
import { CONTENT } from '../content/catalog';
import { DEFAULT_MODEL_CUSTOMIZATION } from '../content/model-customization';
import { TRAINING_PROFILES } from '../content/wave2-lab';
import { mulDiv } from '../core/math';
import { buildTrainingPlan, DOMAINS, expectedTrainingOutcome, type TrainingOptions } from './lab-planner';
import { DESIGN_DOMAINS, getAISystemForecastModel, getModelDesignForecast } from './model-design';
import { getAISystemMetrics } from './ai-systems';
import { getComputePools } from './compute-pools';

/**
 * Read-only explanations of a training plan. Every number here comes from the same
 * planner and outcome functions the engine uses when it saves checkpoints and the
 * finished model, so a readout never disagrees with the result it describes.
 */

export type SkillScores = Partial<Record<DesignDomain, number>>;
const CORE = DOMAINS as readonly DesignDomain[];
const ADVANCED: readonly DesignDomain[] = ['reasoning', 'longContext', 'multimodal'];

interface PreviewRuns { low: TrainingRun; high: TrainingRun; requiredWork: number; trainedDomains: DesignDomain[] }

/** The same hypothetical run that `getTrainingPreview` scores, with the profile's
 * lowest and highest outcome instead of the hidden saved draw. */
function previewRuns(state: Readonly<GameState>, companyId: string, options: TrainingOptions, content: GameContent): PreviewRuns {
  const planned = buildTrainingPlan(state, companyId, options, content, true), plan = planned.plan;
  const run: TrainingRun = { id: 'preview', companyId, baseModelId: options.baseModelId, packetId: options.packetId, outputModelId: 'preview-model', recipeId: planned.recipe.id, startedWeek: state.week,
    requiredWork: planned.requiredWork, completedWork: 0, physicalWork: 0, requiredMemory: planned.requiredMemory, status: 'running', checkpointWork: 0, checkpointModelId: null,
    anchorScores: planned.anchorScores, anchorReliabilityBps: planned.anchorReliabilityBps, evidence: planned.evidence, lastProgress: 0, lastBottleneck: '', plan };
  const variance = options.profile && ['adaptation', 'foundation'].includes(plan.kind) ? TRAINING_PROFILES[plan.profile].varianceBps : 0;
  const low = structuredClone(run), high = structuredClone(run);
  for (const domain of DOMAINS) { low.plan!.savedAdjustments[domain] = -variance; high.plan!.savedAdjustments[domain] = variance; }
  return { low, high, requiredWork: planned.requiredWork, trainedDomains: plan.advanced ? [...CORE, ...ADVANCED] : [...CORE] };
}

function scoresAt(run: TrainingRun, work: number, content: GameContent): { skills: SkillScores; reliabilityBps: number } {
  const outcome = expectedTrainingOutcome(run, work, content);
  return { skills: { ...outcome.capabilityBps, ...(outcome.advancedCapabilities ?? {}) }, reliabilityBps: outcome.reliabilityBps };
}

export interface TrainingCurvePoint {
  /** Share of the required training work, 0 to 10000. */
  atBps: number;
  work: number;
  /** A saved model version is created at this point. */
  checkpoint: boolean;
  minimum: SkillScores; maximum: SkillScores;
  reliability: { minimum: number; maximum: number };
}
export interface TrainingCurve { domains: DesignDomain[]; requiredWork: number; points: TrainingCurvePoint[] }

/** Skills as the run progresses: the score a checkpoint saved at each share of the
 * work would carry. Saved checkpoints are marked; the last point is the finished model. */
export function getTrainingCurve(state: Readonly<GameState>, companyId: string, options: TrainingOptions, content: GameContent = CONTENT, steps = 10): TrainingCurve {
  const runs = previewRuns(state, companyId, options, content);
  const checkpoints = new Set((runs.low.plan?.checkpoints ?? [{ atBps: 5000 }, { atBps: 10000 }]).map(point => point.atBps));
  const marks = new Set<number>([0, ...Array.from({ length: steps }, (_, index) => Math.round((index + 1) * 10000 / steps)), ...checkpoints]);
  const points = [...marks].sort((a, b) => a - b).map(atBps => {
    // The engine saves a checkpoint once the rounded-up share of work is complete.
    const work = atBps === 10000 ? runs.requiredWork : mulDiv(runs.requiredWork, atBps, 10000, 'ceil');
    const low = scoresAt(runs.low, work, content), high = scoresAt(runs.high, work, content);
    return { atBps, work, checkpoint: checkpoints.has(atBps), minimum: low.skills, maximum: high.skills,
      reliability: { minimum: low.reliabilityBps, maximum: high.reliabilityBps } };
  });
  return { domains: runs.trainedDomains, requiredWork: runs.requiredWork, points };
}

export type SkillLimit = 'not-trained' | 'coverage' | 'quality' | 'ceiling' | 'target';
export interface SkillLimitRow {
  domain: DesignDomain;
  startBps: number; expectedBps: number;
  /** With every required example available at the selected data's quality. */
  fullCoverageBps: number;
  /** With every required example available at perfect quality. */
  completeDataBps: number;
  targetBps: number; ceilingBps: number;
  coverageBps: number; qualityBps: number;
  relevantUnits: number; requiredUnits: number;
  trained: boolean; limit: SkillLimit;
}

/** For each skill: what the selected data earns, what complete data would earn, and
 * the largest remaining limit. Uses the engine's own outcome with only the evidence
 * changed, so "complete data" is exactly what the planner would award. */
export function getSkillLimits(state: Readonly<GameState>, companyId: string, options: TrainingOptions, content: GameContent = CONTENT): SkillLimitRow[] {
  const { low, requiredWork, trainedDomains } = previewRuns(state, companyId, options, content);
  const plan = low.plan!;
  const withEvidence = (perfectQuality: boolean) => {
    const run = structuredClone(low), next = run.plan!;
    for (const domain of DOMAINS) {
      next.corpus.relevantUnits[domain] = Math.max(next.corpus.relevantUnits[domain], next.requiredEvidence);
      if (perfectQuality) next.corpus.qualityBps[domain] = 10000;
    }
    if (next.advanced) for (const domain of ADVANCED as ('reasoning' | 'longContext' | 'multimodal')[]) {
      next.advanced.corpus.relevantUnits[domain] = Math.max(next.advanced.corpus.relevantUnits[domain], next.advanced.requiredEvidence);
      if (perfectQuality) next.advanced.corpus.qualityBps[domain] = 10000;
    }
    return scoresAt(run, requiredWork, content).skills;
  };
  const expected = scoresAt(low, requiredWork, content).skills, start = scoresAt(low, 0, content).skills;
  const fullCoverage = withEvidence(false), complete = withEvidence(true);
  const mix = options.modelDesign?.dataMix;
  return trainedDomains.map(domain => {
    const core = (CORE as readonly string[]).includes(domain), key = domain as keyof CapabilityScores, advancedKey = domain as 'reasoning' | 'longContext' | 'multimodal';
    const relevant = core ? plan.corpus.relevantUnits[key] : plan.advanced!.corpus.relevantUnits[advancedKey];
    const required = core ? plan.requiredEvidence : plan.advanced!.requiredEvidence;
    const qualityBps = core ? plan.corpus.qualityBps[key] : plan.advanced!.corpus.qualityBps[advancedKey];
    const targetBps = core ? Math.max(0, Math.min(10000, plan.targets[key] + plan.savedAdjustments[key])) : plan.advanced!.targets[advancedKey];
    const ceilingBps = core ? plan.ceilings[key] : plan.advanced!.ceilings[advancedKey];
    const startBps = start[domain] ?? 0, expectedBps = expected[domain] ?? 0;
    const trained = mix ? mix[domain] > 0 : targetBps !== startBps;
    // The largest of three gaps names the limit: examples still missing, data quality,
    // and the room between the plan's target and the design ceiling. With no matching
    // examples the quality is unknown, so missing examples come first.
    const coverageGap = (fullCoverage[domain] ?? 0) - expectedBps, qualityGap = (complete[domain] ?? 0) - (fullCoverage[domain] ?? 0);
    const targetGap = Math.max(0, ceilingBps - (complete[domain] ?? 0));
    const limit: SkillLimit = !trained ? 'not-trained'
      : relevant === 0 || (coverageGap > 0 && coverageGap >= qualityGap && coverageGap >= targetGap) ? 'coverage'
        : qualityGap > 0 && qualityGap >= targetGap ? 'quality'
          : targetGap > 0 ? 'target' : 'ceiling';
    return { domain, startBps, expectedBps, fullCoverageBps: fullCoverage[domain] ?? 0, completeDataBps: complete[domain] ?? 0, targetBps, ceilingBps,
      coverageBps: Math.min(10000, mulDiv(relevant, 10000, required)), qualityBps, relevantUnits: relevant, requiredUnits: required, trained, limit };
  });
}

export interface DatasetContribution { packetId: string; name: string; readyUnits: number; qualityBps: number; deltaBps: SkillScores }

/** How much each selected dataset adds: the expected skills with it, minus the
 * expected skills with only the other selected datasets. A dataset whose sources are
 * already counted from a better copy adds nothing. */
export function getDatasetContributions(state: Readonly<GameState>, companyId: string, options: TrainingOptions, content: GameContent = CONTENT): DatasetContribution[] {
  const ids = [...new Set(options.packetIds?.length ? options.packetIds : [options.packetId])];
  const all = previewRuns(state, companyId, options, content), full = scoresAt(all.low, all.requiredWork, content).skills;
  return ids.flatMap(packetId => {
    const packet = state.slices.data.packets[packetId];
    if (!packet) return [];
    const others = ids.filter(id => id !== packetId);
    let without: SkillScores;
    if (!others.length) without = scoresAt(all.low, 0, content).skills;
    else {
      const runs = previewRuns(state, companyId, { ...options, packetId: others[0], packetIds: others }, content);
      without = scoresAt(runs.low, runs.requiredWork, content).skills;
    }
    const deltaBps = Object.fromEntries(all.trainedDomains.map(domain => [domain, (full[domain] ?? 0) - (without[domain] ?? 0)])) as SkillScores;
    return [{ packetId, name: packet.name, readyUnits: packet.readyUnits, qualityBps: packet.qualityBps, deltaBps }];
  });
}

export type DesignChoiceId = 'attention' | 'contextWindow' | 'precision' | 'objective' | 'behavior' | 'system' | 'sparsity';
export interface DesignChoiceContribution {
  id: DesignChoiceId;
  deltaBps: SkillScores;
  servingCUwPer1000Delta: number; residentMUDelta: number; trainingMemoryDelta: number; feeCentsDelta: number; reliabilityDelta: number;
}

/** Each non-default design choice compared with the same design without it. */
export function getDesignChoiceContributions(state: Readonly<GameState>, companyId: string, baseModelId: string, packetIds: readonly string[], spec: ModelDesignSpec, content: GameContent = CONTENT): DesignChoiceContribution[] {
  if (!packetIds.length || !state.slices.models.versions[baseModelId]) return [];
  const foundation = spec.mode === 'foundation', customization = spec.customization ?? DEFAULT_MODEL_CUSTOMIZATION;
  const evaluate = (design: ModelDesignSpec) => {
    const runs = previewRuns(state, companyId, { baseModelId, packetId: packetIds[0], packetIds: [...packetIds], recipeId: `custom-model-${design.mode}`, modelDesign: design }, content);
    const outcome = scoresAt(runs.low, runs.requiredWork, content);
    const forecast = getModelDesignForecast(state, companyId, baseModelId, packetIds, design);
    return { ...outcome, forecast, serving: getAISystemMetrics(getAISystemForecastModel(design, forecast)).servingCUwPer1000, domains: runs.trainedDomains };
  };
  const current = evaluate(spec);
  const variants: { id: DesignChoiceId; spec: ModelDesignSpec }[] = [];
  const editable = foundation ? ['attention', 'contextWindow', 'precision', 'objective', 'behavior'] as const : ['objective', 'behavior'] as const;
  for (const key of editable) if (customization[key] !== DEFAULT_MODEL_CUSTOMIZATION[key])
    variants.push({ id: key, spec: { ...spec, customization: { ...customization, [key]: DEFAULT_MODEL_CUSTOMIZATION[key] } } });
  if (foundation && spec.system) { const next = { ...spec }; delete next.system; variants.push({ id: 'system', spec: next }); }
  if (foundation && spec.sparsityBps > 0) variants.push({ id: 'sparsity', spec: { ...spec, sparsityBps: 0 } });
  return variants.map(variant => {
    const without = evaluate(variant.spec);
    return { id: variant.id,
      deltaBps: Object.fromEntries(current.domains.map(domain => [domain, (current.skills[domain] ?? 0) - (without.skills[domain] ?? 0)])) as SkillScores,
      servingCUwPer1000Delta: current.serving - without.serving, residentMUDelta: current.forecast.residentMU - without.forecast.residentMU,
      trainingMemoryDelta: current.forecast.requiredMemory - without.forecast.requiredMemory, feeCentsDelta: current.forecast.feeCents - without.forecast.feeCents,
      reliabilityDelta: current.reliabilityBps - without.reliabilityBps };
  });
}

export interface RivalSkillBest { scoreBps: number; modelName: string; companyName: string }
export interface RivalBenchmarks { skills: Record<keyof CapabilityScores, RivalSkillBest | null>; reliability: RivalSkillBest | null; models: number }

/** The strongest rival model in each skill among the models behind rivals' published
 * offers: the same models and scores the market view shows the player. */
export function getRivalBenchmarks(state: Readonly<GameState>): RivalBenchmarks {
  const rivals = new Set(Object.keys(state.slices.markets.rivals));
  const models = new Map<string, { model: ModelVersion; companyName: string }>();
  for (const offer of Object.values(state.slices.products.offers)) {
    if (!rivals.has(offer.companyId)) continue;
    const deployment = state.slices.products.deployments[offer.deploymentId];
    const model = state.slices.models.versions[offer.publicModelId ?? deployment?.modelId ?? ''];
    if (!model || model.status !== 'released') continue;
    models.set(model.id, { model, companyName: state.slices.company.companies[offer.companyId]?.name ?? offer.companyId });
  }
  const best = (read: (model: ModelVersion) => number): RivalSkillBest | null => {
    let top: RivalSkillBest | null = null;
    for (const { model, companyName } of [...models.values()].sort((a, b) => a.model.id.localeCompare(b.model.id))) {
      const scoreBps = read(model);
      if (!top || scoreBps > top.scoreBps) top = { scoreBps, modelName: model.name, companyName };
    }
    return top;
  };
  return { skills: Object.fromEntries(DOMAINS.map(domain => [domain, best(model => model.capabilityBps[domain])])) as RivalBenchmarks['skills'],
    reliability: best(model => model.reliabilityBps), models: models.size };
}

export interface TrainingValue { gainedBps: number; lostBps: number; skillsGained: number; skillsLost: number; feePerPointCents: number | null; workPerPoint: number | null }

/** Net learning of a plan: skill points gained and lost against the starting
 * model, and the setup fee and compute work per point gained. */
export function getTrainingValue(start: SkillScores, expected: SkillScores, feeCents: number, work: number): TrainingValue {
  let gainedBps = 0, lostBps = 0, skillsGained = 0, skillsLost = 0;
  for (const domain of DESIGN_DOMAINS) {
    const change = (expected[domain] ?? start[domain] ?? 0) - (start[domain] ?? 0);
    if (change > 0) { gainedBps += change; skillsGained++; } else if (change < 0) { lostBps -= change; skillsLost++; }
  }
  const points = gainedBps / 100;
  return { gainedBps, lostBps, skillsGained, skillsLost,
    feePerPointCents: gainedBps > 0 ? Math.round(feeCents / points) : null, workPerPoint: gainedBps > 0 ? Math.round(work / points) : null };
}

export interface TrainingRunProgress {
  runId: string; status: TrainingRun['status'];
  stage: 'design' | 'teacher' | 'training' | 'complete';
  completedWork: number; requiredWork: number; progressBps: number;
  preparation: { completed: number; required: number };
  lastWeekWork: number; weeksLeft: number | null; finishWeek: number | null;
  now: { skills: SkillScores; reliabilityBps: number };
  final: { skills: SkillScores; reliabilityBps: number };
  start: { skills: SkillScores; reliabilityBps: number };
  domains: DesignDomain[];
  /** The run's own scores at each share of its work, with its saved checkpoints marked. */
  curve: TrainingCurve;
  nextCheckpoint:{ atBps: number; work: number; weeks: number | null } | null;
  savedCheckpoints: number;
  setupFeeCents: number | null;
  weeksRunning: number;
}

/** A running (or finished) training run: progress, pace, a finish estimate at last
 * week's pace, and the scores a checkpoint would carry now and at the end. */
export function getTrainingRunProgress(state: Readonly<GameState>, runId: string, content: GameContent = CONTENT): TrainingRunProgress | null {
  const run = state.slices.models.trainingRuns[runId];
  if (!run) return null;
  const preparation = { completed: run.preparationCompleted ?? 0, required: run.plan?.preparationRequired ?? 0 };
  const teacherLeft = (run.plan?.teacher?.requiredWork ?? 0) - (run.teacherWorkCompleted ?? 0);
  const stage = run.status === 'complete' ? 'complete' : preparation.completed < preparation.required ? 'design' : teacherLeft > 0 ? 'teacher' : 'training';
  const overhead = (run.plan?.checkpointOverheadRequired ?? 0) - (run.checkpointOverheadCompleted ?? 0);
  const remaining = Math.max(0, run.requiredWork - run.completedWork) + Math.max(0, overhead);
  const pace = stage === 'training' && run.status === 'running' ? run.lastProgress : 0;
  const weeksLeft = stage === 'complete' ? 0 : pace > 0 ? Math.ceil(remaining / pace) : null;
  const checkpoints = (run.plan?.checkpoints ?? [{ atBps: 5000, overheadWork: 0 }, { atBps: 10000, overheadWork: 0 }]).map(point => ({ atBps: point.atBps, work: point.atBps === 10000 ? run.requiredWork : mulDiv(run.requiredWork, point.atBps, 10000, 'ceil') }));
  const next = checkpoints.find(point => point.work > run.completedWork) ?? null;
  const fact = state.slices.company.ledger.find(entry => entry.sourceId === run.id && entry.id === run.id + ':setup');
  const domains: DesignDomain[] = run.plan?.advanced ? [...CORE, ...ADVANCED] : [...CORE];
  // The saved run already holds its own drawn result, so the curve has no range.
  const marks = [...new Set([0, 1000, 2000, 3000, 4000, 5000, 6000, 7000, 8000, 9000, 10000, ...checkpoints.map(point => point.atBps)])].sort((a, b) => a - b);
  const saved = new Set(checkpoints.map(point => point.atBps));
  const curve: TrainingCurve = { domains, requiredWork: run.requiredWork, points: marks.map(atBps => {
    const work = atBps === 10000 ? run.requiredWork : mulDiv(run.requiredWork, atBps, 10000, 'ceil'), scores = scoresAt(run, work, content);
    return { atBps, work, checkpoint: saved.has(atBps), minimum: scores.skills, maximum: scores.skills, reliability: { minimum: scores.reliabilityBps, maximum: scores.reliabilityBps } };
  }) };
  return { runId, curve, status: run.status, stage, completedWork: run.completedWork, requiredWork: run.requiredWork,
    progressBps: run.requiredWork ? Math.min(10000, mulDiv(run.completedWork, 10000, run.requiredWork)) : 0, preparation,
    lastWeekWork: pace, weeksLeft, finishWeek: weeksLeft === null ? null : run.status === 'complete' ? run.completedWeek ?? state.week : state.week + weeksLeft,
    now: scoresAt(run, run.completedWork, content), final: scoresAt(run, run.requiredWork, content), start: scoresAt(run, 0, content), domains,
    nextCheckpoint: next && run.status !== 'complete' ? { ...next, weeks: pace > 0 ? Math.ceil((next.work - run.completedWork) / pace) : null } : null,
    savedCheckpoints: run.checkpointModelIds?.length ?? (run.checkpointModelId ? 1 : 0), setupFeeCents: fact ? fact.amountCents : null,
    weeksRunning: Math.max(0, (run.completedWeek ?? state.week) - run.startedWeek) };
}

export interface TrainingTime { allocatedCU: number; totalCU: number; weeksNow: number | null; weeksAllCompute: number | null }

/** Nominal GPU weeks for a run: at the current development share, and if every CU
 * the lab has were assigned to development. Staff, hardware and other jobs can
 * slow either figure. */
export function getTrainingTime(state: Readonly<GameState>, companyId: string, work: number): TrainingTime {
  const allocatedCU = state.slices.compute.fleets[companyId]?.allocation.development ?? 0;
  const totalCU = getComputePools(state, companyId).reduce((sum, pool) => sum + pool.capacityCU, 0);
  const weeks = (cu: number) => cu > 0 ? Math.max(1, Math.ceil(work / cu)) : null;
  return { allocatedCU, totalCU, weeksNow: weeks(allocatedCU), weeksAllCompute: weeks(totalCU) };
}

export type RunCheckId ='admission' | 'compute' | 'memory' | 'staff' | 'cash' | 'result';
export interface RunCheck { id: RunCheckId; status: 'ok' | 'warning' | 'blocked'; label: string }

/** Plain checks of what could hold a planned run back: everything is read from the
 * current lab and the plan's own requirements. */
export function getTrainingRunChecks(state: Readonly<GameState>, companyId: string, input: {
  reason?: { message: string }; requiredMemory: number; feeCents: number; preparationStaff: number; fixedResult: boolean;
}): RunCheck[] {
  const fleet = state.slices.compute.fleets[companyId];
  const company = state.slices.company.companies[companyId];
  const development = fleet?.allocation.development ?? 0;
  const largestPool = Math.max(0, ...getComputePools(state, companyId).map(pool => pool.memoryMU));
  const checks: RunCheck[] = [];
  checks.push(input.reason ? { id: 'admission', status: 'blocked', label: input.reason.message } : { id: 'admission', status: 'ok', label: 'The plan meets every requirement to start.' });
  checks.push(development > 0 ? { id: 'compute', status: 'ok', label: `${development / U} CU of development compute is assigned.` }
    : { id: 'compute', status: 'warning', label: 'No development compute is assigned. The run will wait until you assign some.' });
  checks.push(largestPool >= input.requiredMemory ? { id: 'memory', status: 'ok', label: `Training needs ${input.requiredMemory / U} MU; your largest connected GPU pool has ${largestPool / U} MU.` }
    : { id: 'memory', status: 'warning', label: `Training needs ${input.requiredMemory / U} MU, more than your largest connected GPU pool (${largestPool / U} MU).` });
  if (input.preparationStaff > 0) checks.push({ id: 'staff', status: 'ok', label: 'Architecture design uses Research points before GPU training starts.' });
  checks.push((company?.cashCents ?? 0) >= input.feeCents ? { id: 'cash', status: 'ok', label: 'Cash covers the setup fee.' }
    : { id: 'cash', status: 'blocked', label: 'Cash does not cover the setup fee.' });
  checks.push(input.fixedResult ? { id: 'result', status: 'ok', label: 'The result is fixed by the plan: the finished model gets exactly the expected scores.' }
    : { id: 'result', status: 'warning', label: 'This training profile has a range: the finished model lands somewhere inside the shown range.' });
  return checks;
}
