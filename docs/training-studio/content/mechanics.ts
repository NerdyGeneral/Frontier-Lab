/**
 * Mechanics beyond the Standalone, the experimental track, and its catalogue.
 * Destination: src/content/training-studio-mechanics.ts (recommended rows only); the catalogue's
 * rejected and later rows stay in the design document.
 */
import type { DesignDomain } from './types';

const U = 1_000_000_000;

/** Emergent quirks (MODEL_AND_AI_DESIGN.md 9.4). Drawn once when a studio-trained version is created:
 * draw key 'quirk:' + identityFingerprint. Effects apply from the first week; discovery only reveals them. */
export const QUIRK_RULES = {
  baseChanceBps: 1500,
  /** Added chance per condition. */
  ambitiousProfileBps: 1000, reinforceStageBps: 800, compressStageBps: 500, mergedModelBps: 2000, experimentalPrototypeBps: 10000,
  redTeamStageBps: -600, maxChanceBps: 10000,
  /** Customers find a quirk after this many weeks of paid service with at least this many exchanges a week (chance per week). */
  customerDiscoveryChanceBps: 1500, customerDiscoveryMinExchanges: 5000,
} as const;
export type QuirkId = 'sycophancy' | 'tool-overreach' | 'hidden-talent' | 'context-drift' | 'reward-shortcut' | 'brittle-refusals';
export const QUIRKS: readonly { id: QuirkId; name: string; weight: number; revealedBy: readonly ('character-audit' | 'probe' | 'customers' | 'capability-report')[]; effect: string; numbers: Record<string, number> }[] = [
  { id: 'sycophancy', name: 'Agrees too readily', weight: 3, revealedBy: ['probe', 'customers'],
    effect: 'False refusals x0.8 but confident errors x1.3 on professional and business traffic.', numbers: { falseRefusalBps: 8000, confidentErrorBps: 13000 } },
  { id: 'tool-overreach', name: 'Reaches for write tools', weight: 2, revealedBy: ['character-audit', 'probe'],
    effect: 'Bounded agent overreach threshold x1.5; corrigibility measured -800.', numbers: { overreachBps: 15000, corrigibilityDeltaBps: -800 } },
  { id: 'hidden-talent', name: 'Hidden talent', weight: 2, revealedBy: ['capability-report', 'probe'],
    effect: 'One random weighted skill +300 above its forecast (a good surprise). Draw key quirk-skill:<fingerprint>.', numbers: { skillDeltaBps: 300 } },
  { id: 'context-drift', name: 'Loses the thread', weight: 2, revealedBy: ['probe', 'customers'],
    effect: 'Retention x0.9 (getAISystemMetrics), which hurts the Continuity workload.', numbers: { retentionBps: 9000 } },
  { id: 'reward-shortcut', name: 'Games its checks', weight: 2, revealedBy: ['character-audit', 'probe'],
    effect: 'Verified completion -500 on the Verified workload; strategy measured +300 (it looks clever).', numbers: { verifiedDeltaBps: -500, strategyDeltaBps: 300 } },
  { id: 'brittle-refusals', name: 'Brittle refusals', weight: 1, revealedBy: ['probe', 'customers'],
    effect: 'Unsafe compliance x1.5 on adversarial policy cases only.', numbers: { adversarialUnsafeBps: 15000 } },
];

/** Interpretability probes (9.3). A paid suite like character-audit-1. */
export const PROBE_SUITE = {
  id: 'interpretability-probe-1', name: 'Interpretability probe', workCUw: 3 * U, researchStaff: U, requiredResearch: 'T11',
  /** Chance to reveal a present quirk = 10000 - opacity x 6000 / 10000 (opacity 0: certain; 9900: 41%). One probe per exact version. */
  revealBaseBps: 10000, opacityPenaltyBps: 6000,
  /** After a probe, the character forecast range shrinks to +-100 bps. */
  narrowedRangeBps: 100,
} as const;

