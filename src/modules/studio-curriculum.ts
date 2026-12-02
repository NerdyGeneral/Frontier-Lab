import type { DesignDomain, ModelDesignSpec } from '../contracts/model-design';
import type { StudioCurriculumSpec, StudioReceipt, StudioRunSpec, StudioStageReceipt, StudioStageSpec } from '../contracts/training-studio';
import { SPECIALISE_RULES, STAGE_KINDS, STAGE_RULES } from '../content/training-studio-curriculum';
import { mulDiv } from '../core/math';

/* Layer 2 of the training studio: the stage plan of a run (docs/MODEL_AND_AI_DESIGN.md 5.3,
 * 5.6, 5.7). Pure functions: shape rules, stage strength, the effective budget, the finishing
 * changes to targets, the stage table frozen at admission, and progress at any amount of work.
 * A single broad stage changes nothing: every function returns the inputs it was given. */

const DOMAINS: readonly DesignDomain[] = ['conversation', 'documents', 'coding', 'tools', 'reasoning', 'longContext', 'multimodal'];
export const stageKind = (kind: StudioStageSpec['kind']) => STAGE_KINDS.find(item => item.id === kind);
export function stageName(kind: StudioStageSpec['kind'], mode: ModelDesignSpec['mode']): string {
  const definition = stageKind(kind); return definition ? mode === 'adaptation' ? definition.adaptationName : definition.name : kind;
}
const zeroDomains = (): Record<DesignDomain, number> => Object.fromEntries(DOMAINS.map(domain => [domain, 0])) as Record<DesignDomain, number>;

/** Shape of a stage plan and its run choices, against the design's data mix. */
export function studioCurriculumProblem(curriculum: unknown, run: unknown, dataMix: ModelDesignSpec['dataMix']): string | undefined {
  const c = curriculum as StudioCurriculumSpec, r = run as StudioRunSpec;
  if (!r || typeof r !== 'object' || Array.isArray(r) || Object.keys(r).sort().join() !== 'checkpoints,version' || r.version !== 1 || !['midpoint', 'stage-ends'].includes(r.checkpoints))
    return 'Choose when the run saves checkpoints.';
  if (!c || typeof c !== 'object' || Array.isArray(c) || Object.keys(c).sort().join() !== 'stages,version' || c.version !== 1 || !Array.isArray(c.stages)
    || c.stages.length < 1 || c.stages.length > STAGE_RULES.maxStages) return 'Plan one to four training stages.';
  const seen = new Set<string>(); let total = 0;
  for (const [index, stage] of c.stages.entries()) {
    if (!stage || typeof stage !== 'object' || Array.isArray(stage) || Object.keys(stage).sort().join() !== 'focus,kind,shareBps,strengthBps') return 'Each stage needs a kind, share, focus and strength.';
    const kind = stageKind(stage.kind);
    if (!kind || seen.has(stage.kind)) return 'Use each kind of stage at most once.';
    seen.add(stage.kind);
    if ((kind.position === 'first') !== (index === 0)) return 'Start with broad training; specialize and align stages come after it.';
    if (!Number.isSafeInteger(stage.shareBps) || stage.shareBps % STAGE_RULES.shareStepBps !== 0 || stage.shareBps < kind.minShareBps || stage.shareBps > kind.maxShareBps)
      return `Give ${kind.name} ${kind.minShareBps / 100}–${kind.maxShareBps / 100}% of the budget in 5% steps.`;
    total += stage.shareBps;
    if (stage.kind === 'specialise') {
      if (!stage.focus || !DOMAINS.includes(stage.focus) || !(dataMix[stage.focus] > 0)) return 'Specialize a skill that has a positive data weight.';
      if (!Number.isSafeInteger(stage.strengthBps) || stage.strengthBps < 0 || stage.strengthBps > SPECIALISE_RULES.maxStrengthBps || stage.strengthBps % SPECIALISE_RULES.stepBps !== 0)
        return 'Set the specialize strength from 0% to 100% in 5% steps.';
    } else if (stage.focus !== null || stage.strengthBps !== 0) return 'Only a specialize stage has a focus skill and strength.';
  }
  if (total !== STAGE_RULES.totalShareBps) return 'Stage shares must add up to 100%.';
}

/** Stage strength k: the share relative to the share at which the stage is fully effective. */
export function stageStrength(stage: Pick<StudioStageSpec, 'kind' | 'shareBps'>): number {
  const kind = stageKind(stage.kind)!; return Math.min(10000, mulDiv(stage.shareBps, 10000, kind.fullAtShareBps));
}
/** Compute that counts toward compute fit: budget x sum(share x learn weight) / 1e8. */
export function effectiveBudget(budget: number, stages: readonly Pick<StudioStageSpec, 'kind' | 'shareBps'>[]): number {
  return mulDiv(budget, stages.reduce((sum, stage) => sum + stage.shareBps * stageKind(stage.kind)!.learnWeightBps, 0), 100_000_000);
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
export function buildStageReceipts(stages: readonly StudioStageSpec[], requiredWork: number, finishing: FinishingResult['stages']): StudioStageReceipt[] {
  let cumulative = 0, start = 0;
  return stages.map((stage, index) => {
    cumulative += stage.shareBps;
    const endWork = mulDiv(requiredWork, cumulative, 10000, 'ceil'), receipt: StudioStageReceipt = { ...structuredClone(stage), startWork: start, endWork,
      learnWeightBps: stageKind(stage.kind)!.learnWeightBps, kBps: finishing[index].kBps, evidenceBps: finishing[index].evidenceBps,
      targetDeltaBps: { ...finishing[index].targetDeltaBps }, reliabilityDeltaBps: finishing[index].reliabilityDeltaBps };
    start = endWork; return receipt;
  });
}
/** Checkpoints of a run: midpoint (50% and 100%) or the end of every stage, the first before the
 * end free and each further one with a small overhead. A one-stage run saves at 50% either way. */
export function studioCheckpoints(schedule: StudioRunSpec['checkpoints'], stages: readonly StudioStageSpec[]): { atBps: number; overheadWork: number }[] {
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
    && Object.values(stage.targetDeltaBps).every(value => value === 0);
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
