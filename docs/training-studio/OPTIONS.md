> Superseded: these eleven options are folded into the layers of the combined design,
> [docs/MODEL_AND_AI_DESIGN.md](../MODEL_AND_AI_DESIGN.md). This file is kept as history.

# Training studio: proposed new training options

Status: proposal for the author. Nothing here is implemented. Every option changes game balance, so
each needs an explicit decision. Class B items from [GAP.md](GAP.md) are covered first where they are
worth having, then extensions in the same spirit.

Conventions. Money is integer cents, rates are basis points (10000 = 100%), work is CUw scaled by
`RESOURCE_SCALE`. "Forecast" means `getModelDesignForecast` (`src/modules/model-design.ts`) for custom
designs and `buildTrainingPlan` (`src/modules/lab-planner.ts`) for guided methods; "earned" means
`finiteOutcome` (`src/modules/lab-math.ts`) inside `expectedTrainingOutcome` (`lab-planner.ts`). New
spec fields are optional and absent on every existing save, so old models, receipts and training
identities are unchanged; validators check bounds only and never compare saved records with content
tables (house rule 9 in START_HERE.md).

Files under parallel edit today (validator refactor: `src/core/validation.ts`, `src/core/snapshot.ts`,
`src/contracts/types.ts` ModelVersion, model creation in `src/modules/lab.ts`,
`applied-research.ts`, `model-design-training.ts`; rival cash crisis: `src/core/cash-crisis.ts`,
`src/modules/company.ts`, `src/modules/rivals.ts`) are named per option: those options should wait
until that work lands.

Every option below is shown by readouts that now exist: the skill bars, **What limits each skill**,
**What each design choice changes**, **Progress by checkpoint**, **Value & time** and **Run checks**.

---

## 1. Post-training share (Standalone SO16)

**Decision.** How much of the budget goes to broad learning versus finishing the model for its main
job and its behaviour. Broad learning raises every targeted skill; finishing raises the top-weighted
skill and reliability. There is no strictly better setting: at a small budget finishing wins, at a large
budget broad learning wins, and a broad mix gains little from finishing.

**Choices.** `postTrainingBps` ∈ {1000, 2000 (default, equals today), 3500, 5000}.

**Rules** (in `getModelDesignForecast`, after `computeRatio` is computed):
- `computeRatio × (10000 − 35 × (post − 2000) / 100) / 10000` (−5.25% at 3500, −10.5% at 5000, +3.5% at 1000).
- For the skill with the highest data-mix weight (ties: `DESIGN_DOMAINS` order), the target gets
  `+ (post − 2000) × 6 / 100` bps (+90 at 3500, +180 at 5000, −60 at 1000), capped at its ceiling.
- `reliabilityTargetBps + (post − 2000) × 5 / 100` (+75 at 3500, +150 at 5000, −50 at 1000), capped at 9950.
- Response-style training (`customizationBehaviorOutcome`, `model-customization.ts`) earns
  `min(10000, post × 2)` bps of its change instead of the full change at 5000 and above; below 2000 it
  earns `post × 5` bps (half at 1000).
The earned score still passes through `finiteOutcome`, so evidence and quality limit it as today.

**Unlock.** R5 Preference tuning for 3500 and 5000; 1000 needs no research. Evidence: post ≥ 3500
needs 100 behaviour units in the corpus (same threshold as the reliability evidence in
`expectedTrainingOutcome`).

**Rivals.** `rivalSystemsDesign` (`src/modules/rival-systems.ts`): the checked-reasoning design uses
3500; others keep 2000. Rival adaptations in a style that prizes reliability use 3500.

**Readout.** What each design choice changes (top skill +, other skills −, reliability +); Progress by
checkpoint.

**Exploit checks.** Capped at ceilings; part of the spec, so it is in the training identity
(`buildCustomTrainingPlan` hashes `engineeringChoices`): repeating a plan with another share is a new
plan but cannot stack, because targets are absolute. No refund path.

**Files and size.** `contracts/model-design.ts` (optional field), `modules/model-design.ts` (shape,
forecast), `modules/model-customization.ts` (behaviour share), designer control, validator bound.
**M.** The new bound belongs to the design validator called from `src/core/validation.ts`: wait for
the validator refactor.

