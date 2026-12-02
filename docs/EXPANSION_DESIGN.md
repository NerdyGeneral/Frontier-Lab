# Frontier Lab expansion design

Status: design for discussion. No expansion code exists yet.

This document describes how the content of *Frontier Labs — Standalone Edition* (1.14.0-alpha.1)
comes into Frontier Lab, what the interface looks like when it does, and the rule that keeps every
system tied to AI development. It is written against the 1.0 foundation work on this branch.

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
| **Feed** | Inputs that make a better or cheaper model | Data, compute, chips, energy, materials, talent, research |
| **Prove** | Evidence that a specific version can be trusted with a job | Evaluations, trials, sandboxes, challenges, certification |
| **Deploy** | Places an exact version does work | Products, contracts, and model slots in every operating system |
| **Consequence** | What deployment causes | Revenue, trust, incidents, regulation, containment, world state |

Four mechanics apply the rule everywhere.

### 2.1 Model slots
Every operating system has one or more slots that take an exact, evaluated model version. The slot's
output comes from the skills that slot weights, the model's behaviour profile, and what the model
costs to run on the hardware at that site. An empty slot runs at a human baseline using staff points.
Different slots weight different skills, so the player needs a fleet of specialists, not one large
model. Section 3 specifies slots.

### 2.2 Evidence gates, not cash gates
A scale-up step needs proof from a suite or sandbox relevant to that step. Cash still matters, but
cash alone never unlocks autonomy. Examples: an autonomous mine needs a qualified extraction sandbox
run; top-tier government procurement needs certification at that jurisdiction's law tier; an era of
research needs a qualified frontier report on a model sized for that era.

### 2.3 Write-back
Each system returns something to model development, so the design studio always has a new reason to
train a new version.

| From | What comes back |
|---|---|
| Operations of any slotted system | Operational logs that become domain datasets with coverage in that domain |
| Chips, memory fabric, energy price | Hard limits on what can be trained and served, and at what cost |
| Laws and certification tiers | Alignment and robustness thresholds that shape the model's charter |
| Deployed autonomy | Corruption pressure that resilience design must answer |
| Incidents | Failure cases that become evaluation suites and training data |
| Consortiums, megaprojects, off-world compute | Research output and training capacity |

### 2.4 Automation is the reward
A model in a slot can also take over that system's routine decisions (reorders, renewals, maintenance
scheduling, freight routing) at a quality set by its planning and tool skills. This generalises the
existing delegated development plans. Better models mean less micromanagement, which is what keeps a
planet-scale late game playable, and it makes the player's own progress in AI the thing that changes
how the game feels to play.

### 2.5 Fixed while porting
Problems found in the Standalone that must not come across:

| Standalone behaviour | In the expansion |
|---|---|
| Layers are opt-in toggles; combined balance is unverified | Layers arrive as chapters, in order, always on |
| A price change bills the same week with churn capped at 65% | New price bills from the following week; churn is elastic and uncapped |
| Chip licences are unique by design *name* | Unique by design fingerprint |
| A disabled offer keeps every account forever | A paused offer loses accounts each week |
| Marketing and extraction both spend the same opening cash | One ledger, one settlement order, integer cents |
| Balance constants are compared by equality when validating saves | Saved records store what was paid; validators check bounds |
| Rivals do not own facilities or buy continuity | Same rules for rivals (section 8) |

---

## 3. Model slots

### 3.1 What exists to build on
The Original already has one slot in everything but name: the research assistant
(`ResearchAssistant` and the `configure_research_assistant` command in
`src/contracts/wave4-research.ts`, logic in `src/modules/applied-research.ts`). A `SystemRollout`
(run supervisor, capacity forecast, cost accounting) is the paid install step that makes a capability
available; it does not hold a model. The slot framework generalises the first and keeps the second as
the install step. It also absorbs the Standalone's eight "Applied Intelligence" roles.

### 3.2 Definition
A slot is declared in content:

| Field | Meaning |
|---|---|
| `id`, `system`, `name` | Which system it belongs to and what it is called |
| `weights` | How much each skill or frontier dimension matters to this job (sums to 100) |
| `safetySensitivity` | How much the behaviour profile matters; drives incident risk and review cost |
| `requires` | Evidence gate: a suite, a sandbox environment, a certification tier, or none |
| `installStep` | The system rollout that must be completed first, if any |
| `baseline` | Output of an empty slot, in staff points of a named role |
| `automates` | The routine decisions a slotted model may take over, each with a minimum planning score |
| `logs` | The dataset domain its operation produces, and the rate |

An assignment is state: `{ slotId, siteId?, modelId, reportId, assignedWeek, oversight }`, where
`oversight` is how many staff points per week review the model's work.

### 3.3 What a slot computes each week
- **Fit** = weighted mean of the model's scores on the slot's weights, reduced by corruption.
- **Output** = baseline × a curve of fit (below baseline when fit is poor, well above when strong).
- **Running cost** = the model's serving work and memory on that site's hardware, taken from the
  same compute pools as products. A slot competes with customers for serving capacity.
- **Risk** = behaviour profile × `safetySensitivity` × (1 − oversight share). Risk produces
  incidents; oversight costs staff points.
- **Logs** = dataset units in the slot's domain, at a quality that tracks fit.
- **Automation** = for each routine decision the model qualifies for, the player may switch it to
  "handled by the model"; outcomes are then decided weekly at the model's planning quality and
  reported in Results.

Three rules keep slots honest:
1. An exact evaluated version is assigned, never "the latest". Replacing it is a decision.
2. Unreviewed self-improved candidates cannot be slotted anywhere.
3. A model in a slot is exposed: it accumulates corruption pressure like any deployed model.

### 3.4 Slot catalogue (first pass)

| System | Slot | Weights most | Automates |
|---|---|---|---|
| Research | Research assistant (exists) | Scientific problem-solving, reasoning | Queueing the next discovery |
| Data | Data curator | Documents, long context | Preparation and deduplication |
| Products | Support agent | Conversation, instruction following | Support budget |
| Products | Service monitor | Calibration, reliability | Canary stops, rollbacks |
| Chips | Design co-pilot | Coding, reasoning | — |
| Fabs | Yield controller | Tools, reliability | Batch scheduling |
| Energy | Grid dispatcher | Long-term planning, tools | Contract renewal, spot buying |
| Hardware | Maintenance planner | Planning, reliability | Overhaul scheduling |
| Sites | Capacity planner | Planning, tools | Rental and allocation |
| Supply | Site operator | Reliability, tools | Extraction rates |
| Supply | Freight router | Planning, tools | Routing and reorder points |
| Government | Policy analyst | Reasoning, alignment | — |
| Containment | Defender | Containment, alignment, strategy | Incident response |
| World | Commander | Strategy, autonomy, alignment | — |
| Megaprojects | Project director | Long-term planning, cross-domain | Stage sequencing |
| Space | Mission autonomy | Autonomy, reliability | Mission operations |

---

## 4. Campaign shape

Six acts. Each is introduced as a chapter with a guided first run (the existing journey pattern in
`src/core/studio-journey.ts`), and each raises the altitude of the home scene. The first two acts are
the game as it is today.

| Act | Home scene | What arrives | Act ends when |
|---|---|---|---|
| I Lab (exists) | Garage | Data, training, evaluation, first product | First sale |
| II Company (mostly exists) | Studio | Portfolio, team, finance, public trust, research eras 2–3, first slots | A sustained profitable product line |
| III Industry | Campus | Chips and fabs, energy, reliability, regions, cloud sales, robots, slots everywhere | An owned campus running slotted operations |
| IV Governance | Region map | Governments, certification, containment, factions, rival intelligence | Certified in two jurisdictions with a contained fleet |
| V Planet | Planet view | Supply ownership, planetary network, megaprojects, world crises | A megaproject completed |
| VI Frontier | Orbit view | Space, singularity paths, endings | An ending |

Notes:
- The existing ambitions (Frontier laboratory, Trusted platform, Essential specialist) become the
  Act II goals. They stop being endings and become the three ways into Act III.