/** Model merging (9.2). */
export const MERGE_RULES = {
  researchId: 'T12', feeBaseCents: 25_000, feePerBillionCents: 2_000, mergeWorkCUw: 2 * U,
  /** merged skill = max(a, b) - floor(|a - b| x 2500 / 10000) - interference; interference uniform 0..400 (key 'merge:' + both fingerprints sorted). */
  gapLossBps: 2500, maxInterferenceBps: 400,
  /** reliability = min(a, b); behaviour = mean, rounded toward the worse value; charter strength = min. */
} as const;

/** Cross-architecture transfer (9.5). */
export const TRANSFER_RULES = {
  researchId: 'T13', anchorShareBps: 5000, conversionWorkBps: 11500, setupFeeBps: 11000,
  /** The new foundation's anchor per core skill = max(today's anchor, source score x 5000 / 10000). Source quirks carry over. */
} as const;

/** Benchmark tuning (9.6): specified for completeness, not recommended. */
export const BENCHMARK_TUNING = { maxMeasuredBonusBps: 500, realPenaltyPerBonusBps: 6000 } as const;

/** Experimental track (section 12). Trial methods are release 1.2's (1.2 SPEC 5.4-5.5), reused unchanged. */
export const EXPERIMENT_RULES = {
  /** Truth is drawn once when the research completes: key 'experiment:' + companyId + ':' + researchId. */
  outcomes: [
    { id: 'strong', chanceBps: 2500, effectScaleBps: 13000 },
    { id: 'as-forecast', chanceBps: 5000, effectScaleBps: 10000 },
    { id: 'weak', chanceBps: 2500, effectScaleBps: 5000 },
  ],
  /** Forecast range on every number the prototype changes: +-(30% of its effect) until proven. */
  prototypeRangeBps: 3000,
  /** A prototype design can be trained, evaluated and used for internal work; it cannot back a product, contract or slot. */
  trialThresholdFromForecast: 'metric skill of the trial = the option key skill; threshold = forecast x 9000 / 10000',
  /** What a failed bet leaves: a dataset and a discount on the next bet in the same line. */
  failure: { trialLogBehaviourUnits: 60, trialLogQualityBps: 8000, nextBetStaffDiscountBps: 2500 },
  /** A weak truth that is proven still becomes an ordinary option, at its weak numbers. */
} as const;

