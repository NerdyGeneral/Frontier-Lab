import { POLICY_BASELINE_UNSAFE_COMPLIANCE_BPS, POLICY_PROTOCOL } from '../content/wave11-policy';
import type { ModelDesignReceipt } from '../contracts/model-design';
import type { CharterReceipt } from '../contracts/studio-character';
import type { StudioBehaviorMultipliers, StudioCharterInheritance, StudioCharterTerms, StudioReceipt } from '../contracts/training-studio';
import type { ModelVersion } from '../contracts/types';
import type { ModelBehavior } from '../contracts/wave2-lab';
import type { ModelPolicy } from '../contracts/wave11-policy';
import { mulDiv } from '../core/math';
import { charterAtProgress, characterProfileForModel, inheritStudioCharter, studioCharterBehaviorBps, studioCharterEffects } from './studio-character';
import { stageFraction, studioModelDesignAt } from './studio-curriculum';
import { studioOverTrainingDesignAt } from './studio-experimental-design';

export function buildStudioCharterTerms(parent: StudioReceipt | undefined, charter: CharterReceipt | null, baseServingWorkBps: number,
  transferredCharter: CharterReceipt | null = null): StudioCharterTerms | null {
  const before = parent?.charter ?? transferredCharter;
  if (!before && !charter) return null;
  return {
    before,
    beforeBehaviorBps: parent?.charterTerms?.afterBehaviorBps ?? studioCharterBehaviorBps(transferredCharter),
    afterBehaviorBps: studioCharterBehaviorBps(charter),
    beforeServingBps: parent?.charterTerms?.afterServingBps ?? studioCharterEffects(transferredCharter).runtimeServingBps,
    afterServingBps: studioCharterEffects(charter).runtimeServingBps,
    baseServingWorkBps,
  };
}

function charterProgress(studio: StudioReceipt, work: number): number {
  const align = studio.stages.find(stage => stage.kind === 'align');
  if (align) return stageFraction(align, work);
  return mulDiv(Math.max(0, Math.min(work, studio.stages.at(-1)!.endWork)), 10000, studio.stages.at(-1)!.endWork);
}

function blend(before: number, after: number, fraction: number): number {
  const delta = after - before;
  return before + Math.sign(delta) * mulDiv(Math.abs(delta), fraction, 10000, 'nearest');
}

function behaviorAt(terms: StudioCharterTerms, fraction: number): StudioBehaviorMultipliers {
  return {
    confidentErrorBps: blend(terms.beforeBehaviorBps.confidentErrorBps, terms.afterBehaviorBps.confidentErrorBps, fraction),
    falseRefusalBps: blend(terms.beforeBehaviorBps.falseRefusalBps, terms.afterBehaviorBps.falseRefusalBps, fraction),
    unsafeComplianceBps: blend(terms.beforeBehaviorBps.unsafeComplianceBps, terms.afterBehaviorBps.unsafeComplianceBps, fraction),
  };
}

export function studioFoundationBehavior(studio: StudioReceipt, behavior: ModelBehavior): ModelBehavior {
  const entering = studio.transfer && studio.charterTerms?.beforeBehaviorBps;
  return entering ? {
    confidentErrorBps: Math.min(10000, mulDiv(behavior.confidentErrorBps, entering.confidentErrorBps, 10000, 'nearest')),
    falseRefusalBps: Math.min(10000, mulDiv(behavior.falseRefusalBps, entering.falseRefusalBps, 10000, 'nearest')),
  } : behavior;
}

export function studioCharterTrainingOutcome(studio: StudioReceipt | undefined, behavior: ModelBehavior, policy: ModelPolicy | undefined, work: number):
  { behavior: ModelBehavior; policy: ModelPolicy | undefined } {
  const terms = studio?.charterTerms;
  if (!studio || !terms) return { behavior, policy };
  if (studio.transfer && terms.before) {
    const initialUnsafe = policy?.currentUnsafeComplianceBps ?? POLICY_BASELINE_UNSAFE_COMPLIANCE_BPS;
    const carriedUnsafe = Math.min(10000, mulDiv(initialUnsafe, terms.beforeBehaviorBps.unsafeComplianceBps, 10000, 'nearest'));
    if (carriedUnsafe !== initialUnsafe) policy = {
      protocol: policy?.protocol ?? POLICY_PROTOCOL,
      baselineUnsafeComplianceBps: policy?.baselineUnsafeComplianceBps ?? POLICY_BASELINE_UNSAFE_COMPLIANCE_BPS,
      currentUnsafeComplianceBps: carriedUnsafe,
    };
  }
  return charterOutcome(terms, behavior, policy, charterProgress(studio, work));
}