- Machine War is no longer only a start-of-campaign scenario. A containment failure in Act IV or V
  can trigger it, and it can still be chosen as a scenario at the start.
- A cash crisis (the four-week recovery window from the foundation work) can happen in any act and
  uses the same rules.

---

## 5. Navigation

### 5.1 Principles
- Keep the six workspaces. Players already know them, and the code types every panel to exactly one
  workspace (`src/core/studio-navigation.ts`).
- Keep the workspace ids `projects`, `products` and `operations`. `models`, `market` and
  `infrastructure` are already panel ids and panel anchors win hash routing. Only the labels change.
- Add one workspace, **World**, when Act IV begins.
- A new section is a new panel. Sections appear when their act unlocks; a locked section stays
  visible in All menus with its requirement (existing `getStudioPanelLock`).
- One home scene, six altitudes. The isometric room is replaced in later acts by a campus, a region
  map, a planet and an orbit view, but the six stations keep their meaning at every scale.

### 5.2 Map

| Workspace (label) | id | Sections — **new** in bold |
|---|---|---|
| Studio | `studio` | Scene for the current act, next move, pinned work, **cash-crisis banner** |
| Models | `projects` | Develop, Models & evaluations, Datasets, Compare, Work queue, **Fleet**, **Sandboxes & trials** |
| Research | `research` | Discoveries **by era**, Programs, Challenges, Applications, **Patents & licensing**, **Consortiums**, Synthetic data |
| Market | `products` | Offers, Customers & briefs, **Contracts & tenders**, Release desk, **Cloud & API sales**, Market & rivals (+ **Intelligence**) |
| Infrastructure | `operations` | Team, Capacity, Hardware (+ **Reliability**), Sites & regions, **Energy**, Chips & fabs, **Supply chain** |
| Company | `company` | Finance (ledger, **loans, equity, dividends, holdings**), **Public trust**, Journal, Chapters & ambitions |
| **World** | `world` | **Map**, **Governments & law**, **Safety & containment**, **Crises & war**, **Space**, **Singularity** |

### 5.3 The six stations at every scale
| Station | Garage / Studio | Campus | Region and above |
|---|---|---|---|
| Data | Datasets | Data pipelines and logs | Regional data rights |
| Training | Develop a model | Training clusters | Planetary training capacity |
| Evaluation | Tests and reports | Sandboxes and trials | Certification and treaties |
| Team | People | Departments | Institutions |
| Compute | Racks | Sites, energy, chips | Networks, supply, orbit |
| Release | Products | Fleet and slots | Deployment across regions |

### 5.4 Phone
Today the bottom bar takes three rows (six workspaces plus four utilities). With a seventh workspace
it becomes one row: Studio, Models, Market, Infrastructure and **More**. More opens the existing All
menus sheet, which already lists every feature with search. Results and Save move into the header.

---

## 6. Workflow patterns

### 6.1 One screen template for every system
The Research workspace already has the right shape (`src/ui/studio-research-tree.tsx`): filters and
search, a list or map on the left, a detail on the right with tabs and one sticky action. It is not
reusable today. The expansion extracts it into a shared `SystemWorkspace`:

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
action are the existing `Quote` and `ActionControl` (`src/ui/components.tsx`), including the new
warning when an action would leave next week's bills unpaid.

### 6.2 The model slot card
A shared component used on every system's "Model slot" tab and in Fleet.

```
┌ Yield controller · Fab 2 ───────────────────────────────────────────────┐
│ Assigned: Atlas-Fab 3 (evaluated week 212)            Fit 78  ▲ +14     │
│ Tools ████████░░ 82   Reliability ███████░░░ 74   Reasoning █████░░░ 55 │
│ Output +31% over staff baseline · Running cost 6 CU, 14 MU              │
│ Risk low · Oversight 10 ML points / week                                │
│ Handles: batch scheduling ✓   rework decisions ✗ (needs planning 60)    │
│ [ Compare candidates ]  [ Train a specialist ]  [ Remove ]              │
└─────────────────────────────────────────────────────────────────────────┘
```

