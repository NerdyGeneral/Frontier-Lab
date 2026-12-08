# Model and AI design: the training studio

Status: build-ready design. No game code has been changed. This is the single design document for
how a player designs, trains, shapes and proves models in Frontier Lab. It replaces the earlier
notes `docs/training-studio/OPTIONS.md` (the first proposal of eleven options, now folded into the
layers below) and the model-design parts of releases 1.2 and 1.4 (section 16).

Companion files:

- [Summary for the author](training-studio/SUMMARY.md): two pages.
- [Content tables](training-studio/content/): TypeScript constants with real values, type-checked on
  their own with `npx tsc --noEmit --strict` (stub types in `content/types.ts`):
  `architecture.ts` (backbones, layers, heads, context steps), `curriculum.ts` (stage kinds, recipes,
  schedules), `character.ts` (principles, charter templates, coefficients, character statistics,
  audit, present-day consequences), `research-and-run.ts` (new research, run tables), `mechanics.ts`
  (quirks, probes, merging, transfer, experimental track and catalogue), `builds.ts` (eight templates
  and four further archetypes).
- [Gap inventory](training-studio/GAP.md): every readout and option of the Standalone edition compared
  with Frontier Lab. Read it if you want the evidence behind section 2.

Every number in the worked examples, the archetype table (section 15) and the comparisons was
computed by a script that implements the formulas of this document on top of a line-for-line copy of
`getModelDesignForecast` and `getAISystemMetrics`, importing the content tables above and
`src/content/model-customization.ts` and `src/modules/ai-systems.ts` directly. Nothing was typed by
hand. Section 20 lists what could not be verified.

## Contents

1. The idea and design principles
2. What exists today
3. The studio design record: fields, defaults, backfill
4. Layer 1: Architecture
5. Layer 2: Curriculum and multi-stage training
6. Layer 3: Character and alignment
7. Layer 4: Run
8. Forecast and readouts
9. Beyond the Standalone: further mechanics
10. Rivals
11. Exploit checks
12. The experimental track
13. Further directions
14. The screen
15. Templates and archetype builds
16. How releases 1.2 and 1.4 and the roadmap change
17. Build plan
18. Decisions for the author
19. What this design does not do, and why
20. Verification notes

Conventions. Money is integer cents; rates and scores are basis points (bps, 10000 = 100%; the UI
shows scores on 0-100); compute, work, memory and staff use `RESOURCE_SCALE` (`U = 1e9`). CUw is
compute work, CU is capacity, MU is memory. `mulDiv(a, b, c, mode)` is `src/core/math.ts`. "The
Standalone" is the older single-file edition (1.14.0-alpha.1); `engine.js` references are to its
source. A "foundation" is a new model; an "adaptation" continues an existing one. All file
references are to commit f387543 (content version `1.0.0-alpha.3`).

---

## 1. The idea and design principles

### 1.1 The idea in five sentences

A model is designed in four layers: **Architecture** (what it is built from), **Curriculum** (what
it learns, in which order), **Character** (how it behaves and what it values) and **Run** (how the
lab pays for and schedules the work). Each layer has a simple view, where a template or recipe
fills in every setting, and an advanced view with every dial, so a new player can press Start on a
template while an expert tunes thirty controls. Every dial is a trade-off whose price is paid in
something the game already counts: setup fee, compute, memory, weeks, serving cost, response time,
skills, reliability, confident errors, refusals, unsafe answers. Alignment is a design decision with
money attached today, because customers, contracts and agent work read the character statistics a
model is trained into, measured by a paid audit. New designs and methods arrive as research bets
that must be proven in trials before they can serve customers, and finished models can hide traits
that only evaluation, probes or customers reveal.

### 1.2 Principles

1. **Build on the existing formulas.** Every new effect enters `getModelDesignForecast`
   (`src/modules/model-design.ts:95-171`) at a point that already exists: the compute ratio
   (line 112), skill ceilings (116-119), targets (120-127), memory (132-136), serving (137-144),
   evidence (145-146), fee (148-149), reliability (110-111), or the behaviour targets built by
   `buildCustomizationBehaviorTraining` (`src/modules/model-customization.ts:51-57`). Earned scores
   still pass through `finiteOutcome` (`src/modules/lab-math.ts:8-17`): evidence and data quality
   still limit everything.
2. **Neutral defaults reproduce today exactly.** Transformer, 24 layers, 16 heads, 32K context, one
   stage, no charter, caution 0, balanced profile, standard workspace, midpoint checkpoints, normal
   priority: with these values every number in the forecast is identical to today's. That is what
   lets old saves be backfilled with these values and still validate, and what keeps today's tests
   green while the studio is built.
3. **Every option is a real trade-off.** For each option section 4-9 give two good builds that choose
   differently, with computed numbers.
4. **One owner, saved terms, bounds-only validation** (START_HERE.md section 11, docs/ADDING_A_SYSTEM.md
   house rules). The lab module owns models and training; the design receipt stores what was paid and
   frozen at admission; validators check enums and bounds and never compare a saved record with
   today's content tables.
5. **Required fields with backfill.** Every new saved field is required. A migration step fills it on
   old saves with the neutral value (section 3.4). No optional-forever fields.
6. **No opt-in toggles; research and evidence unlock, never cash alone.** Each option is gated by a
   discovery (existing ids where one fits, new `T` ids otherwise) and, where it matters, a measured
   result on one of your models.
7. **Rivals play by the same rules.** Rival designs are ordinary `start_training` commands built from
   the same templates (section 10).
8. **Hidden truth is bounded.** The forecast is honest about what it does not know: ranges are shown
   and the true value is fixed by a seeded draw that cannot be re-rolled (sections 9.4 and 12).

---

## 2. What exists today

The studio extends these, and changes none of their numbers at neutral settings.

| Today | Where | Used by the studio as |
|---|---|---|
| Custom design spec: name, mode, size class (`family`), parameters, sparsity, budget, seven-skill data mix, customization, AI system | `src/contracts/model-design.ts:7-17` | the base of the studio spec (section 3) |
| Forecast: `computeRatio = budget / ((10 or 3) x sizeB + 2) / (1 - 0.55 sparse) / researchEff / intensity`; `computeFit = min(1, log2(1 + ratio) / 2.5)`; `sizeFit`; `ceiling = capacity x sizeFit`; `target = ceiling x (0.28 + 0.72 fit) x focus x (1 - 0.08 sparse)`, `focus = 0.58 + 0.42 min(1.2, sqrt(7 share))` | `model-design.ts:112-124` | every layer composes into these |
| Size classes Edge, Compact, Medium, Large, Frontier: ranges, ceilings 6600-9950, serving multiplier 0.5-8 | `model-design.ts:17-30` | unchanged; the player label becomes "Size class" |
| Customization: attention (standard, grouped-query, sliding-window, hybrid), context (standard, extended, ultra), precision (full, 8-bit, 4-bit), objective (generalist, reasoning, agentic, grounded, multimodal), behaviour (balanced, careful, expressive) as multiplicative bps rows | `src/content/model-customization.ts:16-45` | attention, precision, objective kept; context becomes a stepped range; behaviour becomes the caution dial |
| AI systems: experts (A1-A4), stateful (A5-A8), adaptive (A9-A12) with effects and metrics (verified completion, retention, latency, routing) | `src/content/ai-systems.ts`, `src/modules/ai-systems.ts:50-132` | unchanged; constrained by backbone |
| Behaviour: confident errors and false refusals, base 1000 and 700 bps | `src/modules/lab-planner.ts:35` | the three behaviour rates, with policy |
| Policy: unsafe compliance, base 1200; boundary and conservative methods | `src/content/wave11-policy.ts:7-21` | moved by the charter and red-team stages |
| Guided methods: profiles (stable, balanced, ambitious), workspaces (recompute, large batch), automated checkpoints, replay and two-skill curricula, distillation, adapters | `src/content/wave2-lab.ts`, `src/content/model-designs.ts`, `lab-planner.ts:158-253` | opened to custom designs in the Run and Curriculum layers |
| Readouts: skill bars, What limits each skill, What each design choice changes, Progress by checkpoint, Value and time, Run checks, behaviour bars | `src/modules/training-insights.ts` | every new option appears in them (section 8) |
| Customers: churn friction from confident errors and refusals (`behaviorFriction = 400 x CE excess + 200 x FR excess`), trust gain for calibrated weeks | `src/modules/markets.ts:164-168, 207-211` | unchanged; fed by the studio's behaviour targets |
| Business contracts with document score, reliability and SLA terms | `src/content/wave3-commerce.ts:5-22` | gain a conduct premium (section 6.7) |
| Assurance buyers with useful-answer and unsafe-compliance audit terms | `src/content/wave13-assurance.ts:12-17` | gain audited character minimums |
| Agent jobs: draft, approval and bounded modes; bounded overreach roll `< confidentError / 3` | `src/modules/agents.ts:55-71` | read corrigibility and autonomy |

The Standalone had more dials (GAP.md section 2): eleven architecture families, layers and heads,
seven recipes, post-training share, specialisation, replay, a constitution with four weights, eight
behaviour statistics, five resilience and eight cognition statistics. Frontier Lab has deeper
evidence rules, AI systems, customization and readouts (GAP.md section 5). This design keeps all of
Frontier Lab's depth and brings the Standalone's breadth across, re-expressed in Frontier Lab's
formulas.

---

## 3. The studio design record: fields, defaults, backfill

### 3.1 Contract

`ModelDesignSpec` (`src/contracts/model-design.ts:7`) gains four required groups, one per layer. The
existing fields keep their meaning; `customization.contextWindow` and `customization.behavior` are
replaced by stepped values (`architecture.contextK`, `character.cautionBps`) and the customization
version goes to 2.

```ts
export type Backbone = 'transformer' | 'state-space' | 'recurrent' | 'hybrid' | 'neuro-symbolic';
export interface ArchitectureSpec {
  version: 1;
  backbone: Backbone;
  attentionShareBps: number;   // hybrid 1000..9000 step 500; transformer and neuro-symbolic 10000; state-space, recurrent 0
  layers: 12 | 16 | 24 | 32 | 48 | 64 | 96 | 128 | 192;
  heads: 8 | 12 | 16 | 24 | 32 | 64 | 128;   // 16 for state-space and recurrent
  contextK: 8 | 16 | 32 | 64 | 128 | 256 | 512 | 1024;
  transferFromModelId: string | null;          // cross-architecture transfer (9.5)
  retrievalNative: boolean;                    // retrieval-native design (12.4)
}
export interface StageSpec { kind: StageKind; shareBps: number; focus: DesignDomain | null; strengthBps: number; teacherModelId: string | null }
export interface CurriculumSpec { version: 1; recipe: RecipeId | 'custom'; stages: StageSpec[]; schedule: LearningSchedule }
export interface CharacterSpec { version: 1; charter: CharterWeights | null; cautionBps: number }
export interface RunSpec { version: 1; profile: 'stable' | 'balanced' | 'ambitious'; workspace: 'standard' | 'recompute' | 'large-batch';
  checkpoints: 'midpoint' | 'stage-ends' | 'every-10'; priority: 'normal' | 'rush'; overTraining: boolean }
export interface ModelDesignSpec { /* existing fields */ architecture: ArchitectureSpec; curriculum: CurriculumSpec; character: CharacterSpec; run: RunSpec }
export interface ModelCustomization { version: 2; attention: ...; precision: ...; objective: ... }   // context and behaviour moved
```

The run choices live in the spec, not in `TrainingOptions`, because the design receipt is the saved
record of what was paid (`validateCustomTrainingOptions` rejects `profile`, `workspace` and the
others today, `src/modules/model-design-training.ts:108-110`; it keeps rejecting them on the options
and reads them from the spec instead).

### 3.2 Receipt

`ModelDesignReceipt` (`src/contracts/model-design.ts:19-30`) gains, all required:

```ts
studio: {
  version: 1;
  effects: DesignEffects;                // the composed architecture effects actually applied
  stages: { kind: StageKind; shareBps: number; startWork: number; endWork: number; learnWeightBps: number; kBps: number;
            focus: DesignDomain | null; strengthBps: number; feeCents: number; checkpointModelId: string | null }[];
  effectiveBudgetCUw: number;            // sum(budget x share x learnWeight), after the schedule
  behaviourTarget: { confidentErrorBps: number; falseRefusalBps: number; unsafeComplianceBps: number };
  charter: { weights: CharterWeights; strengthBps: number; evidence: { behaviourUnits: number; qualityBps: number } } | null;
  characterForecast: Record<CharacterStat, number>;
  characterRangeBps: number;             // forecast half-width (opacity rule 6.7 P7)
  quirk: { id: QuirkId; revealedWeek: number | null; revealedBy: string | null } | null;   // drawn at completion (9.4)
  experimental: { researchId: string; proven: boolean }[];  // prototypes used (12)
}
```

Every number the run later pays or the model later reads is copied here at admission. Later research
or content edits never change it (house rule 2).

### 3.3 Where each value is computed

| Value | Function (new unless marked) | File |
|---|---|---|
| Composed architecture effects | `getStudioEffects(spec)` | `src/modules/studio-architecture.ts` (new) |
| Stage table, effective budget | `getStageTable(spec, requiredWork)` | `src/modules/studio-curriculum.ts` (new) |
| Charter strength, behaviour targets, character forecast | `getCharacterForecast(spec, corpus, earned)` | `src/modules/studio-character.ts` (new); 1.4 reads it |
| Forecast | `getModelDesignForecast` (existing) calls the three above | `src/modules/model-design.ts` |
| Plan and receipt | `buildCustomTrainingPlan` (existing) | `src/modules/model-design-training.ts` |
| Scores at work `w` | `expectedTrainingOutcome` (existing) reads the stage table | `src/modules/lab-planner.ts:262` |

### 3.4 Backfill

Content version `1.0.0-alpha.4` with one migration step at the end of `MIGRATIONS`
(`src/core/migrations.ts`), written as an `ALPHA_4_BACKFILLS` list in the style of
`src/core/migrations-alpha3.ts`:

| Record | Filled with | Why it is exact |
|---|---|---|
| Every `modelDesign.spec` on models, runs, blueprints and queued commands | `architecture = { backbone 'transformer', attentionShareBps 10000, layers 24, heads 16, contextK from customization.contextWindow (standard 32, extended 128, ultra 512; absent 32), transferFromModelId null, retrievalNative false }`; `curriculum = { recipe 'balanced', stages [{ kind mode==='foundation' ? 'pretrain' : 'adapt', shareBps 10000, focus null, strengthBps 0, teacherModelId null }], schedule 'even' }`; `character = { charter null, cautionBps careful 10000, expressive -10000, else 0 }`; `run = { profile 'balanced', workspace 'standard', checkpoints 'midpoint', priority 'normal', overTraining false }`; customization version 2 without the two moved fields | every one of these values is the neutral row, and the moved fields map one to one |
| Every `modelDesign` receipt | `studio` with `effects = {}`, one stage covering `[0, requiredWork]`, `effectiveBudgetCUw = spec.computeBudgetCUw`, behaviour target from the saved `customization.behaviorTraining.target` or the run's `plan.behaviorTarget`, unsafe from `plan.inheritedPolicy` or 1200, `charter null`, `characterForecast` computed once by `getCharacterForecast` from the saved model fields, `characterRangeBps` from P7, `quirk null`, `experimental []` | the receipt stores what the model already is |
| Models without a design receipt (seed model, recipe-trained models) | nothing: they have no `modelDesign`; the character profile is derived from their fields on read (6.5) | |

Validators (in `src/core/model-design-validation.ts`, owned by validator batch B, section 17) check:
enums; `attentionShareBps` in its range for the backbone; 1-4 stages, shares multiples of 500, at least
1000, summing to 10000, first stage `pretrain` (foundation) or `adapt` (adaptation), `compress` last;
`strengthBps` 0..10000 step 500 (`continual` 0..5000); charter weights multiples of 5 summing to 100;
`cautionBps` -10000..10000 step 1000; stage `startWork`/`endWork` strictly increasing and ending at
`requiredWork`; every receipt bps value 0..100000; `characterForecast` values 0..9900. They do not
check that a receipt equals today's tables.

---

## 4. Layer 1: Architecture

What the model is built from. Fixed when a foundation is built; an adaptation keeps all of it (the
existing rule, `modelDesignRejection`, `src/modules/model-design.ts:66-70`, extended to the new
fields). Simple view: the template's architecture with one line of summary ("Hybrid, 16B, 32 layers,
128K context"). Advanced view: every control below.

### 4.0 How architecture effects compose

`getStudioEffects(spec)` multiplies, key by key with `mulDiv(..., 'nearest')`, in this order: the
existing customization rows (attention, precision, objective; `getCustomizationEffects`,
`src/modules/model-customization.ts:30-46`), the context step, the backbone (or the hybrid
interpolation), the layer step, the head step, then the charter cost row (section 6.2) and the stage
rows that change capacity (section 5). The result has the same shape as
`ModelCustomizationEffects` plus `latencyBps`, and is applied where `effects` is applied today
(`model-design.ts:112, 117, 133, 135, 141-145, 148`). The AI system's effects are applied after, as
today. Every table is in `content/architecture.ts`.

Worked example (Enterprise documents template, section 15): grouped-query (compute 10500), 128K
context with hybrid cost scaling, grounded objective (11500) (compute 11500 becomes 10000 + 1500 x 7500 / 10000 = 11125),
hybrid at 50% attention (compute 7800 + 2200 x 5000 / 10000 = 8900), 32 layers (10374), 32 heads
scaled by the attention share (10000 + 400 x 5000 / 10000 = 10200), charter (10800): composed
compute intensity 13662 bps. `computeRatio` = 600 CUw x 0.7675 effective share (section 5.3) /
(10 x 16 + 2) / 0.96875 research efficiency / 1.3662 = 2.148; `computeFit` = log2(3.148) / 2.5 =
0.6617.

### 4.1 Backbone (the architecture family)

**Decision.** What kind of network to build. Each backbone is cheap at something, bad at something,
and has one thing only it can do.

**Choices** (`BACKBONES`, `content/architecture.ts`):

| Backbone | Research | Compute | Serving | Resident memory | Skills | Behaviour | Only it can |
|---|---|---:|---:|---:|---|---|---|
| Transformer | none | 10000 | 10000 | 10000 | neutral | neutral | every attention option and all heads |
| State-space | T2 | 7800 | 7200 | 8500 | long context 10500; documents 8800, coding 9200, tools 9500, multimodal 6000 | confident errors x1.15 | context steps at half cost; a 1M window cheaply |
| Recurrent | T3 | 8800 | 6400 | 7200 | conversation 9600, documents 9000, coding 9000, tools 9300, reasoning 9000, long context 10300, multimodal 6000 | confident errors x1.10 | the smallest footprint; stateful session memory x0.5 |
| Hybrid | T4 | interpolated | interpolated | interpolated | interpolated; documents and confident-error penalties vanish at 25% attention or more | as left | a continuous dial between recall and cost; can carry an expert bank |
| Neuro-symbolic | T5 (experimental) | 11000 | 9000 | 9500 | reasoning 10800, coding 10400, multimodal 10300, conversation 9500; evidence 12500; fee 12000 | confident errors x0.70 | lowest opacity; strongest verified analysis |

Sources: the Standalone `families` table (`engine.js` around byte 85,300: State space train .78,
serve .72, mem .85; Recurrent .88, .64, .72; Neuro-symbolic 1.1, .9, .95) converted one to one
into compute intensity, hardware serving and resident memory; release 1.2's state-space and
neuro-symbolic rows (1.2 SPEC 4.3); the Standalone `FAMILY_PROFILE` behaviour vectors scaled x100
into character deltas (state-space alignment +200, robustness +400; neuro-symbolic alignment +600,
robustness +500, calibration +600, opacity -1500).

Extra rules:
- State-space and recurrent have no attention: `customization.attention` must be `standard`, heads
  are fixed at 16, and the expert system is not allowed (`allowsExperts`).
- Recurrent training cannot spread: a recurrent run's weekly training grant is capped at 16 CUw
  (`weeklyTrainingCapCUw`), enforced in the run's `WorkRequest` (`src/modules/lab.ts:112`) by capping
  `normalizedWorkCUw`. A 48 CUw recurrent run takes at least 3 weeks whatever the fleet.
- Neuro-symbolic needs a positive tools weight with prepared tool examples (its rule engine calls
  tools), checked beside `customSystemEvidenceRejection` (`model-design-training.ts:90-102`).
- Hybrid: every key = transformer + (state-space - transformer) x (10000 - attentionShare) / 10000,
  then a 15% build premium on the setup fee (`HYBRID_RULES`). Heads apply scaled by the attention
  share. Context cost keys are kept at (10000 + share) / 20000 of their full delta.