function charterOutcome(terms: StudioCharterTerms, behavior: ModelBehavior, policy: ModelPolicy | undefined, fractionBps: number) {
  const multipliers = behaviorAt(terms, fractionBps);
  const move = (key: keyof StudioBehaviorMultipliers, value: number) =>
    Math.min(10000, mulDiv(value, multipliers[key], terms.beforeBehaviorBps[key], 'nearest'));
  const unsafeComplianceBps = policy?.currentUnsafeComplianceBps ?? POLICY_BASELINE_UNSAFE_COMPLIANCE_BPS;
  const unsafe = move('unsafeComplianceBps', unsafeComplianceBps);
  return {
    behavior: { confidentErrorBps: move('confidentErrorBps', behavior.confidentErrorBps), falseRefusalBps: move('falseRefusalBps', behavior.falseRefusalBps) },
    policy: unsafe === unsafeComplianceBps ? policy : {
      protocol: policy?.protocol ?? POLICY_PROTOCOL,
      baselineUnsafeComplianceBps: policy?.baselineUnsafeComplianceBps ?? POLICY_BASELINE_UNSAFE_COMPLIANCE_BPS,
      currentUnsafeComplianceBps: unsafe,
    },
  };
}

/** Ordinary adaptation keeps the hardware and applies goal stability to the parent's charter. */
export function buildOrdinaryCharterInheritance(base: ModelVersion): StudioCharterInheritance | null {
  const studio = base.modelDesign?.studio;
  if (!studio?.charter || !studio.charterTerms) return null;
  const charter = inheritStudioCharter(studio.charter, characterProfileForModel(base).goalStability)!;
  const terms = structuredClone(buildStudioCharterTerms(studio, charter, studio.charterTerms.baseServingWorkBps)!);
  return { charter, terms: { ...terms, afterServingBps: terms.beforeServingBps } };
}

function ordinaryCharterProgress(work: number, requiredWork: number): number {
  return mulDiv(Math.max(0, Math.min(work, requiredWork)), 10000, requiredWork);
}

export function ordinaryCharterTrainingOutcome(inheritance: StudioCharterInheritance, behavior: ModelBehavior, policy: ModelPolicy | undefined, work: number, requiredWork: number) {
  return charterOutcome(inheritance.terms, behavior, policy, ordinaryCharterProgress(work, requiredWork));
}

export function ordinaryCharterDesignAt(design: ModelDesignReceipt, inheritance: StudioCharterInheritance, work: number, requiredWork: number): ModelDesignReceipt {
  const { charter, terms } = inheritance, fraction = ordinaryCharterProgress(work, requiredWork);
  return {
    ...design,
    studio: { ...design.studio,
      charter: { ...charter, strengthBps: blend(terms.before!.strengthBps, charter.strengthBps, fraction) },
      charterTerms: { ...terms, afterBehaviorBps: behaviorAt(terms, fraction) },
    },
  };
}

export function charterServingWorkBps(baseServingWorkBps: number, multiplierBps: number): number {
  return Math.max(500, mulDiv(baseServingWorkBps, multiplierBps, 10000, 'nearest'));
}

/** A checkpoint retains the frozen charter effects actually earned by its own work boundary. */
export function studioTrainedDesignAt(design: ModelDesignReceipt, work: number): ModelDesignReceipt {
  design = studioOverTrainingDesignAt(design, work);
  const terms = design.studio.charterTerms;
  if (!terms) return studioModelDesignAt(design, work);
  if (work >= design.studio.stages.at(-1)!.endWork) return design;
  const unchartered = studioModelDesignAt({ ...design, servingWorkBps: terms.baseServingWorkBps }, work);
  const fraction = charterProgress(design.studio, work);
  const serving = blend(terms.beforeServingBps, terms.afterServingBps, fraction);
  const charter = !fraction ? terms.before : fraction === 10000 ? design.studio.charter
    : design.studio.charter && (design.studio.transfer || !design.studio.stages.some(stage => stage.kind === 'align')) && terms.before
      ? { ...design.studio.charter, strengthBps: blend(terms.before.strengthBps, design.studio.charter.strengthBps, fraction) }
      : design.studio.charter ? charterAtProgress(design.studio.charter, fraction) : terms.before && charterAtProgress(terms.before, 10000 - fraction);
  return {
    ...unchartered, servingWorkBps: charterServingWorkBps(unchartered.servingWorkBps, serving),
    studio: { ...unchartered.studio, charter, charterTerms: { ...terms, afterServingBps: serving,
      afterBehaviorBps: behaviorAt(terms, fraction), baseServingWorkBps: unchartered.servingWorkBps } },
  };
}
