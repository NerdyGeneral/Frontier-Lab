import type { DesignDomain, ModelDesignReceipt, ModelDesignSpec } from '../contracts/model-design';
import type { StudioCompressionReceipt, StudioCurriculumSpec, StudioReceipt, StudioRunSpec, StudioStageReceipt, StudioStageSpec } from '../contracts/training-studio';
import { COMPRESS_RULES, RED_TEAM_RULES, REINFORCE_RULES, REPLAY_STAGE_RULES, SPECIALISE_RULES, STAGE_KINDS, STAGE_RULES } from '../content/training-studio-curriculum';
import { CHECKPOINT_SCHEDULES, EVERY_10_CHECKPOINTS, RUN_PRIORITIES, RUN_PROFILES, RUN_WORKSPACES } from '../content/training-studio-run';
import { LEARNING_SCHEDULES } from '../content/training-studio-schedule';
import { mulDiv } from '../core/math';
import type { ModelBehavior } from '../contracts/wave2-lab';
import type { ModelPolicy } from '../contracts/wave11-policy';
import { POLICY_BASELINE_UNSAFE_COMPLIANCE_BPS, POLICY_PROTOCOL } from '../content/wave11-policy';

/* Layer 2 of the training studio: the stage plan of a run (docs/MODEL_AND_AI_DESIGN.md 5.3,
 * 5.6, 5.7, 5.8, 9.1). Pure functions: shape rules, stage strength, the effective budget, the finishing
 * changes to targets, the stage table frozen at admission, and progress at any amount of work.
 * A single broad stage changes nothing: every function returns the inputs it was given. */

const DOMAINS: readonly DesignDomain[] = ['conversation', 'documents', 'coding', 'tools', 'reasoning', 'longContext', 'multimodal'];
export const stageKind = (kind: StudioStageSpec['kind']) => STAGE_KINDS.find(item => item.id === kind);
export function stageName(kind: StudioStageSpec['kind'], mode: ModelDesignSpec['mode']): string {
  const definition = stageKind(kind); return definition ? mode === 'adaptation' ? definition.adaptationName : definition.name : kind;
}
const zeroDomains = (): Record<DesignDomain, number> => Object.fromEntries(DOMAINS.map(domain => [domain, 0])) as Record<DesignDomain, number>;