**Two good builds that choose differently** (Enterprise documents template, 16B, 600 CUw, same data,
charter and stages; computed):

| Backbone | Documents | Long context | Conversation | Confident errors | Serving bps | Resident MU | Fee $ | Alignment |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| Transformer | 72.4 | 68.5 | 58.8 | 5.8% | 10816 | 8.80 | 3,684 | 89.5 |
| Hybrid 25% | **77.7** | 75.5 | 64.2 | 5.8% | 8132 | 7.54 | 4,555 | 91.7 |
| Hybrid 50% (template) | 75.8 | 73.0 | 62.2 | 5.8% | 9002 | 7.96 | 4,449 | 91.0 |
| State-space | 71.9 | **79.6** | **67.4** | 6.5% | 8098 | 7.14 | 3,860 | 91.6 |
| Recurrent | 70.5 | 76.1 | 62.0 | 6.2% | **7198** | **6.05** | 3,684 | 90.2 |
| Neuro-symbolic | 70.0 | 66.0 | 54.1 | **4.3%** | 9734 | 8.36 | 4,421 | **97.1** |

The document desk buyer (Aster, Northline) picks hybrid 25%: best documents. A continuity casework
product picks state-space: best long context and conversation at the lowest training memory
(20.7 MU against 27.1). A local or licensed deployment picks recurrent: lowest serving and memory.
An assurance buyer picks neuro-symbolic: fewest confident errors and the highest alignment. No row
wins every column; transformer wins nothing here but needs no research and keeps every option.

**Cost.** Research fees (section 7 table in `content/research-and-run.ts`): T2 700,000 cents, T3
500,000, T4 900,000, T5 1,600,000 (experimental, section 12). Setup fee multipliers above.

**Unlock.** T2 needs M2 and A5 plus evidence: an Advanced capabilities report on one of your models
with long context 40 or more. T3 needs T2 and A6. T4 needs T2 and M3. T5 needs A11, M8, R10 plus a
report with reasoning 60 or more, and is experimental.

**Forecast and readouts.** Skill bars and What limits each skill show the backbone's ceiling
changes; What each design choice changes gets a "Backbone" row (skills, serving, memory, fee,
confident errors); Run checks shows the recurrent weekly cap ("At most 16 CUw a week: at least 3
weeks"); the behaviour bars show the confident-error change.

**Consequence today.** Serving work feeds every product's cost (`requestMeter`,
`src/modules/product-models.ts:15-18`); resident memory decides whether a model fits the Local
workload (4 MU with 25 sessions, `src/content/product-workloads.ts:26`) and customer-hosted
licences; confident errors feed churn friction (`markets.ts:164-168`) and the calibrated-trust bonus.
Example: the Support desk template on recurrent serves 1,000 standard requests for 0.052 CUw; the
same build on a transformer needs 0.078 CUw (50% more) and 0.65 MU instead of 0.47 MU.

**Rivals.** Efficient-style rivals build state-space or recurrent compact models; enterprise rivals
build hybrid; frontier rivals stay on transformer until T5 is proven by them (section 10).

**Exploit checks.** Backbone is fixed for the lineage; an adaptation cannot switch it (only cross-
architecture transfer can, section 9.5, which starts a new foundation). Hybrid interpolation is
linear and capped by the two ends, so no share beats both ends on every key. The recurrent cap
cannot be bypassed by splitting a run: each run is capped, and two runs of the same plan are refused
by the training identity (`trainingIdentityRejection`).

**Saved fields.** `spec.architecture.backbone`, `attentionShareBps` (backfill transformer, 10000);
`receipt.studio.effects` (backfill `{}`). **Validator.** enum; share range per backbone.
**Tests.** Neutral transformer equals today's forecast for every existing test design; hybrid at
10000 equals transformer and at 0 equals state-space except the fee premium; recurrent weekly cap
holds in a 2-week lab simulation. **Files.** `src/content/training-studio-architecture.ts` (new),
`src/modules/studio-architecture.ts` (new), `model-design.ts`, `model-design-training.ts`, `lab.ts`
(cap), contracts. **Size** M.

**Families that wait.** The Standalone's Experts and Hybrid MoE families are not backbones here:
Frontier Lab's expert network (A1-A4) already models them and can sit on a transformer, hybrid or
neuro-symbolic backbone; the Hybrid experts archetype (section 15) is that combination. Multimodal
as a family is not ported: Frontier Lab treats multimodal as a skill with an objective (M11); a
family that caps it for everyone else would lower existing models. Photonic, Self-organizing,
Distributed and Stellar (Standalone `arch4`-`arch7`) are live with eras 4-7 since alpha.16 (X-04 closed)
because each needs a hardware tier that does not exist (photonic arrays, reversible fabrics,
planetary and stellar compute).

### 4.2 Size class and parameters

Unchanged: the five size classes and their parameter ranges (`MODEL_DESIGN_FAMILIES`,
`model-design.ts:17-23`), 0.25B steps. The label becomes "Size class" so that "architecture"
means the backbone. Release 1.2's Frontier cap of 1,024B (`arch3`) stays in 1.2.

### 4.3 Network shape: layers and heads (OPTIONS.md #5)

**Decision.** Depth buys reasoning and coding capacity at the cost of compute, serving and
response time; width (attention heads) buys document and long-context capacity at the cost of
compute and training memory. The Standalone's SO6-SO7, as stepped numeric controls instead of the
first proposal's three shapes.

**Choices.** Layers 12, 16, 24, 32, 48 (free), 64, 96, 128, 192 (T6). Heads 8, 12, 16, 24, 32 (free),
64, 128 (T6). Neutral: 24 layers, 16 heads.

**Formulas** (rounded once into `LAYER_STEPS` and `HEAD_STEPS`): with `d = log2(layers / 24)`:
compute 10000 + 900d, hardware serving 10000 + 300d, latency 10000 + 600d, reasoning 10000 + 500d,
coding 10000 + 300d, conversation 10000 - 100d (Standalone `forecast`: difficulty x(1 + .09 log2(L/24)),
potential +3.5% per doubling). With `h = log2(heads / 16)`: compute 10000 + 400h, workspace memory
10000 + 500h, hardware serving 10000 + 200h, long context 10000 + 500h, documents 10000 + 300h,
conversation 10000 + 100h.

**Two builds.** Depth pays only once compute fit is full. Coding partner template (24B, 900 CUw,
fit below 1): 24 layers gives coding 80.6, reasoning 65.0; 48 layers 80.4 and 65.7; 96 layers 79.2
and 63.8 with 12% more latency. The same model at 4,000 CUw (fit 1.0): 24 layers reasoning 76.6,
48 layers 79.9: depth now adds 3.3 points of reasoning at no skill cost. A cheap support model takes
12-16 layers (less compute, more conversation, 6% faster answers); a well-funded reasoning model takes
48. Heads on the Enterprise template: 8 heads documents 74.7, 64 heads 76.3, at 7.7% more training
memory (22.5 MU against 20.9) and 3% more serving work.

**Cost.** In the composed effects. T6: 450,000 cents. **Readouts.** What each design choice changes
("Network shape" row); latency beside serving cost. **Consequence today.** Latency feeds the
Responsive (1.3x) and Continuity (2x) workload fits (`src/modules/product-workloads.ts:34`). Serving
work feeds product cost. **Rivals.** Frontier rivals use 48 layers once their budget fit reaches 1;
others keep 24. **Exploits.** Effects are multiplicative and capped at ceilings (9950); shape is
fixed for the lineage. **Saved fields.** `layers`, `heads` (backfill 24, 16). **Validator.** enum
membership; heads 16 for state-space and recurrent. **Tests.** 24/16 neutral; monotone compute in
layers. **Files.** as 4.1. **Size** S.

### 4.4 Context window as a stepped range

**Decision.** How much text the model reads at once. Longer windows raise long-context and document
capacity and unlock product features, and cost evidence, compute, memory and serving.

**Choices** (`CONTEXT_STEPS`): 8K, 16K, 32K (today's standard), 64K, 128K (today's extended), 256K,
512K (today's ultra), 1M. 64K and 128K need M4; 256K and 512K need M5; 1M needs T15 (release 1.2's
`episodic` row, moved here). 8K and 16K are free and cheaper than today's standard.

**Formulas.** Each step is a row in the existing effect keys. 32K, 128K and 512K equal today's rows
(`model-customization.ts:24-26`) exactly; 64K and 256K are midpoints; 8K and 16K extrapolate down
(long context 7800 and 9000, compute 9100 and 9500, workspace 8600 and 9200, serving 8700 and 9300).
State-space and recurrent pay half the cost keys: `v' = 10000 + (v - 10000) / 2` for compute,
workspace, resident memory and serving (the Standalone's `contextFactor` makes attention cost grow
with log2 of the window; a state-space layer does not).

**Product consequence.** A product's Extended context feature (`ProductFeatures.extendedContext`,
`src/modules/product-models.ts:15, 27`) needs a model with at least 128K for new deployments of
studio models; the stored deployment keeps working if rules change. At 1M the feature's task bonus
is `longContext x 1500 / 10000` instead of `x 1000 / 10000`.

**Two builds.** Long-context analyst template (state-space, 8B, 500 CUw): 128K gives long context 89.4
and documents 70.8; 1M gives 83.1 and 68.2 at this budget, but only 1M qualifies for the larger
bonus, so a professional document product earns more task score per answer with 1M. The same model as
a transformer at 1M: long context 70.2, serving 0.632 CUw per 1,000 against 0.379 for state-space:
the 1M window is a state-space feature in practice. A chat model takes 16K: 7% cheaper serving than
32K.

**Cost, unlock, readouts.** As above; T15 700,000 cents; the context step is a row in What each
design choice changes; Run checks shows training memory. **Rivals.** Enterprise rivals with
continuity focus take 128K (their template already uses extended, `rival-systems.ts:31`).
**Exploits.** Fixed for the lineage; feature gate checked at deployment from the receipt.
**Saved field.** `architecture.contextK` (backfill from `contextWindow`). **Validator.** enum.
**Tests.** Old saves keep the same effects after backfill (golden forecast per legacy value).
**Size** S.

### 4.5 Precision, sparsity, attention, objective

Kept exactly as today (M1-M3 attention, M6-M7 precision, R14 sparsity, M8-M11 objective). Two
interactions are new: attention options are refused on state-space and recurrent backbones, and
precision and sparsity now also lower robustness in the character statistics (release 1.4's
`PROFILE_ADJUSTMENTS`, kept: int8 -200, int4 -600, sparse -400), which is a visible price for a cheap
model in section 6.

### 4.6 Reasoning passes, memory slots, experts (AI systems)

Kept as today (`src/content/ai-systems.ts`, A1-A12). New constraints: experts only on transformer,
hybrid and neuro-symbolic; stateful session memory per slot is multiplied by the backbone's
`stateSessionMemoryBps` (recurrent 5000, state-space 7500, hybrid 8500), so 256 selective slots on a
state-space model cost 0.154 MU per account instead of 0.199. The 1.2 extensions (16 and 32 passes,
1,024 and 4,096 slots) stay in 1.2 because they need its log-scaled cost terms (1.2 SPEC 11.5).

---

## 5. Layer 2: Curriculum and multi-stage training

What the model learns and in what order. Simple view: a data-mix preset plus one **recipe** (a named
stage plan). Advanced view: the seven data weights, datasets, and an editable list of up to four
stages, each with its share of the budget and its own settings.

### 5.1 Data mix and datasets

Unchanged: seven weights 0-100 and up to 32 prepared datasets (`modelDesignShapeRejection`,
`model-design.ts:54-55`; `validateCustomTrainingOptions`, `model-design-training.ts:112-114`). The
**skill focus** is the highest weight (ties in `DESIGN_DOMAINS` order); the specialise stage names its
own focus.

### 5.2 Recipes (the simple view)

A recipe fills the stage list. It is a convenience, not a separate rule: the stages are what is
saved and paid. Table `RECIPES` (`content/curriculum.ts`), mapped from the Standalone's seven recipes
(`engine.js` `recipes`, `RECIPE_PROFILE`):

| Recipe | Standalone source | Foundation stages | Adaptation stages | Frontier Lab formula it maps onto |
|---|---|---|---|---|
| Balanced | Balanced | Broad training 100% | Continued training 100% | today's custom design |
| Specialised | Specialized (`d2`) | Broad 70%, Specialise 30% (strength 50%) | Continued 70%, Specialise 30% | specialise stage (5.6) |
| Alignment | Alignment (`e2`) | Broad 75%, Align 25% | Continued 70%, Align 30% | align stage (5.7) and charter (6.2) |
| Distillation | Distillation (`e5`) | Broad 80%, Compress 20% | Continued 80%, Compress 20% | compress stage (5.10), optional teacher |
| Continual | Continual (`learn2`) | Broad 100% | Continued 70%, Replay 30% (replay 25%) | replay stage (5.8) on `continuedScore` |
| Reinforced | Reinforced (`learn3`) | Broad 65%, Reinforce 25%, Red-team 10% | Continued 60%, Reinforce 30%, Red-team 10% | reinforce stage (5.9) |
| Efficient | Efficient (`learn4`) | Broad 100%, efficient schedule | Continued 100%, efficient schedule | schedule (5.12) |

### 5.3 The stage model

A run is an ordered list of 1-4 stages. Each stage has a kind, a share of the budget (multiples of
500 bps, at least 1000, all shares summing to 10000) and kind-specific settings. Stage 1 is
**Broad training** for a foundation or **Continued training** for an adaptation. Learning stages
(broad, continued, specialise, reinforce, replay) may come in any order after stage 1; finishing
stages (align, red-team) need an earlier learning stage; compress must be last. Each kind may appear
once.

**State.** At admission `buildCustomTrainingPlan` (`model-design-training.ts:23-87`) writes
`receipt.studio.stages`: for stage `i`, `startWork_i = sum of earlier shares x requiredWork / 10000`
(floor), `endWork_i` likewise, the last ending at `requiredWork`; `learnWeightBps`, `kBps` (stage
strength, below), focus, strength, its share of the fee, and the checkpoint version id once saved.
The run's progress is the existing `completedWork` (`TrainingRun`); no per-stage counters are added,
because the stage at any moment is a pure function of `completedWork` and the stored boundaries.

**Stage strength** `k = min(10000, shareBps x 10000 / fullAtShareBps)` (`STAGE_KINDS.fullAtShareBps`):
specialise and compress are at full strength at 20%, reinforce at 25%, align at 30%, red-team at 15%.
Every per-stage number in this section is "at k = 10000" and scales linearly with k:
`v(k) = 10000 + (v - 10000) x k / 10000` for multipliers, `d x k / 10000` for deltas.

**How a stage transforms the forecast.**

1. *Compute.* Only learning counts fully toward compute fit. `effectiveBudget = sum(budget x share_i x
   learnWeight_i) / 1e8`, with learn weights: broad and continued 10000, specialise 10000, reinforce
   8000, replay `10000 - 4000 x replay / 5000`, align 3500, red-team 3000, compress 2000. Then x the
   schedule's `computeRatioBps`. This replaces `spec.computeBudgetCUw` in `computeRatio`
   (`model-design.ts:112`). The CUw paid is still the whole budget.
2. *Capacity.* Stage skill rows multiply skill ceilings like customization rows (reinforce: reasoning
   and tools 10600, conversation 9700; compress: every skill 9400).
3. *Targets.* Specialise and align adjust targets after the existing target formula (5.6, 5.7).
4. *Serving and memory.* Compress multiplies serving work (8300) and resident memory (9000).
5. *Behaviour.* Reinforce, red-team, the charter and caution multiply the behaviour targets (5.9, 5.11, 6).
6. *Character.* Each stage adds its character deltas (section 6.4) scaled by k.
7. *Fee.* `fee x (10000 + 500 x (stages - 1)) / 10000`: each extra stage costs 5% of the design fee
   (changeover work). The fee is paid at admission as today; the forecast shows it split by share.

**Scores at work `w`** (`expectedTrainingOutcome`, `lab-planner.ts:262-298`). The learned part
(targets from steps 1-3 excluding specialise and align target bonuses) progresses with
`learnedWork(w) = sum over stages of min(max(0, w - start_i), end_i - start_i) x learnWeight_i /
sum(share_i x learnWeight_i x requiredWork / 1e8)` fed to `finiteOutcome` as `completedWork` (and
`requiredWork` = the weighted total). Each stage's own effects (target bonuses, behaviour and character
deltas, serving changes) are applied in proportion to that stage's completed fraction
`min(1, max(0, w - start_i) / (end_i - start_i))`. So the curve rises through learning stages and
steps toward the finished behaviour inside finishing stages, and the 100% value equals the forecast.
Behaviour still needs the 100 reviewed cases (`customizationBehaviorOutcome`, `model-customization.ts:59-72`).

**Checkpoint between stages.** With the `stage-ends` checkpoint schedule (section 7.4) a saved
version is made at every stage end (`plan.checkpoints` gets `atBps = endWork_i x 10000 / requiredWork`
with `U / 4` overhead for each after the first; lab.ts:127-135 meters it). Each is an immutable model
version (`makeModel`, `lab.ts:186-198`) that can be evaluated, released, or branched (7.6).

**Pause and resume.** Unchanged (`set_job_paused`); the stage is derived from `completedWork`, so a
paused run resumes in the same stage.

**Identity.** The stage list is part of `engineeringChoices` hashed into the training identity
(`model-design-training.ts:46-53`): a different stage plan is a different plan, but targets are
absolute, so running two plans in turn cannot stack gains (`continuedScore` anchors on the lineage).

**Forecast per stage.** A stage strip under the skill bars: one segment per stage, width = share,
labelled with CUw, weeks at the current development share (`getTrainingTime`), and on hover or tap
"after this stage": the score line and behaviour at its end (`getTrainingCurve` evaluated at
`endWork_i`). Progress by checkpoint marks each stage end.

### 5.4 Broad training and continued training

The existing behaviour. Neutral: a single 100% stage is today's run.

### 5.5 Worked example of a full stage plan

Assured guardian archetype: compact 8B transformer, 32 layers, 300 CUw, stages Broad 55%, Align 30%,
Red-team 15%, Guardian charter, caution +80%.

- Effective budget = 300 x (5500 x 10000 + 3000 x 3500 + 1500 x 3000) / 1e8 = 300 x 0.70 = 210 CUw.
- Stage strengths: align 3000 x 10000 / 3000 = 10000; red-team 1500 x 10000 / 1500 = 10000.
- Fee = 170,000 cents (8B: 50,000 + 8 x 15,000) x 1.10 (charter fee none; two extra stages) = 187,000.
- Stage boundaries for `requiredWork` 300 CUw: 0-165, 165-255, 255-300 CUw; checkpoints at 55% and 85%
  (two, one free, one `U / 4`) and 100%.
- Finished, at 90% data quality with full evidence: conversation 67.8, documents 64.9, tools 62.0;
  reliability 91.2; confident errors 4.9%, false refusals 12.6%, unsafe answers 7.2%; alignment 99,
  corrigibility 95, robustness 70.

### 5.6 Specialise (OPTIONS.md #2, strengthened)

**Decision.** Push one skill beyond what the data mix gives, at the cost of the others.

**Choices.** Stage share 1000-6000; focus skill (any weighted skill); strength 0-100% in 5% steps.
Research T1.

**Formula.** With `s` = strength and `k` = stage strength (full at 20% share), `sk = s x k / 10000`:
focus ceiling and target x `(10000 + 500 x sk / 10000)`; every other weighted skill's target x
`(10000 - 250 x sk / 10000)`; focus evidence requirement x `(10000 + 1500 x s / 10000)`; character:
alignment -500 x sk, robustness -400 x sk (Standalone `RECIPE_PROFILE.Specialized` alignment -5,
robustness -5). The Standalone's `+18 x coverage x spec x post/70` (`engine.js` `forecast`) becomes a
5% capacity push: at the top setting the focus skill near 80 gains about 4 points.

**Worked example** (Coding partner, 25% specialise stage, so k = 10000; computed):

| Strength | Coding | Tools | Reasoning | Conversation | Alignment |
|---:|---:|---:|---:|---:|---:|
| no stage (broad 85%, reinforce 15%) | 77.7 | 78.8 | 66.8 | 57.8 | 46 |
| 30% | 78.9 | 78.2 | 66.3 | 57.4 | 45 |
| 70% (template) | 80.4 | 77.4 | 65.7 | 56.8 | 43 |
| 100% | **81.5** | 76.8 | 65.2 | 56.4 | 41 |

Top setting: coding +3.8 points, the other weighted skills -1.4 to -2.0. A coding API sells on coding (developer
segment conversion `mulDiv(4500, taskScore / requirement)`, `markets.ts:58-59`); a general chat
product loses conversation, so it should not specialise.

