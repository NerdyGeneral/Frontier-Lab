import type { GameState, TrainingRun } from '../contracts/types';
import type { ModelDesignReceipt } from '../contracts/model-design';
import { mulDiv } from './math';

/* Lab records gain, in content version 1.0.0-alpha.3, the values the lab validators used to
 * recompute from the live tables. This fills them on an alpha.2 state. Every number below is
 * a copy of what alpha.2 charged or used; it must never be edited, so that this step gives
 * the same result however the live tables change later. */

/** Setup fee of each training recipe in alpha.2, in cents. */
const ALPHA_2_RECIPE_FEE_CENTS: Readonly<Record<string, number>> = {
  'compact-conversation-adaptation': 0, 'document-adaptation': 0, 'coding-tools-adaptation': 0, 'medium-foundation': 2_000_000,
  'large-foundation': 7_000_000, 'support-desk': 50_000, 'document-extractor': 120_000, 'tool-dispatcher': 180_000,
  'compact-foundation': 800_000, 'compact-distillation': 200_000, 'behavior-reliability': 0, 'calibration-curriculum': 0,
  'planner-curriculum': 0, 'policy-boundary-discrimination': 0, 'policy-conservative-refusal': 0, 'targeted-synthetic': 100_000,
};
/** Largest profile adjustment of each training profile in alpha.2, in bps. */
const ALPHA_2_PROFILE_VARIANCE_BPS: Readonly<Record<string, number>> = { stable: 100, balanced: 300, ambitious: 500 };
/** Entry fee of each research program in alpha.2, in cents. */
const ALPHA_2_RESEARCH_FEE_CENTS: Readonly<Record<string, number>> = {
  R1: 100_000, R2: 200_000, R3: 150_000, R4: 400_000, R5: 400_000, R6: 300_000, R7: 400_000, R8: 500_000, R9: 500_000, R10: 600_000,
  R11: 800_000, R12: 800_000, R13: 1_000_000, R14: 1_200_000, R15: 1_000_000, R16: 1_500_000, R1A: 150_000, R1B: 250_000, R2A: 100_000,
  R3B: 100_000, R4B: 100_000, R4C: 300_000, R5A: 300_000, R6A: 100_000, R7A: 100_000, R8A: 100_000, R8B: 600_000, R9A: 100_000,
  R10A: 150_000, R11A: 300_000, R12A: 100_000, S1: 600_000, S2: 900_000, S3: 700_000, S4: 1_100_000, S5: 1_400_000, S6: 2_200_000,
  D1: 85_000, D2: 220_000, D3: 420_000, D4: 550_000, D5: 260_000, D6: 850_000, M1: 180_000, M2: 420_000, M3: 1_200_000, M4: 300_000,
  M5: 1_600_000, M6: 600_000, M7: 1_400_000, M8: 420_000, M9: 650_000, M10: 480_000, M11: 800_000, M12: 350_000, M13: 180_000,
  A1: 700_000, A2: 480_000, A3: 800_000, A4: 1_400_000, A5: 320_000, A6: 450_000, A7: 850_000, A8: 1_000_000, A9: 280_000,
  A10: 650_000, A11: 950_000, A12: 1_300_000,
};
/** Synthetic generation terms in alpha.2. */
const ALPHA_2_SYNTHETIC = { generationWorkPerMlWeek: 16_000_000_000, maximumWeeklyStaff: 1_000_000_000, trainingEvidence: 40 } as const;

/** The custom design setup fee of alpha.2 (getModelDesignForecast), from the saved design receipt. */
function alpha2CustomDesignFeeCents(receipt: ModelDesignReceipt): number {
  const spec = receipt.spec, sizeB = spec.parameterMillions / 1000, sparse = spec.sparsityBps / 10000;
  const customizedFee = mulDiv(Math.round((spec.mode === 'foundation' ? 50000 + sizeB * 15000 : 15000 + sizeB * 2000) * (1 + sparse * 0.2)),
    receipt.customization?.effects.setupFeeBps ?? 10000, 10000, 'nearest');
  return receipt.system ? mulDiv(customizedFee, receipt.system.effects.setupFeeBps, 10000, 'nearest') : customizedFee;
}

function ledgerAmount(state: GameState, factId: string): number | undefined {
  return state.slices.company.ledger.find(fact => fact.id === factId && fact.kind === 'expense')?.amountCents;
}

function backfillTrainingPlan(state: GameState, run: TrainingRun): void {
  const plan = run.plan; if (!plan) return;
  // alpha.2 required requiredWork = focus work + replay work + curriculum work, and focus work =
  // nominal work - cleanup saving, so both follow from the run's own saved records.
  plan.focusWorkCUw ??= run.requiredWork - (plan.replay?.replayWorkCUw ?? 0) - (plan.curriculum?.replayWorkCUw ?? 0);
  plan.nominalFocusWorkCUw ??= plan.focusWorkCUw + (plan.deduplication?.savedWorkCUw ?? 0);
  plan.varianceBps ??= plan.profileApplied ? ALPHA_2_PROFILE_VARIANCE_BPS[plan.profile] ?? 0 : 0;
  plan.feeCents ??= ledgerAmount(state, run.id + ':setup')
    ?? (plan.modelDesign ? alpha2CustomDesignFeeCents(plan.modelDesign) : ALPHA_2_RECIPE_FEE_CENTS[run.recipeId] ?? 0);
}

/** Fills, in place, the lab fields that content version 1.0.0-alpha.3 stores: each training
 * plan's focus work, profile variance and setup fee; each research project's entry fee; each
 * data revision's quality gain; and each synthetic job's supervision rate, weekly staff cap and
 * minimum accepted units. Safe on a state that holds none of these records. */
export function backfillAlpha3Lab(state: GameState): void {
  for (const run of Object.values(state.slices.models.trainingRuns ?? {})) backfillTrainingPlan(state, run);
  for (const project of Object.values(state.slices.research.projects ?? {})) {
    project.feeCents ??= ledgerAmount(state, project.id + ':fee') ?? ALPHA_2_RESEARCH_FEE_CENTS[project.researchId] ?? 0;
  }
  const packets = state.slices.data.packets ?? {};
  for (const packet of Object.values(packets)) {
    if (!packet.parentPacketId || packet.qualityGainBps !== undefined) continue;
    const parent = packets[packet.parentPacketId];
    packet.qualityGainBps = parent ? Math.max(0, packet.qualityBps - parent.qualityBps) : 0;
  }
  for (const job of Object.values(state.slices.data.syntheticJobs ?? {})) {
    job.generationWorkPerMlWeek ??= ALPHA_2_SYNTHETIC.generationWorkPerMlWeek;
    job.weeklyStaffCap ??= ALPHA_2_SYNTHETIC.maximumWeeklyStaff;
    job.minimumAccepted ??= ALPHA_2_SYNTHETIC.trainingEvidence;
  }
}
