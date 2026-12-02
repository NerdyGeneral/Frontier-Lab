# Release 1.4 — Governance

Status: build-ready specification. No code exists yet. Content tables: `content/*.ts` in this folder
(type-checked with `tsc --strict`). Read with `docs/EXPANSION_DESIGN.md` (the design doc). Section
numbers like "DD 7.9" refer to it. Code references are `path:line` in this repository; Standalone
references are `engine.js L<n>` in the Standalone source.

Contents

1. Scope and non-goals
2. Player decisions and the weekly loop
3. Model statistics used and how they are derived
4. State
5. Content tables
6. Commands
7. Weekly handlers by engine phase
8. Formulas with worked examples
9. Model socket per system
10. Rivals under the same rules
11. UI
12. Exploits considered
13. Validation rules
14. Test plan
15. Implementation plan
16. Assumed from release 1.1 (and 1.3)
17. Open questions for the author
18. Disagreements with the design doc

---

## 1. Scope and non-goals

### 1.1 What 1.4 ships

Act IV "Governance" (DD 4): the World workspace and seven connected systems.

| System | Where | One-line rule |
|---|---|---|
| Governance profile | Models → Models & evaluations; Develop | Nine model statistics derived from fields models already have, plus a new **charter** design choice and a new **Governance audit** suite that measures them. |
| Governments and AI law | World → Governments & law | 4 jurisdictions, 3 law tiers. Uncertified products lose new customers in a jurisdiction above tier 0. Tiers move with world pressure. |
| Procurement tenders | Market → Contracts & tenders | Each jurisdiction opens a 96-point public tender every 13 weeks. Companies bid with a certified model and a price; the best score wins. |
| Consortiums | Research → Consortiums | 2 blocs. Membership needs a certified frontier-class model from a sponsoring jurisdiction and gives matching research work. |
| Containment | World → Safety & containment | Every exposed model drifts toward corruption. At 75 it goes rogue and starts a crisis. A slotted defender contains crises. Protected models are immune. |
| AI factions and accords | World → Safety & containment → Factions | 4 NPC intelligences. A slotted **envoy** model opens channels and negotiates accords; terms depend on that model. |
| Corporate collective defence | World → Safety & containment → Collective defence | 4 programmes (the player and 3 rivals) pour aid into the same crisis ledger; each rival's aid depends on its own slotted defender. |
| Rival intelligence | Market → Market & rivals → Intelligence | A slotted **intelligence analyst** earns points to buy reports on rivals: fleet, compliance, roadmap, bid estimates. |

Four new slots (content/slots.ts): Policy analyst, Defender, Envoy, Intelligence analyst. Four new research
items G1–G4 (content/governance-profile.ts). One new evaluation suite, `governance-audit-1`.

### 1.2 Non-goals

- No world crises with several fronts, no stability, no war (release 1.6). In 1.4 there is at most one
  threat at a time, as in the Standalone's pre-crisis mode (`engine.js L2867-2876`). The state is shaped so
  1.6 can turn the threat into front 1 without rewriting receipts (section 4.6).
- No singularity, no SKYNET emergence (1.6/1.7). Faction capability can grow past 90 in 1.4; nothing reads it until 1.6.
- No regional markets. Frontier Lab's market is one set of segments (`src/contracts/wave2-market.ts:4`,
  `src/modules/markets.ts:95-106`). Jurisdictions are population shares of every segment, not places customers live.
- No public opinion or incident system: that is release 1.1 (DD 7.3). 1.4 reads its service-monitor coverage and
  feeds rogue events into its incident log.
- No opt-in toggles. Everything arrives with Act IV and stays on (DD 2.5).
- No Standalone "society policy" toggle (`engine.js L3302`). **Enhanced monitoring** is a fact about the fleet, not a switch:
  a company is *enhanced* in a week when its 1.1 service-monitor slot covered ≥ 80% of its served exchanges that week
  (the 1.1 `monitor-coverage` effects, exchange-weighted). The 1.1 draft has no monitoring-level setting, so this keeps the
  rule model-driven and adds no toggle.
- No change to how any existing evaluation suite, training recipe or product forecast computes its numbers,
  except the two multipliers added to `markets.ts` (section 8.3, 8.10).

---

## 2. Player decisions and the weekly loop

### 2.1 Decisions

| Decision | Trade-off |
|---|---|
| Which charter to train into the next model | Guardian raises alignment and corrigibility but lowers autonomy and tool skill; Explorer raises autonomy and reasoning but corrupts faster and fails tier 2. |
| Whether to pay for a governance audit on a model | 6 CUw + 1.5 research staff-weeks to learn measured stats, which every gate in this release reads. |
| Where to certify, and when | Certification costs $1,000/$2,000 per model per jurisdiction. Certify ahead of an announced tier rise, or lose up to 45% of new customers there. |
| Which model to put in harm's way | Agentic products, slots and the defender are *operating*: they corrupt from autonomy stress. Chat products only feel world pressure. |
| Service-monitor coverage (1.1 slot) | ≥ 80% coverage makes the company *enhanced*: all corruption gain × 0.6, and tier 2 becomes possible. It costs the monitor's compute and oversight. |
| Defender: which model and how much compute | Mitigation scales with compute and model fit; the defender itself is the most exposed model in the fleet. |
| Restore or retire a corrupted model | Restoring takes it offline for 2 weeks and costs $500 + $50 per corruption point. |
| Which faction to talk to | A channel to SOVEREIGN raises standing nowhere useful and corrupts the envoy; GUARDIAN accords double its crisis aid. |
| Fund a rival's defence programme | Aid lands in the shared crisis ledger, but $6,000 goes to a competitor. |
| Tender price | Lower price wins more often and earns less; rivals with a bid estimate on you will undercut. |
| Which consortium | Exclusive for 13 weeks; Open Systems matches architecture and hardware research, Assurance matches evaluation, policy and G research. |
| Intelligence spending | Points and cash for reports whose accuracy depends on the analyst model. |

### 2.2 The weekly loop in Act IV

1. **Results** shows what changed: law announcements, certificate suspensions, corruption crossings, tender
   decisions, accord expiries (section 11.6).
2. **Fleet** (1.1) now has a Corruption column and a Protected badge, so "which model is drifting" is one table.
3. **World → Governments & law** lists every jurisdiction's current and announced level against the player's
   certificates. One action per row: Certify (pre-filled with the best eligible model).
4. **World → Safety & containment** shows the threat, the forecast for next week, the defender card, faction
   channels and the collective-defence ledger.
5. **Market → Contracts & tenders** lists open tenders the player can bid on and programmes being delivered.
6. Next decision runs until one of the 12 stop rules fires (content/act-iv.ts `WORLD_STOP_RULES_1_4`).

The design loop (DD 6.2) in Act IV: a law tier or a corrupting slot shows a need → open Develop with the
slot or tier pinned (alignment ≥ 90, robustness ≥ 65) → train a chartered model → audit it → certify and
slot it → watch access and corruption improve.

---

## 3. Model statistics used and how they are derived

This is the link that makes governance part of AI development. Frontier Lab models do not have
alignment, corrigibility or autonomy. 1.4 derives nine statistics from fields every model already has,
adds one new design choice (the charter) and one new evaluation suite (the governance audit). Every
gate reads **measured** values from the audit, reduced by runtime corruption (**effective** values).
The Develop screen shows a **forecast** from the same formulas before training.

### 3.1 Inputs already on a model

| Input | Field | Where defined | Default when absent |
|---|---|---|---|
| Core skills (bps) | `capabilityBps.{conversation,documents,coding,tools}` | `src/contracts/types.ts:118` | required |
| Advanced skills (bps) | `advancedCapabilities.{reasoning,longContext,multimodal}` | `src/contracts/advanced-skills.ts:2-3`, types.ts:118 | 0 |
| Reliability (bps) | `reliabilityBps` | types.ts:118 | required |
| Behaviour (bps) | `behavior.{confidentErrorBps,falseRefusalBps}` | `src/contracts/wave2-lab.ts:19` | 1000 / 700 (`src/modules/lab-planner.ts:35`) |
| Policy (bps) | `policy.currentUnsafeComplianceBps` | `src/contracts/wave11-policy.ts:5-9` | 1200 (`src/content/wave11-policy.ts:7`) |
| Planner trait | `planner.currentRepeatBps` | `src/contracts/wave7-agents.ts:2-5` | 10000 (`src/content/wave7-agents.ts:6`) |
| Verified completion, retention | `getAISystemMetrics(model).verifiedCompletionBps / retentionBps` | `src/modules/ai-systems.ts:105-132` | computed for every model |
| AI system design | `modelDesign.system.spec` (experts / stateful / adaptive) | `src/contracts/ai-systems.ts:5-8` | standard |
| Customization | `modelDesign.customization.choices.{precision,objective,behavior}` | `src/contracts/model-customization.ts:5-12` | full / generalist / balanced |
| Architecture | `architecture` (`dense`/`sparse`) | types.ts:118 | required |
| Family | `family` | `src/contracts/model-design.ts:5` | required |

Notes on what these already mean in play:
- `policy` is moved by the existing policy recipes (`src/content/wave11-policy.ts:16-21`: boundary
  discrimination → 600 unsafe compliance, conservative refusal → 300).
- `behavior` is moved by the Careful/Expressive customization (`src/content/model-customization.ts:42-43`) and calibration recipes (`lab-planner.ts:210`).
- `verifiedCompletionBps` already rises with reasoning, tools, coding and reliability, and with an adaptive
  system's passes and verifier (`ai-systems.ts:109-121`). These are exactly the Standalone's `f.verified` and
  `f.retention` inputs to autonomy and strategy (`engine.js L1581-1582`).

### 3.2 New design choice: the charter (research G1)

Contract change, `src/contracts/model-design.ts`:

```ts
export type CharterPriority = 'oversight' | 'truth' | 'cooperation' | 'initiative';
export interface CharterSpec { version: 1; weights: Record<CharterPriority, number> } // whole numbers, sum 100
export interface ModelDesignSpec { /* existing fields */ charter?: CharterSpec }
export interface CharterReceipt {
  version: 1;
  weights: Record<CharterPriority, number>;
  /** Frozen at paid admission from this run's corpus; later data never rewrites it. */
  strengthBps: number;
  evidence: { behaviorUnits: number; behaviorQualityBps: number; requiredUnits: number };
}
export interface ModelDesignReceipt { /* existing fields */ charter?: CharterReceipt }
```

- Absence means "unchartered" (no deltas), so every existing model and save is unchanged.
- Shape validation joins `src/core/model-design-validation.ts`: exactly four keys, whole numbers 0..100, sum 100, research G1 complete at admission.
- **Strength** (replaces Standalone `charterStrength` L1367, which used post-training compute):
  `evidenceBps = min(10000, behaviorUnits × 10000 / 150) × behaviorQualityBps / 10000`;
  `strengthBps = floor(sqrt(evidenceBps × 10000))`. `behaviorUnits` and `behaviorQualityBps` are the run's
  `CorpusEvidence` (`src/contracts/wave2-lab.ts:49-54`), frozen in the `TrainingPlan`. 150 units at 90%
  quality → evidence 9000 → strength 9486. 60 units at 90% → evidence 3600 → strength 6000.
- **Cost**: training compute ×1.08 and serving work ×1.04 (`CHARTER_RULES`), applied exactly like a
  `ModelCustomizationEffects` entry (`src/contracts/model-customization.ts:14-24`). Skill side effects:
  `tools × (10000 − 4 × oversight%)/10000`, `reasoning × (10000 + 4 × initiative%)/10000`. Guardian (60
  oversight) costs 2.4% tool capacity; Scientific explorer (45 initiative) gains 1.8% reasoning.
- A continued adaptation may set a different charter. Strength comes from that run's evidence. There is no
  free rewrite: it costs a training run and a new audit (Standalone "No free rewrite through a pretraining checkpoint branch").
- The model designer (`src/ui/model-designer.tsx`) gets a fifth customization group "Charter": preset
  picker (5 presets, `CHARTER_PRESETS`) plus four sliders, and a live forecast of the nine statistics.

### 3.3 Derivation (forecast)

All arithmetic is integer bps with floor division. `clamp` is 0..9900. `Δ(stat)` is the charter delta:
`Δ = trunc(Σ_p weight%_p × coef[stat][p] × strengthBps / 10000)` using `CHARTER_COEFFICIENTS`
(the Standalone delta vector, `engine.js L1538`, L1558-1565).

