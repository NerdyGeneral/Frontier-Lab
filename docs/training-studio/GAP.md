# Training studio: Standalone and Frontier Lab compared

This compares the model design and training screens of the Standalone edition (1.14.0-alpha.1,
vanilla JS, "the Standalone") with Frontier Lab (1.0.0-alpha.1 at commit 6dcb76e). It lists every
readout and every option on both, classifies each Standalone item, and lists what Frontier Lab has that
the Standalone lacks.

How the Standalone was read. UI: `app.js` functions `design` (L409, the "Model engineering" form),
`studioNav` (L305), `studioPane` (L380), `draftForecast` (L281), `designComparison`, `budgetAnalysis`,
`designBehavior`, `designResilience`, `constitutionEditor`, `runMonitor` and `branchEditor`
(L305-L408). Engine: `forecast` (L2966), `compareDesigns`, `designBudgetCurve`, `checkpointSchedule`,
`lossValues`, `forkQuote` (L3003-L3066), `designOptions` and `checkEngineering` (L1369-L1385),
`trainingStages` and `trainingProgress` (L1445-L1455), `modelProfileFromDesign`, `cognitionFromDesign`,
`resilienceFromDesign` (L1516-L1585), `safetyRisk` (L2904). Tables were dumped by loading `engine.js` in
Node (`designOptions(initial)` and `designOptions` with every technology) rather than transcribed. The
single-file build was played in a browser at 1440×1000 and 390×844 (prepare the starter data, open
Models > Design & train, open each of the seven studio views, start a run and open Runs).

Units. Standalone money is in Standalone dollars, skills are 0–99 floats, work is CU-weeks. Frontier Lab
money is integer cents, scores are basis points shown on 0–100, work is CUw (1e9-scaled).

Classes. **A** = Frontier Lab's engine already computes this or a pure selector can derive it from
existing state; the UI did not show it or showed it poorly. **B** = needs a new engine rule or content,
fits the existing training model, and no expansion release schedules it. **C** = a planned expansion
release covers it. **D** = should not be ported. **=** = Frontier Lab already has an equivalent that
shows the same information; no gap.

## 1. Standalone readouts