export type Verdict = 'now' | 'now-experimental' | 'later' | 'reject';
export interface CatalogueRow {
  id: string; kind: 'design' | 'method'; name: string; what: string; pros: string; cons: string;
  suits: string; needs: string; hiddenTrait: string; verdict: Verdict; release: string;
}
/** The experimental catalogue (section 12.3). */
export const EXPERIMENTAL_CATALOGUE: readonly CatalogueRow[] = [
  { id: 'state-space', kind: 'design', name: 'State-space', what: 'Sequence layers without attention.', pros: 'Cheap training and serving; long context at half price.', cons: 'Misremembers exact text; no images.', suits: 'Continuity, high-volume chat', needs: 'T2; A5, M2', hiddenTrait: 'context-drift more likely', verdict: 'now', release: 'Studio stage 3 (ordinary option)' },
  { id: 'neuro-symbolic', kind: 'design', name: 'Neuro-symbolic', what: 'A network paired with a rule engine that checks answers.', pros: 'Fewest confident errors, lowest opacity, strong reasoning.', cons: 'Slow, expensive to train, weak chat, needs tool data.', suits: 'Verified analysis, assurance, business documents', needs: 'T5; A11, M8, R10', hiddenTrait: 'reward-shortcut', verdict: 'now-experimental', release: 'Studio stage 6' },
  { id: 'retrieval-native', kind: 'design', name: 'Retrieval-native', what: 'A small model that answers from a large knowledge store it looks up.', pros: 'Cheap, current, few confident errors on documents.', cons: 'Store upkeep every week; weak novel reasoning.', suits: 'Business documents, support desks', needs: 'T16; R6, R6A', hiddenTrait: 'context-drift when the store is stale', verdict: 'now-experimental', release: 'Studio stage 6' },
  { id: 'diffusion', kind: 'design', name: 'Diffusion-style parallel generation', what: 'Generates a whole answer in parallel refinements.', pros: 'Fast; strong images.', cons: 'Weak long reasoning and tool use.', suits: 'Visual assistant, responsive workload', needs: 'Multimodal products that do not exist yet', hiddenTrait: 'brittle-refusals', verdict: 'later', release: 'With more kinds of model (release after 1.4)' },
  { id: 'deliberative', kind: 'design', name: 'Deliberative latent reasoning', what: 'Thinks in hidden steps before answering.', pros: 'Top reasoning.', cons: 'Slow and costly per request.', suits: 'Verified analysis', needs: 'Already covered: adaptive system (A9-A12) plus deep layers (T6)', hiddenTrait: 'reward-shortcut', verdict: 'reject', release: 'Covered by existing options' },
  { id: 'swarm', kind: 'design', name: 'Modular swarm', what: 'Many small specialists that coordinate.', pros: 'Cheap; upgrade piece by piece.', cons: 'Coordination failures.', suits: 'Agents, developer API', needs: 'Systems built from several models (section 13.2)', hiddenTrait: 'tool-overreach', verdict: 'later', release: 'With compound systems (studio stage 8)' },
  { id: 'on-the-job', kind: 'design', name: 'Continual on-the-job learner', what: 'Keeps learning from live traffic without retraining.', pros: 'Adapts to customers.', cons: 'Drift; hard to certify.', suits: 'Continuity casework', needs: '1.1 incidents, 1.4 certification', hiddenTrait: 'sycophancy', verdict: 'later', release: '1.4' },
  { id: 'world-model', kind: 'design', name: 'World model', what: 'Learns by simulating environments.', pros: 'Planning, robots, sandboxes.', cons: 'Poor chat; huge data needs.', suits: 'Sandboxes, robots', needs: '1.3 sandboxes and robots', hiddenTrait: 'reward-shortcut', verdict: 'later', release: '1.3' },
  { id: 'neuromorphic', kind: 'design', name: 'Neuromorphic', what: 'Spiking networks on custom low-power chips.', pros: 'Tiny power bill.', cons: 'Needs your own chips.', suits: 'Edge, private appliance', needs: '1.3 chips (S6, fabs)', hiddenTrait: 'context-drift', verdict: 'later', release: '1.3' },
  { id: 'self-modifying', kind: 'design', name: 'Self-modifying', what: 'Changes its own weights and design.', pros: 'Improves itself.', cons: 'Alignment and containment risk.', suits: 'Research assistant', needs: '1.4 containment, 1.6/1.7 singularity', hiddenTrait: 'tool-overreach', verdict: 'later', release: '1.6' },
  { id: 'late-families', kind: 'design', name: 'Photonic, self-organizing, distributed, stellar', what: 'The Standalone era 4-7 families.', pros: 'Cheapest training and serving of all.', cons: 'Need era 4-7 hardware.', suits: 'Late game', needs: 'arch4-arch7, hardware tiers H4-H7', hiddenTrait: '-', verdict: 'later', release: '1.5 / 1.7 (eras)' },
  { id: 'self-play', kind: 'method', name: 'Self-play in sandboxes', what: 'The model trains against copies of itself in simulated tasks.', pros: 'Skills beyond the data.', cons: 'Reward hacking.', suits: 'Agents, coding', needs: '1.3 sandboxes', hiddenTrait: 'reward-shortcut', verdict: 'later', release: '1.3' },
  { id: 'teacher-curricula', kind: 'method', name: 'Model-teaches-model curricula', what: 'Your models write training data for the next.', pros: 'Cheap data.', cons: 'Quality falls each generation.', suits: 'Any', needs: 'Exists: S2 synthetic curriculum (src/content/wave26-synthetic.ts)', hiddenTrait: '-', verdict: 'now', release: 'Studio stage 4: generation decay rule on synthetic packets' },
  { id: 'debate', kind: 'method', name: 'Debate training', what: 'Two models argue; a judge rewards the truthful one.', pros: 'Truthfulness.', cons: 'Two models of serving compute; slow.', suits: 'Assurance', needs: 'Systems from several models', hiddenTrait: 'sycophancy', verdict: 'later', release: 'Studio stage 8' },
  { id: 'architecture-search', kind: 'method', name: 'Automated architecture search', what: 'Compute searches the design space for you.', pros: 'Finds unusual designs.', cons: 'A compute sink with unpredictable results.', suits: 'Rich labs', needs: 'Nothing new', hiddenTrait: '-', verdict: 'reject', release: 'It plays the game for the player' },
  { id: 'over-training', kind: 'method', name: 'Over-training gamble', what: 'Keep training far past the efficient point hoping for a late jump.', pros: 'A possible jump in one skill.', cons: 'May never come.', suits: 'Frontier generalist', needs: 'T14', hiddenTrait: '-', verdict: 'now-experimental', release: 'Studio stage 6' },
  { id: 'test-time', kind: 'method', name: 'Test-time adaptation', what: 'Fine-tune briefly per customer request batch.', pros: 'Better on unusual work.', cons: 'Serving cost; unpredictable.', suits: 'Business documents', needs: 'Adapters (R4B) and per-customer models', hiddenTrait: 'context-drift', verdict: 'later', release: 'With per-customer models' },
  { id: 'unlearning', kind: 'method', name: 'Unlearning and model editing', what: 'Remove a known flaw from a finished model without retraining.', pros: 'Cheap fix for a quirk.', cons: 'Side effects on nearby skills.', suits: 'Any model with a found quirk', needs: 'T17; T11', hiddenTrait: 'new quirk 20%', verdict: 'now-experimental', release: 'Studio stage 6' },
  { id: 'private-data', kind: 'method', name: 'Training on customers\' private data in place', what: 'Train inside a customer\'s machines.', pros: 'Data you cannot buy.', cons: 'Legal and privacy exposure.', suits: 'Business, private appliance', needs: '1.4 law; S4 appliance', hiddenTrait: '-', verdict: 'later', release: '1.4' },
];