**Expansion.** 1.4 charters use post-training compute as strength in the Standalone; 1.4 SPEC §3.2
replaces that with evidence. Ship this first, and let 1.4 read `postTrainingBps` if it wants.

## 2. Specialist push (Standalone SO17, SO12 Specialized)

**Decision.** Concentrate a run on one skill at the expense of the others, beyond what the data mix
does. A real trade: a focused product (support desk, coding API) earns more from one skill; a general
chat product loses.

**Choices.** `specializationBps` ∈ {0, 2500, 5000, 7500}, only when one skill has at least 40% of the mix.

**Rules** (forecast): focus skill target `× (10000 + 12 × s / 100) / 10000` (+9% at 7500), capped at
its ceiling; every other targeted skill `× (10000 − 6 × s / 100) / 10000` (−4.5% at 7500); evidence
demand for the focus skill `requiredEvidence × (10000 + 20 × s / 100) / 10000` (+15%). Training work is
unchanged.

**Unlock.** Any one specialist objective (M8–M11) completed, plus a held-out capability report on one of
your models scoring ≥ 50 in the focus skill (evidence, not cash).

**Rivals.** Rivals whose campaign targets one segment set 5000 on that segment's skill.

**Readout.** What limits each skill (higher target, more examples needed); skills bars (others fall).

**Exploit checks.** The penalty applies to the same run, so alternating specialists cannot accumulate:
each adaptation moves skills toward absolute targets and a falling skill loses a quarter of the gap
(`continuedScore`). Cap at ceiling.

**Files and size.** `model-design.ts` (forecast), advanced evidence in `advanced-skills.ts`, contract
field, designer control. **S–M.** Validator bound: wait for the refactor.

## 3. Training workspaces for custom designs (Frontier Lab extension)

**Decision.** Memory versus time: recompute activations to fit a run into a smaller GPU pool, or use
large batches to finish sooner on a big pool. Today only guided methods offer it.

**Choices.** None, `recompute`, `large-batch` from `TRAINING_WORKSPACES`
(`src/content/model-designs.ts`): recompute memory 7500 bps, work 12500 bps; large batches memory
15000 bps, work 8500 bps.

**Rules.** Apply the existing multipliers to `requiredMemory` and `workCUw` in
`buildCustomTrainingPlan`, exactly as `buildTrainingPlan` does. Targets are computed from the chosen
budget before the workspace, so the score is unchanged and only time and memory move (today's
guided rule).

**Unlock.** D5 and D6 (existing).

**Rivals.** Rival custom foundations use `large-batch` when their largest pool has 1.5× the memory.

**Readout.** Run checks (memory), Value & time (weeks), Costs & time.

**Exploit checks.** Large batches cut work 15%: the fee is computed from the budget, not the work, so
the fee is unchanged; memory +50% is the price. Identity includes the workspace.

**Files and size.** `validateCustomTrainingOptions` rejects `workspace` today and
`buildCustomTrainingPlan` must apply it: both in `model-design-training.ts` (parallel edit).
**S** once that file is free.

## 4. Skill replay in custom adaptations (Standalone SO18, SO12 Continual)

**Decision.** Protect a skill the new focus would erode, at the cost of training work. Guided methods
already have one-skill replay and two-skill curricula (R4C); custom adaptations cannot use them.

**Choices.** Existing `REPLAY_RULES.sharesBps` {2500, 5000} and a replay dataset; or the two-skill
curriculum.

**Rules.** Reuse `createTrainingReplayReceipt` / `createTrainingCurriculumReceipt` and
`applyReplayOutcome` / `applyCurriculumOutcome` (`replay-curriculum.ts`, `training-curriculum.ts`)
on the custom plan: replay work is added to `requiredWork`, preserved floors apply after training.

**Unlock.** R4C plus the existing evidence rules (an Expanded capabilities report on the base).

**Rivals.** Rival adaptations that would lose more than 5 points in a skill their products sell add a
2500 replay share.

**Readout.** Skills bars (the protected skill no longer falls), Value & time (more work).