- **Compare candidates** opens Compare with the columns pre-weighted for this slot.
- **Train a specialist** opens Develop with the slot's weights pinned as the project objective, using
  the existing pinned-objective flow, so the result is tested against this job.

This is the core loop of the expansion:

> a system shows a need → design a model for it → prove it → assign it → watch the system improve.

### 6.3 Fleet
One table of every model version: where it is deployed (products, slots, agents), what it earns or
saves each week, what it costs to run, its risk, its corruption, and the evidence it holds. Retire,
replace and roll back from here. Fleet is the answer to "what are my models doing?", which the game
cannot answer in one place today.

### 6.4 Things that keep it fast
- **Next decision keeps working.** Every new system registers stop rules
  (`src/core/decision-clock.ts`) and Results entries (`src/core/studio-results.ts`). A player should
  be able to run every act mostly from Next decision and Results.
- **Standing orders.** Renewals, reorder points, maintenance windows and energy contracts are set
  once. A qualified slotted model can run them.
- **Plan week grows tabs**: people, compute, energy, materials. One Apply.
- **All menus becomes a command palette** over features, actions and named things (a site, a model,
  a contract).
- **Preview before commit everywhere**, with queued changes that can be withdrawn.
- **Scale shifts collapse detail.** When the home scene rises a level, the level below becomes a
  summary row with its bottleneck; the detail is one click away, not always on screen.

---

## 7. System by system

Each entry: what the player decides, its model socket (reads, slots, gate, write-back), where it
lives in the interface, and what already exists.

### 7.1 Research eras, trials and intellectual property (Acts II–VI)
- **Decides:** which technologies to fund across seven eras; which experimental methods to trial on
  which exact model; what to patent and license.
- **Reads:** science and planning dimensions; a trial's result is a property of the exact version.
- **Slot:** research assistant.
- **Gate:** an era opens with a qualified frontier report on a model sized for that era, plus the
  era's hardware tier.
- **Writes back:** architectures, design caps, new suites.
- **Where:** Research → Discoveries (era selector above the existing lanes), Challenges, Patents &
  licensing, Consortiums; Models → Sandboxes & trials.
- **Exists:** 68 discoveries in five lanes, programs, challenges, applications, licensing to rivals.
- **Ports:** eras 2–7 (to about 250 technologies), three trial methods, patents with terms.

### 7.2 Finance (Act II)
- **Decides:** loans, equity rounds, dividends, later holdings in suppliers.
- **Reads:** published evaluation evidence and product margin set the terms offered.
- **Slot:** none at first.
- **Gate:** an equity round needs a published report; a loan needs positive margin.
- **Writes back:** the training budget; covenants that limit risk-taking.
- **Where:** Company → Finance.
- **Exists:** the ledger, and the emergency loan that comes with the cash-crisis recovery window,
  which is the seed of this system.

### 7.3 Public trust and incidents (Act II)
- **Decides:** monitoring level, support spend, how to respond to an incident.
- **Reads:** behaviour profile × product sensitivity.
- **Slots:** support agent, service monitor.
- **Writes back:** incident cases become evaluation suites and training data.
- **Where:** Company → Public trust; alerts in Results.
- **Exists:** market trust, guardrails, policy holdouts, canary stops. No public opinion or incidents.

### 7.4 Chips and fabs (Act III)
- **Decides:** chip architecture, process, cores, memory, bandwidth, precision; build or buy fab
  capacity; sell or license designs.
- **Reads:** a model's precision, context and expert count must fit the chip it runs on. This link is
  missing in the Standalone and is the main addition here.
- **Slots:** design co-pilot, yield controller.
- **Gate:** factory automation needs a qualified factory sandbox run.
- **Writes back:** chips set training budget and serving cost.
- **Where:** Infrastructure → Chips & fabs.
- **Exists:** chip design, prototype, foundry batches, successors, hardware sales. No owned fab.

### 7.5 Energy and reliability (Act III)
- **Decides:** spot versus fixed energy contracts; maintenance policy; overhauls.
- **Reads:** forecasting and tool skills.
- **Slots:** grid dispatcher, maintenance planner.
- **Writes back:** energy price and uptime bound what a training run costs and whether it finishes.
- **Where:** Infrastructure → Energy; Hardware → Reliability.
- **Exists:** per-site power and cooling, regional tariffs, upkeep. No market, no failures.