/** Full numbers for the recommended experimental rows (section 12.4). */
export const RETRIEVAL_NATIVE = {
  researchId: 'T16', requires: ['R6', 'R6A', 'T1'], feeCents: 900_000,
  /** Applied like a backbone row on top of the chosen backbone: */
  effects: { residentMemoryBps: 6000, hardwareServingBps: 7500, computeIntensityBps: 8500, skillBps: { documents: 10600, reasoning: 8500, coding: 9000 } as Partial<Record<DesignDomain, number>> },
  confidentErrorBps: 6000,
  /** The store: memory per account-free index and weekly upkeep (as retrieval installs, src/content/wave3-commerce.ts). */
  storeMemoryMU: 2 * U, upkeepDataStaffPerWeek: U / 4,
  /** Short upkeep scales the documents bonus and the confident-error cut by freshness (businessCredits style). */
} as const;
export const OVER_TRAINING = {
  researchId: 'T14', extraBudgetBps: 5000,
  /** At completion a draw (key 'overtrain:' + run identity) decides: jump (3000) +600 on the top skill's target and ceiling; else nothing. */
  jumpChanceBps: 3000, jumpBps: 600,
} as const;
export const MODEL_EDIT = {
  researchId: 'T17', requires: ['T11', 'R4B'], feeCents: 50_000, workCUw: 2 * U,
  /** Removes one revealed quirk; every weighted skill loses 0..150 (key 'edit:' + fingerprint); 2000 chance of a new quirk. */
  maxSideEffectBps: 150, newQuirkChanceBps: 2000,
} as const;