| Id | Readout | Where | Meaning and engine value |
|---|---|---|---|
| SR1 | Training fee | Forecast | `f.fee = round(450 + size×95 + budget×12×factor("trainFee"))` |
| SR2 | Queue estimate (weeks) | Forecast, Compare, Budget | `trainingWeeks` → `sharedWorkProjection`: weeks to finish with current staff, capacity, serving demand and earlier active jobs; `null` = Blocked |
| SR3 | Active parameters | Forecast | `size × (1 − sparsity) × (0.3 + 0.7 × min(1, 2/experts))` for expert families |
| SR4 | Reused / remaining work | Forecast (branch) | `forkQuote`: work done before the reusable checkpoint and work left |
| SR5 | Seven skill bars (0–99) | Forecast | `f.skills[0..6]`: potential × learned × data factor × quality × coverage, focus ×1.12, recipe bonus, post-training gain; adaptation keeps `base × (0.83 + replay…)` |
| SR6 | Verified reasoning % | Forecast | `skills[3] + (100 − skills[3]) × (1 − e^(−0.1(passes−1))) × 0.65 + bonus` |
| SR7 | Fact retention % | Forecast | from memory slots and long-context skill |
| SR8 | Control forecast % | Forecast | `mean(mean(skills), verified, retention) + 12 + bonuses + recipe + post` |
| SR9 | CUw / 1k requests | Forecast, Constitution | `f.serveWork` from size, sparsity, family, experts, passes, precision, context |
| SR10 | Resident memory (MU) | Forecast | `f.modelMemory` |
| SR11 | Account memory / 1k (MU) | Forecast | `f.accountMemory × 1000` from slots and context |
| SR12 | Simulated loss | Forecast | `4.5 − 3.9 × learned × dataFactor × quality`, clamped 0.25–4.5 |
| SR13 | Overfit risk % | Forecast | from data factor, learned share, recipe, replay, specialization |
| SR14 | Forgetting (points) | Forecast | mean drop of each skill below the base model |
| SR15 | Stage strip (3 stages, CUw each) | Forecast | `trainingStages`: Pretraining/Adaptation `(0.9 − post)`, Post-training `post`, Internal validation `0.1` of the budget |
| SR16 | "This exact design is already queued" | Forecast | duplicate-draft check in `draftForecast` |
| SR17 | Start button disabled when fee > cash | Forecast | `f.fee > game.cash` |
| SR18 | Error state with "Manage training data" | every view | thrown `checkDraft`/`checkEngineering` message |
| SR19 | Pinned reference name and pin/replace/clear | Compare | `ui.designReference` |
| SR20 | Overlaid skill bars, current vs pinned | Compare | `report.current.skills` vs `report.reference.skills` |
| SR21 | Table: fee, weeks, serving work, memory, verified, retention (current, pinned, change; change coloured good/bad) | Compare | 6 of the 14 `compareDesigns` metrics |
| SR22 | Reference error | Compare | `referenceError` |
| SR23 | Average skill vs budget line chart (5 budgets, ×0.25–×4) | Budget | `designBudgetCurve().points[].meanSkill` |
| SR24 | Selected budget: average skill, fee, weeks, affordability | Budget | same points |
| SR25 | Eight behaviour bars (alignment, factuality, robustness, fairness, privacy, calibration, instruction, context), with pinned overlay | Behavior | `modelProfileFromDesign`, `MODEL_STATS` |
| SR26 | Modelled report burden / 10k chat requests | Behavior | `sum(safetyRisk(profile))` |
| SR27 | Warning naming the active risk types | Behavior | risks > 0 |
| SR28 | Per-workload table: reports/10k, response exposure $/10k, capability retained % | Behavior | `safetyRisk(p, kind)`, `premiumWorkloadFit` |
| SR29 | Five resilience bars (strategy, autonomy, corrigibility, integrity, containment) + alignment | Resilience | `resilienceFromDesign` |
| SR30 | Protection thresholds met / not | Resilience | alignment ≥ 90, corrigibility ≥ 82, integrity ≥ 75 |
| SR31 | Personality | Constitution | `cognitionFromDesign().personality` |
| SR32 | Constitution strength % | Constitution | `charterStrength(e, work)` |
| SR33 | Governance / post-training CU | Constitution | `postTrainingCU`, `governanceCU` |
| SR34 | Eight cognition bars incl. opacity (risk) | Constitution | `COGNITION_STATS` |
| SR35 | Run selector (name, status, week) | Runs | `game.jobs` of type Train |
| SR36 | Stage name | Runs | `trainingProgress().stage` |
| SR37 | Progress % and CUw left | Runs | `trainingStatus()` |
| SR38 | Remaining estimate (weeks) and status | Runs | `trainingStatus().estimatedWeeks` (shared queue projection) |
| SR39 | Loss chart: training and validation loss over % of work, recorded checkpoints, current sample | Runs | `lossValues`, `checkpointSchedule` (10%, 25%, pretraining end, 75%, 90%, 100%) |
| SR40 | Inspect a progress point: losses and work at that point | Runs | recorded checkpoint or current sample |
| SR41 | Work projected next week and earlier jobs sharing the queue | Runs | `trainingStatus().nextWork / queuedAhead` |
| SR42 | Training allocation (CU) and ML work capacity (points/week) | Runs | `allocation.train`, `staffOutput(s, "ml")` |
| SR43 | Reusable checkpoint (CUw, week) and "Branched from" | Runs | `checkpoints[kind=pretrained]`, `job.forkedFrom` |
| SR44 | Completion estimates hold workforce and capacity fixed (note) | Runs | text |
| SR45 | Number of selected datasets | Engineering form | `d.data.length` |

45 readouts.

## 2. Standalone options

Option tables below are from the engine dump (`designOptions` with no and with all technologies).