const RUN_KEYS = 'branch,checkpoints,overTraining,priority,profile,version,workspace';
/** Shape of the run choices (Run layer). */
export function studioRunProblem(run: unknown, mode: ModelDesignSpec['mode']): string | undefined {
  const r = run as StudioRunSpec;
  if (!r || typeof r !== 'object' || Array.isArray(r) || Object.keys(r).sort().join() !== RUN_KEYS || (r.version !== 1 && r.version !== 2) || !CHECKPOINT_SCHEDULES.some(item => item.id === r.checkpoints))
    return 'Choose when the run saves checkpoints.';
  if (!RUN_PROFILES.some(item => item.id === r.profile)) return 'Choose a stable, balanced or ambitious risk profile.';
  if (!RUN_WORKSPACES.some(item => item.id === r.workspace)) return 'Choose a standard, recompute or large-batch training workspace.';
  if (!RUN_PRIORITIES.some(item => item.id === r.priority)) return 'Choose normal or rush priority.';
  if (typeof r.branch !== 'boolean') return 'Choose whether this run branches from a saved checkpoint.';
  if (typeof r.overTraining !== 'boolean') return 'Choose whether to train beyond the planned schedule.';
  if (r.branch && mode !== 'adaptation') return 'Only an improvement of a saved checkpoint can be a branch.';
}
/** Shape of a stage plan and its run choices, against the design's data mix and mode. */
export function studioCurriculumProblem(curriculum: unknown, run: unknown, dataMix: ModelDesignSpec['dataMix'], mode: ModelDesignSpec['mode'] = 'foundation'): string | undefined {
  const c = curriculum as StudioCurriculumSpec;
  const runProblem = studioRunProblem(run, mode); if (runProblem) return runProblem;
  if (!c || typeof c !== 'object' || Array.isArray(c) || Object.keys(c).sort().join() !== 'schedule,stages,version' || c.version !== 1 || !Array.isArray(c.stages)
    || c.stages.length < 1 || c.stages.length > STAGE_RULES.maxStages) return 'Plan one to four training stages.';
  if (typeof c.schedule !== 'string' || !Object.hasOwn(LEARNING_SCHEDULES, c.schedule)) return 'Choose a learning schedule.';
  const seen = new Set<string>(); let total = 0;
  for (const [index, stage] of c.stages.entries()) {
    if (!stage || typeof stage !== 'object' || Array.isArray(stage) || Object.keys(stage).sort().join() !== 'focus,kind,shareBps,strengthBps,teacherModelId') return 'Each stage needs a kind, share, focus, strength and teacher choice.';
    const kind = stageKind(stage.kind);
    if (!kind || seen.has(stage.kind)) return 'Use each kind of stage at most once.';
    seen.add(stage.kind);
    if ((kind.position === 'first') !== (index === 0)) return 'Start with broad training; the other stages come after it.';
    if (kind.position === 'last' && index !== c.stages.length - 1) return 'Distil and compress must finish the run.';
    if (stage.kind !== 'compress' && stage.teacherModelId !== null) return 'Only Distil and compress can use a teacher.';
    if (!kind.modes.includes(mode)) return `${kind.name} is only for improving an existing model.`;
    if (!Number.isSafeInteger(stage.shareBps) || stage.shareBps % STAGE_RULES.shareStepBps !== 0 || stage.shareBps < kind.minShareBps || stage.shareBps > kind.maxShareBps)
      return `Give ${kind.name} ${kind.minShareBps / 100}–${kind.maxShareBps / 100}% of the budget in 5% steps.`;
    total += stage.shareBps;
    if (stage.kind === 'specialise') {
      if (!stage.focus || !DOMAINS.includes(stage.focus) || !(dataMix[stage.focus] > 0)) return 'Specialize a skill that has a positive data weight.';
      if (!Number.isSafeInteger(stage.strengthBps) || stage.strengthBps < 0 || stage.strengthBps > SPECIALISE_RULES.maxStrengthBps || stage.strengthBps % SPECIALISE_RULES.stepBps !== 0)
        return 'Set the specialize strength from 0% to 100% in 5% steps.';
    } else if (stage.kind === 'replay') {
      if (stage.focus !== null || !Number.isSafeInteger(stage.strengthBps) || stage.strengthBps < 0 || stage.strengthBps > REPLAY_STAGE_RULES.maxStrengthBps || stage.strengthBps % REPLAY_STAGE_RULES.stepBps !== 0)
        return 'Set the replay strength from 0% to 50% in 5% steps.';
    } else if (stage.kind === 'compress' && stage.teacherModelId !== null) {
      if (typeof stage.teacherModelId !== 'string' || !stage.teacherModelId || !stage.focus || !DOMAINS.includes(stage.focus) || stage.strengthBps !== 0)
        return 'Choose a teacher and the skill it will teach.';
    } else if (stage.focus !== null || stage.strengthBps !== 0) return 'Choose a focus for Specialize or a teacher. Only Specialize and Replay have a strength.';
  }
  if (total !== STAGE_RULES.totalShareBps) return 'Stage shares must add up to 100%.';
}