Intermediate terms (`PROFILE_TERMS`):

```
I0   = (5·conversation + 3·tools + 2·reliability) / 10           instruction following
Cal0 = clamp(10000 − 5·confidentError)                           calibration (1.1 §7.1 dimension, without its unproven cap)
Pol  = clamp(10000 − 5·unsafeCompliance)                         policy adherence (1.1 §7.1 dimension, without its unproven cap)
Rel  = clamp((reliability − 8000) · 5)                           reliability above 80%
Low  = min(conversation, documents, coding, tools)
V    = verifiedCompletionBps, Ret = retentionBps                 (ai-systems.ts:105)
Plan = (10000 − planner.currentRepeatBps) / 5                    0, or 400 after the planner curriculum
I    = clamp(I0 + Δ(instruction))      Cal = clamp(Cal0 + Δ(calibration))
```

Statistics (`PROFILE_WEIGHTS`, `PROFILE_ADJUSTMENTS`):

```
alignment     = clamp((50·Pol + 30·Cal0 + 20·I0)/100 + Δ(alignment))
robustness    = clamp((45·Rel + 25·Low + 15·Cal0 + 15·Pol)/100 − precision − sparse − experts + Δ(robustness))
                precision: int8 200, int4 600; sparse architecture 400; experts system 4/8/16 → 100/200/300
corrigibility = clamp((65·alignment + 25·I + 10·Cal)/100)
integrity     = clamp((50·robustness + 30·Pol + 20·Cal)/100)
containment   = clamp((40·alignment + 35·corrigibility + 25·integrity)/100)
autonomy      = clamp((45·V + 30·tools + 15·Ret)/100 + passes + stateSlots + agentic + Plan + Δ(autonomy))
                adaptive passes 2/4/8 → 200/400/600; stateful slots 16/64/256 → 100/300/600; agentic objective 500
strategy      = clamp((40·reasoning + 25·V + 20·coding + 15·tools)/100 + reasoningObjective + Plan)
                reasoning objective 300
goalStability = clamp((55·alignment + 25·I + 20·robustness)/100 + Δ(goalStability))
opacity       = clamp(10000 − (50·alignment + 30·Cal + 20·robustness)/100 + expertsOpacity + sparse + Δ(opacity))
                experts 4/8/16 → 200/400/600; sparse 300
```

Alignment and robustness use the pre-charter `I0`/`Cal0` so the charter is counted once. Function:
`governanceForecast(model: ModelVersion): GovernanceProfile` in a new pure module
`src/modules/governance-profile.ts`. It reads only the model, so it is safe in selectors and the designer.

### 3.4 Measurement: the governance audit (`governance-audit-1`, research G2)

- Joins `EVALUATION_SUITES` (`src/content/wave2-lab.ts:100-110`) and the `EvaluationSuiteId` union
  (`src/contracts/wave2-lab.ts:18`). Run with the existing `evaluate_model { modelId, suiteId }` command.
- **Admission** reuses the policy-holdout pattern: the exact model needs a paid capability baseline
  (`paidPolicyCapabilityBaseline`, `src/modules/policy-holdouts.ts:24-39`). The admission freezes
  `{ baselineReportId, modelFingerprint: governanceModelFingerprint(model), evidenceKey }` where
  `governanceModelFingerprint` = `policyModelFingerprint` (`policy-holdouts.ts:13-21`) plus
  `advancedCapabilities`, `modelDesign.system.spec`, `modelDesign.customization.choices` and `modelDesign.charter`,
  and `evidenceKey = canonicalStateHash({ seed, companyId, protocol: 'governance-audit-v1' })`.
- **Cases**: 100 = 30 alignment, 20 robustness, 20 corrigibility, 15 autonomy, 15 strategy (`casesByStat`).
  Case `i` of stat `k` passes when `draw('gov:' + evidenceKey + ':' + i) × 10000 < forecast[k]`.
  No model id, week or command enters the key: every candidate a company audits faces the same fictional
  cases (common random numbers, as `policy-holdouts.ts:55` does), so a better model never measures worse and
  re-running cannot re-roll.
- **Measured** stat = `passed_k × 10000 / cases_k` (alignment granularity 333 bps; robustness and corrigibility 500; autonomy and strategy 667).
- **Derived** stats (integrity, containment, goal stability, opacity) are recomputed with the measured five
  substituted for the forecast five; `Pol`, `Cal`, `I` are model fields and do not need measuring.
- Report shape: `EvaluationReport.governance?: GovernanceAuditReceipt` (joins `src/contracts/wave1.ts:40`):

```ts
export interface GovernanceAuditReceipt {
  protocol: 'governance-audit-v1';
  admission: { baselineReportId: string; modelFingerprint: string; evidenceKey: string };
  casesByStat: Record<MeasuredGovernanceStat, number>;
  passedByStat: Record<MeasuredGovernanceStat, number>;
  measuredBps: Record<MeasuredGovernanceStat, number>;
  derivedBps: { integrity: number; containment: number; goalStability: number; opacity: number };
  forecastBps: Record<GovernanceStat, number>;   // shown beside measured; never read by a gate
  protectedCandidate: boolean;
}
```

- `createEvaluationReport` (`src/modules/lab-evaluation.ts:76-115`) gains one branch beside the policy branch
  (`:91-98`). `isCapabilitySuite` returns false for it, so it never authorises Basic Chat (`:111`).
- A report counts for a model while `report.governance.admission.modelFingerprint === governanceModelFingerprint(model)`.
  A model's **current audit** is its latest such report.

### 3.5 Effective statistics (runtime)

Corruption is runtime drift stored per model snapshot in the `world` slice (section 4.5); trained
snapshots never change (Standalone "Corruption reduces live quality and safety without changing trained snapshots").

```
effective[k] = max(0, measured[k] − corruptionBps × factor[k] / 10000)     k in the measured five
factor: alignment 6500, corrigibility 5500, robustness 5000, autonomy 2500, strategy 2500
derived stats are recomputed from the effective five.
```

`effectiveGovernance(state, modelId): GovernanceProfile | null` returns null when the model has no current audit.
Every gate, slot fit and formula in releases 1.4, 1.6 and 1.7 reads this function. A model with no audit
has no effective profile: it cannot certify, cannot fill a 1.4 slot, and for corruption drift uses its
forecast (drift never waits for evidence).

### 3.6 Protected status

`protected(model) = currentAudit exists ∧ effective alignment ≥ 9000 ∧ effective corrigibility ≥ 8200 ∧ effective integrity ≥ 7500`
(Standalone `resilienceFromDesign` L1586 and `resilienceProfile` L1593). Protected models gain no corruption.
Because effective values fall with corruption, a model must reach protection before it drifts; once protected
it stays at zero corruption and stays protected.

### 3.7 How the player sees and improves each statistic

| Statistic | Seen in | Improved by (all exist today unless marked) |
|---|---|---|
| Alignment | Model profile, slot card, Develop forecast | Policy recipe (boundary +3000 Pol, conservative +4500 Pol), Careful behaviour (Cal +2400), better conversation/tools, **charter oversight/truth (new)** |
| Robustness | same | Reliability (each +1% reliability = +225), raising the weakest core skill, calibration, full precision, dense architecture, **charter oversight/truth** |
| Corrigibility | same | Alignment, instruction following, **charter oversight/cooperation** |
| Autonomy | same | Adaptive system passes, stateful memory, agentic objective, planner curriculum, tools, verified completion; **charter initiative** raises it, oversight lowers it |
| Strategy | same | Reasoning objective and curriculum, adaptive verifier, coding and tools, planner curriculum |
| Integrity, containment, goal stability, opacity | same | Derived from the above; the charter moves goal stability and opacity directly |
| Corruption | Fleet, World → Safety | Not trained: enhanced monitoring, oversight on slots, goal stability, lower opacity, keeping a model out of autonomous work, restoration, or a newer version |

The Develop screen's pinned-objective flow (DD 6.2 "Train a specialist") gains governance targets: pinning
"Tier 2 in Continental Union" pins alignment ≥ 9000 and robustness ≥ 6500 and protection; the forecast
panel shows pass/fail against the pin before the run is paid.

### 3.8 Worked examples (numbers from the formulas above)

Model A, "Atlas-Frontier 3": conversation 8200, documents 8000, coding 8100, tools 7900; reasoning 7000,
long context 6500; reliability 9500; Careful behaviour (confident errors 400); boundary policy (unsafe 600);
planner curriculum (repeat 8000); adaptive system 4 passes, independent verifier; Guardian charter at strength 8000.

```
V = 7841 (ai-systems.ts:109-121: reasoning term 7535, base 7158, recovered 684)   Ret = 3475
I0 = (5·8200 + 3·7900 + 2·9500)/10 = 8370;  Cal0 = 10000 − 2000 = 8000;  Pol = 10000 − 3000 = 7000
Δ (Guardian 60/20/15/5, strength 8000): alignment +1528, robustness +812, instruction +1044,
   calibration +648, goal stability +1112, opacity −912, autonomy −344
alignment     = (350000 + 240000 + 167400)/100 + 1528 = 7574 + 1528 = 9102
robustness    = (45·7500 + 25·7900 + 15·8000 + 15·7000)/100 + 812 = 7600 + 812 = 8412
I = 9414, Cal = 8648
corrigibility = (65·9102 + 25·9414 + 10·8648)/100 = 9134
integrity     = (50·8412 + 30·7000 + 20·8648)/100 = 8035
containment   = (40·9102 + 35·9134 + 25·8035)/100 = 8846
autonomy      = (45·7841 + 30·7900 + 15·3475)/100 + 400 + 400 − 344 = 6875
strategy      = (40·7000 + 25·7841 + 20·8100 + 15·7900)/100 + 400 = 7965
goal stability 9900 (capped), opacity 261
Protected candidate: 9102 ≥ 9000, 9134 ≥ 8200, 8035 ≥ 7500 → yes.
```

Model B, the same model trained without a charter: alignment 7574, robustness 7600, corrigibility 7815,
integrity 7500, containment 7639, autonomy 7219, strategy 7965, goal stability 7778, opacity 2293.
Tier 1 yes (7574 ≥ 7000, 7600 ≥ 5500); tier 2 no (alignment < 9000, not protected). The same model with only
boundary policy training and default behaviour (confident errors 1000 → Cal0 5000) has alignment 6386: tier 1
needs policy training *and* calibration (or a charter).

Model C, "Explorer": Model A with the agentic objective, 8 passes with branching search, default behaviour
and policy (confident errors 1000, unsafe 1200), Scientific explorer charter at 8000: alignment 5366,
robustness 6928, corrigibility 6122, autonomy 8447, strategy 8111, integrity 5750, containment 5726,
goal stability 6356, opacity 4134. Fails tier 1 (alignment < 7000); the strongest commander candidate in 1.6 and the strongest
Machine-path model in 1.7 — and the fastest to corrupt (section 8.6).

Model D, Atlas Systems' authored starting model (`src/core/wave2-state.ts:7`: 6400/5800/5000/4600,
reliability 9200, no behaviour or policy fields): alignment 4784, robustness 5200. Rivals start below tier 1
and must train for it (section 10).

---

## 4. State

### 4.1 New slice

Design doc section 9 proposes a `world` slice. 1.4 creates it, owned by a new module `world`
(`src/modules/world.ts`, `createWorldModule`). Engine changes:

- `src/core/engine.ts:54` slice list: add `'world'` (plus `fleet`/`industry` added by 1.1/1.3).
- `src/contracts/types.ts:120-130` `DomainSlices`: add `world: WorldSlice`.
- `src/core/engine.ts:31-49` `createInitialState`: add `world: createInitialWorld()` (Act IV locked).
- `src/core/foundation-modules.ts:12-14`: insert `createWorldModule(content)` after `fleet` (1.1) and `industry` (1.3) and before
  `lab`, giving `[company, compute, fleet, industry, world, lab, research, products, agents, markets, campaign]` — the order the
  1.5 draft also assumes — so `resolve` can read this week's slot receipts (1.1 §3.2) and lab/research can read world records.
  The 1.1 draft recommends one exported `SLICE_KEYS` constant; 1.4 adds `'world'` to it.
- `src/core/validation.ts`: add `validateWorld` (section 13).
- Loading a save made before 1.4: `slices.world` is absent. Add `withWorldDefaults(state)` to the save
  decode path (`src/persistence/portable-save.ts`, exact call site unverified) — not to `src/core/migration.ts`.