| Id | Option | Choices (gate) | Cost and effect |
|---|---|---|---|
| SO1 | Model name | text ≤ 60 | identity only |
| SO2 | Starting point | New foundation, or any model (adaptation) | adaptation keeps size/layout/context; inherits `base.skills × (0.83 + replay)` floor |
| SO3 | Architecture family | Transformer; Experts (`a2`); Multimodal (`a5`); State space, Recurrent (`arch2`); Neuro-symbolic, Hybrid MoE (`arch3`); Photonic (`arch4`); Self-organizing (`arch5`); Distributed (`arch6`); Stellar (`arch7`) | per family `train` 0.5–1.15, `serve` 0.4–1.07, `mem` 0.72–1.1, vision on/off (multimodal capped at 20 without vision) |
| SO4 | Total parameters | 0.0625B–262,144B in ×2 steps, capped by `maxSize` (32B base; 256B `arch2` … 262,144B `arch7`) | potential `35 + 17 log2(size+1)`; difficulty `2 + 5·size`; fee `+95/B`; memory and serving rise |
| SO5 | Precision | BF16; FP8 (`hardware2`); INT4 (`hardware3`) | serving and memory ×1 / ×0.73 / ×0.48; potential ×1 / ×0.99 / ×0.965 |
| SO6 | Layers | 12, 24, 48; +96, 192 (`arch2`) | difficulty `1 + 0.09 log2(layers/24)`; potential `+3.5% per doubling`; behaviour profile |
| SO7 | Attention heads | 8, 16, 32; +64, 128 (`arch2`) | difficulty `+0.04 log2(heads/16)`; behaviour profile |
| SO8 | Context window | 4K–128M in ×2 steps, capped by `maxContext` | difficulty and serving `1 + 0.07 log2(ctx/4K)`; account memory `√(ctx/4K)` |
| SO9 | Experts | 4, 8, 16; +32, 64 (`arch3`); expert families only | active share `min(1, 2/experts)` |
| SO10 | Reasoning passes | 1 … 256, capped by `maxPasses` (8 with `r1`) | verified reasoning up; difficulty `+3.5%` per pass (to 32); serving `1 + ln(1 + 0.26(p−1))` |
| SO11 | Memory slots | 0, 16 … 1,048,576, capped by `maxSlots` (256 with `m1`) | retention up; difficulty `+ln(1 + slots/1600)`; account memory `+0.00013/slot` |
| SO12 | Training recipe | Balanced; Specialized (`d2`); Alignment (`e2`); Distillation (`e5`); Continual (`learn2`); Reinforced (`learn3`); Efficient (`learn4`) | Specialized +8 focus skill; Reinforced +5 reasoning and tools; Continual +3 on adaptations, −10 overfit; Alignment +10 control and behaviour (`RECIPE_PROFILE`); Distillation potential ×0.94, serving ×0.83, memory ×0.9; Efficient effective budget ×1.18 |
| SO13 | Skill focus | one of seven skills | focus skill ×1.12 and post-training bonus |
| SO14 | Training budget | 6 – 1,000,000,000 CUw | `learned = 1 − e^(−effective/difficulty)`; fee `+12/CUw` |
| SO15 | Sparsity | 0–80% step 5 (`a1`) | difficulty `×(1 − 0.65·s)`; potential `×(1 − 0.12·s)`; serving `×(1 − 0.55·s)`; memory `×(1 − 0.3·s)` |
| SO16 | Post-training share | 10–70% step 5 | effective budget `×(1 − 0.35(post − 20)/100)`; every skill `+(post − 20)/50`, focus ×4; behaviour; sets stage split |
| SO17 | Specialization | 0–100% step 5 (Specialized or Reinforced only) | focus `+18 × coverage × spec × post/70`, others `−5 × spec × post/70`; overfit `+0.08/pt` |
| SO18 | Replay allocation | 0–50% step 5 (adaptation, `d4`) | effective budget `×(1 − replay/250)`; keeps `+replay/200` of base skills; overfit `−0.12/pt` |
| SO19 | Training data | any ready commercial datasets | units, quality and seven coverage values feed every skill |
| SO20 | Presets | save/load by name (≤ 100) | draft convenience |
| SO21 | Pin design | pin / replace / clear | comparison only |
| SO22 | Apply budget point | five budgets ×0.25–×4 | draft convenience |
| SO23 | Constitution template | None, Balanced, Guardian, Scientific explorer, Cooperative, Truth & verification (`e2` + `verify2`) | sets four weights |
| SO24 | Constitution weights | oversight, truth, cooperation, initiative 0–100 step 5 | strength `√(work·post/2400) × (0.45 + post/140)`; effective budget `×(1 − 0.2·strength)`; serving `×(1 + 0.1·strength)`; moves behaviour and cognition |
| SO25 | Checkpoint branch | from a run's pretraining checkpoint; change name, recipe, focus, specialization | fee `max(100, 150) + remaining × 12`; only the unfinished share of the work moves skills |
| SO26 | Pause / resume a run | per run | keeps progress |