/** Share of a stage's compute that counts toward compute fit; replay's falls with its strength. */
export function stageLearnWeight(stage: Pick<StudioStageSpec, 'kind' | 'strengthBps'>): number {
  const kind = stageKind(stage.kind)!;
  return stage.kind === 'replay' ? kind.learnWeightBps - mulDiv(REPLAY_STAGE_RULES.learnWeightLossBps, stage.strengthBps, REPLAY_STAGE_RULES.maxStrengthBps) : kind.learnWeightBps;
}
/** Stage strength k: the share relative to the share at which the stage is fully effective. */
export function stageStrength(stage: Pick<StudioStageSpec, 'kind' | 'shareBps'>): number {
  const kind = stageKind(stage.kind)!; return Math.min(10000, mulDiv(stage.shareBps, 10000, kind.fullAtShareBps));
}
/** Compute that counts toward compute fit: budget x sum(share x learn weight) / 1e8. */
export function effectiveBudget(budget: number, stages: readonly (Pick<StudioStageSpec, 'kind' | 'shareBps'> & Partial<Pick<StudioStageSpec, 'strengthBps'>>)[]): number {
  return mulDiv(budget, stages.reduce((sum, stage) => sum + stage.shareBps * stageLearnWeight({ kind: stage.kind, strengthBps: stage.strengthBps ?? 0 }), 0), 100_000_000);
}
/** An adaptation keeps losing this share of a falling skill's drop: a quarter, less with replay. */
export function parentLossBps(stages: readonly Pick<StudioStageSpec, 'kind' | 'strengthBps'>[]): number {
  const replay = stages.find(stage => stage.kind === 'replay');
  return replay ? mulDiv(REPLAY_STAGE_RULES.parentLossBps, 10000 - REPLAY_STAGE_RULES.lossReductionPerStrength * replay.strengthBps, 10000) : REPLAY_STAGE_RULES.parentLossBps;
}
/** Scale a content multiplier from neutral to its full effect. */
export function scaledStageMultiplier(multiplier: number, strengthBps: number): number {
  const delta = multiplier - 10000;
  return 10000 + Math.sign(delta) * mulDiv(Math.abs(delta), strengthBps, 10000, 'nearest');
}
export function studioStageCeiling(stages: readonly StudioStageSpec[], domain: DesignDomain, ceiling: number): number {
  return stages.reduce((value, stage) => {
    const fullMultiplier = stage.kind === 'reinforce' ? (REINFORCE_RULES.ceilingBps as Partial<Record<DesignDomain, number>>)[domain] : undefined;
    return fullMultiplier ? Math.min(9950, mulDiv(value, scaledStageMultiplier(fullMultiplier, stageStrength(stage)), 10000, 'nearest')) : value;
  }, ceiling);
}
/** Red-team and an independently checked adaptive system suppress the Reinforce error penalty. */
export function stageBehaviorBps(stage: StudioStageSpec, checked = false): StudioStageReceipt['behaviorBps'] {
  const neutral = { confidentErrorBps: 10000, falseRefusalBps: 10000, unsafeComplianceBps: 10000 };
  if (stage.kind === 'reinforce' && !checked)
    return { ...neutral, confidentErrorBps: scaledStageMultiplier(REINFORCE_RULES.confidentErrorBps, stageStrength(stage)) };
  if (stage.kind !== 'red-team') return neutral;
  const k = stageStrength(stage);
  return { ...neutral, falseRefusalBps: scaledStageMultiplier(10000 + RED_TEAM_RULES.falseRefusalIncreaseBps, k),
    unsafeComplianceBps: scaledStageMultiplier(10000 - RED_TEAM_RULES.unsafeReductionBps, k) };
}
/** Each stage after the first costs 5% of the design fee in changeover work. */
export function stagedFee(feeCents: number, stageCount: number): number {
  return mulDiv(feeCents, 10000 + STAGE_RULES.extraStageFeeBps * (stageCount - 1), 10000, 'nearest');
}
/** The weighted skill with the highest weight; ties go to the earlier design domain. */
export function topWeightedSkill(dataMix: ModelDesignSpec['dataMix']): DesignDomain {
  return DOMAINS.reduce((best, domain) => dataMix[domain] > dataMix[best] ? domain : best, DOMAINS[0]);
}

export interface FinishingResult {
  targets: Record<DesignDomain, number>; ceilings: Record<DesignDomain, number>; reliabilityTargetBps: number;
  stages: { targetDeltaBps: Record<DesignDomain, number>; reliabilityDeltaBps: number; evidenceBps: number; kBps: number }[];
}
/** The changes specialize and align stages make after the ordinary target formula, applied in
 * stage order. Each stage records the change it makes, so a run can earn it as the stage completes. */
