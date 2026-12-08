# Frontier Lab expansion design

Status: design for discussion. No expansion code exists yet. Second revision: brought into agreement
with the seven release specifications in [docs/expansion/](expansion/README.md).

This document describes how the content of *Frontier Labs — Standalone Edition* (1.14.0-alpha.1)
comes into Frontier Lab, what the interface looks like when it does, and the rule that keeps every
system tied to AI development. It is written against the 1.0 foundation work on this branch.

Each release has a build specification (`docs/expansion/release-1.x/SPEC.md`). Where this document
and a specification differ, this document now says which answer it takes and why. Every decision the
author still has to confirm is listed once in [docs/expansion/DECISIONS.md](expansion/DECISIONS.md);
ids in brackets, such as (X-02), point there. Proposals made by this document are marked
**Proposal**.

Contents

1. [What we are building](#1-what-we-are-building)
2. [The spine: every system connects through the model](#2-the-spine-every-system-connects-through-the-model)
3. [Model slots](#3-model-slots)
4. [Campaign shape](#4-campaign-shape)
5. [Navigation](#5-navigation)
6. [Workflow patterns](#6-workflow-patterns)
7. [System by system](#7-system-by-system)
8. [Rivals play by the same rules](#8-rivals-play-by-the-same-rules)
9. [Engine changes the expansion needs](#9-engine-changes-the-expansion-needs)
10. [Build order](#10-build-order)
11. [Open questions](#11-open-questions)
12. [Changes in this revision](#12-changes-in-this-revision)

---

## 1. What we are building

Frontier Lab today is a deep lab-management game: prepare data, design and train models, prove them,
ship products, run a company against rivals. It ends, in practice, when the company is established.

The Standalone edition goes much further in scope: seven research eras and 250 technologies, chips
and fabs, energy markets, supply chains, governments, AI containment, a machine war, space and five
singularity endings. But it grew by adding optional layers, and most of the late layers are gated by
cash and time alone. Chips, electricity, finance, the supply chain, the world regions, faction
diplomacy, the war board and space barely read the player's models at all.

The expansion keeps the Standalone's arc and discards that weakness. The goal is one game in which
the reason to build a fab, sign a treaty or launch a mission is always, in the end, a model: to feed
one, to prove one, to put one to work, or to live with what a deployed one has done.

Design standards (adapted from the Standalone's own roadmap, with one addition):

1. Every mechanic interacts with at least two existing systems.
2. It consumes or produces a meaningful resource, or changes a strategic constraint.
3. It creates a decision with real advantages and disadvantages.
4. Its consequences are visible and explained to the player.
5. It is reachable through ordinary navigation and contextual actions.
6. Rivals use the same rules as the player.
7. Earlier systems stay useful in later eras.
8. **New: it has a model socket.** It states what it reads from a model, which slot a model fills,
   what evidence it demands, and what it gives back to model development. A system that cannot fill
   in those four lines is not ready to be built.

---

## 2. The spine: every system connects through the model

**Feed → Prove → Deploy → Consequence.** Every system in the game is one of four things to a model.

| Role | Meaning | Systems |
|---|---|---|
| **Feed** | Inputs that make a better or cheaper model | Data, compute, chips, energy, materials, talent, research, finance |
| **Prove** | Evidence that a specific version can be trusted with a job | Evaluations, frontier and governance reports, trials, sandbox runs, certification |
| **Deploy** | Places an exact version does work | Products, contracts, tenders, and model slots in every operating system |
| **Consequence** | What deployment causes | Revenue, trust, incidents, regulation, corruption and containment, crises, endings |

Four mechanics apply the rule everywhere.

### 2.1 Model slots
Every operating system has one or more slots that take an exact, evaluated model version. The slot's
output comes from the skills that slot weights, the model's behaviour, and the compute it is granted
on that site's hardware. Output is measured against **parity**: at a fit of 40 one CU-week of model
work does a fixed amount of a named staff role's work (or covers a fixed number of accounts or
exchanges). A poor model does worse than parity; an empty slot adds nothing unless the job already
exists for staff (1.1 §16 D2). Different slots weight different skills, so the player needs a fleet
of specialists, not one large model. Section 3 specifies slots.

### 2.2 Evidence gates, not cash gates
A scale-up step needs proof that the exact version in question can do it. Cash still matters, but
cash alone never unlocks autonomy. Examples from the specifications:

- Robots on a fab run only under a model that holds a qualified `factory` sandbox run of that exact
  version (1.3 §8.3).
- A tier-2 certificate ("Frontier assurance") needs a governance audit showing effective alignment
  ≥ 90 and robustness ≥ 65, protected status, and enhanced monitoring (1.4 §6.1).
- Research era 3 opens with a frontier report averaging ≥ 4000 bps on a model sized for era 2, plus
  64 CU of installed racks behind fast fabric at one location (1.2 §3.2–3.5). Era 2 opens by
  prerequisites alone, because the frontier suite is itself an era-2 technology; eras 4 to 7 need a
  qualified report (1.2 §20 D1).
- A Mars mission needs a mission-autonomy model with a governance audit and a qualified `orbital`
  sandbox run (1.7 §3).

### 2.3 Write-back
Each system returns something to model development, so the design studio always has a new reason to
train a new version.

| From | What comes back |
|---|---|
| Operations of any slotted system | Operational logs in the slot's skill domain, packaged into datasets through the ordinary data pipeline (1.1 §5.4) |
| Chips, energy price, uptime | Which models a chip runs well, and what a training run costs and whether it finishes (1.3) |
| Laws and certification tiers | Alignment and robustness thresholds that become pinned objectives in Develop (1.4) |
| Deployed autonomy (from 1.4) | Corruption that resilience and charter design must answer |
| Incidents | Investigated incidents become behaviour training data (1.1); rogue events become integrity datasets (1.4). Evaluation suites built from incidents are not yet specified. |
| Research eras | New design values and modifiers frozen into new designs (1.2) |
| Consortiums, planetary assets, colonies | Matched research work, planetary compute and science, off-world training compute and data (1.4, 1.5, 1.7) |

### 2.4 Automation is the reward
A model in a slot can also take over that system's routine decisions (renewals, reorders, overhaul
scheduling, freight routing, tender bids) once its planning score reaches each decision's threshold.
Automation is an engine hook after the weekly phases, like today's delegated development plans: it
queues **ordinary commands** for next week that go through the same admission, quotes and crisis
rules as the player's own, appear in the queue, and can be withdrawn (1.1 §16 D7). The more a model
plans well, the more often it acts. Better models mean less micromanagement, which is what keeps a
planet-scale late game playable, and it makes the player's own progress in AI the thing that changes
how the game feels to play. Standing orders (reorder points, overhaul thresholds) are built the same
way.

### 2.5 Fixed while porting
Problems found in the Standalone that must not come across:

| Standalone behaviour | In the expansion |
|---|---|
| Layers are opt-in toggles; combined balance is unverified | Layers arrive as chapters, in order, always on |
| A price change bills the same week with churn capped at 65% | New price bills from the following week; churn is elastic and uncapped |
| Chip licences are unique by design *name* | Unique by design fingerprint and licensee (1.3 §7.9) |
| Copying or renaming a model re-rolls a trial or sandbox result | Results are keyed by model fingerprint (1.2 §19 Q7, 1.3 §5.1) |
| A disabled offer keeps every account forever | A paused offer loses accounts each week |
| Marketing and extraction both spend the same opening cash | One ledger, one settlement order, integer cents |
| Balance constants are compared by equality when validating saves | Saved records store what was paid; validators check bounds |
| Faction accords and the war board run on cash fees and credits | Accords are negotiated by a slotted envoy at no cash cost; companies pay war costs from their own ledger (1.4 §6.10, 1.6 §0) |
| Rivals do not own facilities or buy continuity | Same rules for rivals (section 8), with recorded gaps |

---

## 3. Model slots

### 3.1 What exists to build on
The Original already has one slot in everything but name: the research assistant
(`ResearchAssistant` and the `configure_research_assistant` command in
`src/contracts/wave4-research.ts`, logic in `src/modules/applied-research.ts`). A `SystemRollout`
(run supervisor, capacity forecast, cost accounting) is the paid install step that makes a capability
available; it does not hold a model. Release 1.1 replaces the research assistant with the first slot
and keeps rollouts as install steps. Slots also absorb the Standalone's eight "Applied Intelligence"
roles.

### 3.2 Definition (one schema for every release)
**Proposal (X-02).** Release 1.1 builds one slot schema that already carries what later releases
need, so that no release writes an adapter. It is 1.1's schema (1.1 `content/slots.ts`) with the
additions found by 1.3, 1.4 and 1.6.

| Field | Meaning | From |
|---|---|---|
| `id`, `system`, `name`, `description` | Which system the slot belongs to; ids are open strings registered by each release | 1.1; open ids 1.3 §15 |
| `scope` | `company`, or one slot per owned fab, site, or region-and-commodity; the assignment stores a scope id | 1.3 §15, 1.5 §8.2 |
| `weights` | Integer weights over slot dimensions (section 3.4), summing to 100 | 1.1; `planning` 1.6; governance statistics 1.4 |
| `safetySensitivityBps` | How much the model's safety score matters to risk and review cost | 1.1 |
| `requires.research`, `requires.installStep` | Completed research and an active system rollout, if any | 1.1 |
| `requires.evidence` | A list of gates on the exact version: `suite` (a held-out report), `sandbox` (a qualified run in an environment), `certification` (a minimum law level) | 1.1 suites; sandbox 1.3; certification 1.4 |
| `unit`, `baselineRole`, `parityUnitsPerCUw`, `demandCapBps` | What the slot produces and its parity at fit 40. Units: staff work, accounts, exchanges, or `effect` for slots whose output is a percentage effect | 1.1; `effect` 1.3; 1.4 units |
| `scale`, `priority`, `oversightRole` | Compute the player may allow, grant priority, and which staff review the work | 1.1 |
| `riskOutcome`, `faultsPerCUwAtFullRiskMicro` | Whether risk produces internal faults or public incidents | 1.1 |
| `operating` | Whether a model here counts as acting autonomously, which drives corruption from 1.4 | 1.4 |
| `automates` | Automation ids, each with a minimum planning score and whether it may act during a cash crisis | 1.1 |
| `logs` | Skill domain and units per executed CU-week | 1.1 |

The assignment is state, one per company, slot and scope: the exact `modelId` and the `reportId`
that admitted it, scale, an **oversight share** (25, 50, 75 or 100%), automation settings, running
totals and the previous model for one-click rollback (1.1 §3.3). Oversight is a share rather than a
number of staff points because points go stale whenever the scale or the model changes; the points
are derived each week (1.1 §16 D5).

### 3.3 What a slot computes each week
From 1.1 §6–7, unchanged by later releases except where noted:

- **Fit** = weighted mean of the model's slot dimensions, minus corruption for skill-only slots
  (section 3.4). Missing evidence lowers a dimension rather than blocking the slot, unless the slot
  lists the suite as a gate.
- **Output** follows one curve: fit 0 → 25%, 40 → 100% (parity), 70 → 150%, 100 → 200%.
- **Demand and running cost.** The slot asks only for the compute the system can use this week. Slot
  work is ordinary **serving** compute tagged as operations work, so it competes with customers for
  the same pools; the capacity planner shows it separately (1.1 §16 D1). Each assignment also pays
  its model's resident memory. On a custom-chip pool, chip and model fit applies to slot work as to
  any other (1.3 §8.1).
- **Effects are published, owners apply them.** Each state slice has one writer, so the fleet module
  never edits another system. It publishes the slot's effect on its weekly receipt; research, lab,
  markets, industry and world apply the effects addressed to them in their own handlers, after
  checking bounds (1.1 §16 D6). There are three kinds of effect:
  - *unit slots* deliver staff work, account coverage or exchange coverage (1.1);
  - *effect slots* turn output into a quality `q = output − 100%`, between −75% and +100%, which
    scales a per-slot effect such as a yield bonus or a wear reduction (1.3 §8.1);
  - *multiplier slots* (the war commander, the singularity command models) use the output curve of
    fit alone (1.4 §18 D2).
- **Oversight and risk.** Review costs staff of the slot's oversight role; it rises when the model's
  safety score is below 70. Risk = (1 − safety) × sensitivity × an oversight factor (25% review keeps
  80% of the risk, 100% keeps 20%). Risk produces faults (that week's output is discarded) or public
  incidents (section 7.3).
- **Logs** = units in the slot's domain per executed CU-week, at a quality that tracks fit.
- **Automation.** For each routine decision the model qualifies for, the player may switch it on.
  Each week the hook acts with a chance that rises with the model's planning score above the
  threshold, keeps four weeks of known costs in cash, queues at most one command per assignment, and
  reports the result in Results (1.1 §7.11).

Rules that keep slots honest:
1. An exact evaluated version is assigned, never "the latest". Replacing it is a decision.
2. Unreviewed self-improved candidates cannot be slotted anywhere (reserved; no release creates
   them yet).
3. From release 1.4, a model in a slot is exposed and drifts toward corruption like any deployed
   model (1.1 §16 D3; 1.4 §8.6). A model at 75% corruption is compromised: its slots act as empty and
   its automation stops. A model being restored cannot be slotted.
4. One model may fill several slots; each assignment pays its own running cost (1.1 §15 Q5).

### 3.4 Model statistics: what a slot can weight
**Proposal (X-02, X-05).** One list of dimensions serves every release.

| Group | Dimensions | Source | Proven by |
|---|---|---|---|
| Core skills | conversation, documents, coding, tools | `capabilityBps` | a capability report (always required) |
| Advanced skills | reasoning, long context, multimodal | advanced scores | an advanced-capabilities report; unproven counts as 0 |
| Reliability | reliability | `reliabilityBps` | a capability report |
| Behaviour | calibration, helpfulness | from confident errors and false refusals | a behaviour-cases report; unproven capped at 50 and 65 |
| Policy | policy | from unsafe compliance | a policy-boundaries report; unproven capped at 40 |
| Planning | planning = (tools + reasoning + planner efficiency) / 3 | 1.1 §7.1 | as its parts |
| Governance (from 1.4) | alignment, robustness, corrigibility, integrity, containment, autonomy, strategy, goal stability, opacity | 1.4 §3 | a current governance audit |

The governance statistics are 1.4's and are the common model statistics of releases 1.4 to 1.7
(X-05). They are **forecast** from fields every model already has (skills, behaviour, policy,
planner trait, AI-system design, precision, architecture) plus a new design choice, the **charter**
(four priorities: oversight, truth, cooperation, initiative). The **governance audit** suite measures
five of them on fixed cases shared by every model a company audits, so a better model never
measures worse and re-running cannot re-roll; the other four are derived. **Effective** values are
the measured ones reduced by corruption (alignment loses 65% of the corruption figure, corrigibility
55%, robustness 50%, autonomy and strategy 25%). Every gate and slot from 1.4 on reads effective
values, and a slot that weights any governance statistic requires a current audit (1.4 §3.4–3.5).

A model is **protected** when its effective alignment is at least 90, corrigibility 82 and integrity
75; a protected model gains no corruption (1.4 §3.6).

**Corruption** is stored per trained snapshot in the `world` slice, whose containment handler is its
only writer; Fleet reads it through a selector (X-05, 1.4 §17 Q1). A deployment variant shares its
source's record; a newly trained version starts at zero. Skill-only slots lose `corruption × 25%` of
fit; slots that weight governance statistics already read reduced values (1.4 §16).

The eight-dimension **frontier report** of 1.2 (generalisation, autonomous learning, long-term
planning, cross-domain reasoning, knowledge retention, scientific problem-solving, reliability and
control, tool experimentation) is evidence for era gates and the research-assistant upgrade, not a
slot dimension (1.2 §3.3).

### 3.5 Slot catalogue
All slots in the seven specifications. Planning thresholds are in basis points of the planning score.

| Slot | System | Release | Weights | Evidence gate (beyond a capability report) | Automates (minimum planning) |
|---|---|---|---|---|---|
| Research assistant | Research | 1.1 | coding 30, reasoning 30, tools 25, documents 15 | R15 and the research-assistant rollout | Queue the next discovery (5000) |
| Data curator | Data | 1.1 | documents 40, long context 25, reliability 20, tools 15 | R2A and the deduplication rollout | Prepare new datasets (4000) |
| Support agent | Products | 1.1 | conversation 40, calibration 20, helpfulness 15, reliability 15, policy 10 | Behaviour-cases report; R9A and the action-receipts rollout | Renew healthy business licences (4500) |
| Service monitor | Products | 1.1 | reliability 30, calibration 25, tools 25, reasoning 10, documents 10 | Behaviour-cases report; R1A | Promote qualified canaries (6000); investigate incidents (4000) |
| Design co-pilot | Chips | 1.3 | coding 45, reasoning 35, tools 10, reliability 10 | Expanded-capabilities report; R16 | — |
| Yield controller (per fab) | Fabs | 1.3 | tools 40, reliability 35, reasoning 25 | Expanded-capabilities report; IND2 | Queue the next batch when the line runs dry (6000) |
| Fab automation (per fab) | Fabs | 1.3 | tools 40, reasoning 25, coding 20, multimodal 15 | Qualified `factory` sandbox run of the exact version; IND7 | Renew the robot program (6500) |
| Grid dispatcher | Energy | 1.3 | planning 40, tools 30, reasoning 20, reliability 10 | Expanded-capabilities report; IND1 | Renew energy contracts (6000); choose spot or fixed (7000) |
| Maintenance planner | Hardware | 1.3 | planning 35, reliability 35, tools 30 | Expanded-capabilities report; IND1 | Overhaul below the standing threshold (6000) |
| Capacity planner | Sites | 1.3 | planning 40, tools 30, reasoning 20, documents 10 | Expanded-capabilities report; IND6 | Accept cloud tenders (6000); set spot price (6500); rebalance compute allocation (7500); continuity agreements, from 1.5 (6500) |
| Policy analyst | Governments | 1.4 | reasoning 30, documents 25, alignment 25, long context 20 | Governance audit | Re-certify successor models (6000); bid on tenders (7000) |
| Defender | Containment | 1.4 | containment 40, alignment 30, strategy 30 | Governance audit; G3; not compromised | Set the defence limit each week, and the crisis focus from 1.6 (6000) |
| Envoy (negotiator in 1.6) | Factions | 1.4 | alignment 35, strategy 25, conversation 25, integrity 15 | Governance audit; G4 | Keep the channel open and propose accords (5000) |
| Intelligence analyst | Market | 1.4 | reasoning 35, documents 30, long context 20, tools 15 | Expanded-capabilities report | Commission bid estimates on tenders you bid on (5000) |
| Site operator (per region and commodity) | Supply | 1.5 | tools 35, reliability 35, planning 30 | Qualified `extraction` run | Set mine and refinery rates (6000) |
| Freight router | Supply | 1.5 | planning 40, tools 30, reasoning 20, reliability 10 | Qualified `logistics` run | Restore reorder points (6000); route freight by landed cost (6500); renew supplier contracts (7000) |
| Project director | Megaprojects | 1.5 | planning 45, reasoning 25, long context 15, reliability 15 | Qualified `planetary` run; `orbital` too for orbital megaprojects | Queue the next construction (6500) |
| Commander | War | 1.6 | strategy 40, autonomy 25, reasoning 20, alignment 15 | Governance audit | Set theatre postures (7000) |
| Logistics | War | 1.6 | planning 35, tools 30, reliability 20, autonomy 15 | Governance audit | Production to a force target (6000); relief below 60 welfare (5000) |
| Mission autonomy | Space | 1.7 | autonomy 40, reliability 30, tools 15, robustness 15 | Governance audit and a qualified `orbital` run; Mars also needs an era-7 technology | Resupply and the next facility (6500); local logistics (7000) |
| Command model · Humanity | Singularity | 1.7 | containment 65, alignment 35 | Governance audit; path eligibility | — |
| Command model · Machine | Singularity | 1.7 | autonomy 60, strategy 40 | Governance audit; path eligibility | — |
| Command model · Coexistence | Singularity | 1.7 | strategy 50, alignment 25, integrity 25 | Governance audit; path eligibility | — |

Changes from the first-pass catalogue: the support agent renews business licences and the service
monitor promotes qualified canaries and starts investigations, because the Original has no support
budget and canaries already stop on their own (1.1 §16 D8); fabs have a second slot for robots
(1.3 §17 D3); factions get an envoy (1.4 §18 D6); war adds a logistics slot (1.6 §18 D2); the
singularity has one command slot per path because one slot has fixed weights (1.7 §18 D1).

---

## 4. Campaign shape

Six acts. Each is introduced as a chapter with a guided first run (the existing journey pattern in
`src/core/studio-journey.ts`), and each raises the altitude of the home scene. The first two acts are
the game as it is today plus release 1.1 and 1.2.

| Act | Home scene | What arrives | Releases | Act ends when |
|---|---|---|---|---|
| I Lab (exists) | Garage | Data, training, evaluation, first product | — | First sale |
| II Company | Studio | Fleet and the first slots, finance, public trust and incidents, research eras 2–3, trials, patents | 1.1, 1.2 | Open (X-07): 13 consecutive profitable weeks with an active product (1.3 §7.0), or any one company goal (1.7 §0) |
| III Industry | Campus | Chip and model fit, owned fabs, energy, reliability, world regions and campus sites, cloud sales, sandboxes and robots | 1.3 | An active campus site and two 1.3 slots beating parity for 4 consecutive weeks (1.3 §7.0) |
| IV Governance | Region map | World workspace, governance profile, certification, tenders, consortiums, containment, factions, collective defence, rival intelligence | 1.4 | Certified at level 1 or above in two jurisdictions on models with paid usage, no exposed model above 50% corruption and no threat from an owned model, for 4 consecutive weeks (1.4 §8.14) |
| V Planet | Planet view | Supply chain, planetary network, megaprojects, crisis fronts | 1.5, 1.6 | A megaproject completed (1.5) |
| VI Frontier | Orbit view | Space, singularity paths, endings | 1.7 | An ending |

Notes:
- The three existing endings (Frontier laboratory, Trusted platform, Essential specialist) become
  **company goals** with no rule change. In code they are `ENDING_RULES`; "ambitions" is already the
  name of a different set, so this document no longer calls them ambitions (1.7 §0, §18 D2). The
  only endings of a full campaign are the five singularity endings. A **Classic length** option,
  chosen at new game and stored in a new field, keeps today's shorter game: Acts III–VI never open
  and the first goal shows a "Campaign complete" screen (1.7 §0).
- Industrial rules (wear, energy pricing) switch on at the first of: Act III start, research IND1, or
  week 260, for player and rivals alike (1.3 §7.0, R3-Q2).
- The Machine War is no longer only a start-of-campaign scenario. From Act IV it can be triggered by
  an owned or rival frontier-class model that has gone rogue and whose integrity front lasts 6 weeks
  at strength 60, or by a hostile faction past capability 90, compute 80 and alignment below 35. It
  can still be chosen as a scenario at the start (1.6 §1.1, `content/machine-war.ts`). Crisis fronts
  (up to three) begin in Act V; Act IV keeps a single threat (1.6 §2.3).
- A cash crisis (the four-week recovery window from the foundation work) can happen in any act, to
  any company, and uses the same rules (1.1 §9).

### 4.1 Price levels by act
**Proposal (X-01).** The specifications converted Standalone dollars to cents at different rates
(1.1 and 1.4 ×100, 1.2 research ×200, 1.5 ×25 on prices and ×10 on upkeep, 1.6 and 1.7 one war
credit = $100, 1.3 none: its prices are set against the Original's racks). The result is that late
prices do not line up: a Mars settlement cost less than the orbital port it depends on.

The proposal has two parts.

1. **One conversion.** 1 Standalone dollar = 100 cents, for prices, capital and weekly upkeep alike.
   Both editions open with $48,000, so a dollar is a dollar at the start (1.1 `content/finance.ts`).
   A Standalone war credit is 100 Standalone dollars (1.6's rate). Research fees and tables that are
   priced against an Original neighbour rather than converted keep their numbers: 1.2's ×200 rule
   for era technologies (set against the 68 existing discoveries), 1.3's fabs and robots, and the
   `IND`, `G`, `PLN` and `MEGA` research of 1.3 to 1.5.
2. **A ladder factor per act** multiplies converted prices. It exists because the Standalone's
   economy inflates faster across its eras than Frontier Lab's market: a regional data center costs
   about four times more per CU there than an Original rack (1.5 §0), and the Original's market tops
   out near $100,000 a week (1.1 `content/finance.ts`, unverified). Factors: **Act II ×1, Act III ×1,
   Act IV ×1, Act V ×¼, Act VI ×10.** War prices use the Act IV factor wherever the war is fought, so
   a price never changes with the act in which it is paid.

Representative prices, each spec's own numbers before and after:

| Act | Item (source) | As specified | Under the proposal |
|---|---|---|---|
| II | Era-2 core technology `arch2` (1.2 §11.1) | $7,000 | $7,000 |
| II | Equity rounds raised, seed to industrial (1.1 `finance.ts`) | $125,000 – $40,000,000 | unchanged |
| III | Campus construction before regional terms (1.3 §7.8) | $140,000 | unchanged |
| III | Pilot / advanced fab (1.3 `fabs.ts`) | $300,000 / $1,200,000 | unchanged |
| IV | Certification per model and jurisdiction, level 1 / 2 (1.4 `jurisdictions.ts`) | $1,000 / $2,000 | unchanged |
| IV–V | Air wing (1.6 `machine-war.ts`) | $36,000 | unchanged |
| V | Regional data center (1.5 `planetary.ts`) | $275,000; upkeep $750 a week | $275,000; upkeep $1,875 a week |
| V | Orbital logistics port | $3,750,000; upkeep $4,500 a week | $3,750,000; upkeep $11,250 a week |
| V | Megaprojects | $30,000,000 – $200,000,000 | unchanged |
| VI | Orbit / Mars settlement (1.7 `space.ts`) | $85,000 / $220,000 | $850,000 / $2,200,000 |
| VI | Colony export, per unit | $4,500 | $45,000 |

After the change, the first capital purchase of each act's new system rises act by act (campus
$140,000 → data center $275,000 → orbit settlement $850,000), and a Mars settlement costs about one
orbital port, the asset that makes space reachable (1.7 §17 Q8). Act IV has no capital purchases:
its costs are fees and model training. Megaprojects remain the most expensive objects in the game,
as the goal of Act V; Act VI is paid for mainly in models (autonomy, protection), not cash.

Two questions stay open inside this rule: the Act IV fee level (R4-Q5) and whether Act V revenue can
pay for megaprojects at all (R5-Q1; today's late game earns about $45,000 a week).

---

## 5. Navigation

### 5.1 Principles
- Keep the six workspaces. Players already know them, and the code types every panel to exactly one
  workspace (`src/core/studio-navigation.ts`).
- Keep the workspace ids `projects`, `products` and `operations`. `models`, `market` and
  `infrastructure` are already panel ids and panel anchors win hash routing. Only the labels change.
- Add one workspace, **World**, with release 1.4 (Act IV).
- A new section is a new panel. Sections appear when their act unlocks; a locked section stays
  visible in All menus with its requirement (existing `getStudioPanelLock`).
- One home scene, six altitudes. The isometric room is replaced in later acts by a campus, a region
  map, a planet and an orbit view, but the six stations keep their meaning at every scale.
- Every new panel is a `SystemWorkspace` (section 6.1).

### 5.2 Map

| Workspace (label) | id | Sections — **new** in bold, with release and panel id |
|---|---|---|
| Studio | `studio` | Scene for the current act, next move, pinned work, **cash-crisis banner** |
| Models | `projects` | Develop, Models & evaluations, Datasets, Compare, Work queue, **Fleet** (1.1, `fleet`), **Sandboxes & trials** (1.2 trials, 1.3 sandboxes, `sandboxes-trials`) |
| Research | `research` | Discoveries **by era** (1.2), Programs, Challenges, Applications, **Patents & licensing** (1.2, `patents-licensing`), **Consortiums** (1.4, `consortiums`), Synthetic data |
| Market | `products` | Offers, Customers & briefs, **Contracts & tenders** (1.4, `contracts-tenders`), Release desk, **Cloud & API sales** (1.3, `cloud-sales`), Market & rivals (+ **Intelligence**, 1.4, `rival-intelligence`) |
| Infrastructure | `operations` | Team, Capacity, Hardware (+ **Reliability**, 1.3, `reliability`), Sites & regions (eight world regions, 1.3, `sites`), **Energy** (1.3, `energy`), Chips & fabs (+ **Fabs**, **Licensing**, 1.3, `fabs`), **Supply chain** (1.5, `supply-chain`) |
| Company | `company` | Finance (ledger, **Loans**, **Equity & dividends**, 1.1; **Holdings**, 1.5, `holdings`), **Public trust** (1.1, `public-trust`), Journal, Chapters & company goals |
| **World** | `world` | **Map** (1.4, `world-map`), **Governments & law** (1.4, `world-governments`), **Safety & containment** (1.4, `world-containment`), **Megaprojects** (1.5, `megaprojects`), **Crises & war** (1.6, `world-crises`), **Space** and **Singularity** (1.7, `world-space`, `world-singularity`) |

The Map shows the eight world regions of 1.3, each coloured by the law level of its jurisdiction,
rather than four separate jurisdiction shapes (X-13). Holdings has two homes: the stake lives in
Company → Finance, and the slot that runs a controlled supplier lives in Supply chain; Holdings
links to it (1.5 §17 D5).

### 5.3 The six stations at every scale
| Station | Garage / Studio | Campus | Region and above |
|---|---|---|---|
| Data | Datasets | Data pipelines and logs | Regional data rights; integrity datasets |
| Training | Develop a model | Training clusters | Planetary and off-world training capacity |
| Evaluation | Tests and reports | Sandboxes and trials | Certification, treaties, the orbital sandbox |
| Team | People | Departments | Institutions (policy analyst, envoy) |
| Compute | Racks | Sites, energy, chips | Networks, supply, orbit |
| Release | Products | Fleet and slots | Deployment across regions and colonies |

### 5.4 Phone
Today the bottom bar takes three rows (six workspaces plus four utilities). With a seventh workspace
it becomes one row: Studio, Models, Market, Infrastructure and **More**. More opens the existing All
menus sheet, which already lists every feature with search. Results and Save move into the header.
This change ships as the first commit of release 1.4, with the World workspace (1.1 §10.8, X-17).

---

## 6. Workflow patterns

### 6.1 One screen template for every system
The Research workspace already has the right shape (`src/ui/studio-research-tree.tsx`): filters and
search, a list or map on the left, a detail on the right with tabs and one sticky action. It is not
reusable today. Release 1.1 extracts it into a shared `SystemWorkspace` (1.1 §10.2), and the research
tree becomes its first user with no visual change:

```
┌──────────────────────────────────────────────────────────────────────────┐
│ Status strip: 3–4 numbers · the current bottleneck · link to fix it       │
├───────────────────────────────┬──────────────────────────────────────────┤
│ Filter · search · List | Map   │ Selected thing            [status]      │
│                               │ Overview | Model slot | Economics | History│
│  ▸ item        status         │                                          │
│  ▸ item        status         │  what it does, what it needs, what it    │
│  ▸ item        status         │  gives back                              │
│                               │                                          │
│  1–5 of 23      ‹  ›          │ ┌ Cost and requirements ───────────────┐ │
│                               │ │ upfront · weekly · cash after        │ │
│                               │ │ [ Primary action ]                   │ │
│                               │ └──────────────────────────────────────┘ │
└───────────────────────────────┴──────────────────────────────────────────┘
```

Every new system then costs content and rules, not a bespoke screen and stylesheet. The cost box and
action are the existing `Quote` and `ActionControl` (`src/ui/components.tsx`), including the warning
when an action would leave next week's bills unpaid. Gate checklists show each requirement with its
state, never only "insufficient cash" (1.5 §10.2).

### 6.2 The model slot card
A shared component used on every system's "Model slot" tab and in Fleet (1.1 §10.3).

```
┌ Yield controller · Pilot fab, Solar Basin ─────────────────── [Active] ┐
│ Assigned: Atlas-Fab 3 (evaluated week 212, report R-344)  Fit 78 ▲ +14 │
│ Tools ████████░░ 82   Reliability ███████░░░ 74   Reasoning █████░░░ 55│
│ Output 163% of parity · yield +3.8 points on new batches               │
│ Running cost: 0.6 CU serving, 14 MU memory · fit 100% on these chips   │
│ Risk: about 1 fault a year · Oversight [25 50 75 100]%                 │
│ Logs: 2 tools units this week · Handles: batch scheduling ✓ (60; 71)   │
│ [ Compare candidates ]  [ Train a specialist ]  [ Pause ]  [ Remove ]  │
└────────────────────────────────────────────────────────────────────────┘
```

- An unproven dimension shows "unproven — run <suite>" with a link to evaluate.
- **Compare candidates** opens Compare with the columns pre-weighted for this slot.
- **Train a specialist** opens Develop with the slot's weights pinned as the project objective, using
  the existing pinned-objective flow, so the result is tested against this job. From 1.4, law tiers
  can be pinned the same way (alignment and robustness targets, protection).
- From 1.4 the card gains a Governance row: effective alignment, corrigibility, autonomy, corruption,
  the Protected badge and next week's corruption forecast (1.4 §11.2).

This is the core loop of the expansion:

> a system shows a need → design a model for it → prove it → assign it → watch the system improve.

### 6.3 Fleet
One table of every model version: where it is deployed (products, slots, agents, canaries), what it
earns or saves each week, what it costs to run, its risk, its incidents, its corruption, and the
evidence it holds (1.1 §10.4). Replace, roll back and remove from here. The Corruption column shows
"—" until containment arrives in 1.4. Fleet is the answer to "what are my models doing?", which the
game cannot answer in one place today.

### 6.4 Things that keep it fast
- **Next decision keeps working.** Release 1.1 turns the decision clock into a registry of stop
  rules (`DECISION_STOP_RULES`); every later system registers its rules there and adds Results
  entries derived from saved records (1.1 §10.6–10.7, X-11). A player should be able to run every act
  mostly from Next decision and Results.
- **Standing orders.** Renewals, reorder points, overhaul thresholds and energy contracts are set
  once. A qualified slotted model runs them through the automation hook (section 2.4).
- **Plan week grows tabs**: people, compute, energy, materials. One Apply.
- **All menus becomes a command palette** over features, actions and named things (a site, a model,
  a contract).
- **Preview before commit everywhere**, with queued changes that can be withdrawn. Automated
  commands are queued changes like any other.
- **Scale shifts collapse detail.** When the home scene rises a level, the level below becomes a
  summary row with its bottleneck; the detail is one click away, not always on screen.

---

## 7. System by system

Each entry: the release, what the player decides, its model socket (reads, slots, gate,
write-back), where it lives in the interface, and what already exists.

### 7.1 Research eras, trials and intellectual property (1.2; all seven eras live since alpha.16, X-04 closed)
- **Decides:** which technologies to fund; which experimental technology to prove with which method
  (Pilot, Controlled, Replication) on which exact model; what to patent and license.
- **Reads:** the frontier report (eight dimensions computed from the exact version); the tested skill
  for a trial; the design receipt (parameters, context, architecture) to judge which era a model is
  sized for.
- **Slot:** research assistant (1.1). Technology `auto3` raises its cap from 20% to 40% of ordinary
  research work when the assigned model's frontier report shows scientific problem-solving and
  reliability and control of at least 55 (1.2 §11.9, applied to the 1.1 slot: X-10).
- **Gate:** era 2 by prerequisites; era 3 by `frontier2` (report average ≥ 4000 on an era-2-sized
  model, plus tier H2: 64 CU of installed racks behind fast fabric at one location); eras 4–7 by a
  qualified report (every dimension ≥ 6500, average ≥ 7200) and hardware tiers H3–H7. An experimental
  technology needs an accepted trial, one attempt per model fingerprint, method and technology.
- **Writes back:** new design values (state-space and neuro-symbolic attention, episodic and
  world-state context, a reinforced objective, more state slots and passes, a 1,024,000M Frontier
  family cap) and modifiers frozen into new design receipts; research never rewrites existing models
  (1.2 §2).
- **Where:** Research → Discoveries (era selector above the existing lanes), Challenges, Patents &
  licensing, Consortiums; Models → Sandboxes & trials.
- **Exists:** 68 discoveries in five lanes, which become era 1; programs, challenges, applications,
  four-week project licences to rivals (kept unchanged).
- **Ports:** 1.2 maps all 250 Standalone technologies: 31 kept for eras 2–3, 31 merged into existing
  discoveries, 9 cut, 179 deferred (23 to 1.3, 121 to 1.5, 35 to 1.7). The full port adds 210 nodes
  to the 68, so the finished tree has 278, not 250 (1.2 §20 D2). Patents cost 40% of the technology
  fee (at least $500) and last 156 weeks; licences pay weekly royalties for up to 26 weeks and give
  the licensee research progress. Patents are non-exclusive (R2-Q4).

### 7.2 Finance (1.1)
- **Decides:** term loans (52 or 104 weeks), four equity rounds (seed $125,000 to industrial
  $40,000,000), dividends.
- **Reads:** the best published model's capability mean and public trust set the valuation; trust
  and recent unsafe-answer incidents set the loan rate (5% to 30%).
- **Slot:** none.
- **Gate:** an equity round needs a released model with a capability report that has served paid
  accounts for 4 consecutive weeks (later rounds an advanced report); a loan needs positive margin and
  is limited to the lower of $100M, 26 weeks of recurring revenue and 70% of a year's margin.
- **Writes back:** the training budget; a covenant (trust below 35% for 4 weeks raises the rate once)
  that makes risky deployments expensive.
- **Where:** Company → Finance (Loans; Equity & dividends).
- **Exists:** the ledger, and the emergency loan of the cash-crisis window, which is kept and now
  stores what it will repay. Dividends are blocked while any loan is open, and an emergency loan is
  refused within 8 weeks of a dividend.

### 7.3 Public trust and incidents (1.1)
- **Decides:** which models serve which products, whether to run a support agent and a service
  monitor, how to respond to an incident (investigate with ML staff, or compensate for twice the
  response cost).
- **Reads:** per request, the served model's unsafe compliance (or its guardrail), confident errors,
  false refusals and reliability, times the product's sensitivity, less the monitor's coverage.
- **Slots:** support agent, service monitor.
- **Gate:** none (a consequence system). Exposure starts 4 weeks after a company's first recurring
  revenue.
- **Writes back:** investigated incidents become `incident-cases` behaviour data, packaged and
  prepared like any dataset; trust feeds conversion, churn, loan rates and equity valuation.
- **Where:** Company → Public trust; alerts in Results.
- **Exists:** market trust, guardrails, policy holdouts, canary stops. Public trust **is** the
  existing `markets.companyTrustBps`, not a second number (1.1 §16 D9).
- **Incident types:** four (unsafe answer, confident error, over-refusal, service failure), because
  the Original measures nothing about privacy or fairness (1.1 §16 D4). Release 1.4 adds an
  `integrity` incident when a model goes rogue (X-16). Incidents are drawn each week with a seeded
  draw and the expected rate is shown everywhere (R1-Q2, open).
- **Monitoring level** is not a setting: from 1.4 a company is *enhanced* in a week when its service
  monitor covered at least 80% of its served exchanges (1.4 §18 D8).

### 7.4 Chips and fabs (1.3)
- **Decides:** a custom chip's native precision (BF16, FP8, INT4) and expert routing (0, 8, 16);
  build a pilot fab ($300,000, 2 racks a week) or an advanced fab ($1,200,000, 6 racks a week); batch
  size; license a design to a rival.
- **Reads:** a model's precision, context window and expert count against the chip. Fit =
  precision × context × experts; work on a custom-chip pool runs at the chip's multiplier × fit, and
  below 40% the pool refuses the model. This link is missing in the Standalone and is the release's
  main addition. It applies to custom chips only (R3-Q1, open).
- **Slots:** design co-pilot, yield controller, fab automation.
- **Gate:** robots on a fab run only under a fab-automation model that holds a qualified `factory`
  sandbox run of that exact version; the robot boost comes from that run (up to +65% throughput with
  research).
- **Writes back:** "design a chip for your models, or models for your chips": the chip decides which
  models are cheap to serve and train.
- **Where:** Infrastructure → Chips & fabs (Design, Fabs, Licensing).
- **Exists:** chip design, prototype, foundry batches, successors, hardware sales. Owned fabs make
  racks of the company's own validated designs at 47.5% of the foundry price. Fabs use no materials
  until 1.5 (1.5 §17 D2). Licences are unique per design fingerprint and licensee.

### 7.5 Energy and reliability (1.3)
- **Decides:** spot or a fixed contract of 13, 26 or 52 weeks; overhaul now or later; a standing
  overhaul threshold.
- **Reads:** planning, tools and reliability of the slotted models.
- **Slots:** grid dispatcher, maintenance planner.
- **Gate:** an expanded-capabilities report on the exact version for each slot.
- **Writes back:** the energy price and uptime bound what a training run costs and whether it
  finishes on time.
- **Where:** Infrastructure → Energy; Hardware → Reliability.
- **Exists:** per-site power and cooling, regional tariffs, upkeep.
- **Energy is priced, not rationed.** A shared weekly spot index (seasonal table, a 37-week shock
  cycle, seeded noise) applies to the electricity share (60%) of owned variable work and half of fab
  upkeep, times a regional basis. Site power envelopes already limit capacity, so there is no energy
  grant (1.3 §17 D1). Whether war production follows the same rule is open (X-08).
- **Reliability:** each rack and fab has a condition that wears 1–3 points a week by load and derates
  capacity to 100, 80, 55 or 25%; overhauls take one week.

### 7.6 Sites, regions and selling compute (1.3; hosting gate 1.4)
- **Decides:** where to build (eight world regions with their own energy basis, power, cooling and
  overhead), whether to build a campus (four times the space, power and cooling), how much capacity
  to sell.
- **Reads:** serving cost per region; chip fit for tenant work.
- **Slot:** capacity planner.
- **Gate:** from 1.4, hosting needs certification in that jurisdiction (1.3 §17 D2; scope open,
  R4-Q2).
- **Writes back:** documents logs ("regional demand data").
- **Where:** Infrastructure → Sites & regions (map); Market → Cloud & API sales.
- **Exists:** facilities, two regions, relocation, retrofits, assured API capacity, batch inference.
  Limits rise to 10 sites and 160 racks. Cloud sales are tenders (five templates, shared with rivals)
  and a shared spot market; tenant work runs only on owned pools and after the company's own products.

### 7.7 Supply chain (1.5; Act V)
- **Decides:** buy construction kits and fabrication substrate on the spot market or under supplier
  contracts; build mines and refineries; ship between regions; set reorder points; buy, control or
  rescue suppliers.
- **Reads:** planning, tools and reliability of the slotted models.
- **Slots:** site operator (per region and commodity, including a supplier the company controls),
  freight router.
- **Gate:** autonomous extraction needs a qualified `extraction` run; procurement automation a
  qualified `logistics` run, each of the exact version.
- **Writes back:** materials gate sites, fabs and megaprojects; operational logs.
- **Where:** Infrastructure → Supply chain; holdings in Company → Finance.
- **Exists:** nothing beyond delivery lead times. Materials arrive in 1.5, so the supply chain belongs
  to Act V, not Acts III–V (1.5 §17 D2). Two commodities in eight regions, sixteen finite deposits,
  28 freight lanes, sixteen supplier firms with their own treasuries. Construction waits for
  materials rather than refusing to start (R5-Q2, open).

### 7.8 Sandboxes, agents and robots (1.3 owns sandbox runs)
- **Decides:** which environment to qualify which exact model in, at which review level.
- **Reads:** a task-weighted skill mix, the environment's metric skill and the planning score; control
  from reliability and confident errors.
- **Gate:** a run is **qualified** when at least 70% of its cases are useful, it has no violations and
  its control meets the environment's target. The result is fixed per model fingerprint, environment
  and review level, so it cannot be re-rolled (1.3 §5.1, §7.6).
- **Writes back:** reviewed run data exported as datasets; the evidence later slots require.
- **Where:** Models → Sandboxes & trials.
- **Exists:** agent workflows with permissions, verification and recovery.
- **Ownership:** release 1.3 owns the sandbox run (records in `models`, owned by the lab module) and
  ships the `factory` environment; 1.5 adds `research`, `logistics`, `extraction`, `planetary` and
  `orbital`; 1.7 uses `orbital` (X-03). Release 1.2 ships the panel with trials and a locked
  sandboxes card. Whether 1.2's trials share the same record type is open (R3-Q7). Self-improved
  candidates are not scheduled by any release.

### 7.9 Governments, law, procurement and intelligence (1.4)
- **Decides:** which charter to train into the next model, whether to audit it, where and when to
  certify, which tenders to bid on and at what price, which consortium to join, which reports on
  rivals to buy.
- **Reads:** effective alignment and robustness, protected status, corruption.
- **Slots:** policy analyst (also lowers certification fees by up to 30%), intelligence analyst.
- **Gate:** certification levels. Level 1 "Assured deployment": alignment ≥ 70 and robustness ≥ 55
  after corruption and a workload-slices report ($1,000 per model per jurisdiction). Level 2
  "Frontier assurance": alignment ≥ 90, robustness ≥ 65, protected, corruption ≤ 10 and enhanced
  monitoring ($2,000).
- **Writes back:** law tiers become pinned objectives in Develop; analyst logs.
- **Where:** World → Governments & law; Market → Contracts & tenders; Research → Consortiums;
  Market & rivals → Intelligence.
- **Exists:** nothing. Four jurisdictions (Atlantic Republic, Pacific Commonwealth, Continental Union,
  Southern Federation) are population shares of every market, not places customers live. A product
  without a certificate loses up to 45% of new customers in a jurisdiction above level 0. Law levels
  move with world pressure and are announced ahead. Each jurisdiction opens a public tender every 13
  weeks; two consortiums match research work for certified frontier-class models.

### 7.10 Containment and factions (1.4)
- **Decides:** which models to protect (by training them to the protection thresholds), which to
  keep out of autonomous work, the defender's compute, when to take a model offline and restore it,
  which faction to open a channel with, whether to fund a rival's defence programme.
- **Reads:** the full effective profile and corruption of every exposed model. Products, contracts,
  agents, slots, the research assistant and tender programmes all expose a model; only *operating*
  exposure (agents, slots that act, tender delivery) carries autonomy stress (1.4 §18 D3).
- **Slots:** defender, envoy.
- **Gate:** restoring a model needs a current governance audit ("a clean evaluated version"); it costs
  $500 plus $50 per corruption point and takes the model offline for two weeks (1.4 §6.8).
- **Writes back:** corruption forces retraining and safer designs; a rogue model becomes an integrity
  dataset for the next chartered run.
- **Where:** World → Safety & containment (Threat, Defender, Factions, Collective defence).
- **Change from the Standalone:** faction diplomacy there is a cash fee against the faction's own
  alignment. Here an accord is negotiated by a slotted envoy at no cash cost, and its terms and its
  pull on the faction's alignment depend on that model's alignment and strategy. A rival's aid to the
  shared crisis ledger depends on its own slotted defender.

### 7.11 World crises and the Machine War (1.6)
- **Decides:** crisis focus; which slots answer which front; whether to take a rogue model's source
  offline; in war: allegiance, postures (hold, or advance into a neighbouring theatre, at most three
  advances), production, civic orders, diplomacy, peace.
- **Reads:** defender, policy analyst, envoy and 1.3 operations fits against the four front kinds;
  the commander's effective strategy, autonomy, reasoning and alignment; which model went rogue.
- **Slots:** commander, logistics; the 1.4 envoy negotiates.
- **Gate:** a governance audit for each war slot.
- **Writes back:** war demand and defence tenders; war logs; the war outcome that release 1.7 reads.
- **Where:** World → Crises & war.
- **Change from the Standalone:** the board keeps its map (as six theatres), forces, polities,
  diplomacy and civic protection, but movement becomes postures that a commander model can take over,
  and the war economy becomes the company's own ledger and its 1.3/1.5 industry (1.6 §0, answering
  this document's question 4). A compromised commander defects with a theatre.

### 7.12 Planetary network and megaprojects (1.5)
- **Decides:** regional buildings (ten kinds), links (three kinds), megaprojects (four), continuity
  agreements.
- **Reads:** long-horizon planning and reliability of the project director.
- **Slot:** project director; the 1.3 capacity planner renews continuity agreements.
- **Gate:** the director's exact version must hold a qualified `planetary` run, and an `orbital` run
  for the orbital megaprojects; replacing it with an unqualified model pauses megaproject work
  (1.5 §8.4; evidence per model, not per company: 1.5 §17 D4).
- **Writes back:** planetary compute, research and data points, construction capacity, orbital cargo.
- **Where:** World → Map, World → Megaprojects.

### 7.13 Space (1.7)
- **Decides:** when to open space, which destination (orbit, moon, Mars, with 4, 3 and 2 settlement
  slots shared by every company and polity), what to build at a colony, local logistics.
- **Reads:** autonomy under communication delay: the mission-autonomy fit is reduced by the
  destination's delay in weeks and the model's autonomy; it sets arrival chance and colony yield.
- **Slot:** mission autonomy.
- **Gate:** a governance audit and a qualified `orbital` run of the exact version; moon and Mars need a
  model, orbit does not; Mars also needs an era-7 technology.
- **Writes back:** off-world training compute and observation data (multimodal and reasoning).
- **Where:** World → Space.
- **Change from the Standalone:** space is reachable there only after a Machine War. Here it is the
  normal Act VI, with a postwar variant. Off-world, enhanced monitoring cuts corruption gain to 80%
  rather than 60% (1.7 §18 D3).

### 7.14 Singularity and endings (1.7)
- **Decides:** which path to commit the company to (Humanity, Machine, Coexistence), which model
  commands it, how much research compute to commit.
- **Reads:** the command model's effective statistics and corruption; the history of the whole
  fleet.
- **Slots:** one command-model slot per path; only the committed path's slot is in play.
- **Gate:** eligibility per path: Humanity needs a protected model with alignment ≥ 90; Machine any
  audited model, whose quality decays with corruption; Coexistence alignment ≥ 65 and a calm world.
- **Writes back:** nothing. The ending is a **fleet verdict**: a summary of the fleet the player
  built, including rogue and restored models and the company goals achieved.
- **Where:** World → Singularity.
- Rival emergence starts 12 weeks after Act VI opens whether or not the player commits. Endings do not
  stop the game; it continues in an epilogue (R7-Q2, open).

---

## 8. Rivals play by the same rules

Rivals already queue ordinary commands through the same engine. The expansion extends that: rivals
fill slots with their own frozen model versions, need the same evidence, face the same incidents,
corruption and certification, and can enter a cash crisis and recover or fail. Two consequences:

- **Rival intelligence** becomes meaningful. What a rival has slotted where, and how good it is, is
  information worth paying for (1.4).
- **Deals matter more.** Selling racks, licensing research and chips, and funding a rival's defence
  programme strengthen a competitor under the same rules that constrain the player.

**Crisis rules.** Release 1.1 brings rivals under the four-week recovery window, the emergency loan
and bankruptcy; a rival in crisis cuts costs in a fixed order through ordinary commands (1.1 §9).

**How rival behaviour is extended. Proposal (X-06).** Only the markets module may propose rival
commands, in the plan phase (`src/core/engine.ts:237-247`), so rival behaviour cannot live in the new
modules. `src/modules/rivals.ts` gets an ordered list of plan steps; each release registers its own
steps (as 1.3's `rival-industry.ts` and 1.5's `rival-supply.ts` already propose); every step
proposes through the existing `propose`, with the same validation, quotes and budget reserve, and
each release states its per-week limit. The planner's owner list includes every module whose commands
rivals use (fleet, industry, world). Rival research keeps its fixed priority lists and gains 1.2's
fallback (the cheapest available technology on a track that fits the rival's tactic); later releases
append their ids.

**Recorded gaps.** Several releases defer a rival ability to a later release that does not take it
up: auctions of a bankrupt rival's assets, rival fabs, rival mines, megaprojects and supplier
control, rival envoys, rival orbital ports, and whether rivals can reach the era-3 hardware tier.
Rivals also only defend in war. These are listed together as X-15.

---

## 9. Engine changes the expansion needs

The engine has constraints that the expansion must lift deliberately, not work around. The release
specifications found more of them than the first version of this document.

| Constraint today | Where | Change | Release |
|---|---|---|---|
| Nine fixed state slices, one owner each, listed in two places | `src/core/engine.ts:54`, `src/core/validation.ts:85` | One exported `SLICE_KEYS` list. Add `fleet` (slot assignments, receipts, incidents, automation log; 1.1), `industry` (fabs, energy, condition, cloud market, supply; 1.3) and `world` (governments, containment and corruption, crises, war, space, singularity; 1.4). Twelve slices. Module order `company, compute, fleet, industry, world, lab, research, products, agents, markets, campaign` (X-12). | 1.1, 1.3, 1.4 |
| Three work categories: serving, development, research | `src/core/resources.ts` | Keep three. Slot work is serving work tagged `operations`, counted separately for the planner. A fourth category would change the `allocate_compute` payload, the Studio plan and every rival proposal, and would make the player pre-split serving between customers and slots (1.1 §16 D1). | 1.1 |
| Only company and compute may grant resources | `src/core/engine.ts:59` | `industry` grants materials from 1.5, after company and compute, by a fixed rank. Energy is priced, not granted (1.3 §17 D1). | 1.5 |
| Only the markets module proposes commands, and only for rivals | `src/core/engine.ts:237-247` | Rivals: an ordered list of plan steps (section 8). The player's automation: a post-phase hook that queues ordinary, admitted, withdrawable commands, like `advanceDevelopmentPlans` (1.1 §16 D7). | 1.1 |
| Evaluation suites and research evidence gates are hard-coded per id | `src/modules/lab-evaluation.ts:76-115`; `researchEvidenceGate` in `src/modules/research.ts` | Research gates become typed data (1.2 implementation step 5). A new suite still needs a lab branch (1.4 §18 D7): `frontier-capability-1` (1.2), `governance-audit-1` (1.4). | 1.2, 1.4 |
| Content validation checks an exact set and count of research ids and caps racks and sites | `src/content/validate.ts:343-355`, `:277-278` | Validate research content by bounds, not literal lists (1.2); raise the caps to 160 racks and 10 sites (1.3). | 1.2, 1.3 |
| The decision clock is one function | `src/core/decision-clock.ts:81-146` | A registry of stop rules that each system adds to (1.1 §10.6, X-11). | 1.1 |
| No way to convert older saves | `src/core/snapshot.ts` | One migrations table (`migrateState`, `docs/validator-audit/PLAN.md` batch 0); each release adds a step that fills its new fields before validation, instead of optional fields or decoder defaults. Open (X-09). | 1.1 |

Also needed, in order:

1. **Slot framework** in the `fleet` slice: the schema of section 3.2, assignment commands, weekly
   resolution, receipts, logs, incidents, the automation hook.
2. **Shared screens**: `SystemWorkspace`, the slot card, Fleet.
3. **Home-scene altitudes** beyond the studio: campus (1.3), region map (1.4), planet view (1.5),
   orbit view (1.7), through one `homeSceneAltitude(state)` selector that each release extends.
4. **Stop rules and Results entries** per system, registered rather than hard-coded.
5. **A balance table per system in `src/content/`**, with tests that assert relationships, not
   literal numbers.
6. **Act boundaries** as selectors (`isActComplete`), defined by the release that ships each act
   (1.3 for II and III, 1.4 for IV, 1.5 for V).

What the foundation work provides so far: commands that fail are isolated; queued changes can be
withdrawn; a cash crisis is recoverable; one-shot seeded draws, with the week in the key for weekly
randomness; and a late-game week less than half as slow as before. Still to come from the
foundation plan: the 1.0 fresh start that removes historical rule branches, save-size limits, and
validators that check bounds rather than today's tables (`docs/validator-audit/PLAN.md`), which every
release relies on.

---

## 10. Build order

Each release ships one chapter with a guided first run, at least one slot added or upgraded (1.2
§20 D6), stop rules, rival parity for what it adds (or a recorded gap), and a scripted long-campaign
test with size and speed budgets.

| Release | Contents | Slots | Notes |
|---|---|---|---|
| 1.1 | Slot framework, Fleet, `SystemWorkspace` and slot card; term loans, equity rounds, dividends; public trust and four incident types; rivals under the cash-crisis rules; stop-rule registry; automation hook | Research assistant (moved into a slot), data curator, support agent, service monitor | Its first four commits fix today's code and can ship alone. Assumes the 1.0 fresh start (X-09). |
| 1.2 | Research eras 2–3 (31 technologies), the frontier capability suite, era gates and tier H2, trials, patents and licences; the content table for all seven eras | Upgrades the research assistant | Maps all 250 technologies but implements 31: 179 are deferred to 1.3 (23), 1.5 (121) and 1.7 (35). |
| 1.3 | Chip and model fit, owned fabs, energy market, reliability, eight world regions and campus sites, cloud sales, sandbox runs and robots, chip licensing; Acts II and III | Design co-pilot, yield controller, fab automation, grid dispatcher, maintenance planner, capacity planner | Owns the sandbox mechanism (X-03). |
| 1.4 | World workspace, governance profile (charter and audit), governments and law, certification, tenders, consortiums, containment and corruption, factions and accords, collective defence, rival intelligence | Policy analyst, defender, envoy, intelligence analyst | Adds the hosting gate deferred by 1.3. |
| 1.5 | Commodities and regional markets, extraction and refining, freight, suppliers and equity holdings, planetary network, megaprojects, regional events and continuity, four sandbox environments | Site operator, freight router, project director | Research eras 4–7 shipped in 1.2 (alpha.16, X-04 closed). |
| 1.6 | Crisis fronts and stability; the Machine War branch (theatres, postures, production, civic orders, diplomacy, peace) | Commander, logistics (envoy negotiates) | |
| 1.7 | Act VI, space (three destinations, colonies, missions), singularity paths, five endings and the fleet verdict, campaign length | Mission autonomy, three command models | Era 7 shipped in 1.2 (alpha.16, X-04 closed). |

1.1 comes first because it is the spine. Everything after it is content on a known pattern.

---

## 11. Open questions

The full list, with options, recommendations and costs, is
[docs/expansion/DECISIONS.md](expansion/DECISIONS.md). The ten to settle first:

1. One money conversion and a price ladder by act (X-01) — proposed in section 4.1.
2. One slot schema (X-02) — proposed in section 3.2.
3. How saves cross releases: migrations table or fresh start (X-09).
4. Common model statistics and where corruption lives (X-05) — proposed in section 3.4.
5. Who builds research eras 4 to 7 (X-04) — closed: all seven eras shipped in 1.2 (alpha.16).
6. Which release owns sandboxes (X-03) — proposed: 1.3.
7. What opens Act III (X-07).
8. Incidents as a seeded weekly draw (R1-Q2).
9. How rival behaviour is extended (X-06) — proposed in section 8.
10. Whether energy is priced or rationed for war production (X-08).

The first version of this document asked five questions of its own. Their status:

1. **How many slots can one model fill?** Any number, each paying its own running cost (1.1 §15 Q5;
   adopted).
2. **Does an empty slot ever beat a bad model?** Yes: parity is at fit 40 and a weaker model does
   less than parity; an empty slot adds nothing (1.1 §16 D2; adopted).
3. **Real time or turn based in the late game?** No specification addresses it. Proposal unchanged:
   keep the clock and lean on Next decision, with a longer default run in later acts (DD-3, open).
4. **How much of the Machine War board survives?** Answered by 1.6 §0 (section 7.11; adopted).
5. **Existing endings.** They become company goals, and a Classic length option keeps today's
   shorter game (1.7 §0; adopted).

---

## 12. Changes in this revision

Positions taken from the release specifications, each with its decision id. "Adopted" means adopted
pending the author's confirmation.

| Change | Where in this document | Decision |
|---|---|---|
| Slot work is serving work tagged `operations`, not a fourth compute category | 3.3, 9 | R1-D1 |
| An empty slot adds nothing; slot output is measured against parity at fit 40 | 2.1, 3.3 | R1-D2 |
| Corruption arrives with containment in 1.4; 1.1 ships a hook that returns 0 | 3.3, 6.3 | R1-D3 |
| Four incident types until privacy and fairness can be measured; 1.4 adds `integrity` | 7.3 | R1-D4, X-16 |
| Oversight is a share (25–100%), not a number of staff points | 3.2 | R1-D5 |
| Slot effects are published by the fleet module and applied by each slice's owner | 3.3 | R1-D6 |
| Automation is an engine hook that queues ordinary, withdrawable commands | 2.4, 9 | R1-D7 |
| Support agent renews business licences; service monitor promotes canaries and investigates incidents | 3.5 | R1-D8 |
| Public trust is the existing market trust number | 7.3 | R1-D9 |
| Next decision becomes a registry of stop rules, used by every release | 6.4, 9 | R1-D11, X-11 |
| One slot schema with scope, evidence-gate list, `planning` and governance dimensions, `operating` flag, `effect` unit (proposal) | 3.2, 3.4 | X-02 |
| The 1.4 governance statistics are the common model statistics of 1.4–1.7; corruption is stored in `world` (proposal) | 3.4 | X-05 |
| One money conversion (×100) and a ladder factor per act (proposal) | 4.1 | X-01, R2-Q6, R6-Q7, R7-Q8 |
| Release 1.3 owns sandbox runs; 1.5 adds environments | 7.8, 10 | X-03 |
| Rival behaviour extended through an ordered list of plan steps in the rival planner (proposal) | 8 | X-06 |
| The 1.2 assistant upgrade raises the 1.1 slot's cap | 7.1 | X-10 |
| Slice list as one constant; module order fixed | 9 | X-12, R3-D6 |
| One region map of eight world regions coloured by jurisdiction | 5.2 | X-13 |
| Phone bar change ships with the World workspace in 1.4 | 5.4 | X-17 |
| Era 2 opens by prerequisites, era 3 by an unqualified report, eras 4–7 by a qualified one | 2.2, 7.1 | R2-D1 |
| The finished research tree has 278 nodes; size caps matter only from `arch3` | 7.1 | R2-D2, R2-D3 |
| Each release adds or upgrades at least one slot (was: at least two) | 10 | R2-D6 |
| Consortiums ship in 1.4; deferred era-2/3 technologies show as Planned | 7.1, 7.9 | R2-D5, R2-D8 |
| Energy is priced, not granted; materials are granted from 1.5 | 7.5, 9 | R3-D1 |
| Hosting certification belongs to 1.4 | 7.6 | R3-D2 |
| Fabs have a second slot (fab automation) for robots | 3.5, 7.4 | R3-D3 |
| The maintenance planner weights reliability | 3.5 | R3-D5 |
| Slot output scales with granted compute; multiplier slots use the curve alone | 3.3 | R4-D2 |
| Products, contracts, agents and tenders also expose a model; only operating exposure stresses it | 7.10 | R4-D3 |
| Factions get an envoy slot, reused as the war negotiator | 3.5, 7.10 | R4-D6 |
| Two further engine constraints: rival commands only from the markets module; suites are lab branches | 9 | R4-D7 |
| Enhanced monitoring is a fact about monitor coverage, not a toggle | 7.3 | R4-D8 |
| The supply chain belongs to Act V | 7.7 | R5-D2 |
| Megaproject evidence is the director's exact version | 7.12 | R5-D4 |
| Holdings link to the site-operator slot in Supply chain | 5.2 | R5-D5 |
| The Machine War keeps theatres, forces, polities, diplomacy and civic orders; movement becomes postures | 7.11 | R6-D1 |
| War adds commander and logistics slots; it can start in Act IV, fronts begin in Act V | 3.5, 4 | R6-D2, R6-D3 |
| One command-model slot per singularity path | 3.5, 7.14 | R7-D1 |
| The three existing endings are called company goals; Classic length keeps the short game | 4 | R7-D2 |
| Off-world, enhanced monitoring is weaker | 7.13 | R7-D3 |
| Act end conditions, Machine War triggers and industrial activation taken from the specs | 4 | — |
| Build order lists slots per release; the deferred technologies and eras 4–7 shipped in alpha.16 | 10 | X-04 (closed) |