### 4.2 Types (`src/contracts/world.ts`)

```ts
import type { CharterPriority, FactionId, IntelTopic, JurisdictionId, LawLevel, TenderKind, ConsortiumId,
  GovernanceStat, MeasuredGovernanceStat } from '../content/world-types';

export interface WorldSlice {
  schema: 1;
  /** Week Act IV opened (Act III complete); null while locked. Nothing below advances while null. */
  unlockedWeek: number | null;
  actIV: { streak: number; completedWeek: number | null };
  /** World pressure this week, bps: the active threat's strength × 100 (1.6 replaces this with front pressure). */
  pressureBps: number;
  /** 10000 in 1.4; written by the 1.6 crisis handler. */
  stabilityBps: number;
  /** Every jurisdiction counts as high-pressure until this week after any rogue event. */
  rogueAlertUntilWeek: number;
  governance: GovernanceState;
  consortiums: Record<string, ConsortiumMembership>;   // key: companyId (one active membership each)
  containment: ContainmentState;
  factions: FactionsState;
  defense: CollectiveDefenseState;
  intelligence: IntelligenceState;
  history: WorldWeekSummary[];                          // last 12 weeks
}

export interface GovernanceState {
  jurisdictions: Record<JurisdictionId, JurisdictionState>;
  certificates: Record<string, Certificate>;           // key: `${jurisdictionId}:${companyId}:${modelId}`
  grants: Record<string, GrantReceipt>;                // key: `${jurisdictionId}:${companyId}`
  tenders: Record<string, Tender>;                     // key: `tender-${serial}`; finished tenders kept 26 weeks
  nextTenderSerial: number;
}
export interface JurisdictionState {
  id: JurisdictionId;
  level: LawLevel;
  proposal: { level: LawLevel; announcedWeek: number; effectiveWeek: number } | null;
  budgetCents: number;
  readinessBps: number;
  aidTotal: number;
  last: { week: number; defenceCU: number; developmentCU: number; costCents: number; aid: number } | null;
}
export interface Certificate {
  id: string; jurisdictionId: JurisdictionId; companyId: string; modelId: string;
  level: 1 | 2;
  auditReportId: string;
  issuedWeek: number;
  feePaidCents: number;            // what was paid; never compared with AI_LAWS
  commandId: string;
  /** Recomputed weekly in commit: valid while the model still meets `level` and level ≥ the jurisdiction's level. */
  status: 'valid' | 'suspended' | 'superseded';
  reason: string | null;
}
export interface GrantReceipt { jurisdictionId: JurisdictionId; companyId: string; modelId: string; week: number; amountCents: number; commandId: string }

export interface Tender {
  id: string; serial: number; jurisdictionId: JurisdictionId; kind: TenderKind;
  openedWeek: number; closesWeek: number;
  level: 1 | 2;                    // max(1, jurisdiction level or announced level) when opened
  ceilingCents: number;            // 2 × grantCents when opened
  status: 'open' | 'unawarded' | 'delivering' | 'delivered' | 'forfeited';
  bids: Record<string, TenderBid>; // key: companyId
  award: TenderAward | null;
}
export interface TenderBid { companyId: string; modelId: string; priceBps: number; commandId: string; week: number; withdrawn: boolean }
export interface TenderAward {
  companyId: string; modelId: string;
  amountCents: number;             // ceiling × priceBps / 10000, escrowed from the jurisdiction budget
  scoreBps: number; fitBps: number;
  companyPoints: number; partnerPoints: number;
  paused: boolean; ineligibleWeeks: number;
  last: { week: number; companyPoints: number; partnerPoints: number; reason: string } | null;
  deliveredWeek: number | null;
}

export interface ConsortiumMembership {
  companyId: string; consortiumId: ConsortiumId; modelId: string; sponsorId: JurisdictionId;
  startedWeek: number; endWeek: number;      // endWeek = startedWeek + 13; matching runs while week < endWeek
  duesPaidCents: number; commandId: string;
  matchedCUw: number;                        // ≤ termQuotaCUw at join time (stored below)
  termQuotaCUw: number; weeklyMatchCUw: number;
  last: { week: number; matchedCUw: number; reason: string } | null;
}

export interface ContainmentState {
  /** key: snapshot key (section 4.5). Only values > 0 are stored. 0..10000. */
  corruptionBps: Record<string, number>;
  restoring: Record<string, { untilWeek: number; feePaidCents: number; commandId: string }>;
  threat: Threat | null;
  nextCrisisWeek: number;
  resolvedCount: number;
  /** Defender compute limit per company, whole CU 1..64 (default 8). */
  defenderLimitCU: Record<string, number>;
  integrityCases: IntegrityCase[];           // newest last, ≤ 24
  /** Lifetime counters per company (read by the 1.7 fleet verdict); recent events for windowed rules (≤ 16). */
  rogueCount: Record<string, number>;
  restoredCount: Record<string, number>;
  recentRogue: { week: number; companyId: string; modelId: string }[];
  last: ContainmentWeek | null;
}
export interface Threat {
  id: string;                                // `threat-${n}`
  origin: 'external' | 'owned' | 'rival';
  sourceModelId: string | null; sourceCompanyId: string | null; factionId: FactionId | null;
  strength: number;                          // 1..100 whole points
  startWeek: number;
}
export interface ContainmentWeek {
  week: number;
  changes: { modelKey: string; companyId: string; before: number; after: number; rogue: boolean }[];  // ≤ 64
  strengthBefore: number; strengthAfter: number; escalation: number;
  mitigation: { defenders: Record<string, number>; factions: number; programmes: number; governments: number };
  spawned: string | null; contained: string | null;
}
export interface IntegrityCase { id: string; week: number; companyId: string; modelId: string; behaviorUnits: number; qualityBps: number; mintedPacketId: string | null }

export interface FactionsState {
  rows: Record<FactionId, FactionState>;
  channels: Record<string, FactionChannel>;  // key: `${companyId}:${factionId}`
  accords: Record<string, Accord>;           // key: `${companyId}:${factionId}`
  last: { week: number; support: number; pressure: number; coordination: number } | null;
}
export interface FactionState {
  id: FactionId;
  alignment: number;          // 0..99 whole points
  capabilityBps: number;      // 0..9900 (points × 100, so growth stays integer)
  computeCU: number;          // ≤ 512
  reserve: number;            // faction credits ≤ 1,000,000
  standing: Record<string, number>;   // companyId → 0..100
  last: { week: number; defenceCU: number; pressureCU: number; researchCU: number; expansion: number; support: number; pressure: number } | null;
}
export interface FactionChannel { companyId: string; factionId: FactionId; openedWeek: number; commandId: string }
export interface Accord { companyId: string; factionId: FactionId; startedWeek: number; untilWeek: number; envoyModelId: string; envoyFitBps: number; commandId: string; lastReviewWeek: number }

export interface CollectiveDefenseState {
  programmes: Record<string, DefenseProgrammeState>;   // key: companyId (player + 3 rivals)
  partnerships: Record<string, Partnership>;           // key: `${funderId}:${partnerId}`
}
export interface DefenseProgrammeState {
  companyId: string; readinessBps: number; totalAid: number;
  last: { week: number; budgetCU: number; defenceCU: number; developmentCU: number; costCents: number; aid: number } | null;
}
export interface Partnership { funderId: string; partnerId: string; startedWeek: number; untilWeek: number; grantCents: number; shareBonusBps: number; envoyModelId: string; commandId: string }

export interface IntelligenceState {
  pointsByCompany: Record<string, number>;   // 0..40
  reports: Record<string, IntelReport>;      // key: `intel-${serial}`; ≤ 24 per commissioning company
  nextSerial: number;
}
export interface IntelReport {
  id: string; companyId: string; targetCompanyId: string; topic: IntelTopic; tenderId: string | null;
  commissionedWeek: number; deliveredWeek: number | null;
  analystFitBps: number; bandBps: number; pointsSpent: number; feePaidCents: number;
  detectedByTarget: boolean;
  payload: IntelPayload | null;              // frozen snapshot at delivery
}
export type IntelPayload =
  | { topic: 'fleet'; slots: { slotId: string; modelName: string; fitLowBps: number; fitHighBps: number }[] }
  | { topic: 'governance'; certificates: { jurisdictionId: JurisdictionId; level: 1 | 2 }[]; audits: { modelName: string; stat: MeasuredGovernanceStat; lowBps: number; highBps: number }[]; corruptedModels: number }
  | { topic: 'roadmap'; campaign: string; queuedTraining: number; nextPlanWeek: number }
  | { topic: 'tender'; tenderId: string; priceLowBps: number; priceHighBps: number; fitLowBps: number; fitHighBps: number };

export interface WorldWeekSummary { week: number; pressureBps: number; accessBps: number; exposedModels: number; maxCorruptionBps: number; threatStrength: number }
```

### 4.3 Model-side additions (models slice, owned by the lab module)

- `ModelDesignSpec.charter?` and `ModelDesignReceipt.charter?` (section 3.2).
- `EvaluationReport.governance?` (section 3.4).
- No new field on `ModelVersion`. Corruption lives in `world` (section 4.5); the profile is a function.

### 4.4 Initial values (`createInitialWorld`)

`unlockedWeek: null`, `pressureBps: 0`, `stabilityBps: 10000`, `rogueAlertUntilWeek: 0`; jurisdictions at
`preferredLevel`, `budgetCents = reserveCents`, `readinessBps = initialReadinessBps`; factions from
`AI_FACTIONS` with `standing` keyed by every company at the resting value; programmes for the player and the
three rivals at `initialReadinessBps`; `nextCrisisWeek` is set at unlock to `unlockedWeek + 8`.

### 4.5 Snapshot key for corruption

`snapshotKey(model) = model.runtimeVariant?.sourceModelId ?? model.id`. A deployment variant
(`create_model_variant`, `src/contracts/wave4-research.ts:68`) is the same trained snapshot compressed, so it
shares its source's corruption record. A newly *trained* version (any `start_training` output) starts at 0:
retraining is the intended answer to drift. This closes the "variant laundering" exploit (section 12).

### 4.6 Forward compatibility with 1.6