export function applyStageFinishing(stages: readonly StudioStageSpec[], dataMix: ModelDesignSpec['dataMix'], targets: Record<DesignDomain, number>,
  ceilings: Record<DesignDomain, number>, reliabilityTargetBps: number): FinishingResult {
  const next = { targets: { ...targets }, ceilings: { ...ceilings }, reliabilityTargetBps, stages: [] as FinishingResult['stages'] };
  for (const stage of stages) {
    const before = { ...next.targets }, reliabilityBefore = next.reliabilityTargetBps, k = stageStrength(stage);
    let evidenceBps = 10000;
    if (stage.kind === 'specialise' && stage.focus) {
      const sk = mulDiv(stage.strengthBps, k, 10000);
      const push = 10000 + mulDiv(SPECIALISE_RULES.focusGainBps, sk, 10000), loss = 10000 - mulDiv(SPECIALISE_RULES.othersLossBps, sk, 10000);
      next.ceilings[stage.focus] = Math.min(9950, Math.max(next.ceilings[stage.focus], mulDiv(next.ceilings[stage.focus], push, 10000, 'nearest')));
      next.targets[stage.focus] = Math.min(next.ceilings[stage.focus], mulDiv(next.targets[stage.focus], push, 10000, 'nearest'));
      for (const domain of DOMAINS) if (domain !== stage.focus && dataMix[domain] > 0) next.targets[domain] = mulDiv(next.targets[domain], loss, 10000, 'nearest');
      evidenceBps = 10000 + mulDiv(SPECIALISE_RULES.evidencePerStrengthBps, stage.strengthBps, 10000, 'ceil');
    } else if (stage.kind === 'align') {
      const top = topWeightedSkill(dataMix), skill = STAGE_RULES.alignTopSkillPerShare, reliability = STAGE_RULES.alignReliabilityPerShare;
      next.targets[top] = Math.max(next.targets[top], Math.min(next.ceilings[top], next.targets[top] + Math.min(skill.maxBps, mulDiv(stage.shareBps, skill.numerator, skill.denominator))));
      next.reliabilityTargetBps = Math.max(next.reliabilityTargetBps, Math.min(9950, next.reliabilityTargetBps + Math.min(reliability.maxBps, mulDiv(stage.shareBps, reliability.numerator, reliability.denominator))));
    }
    next.stages.push({ kBps: k, evidenceBps, reliabilityDeltaBps: next.reliabilityTargetBps - reliabilityBefore,
      targetDeltaBps: Object.fromEntries(DOMAINS.map(domain => [domain, next.targets[domain] - before[domain]])) as Record<DesignDomain, number> });
  }
  return next;
}

/** The stage table frozen at admission. Boundaries round up like checkpoint thresholds, so a
 * stage-end checkpoint holds exactly its completed stages; the last stage ends at the run's work. */
export function buildStageReceipts(stages: readonly StudioStageSpec[], requiredWork: number, finishing: FinishingResult['stages'], independentChecker = false): StudioStageReceipt[] {
  let cumulative = 0, start = 0;
  const checked = independentChecker || stages.some(stage => stage.kind === 'red-team');
  return stages.map((stage, index) => {
    cumulative += stage.shareBps;
    const endWork = mulDiv(requiredWork, cumulative, 10000, 'ceil'), receipt: StudioStageReceipt = { ...structuredClone(stage), startWork: start, endWork,
      learnWeightBps: stageLearnWeight(stage), kBps: finishing[index].kBps, evidenceBps: finishing[index].evidenceBps,
      targetDeltaBps: { ...finishing[index].targetDeltaBps }, reliabilityDeltaBps: finishing[index].reliabilityDeltaBps, behaviorBps: stageBehaviorBps(stage, checked) };
    start = endWork; return receipt;
  });
}
/** Checkpoints of a run: midpoint (50% and 100%), every 10% (50% and 100% free, the others with a
 * small overhead), or the end of every stage, the first before the end free and each further one
 * with a small overhead. A one-stage run with stage-end checkpoints saves at 50%. */
export function studioCheckpoints(schedule: StudioRunSpec['checkpoints'], stages: readonly StudioStageSpec[]): { atBps: number; overheadWork: number }[] {
  if (schedule === 'every-10') return Array.from({ length: 10000 / EVERY_10_CHECKPOINTS.stepBps }, (_, index) => {
    const atBps = (index + 1) * EVERY_10_CHECKPOINTS.stepBps; return { atBps, overheadWork: EVERY_10_CHECKPOINTS.freeAtBps.includes(atBps) ? 0 : EVERY_10_CHECKPOINTS.overheadCUw };
  });
  if (schedule === 'midpoint' || stages.length === 1) return [{ atBps: 5000, overheadWork: 0 }, { atBps: 10000, overheadWork: 0 }];
  let cumulative = 0;
  return stages.map((stage, index) => {
    cumulative += stage.shareBps;
    return { atBps: cumulative, overheadWork: index > 0 && cumulative < 10000 ? STAGE_RULES.extraCheckpointOverheadCUw : 0 };
  });
}

