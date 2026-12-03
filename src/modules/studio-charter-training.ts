import { POLICY_BASELINE_UNSAFE_COMPLIANCE_BPS, POLICY_PROTOCOL } from '../content/wave11-policy';
import type { ModelDesignReceipt } from '../contracts/model-design';
import type { CharterReceipt } from '../contracts/studio-character';
import type { StudioBehaviorMultipliers, StudioCharterTerms, StudioReceipt } from '../contracts/training-studio';
import type { ModelBehavior } from '../contracts/wave2-lab';
import type { ModelPolicy } from '../contracts/wave11-policy';
import { mulDiv } from '../core/math';
import { charterAtProgress, studioCharterBehaviorBps, studioCharterEffects } from './studio-character';
import { stageFraction, studioModelDesignAt } from './studio-curriculum';

export function buildStudioCharterTerms(parent: StudioReceipt | undefined, charter: CharterReceipt | null, baseServingWorkBps: number): StudioCharterTerms | null {
  const before = parent?.charter ?? null;
  if (!before && !charter) return null;
  return {
    before,
    beforeBehaviorBps: parent?.charterTerms?.afterBehaviorBps ?? studioCharterBehaviorBps(null),
    afterBehaviorBps: studioCharterBehaviorBps(charter),
    beforeServingBps: parent?.charterTerms?.afterServingBps ?? 10000,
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

export function studioCharterTrainingOutcome(studio: StudioReceipt | undefined, behavior: ModelBehavior, policy: ModelPolicy | undefined, work: number):
  { behavior: ModelBehavior; policy: ModelPolicy | undefined } {
  const terms = studio?.charterTerms;
  if (!studio || !terms) return { behavior, policy };
  const multipliers = behaviorAt(terms, charterProgress(studio, work));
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

export function charterServingWorkBps(baseServingWorkBps: number, multiplierBps: number): number {
  return Math.max(500, mulDiv(baseServingWorkBps, multiplierBps, 10000, 'nearest'));
}

/** A checkpoint retains the frozen charter effects actually earned by its own work boundary. */
export function studioTrainedDesignAt(design: ModelDesignReceipt, work: number): ModelDesignReceipt {
  const terms = design.studio.charterTerms;
  if (!terms) return studioModelDesignAt(design, work);
  if (work >= design.studio.stages.at(-1)!.endWork) return design;
  const unchartered = studioModelDesignAt({ ...design, servingWorkBps: terms.baseServingWorkBps }, work);
  const fraction = charterProgress(design.studio, work);
  const serving = blend(terms.beforeServingBps, terms.afterServingBps, fraction);
  const charter = !fraction ? terms.before : fraction === 10000 ? design.studio.charter
    : design.studio.charter && !design.studio.stages.some(stage => stage.kind === 'align') && terms.before
      ? { ...design.studio.charter, strengthBps: blend(terms.before.strengthBps, design.studio.charter.strengthBps, fraction) }
      : design.studio.charter ? charterAtProgress(design.studio.charter, fraction) : terms.before && charterAtProgress(terms.before, 10000 - fraction);
  return {
    ...unchartered, servingWorkBps: charterServingWorkBps(unchartered.servingWorkBps, serving),
    studio: { ...unchartered.studio, charter, charterTerms: { ...terms, afterServingBps: serving,
      afterBehaviorBps: behaviorAt(terms, fraction), baseServingWorkBps: unchartered.servingWorkBps } },
  };
}