26 options.

## 3. Frontier Lab today

### 3.1 Readouts (Custom design, Guided methods, work queue, model profile)

| Id | Readout | Where |
|---|---|---|
| FR1 | Seven skills, start → expected, change, bars or table | Custom forecast > Skills (`SkillBars`, table) |
| FR2 | Project target checks | Custom forecast > Skills, decision summary |
| FR3 | Operating payoff (case retention or verified completion) | Custom forecast > Skills |
| FR4 | Serving CUw per 1,000 standard requests and memory (only for AI systems or sparse) | Custom forecast > Skills |
| FR5 | Setup fee, training compute, training memory, deployed memory, architecture design points, serving vs family, evidence target, distinct data, nominal GPU weeks | Custom forecast > Costs & time |
| FR6 | Compute benefit check (doubling the budget) | Costs & time |
| FR7 | Architecture research level and design frontier rating | Costs & time |
| FR8 | Stages (Design, Train, Evaluate) and engine notes | Costs & time > Stages & assumptions |
| FR9 | Reliability, confident errors, unnecessary refusals (text) | Behavior & system |
| FR10 | Operating performance of the AI system | Behavior & system |
| FR11 | Research needed, admission reason | top of the forecast |
| FR12 | Decision summary: focused skills, fee, CUw, memory, weeks | designer header |
| FR13 | Saved comparison: skills, training & memory, operating performance (table) | designer > Compare |
| FR14 | Budget explorer: skill vs five budgets, fee, timing via the real scheduler | designer > Budget |
| FR15 | Guided: expected skill changes (bars/table), outlook advice, resources, evidence notes, replay, curriculum, policy trade-off | Guided forecast |
| FR16 | Work queue: progress, bottleneck, effective/physical work, saved checkpoint, cleanup savings, teacher work, replay and curriculum plans | Projects and the training records page |
| FR17 | Version history: trend, skill changes, versions, replay/curriculum record | Models > History |
| FR18 | Compare plans (experiments panel) | Guided > Plans |

### 3.2 Options

| Id | Option | Choices |
|---|---|---|
| FO1 | Improve an existing model / build a new foundation | two modes |
| FO2 | Starting model | any trainable owned version |
| FO3 | Approach | Custom design or Guided methods |
| FO4 | Name | 1–48 characters |
| FO5 | Starting templates | Balanced, Customer support, Coding partner, Research analyst, Visual assistant |
| FO6 | Family and size | Edge (R-level 1), Compact, Medium, Large, Frontier (R-level 3); 0.25B–500B in 0.25B steps |
| FO7 | Sparsity | 0–80% step 5 (R14) |
| FO8 | Attention | Standard, Grouped-query (M1), Sliding-window (M2), Hybrid (M3) |
| FO9 | Context capacity | Standard, Extended (M4), Ultra (M5) |
| FO10 | Weight precision | Full, 8-bit (M6), 4-bit (M7) |
| FO11 | Training focus | Generalist, Reasoning (M8), Tool and workflow (M9), Document-grounded (M10), Multimodal (M11) |
| FO12 | Response style | Keep, Careful (M12), Expressive (M13) |
| FO13 | AI system | Standard; Experts (count, active, routing, specialty); Stateful (slots, memory, repair); Adaptive (passes, verifier, search, stopping) |
| FO14 | Data mix | seven weights 0–100 |
| FO15 | Datasets | up to 32 prepared datasets |
| FO16 | Training budget | 1–50,000 CUw, short/standard/long presets, budget explorer apply |
| FO17 | Guided method | the authored recipes (adaptation, blueprints D1–D4, calibration, policy, planning, distillation, synthetic, foundation) |
| FO18 | Training profile | Stable, Balanced, Ambitious (variance) |
| FO19 | Training workspace | Standard, Recompute activations (D5), Large batches (D6) |
| FO20 | Adapter, automated checkpoints (R3), continue from parent | Guided |
| FO21 | Skill replay / two-skill curriculum (R4C) | Guided |
| FO22 | Delegated development plans, blueprints, undo, keep comparison | both |
| FO23 | Pause / resume | work queue |