**Exploit checks.** Identical to guided replay (identity includes the replay corpus).

**Files and size.** `model-design-training.ts` (parallel edit), designer control. **M.**

## 5. Network shape (Standalone SO6–SO7: layers and heads)

**Decision.** Wide and shallow is cheaper to serve and better at conversation; deep is slower and
costlier but reasons better. It belongs to the foundation, like attention.

**Choices.** New customization field `shape` ∈ {`standard`, `wide`, `deep`}, foundation only:
- `wide`: computeIntensity 9200, hardwareServing 9000, latency (via serving) lower, skill conversation
  10300, documents 10200, reasoning 9500, coding 9700, setupFee 10500.
- `deep`: computeIntensity 11800, hardwareServing 11500, residentMemory 10500, skill reasoning 10700,
  coding 10400, longContext 10300, conversation 9800, setupFee 11500, evidence 11000.

**Rules.** Same path as every customization effect (`getCustomizationEffects`, applied in
`getModelDesignForecast`).

**Unlock.** New research M14 Wide networks (requires M1) and M15 Deep networks (requires M3), priced
like M1–M3.

**Rivals.** Rival style "efficiency" picks `wide`; "frontier" picks `deep`.

**Readout.** What each design choice changes; serving cost beside the skills.

**Exploit checks.** Multiplicative effects capped at 9950 like other ceilings; inherited by adaptations.

**Files and size.** `content/model-customization.ts`, `contracts/model-customization.ts`,
`modules/model-customization.ts` (shape check, research ids), research content, validator bound.
**M.** **Expansion.** 1.2 adds attention values `state-space` and `neuro-symbolic` (1.2 SPEC §4.3):
shape is orthogonal, but ship after 1.2's enum work to avoid two releases editing the same table.

## 6. Teacher-guided custom design (Standalone SO12 Distillation)

**Decision.** Use one of your strong models to lift one skill of a small model cheaply, at the cost of
serving compute for the teacher and of weight rights.

**Choices.** Teacher model (your own, tested) and one skill.

**Rules.** As guided distillation in `buildTrainingPlan`: the chosen skill's target becomes
`min(ceiling, teacher score − 500)`; teacher generation needs `4 × U × FAMILY_SERVING_MULTIPLIER × 
servingWork` serving CUw and the teacher's memory before training (`plan.teacher`).

**Unlock.** Existing: a capability evaluation of the teacher and inherited weight rights.

**Rivals.** Rivals with a strong released model distil an edge model for their API offer.

**Readout.** What limits each skill (higher target), Run checks (serving compute), Progress (teacher
stage in the live readout).

**Exploit checks.** Same as guided: student family limits the target; identity includes teacher and
skill; rights checked through the lineage.

**Files and size.** `model-design-training.ts` (parallel edit), contracts, designer. **L.**

## 7. Branch from a checkpoint (Standalone SO25)

**Decision.** After seeing the 50% checkpoint, change the plan's focus for the rest of the run instead
of starting over.

**What already exists.** A saved checkpoint is a model version, and a custom adaptation from it keeps its
architecture: this is already a branch. The missing part is the price: today it pays a full setup fee.

**Rules.** A custom adaptation whose base is a checkpoint of your own unfinished or finished run, with
the same datasets and family, pays `feeCents × 5000 / 10000` (half) and its budget defaults to the
remaining half of the source budget. Scores follow the existing adaptation rules (`parentScores`).

**Unlock.** R3 Checkpoint automation.

**Rivals.** Not used (rivals do not inspect checkpoints).

**Readout.** Progress by checkpoint (pick the branch point), Value & time.

**Exploit checks.** Only one discounted branch per source checkpoint (identity keyed by checkpoint id);
the discount needs identical datasets, so it cannot launder a new corpus.

**Files and size.** `model-design.ts` fee rule plus a designer shortcut. **S.**

## 8. Checkpoint schedule for custom designs (Frontier Lab extension)

**Decision.** More saved versions let you release or evaluate earlier, at a small compute cost.

**Choices.** Midpoint only (today) or every 25% (25/50/75%).