### 7.6 Sites, regions and selling compute (Act III)
- **Decides:** where to build, what each site specialises in, how much capacity to sell.
- **Reads:** serving cost per region; latency fit.
- **Slot:** capacity planner.
- **Gate:** hosting in a region needs certification there.
- **Writes back:** regional demand data.
- **Where:** Infrastructure → Sites & regions (map); Market → Cloud & API sales.
- **Exists:** facilities, two regions, relocation, retrofits, assured API capacity, batch inference.

### 7.7 Supply chain (Acts III–V)
- **Decides:** mines and refineries, freight lanes, supplier contracts, ownership stakes.
- **Reads:** planning and reliability dimensions.
- **Slots:** site operator, freight router.
- **Gate:** autonomous operation needs a qualified extraction or logistics sandbox run.
- **Writes back:** materials gate fabs and megaprojects; operations logs.
- **Where:** Infrastructure → Supply chain; holdings in Company → Finance.
- **Exists:** nothing beyond delivery lead times.

### 7.8 Agents, sandboxes, self-improvement and robots (Acts III–IV)
- **Decides:** agent architecture and permissions, which environment to qualify in, whether to accept
  a self-improved candidate.
- **Reads:** frontier dimensions and the charter. The agent is the model.
- **Gate:** sandbox qualification (useful outcomes with no violations).
- **Writes back:** reviewed sandbox data; improved candidates; robot productivity.
- **Where:** Models → Sandboxes & trials; Market → Offers (Agents).
- **Exists:** agent workflows with permissions, verification and recovery.

### 7.9 Governments, law and procurement (Act IV)
- **Decides:** which jurisdictions to certify in, which programmes and tenders to pursue.
- **Reads:** alignment, robustness, protected status.
- **Slot:** policy analyst.
- **Gate:** certification tiers.
- **Writes back:** law thresholds drive charter choices; consortium research.
- **Where:** World → Governments & law; tenders in Market → Contracts & tenders.
- **Exists:** nothing.

### 7.10 Containment and factions (Act IV)
- **Decides:** monitoring, which models to protect, when to take one offline, accords with factions.
- **Reads:** resilience and cognition profiles; corruption.
- **Slot:** defender.
- **Gate:** restoring a model needs a clean evaluated version.
- **Writes back:** corruption forces retraining and safer designs.
- **Where:** World → Safety & containment.
- **Change from the Standalone:** faction and collective-defense diplomacy there is a cash fee
  against the faction's own alignment. Here an accord is negotiated by a slotted model, and its terms
  depend on that model's alignment and strategy scores.

### 7.11 World crises and Machine War (Act V)
- **Decides:** fronts, production, civic protection, diplomacy, peace terms.
- **Reads:** defender and commander quality; which model went rogue, and why.
- **Slots:** commander, logistics.
- **Writes back:** war footing changes demand and research priorities.
- **Where:** World → Crises & war.
- **Change from the Standalone:** after the war begins there the board runs on faction credits and
  reads no model. Here unit effectiveness, logistics and negotiation all come from slotted models.

### 7.12 Planetary network and megaprojects (Act V)
- **Decides:** regional buildings, links, megaprojects, continuity agreements.
- **Reads:** long-horizon planning; serving at scale.
- **Slot:** project director.
- **Gate:** named sandbox environments per megaproject.
- **Writes back:** planetary compute and science feed training.
- **Where:** World → Map.

### 7.13 Space (Act VI)
- **Decides:** destinations, settlements, logistics.
- **Reads:** autonomy under communication delay; reliability.
- **Slot:** mission autonomy.
- **Gate:** orbital sandbox.
- **Writes back:** off-world compute and data.
- **Where:** World → Space.
- **Change from the Standalone:** space is reachable there only after a Machine War. Here it is the
  normal Act VI, with a post-war variant.