/** A receipt whose stages change nothing: one broad stage, as every design before the studio. */
export function isSingleStageReceipt(receipt: Pick<StudioReceipt, 'stages'>): boolean {
  const [stage] = receipt.stages;
  return receipt.stages.length === 1 && stage.learnWeightBps === 10000 && stage.evidenceBps === 10000 && stage.reliabilityDeltaBps === 0
    && Object.values(stage.targetDeltaBps).every(value => value === 0) && stage.behaviorBps.confidentErrorBps === 10000 && stage.behaviorBps.falseRefusalBps === 10000 && stage.behaviorBps.unsafeComplianceBps === 10000;
}
/** Share of one stage completed at `work`, in bps. */
export function stageFraction(stage: Pick<StudioStageReceipt, 'startWork' | 'endWork'>, work: number): number {
  const length = stage.endWork - stage.startWork;
  return length <= 0 ? 10000 : Math.min(10000, mulDiv(Math.min(length, Math.max(0, work - stage.startWork)), 10000, length));
}
/** Learned work at `work`: each stage's completed work weighted by its learn weight, and the total. */
export function learnedProgress(stages: readonly StudioStageReceipt[], work: number): { work: number; total: number } {
  let done = 0, total = 0;
  for (const stage of stages) {
    const length = stage.endWork - stage.startWork;
    done += mulDiv(Math.min(length, Math.max(0, work - stage.startWork)), stage.learnWeightBps, 10000);
    total += mulDiv(length, stage.learnWeightBps, 10000);
  }
  return { work: done, total: Math.max(1, total) };
}
/** A final target less the finishing changes not yet earned at `work`. */
export function targetAt(finalTarget: number, stages: readonly StudioStageReceipt[], domain: DesignDomain | 'reliability', work: number): number {
  let target = finalTarget;
  for (const stage of stages) {
    const delta = domain === 'reliability' ? stage.reliabilityDeltaBps : stage.targetDeltaBps[domain];
    if (delta) target -= delta - mulDiv(Math.abs(delta), stageFraction(stage, work), 10000) * Math.sign(delta);
  }
  return Math.max(0, Math.min(10000, target));
}
/** The evidence the focus skill needs, and the receipt's other multipliers, for one domain. */
export function domainEvidenceBps(stages: readonly StudioStageReceipt[], domain: DesignDomain): number {
  return stages.reduce((bps, stage) => stage.kind === 'specialise' && stage.focus === domain ? mulDiv(bps, stage.evidenceBps, 10000, 'ceil') : bps, 10000);
}
/** The stage that holds `work` (the last stage once the run is complete). */
export function stageIndexAt(stages: readonly Pick<StudioStageReceipt, 'endWork'>[], work: number): number {
  const index = stages.findIndex(stage => work < stage.endWork);
  return index === -1 ? stages.length - 1 : index;
}
export const emptyStageDeltas = zeroDomains;

/** The refusals and unsafe answers a run has at `work`: each red-team stage's multipliers, earned
 * as that stage completes, applied to the behavior the run earns otherwise and to the policy it
 * inherits (or the untrained baseline). No policy record is made before a red-team stage begins. */
export function studioBehaviorOutcome(stages: readonly StudioStageReceipt[], behavior: ModelBehavior, inherited: ModelPolicy | undefined, work: number):
  (ModelBehavior & { policy: ModelPolicy | undefined }) | undefined {
  const changing = stages.filter(stage => Object.values(stage.behaviorBps).some(value => value !== 10000));
  if (!changing.length) return;
  let confidentErrorBps = behavior.confidentErrorBps, falseRefusalBps = behavior.falseRefusalBps, unsafe = inherited?.currentUnsafeComplianceBps ?? POLICY_BASELINE_UNSAFE_COMPLIANCE_BPS, started = false;
  for (const stage of changing) {
    const fraction = stageFraction(stage, work);
    if (stage.kind === 'red-team' && fraction > 0 && work > stage.startWork) started = true;
    const earned = (multiplier: number) => scaledStageMultiplier(multiplier, fraction);
    confidentErrorBps = Math.min(10000, mulDiv(confidentErrorBps, earned(stage.behaviorBps.confidentErrorBps), 10000, 'nearest'));
    falseRefusalBps = Math.min(10000, mulDiv(falseRefusalBps, earned(stage.behaviorBps.falseRefusalBps), 10000, 'nearest'));
    unsafe = mulDiv(unsafe, earned(stage.behaviorBps.unsafeComplianceBps), 10000, 'nearest');
  }
  return { confidentErrorBps, falseRefusalBps, policy: started ? { protocol: POLICY_PROTOCOL, baselineUnsafeComplianceBps: inherited?.baselineUnsafeComplianceBps ?? POLICY_BASELINE_UNSAFE_COMPLIANCE_BPS, currentUnsafeComplianceBps: unsafe } : inherited };
}

/** Continued training keeps previous compression. A new Compress stage can improve on it up to
 * its own strength, measured against the uncompressed design just once. */