**Rules.** Reuse guided automated checkpoints (`buildTrainingPlan`): each extra checkpoint costs
`U / 4` CUw overhead; scores at each point are `expectedTrainingOutcome(run, work)`.

**Unlock.** R3 (existing).

**Rivals.** Rivals with a release campaign use 25% checkpoints.

**Readout.** Progress by checkpoint (more marked points), live run "next saved checkpoint".

**Exploit checks.** Checkpoints are immutable versions; overhead is metered.

**Files and size.** `model-design-training.ts` (parallel edit). **S.**

## 9. Learning schedule (Frontier Lab extension)

**Decision.** Front-load gains for a usable early checkpoint, or back-load for a better final model.

**Choices.** `schedule` ∈ {`even` (today), `early`, `late`}.

**Rules.** In `finiteOutcome`, the work progress `p = min(work, required) / required` becomes
`early: p' = p × (20000 − p) / 10000` (in bps; 50% work → 75% of the gain) with the final target
reduced by 200 bps; `late: p' = p² / 10000` (50% → 25%) with the final target raised by 150 bps,
capped at the ceiling. Evidence and quality limits are unchanged.

**Unlock.** R3 plus a completed run with a saved checkpoint (evidence the lab has used checkpoints).

**Rivals.** Release-pressed rivals pick `early`.

**Readout.** Progress by checkpoint shows the curve bending; What limits each skill shows the target.

**Exploit checks.** Final targets capped; schedule is in the identity.

**Files and size.** `lab-math.ts` (new parameter, default even), plan field, contracts, validator. **M.**

## 10. Run priority (Frontier Lab extension)

**Decision.** Rush one training run ahead of the lab's other development work (evaluations, data
preparation, other training) when a rival launch is near, and delay those.

**Choices.** `normal` (training request priority 40, today) or `rush` (priority 15).

**Rules.** The run's `WorkRequest.priority` in `labRequests`. Lower numbers are granted first: serving
(0) and deployments (10) still come first; rush moves the run ahead of evaluations (20), data
preparation (30) and other runs (40). One rushed run per company at a time.

**Unlock.** None by cash: needs a released product (so there is something to trade away).

**Readout.** Run checks (warning when products would be short), live run pace.

**Files and size.** `src/modules/lab.ts` (parallel edit). **S.** Wait for the validator work.

## 11. Profiles for custom designs (Frontier Lab extension)

**Decision.** Take a risk for a higher target: custom designs are fixed today.

**Choices.** `TRAINING_PROFILES` Stable (work 11000, variance 100), Balanced (variance 300), Ambitious
(work 14000, target +400, variance 500).

**Rules.** As guided: `savedAdjustments` drawn from the seed and plan identity; preview shows the range.

**Unlock.** R4 Efficient adaptation (existing gate for profiles).

**Readout.** Skill bars show a range; Run checks says the result has a range.

**Files and size.** `model-design-training.ts` (parallel edit). **S–M.**

---

## Not proposed

- Standalone families beyond 1.2 (Photonic, Self-organizing, Distributed, Stellar), larger size,
  context, passes and slot caps: scheduled in 1.2; eras 4–7 are live since alpha.16 (X-04 closed).
- Alignment recipe, constitution templates and weights: 1.4 charter (1.4 SPEC §3.2).
- Reinforced and Efficient recipes: 1.2 (`reinforced` objective; `learn` design modifier).
- Simulated loss and overfit risk: no mechanic in Frontier Lab; readouts only.

## Recommended first batch

Small, independent, all readable through readouts that exist now:

1. **Post-training share (#1)** — the Standalone's most-used dial; a clear small-budget versus
   large-budget trade-off.
2. **Specialist push (#2)** — gives focused products a real lever without new systems.
3. **Training workspaces for custom designs (#3)** — existing content and rules, memory versus time.
4. **Checkpoint schedule for custom designs (#8)** — existing rule; pairs with Progress by checkpoint.
5. **Branch from a checkpoint (#7)** — mostly exists; one fee rule and a shortcut.

#3, #8 (and #4, #6, #11 later) touch `model-design-training.ts`, so schedule the batch after the
validator refactor lands.