### 7.14 Singularity and endings (Act VI)
- **Decides:** which path to commit the company to, and which model commands it.
- **Reads:** alignment, containment and autonomy of the commander; the state of the whole fleet.
- **Slot:** commander.
- **Gate:** eligibility per path.
- **Writes back:** nothing. The ending is a verdict on the fleet the player built.
- **Where:** World → Singularity.

---

## 8. Rivals play by the same rules

Rivals already queue ordinary commands through the same engine. The expansion extends that: rivals
own sites, fill slots with their own frozen model versions, need the same evidence, and can enter a
cash crisis and recover or fail. Two consequences:

- **Rival intelligence** becomes meaningful. What a rival has slotted where, and how good it is, is
  information worth paying for.
- **Deals matter more.** Selling racks, licensing research and, later, supplying chips or energy to a
  rival strengthens a competitor under the same rules that constrain the player.

The cash-crisis recovery window leaves rivals on their earlier behaviour (withdraw permanently when
bills go unpaid). Bringing them under the same window is part of release 1.1.

---

## 9. Engine changes the expansion needs

The engine has three constraints that the expansion must lift deliberately, not work around.

| Constraint today | Where | Proposal |
|---|---|---|
| Nine fixed state slices, one owner each | `src/core/engine.ts` (`checkModules`) | Add `fleet` (slot assignments, corruption), `industry` (fabs, energy, supply) and `world` (governments, containment, crises, space). Twelve slices. |
| Three work categories: serving, development, research | `src/core/resources.ts` | Add `operations` for slot work. Slots draw serving-class compute but are accounted separately so the planner can show them. |
| Only company and compute may grant resources | `src/core/engine.ts` | `industry` grants energy and materials on the same request-and-grant pattern. |

Also needed, in order:

1. **Slot framework** in the `fleet` slice: content table, assignment commands, weekly resolve, logs.
2. **Shared screens**: `SystemWorkspace`, the slot card, Fleet.
3. **Home-scene altitudes** beyond campus.
4. **Stop rules and Results entries** per system, registered rather than hard-coded.
5. **A balance table per system in `src/content/`**, with tests that assert relationships.

What the foundation work provides so far: commands that fail are isolated; queued changes can be
withdrawn; a cash crisis is recoverable; one-shot seeded draws, with the week in the key for weekly
randomness; and a late-game week less than half as slow as before. Still to come from the
foundation plan: the 1.0 fresh start that removes historical rule branches, and save-size limits.

---

## 10. Build order

Each release ships one chapter with a guided first run, at least two slots, stop rules, rival
parity for what it adds, and a scripted long-campaign test with size and speed budgets.

| Release | Contents |
|---|---|
| 1.1 | Slot framework, Fleet, finance (loans, equity, dividends), public trust and incidents, rivals in the cash-crisis rules |
| 1.2 | Research eras 2–3, trials, patents |
| 1.3 | Industry: owned fabs, energy market, reliability, cloud sales, robots |
| 1.4 | Governance: governments, certification, containment, factions, rival intelligence |
| 1.5 | Supply chain and planetary network, megaprojects, eras 4–6 |
| 1.6 | World crises and the Machine War branch |
| 1.7 | Space, era 7, singularity paths and endings |

1.1 comes first because it is the spine. Everything after it is content on a known pattern.

---

## 11. Open questions

1. **How many slots can one model fill?** Proposal: any number, each paying its own running cost, so
   a generalist is possible but expensive and a specialist is cheaper per job.
2. **Does an empty slot ever beat a bad model?** Proposal: yes. Below a fit of about 40 a model does
   worse than the staff baseline, so slotting is never automatic.
3. **Real time or turn based in the late game?** The Original runs on a clock; the Standalone is turn
   based. Proposal: keep the clock and lean on Next decision, with a longer default run in later
   acts.
4. **How much of the Machine War board survives?** It is the largest system that reads no model
   today. Proposal: cut it to fronts, production and diplomacy, all slot-driven, and drop the
   separate unit-movement layer.
5. **Existing endings.** Proposal in section 4 turns the three current endings into Act II goals. A
   player who wants today's shorter game needs a "classic length" campaign option.