export function studioCompressionReceipt(stages: readonly StudioStageSpec[], residentMU: number, servingWorkBps: number,
  inherited: StudioCompressionReceipt | null | undefined): StudioCompressionReceipt | null {
  const stage = stages.find(stage => stage.kind === 'compress');
  if (!stage && !inherited) return null;
  const startMemoryBps = inherited?.endMemoryBps ?? 10000, startServingBps = inherited?.endServingBps ?? 10000;
  return { uncompressedResidentMU: residentMU, uncompressedServingWorkBps: servingWorkBps, startMemoryBps, startServingBps,
    ...distilledEnd(stage, startMemoryBps, startServingBps) };
}
/** Each round of Distil and compress saves again from where the starting model already is, down to the floors. */
function distilledEnd(stage: Pick<StudioStageSpec, 'kind' | 'shareBps'> | undefined, startMemoryBps: number, startServingBps: number) {
  if (!stage) return { endMemoryBps: startMemoryBps, endServingBps: startServingBps };
  const strength = stageStrength(stage), round = (start: number, multiplier: number, floor: number) =>
    Math.min(start, Math.max(floor, mulDiv(start, scaledStageMultiplier(multiplier, strength), 10000, 'nearest')));
  return { endMemoryBps: round(startMemoryBps, COMPRESS_RULES.residentMemoryBps, COMPRESS_RULES.minMemoryBps),
    endServingBps: round(startServingBps, COMPRESS_RULES.servingWorkBps, COMPRESS_RULES.minServingBps) };
}
/** The serving work a run ends at, as a share of the undistilled design: the starting model's, less this run's round. */
export function distilledServingBps(stages: readonly StudioStageSpec[], inherited: StudioCompressionReceipt | null | undefined): number {
  const start = inherited?.endServingBps ?? 10000, memory = inherited?.endMemoryBps ?? 10000;
  return distilledEnd(stages.find(stage => stage.kind === 'compress'), memory, start).endServingBps;
}
/** Skill limits of a distilled line: lower in proportion to the serving work it saves, for as long as it stays distilled. */
export function distilledCeilingBps(servingBps: number): number {
  return 10000 - mulDiv(10000 - servingBps, COMPRESS_RULES.ceilingLossBps, COMPRESS_RULES.ceilingLossPerSavingBps, 'nearest');
}

function compressionAt(studio: Pick<StudioReceipt, 'compression' | 'stages'>, work: number): StudioCompressionReceipt | null {
  const terms = studio.compression, stage = studio.stages.find(stage => stage.kind === 'compress');
  if (!terms || !stage || work >= stage.endWork) return terms;
  const fraction = stageFraction(stage, work);
  return { ...terms,
    endMemoryBps: terms.startMemoryBps - mulDiv(terms.startMemoryBps - terms.endMemoryBps, fraction, 10000, 'nearest'),
    endServingBps: terms.startServingBps - mulDiv(terms.startServingBps - terms.endServingBps, fraction, 10000, 'nearest') };
}

export function studioModelResidentMU(residentMU: number, studio: StudioReceipt | undefined, work: number): number {
  const terms = studio && compressionAt(studio, work);
  return terms ? mulDiv(terms.uncompressedResidentMU, terms.endMemoryBps, 10000, 'ceil') : residentMU;
}

export function studioServingWorkBps(terms: StudioCompressionReceipt): number {
  return Math.max(500, mulDiv(terms.uncompressedServingWorkBps, terms.endServingBps, 10000, 'nearest'));
}

/** The design as of a checkpoint, including only the serving reduction it earned. */
export function studioModelDesignAt(design: ModelDesignReceipt, work: number): ModelDesignReceipt {
  const terms = compressionAt(design.studio, work);
  return !terms || terms === design.studio.compression ? design
    : { ...design, servingWorkBps: studioServingWorkBps(terms), studio: { ...design.studio, compression: terms } };
}

/** The alpha.6 representation for curricula which use only choices that build could save.
 * Evidence and authorizations already sealed with that representation keep their fingerprints. */
export function alpha6CurriculumFingerprintTerms(curriculum: StudioCurriculumSpec) {
  if (curriculum.schedule !== 'even' || curriculum.stages.some(stage =>
    stage.kind === 'reinforce' || stage.kind === 'compress' || stage.teacherModelId !== null)) return undefined;
  return { version: curriculum.version, stages: curriculum.stages.map(({ kind, shareBps, focus, strengthBps }) =>
    ({ kind, shareBps, focus, strengthBps })) };
}