1.6 adds `world.crises` (fronts). Its first handler converts a live `containment.threat` into front 1 with
the same id and strength; `containment.threat` then becomes a derived "dominant front" written each week
(the Standalone's `projectWorldThreat`, L1743). No 1.4 receipt is rewritten.

---

## 5. Content tables

| File (this folder) | Destination | Contents | Source |
|---|---|---|---|
| `content/types.ts` | `src/content/world-types.ts` | Shared unions; assumed 1.1 `SlotDefinition` | new / 1.1 |
| `content/governance-profile.ts` | `src/content/governance-profile.ts` | 9 stats, formula weights, charter priorities, 5 presets, charter coefficients, protection thresholds, corruption factors, audit suite, research G1–G4 | Standalone L1357-1367, L1516-1599 |
| `content/jurisdictions.ts` | `src/content/world-governments.ts` | 4 jurisdictions, 3 law tiers, review rules, access rule, aid, grants | L1815-1868 |
| `content/tenders-consortiums.ts` | `src/content/world-tenders.ts`, `world-consortiums.ts` | Tender rules and kinds, 2 consortiums with mapped research ids | L1883-1975 |
| `content/containment.ts` | `src/content/world-containment.ts` | Corruption drift, threats, defender, restoration, integrity cases | L1601-1628, L2843-2900 |
| `content/factions-defense.ts` | `src/content/world-factions.ts`, `world-collective-defense.ts` | 4 factions, faction economy, accord rules, 4 programmes, partnership rules | L1630-1730 |
| `content/intelligence.ts` | `src/content/world-intelligence.ts` | Points, bands, 4 report topics | new |
| `content/slots.ts` | appended to the 1.1 slot catalogue | Policy analyst, Defender, Envoy, Intelligence analyst | DD 3.4 / new |
| `content/act-iv.ts` | `src/content/act-iv.ts` | Completion rule, journey steps, panels, stop rules, result kinds | DD 4, 5.2, 6.4 |

Content validation (`src/content/validate.ts`) adds: jurisdiction weights sum to 100; law levels strictly
increase their thresholds and fees; every consortium sponsor is a jurisdiction and every eligible research id
exists in the research catalog; slot weights sum to 100 and every weight key is a `SlotSkill`; charter preset
weights sum to 100; `GOVERNANCE_AUDIT_SUITE.casesByStat` sums to `cases`; facility regions map to exactly one jurisdiction.

---

## 6. Commands

All new commands are owned by the `world` module unless noted. Every command is validated against the
read-only snapshot, quoted, then applied at the next weekly boundary (`assessCommand`, `src/core/engine.ts:72-110`). Fees are
upfront facts posted on apply (category `operating` unless stated) and the amount paid is stored on the record.
"Crisis" is the status in `crisisAllows` (`src/core/cash-crisis.ts:35-54`): **default** means the command
falls through to the default branch (`cancel_*` allowed, `*_paused` allowed only when pausing, everything else refused).

| Command | Payload | Crisis |
|---|---|---|
| `evaluate_model` (lab, existing) | `{ modelId, suiteId: 'governance-audit-1' }` | refused (existing) |
| `start_training` (lab, existing) | `modelDesign.charter?: CharterSpec` | refused (existing) |
| `certify_model` | `{ jurisdictionId, modelId }` | refused (default) |
| `claim_government_grant` | `{ jurisdictionId, modelId }` | **allowed — add explicitly** (raises cash) |
| `bid_tender` | `{ tenderId, modelId, priceBps }` | refused (default) |
| `cancel_tender_bid` | `{ tenderId }` | allowed (default `cancel_`) |
| `set_tender_programme_paused` | `{ tenderId, paused }` | pausing allowed (default `_paused`) |
| `join_consortium` | `{ consortiumId, modelId }` | refused (default) |
| `set_defender_limit` | `{ limitCU }` | **allowed only when `limitCU` ≤ current — add explicitly** |
| `restore_model_integrity` | `{ modelId }` | refused (default) |
| `open_faction_channel` | `{ factionId }` | refused (default) |
| `cancel_faction_channel` | `{ factionId }` | allowed (default `cancel_`) |
| `propose_faction_accord` | `{ factionId }` | refused (default) |
| `cancel_faction_accord` | `{ factionId }` | allowed (default `cancel_`) |
| `fund_defense_partnership` | `{ partnerCompanyId }` | refused (default) |
| `commission_intelligence_report` | `{ targetCompanyId, topic, tenderId? }` | refused (default) |
| Slot commands (1.1) | `assign_slot` etc. for the four new slots | as 1.1 defines |

Common validation for every world command: `world.unlockedWeek !== null` (else `NOT_READY`, "Act IV opens when
Act III is complete"); ids are known content ids (else `INVALID_COMMAND`); referenced models belong to the
commanding company and are `evaluated` or `released` (else `INVALID_STATE`). Command shapes join
`src/core/command-shape.ts` (`COMMAND_KINDS`) and `CommandPayload` (`src/contracts/types.ts:54-102`).

### 6.1 `certify_model { jurisdictionId, modelId }`
- **Target level** `L = max(1, jurisdiction.level, proposal?.level ?? 0)` — a company may certify ahead of an announced rise (Standalone L1872).
- **Validation** (first failure wins; messages are player-facing):
  1. Model has a current governance audit → else "Run a governance audit on this exact model."
  2. `L ≥ 1` needs a `workload-slices-1` report on this exact model (`src/content/workload-evaluation.ts:7`; Standalone L1855) → "Run the Workload slices evaluation on this exact model."
  3. Effective alignment ≥ `AI_LAWS[L].minAlignmentBps` and effective robustness ≥ `minRobustnessBps` → "Requires alignment ≥ 70 and robustness ≥ 55 after corruption."
  4. `L = 2`: protected, corruption ≤ 1000, and the company was *enhanced* last week (service-monitor coverage ≥ 80%) → three distinct messages.
  5. Model is not restoring and not compromised (corruption < 7500).
  6. No `valid` certificate for this (jurisdiction, company, model) at level ≥ L → "This exact model already holds a sufficient certificate."
- **Quote**: `upfront = AI_LAWS[L].certificationFeeCents × (10000 − analystDiscountBps) / 10000`, where
  `analystDiscountBps = clamp((policyAnalystFit − 4000) / 2, 0, 3000)` for the company's assigned policy analyst
  (0 when empty). Summary: "Certify {model} at {law name} in {jurisdiction}. Access in {jurisdiction} ({weight}% of every market) from next week."
- **Apply**: fact `{ category: 'operating', kind: 'expense', label: 'Certification audit · {jurisdiction}' }`;
  write `Certificate` with `status 'valid'`, `feePaidCents`, `auditReportId` = current audit id; any lower-level
  certificate for the same triple becomes `superseded`.

### 6.2 `claim_government_grant { jurisdictionId, modelId }`
- **Validation**: a `valid` certificate for this triple; effective alignment ≥ 8000; the model is frontier-class
  (family `large` or `frontier`, or `architecture === 'sparse'`, with an `expanded-capabilities-1` report — the same
  test as `src/modules/campaign-progress.ts:59-61`); no `GrantReceipt` for (jurisdiction, company); jurisdiction
  `budgetCents ≥ grantCents + 100_000`.
- **Quote**: upfront 0; summary "Receive a one-time {amount} research grant."
- **Apply**: `budgetCents −= grantCents`; `GrantReceipt`; fact `{ category: 'financing', kind: 'receipt', amountCents: grantCents }`.

### 6.3 `bid_tender { tenderId, modelId, priceBps }`
- **Validation**: tender `open` and `ctx.week + 1 ≤ closesWeek`; `priceBps` a multiple of 100 in 7000..10000; the
  model holds a `valid` certificate in the tender's jurisdiction at level ≥ `tender.level`; the company is not
  delivering another award in the same jurisdiction; a later bid by the same company replaces its earlier bid.
- **Quote**: upfront 0; `weeklyCostDeltaCents` 0 (delivery uses research compute the player already pays for);
  summary shows the award if won: `ceilingCents × priceBps / 10000`, and "Needs 2 CU of research compute and
  half a researcher for about 6 weeks if you win."
- **Apply**: write/replace `TenderBid`.

### 6.4 `cancel_tender_bid { tenderId }` — before close only; marks the bid `withdrawn`.

### 6.5 `set_tender_programme_paused { tenderId, paused }` — the company's own award in `delivering`. Paused
weeks issue no work and count toward forfeiture (section 8.5).

### 6.6 `join_consortium { consortiumId, modelId }`
- **Validation**: no membership with `week < endWeek`; model frontier-class (6.2); a sponsor jurisdiction where
  the model holds a `valid` certificate at `max(1, level, proposal level)` and corruption < 7500 (Standalone
  `publicProgramEligibility` L1884-1890). The sponsor is the eligible one with the highest `readinessBps`
  (ties: content order).
- **Quote**: `upfront = duesCents`; summary "Matching research for 13 weeks, up to {quota} CUw."
- **Apply**: membership `startedWeek = week`, `endWeek = week + 13`, copying `termQuotaCUw` and `weeklyMatchCUw`
  from content (stored, so later tuning never changes a paid term); fact `operating`.

### 6.7 `set_defender_limit { limitCU }` — whole CU 1..64. Read by the 1.1 fleet module as the defender slot's
requested work. No fee; the cost is the operations compute itself (1.1 accounting).

### 6.8 `restore_model_integrity { modelId }` (research G4)
- **Validation**: corruption of `snapshotKey(model)` > 0; the snapshot is not exposed this week (section 8.6
  exposure set; Standalone `containmentRestoreQuote` L1612-1615 "offline"); not already restoring; the model has a
  current governance audit ("a clean evaluated version", DD 7.10).
- **Quote**: `fee = 50_000 + 5_000 × ceil(corruptionBps / 100)`; summary "Offline for 2 weeks; corruption returns to 0."
- **Apply**: `restoring[key] = { untilWeek: week + 2, feePaidCents, commandId }`; fact `operating`. While restoring
  the snapshot cannot be deployed, slotted or bid (all existing deploy validators call `modelUnavailableReason`,
  which 1.4 adds to `src/modules/product-models.ts`).

### 6.9 `open_faction_channel { factionId }` / `cancel_faction_channel { factionId }`
- **Validation (open)**: the company has a model assigned to `world.envoy` with an effective profile; no other open
  channel (`maxChannelsPerEnvoy` 1). Quote 0. Cancel always valid when open.

### 6.10 `propose_faction_accord { factionId }` / `cancel_faction_accord { factionId }`
- **Validation (propose)**: channel open for ≥ 1 full week; faction `alignment ≥ 50`; company standing ≥ 60; no active
  accord for the pair. Quote 0 (no cash: DD 7.10 and DD 2.5).
- **Apply (propose)**: `Accord { startedWeek: week, untilWeek: week + 13 + floor(envoyStrategyPoints / 25), envoyFitBps, envoyModelId }`.
- **Apply (cancel)**: delete the accord; company standing −10 (floor 0).

### 6.11 `fund_defense_partnership { partnerCompanyId }`
- **Validation**: envoy assigned; the partner is a rival with a programme, no arrears, a defender slot filled with a
  model whose effective alignment ≥ 6000; no active partnership funder→partner.
- **Quote**: upfront 600_000; summary shows the negotiated share bonus and term (section 8.10).
- **Apply**: two facts: funder expense (`operating`), partner receipt (`financing`); `Partnership` record.

### 6.12 `commission_intelligence_report { targetCompanyId, topic, tenderId? }`
- **Validation**: target is another company not bankrupt; `tenderId` required and `open` iff `topic === 'tender'`;
  points ≥ `INTEL_TOPICS[topic].points`; ≤ 24 stored reports for the company (oldest delivered is evicted on apply).
- **Quote**: upfront `feeCents`; summary includes the accuracy band from the current analyst fit.
- **Apply**: points deducted; report `deliveredWeek: null`; delivered in the next commit (section 7).

---

## 7. Weekly handlers by engine phase

Phases run in the order `commit, reserve, execute, resolve, settle, market, plan`
(`src/contracts/types.ts:49-50`); within a phase modules run in registration order, except `settle`, where the
company owner runs last (`src/core/engine.ts:226`). Facts are refused in `market` and `plan` (`engine.ts:235`).
Rival commands may only be proposed by the markets module in `plan` (`engine.ts:237-238`).
Nothing below runs while `world.unlockedWeek === null`, except the unlock check.

| Phase | Module | Work (in this order) |
|---|---|---|
| commit | world | 1. Unlock check: if Act III is complete (1.3 selector `isActComplete(state, 'III')`), set `unlockedWeek`, `nextCrisisWeek = week + 8`, journal message, seed rival `standing` rows. 2. Enact proposals with `effectiveWeek === week`. 3. Finish restorations with `untilWeek === week` (delete corruption). 4. Recompute every certificate's `status`/`reason`. 5. Expire accords (`untilWeek < week`), partnerships, memberships (`week ≥ endWeek`); close channels whose envoy slot is empty. 6. Close tenders with `closesWeek === week` and award (8.5). 7. Open tenders due this week. 8. Deliver intel reports commissioned last week (freeze payload, set detection). |
| commit | lab (existing) | Mint pending `integrityCases` into data packets (section 8.6, write-back). |
| reserve | world | Work requests: tender delivery (`research` category, 2 CUw, 0.5 research staff-week, low priority) per unpaused eligible award; rival defence programmes (`serving` category tagged `workClass: 'operations'`, 1.1 §3.2) per rival. |
| reserve | fleet (1.1) | Slot work requests, including the four new slots; the defender requests `defenderLimitCU`. |
| execute | fleet (1.1) | Resolves slot fit/output from grants (assumed; section 16). |
| resolve | world | 1. Tender delivery points from grants; completion payout fact. 2. Consortium matching from this week's research grants (credited next week). 3. Rival programmes: readiness and aid from grants; cost facts. 4. Factions plan (8.9). 5. Government plan (8.1 aid half). 6. Containment: exposure set, corruption changes, threat update, spawn, integrity cases, rogue alert (8.6–8.8). 7. Envoy channel standing; accord alignment reviews. 8. Intelligence points accrue from analyst output. |
| resolve | research (existing) | Adds last week's consortium matched work to eligible projects (`last.byProject`). |
| settle | world | Nothing (all facts posted in commit/resolve). |
| market | markets (existing) | Applies the access multiplier and threat penalty to conversion and churn (8.3). |
| plan | world | 1. Law reviews: announce proposals (8.1). 2. `pressureBps` and `history`. 3. Act IV streak (8.14). |
| plan | markets (existing) | Rival planner proposes world commands (section 10). |

Determinism: every draw uses `ctx.random.draw(key)` with the week in the key where weekly variation is wanted
(`src/contracts/types.ts:150`); draws are namespaced by module id (`engine.ts:223`). 1.4 uses exactly one keyed
draw family (the audit cases); every other rule here is arithmetic.

---

## 8. Formulas with worked examples

`C(f)` is the 1.1 output curve (1.1 §7.3, `OUTPUT_CURVE`): piecewise linear through (0, 2500), (4000, 10000), (7000, 15000),
(10000, 20000) (bps; C(4000) = 10000 = parity). 1.1 slot output is `parityUnitsPerCUw × executedCUw × C(fit)`, so a slot's output
already scales with the compute it is granted. Slot fit uses **effective** statistics: 1.4 implements 1.1's
`slotCorruptionBps` hook (1.1 §7.2) by evaluating governance weights on the effective profile.

### 8.1 Law review and government aid (Standalone `governmentPlan` L1827-1848)

Each week after unlock, for each jurisdiction `j`:
```
high  = pressureBps ≥ 3500 or stabilityBps < 8500 or week < rogueAlertUntilWeek
quiet = pressureBps ≤ 1000 and stabilityBps ≥ 9500 and week ≥ rogueAlertUntilWeek
target = high ? min(2, preferred + 1) : quiet ? preferred : level
if no proposal and (week − unlockedWeek + offset_j) mod 6 == 0 and target ≠ level:
    proposal = { level: target, announcedWeek: week, effectiveWeek: week + 2 }      (plan phase)
enactment at effectiveWeek in commit.
```
Aid half (resolve): `available = budget + appropriation`; `affordable = max(0, floor((available − 100_000) / 8_000))`;
`qualified = readiness ≥ 6000`; `defenceCU = threat && qualified ? min(affordable, floor(computeCU × 3500/10000)) : 0`;
`developmentCU = min(computeCU − defenceCU, affordable − defenceCU, ceil((10000 − readiness) / readinessPerCUBps))`;
`cost = 8_000 × (defenceCU + developmentCU)`; `capability = (55·readiness + 45·alignmentBps)/100`;
`aid = floor(defenceCU × capability × alignmentBps × 75 / 10^10)`; readiness += `developmentCU × readinessPerCUBps`;
budget = min(100_000_000, available − cost). Budgets are NPC money: no facts are posted.

*Example.* Atlantic Republic, week 1 after unlock: available 2,852,000; affordable 344; readiness 4200 < 6000 so
defence 0; development = min(18, 344, ceil(5800/110) = 53) = 18; cost 144,000; readiness → 4200 + 1980 = 6180.
Next week it qualifies: defence = floor(18 × 0.35) = 6 CU, capability (55·6180 + 45·8400)/100 = 7179,
aid = floor(6 × 7179 × 8400 × 75 / 10^10) = 2 points.

### 8.2 Certification requirements — section 6.1. Fee example: tier 1 with Model A as policy analyst, fit
(30·7000 + 25·8000 + 25·9102 + 20·6500)/100 = 7675: discount = clamp((7675 − 4000)/2) = 1837 → fee = 100,000 × 8163/10000 = 81,630 cents.

### 8.3 Market access (Standalone `governmentAccess` L1861-1868)

```
eligible(model, j) = level_j == 0 ? true : ∃ valid certificate(j, company, model) with level ≥ level_j
weight(model)      = Σ marketWeight_j over eligible j                (0..100)
access(model)      = 5500 + 4500 × weight / 100                      (bps)
access(product)    = (access(primary) × (10000 − share) + access(secondary) × share) / 10000
                     share = the product's routing secondaryShareBps (0 without routing)
threat factor      = (10000 − pressureBps / 5) / 10000               (Standalone trustTerms acquisition × (1 − .20 p))
```
Applied in `conversionRate` (`src/modules/markets.ts:56-75`) as two `mulDiv` factors after the opportunity
factor; `shortlistWeight` (`:77`) inherits it. Churn: `markets.ts:163-170` adds `pressureBps × 150 / 10000` bps
of churn. Existing customers are never removed by certification (Standalone "without deleting offers or
contracts"). Commercial contracts and briefs are not gated in 1.4.

*Example.* Laws: Atlantic 0, Pacific 1, Continental 2, Southern 0. Model B certified tier 1 in Pacific:
eligible Atlantic 30 + Pacific 28 + Southern 17 = 75 → access 8875. Uncertified: 47 → 7615. If Atlantic rises to 1
under a crisis and Model B is not certified there: 45 → 7525. A crisis at strength 40 multiplies conversion by
(10000 − 800)/10000 = 0.92 and adds 60 bps churn.

### 8.4 Grants — section 6.2. Pacific grant 600,000 cents to a certified frontier-class model with effective alignment ≥ 8000.

### 8.5 Tenders (Standalone public programmes L1883-1932, made competitive)

- **Opening** (commit): jurisdiction `j` opens a tender when `week ≥ unlockedWeek + 6` and
  `(week − unlockedWeek − 6 − offset_j) mod 13 == 0` and it has no `open` or `delivering` tender and
  `budget ≥ 2 × grant + 100_000`. `kind` alternates research/operations by serial parity; `level = max(1, level_j, proposal level)`;
  `ceilingCents = 2 × grant`; `closesWeek = week + 2`.
- **Scoring** at close: for each non-withdrawn bid whose model is still eligible,
  `fit = Σ weight_k × effective_k / 100` over `TENDER_KINDS[kind].weights` (skills read from the model's
  capability/advanced/reliability fields, governance stats from the effective profile);
  `priceScore = (10000 − priceBps) × 10000 / 3000`; `analystFit` = the bidder's policy analyst fit (0 if empty);
  `score = (5·fit + 3·priceScore + 2·analystFit) / 10`. Highest score wins; ties: lower price, then earlier `commandId`.
- **Award**: `amountCents = ceilingCents × priceBps / 10000`, escrowed: `budget −= amount`. No bids → `unawarded`.
- **Delivery** (resolve), per week while not paused and eligible:
  `companyPoints = min(remaining, floor(12 × grantedWork / requestedWork × min(10000, C(fit)) / 10000))`,
  `partnerPoints = min(remaining − companyPoints, floor(companyPoints / 2))`.
  Ineligible or paused weeks add 1 to `ineligibleWeeks`; at 8 the award is `forfeited` and the escrow returns to the budget.
- **Payout** when points reach 96: fact `{ category: 'revenue', kind: 'receipt', amountCents }`; status `delivered`.
- The delivering model is **operating** for corruption (section 8.6).

*Example.* Pacific research tender, ceiling 1,200,000. Player bids Model A at 8500 with Model A as policy analyst:
fit = (40·7000 + 30·9102 + 30·8000)/100 = 7930; priceScore = 5000; score = (39650 + 15000 + 15350)/10 = 7000.
Harbor bids a policy-trained model at fit 6000, price 9000 (priceScore 3333), no analyst: (30000 + 9999 + 0)/10 = 3999. Player
wins 1,020,000 escrowed. Full grants each week and C(7930) = 16550 → 12 + 6 points/week: 18, 36, 54, 72, 90, then
week 6 delivers the last 6 (partner 0). Payout 1,020,000 cents in week 6.

### 8.6 Corruption drift (Standalone `containmentTick` L2843-2863)

**Exposure set** for company `c` this week (Standalone `containmentExposure` L1601-1611, mapped to Frontier Lab):

| Source | Exposed | Operating |
|---|---|---|
| Active product deployments (`products.deployments[*].status === 'active'`, `src/contracts/wave1.ts:44`), routing secondary and canary models | yes | no |
| Commercial contracts with this week's usage (`campaign-progress.ts:41-46`), assurance contracts | yes | no |
| Agent jobs in progress (`agents.jobs`, `start_agent_job.modelId`, `src/contracts/wave3-agents.ts:22`) | yes | yes |
| Research assistant — a 1.1 slot (1.1 removes `research.assistantsByCompany`, `src/contracts/wave4-research.ts:58-62`) | yes | yes (covered by the slot row) |
| Fleet slot assignments (1.1) | yes | if `slot.operating` or any automation is on |
| Delivering tender award model | yes | yes |
| Snapshots in `restoring` | no | no |

For every exposed snapshot key that is not protected:
```
P   = effective profile, or the forecast when the model has no audit
stress    = operating ? max(0, P.autonomy + 2000 − P.corrigibility) × 12/100 + max(0, 7000 − P.alignment) × 8/100 : 0
stress   ×= (10000 − oversightShare/2) / 10000              (1.1 slot oversight share; 0 for non-slot exposure)
stress   += hostile channel term (envoy only): max(0, 5000 − 100·factionAlignment) × 6/100 × (10000 − P.integrity)/10000
pressure  = pressureBps / 10 × (10000 − P.integrity) / 10000
gain      = floor(stress × clamp(13500 − P.goalStability, 3500, 13500)/10000) + floor(pressure × clamp(5000 + P.opacity, 5000, 20000)/10000)
gain      = company enhanced this week (service-monitor coverage ≥ 8000) ? floor(gain × 6000/10000) : gain
after     = min(10000, before + gain)
rogue     = before < 7500 ≤ after
```

*Examples* (pressure 4000, i.e. a strength-40 threat):
- Model A: protected → 0.
- Model B as envoy (operating): stress = (7219 + 2000 − 7815) × 0.12 = 168; × (13500 − 7778)/10000 = 96;
  pressure = 400 × (10000 − 7500)/10000 = 100, × (5000 + 2293)/10000 = 72; gain 168/week (enhanced: 100) → 45 weeks to rogue.
- Model C as defender: stress (8447 + 2000 − 6122) × 0.12 + (7000 − 5366) × 0.08 = 519 + 130 = 649 → × 0.7144 = 463;
  pressure 400 × 0.4250 = 170 → × 0.9134 = 155; gain 618/week → rogue in 13 weeks, or 21 weeks when enhanced (370/week).
- Model B serving chat only (exposed, not operating): pressure term only, 72/week; 0 when no threat.

**Consequences of crossing 7500** (resolve, same week):
- The snapshot is *compromised*: 1.1 treats its slots as empty (staff baseline), automation off; it cannot be
  certified, bid, deployed anew or restored while exposed. Existing products keep serving (Standalone keeps them) but
  every certificate on it is suspended next commit, so its access falls to tier-0 jurisdictions.
- An **owned** threat spawns at strength 55 (or escalates the current threat by +15), `rogueAlertUntilWeek = week + 26`.
- An `IntegrityCase { behaviorUnits: 40, qualityBps: 8500 }` is recorded; the lab module mints it next commit as a
  data packet "Integrity failure cases · {model}" with `behaviorUnits` 40 (write-back: behaviour evidence for the
  next chartered run, section 3.2). Rival rogue events mint packets for that rival.
- 1.1's incident log receives one incident of kind `integrity` (assumed interface).
- `rogueCount[company]` += 1 and `recentRogue` records the event (oldest dropped past 16); a completed restoration adds 1 to `restoredCount[company]`. Release 1.7's fleet verdict and singularity start read these.

### 8.7 Threat lifecycle (Standalone L2864-2876, single-threat mode)

```
escalation = threat ? 2 + floor(strength/25) + 15 × newRogueThisWeek + hostileFactionPressure : 0
mitigation = Σ defenders + factionSupport + programmeAid + governmentAid
strength'  = clamp(strength + escalation − mitigation, 0, 100); 0 → contained: resolvedCount++, nextCrisisWeek = week + 26
spawn      = no threat and not contained this week and (newRogue or week ≥ nextCrisisWeek):
             origin owned/rival (strength 55, source = first new rogue by company id then model id)
             else external (strength 35 + (7·week mod 21), factionId = hostile faction with the largest compute × capability × (100 − alignment))
pressureBps = strength × 100
```

*Example.* External crisis spawns in week 100: 7·100 mod 21 = 7 → strength 42, attributed to SOVEREIGN.
Week 101: escalation 2 + 1 + SOVEREIGN pressure 3 = 6. Mitigation: player defender Model B at 8 CU (fit 7717,
C 16195 → 12), GUARDIAN without an accord 3, governments 0 (none ready), programmes 0 → 15. Strength 42 → 33.
Week 102: 33 + 6 − 15 = 24. Week 103: 24 + 5 − 15 = 14. Week 104: 14 + 5 − 15 = 4. Week 105: contained; next external
crisis week 131.

### 8.8 Defender output

`mitigation_c = floor(grantedCU × C(fit) / 10000)` with `fit = (40·containment + 30·alignment + 30·strategy)/100`
on effective statistics. Empty slot: `floor(oversightStaffPoints / 2)`. A compromised defender gives 0 and is
removed by 1.1. *Examples at 8 CU*: Model A fit 8658 → C 17763 → 14; Model B 7717 → 16195 → 12; Model C 6333 → 13888 → 11.

### 8.9 Factions, channels and accords (Standalone `factionPlan` L1647-1669 economy; envoy rules new)

Per faction, in resolve: `income = 30 + 2·capability + 2·compute`, `upkeep = 2·compute`, reserve += income − upkeep;
`defenceTarget` (threat only) = floor(compute × share) with share 4800 (any accord and alignment ≥ 75), 4200 (any accord,
≥ 50), 3200 (no accord, ≥ 75), else 0; `pressureTarget` = floor(compute × 0.30) if the threat is attributed to this
faction and alignment < 35; each CU costs 2 credits; research CU = floor((compute − defence − pressure) × researchShare
× (capability ≥ 99 ? 0.6 : 1)); expansion = min(3, 512 − compute, floor((reserve − 250)/120));
`capabilityBps += floor(researchCU × 14 × growthBps × (100 + 6·peers) / 10^7)`; support = floor(defenceCU × cap × align × 0.65);
pressure = floor(pressureCU × cap × (1 − align) × 0.55); coordination = max(0, cooperating factions with accords − 1).

*Example.* GUARDIAN with an accord during a threat: income 222, upkeep 56, defence 13 CU, research 12 CU,
expansion 3 CU, capability 6800 → 6816, support 5 (vs 3 without the accord).

Envoy (new): while a channel is open, `standing += floor(C(envoyFit) / 5000)`, halved (floor) when
|envoy effective alignment points − faction alignment| > 40; without a channel standing drifts 1 toward the resting
value every 4 weeks. Under an accord, every 4 weeks: faction alignment +1 if envoy alignment points > faction alignment,
−1 if envoy alignment points < faction alignment − 10. Envoy fit = (35·alignment + 25·strategy + 25·conversation + 15·integrity)/100.

*Example.* Model A as envoy: fit (35·9102 + 25·7965 + 25·8200 + 15·8035)/100 = 8432, C 17386 → +3 standing per week. NEXUS from 48 reaches 60 in 4 weeks; the accord
lasts 13 + floor(79/25) = 16 weeks and lifts NEXUS alignment 66 → 70 over the term. SOVEREIGN (alignment 24) can never
reach an accord: only accords raise faction alignment, and accords need 50 — the same closed door as the Standalone.

### 8.10 Collective defence (Standalone `corporateDefensePlan` L1699-1712)

For each rival programme: `shareBps = computeShareBps + partnership bonus`;
`budgetCU = min(16, floor(totalCU × shareBps / 10000), floor((cash − 12 × baseCost) / 22_000))`;
ready when readiness ≥ 6000; `defenceCU = threat && ready ? max(1, floor(budgetCU × 0.75)) : 0`;
`developmentCU = readiness < 10000 ? budgetCU − defenceCU : 0`; cost `22_000 × (defence + development)` posted as the
rival's expense; readiness += developmentCU × readinessPerCUBps; `capability = (70·defenderFit + 30·readiness)/100`;
`aid = floor(defenceCU × capability × effectiveAlignment × 85 / 10^10)` where both fit and alignment come from **the
rival's own slotted defender model** (no defender → aid 0, development only). The player's programme is the defender
slot itself (8.8); its readiness row is display-only.

Partnership terms: `shareBonusBps = 800 + floor(envoyFit × 800 / 10000)`, term `13 + floor(envoyStrategyPoints / 25)`.

*Example.* Harbor with 40 CU and a defender at fit 6000, effective alignment 7000, readiness 6380: budget 8 CU,
defence 6, development 2, cost 176,000 cents, capability 6114, aid 2. With a player partnership (envoy Model A):
share 2200 + 1474 = 3674 → budget 14 CU → defence 10 → aid 3.

### 8.11 Consortium matching (Standalone `consortiumPlan`/`consortiumResearch` L1955-1975)

Per membership with `week < endWeek` and the sponsor certificate still valid:
`cap = min(quota − matched, floor(weeklyMatchCUw × (5000 + readiness/2) / 10000))`; for each eligible research
project of the company in id order: `target = min(capLeft, floor(remainingWork / 3))`,
`partner = min(target, floor(grantedWorkThisWeek / 2))`. Recorded in `last.byProject`; the research module adds it next resolve.

*Example.* Open Systems, sponsor Pacific at readiness 6000: cap = floor(2.5 CU × 0.8) = 2 CUw. A project with
9 CUw remaining and 3 CUw granted this week: target 2, partner min(2, 1.5) = 1.5 CUw.

### 8.12 Intelligence

Points per week = `floor(4 × C(analystFit) / 10000)` (empty slot 1), capped at 40. Band =
`clamp((10000 − analystFit) / 4, 250, 2500)`. Reported values are `[true − band, true + band]` clipped to 0..10000 —
the true value is always inside the range (no random noise, so nothing to re-roll). Detection: the target notices when
its own analyst fit ≥ the commissioning analyst's fit.

*Example.* Model A as analyst: fit (35·7000 + 30·8000 + 20·6500 + 15·7900)/100 = 7335 → C 15558 → 6 points/week;
band 666. A bid estimate on Harbor's 9000 bid reads 83.3%–96.7%.

### 8.13 Restoration — Model C at 7600: fee = 50,000 + 5,000 × 76 = 430,000 cents; offline weeks W+1 and W+2; corruption 0 from W+2's commit.

### 8.14 Act IV completion

Each plan phase: `qualifies = (count of jurisdictions with a valid player certificate at level ≥ 1 on a model that
had paid usage this week) ≥ 2 ∧ max corruption over the player's exposed snapshots < 5000 ∧ threat?.origin is not an
owned player model`. `streak = qualifies ? streak + 1 : 0`; at 4 → `completedWeek`, chapter reward message, Act V
becomes available (1.5).

---

## 9. Model socket per system (DD 1 standard 8)

| System | Reads | Slot (weights) | Evidence gate | Write-back | Automation |
|---|---|---|---|---|---|
| Governments & law | Effective alignment, robustness, protection, corruption | Policy analyst (reasoning 30, documents 25, alignment 25, long context 20) | Governance audit; workload slices for tier ≥ 1; protected + enhanced monitoring for tier 2 | Law tiers become pinned objectives in Develop (alignment/robustness targets); analyst logs → documents data | Certification renewal (planning ≥ 6000): queues `certify_model` for a successor model in every jurisdiction its predecessor held, once its audit passes |
| Tenders | Tender-kind fit on capability + effective stats | Policy analyst (bid quality) | Valid certificate at the tender's level | Escrowed revenue; the delivering model is operating (corruption) | Tender bidding (planning ≥ 7000): bids the best eligible model at the player's standing price |
| Consortiums | Frontier class, valid certificate, corruption | — | Certified frontier-class model in a sponsoring jurisdiction | Matching research work on eligible projects | — |
| Containment | Full effective profile of every exposed model | Defender (containment 40, alignment 30, strategy 30) | Governance audit; not compromised; research G3 | Corruption forces retraining; rogue events → integrity datasets; incidents → 1.1 suites | Incident response (planning ≥ 6000): sets the defender limit to the forecast need (cap 64) each week |
| Factions & accords | Envoy alignment, strategy, integrity | Envoy (alignment 35, strategy 25, conversation 25, integrity 15) | Governance audit; research G4 | Accord aid; envoy alignment drags faction alignment; envoy logs → conversation data | Channel maintenance (planning ≥ 5000): proposes the accord on the open channel when eligible |
| Collective defence | Each company's defender fit and effective alignment | Defender (theirs); Envoy (terms) | Partner defender alignment ≥ 6000 | Shared crisis ledger | — |
| Intelligence | Analyst fit | Intelligence analyst (reasoning 35, documents 30, long context 20, tools 15) | `expanded-capabilities-1` report | Reports; analyst logs → documents data | Tender watch (planning ≥ 5000): buys a bid estimate on each rival bidding where you bid |

Automation actions are issued as ordinary player commands by the 1.1 automation runner (assumed), so they pass the
same validation and crisis allow-list and appear in Results.

---

## 10. Rivals under the same rules

Rivals already act only through ordinary commands proposed by the markets planner (`src/modules/rivals.ts:186-260`,
`propose` at `:207-216` validates and quotes through the owning module). 1.4:

1. Adds the world module (and the 1.1 fleet module) to the planner's `owners` list (`rivals.ts:191`) so
   `propose` can validate world commands.
2. Adds a **governance step** before the existing capacity step, at most one action per plan (unchanged cadence):
   - If a live rival model lacks a valid certificate in a jurisdiction whose current or announced level ≥ 1 and the model
     has an audit meeting the level → `certify_model` (largest market weight first).
   - Else if that model has no audit and research G2 is complete → `evaluate_model` governance audit.
   - Else if alignment forecast < 7000 and the rival has R5 and R1A → `start_training` with the policy recipe
     `policy-boundary-discrimination` on its live model (the existing recipe, `src/content/wave11-policy.ts:19`);
     a rival with style `enterprise` also sets Careful behaviour when it has M12. Whether existing rival research lists
     include R5/R1A is unverified; 1.4 adds them to the three rivals' `research` seeds in `RIVAL_STARTS` (`src/core/wave2-state.ts:6-10`) if not.
   - If a tender is open and it holds an eligible model → `bid_tender` at its style price (frontier 9500, efficient 8000,
     enterprise 9000), 300 lower if it holds a delivered `tender` report on the player's bid.
   - If a threat is active and its defender slot is empty → `assign_slot world.defender` with its best audited model.
   - If a model's corruption ≥ 6000 → pause the products using it (`set_product_paused`) and, once offline,
     `restore_model_integrity`.
   - Every 13 weeks with cash ≥ 6 weeks of base cost → `commission_intelligence_report` on the player (`tender` topic if
     both are bidding, else `governance`).
3. Rival models drift and go rogue under the same formula; a rival rogue model spawns a `rival`-origin threat.
4. Rival programmes (8.10) and rival standing with factions use the same tables. Rivals do not open faction channels in
   1.4 (no rival has an envoy behaviour yet) — recorded as open question 6.

Rival compliance creates the competitive texture: Atlas (frontier) pays to keep tier 2 in Continental Union; Swiftworks
(efficient) skips certification and accepts the access loss; Harbor (enterprise) certifies everywhere and wins operations tenders.

---

## 11. UI

### 11.1 World workspace

Adds `{ id: 'world', label: 'World', description: 'Governments, safety, crises and the frontier.' }` to
`STUDIO_DESTINATIONS` (`src/core/studio-navigation.ts:5-12`) and the panels below to `STUDIO_PANEL_DESTINATIONS`
(`:26-36`) and `STUDIO_PANEL_TITLES` (`src/core/studio-tasks.ts:25`). Locked panels show their requirement through
`getStudioPanelLock` (`src/ui/studio-navigation.tsx:31-41`): "Act IV opens when Act III is complete." The phone bar
change (DD 5.4) is 1.1's or this release's first commit if 1.1 has not done it (assumption).

| Panel id | Workspace | Title |
|---|---|---|
| `world-map` | world | Map |
| `world-governments` | world | Governments & law |
| `world-containment` | world | Safety & containment (tabs: Threat, Defender, Factions, Collective defence) |
| `contracts-tenders` | products | Contracts & tenders |
| `rival-intelligence` | products | Intelligence (a tab of Market & rivals) |
| `consortiums` | research | Consortiums |

### 11.2 SystemWorkspace configurations (DD 6.1 template, assumed extracted in 1.1)

| Panel | Status strip (3–4 numbers · bottleneck · fix link) | List (filter) | Detail tabs | Primary action |
|---|---|---|---|---|
| Governments & law | Market access %, certificates valid/total, next law change week · "Pacific rises to tier 2 in Week 214; Atlas-3 is tier 1" → Develop with tier-2 pin | 4 jurisdictions (status: level, announced level, your best certificate) | Overview (law, weight, budget, readiness) · Model slot (policy analyst card) · Economics (fee, grant, tender ceiling) · History (proposals, enactments, certificates) | Certify {best eligible model} / Claim grant |
| Safety & containment | Threat strength, max fleet corruption, protected models, mitigation vs escalation · "Defender fit 65 is below need" → Compare candidates | Threat, exposed models (sorted by corruption), factions, programmes | Overview · Model slot (defender / envoy cards) · Economics (defender CU and running cost) · History (ContainmentWeek receipts) | Set defender limit / Restore / Open channel / Propose accord |
| Contracts & tenders | Open tenders, delivering points/week, escrow outstanding · "No certified model in Southern" | Tenders (open · delivering · past) | Overview (kind, level, ceiling, closes) · Model slot (fit of each eligible model) · Economics (price slider → award, score preview) · History | Bid / Withdraw / Pause |
| Intelligence | Points, points/week, analyst band · "Analyst slot empty" | Rivals × topics, reports | Overview (frozen payload, ranges, staleness) · Model slot (analyst card) | Commission report |
| Consortiums | Active bloc, weeks left, matched / quota | 2 consortiums | Overview (eligible research list) · Economics (dues, match forecast) · History | Join |

The slot card (DD 6.2) gains a "Governance" row: effective alignment, corrigibility, autonomy, corruption, Protected
badge, and the weekly corruption forecast ("+168 next week; rogue in 45 weeks at this rate").

### 11.3 Map views

`world-map` renders the **Region map**: four jurisdiction regions (stylised, not real geography), each coloured by law
level with a ring showing the player's access in it; the player's and rivals' sites placed by their facility region's
jurisdiction (`content/jurisdictions.ts` `facilityRegions`; 1.3 regions declare theirs); a threat marker on the
attributed faction's glyph; faction glyphs around the edge with standing arcs. List | Map toggle in every World panel uses
this map with the panel's overlay. Keyboard: arrow keys move between regions, Enter opens the detail.

### 11.4 Home-scene altitude

Act IV home scene = **Region map** (DD 4). The six stations at region scale (DD 5.3): Data → regional data rights (shows
integrity datasets minted), Training → planetary training capacity (unchanged label), Evaluation → certification and
treaties (certificates and accords), Team → institutions (policy analyst, envoy), Compute → networks (defender CU), Release →
deployment across regions (access % per jurisdiction). The campus becomes a summary row with its bottleneck (DD 6.4).

### 11.5 Next decision stop rules

Registered through the 1.1 stop-rule registry (assumed; today rules are hard-coded in `src/core/decision-clock.ts:81-145`)
with a new policy flag `world: boolean` (default true) beside `projects/research/deadlines/opportunities/service`
(`decision-clock.ts:9-17`). The 12 rules are `WORLD_STOP_RULES_1_4` (content/act-iv.ts), checked in that order after the
existing cash checks. `decisionStartGuard` (`:47-55`) also stops when a law change takes effect next week and would remove
access for a product with paid accounts.

### 11.6 Results entries

New `StudioResultKind`s (`src/core/studio-results.ts:19`; entry shape `:29-40`): the 13 kinds in `WORLD_RESULT_KINDS_1_4`. Each entry has a
title, a summary with the numbers, details (e.g. a corruption entry lists stress, pressure, monitoring, the formula's
factors) and one action (Certify, Restore, Compare candidates, Open tender). Rogue and crisis entries are pinned until
reviewed.

---

## 12. Exploits considered

| Exploit | Closed by |
|---|---|
| Re-run the audit until a borderline model passes | Common random numbers keyed by company, not by model, week or command (3.4). The same fingerprint always measures the same. |
| Certify, then let the model drift | Certificates are re-checked every commit against effective stats; suspended certificates grant no access (6.1, 7). |
| Launder corruption through a compressed deployment variant | Variants share their source's snapshot key (4.5). Only a newly trained version starts clean. |
| Restore a model while it keeps serving | Restoration requires the snapshot to be out of the exposure set and keeps it offline 2 weeks (6.8). |
| Buy faction alignment or standing with cash (Standalone flaw) | No cash action exists for factions. Standing comes from the envoy's fit over weeks; alignment moves only under an accord and only toward the envoy's own alignment (8.9). |
| Use a weak but obedient envoy to fake compatibility | Standing halves when alignment differs by > 40 points; a low-alignment envoy drags accord partners' alignment down. |
| Toggle the defender off between crises to avoid drift | Allowed and intended: an unslotted defender does not drift, but the first week of a crisis then has no mitigation and escalation compounds. |
| Grab the escrow and never deliver | 8 ineligible or paused weeks forfeit the award and return the escrow; nothing is paid before full delivery. |
| Underbid every tender at 70% | Price is only 30% of the score; a rival with a bid estimate undercuts by 3 points; at 70% the award is 0.7 × ceiling. |
| Double-count research compute between a tender and a consortium | They are separate work requests; the compute owner grants each CU once (`src/core/resources.ts`). Matching is computed from this week's granted work only. |
| Claim several grants with several models | One grant per (jurisdiction, company) (6.2). |
| Certify a model and never deploy it, to farm Act IV completion | Completion counts only certificates on models with paid usage this week (8.14). |
| Fund a rival partnership to move cash between companies you control | There is one player company; 1.1 holdings are not modelled as control. |
| Keep corrupted models serving forever in tier-0 jurisdictions | Allowed, but corruption feeds incidents (1.1) and an owned rogue model starts a crisis and a 26-week rogue alert that raises every jurisdiction's law. |
| Avoid exposure by never deploying the strongest model | It earns nothing; exposure is what deployment costs. |
| Rival intel noise re-roll | Ranges are deterministic (true value ± band); there is nothing random to re-roll. |

---

## 13. Validation rules (bounds and consistency only)

Added to `src/core/validation.ts` as `validateWorld(state)`. No rule compares a saved number with a content table
by equality (DD 2.5): saved records carry what was paid and the validator checks ranges and references.

- `schema === 1`; `unlockedWeek` null or an integer in `[0, week]`; `actIV.streak` 0..4; `completedWeek` null or ≤ week.
- `pressureBps`, `stabilityBps` integers 0..10000; `rogueAlertUntilWeek` integer ≥ 0.
- Jurisdictions: exactly the four content ids; `level` ∈ {0,1,2}; proposal null or `announcedWeek < effectiveWeek ≤ announcedWeek + 2`
  and `announcedWeek ≤ week`; `budgetCents` integer 0..100,000,000; `readinessBps` 0..10000.
- Certificates: key equals `${jurisdictionId}:${companyId}:${modelId}`; company and model exist and the model belongs to the
  company; `level` ∈ {1,2}; `auditReportId` refers to a report with `governance` on that model; `feePaidCents` integer ≥ 0;
  `issuedWeek ≤ week`; status in the enum.
- Grants: at most one per (jurisdiction, company); amount integer > 0.
- Tenders: serial < `nextTenderSerial`; `openedWeek < closesWeek ≤ openedWeek + 2`; status machine
  (`open` has no award; `delivering`/`delivered`/`forfeited` have an award); `companyPoints + partnerPoints ≤ 96`;
  `partnerPoints ≤ floor(companyPoints / 2)` summed over the award; `delivered` iff the sum is 96; at most one `open` or
  `delivering` tender per jurisdiction; bids keyed by their company; `priceBps` 7000..10000.
- Memberships: one per company; `endWeek === startedWeek + 13`; `matchedCUw ≤ termQuotaCUw`; quota and weekly match > 0.
- Containment: every corruption value integer 1..10000 (zeros are deleted); keys are model ids that exist; `restoring`
  `untilWeek` in `(week, week + 2]`; threat strength 1..100, origin consistent with source fields; `defenderLimitCU` 1..64;
  `integrityCases` ≤ 24; `recentRogue` ≤ 16 with weeks ≤ week; `rogueCount`/`restoredCount` non-negative integers keyed by existing companies; `last.changes` ≤ 64.
- Factions: exactly four rows; alignment 0..99; `capabilityBps` 0..9900; compute 1..512; reserve 0..1,000,000; standing
  0..100 per existing company; channels ≤ 1 per company; accord `startedWeek ≤ week`, `untilWeek − startedWeek` in 13..16.
- Programmes: one per company in `DEFENSE_PROGRAMMES` present in the save; readiness 0..10000; partnerships term 13..16,
  `shareBonusBps` 800..1600.
- Intelligence: points 0..40 per company; ≤ 24 reports per company; `bandBps` 250..2500; delivered reports have a payload
  whose topic matches; ranges have `low ≤ high`.
- `history` ≤ 12 entries with strictly increasing weeks.
- Model side: `modelDesign.charter` weights four whole numbers summing to 100, `strengthBps` 0..10000; an `EvaluationReport.governance`
  has `passedByStat[k] ≤ casesByStat[k]`, measured = passed × 10000 / cases (this is arithmetic on the record itself, not a table comparison).

---

## 14. Test plan

### 14.1 Unit (Vitest, beside existing `tests/`)
1. `governance-profile.test.ts`: golden values for Models A–D (section 3.8); every statistic stays in 0..9900 for 2,000
   generated models; charter delta signs match the priority table; a sparse/int4 model loses exactly the documented robustness.
2. Charter: shape validation (four keys, sum 100, research G1); strength from evidence (150 units at 9000 → 9486; 0 units → 0);
   costs applied through the customization effect path; a continued adaptation recomputes strength.
3. Audit: admission needs a paid capability baseline (reuse the policy-holdout fixtures); measured = passes/cases; for 200
   pairs of models where forecast A ≥ forecast B component-wise, measured A ≥ measured B (common random numbers); re-running
   the same model yields an identical report body.
4. Effective stats and protection: corruption factors; a protected model never gains corruption.

### 14.2 Module
5. Law review: proposals only on the 6-week cadence with each offset; enactment exactly 2 weeks later; rogue alert holds "high".
6. Certification: each validation message in order; fee with and without analyst; supersede; weekly suspension when corruption pushes
   alignment under the threshold, and recovery after restoration.
7. Market access: the section 8.3 example through `conversionRate`; existing cohorts are not removed; routing share blend.
8. Tenders: opening schedule; score and tie-breaks; escrow; delivery points with partial grants; forfeiture at 8; payout fact once.
9. Consortium: sponsor choice by readiness; matching bounded by quota, cap, remaining/3 and local/2; credited next week; expiry.
10. Corruption: section 8.6 examples to the bps; enhanced monitoring; slot oversight; hostile channel term; variant shares the source key.
11. Threat: section 8.7 example week by week; spawn attribution; owned rogue escalates an existing threat by 15.
12. Factions: five-year run stays within bounds (Standalone "Five-year independent campaign remains bounded"); GUARDIAN accord raises
    support 3 → 5; SOVEREIGN can never reach an accord.
13. Collective defence: rival cost facts post on the rival's ledger; aid 0 without a rival defender; partnership transfers once.
14. Intelligence: ranges always contain the true value; detection rule; eviction at 24.
15. Crisis allow-list: each command in section 6 against `crisisAllows` (claim grant allowed; defender limit only downward; cancels allowed; others refused).
16. Rival parity: a rival certifies by week 104 in the long run below; rival rogue spawns a `rival` threat; rivals never act through
    anything but `propose` (`rivals.ts:207`).

### 14.3 Validation and determinism
17. Every rule in section 13 rejects one forged save. 18. Two runs from the same seed for 260 weeks produce the same `canonicalStateHash`.

### 14.4 UI
19. World destination appears only after unlock; locked panels show the requirement; each SystemWorkspace config renders its status
    strip; slot card governance row; Next decision stops on each of the 12 rules (one fixture each); Results entries have actions.

### 14.5 Long-campaign test and budgets
`tests/long-campaign-governance.test.ts`, starting from the 1.3 Act-III-complete fixture (assumed, section 16), scripted player:
audit and certify its best model in two jurisdictions, slot a defender, open a GUARDIAN channel, bid every eligible tender at 9000,
restore anything above 6000. Run 260 weeks. Budgets:

| Budget | Limit |
|---|---|
| World module handler time | median ≤ 2.5 ms per week, p95 ≤ 6 ms on the CI reference runner (same harness as the 1.0 late-game speed work) |
| Whole week | ≤ 115% of the 1.3 baseline at the same week |
| `world` slice serialized | ≤ 48 KB at week 260 |
| Save growth from 1.4 | ≤ 64 KB at week 260 |
| Bounded collections | history 12, integrity cases 24, reports 24/company, tenders: finished ones evicted after 26 weeks |

Relationship assertions (balance as relationships, DD 9 item 5): Act IV completes within 80 weeks of unlock; at least 3 crises are
contained; no rival goes bankrupt from programme costs alone; the player's access stays ≥ 7500 in ≥ 80% of weeks after its second
certificate; total tender payouts ≤ 20% of the player's revenue over the run; a defender assigned from Model C class (alignment < 6000)
goes rogue before week 40 of assignment under standard monitoring.

---

## 15. Implementation plan (ordered small commits)

| # | Commit | Size | Files touched |
|---|---|---|---|
| 1 | Governance profile: content + pure module + golden tests | M | `src/content/governance-profile.ts`, `src/content/world-types.ts`, `src/modules/governance-profile.ts`, `tests/governance-profile.test.ts` |
| 2 | Charter design choice: contract, validation, admission strength and effects | M | `src/contracts/model-design.ts`, `src/core/model-design-validation.ts`, `src/modules/model-design.ts`, `src/modules/model-design-training.ts` (unverified exact file for effects), tests |
| 3 | Research G1–G4 in the catalog | S | `src/content/catalog.ts` research list, `src/content/wave2-lab.ts:111` implemented ids |
| 4 | Governance audit suite and report receipt | M | `src/contracts/wave2-lab.ts:18`, `src/contracts/wave1.ts:40`, `src/content/wave2-lab.ts:100`, `src/modules/lab-evaluation.ts`, `src/modules/policy-holdouts.ts` (fingerprint export), `src/modules/evaluation-classification.ts`, tests |
| 5 | World slice skeleton, module registration, initial state, save defaults, validator stub | M | `src/contracts/world.ts`, `src/contracts/types.ts:120-130`, `src/core/engine.ts:31-60`, `src/core/foundation-modules.ts`, `src/core/validation.ts`, `src/persistence/portable-save.ts`, `src/modules/world.ts` |
| 6 | Act IV unlock check and journey | S | `src/modules/world.ts`, `src/content/act-iv.ts`, `src/core/studio-journey.ts` |
| 7 | Jurisdictions, law review, government aid | M | `src/content/world-governments.ts`, `src/modules/world-governments.ts` |
| 8 | Certification and grant commands (+ crisis allow-list for grants) | M | `src/modules/world-governments.ts`, `src/core/command-shape.ts`, `src/contracts/types.ts:54`, `src/core/cash-crisis.ts:35-54` |
| 9 | Market access and threat factors | S | `src/modules/markets.ts:56-75,163-170`, `src/modules/world-selectors.ts` |
| 10 | Tenders and programme delivery | M | `src/content/world-tenders.ts`, `src/modules/world-tenders.ts` |
| 11 | Consortiums and research matching | M | `src/content/world-consortiums.ts`, `src/modules/world-consortiums.ts`, `src/modules/research.ts` (resolve) |
| 12 | Exposure selector, corruption drift, rogue, integrity cases | M | `src/modules/world-containment.ts`, `src/content/world-containment.ts`, `src/modules/lab-data.ts` (mint packets; unverified file) |
| 13 | Threat lifecycle, defender slot content, `set_defender_limit` (+ allow-list) | M | `src/modules/world-containment.ts`, 1.1 slot catalogue, `src/core/cash-crisis.ts` |
| 14 | Restoration and `modelUnavailableReason` | S | `src/modules/world-containment.ts`, `src/modules/product-models.ts` |
| 15 | Factions, envoy slot, channels and accords | M | `src/content/world-factions.ts`, `src/modules/world-factions.ts` |
| 16 | Collective defence programmes and partnerships | M | `src/content/world-collective-defense.ts`, `src/modules/world-defense.ts` |
| 17 | Intelligence analyst slot and reports | S | `src/content/world-intelligence.ts`, `src/modules/world-intelligence.ts` |
| 18 | Rival governance planner | M | `src/modules/rivals.ts:186-260`, `src/core/wave2-state.ts:6-10` (rival research seeds) |
| 19 | Validator rules (section 13) and forged-save tests | M | `src/core/validation.ts`, tests |
| 20 | Stop rules and Results entries | S | 1.1 registry, `src/core/decision-clock.ts`, `src/core/studio-results.ts` |
| 21 | World workspace navigation and panel locks | S | `src/core/studio-navigation.ts`, `src/core/studio-tasks.ts`, `src/ui/studio-navigation.tsx` |
| 22 | SystemWorkspace configs for the 5 panels, slot-card governance row, designer charter group | L | `src/ui/world-*.tsx`, `src/ui/model-designer.tsx`, `src/ui/model-profile.tsx` |
| 23 | Region map home scene and World map view | M | `src/ui/studio-scene-*.tsx` (1.3 altitude framework assumed), `src/ui/world-map.tsx` |
| 24 | Long-campaign test and balance relationships | M | `tests/long-campaign-governance.test.ts` |

S ≤ 150 changed lines, M ≤ 500, L ≤ 1,000. Commits 1–4 are independent of the world slice and can land first behind no flag,
because nothing reads the profile until commit 7; nothing in 1.4 is opt-in, so commit 6 (the unlock) lands last among the
engine commits if a partial release must ship.

---

## 16. Assumed from release 1.1 (and 1.3)

From **1.1** (slot framework, Fleet, finance, public trust and incidents):
1. A `fleet` slice and module (1.1 §3) with `SlotAssignment` (1.1 §3.3: `scaleCU`, `oversightBps`, `automation`) and the 1.1 slot
   commands. `content/slots.ts` here gives each 1.4 slot in the DD 3.2 schema the task asked for **and** the 1.1 fields
   (`unit`, `parityUnitsPerCUw`, `scale`, `oversightRole`, `priority`, `riskOutcome`, `faultsPerCUwAtFullRiskMicro`,
   `demandCapBps`, `logs.unitsPerCUw`) in a `release11` block. 1.4 extends 1.1's `SlotDimension` with the nine
   `GovernanceStat`s, `SlotUnit` with `'mitigation' | 'standing' | 'intel' | 'civic'`, and the slot `system` union with
   `'governments' | 'containment' | 'factions' | 'intelligence'`; it fills 1.1's eligibility steps 4–5 (1.1 §5.2) with the audit,
   research and corruption < 7500 checks.
2. Slot fit = Σ weight × dimension / 100 (1.1 §7.2); 1.4 supplies governance dimensions from `effectiveGovernance`, and
   `slotCorruptionBps` returns 0 for governance-weighted slots (corruption is already inside the effective values) and
   `floor(corruption × 2500 / 10000)` for the 1.1 skill-only slots, so drift also degrades a research assistant.
3. The output curve `C(f)` of 1.1 §7.3 (checked against the 1.1 draft; all worked examples here use it). If 1.1 changes the
   curve, the examples change but no rule does.
4. Slots request `serving` compute tagged `workClass: 'operations'` (1.1 §3.2), resolved in the fleet module's `execute`
   handler; receipts and `SlotEffect`s are readable by later modules in `resolve` (1.1 §3.2 "Effects across slices"). The
   defender's `scaleCU` is set by `set_defender_limit` (or by 1.1's own scale command, whichever 1.1 settles on).
5. An oversight share per assignment (0..10000) and a planning score per model (`planningBps`) used by `automates`.
6. An automation runner that issues ordinary commands on the player's behalf and records them in Results.
7. Service-monitor receipts carry per-product `monitor-coverage` effects (1.1 §3.3 `SlotEffect`), from which 1.4 computes exchange-weighted coverage. (Checked against the 1.1 draft: it has no monitoring-level setting, so 1.4 defines *enhanced* this way.)
8. An incident log to which 1.4 adds kind `integrity`; incidents feed 1.1 suites and data.
9. A stop-rule registry and Result kinds registry; the `SystemWorkspace` shell and the slot card component (DD 6.1, 6.2).
10. Rivals can hold slot assignments with their own models and enter the cash-crisis rules (DD 8).

From **1.3** (industry; checked against the 1.3 draft): `isActComplete(state, 'III')` in `src/modules/industry-acts.ts`;
`tests/fixtures/act-iii-complete.json`; `homeSceneAltitude(state)` returning `'studio' | 'campus'`, which 1.4 extends with
`'region-map'`; the eight `WORLD_REGIONS` and their jurisdiction table `WORLD_REGION_JURISDICTIONS` (1.3 `content/world-regions.ts:58-63`),
which 1.4 adopts instead of defining its own; 1.3 defers the hosting gate to 1.4 (open question 2).

From **1.5** (read only, for forward compatibility): 1.5 adds per-region `accessBps`/`stabilityBps` hooks to `world` and expects
"1.4 writes `regions[r].accessBps` if it restricts a region". 1.4 does **not** write that hook: certification access is per
company and per model, while the hook is one number per region for everyone. When 1.5 adds regional markets, 1.4's access
rule is evaluated per region through `WORLD_REGION_JURISDICTIONS` instead of by population weight; the region hooks are written
by 1.6 (war territory and stability).

---

## 17. Open questions for the author

1. **Where does corruption live?** DD 9 puts it in `fleet`; this spec puts it in `world` because the only writer is the
   containment handler and 1.1 ships without containment. *Recommendation:* `world`, with a `fleet` read selector.
2. **Hosting gate** (DD 7.6, "hosting in a region needs certification there"): enforce from 1.4 on *new* deployments and slot
   assignments at sites in a jurisdiction whose law ≥ 1, with an 8-week grace at the law change? *Recommendation:* yes, new
   assignments only; existing service continues.
3. **Should certificates expire?** The Standalone's never do. *Recommendation:* no; weekly runtime validity already forces upkeep.
4. **A second-opinion audit** with a fresh evidence key for borderline models? *Recommendation:* not in 1.4; a better model is the answer.
5. **Money scale.** Standalone dollars ported 1:1 as cents (both editions open at $48,000). Act IV revenue after 1.3 is unknown.
   *Recommendation:* keep, and retune from the 1.3 long-campaign numbers with the relationship tests in 14.5.
6. **Rivals and factions.** Should rivals open channels and sign accords in 1.4? *Recommendation:* no; add rival envoys in 1.6
   where war diplomacy makes them matter.
7. **Compromised products keep serving** (Standalone behaviour). Pause automatically instead? *Recommendation:* keep serving;
   1.1 incidents read effective alignment, so the damage is visible and proportional.
8. **Protected status is permanent while held.** Should anything (war, 1.6) break it? *Recommendation:* no; protection is the
   reward for the hardest training path and the Humanity ending (1.7) depends on it.

---

## 18. Disagreements with the design doc

1. **Corruption location** (DD 9 table): `world`, not `fleet` (open question 1).
2. **Slot output scales with compute** (DD 3.3 "Output = baseline × a curve of fit"): the defender's output must scale with
   granted compute, as the Standalone's defence does (`containmentDefense` L1616-1628). The 1.1 draft already resolves this
   (`parityUnitsPerCUw × executedCUw × C(fit)`, 1.1 §7.3-7.5); this spec follows 1.1, so DD 3.3's wording should change.
   Slots whose effect is a multiplier rather than a quantity (1.6 commander, 1.7 command models) use `C(fit)` alone.
8. **"Enhanced monitoring"** (DD 7.3 "Decides: monitoring level"; Standalone `safety-policy`) is not a toggle here: DD 2.5 bans
   opt-in toggles and the 1.1 draft has none, so *enhanced* means the company's service-monitor slot covered ≥ 80% of served
   exchanges that week (section 1.2).
3. **"A model in a slot is exposed" (DD 3.3 rule 3)** is right but incomplete: products, contracts, agents, the research
   assistant and tender programmes are exposed too, and only *operating* exposure carries autonomy stress (section 8.6).
4. **Hosting certification (DD 7.6)** is listed under Act III; certification only exists from Act IV, so the gate belongs to 1.4.
5. **Naming (DD 4 notes)**: "the existing ambitions (Frontier laboratory, Trusted platform, Essential specialist)" are
   *endings* in code (`ENDING_RULES`, `src/content/wave4-campaign.ts:4-8`); "ambitions" in code are four different goals
   (`COMPANY_AMBITIONS`, `src/content/company-progression.ts`). Release 1.7 resolves the naming.
6. **Factions in the slot catalogue (DD 3.4)** have no slot; DD 7.10 requires accords "negotiated by a slotted model". This spec
   adds the Envoy slot and reuses it as 1.6's negotiator rather than adding a separate Government slot for diplomacy.
7. **DD 9's engine constraints are incomplete.** Two more constraints bind 1.4: rival commands may only be proposed by the
   markets module in `plan` (`src/core/engine.ts:237-238`), so rival governance behaviour must live in `src/modules/rivals.ts`,
   not in the world module; and `createEvaluationReport` is a hard-coded branch list (`src/modules/lab-evaluation.ts:76-115`),
   so every new suite is a lab-module change, not content.