## 4. Gap table

| Standalone | Frontier Lab equivalent | Class | Note |
|---|---|---|---|
| SR1 fee | FR5 setup fee | = | |
| SR2 queue estimate | FR5 nominal weeks, FR14 real-scheduler projection | A | built: weeks at the current share and with all lab compute (Costs & time > Value & time) |
| SR3 active parameters | `getAISystemMetrics().activeParameterMillions`, size × sparsity | A | built: "xB active of yB" beside the skills |
| SR4 reused work | — | B | comes with SO25 (OPTIONS.md #7) |
| SR5 skill bars | FR1 | = | |
| SR6 verified reasoning | FR3 / FR10 verified completion | = | |
| SR7 retention | FR3 / FR10 | = | |
| SR8 control | — | C | 1.4 governance statistics (1.4 SPEC §3, DECISIONS X-05) |
| SR9 serving work | FR4 (systems and sparse only) | A | built: always shown, with response time when it differs |
| SR10 resident memory | FR4 / FR5 | = | |
| SR11 account memory | FR4 (systems) | = | |
| SR12 simulated loss | — | D | a fictional curve with no game effect; built the honest equivalent instead: skill score by checkpoint (A) |
| SR13 overfit risk | — | D | no mechanic behind it; data limits are shown by "What limits each skill" |
| SR14 forgetting | FR1 per-skill change | A | built: lead line "+x points across n · −y across m that fall" and Value & time |
| SR15 stage strip | FR8 | A | built: saved checkpoints marked on the progress curve and table |
| SR16 duplicate queued | admission "already queued" | = | |
| SR17 fee > cash | ActionControl | A | built: Run checks lists cash, compute, memory, admission, result range |
| SR18 error state | FR11 | = | |
| SR19 pin | FR13 keep comparison | = | |
| SR20 overlaid bars | FR13 (table only) | A | built: Saved → Current bars with a table switch |
| SR21 comparison table | FR13 | = | FL compares more rows (operating) |
| SR22 reference error | FR13 notes | = | |
| SR23–SR24 budget curve | FR14 | = | FL also projects finish with the real scheduler |
| SR25 eight behaviour bars | FR9 (three measures) | C | 1.4 SPEC §3 (nine statistics); privacy and fairness not ported until a measure exists (X-16). FL's three measures are now bars (A) |
| SR26–SR28 report burden, per-workload table | — | C | 1.1 incidents (1.1 SPEC scope d) and 1.4 |
| SR29–SR30 resilience, protection | — | C | 1.4 SPEC §3.5–3.6 |
| SR31–SR34 personality, constitution strength, cognition | — | C | 1.4 charter (SPEC §3.2, research G1) |
| SR35 run selector | FR16 | = | |
| SR36 stage | FR16 bottleneck text | A | built: Design / teacher / training stage in the live readout |
| SR37 progress | FR16 | = | |
| SR38 remaining estimate | `trainingForecastWeeks` for the first run only | A | built for every run: weeks left at last week's pace and the finish week (tested to equal the actual finish at a steady pace) |
| SR39 loss chart | — | A as a skill curve; D for loss | built: "Across the run" curve with saved checkpoints and the current point |
| SR40 inspect point | inspect checkpoint button | A | built: curve table per 10% and checkpoint |
| SR41 next-week work, queue | bottleneck text | A | built: last week's work and next checkpoint ETA; queue position D (Frontier Lab grants by priority, not a queue) |
| SR42 allocation, ML capacity | guided "Potential Design output" | A | built: development CU in Run checks and Value & time |
| SR43 reusable checkpoint | saved checkpoint versions | = | branching itself is B (#7) |
| SR44 estimate note | | A | built into the live readout text |
| SR45 dataset count | designer Data mix | = | |
| SO1 name | FO4 | = | |
| SO2 starting point | FO1, FO2 | = | |
| SO3 family | FO6, FO8 (attention), FO13 experts, FO11 multimodal | C | state space / neuro-symbolic are 1.2 attention values (1.2 SPEC §4.3); eras 4–7 raise the Frontier family limit since alpha.16 (X-04 closed) |
| SO4 size | FO6 | = / C | larger cap is 1.2 (Frontier max 1,024,000M with `arch3`) |
| SO5 precision | FO10 | = | 1.2 maps `hardware2/3` precision to M6/M7 |
| SO6–SO7 layers, heads | — | B | OPTIONS.md #5 (network shape) |
| SO8 context | FO9 | = / C | episodic and world-state are 1.2 |
| SO9 experts | FO13 | = | |
| SO10 passes | FO13 adaptive | = / C | 16 and 32 passes are 1.2 |
| SO11 slots | FO13 stateful | = / C | 1,024 and 4,096 are 1.2 |
| SO12 recipe: Balanced | FO11 Generalist | = | |
| SO12 recipe: Specialized | FO11 specialists, FO14 | = | specialization strength is B (#2) |
| SO12 recipe: Alignment | FO12 Careful, policy recipes | C | 1.4 charter |
| SO12 recipe: Distillation | FO17 distillation (guided) | B | in custom designs: OPTIONS.md #6 |
| SO12 recipe: Continual | FO21 replay (guided) | B | in custom adaptations: OPTIONS.md #4 |
| SO12 recipe: Reinforced | — | C | 1.2 `reinforced` objective (`learn3`) |
| SO12 recipe: Efficient | — | C | 1.2 design modifier `learn` |
| SO13 focus | FO14 | = | FL's weights are richer |
| SO14 budget | FO16 | = | |
| SO15 sparsity | FO7 | = | |
| SO16 post-training share | — | B | OPTIONS.md #1 |
| SO17 specialization | — | B | OPTIONS.md #2 |
| SO18 replay | FO21 (guided only) | B | OPTIONS.md #4 |
| SO19 data | FO15 | = | |
| SO20 presets | FO5, FO22 blueprints | = | |
| SO21 pin | FO22 | = | |
| SO22 apply budget | FO16 | = | |
| SO23–SO24 constitution | — | C | 1.4 charter |
| SO25 checkpoint branch | custom adaptation from the saved 50% checkpoint | B | training from a checkpoint already works; the Standalone's remaining-work price is the new rule (OPTIONS.md #7) |
| SO26 pause | FO23 | = | |

### Counts

One class per row, as in the table above.

- Readouts, 45: **=** 17 (SR1, SR5, SR6, SR7, SR10, SR11, SR16, SR18, SR19, SR21, SR22, SR23, SR24,
  SR35, SR37, SR43, SR45); **A** 14 (SR2, SR3, SR9, SR14, SR15, SR17, SR20, SR36, SR38, SR39, SR40,
  SR41, SR42, SR44); **B** 1 (SR4); **C** 11 (SR8, SR25–SR34); **D** 2 (SR12, SR13).
  SR25 is C for its eight statistics; Frontier Lab's own three behaviour measures were also turned
  into bars (an A improvement on FR9).
- Options, 32 (SO1–SO26 with the seven SO12 recipes counted separately): **=** 18 (SO1, SO2, SO4,
  SO5, SO8, SO9, SO10, SO11, Balanced, Specialized, SO13, SO14, SO15, SO19, SO20, SO21, SO22, SO26);
  **B** 8 (SO6, SO7, Distillation, Continual, SO16, SO17, SO18, SO25); **C** 6 (SO3, Alignment,
  Reinforced, Efficient, SO23, SO24); **D** 0. SO4, SO8, SO10 and SO11 also have larger caps that 1.2
  schedules (C), on top of the equivalent Frontier Lab already has.

## 5. What Frontier Lab has that the Standalone lacks (keep)

- Evidence-based learning: each skill needs matching examples (`requiredEvidence`), sources count once,
  quality scales the earned gain (`finiteOutcome`, `src/modules/lab-math.ts`). The Standalone has no
  per-skill evidence requirement.
- Fixed, non-compounding targets and training identity: repeating or renaming a plan cannot stack
  gains (`trainingIdentityRejection`).
- Seven-way data mix weights instead of one focus skill; templates; undo; keep comparison.
- Attention, context, precision, training focus and response style as separately researched choices
  with exact effect tables (`src/content/model-customization.ts`).
- AI systems with their own controls and operating metrics (experts routing and specialty, stateful
  memory and repair, adaptive verifier, search and stopping), and evidence gates for each.
- Guided methods: calibration, policy boundaries, planning, synthetic data, distillation, adapters,
  replay and two-skill curriculum, training profiles with a stated variance, training workspaces,
  automated checkpoints, continue-from-parent.
- Budget explorer that projects the finish with the real weekly scheduler.
- Development goals and challenge checks, delegated development plans, blueprints.
- Saved checkpoints are real model versions that can be evaluated and released.
- Held-out evaluation as a separate paid step; version history per branch.

None of these were removed or reduced by this work.

## 6. What was built (class A)

| Readout | Where it appears | Selector (pure, `src/modules/training-insights.ts`) |
|---|---|---|
| Net learning lead: points gained, points lost | Custom forecast > Skills | `getTrainingValue` |
| Serving cost, memory, active size and response time beside the skills, for every design | Custom forecast > Skills | `getAISystemMetrics` (existing) |
| What limits each skill: expected, with complete data, design ceiling tick, main limit in words; table | Custom > Skills > What limits each skill; Guided > Evidence | `getSkillLimits` |
| What each dataset adds | Custom > Skills > What each dataset adds | `getDatasetContributions` |
| What each design choice changes (skills, serving, memory, fee, reliability) | Custom > Skills > What each design choice changes | `getDesignChoiceContributions` |
| Skill by checkpoint (curve and table, saved checkpoints marked) | Custom > Skills > Progress by checkpoint; Guided > Progress | `getTrainingCurve` |
| Against the best released rival model per skill and reliability | Custom > Skills > Against rival models; Guided > Evidence | `getRivalBenchmarks` |
| Value & time: fee and compute per point gained; weeks at current share and with all compute | Custom > Costs & time > Value & time; Guided > Resources | `getTrainingValue`, `getTrainingTime` |
| Run checks with status words | Custom > Costs & time > Run checks; Guided > Resources | `getTrainingRunChecks` |
| Reliability and responses as bars (table switch) | Custom > Behavior & system | preview (existing) |
| Saved → Current skill bars in the comparison (table switch) | designer > Compare | existing forecasts |
| Live run: progress, stage, last week's work, weeks left and finish week, next checkpoint ETA, fee paid, scores now and at finish, curve across the run | Projects inspector; training records | `getTrainingRunProgress` |
| Training record of a finished model: before → finished bars, work, GPU work, weeks, fee, cost per point, "matches its forecast" | Models > History > Training record | `getTrainingRunProgress` |

`tests/training-insights.test.ts` proves the curve's 50% point and last point equal the checkpoint
and finished model the engine saves (custom and guided), that the live estimate's finish week equals
the actual finish at a steady pace, and that limits, contributions and rival benchmarks match the
planner and the market view.