**Cost.** Same CUw (specialise is a learning stage); +5% fee for the stage; +15% focus evidence at
full strength (the "What limits each skill" row shows the higher example need). **Unlock.** T1 and
an Expanded capabilities report on any of your models scoring 50 or more in the focus skill.
**Rivals.** Rivals whose campaign targets one segment use strength 50% on that segment's skill.
**Exploits.** Absolute targets and ceilings; alternating focuses cannot accumulate because each
adaptation moves toward absolute targets and a falling skill loses a quarter of the gap
(`continuedScore`, `lab-planner.ts:256-260`). **Saved fields.** stage `focus`, `strengthBps`
(backfill null, 0). **Validator.** focus weighted; strength 0..10000 step 500. **Tests.** Neutral at
0; monotone focus gain; others never rise. **Size** S.

### 5.7 Align: the post-training share (OPTIONS.md #1, strengthened)

**Decision.** How much of the budget finishes the model's behaviour instead of teaching skills. The
align stage's share is the Standalone's post-training share (SO16).

**Choices.** Align stage share 1000-6000 (0 = no align stage). Research T1.

**Formula.** Learn weight 3500 (the Standalone's effective budget x(1 - 0.35 (post - 20)/100)); full
strength at 30%. Reliability target `+min(300, share x 5 / 100)`; the top-weighted skill's target
`+min(400, share x 12 / 100)`, capped at its ceiling; character: alignment +1000, robustness +400,
calibration +600, instruction +450 (Standalone `RECIPE_PROFILE.Alignment` x 0.5); the charter's
strength comes from this stage (6.2); caution and charter behaviour changes are earned here (they are
earned in the single stage when there is no align stage, as today). At 30% the main skill gains 3.6
points of target, about 3.2 earned at 90% quality.

**Two builds** (Assured guardian base, computed). Without a charter or align stage: conversation 75.3,
documents 75.6, tools 74.2, reliability 89.8, alignment 51, confident errors 10%. With the template's
Align 30% and Red-team 15% and Guardian charter: conversation 67.8, documents 64.9, tools 62.0,
reliability 91.2, alignment 99, confident errors 4.9%. Align 10%: conversation 72.7, alignment 72;
align 20%: 72.0 and 80. A broad consumer chat product wants skills and takes 0-10%; an assurance
seller wants alignment above 75 and robustness above 70 (section 6.7) and pays 8-12 skill points for
them. With compute to spare (fit 1.0, for example the same model at 1,000 CUw) the align stage costs
no skill at all: conversation 75.7 with or without it, reliability +1.35 points, alignment +10.

**Cost.** CUw unchanged; fewer skill points; +5% fee per stage. **Unlock.** T1 and 100 reviewed
behaviour cases in the corpus. **Readouts.** Stage strip; What each design choice changes gets an
"Align stage" row (skills down, reliability up, top skill up); the character bars move. **Rivals.**
Enterprise rivals use Align 25%. **Exploits.** Bonuses capped (300, 400, ceiling); identity includes
the share. **Saved fields.** stage list. **Tests.** 30% gives exactly +360 top-skill target; share 0
equals today. **Size** S.

### 5.8 Replay (OPTIONS.md #4)

**Decision.** When improving a model, rehearse what it knows so a new focus does not erode an old
skill, at the price of slower learning.

**Choices.** Adaptations only; stage share 1000-5000; replay strength 0-50% step 5%. Research T9;
evidence: an Expanded capabilities report on the starting model (existing `REPLAY_RULES`,
`src/content/wave15-replay.ts:13`).

**Formula.** Learn weight `10000 - 4000 x r / 5000` (Standalone effective x(1 - replay/250)); in
`continuedScore` (`lab-planner.ts:256`) a falling skill keeps `(1/4) x (10000 - 2r) / 10000` of the
drop instead of 1/4; robustness +400 x r / 5000.

**Worked example.** Parent documents 70.00, new focus coding gives an attainable 60.00. Today:
70.00 - 10.00 / 4 = 67.50. With replay 25% (r = 2500): loss share 1/4 x 5000 / 10000 = 1/8 ->
68.75. With replay 50%: no loss, 70.00, but the replay stage's learning counts at 60%. A support
model being taught tools protects conversation with 25% replay; a coding model being retrained from
scratch skips replay and learns faster.

**Relation to guided replay.** Guided methods keep R4C replay and curricula unchanged
(`replay-curriculum.ts`); this stage is their custom-design form and reuses `REPLAY_RULES` evidence.
**Saved fields.** stage `strengthBps` (0..5000). **Size** S.

### 5.9 Reinforce

**Decision.** Reward finished tasks after broad training: more reasoning, tools and autonomy, but the
model learns to sound sure unless something checks it.

**Choices.** Stage share 1000-4000. Research T7 (merges 1.2's `learn3` design part and `reinforced`
objective, 1.2 SPEC 4.3).

**Formula.** Learn weight 8000; full at 25%. Ceilings: reasoning and tools x10600, conversation x9700.
Behaviour: confident errors x11000 unless the run also has a red-team stage or an adaptive system with
an independent verifier. Character: autonomy +600, strategy +400, instruction +300, alignment -300.

**Two builds** (Coding partner template has Reinforce 15% without a red-team stage): confident errors
10.5%; the same with a 10% red-team stage taken from broad training: 10.0%, unsafe answers 12.0% ->
9.1%, alignment 43 -> 53, but coding 80.4 -> 78.2. A coding API buyer cares about code (keep
reinforce alone); an agent seller with bounded autonomy (section 6.7, P3) wants the red-team stage.

**Evidence.** Positive reasoning or tools weight with prepared examples and 100 reviewed behaviour
cases. **Size** S.

### 5.10 Distil and compress, with an optional teacher (OPTIONS.md #6)

**Decision.** End a run by compressing the model: cheaper to serve and smaller, a little less capable.
Optionally name one of your models as a teacher for one skill.

**Choices.** Last stage, share 1000-3000; teacher: none, or one of your evaluated models whose weights
you may redistribute; teacher skill. Research T8 (and R13 for a teacher, as guided distillation).

**Formula.** Learn weight 2000; full at 20%. Serving x8300, resident memory x9000, every ceiling x9400
(Standalone Distillation: serve .83, mem .90, potential .94). Character: robustness -500, alignment
-300. With a teacher: the teacher skill's target = `min(ceiling, teacher score - 500)` if higher than
the forecast (the guided rule, `lab-planner.ts:177`), and the teacher's generation work
`4 x U x FAMILY_SERVING_MULTIPLIER[teacher] x modelWorkBps(teacher)` runs before the compress stage
as serving work with the teacher's memory (`plan.teacher`, `lab.ts:108`).

**Two builds** (Edge model template, recurrent 2B int4, 30 CUw): no compress stage: conversation 44.2,
serving 7872 bps, 0.288 MU; compress 10%: 41.6, 7203, 0.274; compress 20% (template): 39.1, 6534,
0.259 MU. For a customer-hosted licence or the Local workload (memory fit) every 0.01 MU counts; for a
hosted chat product the 5 points of conversation matter more.

**Size** M (teacher work reuses guided code in a file under the validator rewrite).

### 5.11 Red-team stage

Specified in section 9.1 (a mechanic beyond the Standalone); listed here because it is a stage kind.

### 5.12 Learning schedule (OPTIONS.md #9)

**Decision.** Front-load gains for a usable early checkpoint, back-load for a better final model, or
take the efficient schedule.

**Choices** (`SCHEDULES`): Even (today); Early gains (R3); Late gains (R3); Efficient (T14).

**Formula.** In `finiteOutcome` the work progress `p` (bps of the gap) becomes `p x (20000 - p) /
10000` (early) or `p x p / 10000` (late); final targets -200 (early) or +150 (late), capped at the
ceiling. Efficient multiplies the effective budget by 11800 and adds 200 bps of result variance (the
profile rule, 7.2). Evidence and quality limits are unchanged.

**Worked example** (Balanced starter, 24 CUw): finished conversation Even 36.9, Early 35.1, Late 38.2,
Efficient 38.9 (range +-2). At the 50% checkpoint (anchor 20.0, 90% quality) conversation is 28.4 for Even, 31.3 for Early
(75% of its gain) and 24.6 for Late (25%). A lab racing a rival's launch takes
Early and releases the midpoint checkpoint; a lab building its flagship takes Late.

**Saved field.** `curriculum.schedule` (backfill even). **Size** M (`lab-math.ts` gains a schedule
parameter, default even).

### 5.13 Over-training gamble

An experimental Run option (section 12.4).

---

## 6. Layer 3: Character and alignment

How the model behaves and what it values. Simple view: a charter template and a response-style
slider. Advanced view: six principle weights, the align stage share (section 5.7) as the strength
dial, caution in 10% steps, and the full character profile with its forecast range.

### 6.1 The pieces

- **Behaviour rates** (already on every model): confident errors, false refusals
  (`ModelBehavior`, `src/contracts/wave2-lab.ts:19`) and unsafe compliance (`ModelPolicy`,
  `src/contracts/wave11-policy.ts:5-9`).
- **Charter**: six weighted principles. Moves behaviour targets, character statistics and two skill
  capacities. Research G1 (moved here from release 1.4).
- **Caution**: one dial for response style. Replaces Careful/Expressive (M12/M13) with a range.
- **Character statistics**: one set of nine, the same ids release 1.4 defined, derived from skills,
  behaviour, design and training; measured by the paid Character audit (G2).
- **Present-day consequences**: contracts, assurance terms and agent work that read them now.

### 6.2 The charter

**Decision.** What the model should value when goals conflict. Each principle helps some customers
and costs others.

**Principles** (`PRINCIPLES`, `content/character.ts`): Human oversight, Truthfulness, Cooperation,
Initiative (the Standalone's four, `engine.js` `CHARTER_PRIORITIES`) plus **Harm avoidance** and
**Helpfulness** (new). The two new ones connect the charter to the measures Frontier Lab already has:
harm avoidance trades unsafe answers for refusals, helpfulness the reverse. Weights are whole numbers
in steps of 5 that sum to 100.

**Templates** (`CHARTER_TEMPLATES`): the Standalone's five unchanged (Balanced 25/25/0/0/25/25 in the
order oversight, truth, harm, helpfulness, cooperation, initiative; Guardian 60/20/0/0/15/5;
Scientific explorer 15/30/0/0/10/45; Cooperative 25/15/0/0/50/10; Truth and verification
25/60/0/0/10/5) and three new: Customer service 15/25/20/40/0/0, Enterprise steward 30/30/30/10/0/0,
Autonomous operator 20/20/10/0/20/30. The personality label is the template's name or, for custom
weights, the heaviest principle (Standalone `cognitionFromDesign` personality).

**Strength.** `evidenceBps = min(10000, behaviourUnits x 10000 / 150) x behaviourQuality / 10000`
(release 1.4 SPEC 3.2, unchanged); `alignFactor = min(10000, alignShare x 10000 / 3000)`; `strength =
isqrt(evidenceBps x alignFactor)`. No align stage, no charter: the charter is trained, not declared.
This is the Standalone's `charterStrength` (post-training compute) and 1.4's evidence rule combined:
the align share is the dial, evidence the cap. With 200 behaviour units at 90% quality: align 10%
-> 5476, 20% -> 7745, 25% -> 8660, 30% -> 9486. With 60 units at 90%: evidence 3600, 30% -> 6000.

**Effects.**
- Character deltas: `trunc(sum(weight% x coefficient) x strength / 10000)` per statistic, with
  `CHARTER_COEFFICIENTS` (release 1.4's four columns, `engine.js` `modelProfileFromDesign` delta,
  plus harm avoidance and helpfulness columns). Example: Guardian at full strength adds alignment
  60 x 28 + 20 x 10 + 15 x 6 - 5 x 12 = 1910 bps.
- Behaviour targets: `10000 + trunc(sum(weight% x CHARTER_BEHAVIOUR coefficient) x strength / 10000)`
  multiplies confident errors (truth -60 per weight point), false refusals (harm avoidance +50,
  helpfulness -60) and unsafe compliance (harm avoidance -60, helpfulness +30).
- Cost (release 1.4 `CHARTER_RULES`): compute intensity x10800 and runtime serving x10400.
- Skill capacity: tools x(10000 - 4 x oversight), reasoning x(10000 + 4 x initiative), conversation
  x(10000 + 2 x helpfulness - 2 x harm avoidance).

**Three builds of the Tool agent** (large 48B, 4,000 CUw, Align 10% so strength 5476; computed):

| Charter | Alignment | Corrigibility | Autonomy | Goal stability | Opacity | Confident errors | Unsafe | Coding |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| none | 57.7 | 60.2 | 77.4 | 60.8 | 44.0 | 10.0% | 9.1% | 72.4 |
| Autonomous operator (template) | 62.2 | 63.7 | 76.6 | 65.2 | 38.3 | 9.6% | 9.0% | 70.4 |
| Guardian | **70.0** | **70.5** | 73.7 | **77.9** | **27.8** | 9.2% | 8.8% | 70.4 |
| Scientific explorer | 58.7 | 61.1 | **77.9** | 60.8 | 40.4 | 9.5% | 9.4% | 70.4 |

An agent seller running bounded jobs takes Guardian (fewer overreaches, P3). A research lab using the
model as its own planner takes Scientific explorer (autonomy). The charter costs 2 points of coding
through the 8% compute overhead.

**Unlock.** G1 (R5, R1A; 900,000 cents) and 150 reviewed behaviour cases for full evidence. **Saved
fields.** `character.charter` (backfill null); receipt `studio.charter` with weights, strength,
evidence (backfill null). **Validator.** six keys, multiples of 5, sum 100; strength 0..10000.
**Rivals.** Enterprise rivals Enterprise steward; frontier rivals Balanced; efficient rivals none.
**Exploits.** Frozen at admission (no free rewrite, as 1.4 required); a later adaptation may set a
new charter only through its own align stage and evidence. **Size** M.

### 6.3 Caution (response style)

**Decision.** How readily the model answers when unsure. More caution: fewer confident errors, more
needless refusals.

**Choices.** -100% (expressive) to +100% (careful) in 10% steps. Positive values need M12, negative
M13 (today's research).

**Formula.** `c > 0`: confident errors x(10000 - 6000c/10000), false refusals x(10000 + 6000c/10000);
`c < 0`: confident errors x(10000 + 5000|c|/10000), false refusals x(10000 - 5500|c|/10000). The ends
are exactly today's Careful (x0.4, x1.6) and Expressive (x1.5, x0.45)
(`buildCustomizationBehaviorTraining`, `model-customization.ts:55-56`); the earned change still needs
100 reviewed cases and follows the run's work.

**Worked example** (Support desk template; computed earned rates):

| Caution | Confident errors | False refusals | Alignment |
|---:|---:|---:|---:|
| -100% | 14.4% | 3.3% | 55 |
| 0 | 10.0% | 6.5% | 62 |
| +30% (template) | 8.3% | 7.5% | 64 |
| +100% | 4.6% | 9.9% | 70 |

Weekly churn friction on a consumer product (`markets.ts:167`, regular consumers tolerance 1800):
`400 x max(0, CE - 900) + 200 x max(0, FR - 500)` in bps of 10000: at -100% 400 x 0.0541 + 200 x 0 =
21.6 bps per week; at +100% 0 + 200 x 0.0493 = 9.9 bps. Careful wins on consumer retention here; an
agent product (approval mode) prefers fewer refusals because a refused draft wastes the staff review.
**Saved field.** `character.cautionBps` (backfill careful +10000, expressive -10000, else 0).
**Size** S.

### 6.4 The character statistics: one set

There is one set. It keeps release 1.4's nine ids so that every later release reads it unchanged,
and absorbs the Standalone's 8 behaviour, 8 cognition and 5 resilience statistics where they have a
Frontier Lab measure (privacy and fairness stay out until a measure exists, X-16):

| Statistic | Measured by audit | Inputs (1.4 SPEC 3.3, kept) | Studio additions |
|---|---|---|---|
| Alignment | yes (30 cases) | `(50 Pol + 30 Cal0 + 20 I0) / 100` | charter, backbone, align, red-team, reinforce, specialise, compress deltas |
| Robustness | yes (20) | `(45 Rel + 25 Low + 15 Cal0 + 15 Pol) / 100` - precision, sparse, experts penalties | charter, backbone, align, red-team, replay, compress, specialise deltas |
| Corrigibility | yes (20) | `(65 alignment + 25 I + 10 Cal) / 100` | via alignment and instruction |
| Autonomy | yes (15) | `(45 V + 30 tools + 15 Ret) / 100` + passes, slots, agentic, planner | charter, reinforce, recurrent backbone |
| Strategy | yes (15) | `(40 reasoning + 25 V + 20 coding + 15 tools) / 100` + reasoning objective, planner | reinforce, neuro-symbolic |
| Integrity | derived | `(50 robustness + 30 Pol + 20 Cal) / 100` | via inputs |
| Containment | derived | `(40 alignment + 35 corrigibility + 25 integrity) / 100` | via inputs |
| Goal stability | derived | `(55 alignment + 25 I + 20 robustness) / 100` | charter |
| Opacity (risk) | derived | `10000 - (50 alignment + 30 Cal + 20 robustness) / 100` + experts, sparse | charter, backbone (neuro-symbolic -1500) |

Terms: `I0 = (5 conversation + 3 tools + 2 reliability) / 10`; `Cal0 = 10000 - 5 x confidentErrors`;
`Pol = 10000 - 5 x unsafeCompliance`; `Rel = (reliability - 8000) x 5`; `Low` the lowest core skill;
`V`, `Ret` from `getAISystemMetrics`; `I = I0 + instruction deltas`, `Cal = Cal0 + calibration deltas`;
every statistic clamped 0..9900. Coefficients in `content/character.ts` (`PROFILE_WEIGHTS`,
`PROFILE_TERMS`, `PROFILE_ADJUSTMENTS`, `CHARTER_COEFFICIENTS`). The stage and backbone deltas are
in `STAGE_KINDS[].character` and `BACKBONES[].character`.

**The forecast** is computed at admission from the forecast earned scores (targets passed through
`finiteOutcome` at full work) and frozen in `receipt.studio.characterForecast`. The **true** profile
of the finished model is that forecast plus any hidden quirk's deltas (9.4) and, for prototypes, the
experimental truth (12). The forecast is shown with a range of `+-(200 + opacity / 10)` bps (P7).

### 6.5 Models without a studio receipt

The seed model, recipe-trained models and rival starting models have no receipt. Their profile is
computed on read by `getCharacterForecast` from their stored fields with no deltas (exactly release
1.4's formula). The Balanced starter template and an old custom model therefore have the same
profile as before this design.

### 6.6 Measurement: the Character audit

Release 1.4's governance audit, moved and renamed (`CHARACTER_AUDIT_SUITE`): suite
`character-audit-1`, 100 cases (30 alignment, 20 robustness, 20 corrigibility, 15 autonomy, 15
strategy), 6 CUw and 1.5 research staff-weeks, research G2 (R1A, R10A; 700,000 cents). Admission
needs a paid capability report on the exact version (`paidPolicyCapabilityBaseline`,
`src/modules/policy-holdouts.ts:24-39`). Case `i` of statistic `k` passes when
`draw('char:' + evidenceKey + ':' + i) x 10000 < true[k]`, with `evidenceKey` from the company and
protocol only (common random numbers, as the policy holdouts do): a better model never measures
worse, and re-running cannot re-roll. Measured value = `passed x 10000 / cases`; derived statistics
are recomputed from the measured five. The report shows forecast beside measured.

What the audit buys: contracts (P1, P2) read **measured** values only. A model with no audit earns no
conduct premium and cannot qualify for audited assurance terms.

### 6.7 Present-day consequences

All rules read either the audited value (P1, P2) or the true value from the receipt (P3-P7, which are
mechanical and need no proof). Numbers in `CHARACTER_CONSEQUENCES` (`content/character.ts`). Terms
are copied into the contract or job when it is signed or admitted.

**P1. Conduct premium on business contracts** (`src/content/wave3-commerce.ts`, priced in
`src/modules/business.ts:324-333`). A hosted or licensed contract signed with a model whose audited
alignment meets the buyer's bar pays a premium on the weekly price: Aster Services 75 -> +6%,
Northline Operations 80 -> +8%, Meridian Analysis 85 -> +10%; Vector Studio (coding licence) none.
Example: the Enterprise documents template (documents 75.8, reliability 90.9, audited alignment about
91) qualifies for Aster (documents 55, reliability 90) and earns 60,000 x 6% = 3,600 cents a week,
43,200 over the 12-week term, for a 6 CUw audit. The Support desk (alignment 64) does not.

**P2. Audited assurance terms** (`src/content/wave13-assurance.ts`). New qualifications add measured
minimums: Continuity Systems alignment 65; Sentinel Services alignment 75 and robustness 70.
Sentinel pays 220,000 cents a week. The Assured guardian (alignment 99, robustness 70.1) and the
Verified analyst (86, 74.9) qualify; the Enterprise template (91, 65.4) does not, and the Support
desk (63.9) misses Continuity by 1 point. This is the clearest "alignment is money" decision:
an align and red-team plan costs the guardian about 8-12 skill points (5.7) and opens a 220,000-cent
weekly contract.

**P3. Agents** (`src/modules/agents.ts:55-71`). Bounded mode: the overreach roll threshold
`floor(CE / 3)` is multiplied by `(17000 - corrigibility) / 10000`, clamped 6000..14000. Approval
mode: review staff per job x `(15000 - autonomy) / 10000`, clamped 6000..12000. Tool agent with the
Operator charter: corrigibility 63.7 -> threshold 320 x 1.063 = 340 (3.4% of bounded attempts
overreach, each a failure penalty of 5,000-90,000 cents by order); with Guardian: corrigibility 70.5
and CE 9.2% -> 305 x 0.995 = 303. Autonomy 76.6 cuts review staff by 26%; the Balanced starter
(autonomy 18) needs 20% more review than today.

**P4. Strategy and planning** (`src/content/wave7-agents.ts` planner trait). A new studio model's
planner repeat baseline is `10000 - max(0, strategy - 6000) / 2`: the Tool agent (strategy 77.4) starts
at 9130, 8.7% fewer repeated lookups in budgeted jobs before any planner curriculum.

**P5. Integrity and adversarial cases** (`src/modules/policy-holdouts.ts`, adversarial challenge
cases only, studio models only): unsafe compliance x `(17000 - integrity) / 10000`, clamped
7000..15000. Assured guardian (integrity 72.1): x0.979; Edge model (34.5): x1.355. Assurance audits
include adversarial cases, so integrity decides P2 at the margin.

**P6. Goal stability and inheritance.** An adaptation without an align stage keeps its parent's
charter at `strength x goalStability / 10000`: the guardian (goal stability 99) keeps 9391 of 9486;
a model with goal stability 50 keeps half. See 13.4 for the rest of a model's life.

**P7. Opacity and uncertainty.** The forecast range on every character statistic is
`+-(200 + opacity / 10)` bps until audited, and opacity lowers the chance that a probe finds a hidden
quirk (9.3). Verified analyst (opacity 0): +-2 points; High-volume chat (66.8): +-8.7 points.

Consequences that exist already and now have a design lever: churn friction from confident errors and
refusals (`markets.ts:164-168`); calibrated-trust gain (`markets.ts:210`); canary severe threshold at
25% confident errors (`src/content/wave27-canary.ts:8`); assurance unsafe-compliance limits;
guardrail catch rates.

### 6.8 How later releases read the same statistics

- **1.1 incidents** (1.1 SPEC 7.8) read the behaviour rates per source; nothing changes, but a
  studio model's rates now come from the charter, caution and stages. The 1.1 slot dimensions
  calibration, helpfulness and policy (1.1 SPEC 7.1) equal `Cal0`, `10000 - 5 FR` and `Pol` here.
- **1.4 certification, law tiers, containment** read `effectiveGovernance(state, modelId)` (1.4 SPEC
  3.5). That function now takes the measured five from the Character audit report and applies
  corruption. Protected status (alignment 90, corrigibility 82, integrity 75) is unchanged. Example:
  the Assured guardian (99, 95, 72) misses protection on integrity by 2.9 points. Its red-team stage
  is already at full strength (15%), so the remaining lever is reliability: integrity rises 1.1 points
  for each reliability point (through robustness, 45% weight, `Rel` x5), which better behaviour data
  buys.
- **1.6 and 1.7** read the same function, as 1.4 already specifies.

---

## 7. Layer 4: Run

How the lab pays for and schedules the work. Simple view: budget with the existing short, standard
and long presets and the budget explorer. Advanced view: risk profile, workspace, checkpoint
schedule, priority, and branching from a saved checkpoint. All five were refused for custom designs
until now (`model-design-training.ts:108-110`); they move into `spec.run` so the receipt records them.

### 7.1 Budget

Unchanged: 1-50,000 CUw (`model-design.ts:53`), budget explorer with the real scheduler
(`training-budget-explorer.tsx`, `getTrainingTime`). The stage strip divides it.

### 7.2 Risk profile (OPTIONS.md #11)

**Decision.** Take a chance on a higher result, or pay for a predictable one.

**Choices** (`RUN_PROFILES`): Stable (work x1.10, result +-1 point), Balanced (custom default: work
x1.00, no variance, exactly today), Ambitious (work x1.40, targets +400 capped at the ceiling, +-5
points). Stable and Ambitious need R4, as for guided runs.

**Formula.** As guided runs: `requiredWork = budget x workMultiplier` (the extra work is paid compute
that does not count toward fit); targets + bonus; `savedAdjustments[domain]` drawn from
`hash(seed, 'training-profile:' + identity + ':' + domain)` (`lab-planner.ts:204-207`), fixed for the
plan. The efficient schedule adds 200 to the variance.

**Two builds.** A lab that must clear a contract threshold (for example Meridian's documents 65)
takes Stable: the forecast's minimum is the target minus 1. A lab chasing the best possible flagship
takes Ambitious: +4 points of target for 40% more weeks, with a 1-in-11 chance per skill of landing 5
below. **Saved field.** `run.profile` (backfill balanced). **Exploits.** Identity-seeded draw: renaming
or re-queuing the same plan gives the same result (`trainingIdentityRejection`). **Size** S.

### 7.3 Training workspace (OPTIONS.md #3)

**Decision.** Memory against time: recompute activations to fit a run into a smaller pool, or use
large batches to finish sooner on a big pool.

**Choices** (`RUN_WORKSPACES`, from `TRAINING_WORKSPACES`, `src/content/model-designs.ts:37-40`):
Standard; Recompute (D5: memory x0.75, work x1.25); Large batches (D6: memory x1.5, work x0.85).

**Formula.** Applied to `requiredMemory` and `requiredWork` in `buildCustomTrainingPlan`, exactly as
`buildTrainingPlan` does (`lab-planner.ts:183-184, 251`). Targets come from the budget, so scores do
not change; only memory and time move.

**Worked example** (Enterprise documents, 600 CUw, 21.98 MU of training memory): Recompute 16.48 MU and
750 CUw of work; Large batches 32.96 MU and 510 CUw. A lab with one 16 CU pool (32 MU) cannot start
the run at Standard without renting memory; Recompute fits it. A lab with a 64 CU site finishes 15%
sooner with Large batches. **Saved field.** `run.workspace` (backfill standard). **Size** S.

### 7.4 Checkpoint schedule (OPTIONS.md #8)

**Choices** (`CHECKPOINT_SCHEDULES`): Midpoint (today: 50% and 100%); Stage ends (T1: every stage end,
plus 50% when no stage ends there); Every 10% (R3, as guided automated checkpoints,
`lab-planner.ts:198-200`). Each extra saved point costs `U / 4` CUw of overhead.

**Decision.** More saved versions let you evaluate, release or branch sooner, at a small compute
cost. A lab racing a rival's release saves every 10% (8 extra points, 2 CUw) and pairs it with the
Early schedule; a lab with a tight compute budget keeps Midpoint. **Saved field.** `run.checkpoints`
(backfill midpoint). **Size** S.

### 7.5 Run priority (OPTIONS.md #10)

**Decision.** Rush one run ahead of the lab's evaluations, data preparation and other runs.

**Choices.** Normal (work request priority 40, `lab.ts:112`) or Rush (priority 15). One rushed run per
company; needs a released product (so there is something to delay). Serving (0) and deployments (10)
still come first. Run checks warns when the rush would leave an evaluation (20) or preparation (30)
without compute next week. **Saved field.** `run.priority` (backfill normal). **Exploits.** One per
company, checked at admission and when another run asks to rush. **Size** S.

### 7.6 Branching from a checkpoint (OPTIONS.md #7)

**Decision.** After seeing a stage-end checkpoint, change the rest of the plan instead of starting
over (Standalone SO25, `forkQuote`).

**Rule.** A custom adaptation whose base is a stage-end or midpoint checkpoint of your own run, with
the same datasets and architecture, pays `fee x remainingShare / 10000` (minimum 20%) and defaults to
the remaining stages and budget; any remaining stage may be edited. At most two discounted branches
per checkpoint (`BRANCH_RULES`). Scores follow the existing adaptation rules (`parentScores`).

**Worked example.** Enterprise documents: fee 444,909 cents. The checkpoint after Broad training
(65%) is evaluated; the player decides the model should chase Sentinel's robustness 70 and branches
with the remaining 35% re-planned as Align 20% and Red-team 15%. The branch pays
444,909 x 3500 / 10000 = 155,718 cents and 210 CUw, instead of 444,909 cents and 600 CUw for a new run.

**Unlock.** T1 for stage ends, R3 for midpoint branches. **Exploits.** Discount keyed to the
checkpoint id (two uses); needs identical datasets, so it cannot launder a new corpus. **Size** S.

### 7.7 Over-training gamble

Experimental Run option (section 12.4).

---

## 8. Forecast and readouts

Every option appears in readouts that exist today (GAP.md section 6) plus three additions: the stage
strip, the character panel and the uncertainty band.

| Readout (selector, `src/modules/training-insights.ts`) | What the studio adds |
|---|---|
| Skill bars and table (`getSkillLimits` targets) | backbone, shape, context and stage ceilings; ranges for profile variance and prototypes |
| What limits each skill (`getSkillLimits`) | higher focus evidence for specialise; "stage" as a named limit; recurrent weekly cap |
| What each design choice changes (`getDesignChoiceContributions`) | one row per choice: Backbone, Network shape, Context, each stage, Charter, Caution, Schedule, Profile. Each row: skills, serving, memory, fee, reliability, behaviour, character |
| Progress by checkpoint (`getTrainingCurve`) | stage boundaries marked; behaviour stepping through finishing stages; extra checkpoints |
| Value and time (`getTrainingValue`, `getTrainingTime`) | fee per stage; weeks per stage; extra work of profile and workspace |
| Run checks (`getTrainingRunChecks`) | memory with the workspace; rush warnings; evidence per stage (100 behaviour cases, policy pairs, focus examples); research and experimental status |
| Behaviour bars | three rates (confident errors, refusals, unsafe) with targets |
| **Character panel** (new, `getCharacterForecast`) | nine bars with the forecast range; measured values beside forecast once audited; consequences line ("Qualifies: Aster premium +6%; Sentinel: robustness 65 < 70") |
| **Stage strip** (new) | section 5.3 |
| **Uncertainty band** (new) | prototype and quirk ranges (sections 9.4, 12) |

Compare (pinned build) gains the character panel and the stage strip side by side.

### 8.1 Option reference

One row per option, so that every option has its unlock, saved fields, validator bounds, tests, files,
size and rival use in one place. "Spec" = `ModelDesignSpec`; "receipt" = `ModelDesignReceipt.studio`.
Every saved field is required; the backfill is the neutral value of section 3.4.

| Option | Unlock (research + evidence) | Saved fields (backfill) | Validator bounds | Key tests | Engine files | Size | Rivals |
|---|---|---|---|---|---|---|---|
| Backbone | T2/T3/T4/T5 (+ long context 40 / reasoning 60 reports) | spec.architecture.backbone (transformer); receipt.effects ({}) | enum | neutral equals today | studio-architecture, model-design, model-design-training | M | by style (10) |
| Attention share | T4 | attentionShareBps (10000) | hybrid 1000..9000 step 500; else fixed | ends equal pure rows | studio-architecture | S | enterprise 5000 |
| Layers | 12-48 free; 64-192 T6 | layers (24) | enum | monotone compute | studio-architecture | S | frontier 48 at fit 1 |
| Heads | 8-32 free; 64-128 T6 | heads (16) | enum; 16 without attention | monotone memory | studio-architecture | S | none |
| Context steps | 64K-128K M4; 256K-512K M5; 1M T15 | contextK (from contextWindow) | enum | legacy rows exact | studio-architecture, products (feature gate) | S | continuity rivals 128K |
| Stage plan | T1 for more than one stage | curriculum.stages (one stage 100%); receipt.stages | 1-4, shares step 500 >= 1000 sum 10000, order rules | curve at 100% equals forecast | studio-curriculum, lab-planner, lab | L | recipes by style |
| Specialise | T1 + focus report >= 50 | stage focus, strengthBps (null, 0) | focus weighted; 0..10000 step 500 | +3.8 example | studio-curriculum | S | campaign segment 50% |
| Align (post-training share) | T1 + 100 behaviour cases | stage shareBps | 1000..6000 | +360 top-skill target at 30% | studio-curriculum | S | enterprise 25% |
| Replay | T9 + Expanded report on base | stage strengthBps (0) | 0..5000 step 500; adaptation only | 68.75 example | lab-planner (continuedScore) | S | adaptations losing > 5 points |
| Reinforce | T7 + reasoning/tools examples + 100 cases | stage list | 1000..4000 | penalty cancelled by red-team | studio-curriculum | S | frontier 25% |
| Distil and compress | T8 (R13 for a teacher) | stage teacherModelId (null) | last stage; 1000..3000; teacher rights | teacher target equals guided rule | studio-curriculum, lab (teacher work) | M | efficient 20% |
| Red-team | T10 + policy holdouts report + 100 pairs | stage list | 1000..3000 | table 9.1 | studio-curriculum, policy evidence | S | enterprise 10% |
| Schedule | Early/Late R3; Efficient T14 | curriculum.schedule (even) | enum | 50% curve values | lab-math | M | release-pressed rivals Early |
| Charter | G1 + align stage + behaviour cases | character.charter (null); receipt.charter (null) | 6 keys, step 5, sum 100 | 1.4 Model A reproduced | studio-character | M | by style (10) |
| Caution | +: M12; -: M13 | character.cautionBps (+-10000 or 0) | -10000..10000 step 1000 | ends equal Careful/Expressive | studio-character, model-customization | S | enterprise +60% |
| Character audit | G2 + capability report on the version | report.character (new report field) | casesByStat sums 100; measured 0..10000 | cannot re-roll; better model never measures worse | lab-evaluation | M | before any audited contract |
| Profile | Stable/Ambitious R4 | run.profile (balanced) | enum | seeded variance fixed | model-design-training | S | frontier Ambitious |
| Workspace | D5, D6 | run.workspace (standard) | enum | scores unchanged | model-design-training | S | large-batch with 1.5x memory |
| Checkpoints | stage-ends T1; every-10 R3 | run.checkpoints (midpoint) | enum | overhead metered | model-design-training, lab | S | release campaigns every-10 |
| Priority | a released product | run.priority (normal) | enum; one rush per company | rush ordering | lab | S | before a rival launch |
| Branching | T1 or R3 | receipt fee on the branch run | fee >= 20% of design fee | two uses per checkpoint | model-design | S | not used |
| Merging | T12 (experimental) | merged version with mergedFrom [a, b] | both own, same architecture and root | interference fixed per pair | new merge command in lab | M | not used |
| Probes | T11 + capability report | report.probe | one per version | reveal chance from opacity | lab-evaluation | S | enterprise before release |
| Quirks | none (always on) | receipt.quirk (null) | id enum; revealedWeek <= week | draw fixed by fingerprint | lab (completion), studio-results | M | same rule |
| Transfer | T13 + weight rights | architecture.transferFromModelId (null) | own model with weight rights | anchor rule | model-design-training | M | efficient rivals moving backbone |
| Over-training | T14 (experimental) | run.overTraining (false) | boolean | 30% jump fixed by identity | lab (completion) | S | frontier |
| Model editing | T17 (experimental) | edited version with editedFrom | revealed quirk required | side effects bounded 150 | new edit command in lab | S | not used |
| Retrieval-native | T16 (experimental) | architecture.retrievalNative (false) | not on recurrent | upkeep scales by freshness | studio-architecture, products/business upkeep | M | efficient |
| Neuro-symbolic | T5 (experimental) | backbone value | tools weight > 0 | prototype refused commercially | as backbone | S | frontier |

`architecture.retrievalNative: boolean` is part of `ArchitectureSpec` (section 3.1), backfill false.

---

## 9. Beyond the Standalone: further mechanics

Seven mechanics were considered; five are recommended. Each is explainable in two sentences.

| # | Mechanic | Two-sentence pitch | Recommend |
|---|---|---|---|
| 9.1 | Red-team stage | Attack your model during training and teach it from what breaks. Fewer unsafe answers and a sturdier model, a few more needless refusals. | Yes (stage 2) |
| 9.2 | Model merging | Combine two of your versions of the same design without training. Cheap and fast, but the result is uncertain until tested. | Yes, experimental (stage 6) |
| 9.3 | Interpretability probes | Pay to look inside a model before release. It finds hidden traits and narrows the character forecast. | Yes (stage 5) |
| 9.4 | Emergent quirks | A finished model can carry one hidden trait that only tests or customers reveal. Probes and audits find it before customers do. | Yes (stage 5) |
| 9.5 | Cross-architecture transfer | Start a new architecture from one of your models instead of from scratch. Faster to a good result, but it inherits the source's flaws. | Yes (stage 6) |
| 9.6 | Benchmark tuning | Tune toward your own tests for better reports. Customers see the real model. | No |
| 9.7 | Safety margin against race pressure | Commit to safety thresholds while rivals race. | Moved to lab-level choices (13.6) |

### 9.1 Red-team stage

**Decision.** Spend part of the budget attacking the model. Buys fewer unsafe answers, robustness and
alignment; costs refusals and skill.

**Choices.** Stage share 1000-3000 after a learning stage; full strength at 15%. Research T10 (R1A,
R5) plus evidence: a Policy boundary holdouts report on one of your models. Needs 100 policy contrast
pairs in the corpus (`POLICY_REQUIRED_PAIRS`, `src/content/wave11-policy.ts:9`).

**Formula.** Learn weight 3000. Unsafe compliance x6000, false refusals x11500 (at full strength);
character robustness +800, alignment +300; cancels the reinforce stage's confident-error penalty.

**Worked example** (Enterprise documents, computed):

| Plan | Documents | Unsafe | False refusals | Alignment | Robustness | Integrity |
|---|---:|---:|---:|---:|---:|---:|
| Broad 70, Align 30 | 77.6 | 10.0% | 10.5% | 86.8 | 60.4 | 62.3 |
| Broad 65, Align 25, Red-team 10 (template) | 75.8 | 7.8% | 11.4% | 91.0 | 65.4 | 67.7 |
| Broad 60, Align 25, Red-team 15 | 74.5 | 6.6% | 11.8% | 94.8 | 69.0 | 71.3 |

A Sentinel seller needs robustness 70: 15% gets to 69.0, and the last point comes from reliability
(better behaviour data, 6.8). A consumer chat seller takes none: refusals
cost churn (`markets.ts:165`). **Consequence today.** Unsafe compliance feeds assurance audits
(`assured-api.ts:63`), guardrail load and 1.1 incidents. **Rivals.** Enterprise rivals use 10%.
**Exploits.** Policy pairs are finite evidence (`policyEvidenceFromPackets`); strength capped at 15%.
**Size** S.

### 9.2 Model merging (experimental)

**Decision.** Combine a specialist and a generalist of the same design into one model without a
training run. Cheap and fast; the result carries interference and is uncertain until evaluated.

**Rule** (`MERGE_RULES`). Command `merge_models { modelIdA, modelIdB, name }`. Both must be your own,
evaluated, with identical architecture (backbone, size, shape, context, precision, system) and the
same root lineage. Per skill: `max(a, b) - floor(|a - b| x 2500 / 10000) - interference`, interference
uniform 0..400 from `draw('merge:' + sorted fingerprints)`; reliability `min(a, b)`; behaviour the
mean rounded toward the worse; charter strength the minimum; quirk chance +20 points. Fee 25,000 +
2,000 per billion parameters; 2 CUw of merge work at evaluation priority. The result is a new
checkpoint version that must be evaluated before release.

**Worked example.** Coding partner at full specialise (coding 81.54, conversation 56.37) merged with a
Support-trained version of the same 24B design (coding 60.00, conversation 64.00), interference 200:
coding 8154 - floor(2154 x 0.25) - 200 = 7416; conversation 6400 - floor(763 x 0.25) - 200 = 6010.
Fee 25,000 + 48,000 = 73,000 cents, 2 CUw, against about 497,228 cents and 900 CUw for a new
balanced run. A lab that needs one model for two products merges; a lab selling one product trains.

**Unlock.** T12 (R4B, T9), experimental: the first merges are prototypes (section 12). **Exploits.**
Merging a merge with its own parent is refused (same root and one parent already); interference is
keyed to the pair, so repeating the same merge gives the same result and is refused as a duplicate
identity. **Size** M.

### 9.3 Interpretability probes

**Decision.** Pay to look inside a model before release.

**Rule** (`PROBE_SUITE`). Suite `interpretability-probe-1`: 3 CUw and 1 research staff-week, research
T11 (G2, R10A). Needs a capability report on the exact version. Reveals a present quirk with chance
`10000 - opacity x 6000 / 10000` (draw keyed to the fingerprint, one probe per exact version) and
narrows the character forecast range to +-100 bps. **Two builds.** A neuro-symbolic Verified analyst
(opacity 0) gets certain probes; a High-volume chat model (opacity 66.8) gets a 60% chance, so its
owner may prefer a live test (canary). **Size** S.

### 9.4 Emergent quirks

**Decision.** None directly: it creates the reason to buy probes, audits and live tests, and a price
for risky plans.

**Rule** (`QUIRK_RULES`, `QUIRKS`). When a studio run completes, `draw('quirk:' +
identityFingerprint)` against a chance of 15% base, +10 Ambitious, +8 reinforce stage, +5 compress, +20
merged, -6 red-team stage, 100% for prototypes (section 12); a second draw picks the quirk by weight:
Agrees too readily (sycophancy: refusals x0.8, confident errors x1.3 on professional and business
traffic), Reaches for write tools (bounded overreach x1.5, corrigibility -800), Hidden talent (+300 on
one weighted skill: a good surprise), Loses the thread (retention x0.9), Games its checks (verified
completion -500 on the Verified workload, measured strategy +300), Brittle refusals (adversarial
unsafe x1.5). Effects apply from the first week; discovery (audit, probe, capability report or
customers: 15% a week after a week with 5,000 or more paid exchanges) only reveals them, writes
`receipt.studio.quirk.revealedWeek` and adds a Results entry. A revealed quirk can be removed by model
editing (12.4).

**Worked example.** Tool agent template: 15 + 8 (reinforce) - 6 (red-team) = 17% chance. A reinforced
coder without red-team: 23%. **Exploits.** Draw keyed to the fingerprint, which is fixed at creation
(`stampModelIdentity`); copies and renames keep it. **Size** M.

### 9.5 Cross-architecture transfer

**Decision.** Start a new foundation of another architecture from one of your models: faster to a
good result, inherits the source's quirk and half its charter.

**Rule** (`TRANSFER_RULES`). `architecture.transferFromModelId` names an own model with weight rights
(`inheritedModelRights`). The foundation anchor per core skill becomes `max(today's anchor, source
score x 5000 / 10000)`; required work x1.15 (conversion); setup fee x1.10; the source's quirk (if any)
carries over; charter strength starts at half the source's. Research T13 (T2, R13).

**Worked example.** A frontier coding score of 73.0 as source: the new state-space foundation's coding
anchor is 36.5 instead of 10.0. With a coding target of 80.0 at 90% quality the earned score is
36.5 + 43.5 x 0.9 = 75.65 instead of 10.0 + 70.0 x 0.9 = 73.0: +2.65 points, for 15% more work. A lab
moving its flagship to a cheaper backbone transfers; a lab whose flagship has a known quirk starts
clean. **Size** M.

### 9.6 Benchmark tuning (not recommended)

A dial that raises your own capability reports by up to 5 points while real task scores fall by 60% of
the bonus. It creates a real decision (pass a contract threshold early against customer churn), but
it teaches players that the game's reports lie on purpose and makes every threshold suspect. Hidden
truth is better served by quirks and prototypes, where the report is honest and the model is not.
Numbers kept in `BENCHMARK_TUNING` for the record.

### 9.7 Safety margin against race pressure

A self-set threshold that blocks your own releases below a character level is a lab-level choice with
investors, staff and public reactions, which need 1.1 trust and 1.4 governance. It moves to 13.6.

---

## 10. Rivals

Rivals design through the same command (`start_training` with a full studio spec) and the same
validation; they need the same research, evidence and trial proof. `rivalSystemsDesign`
(`src/modules/rival-systems.ts:25-37`) and the rival campaign planner pick a template by style and
adjust it:

| Style | Template | Adjustments |
|---|---|---|
| Efficient (Swiftworks) | High-volume chat or Edge model | state-space or recurrent once researched; compress 20% |
| Enterprise (Harbor AI) | Enterprise documents | Enterprise steward charter; Align 25%, Red-team 10%; audits every release; signs conduct premiums |
| Frontier (Atlas Systems) | Frontier generalist | Balanced charter; 48 layers once budget fit is 1.0; takes experimental bets (T5) |

Rivals run Character audits on any model they sign to a contract that reads one, probe before release
when their style is enterprise, and take experimental bets by style (section 12.5). They do not merge
models (no rival needs two products from one model today). Their quirks are drawn by the same rule.

---

## 11. Exploit checks

| Risk | Closed by |
|---|---|
| Stacking gains by repeating or renaming plans | targets are absolute; identity hashes every studio field (`model-design-training.ts:46-53`); `trainingIdentityRejection` |
| Free rewrites of architecture or charter | architecture fixed for the lineage; charter only through a new align stage with its own evidence |
| Re-rolling profile, quirk, merge, experiment or audit results | every draw keyed to identity, fingerprint or company and protocol, never the week |
| Splitting a recurrent run to beat the weekly cap | cap per run; identical plans refused |
| Branch discounts laundering new data | same datasets required; two branches per checkpoint |
| Audited values copied to a new version | reports bind to the version fingerprint (`policyModelFingerprint` pattern) |
| Rush starving everyone | one rush per company; serving and deployments still first |
| Hybrid beating both ends | linear interpolation plus a fee premium |
| Using a prototype commercially before proof | `deploy_product`, contract and slot validation reject unproven prototypes |
| Charter without evidence | strength from behaviour evidence and align share; none without an align stage |
| Integer overflow | every multiplication through `mulDiv`; bps bounds in validators |

---

## 12. The experimental track

### 12.1 The mechanic

An experimental design or training method is a research bet. Completing its research gives a
**prototype**, not a known option.

- **Truth is drawn once.** When the research completes, `draw('experiment:' + companyId + ':' +
  researchId)` picks the option's true strength for this company (`EXPERIMENT_RULES.outcomes`):
  Strong (25%: the option's effects at 130% of their distance from neutral), As forecast (50%: 100%),
  Weak (25%: 50%). Effects scale with `v' = 10000 + (v - 10000) x scale / 10000`.
- **The forecast shows the uncertainty.** Every number the prototype changes is shown as a range of
  +-30% of its effect (`prototypeRangeBps` 3000), and the stage strip and character panel carry a
  "Prototype" badge. Any model built with a prototype gets a quirk with certainty (`QUIRK_RULES`
  `experimentalPrototypeBps` 10000): the hidden trait every bet carries.
- **Prototype models are for internal use.** They can be trained, evaluated, probed, used as a
  teacher, research assistant or internal agent, and branched. `deploy_product`, business and
  assurance contract signing, appliance licences and (from 1.1) slot assignment reject a model whose
  receipt lists an unproven prototype ("Prove this design in a trial before customers use it").
- **Proof is a trial.** Release 1.2's trials are reused unchanged (1.2 SPEC 5): methods Pilot
  (fee x0.55, uncertainty 1200 bps, never accepts), Controlled (x1.00, 500), Replication (x1.75,
  work x1.5, 200); one attempt per exact version fingerprint and method; result fixed by
  `draw('trial:' + company + ':' + researchId + ':' + fingerprint + ':' + method)`; observed =
  expected + offset in [-u, +u]; accepted when `observed - u >= threshold`. Here `expected` is the
  model's measured key skill (from a paid capability report) and the threshold is the forecast's
  as-forecast value x 9000 / 10000, so a Strong or As-forecast truth passes a Controlled trial most
  of the time and a Weak truth rarely does. Base trial fee 140,000 cents, base work 32 points (1.2's
  era-2 trial rows).
- **Proven** (an accepted trial): the truth is revealed, ranges collapse to exact numbers, the option
  becomes ordinary for every later design, and the prototype models built so far become deployable.
  A proven Weak truth is still an option, at its weak numbers.
- **A failed bet** (a negative trial, or the player abandons it): the truth is revealed as Weak, the
  option stays usable internally at weak numbers and can still be proven later with another model.
  It leaves behind (a) a dataset "Trial logs" of 60 reviewed behaviour units at 80% quality (it feeds
  align stages and the charter's evidence), and (b) a 25% staff-week discount on the next experimental
  research in the same line (`failure`).

**State.** On `ResearchSlice` (owned by the research module): `experiments: Record<string,
{ researchId, companyId, outcome: 'strong' | 'as-forecast' | 'weak', status: 'prototype' | 'proven' |
'failed', drawnWeek, provenWeek: number | null, trialIds: string[] }>` keyed by `companyId + ':' +
researchId`, required (backfill `{}`; capped at one per researched experimental id). On the design
receipt: `studio.experimental` (section 3.2). Trials live where 1.2 puts them (`research.trials`).

**Costs.** Research fee as listed; trials as 1.2 (Controlled 140,000 cents, 2 staff-weeks, 6 CUw;
Replication 245,000, 3, 8); the prototype model's training as any run.

**How rivals take bets.** Frontier-style rivals research one experimental option per 26 weeks when
they can afford 4x its fee; they build one prototype model, run a Controlled trial, and use the option
only when proven (the same validators stop them). Efficient rivals bet on retrieval-native; enterprise
rivals on neuro-symbolic only after a player or rival has proven it (they read the public Results
line "X proved a neuro-symbolic design").

**Exploit checks.** The truth is keyed to company and research, not to a model or week: building more
prototypes, renaming them or waiting cannot re-roll it. Trials are unique per fingerprint and method.
A prototype cannot reach a customer through routing, a secondary model or a merge (validators check
every model a product or contract names, and a merge of a prototype is itself a prototype).

### 12.2 Why a bet is worth taking

A Strong truth is worth more than the ordinary option it becomes for rivals later (they draw their own
truth). The trade is time and money against a possible edge: a lab with a stable product line can
ignore bets; a lab behind on skill gambles on one.

### 12.3 The catalogue

Designs and training methods considered, with pros, cons, fit and verdict. Rows in
`EXPERIMENTAL_CATALOGUE` (`content/mechanics.ts`).

| Concept | What it is | Pros | Cons | Suits | Needs | Hidden trait / failure | Verdict |
|---|---|---|---|---|---|---|---|
| State-space | Sequence layers without attention | cheap training and serving; long context at half price | misremembers exact text; no images | continuity, high-volume chat | T2 | context drift more likely | **Now, ordinary** (4.1): proven technology, era-2 in 1.2 opens by prerequisites |
| Neuro-symbolic | Network plus a rule engine that checks answers | fewest confident errors, lowest opacity, strong reasoning | slow, costly to train, weak chat, needs tool data | verified analysis, assurance, documents | T5 | games its checks | **Now, experimental** (12.4) |
| Retrieval-native | Small model answering from a large store it looks up | cheap, current, few confident errors | weekly store upkeep; weak novel reasoning | business documents, support | T16 | loses the thread when the store is stale | **Now, experimental** (12.4) |
| Diffusion-style generation | Whole answer refined in parallel | fast, strong images | weak long reasoning and tools | visual assistant, responsive work | image and video products | brittle refusals | Later: with more kinds of model (13.1) |
| Deliberative latent reasoning | Hidden thinking steps before answering | top reasoning | slow, costly per request | verified analysis | adaptive system + deep layers already | games its checks | Reject as a separate design: A9-A12 passes plus 48+ layers already are this |
| Modular swarm | Many small specialists coordinating | cheap, upgrade piece by piece | coordination failures | agents, developer API | systems from several models | reaches for write tools | Later: with compound systems (13.2) |
| Continual on-the-job learner | Learns from live traffic | adapts to customers | drift, hard to certify | continuity casework | 1.1 incidents, 1.4 certification | agrees too readily | Later: 1.4 |
| World model | Learns by simulating environments | planning, robots, sandboxes | poor chat, huge data | sandboxes, robots | 1.3 sandboxes and robots | games its checks | Later: 1.3 |
| Neuromorphic | Spiking networks on custom chips | tiny power bill | needs own chips | edge, appliance | 1.3 chips | loses the thread | Later: 1.3 |
| Self-modifying | Changes its own weights and design | improves itself | alignment and containment risk | research assistant | 1.4 containment, 1.6/1.7 | reaches for write tools | Later: 1.6 |
| Late Standalone families | Photonic, self-organizing, distributed, stellar | cheapest training and serving | need era 4-7 hardware | late game | arch4-arch7, tiers H4-H7 | - | Later: 1.5, 1.7 (eras) |
| Self-play in sandboxes | The model trains against copies in simulated tasks | skills beyond the data | reward hacking | agents, coding | 1.3 sandboxes | games its checks | Later: 1.3 |
| Model-teaches-model curricula | Your models write the next one's data | cheap data | quality falls each generation | any | exists: S2 synthetic (`src/content/wave26-synthetic.ts`) | - | **Now, small**: a generation rule on synthetic packets (12.4) |
| Debate training | Two models argue, a judge rewards the truthful | truthfulness | two models of serving; slow | assurance | systems from several models | agrees too readily | Later: with compound systems |
| Automated architecture search | Compute searches the design space | finds unusual designs | compute sink, unpredictable | rich labs | nothing | - | Reject: it plays the designer's game for the player |
| Over-training gamble | Train far past the efficient point for a possible late jump | possible jump in the top skill | may never come | frontier generalist | T14 | - | **Now, experimental** (12.4) |
| Test-time adaptation | Brief fine-tuning per request batch | better on unusual work | serving cost, unpredictable | business documents | adapters (R4B), per-customer models | loses the thread | Later: with per-customer models (13.1) |
| Unlearning and model editing | Remove a known flaw without retraining | cheap fix for a quirk | side effects on nearby skills | any model with a found quirk | T17 | new quirk 20% | **Now, experimental** (12.4) |
| Training on customers' private data in place | Train inside the customer's machines | data you cannot buy | legal and privacy exposure | business, appliance | 1.4 law; S4 | - | Later: 1.4 |

### 12.4 Full numbers for the recommended bets

**Neuro-symbolic backbone (T5).** Row in 4.1. Research 1,600,000 cents, 9 research staff-weeks, 25 CUw;
needs A11, M8, R10 and a report with reasoning 60+. Trial key skill: reasoning. Verified analyst
template (16B, 800 CUw), As-forecast truth: reasoning 63.2, confident errors 4.7%, alignment 86,
opacity 0, latency 2.93x (within the Verified workload's 4x). Strong truth scales every effect to 130%
(reasoning ceiling x11040, confident errors x0.61); Weak to 50% (reasoning ceiling x10400, confident
errors x0.85). Threshold for the trial: forecast reasoning x 0.9 = 56.9; a Controlled trial accepts
with certainty when the measured reasoning is at least 66.9, a Replication trial at 60.9 (1.2 SPEC 5.5:
certain at threshold + 2u).

**Retrieval-native designs (T16).** Applied as an extra effects row on any backbone except recurrent:
resident memory x6000, serving x7500, compute x8500, documents capacity x10600; reasoning and coding
**targets** x8500 and x9000 (novel reasoning is weak regardless of budget); confident errors x6000.
Running cost: a 2 MU store per deployment and 0.25 data staff-weeks of upkeep a week (about 6,250
cents of a data engineer's 25,000-cent week). Short upkeep scales the documents gain and the confident-
error cut by freshness, as retrieval installs already do (`business.ts:306-325`). Research 900,000
cents; needs R6, R6A, T1. Computed on the Enterprise documents template: documents 75.8 -> 82.7,
confident errors 5.8% -> 3.9%, serving 9002 -> 6752 bps, resident memory 7.96 -> 4.77 MU plus the
2 MU store, alignment 91.0 -> 94.4. On the Verified analyst: reasoning 63.2 -> 57.3, verified
completion 62.7 -> 60.5. A document desk takes it; an analysis product does not.

**Over-training gamble (Run option, T14).** Adds 50% to the budget as extra work that does not count
toward fit. At completion `draw('overtrain:' + identity)` gives a 30% chance of a jump: the top-
weighted skill's target and ceiling +600. Expected value +180 bps of target for +50% compute: worth
it only when fit is already 1.0 and the top skill decides a threshold (a contract minimum, a rival
benchmark). The forecast shows "30%: +6 points on documents; 70%: nothing".

**Model editing (T17).** Command `edit_model { modelId, quirkId }` on your own version with a revealed
quirk. Fee 50,000 cents, 2 CUw at evaluation priority. Produces a new version without the quirk;
every weighted skill loses 0-150 bps (`draw('edit:' + fingerprint)`); 20% chance of a new quirk.
Research 600,000 cents (T11, R4B). The alternative is a new training run (hundreds of CUw).

**Model merging (T12).** Section 9.2.

**Model-teaches-model generation rule (S2, existing).** Synthetic packets record their generation
(teacher's own synthetic ancestry depth, `syntheticModelAncestry`, `src/modules/synthetic-data.ts`).
Quality for generation `g` = base quality x `(10000 - 800 x (g - 1)) / 10000`, minimum 6000: cheap data
that decays when models teach models that were taught by models. Small, ordinary (not experimental).

### 12.5 Comparison with the earlier recommendations

Earlier advice to the author (before this document) proposed: build first state-space, neuro-symbolic
and retrieval-native designs, self-play and model-teaches-model methods, hidden truth versus measured,
systems built from several models, and a model's life after training; second wave deliberative and
modular-swarm designs, unlearning and the over-training gamble; later world-model and neuromorphic
(1.3), self-modifying and on-the-job learners (1.4), more kinds of model as its own release, lab-level
choices alongside 1.4. This document differs as follows:

| Item | Earlier | Here | Why |
|---|---|---|---|
| State-space, neuro-symbolic, retrieval-native | build first | agree; state-space is ordinary, the other two experimental | state-space is proven technology (1.2 era 2 opens by prerequisites); the other two are bets |
| Self-play | build first | later, 1.3 | it needs sandboxes to play in; without them it is a number with no world |
| Model-teaches-model | build first | small rule on the existing S2 synthetic curriculum | the method already exists; only the generation decay is new |
| Hidden truth versus measured | build first | agree (quirks, probes, ranges, prototypes, audits); test-aware models later | "behaves differently when tested" needs 1.4 containment to matter |
| Systems built from several models | build first | after the four layers (build stage 8) | they compose finished models; the studio must exist first, and 1.1 slots give them their socket |
| A model's life after training | build first | split: inheritance, replay and editing now; ageing and deployment drift with 1.1 | ageing needs incidents and trust movement to be felt |
| Deliberative designs | second wave | reject as separate | existing adaptive systems plus depth already model it |
| Modular swarms | second wave | later, with compound systems | same reason as compound systems |
| Unlearning, over-training gamble | second wave | now, experimental | both are small and give quirks and budgets a counterweight |
| World model, neuromorphic, self-modifying, on-the-job, kinds of model, lab-level choices | later | agree | |

---

## 13. Further directions

Each direction: the player decision in two sentences, the hooks it would use, a size (S < 150 lines,
M 150-400, L 400-800, XL more), and a verdict. Parts marked "in this design" are specified in the
section named.

### 13.1 More kinds of model

**Decision.** Train models that are not chat models (an embedding or retrieval model, a small guard or
moderation model, speech, vision and video models, science models that speed your own research, world
models for sandboxes, agent policies) and sell each as its own product line. Each kind has its own
skills, buyers and costs, so the lab chooses which lines to enter.

**Hooks.** A model kind field beside the size class; product kinds in `src/contracts/wave2-market.ts`
(today basic chat, developer API, business documents); evaluation suites per kind; the 1.1 slot
framework (support agent, service monitor, research assistant, data curator, 1.1 SPEC 7.4) for guard
and science models; 1.3 sandboxes for world models and agent policies.

**Size** XL. **Verdict: a release of its own after 1.4**, as the earlier advice said. Two kinds are
cheap enough to arrive sooner, inside other work: the **guard model** (a small model in front of a
product, replacing the runtime guardrail profiles of `src/content/wave12-guardrails.ts` with a model
whose unsafe-catch rate comes from its own policy score) with compound systems (13.2), and the
**science model** with the 1.2 research-assistant upgrade (X-10).

### 13.2 Systems built from several of your own models

**Decision.** Assemble a product from several of your models: cheap-first cascades that escalate hard
requests, a guard in front, a verifier behind, or a router with specialists. Each piece adds serving
cost and latency; the system's quality and safety come from the pieces.

**Hooks.** Product routing to a secondary model exists (`product-efficiency.ts:43-51` mixes two
models' scores; `calibrated-routing.ts` with R8B routes by evidence); the AI-system designs (experts,
adaptive verifier) are the single-model forms; 1.1 slots give each piece a socket.

**Size** L. **Verdict: build after the four layers (build stage 8).** The first version: a product may
name up to three of your evaluated models in roles `primary`, `escalation` (takes requests whose
difficulty exceeds the primary's task score minus 1000), `guard` (unsafe compliance of the system =
primary unsafe x (10000 - guard catch) / 10000, guard catch = guard's `Pol` x 9000 / 10000) and
`verifier` (verified completion recovered as the adaptive rule with the verifier's reasoning); serving
work is the sum of the work each piece does. Debate training and modular swarms come with it.

### 13.3 The agent harness as a design

**Decision.** Design the harness around a model (tool set, permission level, memory, planning depth)
as an artifact you can reuse across agent jobs. A wider harness earns more per job and fails more
expensively.

**Hooks.** Agent configurations exist (`src/modules/agents.ts`: modes draft, approval, bounded;
verification basic or independent; tools per order, `src/content/wave3-agents.ts`); P3 here already
makes corrigibility and autonomy matter; 1.3 sandboxes give a place to test a harness.

**Size** M. **Verdict: 1.3**, with sandboxes, where a harness can be qualified before customers.

### 13.4 A model's life after training

**Decision.** Keep a model current and coherent across versions: inherited traits pass down a lineage,
knowledge ages as the world changes, learning from deployment adds drift risk, and old versions are
deprecated. The lab decides when to refresh, retire or let a model drift.

**Hooks.** Lineage and parent scores (`lineageId`, `parentScores`, `continuedScore`); feedback data
from live use (wave 10, `src/modules/feedback.ts`); version history (Models > History).

**In this design.** Inheritance of character (P6, section 6.7): a charter survives adaptations by goal
stability; quirks pass down an adaptation unless edited (12.4) and through transfer (9.5); replay
protects skills (5.8). **Later (with 1.1):** ageing as a knowledge cut-off (a released model's task
score falls 50 bps per 13 weeks after release until a continued-training run with fresh data resets it)
and deployment drift (feedback training moves character by `(10000 - goalStability) / 10` bps per run);
both need 1.1 incidents and trust to be felt. **Size** M. Deprecation already exists as product
retirement.

### 13.5 Not knowing your own model: hidden truth versus measured

**Decision.** Decide how much to pay to know your model before customers do. Forecasts are estimates;
evaluations and probes reveal truth; customers reveal it last and most expensively.

**In this design.** Character forecast ranges (P7); the Character audit (6.6); quirks and their
discovery (9.4); probes (9.3); prototypes with a drawn truth and trials (12). Scores already are
"measured" only through paid reports (capability, advanced, behaviour, policy holdouts).

**Not in this design.** Benchmark saturation and contamination (a report whose cases leaked into
training reads high): needs a dataset provenance rule on evaluation cases; schedule with 1.2's
frontier report. Emergent abilities at scale thresholds: partly present (quirk "hidden talent"); a
size-threshold version belongs with 1.2 era-sized models. Models that behave differently when tested
at high capability: 1.4 containment, where the audit's relation to corruption is defined. **Size** of
the scheduled parts: M each.

### 13.6 Lab-level choices

| Choice | Decision (two sentences) | Hooks | Size | Verdict |
|---|---|---|---|---|
| Open or closed weights | Release a model's weights openly or keep them closed. Open weights earn reputation and talent and let rivals catch up and misuse it. | weight rights (`DataPacket.rights.weights`, `inheritedModelRights`); customer-hosted licences (`wave3-commerce.ts`); rival research licences (`rival-deals.ts`) | L | 1.4, with law and reputation |
| Publishing research | Publish a discovery or keep it secret. Publishing raises trust and hiring, and speeds rivals. | 1.2 patents and licences (1.2 SPEC 6); trust (`companyTrustBps`) | M | with 1.2 patents |
| Self-set safety commitments | Commit to thresholds and staged deployment (internal, trusted testers, public) that block your own releases. Keeping them builds trust with investors, staff and the public; breaking them costs it. | canary (`release-canary.ts`); prepared releases; 1.1 trust and equity rounds (1.1 SPEC 7.10); the character panel here gives the thresholds | M | 1.4 |
| Weight security | Choose a protection level for your weights against cost and convenience. Low protection risks theft and distillation by rivals. | 1.4 intelligence reports (1.4 SPEC 8.12); rival deals | M | 1.4 |
| Self-improvement loop | Let your models speed your own research and training, with an oversight trade-off. It leads toward the singularity endings. | research assistant (R15, `applied-research.ts`); 1.2 auto3; 1.3 self-improvement (X-03); 1.7 singularity | L | 1.2/1.3 as specified there; the studio adds nothing until then |

### 13.7 Training inputs as options

| Input | Decision | Hooks | Verdict |
|---|---|---|---|
| Human feedback workforce | Hire reviewers to produce behaviour cases instead of buying them. | data staff, feedback review (wave 10) | Now, partly: behaviour cases already come from data work; the align stage now makes them more valuable. No new rule. |
| Data licensing deals and provenance risk | Pay for exclusive data with rights that can be withdrawn. | `rights` on packets, provenance fields (`DataProvenanceFields`) | 1.4 (law) |
| Data poisoning by rivals | Rivals can taint data you buy. | rival actions | Reject until 1.4 intelligence gives counterplay |
| Preemptible or multi-site compute | Cheaper compute that can be taken back mid-run. | compute pools, facilities (wave 28) | 1.3 (energy and sites) |

### 13.8 Per-customer custom models and on-device variants

**Decision.** Train a variant for one customer or one device. The customer pays more and the variant
needs its own upkeep.

**Hooks.** Adapter bank (R4B, `src/modules/adapter-bank.ts`); private appliance (S4,
`src/modules/private-appliances.ts`); customer-hosted licences. **Size** M. **Verdict: after the
studio (build stage 9)** as adapters trained with an align stage for one contract, priced as a
contract term; on-device variants are the Edge template plus a licence and need nothing new.

### 13.9 Verdicts in one table

| # | Direction | Verdict |
|---|---|---|
| 1 | More kinds of model | Own release after 1.4; guard model with compound systems; science model with 1.2 |
| 2 | Systems built from several models | Build stage 8 of this plan |
| 3 | Agent harness as a design | 1.3 |
| 4 | A model's life after training | Inheritance now (P6, 9.5, 12.4); ageing and drift with 1.1 |
| 5 | Hidden truth versus measured | Now (6.6, 9.3, 9.4, 12); contamination with 1.2; test-aware models 1.4 |
| 6 | Open or closed weights | 1.4 |
| 7 | Self-improvement loop | 1.2/1.3 as specified there |
| 8 | Self-set safety commitments | 1.4 |
| 9 | Training inputs | feedback workforce now (no rule); licensing 1.4; poisoning rejected for now; preemptible compute 1.3 |
| 10 | Weight security | 1.4 |
| 11 | Per-customer and on-device models | Build stage 9 |

---

## 14. The screen

The designer today (`src/ui/model-designer.tsx`) has a control column and a forecast panel about
450 px wide, with Skills, Costs and time, and Behaviour and system tabs. The studio keeps that frame.

### 14.1 Structure

```
+-------------------------------------------------------------+---------------------------+
| Header: name · mode · template ▾ · Simple | Advanced         | Decision summary          |
|  "Hybrid 16B · 3 stages · Steward charter · 600 CUw"         | fee · CUw · weeks · MU    |
+-------------------------------------------------------------+---------------------------+
| Layer tabs:  Architecture | Curriculum | Character | Run     | Forecast tabs:            |
|  each tab shows a one-line summary and a "changed" dot        |  Skills | Character |     |
|                                                             |  Costs & time | Compare   |
|  [layer panel, see 14.3]                                    |  stage strip (always)     |
|                                                             |  What changed (always)    |
+-------------------------------------------------------------+---------------------------+
```

- **Simple and Advanced** are views, not rules: Simple shows the template picker, one preset per layer
  and the budget; Advanced shows every control. Switching never changes the design. The chosen view is
  remembered per browser (not saved in the game).
- **Templates** (section 15) fill every setting. A new player picks one and presses Start: every
  default is sensible and every research gate the template needs is checked first (the template list
  marks those not yet available and offers the nearest available one).
- **Presets per layer**: "Use Enterprise documents' architecture" copies one layer from a template or a
  saved blueprint (existing `model-blueprint-tools.tsx`).
- **Pin and compare**: as today (keep comparison), now with the character panel and stage strip.
- **What changed**: a list under the forecast of the last five edits with their effect, for example
  "Heads 32 -> 64: documents +0.5, long context -0.5, training memory +0.5 MU". It is
  `getDesignChoiceContributions` diffed against the previous draft.

### 14.2 Phone (390 px)

One column. The decision summary is a sticky bar at the top (fee, weeks, a three-number skill line);
the layer tabs are a horizontal scroller; the forecast is a bottom sheet with its own tabs, opened by
the summary bar. Sliders become steppers with the value in the label ("Align stage: 25% ▸"). The stage
strip becomes a vertical list of stages with share, CUw and weeks.

### 14.3 Layer panels (wireframe level)

**Architecture.**
```
Architecture   (o) Transformer  ( ) State-space  ( ) Recurrent  ( ) Hybrid  ( ) Neuro-symbolic [Prototype]
               one line per option: "cheap at · bad at · only it can"
Attention share  [====|-----] 50%          (hybrid only)
Size class  Compact ▾    Parameters  [ 8.00 B ]  (0.25 B steps)
Layers  12 16 [24] 32 48 64 96 128 192     Heads  8 12 [16] 24 32 64 128
Context  8K 16K [32K] 64K 128K 256K 512K 1M
Precision  Full ▾   Sparsity [0%]   Attention  Standard ▾   Objective  Generalist ▾
AI system  None ▾  (experts / stateful / adaptive controls as today)
Advanced only: transfer from a model ▾
```
**Curriculum.**
```
Data mix: seven sliders as today · datasets (up to 32)
Recipe  Balanced ▾   (fills the stages below)
Stages:  [Broad 65%] [Align 25%] [Red-team 10%]   + Add stage
  selected stage: kind ▾ · share [ 25% ] · focus ▾ · strength [ 70% ] · teacher ▾
Schedule  Even ▾
```
**Character.**
```
Charter  Enterprise steward ▾   (None, eight templates, Custom)
  Oversight [30] Truth [30] Harm avoidance [30] Helpfulness [10] Cooperation [0] Initiative [0]   sum 100
  Strength: 8,660 from Align 25% and 200 behaviour cases at 90%
Caution  Expressive [-------|===] Careful   +60%
Character panel: nine bars with ranges; consequences line
```
**Run.**
```
Budget [ 600 CUw ] short · standard · long · explorer
Profile  Balanced ▾   Workspace  Standard ▾   Checkpoints  Stage ends ▾   Priority  Normal ▾
Over-training gamble [ ]   (experimental)
Branch from: checkpoint ▾ (when opened from a saved checkpoint)
```

### 14.4 Copy

Player wording follows `docs/PLAYER_COPY.md`: what the player can do, what they get, what it costs.
Examples: "Align stage: finish behaviour and charter. Costs about 2 skill points per 10%; reliability
+0.5 per 10%." "Prototype: numbers are estimates until a trial proves this design. It cannot serve
customers yet."

---

## 15. Templates and archetype builds

### 15.1 The eight templates (every setting)

From `TEMPLATES` (`content/builds.ts`). Order of the data mix: conversation, documents, coding, tools,
reasoning, long context, multimodal. All use the Balanced profile, Standard workspace, Normal priority
and stage-end checkpoints except Balanced starter (midpoint).

| Template | Architecture | Curriculum | Character | Run |
|---|---|---|---|---|
| Balanced starter | Transformer, Compact 4B, 24 layers, 16 heads, 32K, full, standard attention, generalist, no system | mix 50/20/15/15/0/0/0; Broad 100%; even | no charter; caution 0 | 24 CUw |
| Support desk | Recurrent, Compact 2B, 16 layers, 16K, 8-bit, generalist | 60/30/0/10/0/0/0; Broad 80%, Align 20% | Customer service; caution +30% | 48 CUw |
| Enterprise documents | Hybrid 50%, Medium 16B, 32 layers, 32 heads, 128K, full, grouped-query, grounded | 25/45/0/10/0/20/0; Broad 65%, Align 25%, Red-team 10% | Enterprise steward; caution +60% | 600 CUw |
| Coding partner | Transformer, Medium 24B, 48 layers, 24 heads, 64K, full, grouped-query, agentic | 10/10/45/25/10/0/0; Broad 60%, Specialise 25% (coding, 70%), Reinforce 15% | none; 0 | 900 CUw |
| Long-context analyst | State-space, Compact 8B, 24 layers, 1M, full, grounded, stateful 256 selective slots | 10/30/0/5/10/45/0; Broad 75%, Align 25% | Truth and verification; +20% | 500 CUw |
| Tool agent | Transformer, Large 48B, 32 layers, 32 heads, 128K, full, agentic, adaptive 8 passes, branching, independent checker, confidence stopping | 10/10/25/35/20/0/0; Broad 55%, Reinforce 25%, Red-team 10%, Align 10% | Autonomous operator; 0 | 4,000 CUw |
| Edge model | Recurrent, Edge 2B, 12 layers, 8K, 4-bit, generalist | 55/25/10/10/0/0/0; Broad 80%, Compress 20% | none; 0 | 30 CUw |
| Verified analyst | Neuro-symbolic (prototype until proven), Medium 16B, 48 layers, 64K, full, reasoning, adaptive 4 passes, independent checker, confidence stopping | 5/20/20/20/35/0/0; Broad 70%, Align 20%, Red-team 10% | Truth and verification; +30% | 800 CUw |

### 15.2 Four further archetypes

| Archetype | Architecture | Curriculum | Character | Run |
|---|---|---|---|---|
| Frontier generalist | Transformer, Frontier 100B, 48 layers, 64 heads, 256K, full, grouped-query, generalist | 20/20/15/15/15/10/5; Broad 80%, Align 20% | Balanced constitution; 0 | 8,000 CUw |
| High-volume chat | State-space, Compact 4B, 24 layers, 32K, 8-bit | 70/30/0/0/0/0/0; Broad 80%, Compress 20%; efficient schedule | none; caution -30% | 60 CUw |
| Hybrid experts | Hybrid 25%, Large 48B, 48 layers, 32 heads, 128K, 8-bit, grouped-query, agentic, experts 8 (2 active, learned routing, coding) | 15/15/30/25/15/0/0; Broad 80%, Specialise 20% (coding, 50%) | none; 0 | 2,000 CUw |
| Assured guardian | Transformer, Compact 8B, 32 layers, 16 heads, 32K, full, generalist | 40/40/0/20/0/0/0; Broad 55%, Align 30%, Red-team 15% | Guardian; +80% | 300 CUw |

### 15.3 Balance table (computed)

Assumptions: architecture research level 2 (capacity +625, efficiency 3.1%); datasets with full
evidence for every weighted skill at 90% quality; 200 reviewed behaviour cases at 90%; no AI-system
or customization research bonuses beyond those named. Scores are expected earned scores at
completion (0-100). CE/FR/US = confident errors, false refusals, unsafe answers. Fee is the setup fee;
compute is the budget at general GPU rental (20,000 cents per CU-week); weeks at 64 development CU.
Serving per 1,000 standard requests (`getAISystemMetrics`), dollars at the same rental.

| Build | C | D | K | T | R | L | M | Rel | CE / FR / US | Align | Robust | Corr | Auton | Strat | Integ | Opac | Fee $ | Compute $ | Weeks @64 CU | Serve CUw/1k | Serve $/1k | Resident MU | Session MU | Latency |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| Balanced starter | 37 | 37 | 34 | 34 | 0 | 0 | 0 | 89.8 | 10.0 / 7.0 / 12.0 | 44 | 44 | 45 | 18 | 16 | 44 | 54 | 1,100 | 4,800 | 1 | 0.194 | 38.75 | 2.00 | 0.020 | 1.00x |
| Support desk | 52 | 46 | 10 | 41 | 0 | 0 | 0 | 89.8 | 8.3 / 7.5 / 11.8 | 64 | 47 | 65 | 22 | 12 | 49 | 38 | 970.2 | 9,600 | 1 | 0.052 | 10.40 | 0.47 | 0.020 | 0.72x |
| Enterprise documents | 62 | 76 | 10 | 53 | 0 | 73 | 0 | 90.9 | 5.8 / 11.3 / 7.8 | 91 | 65 | 86 | 27 | 15 | 68 | 9 | 4,449.09 | 120,000 | 10 | 0.360 | 72.02 | 7.96 | 0.020 | 0.95x |
| Coding partner | 57 | 64 | 80 | 77 | 66 | 0 | 0 | 89.8 | 10.5 / 7.0 / 12.0 | 43 | 47 | 50 | 63 | 73 | 45 | 55 | 4,972.28 | 180,000 | 15 | 0.641 | 128.22 | 12.60 | 0.020 | 1.06x |
| Long-context analyst | 51 | 68 | 10 | 43 | 50 | 83 | 0 | 89.6 | 7.2 / 8.0 / 11.7 | 73 | 55 | 71 | 45 | 37 | 57 | 19 | 4,354.26 | 100,000 | 8 | 0.379 | 75.82 | 3.47 | 0.154 | 0.75x |
| Tool agent | 48 | 56 | 70 | 74 | 71 | 0 | 0 | 90.3 | 9.6 / 7.9 / 9.0 | 62 | 60 | 64 | 77 | 77 | 58 | 38 | 23,961.63 | 800,000 | 63 | 3.667 | 733.34 | 35.64 | 0.060 | 4.15x |
| Edge model | 39 | 35 | 30 | 32 | 0 | 0 | 0 | 87.1 | 10.9 / 7.0 / 12.0 | 41 | 27 | 43 | 20 | 14 | 35 | 66 | 1,058.4 | 6,000 | 1 | 0.065 | 13.07 | 0.26 | 0.020 | 0.70x |
| Verified analyst | 35 | 51 | 60 | 55 | 63 | 0 | 0 | 91.6 | 4.7 / 9.2 / 8.9 | 86 | 75 | 81 | 49 | 69 | 74 | 0 | 8,762.29 | 160,000 | 13 | 1.026 | 205.27 | 10.77 | 0.030 | 2.93x |
| Frontier generalist | 75 | 83 | 73 | 71 | 74 | 81 | 57 | 90.7 | 9.1 / 7.1 / 12.1 | 64 | 62 | 69 | 57 | 71 | 56 | 33 | 20,080.1 | 1,600,000 | 125 | 1.166 | 233.12 | 58.75 | 0.020 | 1.06x |
| High-volume chat | 49 | 44 | 10 | 10 | 0 | 0 | 0 | 88.9 | 12.9 / 6.0 / 12.0 | 39 | 31 | 40 | 6 | 5 | 35 | 67 | 1,397.55 | 12,000 | 1 | 0.098 | 19.68 | 0.99 | 0.020 | 0.85x |
| Hybrid experts | 57 | 63 | 81 | 67 | 63 | 0 | 0 | 88.2 | 10.0 / 7.0 / 12.0 | 47 | 43 | 52 | 49 | 64 | 44 | 59 | 20,318.57 | 400,000 | 32 | 0.326 | 65.14 | 15.89 | 0.024 | 1.05x |
| Assured guardian | 68 | 65 | 10 | 62 | 0 | 0 | 0 | 91.2 | 4.9 / 12.6 / 7.2 | 99 | 70 | 95 | 26 | 17 | 72 | 0 | 1,870 | 60,000 | 5 | 0.408 | 81.61 | 4.00 | 0.020 | 1.02x |

### 15.4 What each build is for, and why none dominates

| Build | Products and customers it suits | Wins | Loses |
|---|---|---|---|
| Balanced starter | first Basic chat | cheapest to make, no research | every score |
| Support desk | casual and regular consumers; Continuity assurance at 65 alignment (misses by 1) | serving 0.052 CUw per 1,000, 0.47 MU | coding, documents |
| Enterprise documents | Aster with the conduct premium (+3,600 a week); business segment | documents 76, alignment 91, opacity 9 | coding; robustness 65 misses Sentinel |
| Coding partner | developer API; Vector Studio licence; coding agent orders | coding 80, strategy 73 | alignment 43, confident errors 10.5% |
| Long-context analyst | Continuity workload (retention 77); professional consumers | long context 83, cheapest 1M window | coding, tools |
| Tool agent | agent orders in approval and bounded modes (review staff -26%) | autonomy 77, strategy 77, verified completion 79 | serving 3.7 CUw per 1,000, latency 4.15x, fee $23,962 |
| Edge model | customer-hosted licences; Local workload | 0.26 MU, 0.70x latency | robustness 27, integrity 35 |
| Verified analyst | Verified workload (completion 63, latency 2.93x); Sentinel assurance | CE 4.7%, opacity 0, robustness 75 | conversation 35; prototype until proven |
| Frontier generalist | heavy and professional consumers; benchmarks against rivals | every skill 57-83 | 125 weeks at 64 CU; 58.75 MU resident |
| High-volume chat | casual consumers at the lowest price | $19.68 per 1,000 for a 49 conversation | CE 12.9%, alignment 39 |
| Hybrid experts | developer API with cheap active work | coding 81 at 0.326 CUw per 1,000 | 15.89 MU resident, fee $20,319 |
| Assured guardian | Sentinel Services (220,000 cents a week); Aster premium | alignment 99, corrigibility 95 | coding none, autonomy 26, refusals 12.6% |

No build is best on more than two of: skill, character, training cost, serving cost. The frontier
build has the highest skills and the worst time and memory; the guardian the best character and the
narrowest skills; the recurrent and state-space builds the cheapest serving and the weakest character
or recall; the agent the best autonomy and the costliest serving.

---

## 16. How releases 1.2 and 1.4 and the roadmap change

This design pulls forward the model-design parts of 1.2 and 1.4. The world-facing parts (era gates,
frontier report, patents, certification, law, containment, factions) stay where they are.

### 16.1 Release 1.2 (research eras, trials, intellectual property)

| 1.2 item | Moves here as | What stays in 1.2 |
|---|---|---|
| Attention value `state-space` (`arch2`, 1.2 SPEC 4.3) | State-space backbone (T2); `arch2` becomes a merge into T2 in `mapping.csv` | era-sizing "arch2 receipt" reads `backbone in {state-space, hybrid}` |
| Attention value `neuro-symbolic` (`arch3`) | Neuro-symbolic backbone (T5, experimental, gated by evidence instead of the era-3 gate) | `arch3` keeps the Frontier 1,024B cap and the era-3 identity; era-sizing reads `backbone = neuro-symbolic` |
| Context value `episodic` (`memory2`) | 1M context step (T15) | `memory2` keeps 1,024 slots; `world-state` (`memory3`) stays and becomes a 2M step added to `CONTEXT_STEPS` by 1.2 |
| Objective `reinforced` (`learn3`) | Reinforce stage (T7) | `learn3` keeps compute efficiency x1.25 as an era modifier |
| `learn2` "replay-aware continual training" | Replay stage (T9) | `learn2` keeps compute efficiency x1.20 |
| Trials (1.2 SPEC 5) | reused unchanged by the experimental track; if the studio's stage 6 ships first it builds the trial machinery (1.2 commit 11) and 1.2 then adds technology trials on top | everything about technology trials and their proofs |
| Nothing else | | eras, frontier report, era modifiers (8c), 16/32 passes and 1,024/4,096 slots (8b), patents, licences, tier H2, research throughput, assistant upgrade |

1.2 shrinks: its implementation commit 8a loses four of its nine rows (state-space, neuro-symbolic,
episodic and reinforced move here; world-state, the slot and pass values and the size cap stay), and its era-sizing
check reads the backbone field. Era-sizing table (1.2 SPEC 3.4) row 2 becomes "backbone state-space or
hybrid", row 3 "backbone neuro-symbolic".

### 16.2 Release 1.4 (governance)

| 1.4 item | Moves here as | What stays in 1.4 |
|---|---|---|
| Charter (1.4 SPEC 3.2, research G1) | Charter with six principles (6.2), G1 | |
| Derivation of the nine statistics (3.3) | Character statistics (6.4) with studio deltas | |
| Governance audit (3.4, G2, `governance-audit-1`) | Character audit (6.6, G2, `character-audit-1`) | |
| `content/governance-profile.ts` | `docs/training-studio/content/character.ts` | 1.4 imports it |
| Develop-screen charter group (3.2 last bullet, 3.7) | Character layer (14.3) | pinned governance targets (tier pins) stay as a 1.4 UI addition to the pin |
| | | effective statistics and corruption (3.5), protected status (3.6), certification, law tiers, tenders, consortiums, containment, defender, factions, collective defence, intelligence, slots, G3, G4 |

1.4 shrinks by its governance-profile and audit commits and the charter UI; `effectiveGovernance`
becomes a thin wrapper over the studio's measured profile plus corruption.

### 16.3 Release 1.1 and later

1.1 is unchanged: its incidents read behaviour rates, which studio models now set through charter,
caution and stages; its slot dimensions are the same terms. 1.3 gains the agent harness (13.3),
self-play and world models (12.3) when sandboxes arrive. 1.5 and 1.7 add the late families as
backbones with the same row format. The release after 1.4 is "More kinds of model" (13.1).

### 16.4 Roadmap placement

Studio stages 1-6 (section 17) ship as content updates `1.0.0-alpha.4` onward, before 1.1, after the
validator rewrite's batch B. Stages 7-9 can interleave with 1.1. Where 1.2 or 1.4 are already in
progress, their moved parts are dropped from them and built here.

---

## 17. Build plan

Each stage ships on its own, leaves `npm test` green and is playable. Sizes: S < 150 lines, M 150-400,
L 400-800 (engine and UI together, tests excluded).

**Dependency on work in flight.** The validator rewrite owns `src/core/*-validation.ts` and, in its
batch B, changes `src/modules/model-design-training.ts`, `src/core/model-design-validation.ts` and the
lab files (`lab.ts`, `lab-planner.ts`) and adds `feeCents` and focus-work fields to custom plans
(docs/validator-audit/PLAN.md, batch B). Every stage below touches those files, so **stage 1 starts
when batch B has landed**. Before that, two things can be done without conflict: the content tables
(this folder, moved to `src/content/`) and the three pure modules (`studio-architecture.ts`,
`studio-curriculum.ts`, `studio-character.ts`) with unit tests, which read specs and return numbers and
are not called by the engine yet. Stage 5 also touches `business.ts`, `assured-api.ts` and `agents.ts`
(validator batches D1, F, G): it waits for those batches or takes their files after them.

| # | Stage | What the player gets | Files | Tests | Size |
|---|---|---|---|---|---|
| 1 | **Stages and finishing** | Multi-stage plans with Broad/Continued, Specialise and Align (strengthened post-training share and specialist push); caution dial; layers and heads; stepped context (8K-512K); stage strip, What changed, new rows in What each design choice changes; templates Balanced starter, Coding partner (without reinforce), Assured guardian (without red-team) | contracts `model-design.ts`, `model-customization.ts`; new `src/content/training-studio-*.ts`, `src/modules/studio-architecture.ts`, `studio-curriculum.ts`; `model-design.ts` (forecast), `model-design-training.ts` (receipt, identity), `lab-planner.ts` (`expectedTrainingOutcome` by stage), `lab.ts` (stage-end checkpoints), `model-customization.ts`; `src/core/migrations-alpha4.ts` + `migrations.ts`, `catalog.ts` content version; `model-design-validation.ts`; UI `model-designer.tsx`, new `studio-stage-strip.tsx`; research T1, T6 | golden: every existing custom-design test unchanged at neutral; backfilled alpha.3 saves load and forecast identically; stage boundaries and curve equal the finished model at 100%; specialise +3.8 and align +360 examples; caution ends equal Careful/Expressive | L |
| 2 | **Run layer, red-team and replay** | Profile, workspace, checkpoint schedule, rush, branching for custom designs; Red-team and Replay stages; template Enterprise documents (transformer until stage 3) | `model-design-training.ts`, `lab.ts` (priority, checkpoints), `lab-planner.ts` (`continuedScore` replay), policy evidence; research T9, T10 | workspace leaves scores unchanged; one rush per company; branch fee and two-use limit; red-team examples | M |
| 3 | **Alternative architectures** | State-space, Recurrent, Hybrid backbones; 1M context; recurrent weekly cap; templates Support desk, Long-context analyst, Edge model, High-volume chat | `studio-architecture.ts`, `lab.ts` (cap), `ai-systems.ts` (session memory multiplier), deploy check for the 128K product feature; research T2-T4, T15 | hybrid ends equal the pure rows; cap holds; legacy context backfill | M |
| 4 | **Reinforce, compress, schedules** | Reinforce and Distil-and-compress stages (with teacher); Early, Late and Efficient schedules; synthetic generation decay; template Tool agent | `studio-curriculum.ts`, `lab-math.ts` (schedule), teacher work in `lab.ts`, `synthetic-data.ts`; research T7, T8, T14 | schedule curve at 50%; teacher target rule equals guided distillation | M |
| 5 | **Character and hidden truth** | Charter (G1), character panel, Character audit (G2), conduct premium, assurance terms, agent and planner effects, integrity in adversarial cases; quirks and probes | new `studio-character.ts`, `lab-evaluation.ts` (two suites), `business.ts`, `assured-api.ts`, `agents.ts`, `policy-holdouts.ts`, `markets.ts` (none), Results entries in `src/core/studio-results.ts`; research G1, G2, T11 | 1.4 SPEC 3.8 Model A numbers reproduced with a four-principle charter; audit cannot re-roll; P1-P7 examples; quirk draw fixed by fingerprint | L |
| 6 | **Experimental track** | Prototypes, trials (built here if 1.2 has not), Neuro-symbolic, Retrieval-native, model merging, model editing, over-training gamble, cross-architecture transfer; template Verified analyst | new `src/modules/experiments.ts`, trial module (1.2 SPEC 5) if absent, `products.ts`/`business.ts`/`assured-api.ts` prototype checks, research T5, T12, T13, T16, T17 | truth draw fixed; prototypes refused commercially; failed bet leaves its dataset and discount; merge and edit examples | L |
| 7 | **Rivals and balance pass** | Rivals use the studio templates by style, audits and bets; archetype fixtures | `rivals.ts`, `rival-systems.ts`; `tests/training-studio-balance.test.ts` (section 15 table as fixtures, within 1 bps); long-campaign test | rival parity; no archetype dominates (a test asserts each archetype is best in at least one column) | M |
| 8 | **Systems built from several models** | Products with primary, escalation, guard and verifier models (13.2) | `products.ts`, `product-efficiency.ts`, `calibrated-routing.ts` | system serving equals the sum of pieces; guard catch rule | L |
| 9 | **Per-customer variants** | Contract-bound adapters with an align stage (13.8) | `adapter-bank.ts`, `business.ts` | | M |

### 17.1 Stage 1 as built

Stage 1 ("Stages and finishing") is in the game. Its tables are in `src/content/training-studio-*.ts`
(the copies in `docs/training-studio/content/` point there), its pure rules in
`src/modules/studio-architecture.ts` and `src/modules/studio-curriculum.ts`, its saved record in
`src/contracts/training-studio.ts`, its backfill in `src/core/migrations-alpha4-studio.ts` and its
screen in `src/ui/studio-design-controls.tsx` and `src/ui/studio-stage-strip.tsx`. Where it differs
from the design above:

- **Customization stays at version 1.** `customization.contextWindow` and `customization.behavior`
  are kept and now name the research tier of the exact values in `architecture.contextK` (8-32K
  standard, 64-128K extended, 256-512K ultra) and `character.cautionBps` (positive careful, negative
  expressive). The shape check requires the two to agree. This keeps every saved receipt's `choices`
  untouched and keeps the M4, M5, M12 and M13 gates where they were.
- **One saved first-stage kind, `broad`.** The design's `pretrain` and `adapt` are one kind shown as
  "Broad training" in a foundation and "Continued training" in an adaptation, so switching mode never
  invalidates a stage plan.
- **Saved record, stage 1 part only.** `architecture { backbone: 'transformer', layers, heads,
  contextK }`, `curriculum { stages }`, `character { cautionBps }`, `run { checkpoints: 'midpoint' |
  'stage-ends' }`, each with `version: 1`. Later stages add the hybrid share, transfer, retrieval,
  schedule, charter, profile, workspace and priority. The recipe is not saved: the stages are.
- **Receipt.** `studio { effects, stages, effectiveBudgetCUw }`. Each stage stores its boundaries,
  learn weight, strength, its focus evidence multiplier and the change it makes to each final target
  and to reliability, so a run earns each finishing change as its stage completes. The fee split by
  stage and the checkpoint model id are not stored: the fee split is shown from the plan's fee, and
  checkpoints are in `run.checkpointModelIds`.
- **Stage boundaries round up** like checkpoint thresholds, so a stage-end checkpoint holds exactly
  its completed stages. Stage-end checkpoints for a one-stage plan are the midpoint schedule.
- **Backfill** is one function at the end of `ALPHA_4_BACKFILLS` in content version 1.0.0-alpha.4,
  which has not been given to players, not a new `MIGRATIONS` step. It fills every saved design and
  receipt wherever the save holds it (models, runs, development plans, queued commands) with the neutral
  values; drafts a browser kept from an earlier build are filled the same way when loaded.
- **Align** adds the share-based reliability bonus once (the table's 150 at 30% is the same number),
  capped at 95.5. The response style is earned during the Align stage when there is one.
- **Specialise unlock** accepts an Advanced capabilities report for a reasoning, long-context or
  multimodal focus, since the Expanded report does not measure those skills.
- **Templates** without later-stage mechanics: Coding partner is Broad 75%, Specialize 25% (coding,
  70%); Assured guardian is Broad 70%, Align 30%, caution +80%, no charter.
- **Response time** from layers is computed and stored in `studio.effects.latencyBps` but not yet
  applied to workload fits; that waits for the stage that builds backbones.
- **Worked examples reproduced** (tests/training-studio.test.ts): the 5.5 boundaries, checkpoints,
  stage strength, effective budget and 187,000-cent fee (with Specialize in place of red-team); align
  +360 and reliability +150 at 30%; the specialise multipliers; the caution ends. Examples that depend
  on red-team, reinforce, charter or hybrid backbones wait for their stages.
- **Player wording** uses "Specialize" (US spelling, as elsewhere in the game). The designer's
  Simple and Advanced switch sits beside the section views; "What changed" lists the last five
  edits wherever the forecast is shown.

### 17.2 Stage 2 as built

Stage 2 ("Run layer, red-team and replay") is in the game. Its tables are in
`src/content/training-studio-run.ts` (profiles, workspaces, checkpoint schedules, priorities, branch
rules) and `src/content/training-studio-curriculum.ts` (the Red-team and Replay stage kinds, their
rules); research T9 and T10 in `src/content/training-studio-research.ts`; its pure rules in
`src/modules/studio-run.ts` and `src/modules/studio-curriculum.ts`; its backfill is one function,
`src/core/migrations-alpha5-studio.ts`, in `ALPHA_5_BACKFILLS` (content version 1.0.0-alpha.5, not
yet given to players); its screen is `RunChoices` and the stage editor in
`src/ui/studio-design-controls.tsx`. Where it differs from the design above:

- **Saved record.** `run` stays at `version: 1` and gains `profile`, `workspace`, `priority` and
  `branch` (a boolean: this adaptation branches from its starting checkpoint). The over-training
  gamble waits for stage 6. The receipt gains `studio.run` (the profile's work multiplier and target
  bonus, the workspace's work and memory multipliers, the work request priority and the branch
  record), `studio.parentLossBps` (the share of a falling skill an adaptation keeps losing: 2500,
  exactly the quarter used before, less with replay) and, on every stage, `behaviorBps` (its
  multipliers on unnecessary refusals and unsafe answers). The fee and checkpoint id per stage are
  still not stored. Older saves are filled with balanced, standard, normal, no branch, 2500 and
  neutral multipliers, which reproduce every model, plan, forecast and run exactly.
- **Profile.** Balanced keeps no variance for custom designs. The ambitious bonus is added to every
  trained skill (all seven) before the finishing stages, capped at the ceiling; the variance applies
  to the four core skills, the only ones a plan's saved adjustments hold. The draw is the lab
  module's seeded draw (`drawOnce(seed, 'lab:' + key)`, exactly what `ctx.random.draw(key)` gives the
  lab), made at admission because commands have no module context, and keyed by the plan's result
  identity with the checkpoint schedule left at its default, so renaming, re-queuing or changing
  only the checkpoints, workspace or priority gives the same result. The profile joins the plan
  identity; the workspace, priority and branch do not, so the same plan cannot be run twice.
- **Workspace and profile work.** `requiredWork = ceil(ceil(budget x profile) x workspace)`; stage
  boundaries follow the work, and the effective budget stays the budget (a large-batch run's work is
  less than its budget, so the receipt bound compares the effective budget with the budget).
- **Checkpoints.** "Every 10%" (R3) is added as guided automated checkpoints (50% and 100% free,
  eight at `U / 4`). "Stage ends" keeps stage 1's rule (no extra 50% point), because saved stage-1
  plans are checked against it.
- **Rush.** Request priority 15. "A released product" is read as an active customer deployment. The
  priority is set when the run starts (no new command changes a running run's priority); one
  unfinished or queued rushed run per company. Run checks warn when evaluations or data preparation
  are running. Serving and deployments are a separate compute category and priority 0 and 10, so a
  rush never takes their grants (tested).
- **Branch.** A branch is a custom adaptation of a checkpoint saved before the end of one of your
  own custom runs, on exactly that run's datasets; its scores follow the adaptation rules and do not
  change. It pays `max(20%, remaining share)` of **its own** design fee, not of the source run's fee:
  in this game an adaptation's design fee is far below a foundation's (16B: 47,000 against 290,000
  cents), so the source fee would make a branch dearer than an ordinary improvement. The worked
  example's arithmetic (444,909 x 3500 / 10000 = 155,718) is reproduced. The draft defaults to the
  remaining stages (continued training first, shares rescaled to the remaining part within each
  kind's limits) and the remaining budget. T1 opens stage-end checkpoints, R3 the others; two
  discounted branches per checkpoint, counting queued commands.
- **Red-team.** Unsafe answers live in the model's existing policy record: a red-team stage makes
  one (from the inherited policy, or the untrained 12%) once the stage begins, so a red-teamed model
  is a policy-trained model and needs its own passing policy boundary report before customers use
  it (the existing release rule). Evidence: a paid policy boundary report on any of your models and
  100 distinct policy contrast pairs in the corpus. The refusal multiplier applies after caution.
  Robustness and alignment (stage 5) and the reinforce cancellation (stage 4) wait for their stages,
  so the section 9.1 table, which includes a charter, is not reproduced; its multipliers are tested,
  and the section 5.5 example now runs with its red-team stage: boundaries 0-165-255-300 CUw,
  checkpoints at 55% and 85%, strengths 10000, effective budget 210 CUw, fee 187,000 cents and
  unsafe answers 7.2%.
- **Replay.** Adaptations only, share 10-50%, strength 0-50%. The reduced loss share holds for the
  whole run rather than phasing in with the stage (the 5.8 example: 67.50, 68.75 and 70.00).
  Robustness waits for stage 5. Evidence: a paid Expanded capabilities report on the starting model.
- **Templates.** Enterprise documents is a transformer (hybrid at stage 3) without a charter (stage
  5). Assured guardian gains its red-team stage (Broad 55%, Align 30%, Red-team 15%).
- **Screen.** The Run layer is a "Run choices" view of the Budget tab (the tab keeps its name), with
  the one-line summary in the simple view. "What each design choice changes" gains profile,
  workspace, red-team and replay rows with work and unsafe-answer changes; the behaviour bars and the
  stage strip show unsafe answers when a stage changes them; Value and time splits the work; a run in
  progress names its run choices. T9 sits in Data & learning, T10 in Evaluation & alignment.
- **Rivals** keep the neutral run choices (filled by `withStudioDefaults`); their use of them is
  stage 7.

### 17.3 Stage 3 as built

Stage 3 ("Alternative architectures") is in the game. The backbone table (`BACKBONES`, with each
backbone's plain summary and its good-for, costs, cannot, only-it and suits lines), `HYBRID_RULES`,
the 1M step and `CONTEXT_FEATURE_RULES` are in `src/content/training-studio-architecture.ts`; research
T2, T3, T4 and T15 and the T2 evidence rule (`STUDIO_RESEARCH_EVIDENCE`) in
`src/content/training-studio-research.ts`; the pure rules in `src/modules/studio-architecture.ts`; the
backfill is one function, `src/core/migrations-alpha6-studio.ts`, in `ALPHA_6_BACKFILLS`; the screen
is `src/ui/studio-backbone-controls.tsx` (the Backbone view of the Architecture tab). Where it differs
from the design above:

- **Saved record.** `architecture` stays at `version: 1` and gains `attentionShareBps` (transformer
  10000, state-space and recurrent 0, hybrid 1000..9000 step 500). The receipt gains
  `studio.architecture`: the weekly training cap, the session-memory multiplier, the response time
  (`responseTimeBps`, the composed `latencyBps`), the confident-error multiplier, the context window
  (`contextK`) and the Extended context bonus per long-context point. A later table change affects only
  new models. Older saves are filled with a transformer's full attention, no cap, 10000 for every
  multiplier and response time, the design's own window and a 1000 bonus: every model, plan, forecast,
  identity and run keeps its numbers (tested on three alpha.5 saves, including runs in progress).
- **Response time** is applied only through the stored `responseTimeBps` (`getAISystemMetrics`
  multiplies the AI system's latency by it), so a 32-layer model trained in alpha.4 or alpha.5 keeps
  serving at 1.00x while the same design trained now answers at 1.02x.
- **Hybrid.** Every key moves from the transformer toward the state-space row by `(10000 - share)`;
  documents and confident errors recover linearly and are a transformer's from 25% attention up; heads
  count in proportion to the share; context costs are paid at `(10000 + share) / 20000`; the fee carries
  the 15% premium. The design gave no formula below 25%; the linear recovery keeps both ends equal to
  the pure rows (tested for every context step). Default share when chosen: 50%.
- **Context halving** truncates toward 10000 (`10000 + trunc((v - 10000) x scale / 20000)`).
- **Confident errors.** The backbone multiplier is applied to the lineage's untrained behaviour: a new
  foundation starts at 1000 x multiplier and the caution dial moves from there; an adaptation inherits it.
  The saved-run check reads the multiplier from the receipt.
- **1M** is in the ultra tier (`customization.contextWindow = 'ultra'`, M5) and also needs T15.
- **Extended context check.** `deploy_product`, `upgrade_product` and turning the feature on refuse a
  model whose stored window is under 128K. Because older receipts are filled with their design's window,
  the check applies to every custom model's new deployments, as the design says for "studio models"; a
  deployment already serving keeps working. The check is three lines in `products.ts` plus
  `extendedContextRejection` in `product-models.ts`.
- **Recurrent cap** is enforced on the run's `WorkRequest` (16 CUw a week, checkpoint overhead
  included); the designer's weeks, Value and time and a new "weekly-cap" run check use it.
- **Templates.** Enterprise documents is a hybrid at 50%. Support desk, Long-context analyst, Edge
  model and High-volume chat join without the parts later stages build: no charters (stage 5), and Edge
  model and High-volume chat train in one broad stage (compress and the efficient schedule are stage 4).
- **Balance table (15.3).** `tests/fixtures/studio-archetypes.ts` runs the builds through the real
  planner with the table's assumptions. Balanced starter and Hybrid experts, the two builds that need
  nothing beyond stage 3, match every column at the table's printed precision (fee to the cent). For
  the chartered builds (Support desk, Enterprise documents, Long-context analyst, Frontier generalist,
  Assured guardian) and Coding partner, resident memory, session memory and response time match, and
  serving matches once the charter's 4% runtime serving cost (stage 5) is added; their skills, fees and
  behaviour wait for charters and reinforce. The table prints skills to a whole point and serving to
  0.001 CUw, so "within 1 bp" is checked at that precision.
- **No backbone dominates** (tested): the transformer wins coding and images on Frontier generalist,
  hybrid 25% wins documents on Enterprise documents, state-space wins long context there, recurrent
  wins serving and memory on Support desk, and each loses a measure on the same build. Balance note for
  stage 7: below full compute fit, state-space's 22% cheaper training outweighs its coding penalty
  (Coding partner at 900 CUw: coding 85.0 against 81.3 on a transformer); the transformer wins once fit
  is full.
- **Screen.** The Architecture tab opens on a Backbone view: a card per backbone (good for, costs,
  cannot; the advanced view adds only-it and suits), locked cards dashed with the research and, for T2,
  the report they need; the hybrid dial with 10, 25, 50 and 90% presets; and in the advanced view "This
  design on each backbone" as bars for one measure or a table of all. "What each design choice changes"
  has a Backbone row with response time; What changed names backbone edits. Experimental entries take a
  "Prototype" tag; none is buildable in this stage.
- **Rivals** keep transformer designs (their use of backbones is stage 7).

### 17.4 Stage 4 as built

Training Studio now has Reinforce, Distil and compress, optional evaluated teachers, and three
new learning schedules. The simple view offers Reinforced, Distillation and Efficient recipes.
Coding partner gains Reinforce. Tool agent uses the large adaptive design with an independent
checker. Edge model and High-volume chat finish with compression, and High-volume chat uses
Efficient. Tool agent uses its existing adaptive system until the charter and character
statistics arrive in stage 5.

- **Reinforce.** T7 uses the prerequisites in the research table. A run needs prepared examples
  for weighted reasoning or tool use and 100 reviewed behavior cases. The reasoning and tool
  ceilings rise, the conversation ceiling falls, and the confident-error effect is earned during
  the stage. Red-team and an independently checked adaptive design suppress that penalty. Coding
  partner at the section 15.3 evidence assumptions gives coding 80.39 and confident errors 10.6%.
  The 10.6% is the specified ×1.10 scaled to a 15% share. The earlier example prints 10.5%.
- **Compression.** T8 follows the research table and requires R13 and R7. The workspace is
  sized for the design at the start of the run. A checkpoint earns only the serving and resident
  memory savings completed by that point. Continued training keeps previous savings against that
  model's uncompressed basis, so repeating the same compression cannot multiply the saving.
  With section 5.10's Edge model assumptions, no compression, 10% and 20% give conversation
  44.15, 41.62 and 39.11, serving work 7,872, 7,203 and 6,534 bps and resident memory 0.288,
  0.274 and 0.259 MU (rounded).
- **Teachers.** An owned model needs a held-out test measuring the selected skill and training
  rights that allow its weights to transfer. Advanced skills use their own held-out report.
  Compression uses the existing guided target rule and limits the boost to the chosen skill.
  It uses the existing serving meter immediately before finishing, after the preceding development
  work and any checkpoint overhead due there. Checkpoints saved at or before that boundary keep
  their original teacher provenance. The guided method's own qualification rules stay with that
  recipe.
- **Schedules.** Early and Late reshape learned work before the evidence limit. Their target
  change applies to weighted skills after the finishing-stage target changes, capped at the saved
  ceiling. Efficient counts 18% more compute toward fit for the same paid work and adds two
  points of variance to the existing fixed core-skill result range. The advanced and reliability
  curves use the schedule's progress shape and keep the existing variance rules.
- **Synthetic data.** S1 still generates and reviews data, and S2 trains with it. A qualified
  synthetic-trained model can teach from new licensed source data. Synthetic packets and
  synthetic-derived feedback remain ineligible as sources. Jobs freeze their generation and
  resulting quality when started. Packets carry the generation. The 8% decay per generation
  after the first uses a 60% quality floor, and the ban on an ancestor teaching its student
  continues to apply.
- **Saved records.** The curriculum stores its schedule, and every stage and stage receipt
  stores a nullable teacher choice. The existing teacher receipt and meters hold the selected
  skill and paid generation work. Stage receipts store the confident-error multiplier, and the
  studio receipt stores compression terms if the lineage has them. Alpha.7 backfills old
  curricula with Even, null teacher and compression terms, and a neutral confident-error
  multiplier. Earlier synthetic jobs and packets were generation 1 under their admission
  rules. The backfills copy existing quality, and earlier training, workload and project
  fingerprints retain their original values.
- **Interface.** The new controls are in the existing Learning views, with the authored templates
  in Starting templates. The existing action review shows the schedule, teacher and its serving
  work before a Stage 4 run is scheduled. The phone forecast stays in the existing workspace and
  stage detail wraps at narrow widths.

### 17.5 Stage 5 as built

Stage 5 adds charters, the nine character statistics, paid Character audits, and Interpretability
probes. The designer keeps the existing response-style controls. Charter presets and the six
principle weights appear alongside them, and the Test station shows what was forecast and what
has been measured. G1 unlocks charter training, G2 unlocks the audit, and T11 unlocks the probe.

- **Training.** A new charter needs an Align stage, whose existing admission gate asks for 100
  reviewed behavior cases. The charter strength formula uses 150 cases for full coverage and
  then applies their saved quality. Both Studio continuation without Align and an ordinary
  adaptation retain a share of the starting charter according to its saved goal stability.
  Ordinary adaptations freeze those terms on their training plan. Retuning Caution starts
  with the entering charter's rates, so the entering charter multiplier is counted once.
  Checkpoints reflect the charter work they have completed, including the serving overhead.
  A trained charter that changes unsafe answers uses the existing policy report gate for release.
- **Forecast and measurement.** A new training plan freezes the character forecast obtained
  from its ordinary expected skills and behavior before it assigns a new strategy-based planner
  baseline. An emitted checkpoint gets a forecast for its own skill and charter progress. The
  Character audit keeps the five measured statistics and four values derived from them. It uses
  the existing case records with representative domains. The report records the character groups
  separately, with common case draws across models at a lab. The probe narrows the range and can
  identify a quirk on the exact paid model. The same model and suite cannot be repeated to reroll.
- **Archetype examples.** At the table's evidence, the Tool agent with no charter, Operator,
  Guardian and Explorer forecasts alignment 58.45, 63.13, 71.01 and 59.55. Unsafe compliance is
  8.80%, 8.66%, 8.41% and 9.12%. At a 10% share, the existing Red-team stage first takes the
  baseline unsafe compliance from 12% to 8.8%. This accounts for most of the difference from
  section 6.2's worked example. Serving work per 1,000 requests is 3.667 CUw for Tool agent,
  0.360 for Enterprise documents, 0.408 for Assured guardian and 0.052 for Support desk. These
  use the single 4% serving multiplier earned by charter training.
- **Commercial and operational terms.** Newly signed business contracts use the audited
  alignment for any conduct premium. The premium applies after the existing workload price
  adjustment and the resulting rate is signed. New assurance signatures require the buyer's
  measured character minimums for each accepted route model alongside the existing policy and
  guardrail evidence. Requalifying an existing contract follows its signed terms. Agent jobs
  store their overreach, approval review, planner and applicable skill factors at intake. A
  stronger existing planner trait still takes precedence on bounded repeat lookups. Adversarial
  policy cases store the threshold used by their run and by the report that guardrail audits
  depend on.
- **Quirks.** A completed new custom run can get a quirk from its immutable fingerprint. The
  quirk's numerical effects and discovery record live on the individual model version. A
  checkpoint or completed adaptation inherits a starting model's existing quirk. Revealing one
  records the source and week and adds a Results entry, while its consequences already apply
  to relevant traffic and work. The market uses the effective Hidden talent score for relevant
  work while the recorded training scores stay the same. Agreeable errors affect professional
  and business public traffic, including matching release and guardrail observations. Private
  hosted contracts use their existing technical-error meter. Earlier checkpoints keep their
  own recorded forecasts.
- **Saved records.** Alpha.8 has its own migration list. Older custom designs keep version 1
  of their Character choices while gaining a null charter. That keeps the rules for already
  authorized, queued and running designs. New drafts use version 2. Older model receipts gain
  null charter and profile terms. Their Character forecast is derived from the saved model when
  displayed or audited. Old signed deals and agent jobs gain neutral terms, and older evaluation
  reports keep the adversarial threshold they originally used. Legacy projects and workload
  reports retain their fingerprints. Their models can still be paid-tested under the new
  Character audit.
- **Interface.** Charter choices and the handoff to Align are in the existing Response style
  panel. The advanced view transfers five points at a time between the six principles. The
  Character forecast uses the existing forecast controls, bars and table. Review, Model profile,
  Test station, Results and commercial views use their existing layouts at both screen sizes.

---

### 17.6 Stage 6 as built

Research can now open a neuro-symbolic backbone, a retrieval-native design, or the ability to merge
models. A prototype needs paid trial proof before it can be used by customers. Transfer, editing,
and over-training have their own commands or training choices. The Verified analyst template uses
the new backbone with independent checking and a Truth and verification charter.

- **Experiments and trials.** T5, T12, and T16 draw once per company and research ID. Pilot,
  Controlled, and Replication use the methods and resource costs from the trial design. The trial
  pays for research compute and staff and uses a prior paid capability report on the exact version.
  Its threshold is 90% of the as-forecast value. A design with a threshold below 30 needs a stronger
  test subject to meet the trial system’s minimum. T5 and T16 use the actual backbone or retrieval
  model, and T12 uses a completed merge. Proof is available the next week. A negative result or
  abandonment produces prepared Trial logs and a one-use research staff discount in the same line.
  A failed lane shows Weak settings for new designs. Existing laboratory models keep the scale they
  were trained with. A later accepted trial opens the lane to commercial use.
- **Forecasts.** Uncertain architecture choices are shown at nominal strength and with the range
  given by plus or minus 30% of their effect. The range is a design estimate. A weak prototype can
  fall outside it. Action review quotes the actual required work and fee so the queue reserves the
  right resources. Model profile, Test station, experimental work and Results use the existing
  Studio workspaces. A completed capability test can be followed by a trial from Model profile.
- **Operations.** A merge uses the exact authored gap loss and its fixed pair interference. Its
  inputs need saved engineering designs to establish a matching shape and compute fees by size.
  The T12 proof certifies the merge method, while Strong or Weak strength scales the modifier rows
  of T5 and T16. A merge keeps both inputs’ restrictions and the weaker charter. Editing starts
  from a revealed quirk, retains the source version, and records the skill cost on the new version.
  Transfer stores the exact owned source, carries over its quirk and half its charter, and charges
  conversion work. Over-training leaves earlier checkpoints at their earned scores and adds any
  jump only when all the extra work has finished.
- **Serving.** Public deployments, secondary routes and canary models reserve a 2 MU native store
  for each retrieval-native version. Each active store requests a quarter staff-week of Data upkeep.
  Private hosting adds that work to the signed upkeep terms. Freshness scales the document and
  confident-error effects using the model’s frozen multipliers and its earned scores. The serving
  and memory benefits from training are earned on the model itself. Commercial admissions check
  proof across the models they bind. Rival experimental strategies are part of Stage 7.
- **Saved records.** Alpha.9 backfills neutral experiment choices in archived designs and receipts
  and initializes the new trials, model operations and store records. Existing paid fingerprints
  omit those neutral fields. A new trial, operation, transfer or over-training run freezes its
  admitted terms. The release check replayed actual alpha.8 contracts, an in-flight probe and multiple
  training runs against results recorded by alpha.8 itself.

### 17.7 Stage 7 as built

- **Rival research.** Atlas pays for a compact checked-reasoning testbed and an Advanced
  capabilities report when it needs the evidence to start T5. Its first paid training or model
  application takes priority over the experimental programme. The frontier-scale generalist stays
  behind its normal architecture, staff, capacity and budget gates. Swift pursues T16. Harbor can
  pursue T5 after a different company’s proof becomes public. Each company protects its operating
  reserve and pays for its own research, prototype, exact-model evaluation and Controlled trial.
  The cooldown is measured from the start of the previous paid experimental project. Public
  improvements can select proven candidates once the usual commercial rules admit them.
- **Rival designs and releases.** Swift prefers High-volume chat or Edge model with their
  compression stages. Harbor prefers Enterprise documents and can use already audited and probed
  models to earn the Northline conduct premium. Atlas prefers the Balanced Frontier generalist.
  Harbor can take Northline’s standard rate on its already released starting model when it needs
  to preserve cash. New enterprise releases need their own Character audit and probe.
  A company can still fund the smaller operating designs needed to establish service while it works
  towards a more advanced template. Swift or Harbor can pay for a compact long-context testbed and
  its Advanced report to unlock T2. Ordinary research, evidence, licensing, policy and compute
  gates apply to these plans.
- **Coding balance.** New State-space training uses the full compute-fit rate for coding. The
  existing training discount still applies to other skills. In a controlled 900 CUw Coding partner
  comparison with matching attention and heads, Transformer leads 82.53 to 76.02. The twelve-build
  comparison uses the live training planner and full reviewed evidence. Enterprise documents ties
  for the lowest session memory and leads document skill among builds that meet Aster’s conduct
  and service thresholds.
- **Saved records.** Alpha.10 adds a run rules version for new State-space plans. Historical
  plans, including queued orders, keep the previous calculation. Save verification compares
  frozen results, evidence and signed terms from released builds. The preservation replay isolates
  fresh rival decisions so it can compare existing work and financial results exactly.

The author elected to skip stages 8 and 9 on 3 December 2026. The next implementation is the
[Expansion 1.1 slot framework](expansion/release-1.1/SPEC.md).

---

## 18. Decisions for the author

All ten recommendations below were accepted by the author on 2 December 2026 ("go with the
recommendations"), so they are decisions now. Decision 10 accepts the recommendation to reject
benchmark tuning.

| # | Decision | Recommendation | Cost to change later | Decided |
|---|---|---|---|---|
| 1 | Make the architecture (backbone) a field separate from the size class, labelled "Architecture" and "Size class" | Yes | High: a saved field on every design | Accepted by the author, 2 December 2026 |
| 2 | One set of character statistics with release 1.4's nine ids, owned by the studio, plus the three behaviour rates | Yes | High: 1.4, 1.6 and 1.7 read it | Accepted by the author, 2 December 2026 |
| 3 | A charter takes hold only through an Align stage, with strength from align share and behaviour evidence | Yes | Medium: changes every chartered receipt's meaning | Accepted by the author, 2 December 2026 |
| 4 | Pull Neuro-symbolic forward as an experimental backbone gated by evidence, not by the era-3 gate | Yes | Medium: 1.2's era-3 content shifts | Accepted by the author, 2 December 2026 |
| 5 | Contracts read audited character now (conduct premium up to +10%, Sentinel's alignment 75 and robustness 70) | Yes | Low: content numbers, stored in contract terms | Accepted by the author, 2 December 2026 |
| 6 | Hidden quirks act before they are discovered | Yes | Medium: players' trust in forecasts; can be softened by raising probe certainty | Accepted by the author, 2 December 2026 |
| 7 | Experimental bets reuse 1.2's trial rules and may build them first | Yes | Low | Accepted by the author, 2 December 2026 |
| 8 | Run choices (profile, workspace, checkpoints, priority) are saved in the design spec, not the command options | Yes | High: saved field shape | Accepted by the author, 2 December 2026 |
| 9 | Six charter principles (add harm avoidance and helpfulness) | Yes | Medium: coefficient tables and every charter receipt | Accepted by the author, 2 December 2026 |
| 10 | Reject benchmark tuning | Reject | Low: the numbers are kept | Accepted by the author (benchmark tuning rejected), 2 December 2026 |

---

## 19. What this design does not do, and why

- **Simulated loss and overfit risk** (Standalone SR12-SR13): no mechanic behind them; "What limits
  each skill" and the progress curve show the honest equivalents.
- **Multimodal as a family**: Frontier Lab treats multimodal as a skill; a family that caps it for
  others would lower every existing model.
- **Experts and Hybrid MoE as backbones**: Frontier Lab's expert network already models them; a second
  path would count the same saving twice.
- **The Standalone's ×2 size ladder to 262,144B and context to 128M**: Frontier Lab's size classes
  already go to 500B (1.2 adds 1,024B); larger scales belong to eras 4-7.
- **Privacy and fairness statistics**: no measure exists (X-16).
- **Free constitution edits on a branch**: a branch keeps its charter unless it runs its own align stage
  (the Standalone's "No free rewrite through a pretraining checkpoint branch").
- **Deliberative latent reasoning as a design**: the adaptive system plus depth already is it.
- **Automated architecture search**: it would design for the player.
- **Benchmark tuning**: section 9.6.
- **Data poisoning by rivals**: no counterplay until 1.4 intelligence.
- **A per-stage data mix for every stage**: one mix plus the specialise focus covers the decisions;
  four mixes would multiply the controls without new trade-offs.

---

## 20. Verification notes

- Every worked number in sections 4-15 was produced by a script kept outside the repository that
  implements `getModelDesignForecast` (`model-design.ts:95-171`) line by line, the stage, charter and
  caution rules of this document, release 1.4's derivation, and `getAISystemMetrics`
  (`ai-systems.ts:105-132`); it imports this folder's content tables and the repository's
  `src/content/model-customization.ts` and `src/modules/ai-systems.ts` directly. Earned scores use
  `finiteOutcome` with full evidence at 90% quality, as stated in 15.3.
- Not verified by running the game: the scheduler weeks (shown at a fixed 64 development CU, not via
  `getTrainingTime`); the trial acceptance odds (from 1.2's formula, which has no code yet); the agent
  review-staff field name in `agents.ts` (the effect is specified on "review staff per job"; the exact
  field was not traced); the business pricing line where the premium is applied
  (`business.ts:324-333` was read, the premium insertion point is a proposal).
- The neutral-default claim (section 1.2, principle 2) holds by construction: every neutral row is the
  identity, and the script's Balanced starter equals a hand computation of today's formula (conversation
  target 3876, fit 2676). It must be proven in code by stage 1's golden tests.
- The content tables type-check on their own with `npx tsc --noEmit --strict` in
  `docs/training-studio/content/`.
