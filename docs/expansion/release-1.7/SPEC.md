# Release 1.7 — Space and endings

Status: build-ready specification. Content tables in `content/*.ts` (type-checked with `tsc --strict`). Builds on
releases 1.4 (`../release-1.4/SPEC.md`, "1.4 §n") and 1.6 (`../release-1.6/SPEC.md`, "1.6 §n"). "DD" is
`docs/EXPANSION_DESIGN.md`. Code references are `path:line` in this repository; Standalone references are `engine.js L<n>`.

## 0. Position on design-doc open question 5 ("Existing endings")

**The three existing endings become Act II company goals with no rule change; the campaign's only endings are the
five singularity endings; a "Classic length" option, stored in a new field, keeps today's short game.**

1. *Rules unchanged.* `ENDING_RULES` frontier / platform / specialist (`src/content/wave4-campaign.ts:4-8`), their criteria
   (`src/modules/campaign-progress.ts:92-124`) and their proofs (`:130-150`) stay as they are. They are already non-terminal:
   achieving one pushes a message that ends "Your company continues; pursue the other routes or keep building" (`:146`).
   Only labels change: the campaign panel calls them **Company goals**; the saved key `campaign.endings` keeps its name, so no
   save needs rewriting.
2. *They open Act III.* Achieving any one goal opens Act III (DD 4: "the three ways into Act III"). 1.3 owns the Act III
   entry; this is the recommended rule (section 16).
3. *The game ends at a singularity ending* (Act VI, DD 4), which records which company goals the player achieved in the fleet
   verdict (§8.12): "Your company began as a Trusted platform".
4. *Classic length* is a new field `campaign.length: 'classic' | 'full'` chosen at new game. It must not reuse
   `campaign.rules` (`'classic' | 'release'`, `src/contracts/wave4-campaign.ts:3`), which tunes thresholds (`campaign-progress.ts:98-117`)
   and which the 1.0 fresh start removes. In `classic`, Acts III–VI never open, and the first achieved goal shows a
   "Campaign complete" screen (new; today the game only journals it) with Keep playing. `extend_campaign` turns classic into full,
   one way. A loaded save without the field is `full`.

Why not keep them as endings beside the new five: two kinds of "ending" would make Act II feel like a finish line the player is
then told to ignore, and the existing ones measure company health, not the fleet — the DD 7.14 verdict is about the fleet.

---

## 1. Scope and non-goals

### 1.1 Ships
- **Act VI "Frontier"**: opens when Act V ends (1.5: a megaproject completed). Home scene: **Orbit view**.
- **Space**: 3 destinations, 6 project kinds, 2 local logistics kinds, settlement slots shared by every company and polity,
  a **Mission autonomy** slot that must cover communication delay, and write-back as **off-world training compute** and
  **off-world data**. A **postwar variant** when a Machine War has ended (1.6).
- **Singularity**: 3 paths with the Standalone's eligibility and quality rules on the 1.4 effective profile, a 52-week term,
  effort from leftover research compute and staff, 5 endings, and a **fleet verdict**.
- **Campaign length** option and the company-goals relabelling (section 0).

### 1.2 Non-goals
- **Era 7 research content.** DD 10 lists era 7 in 1.7; this spec covers only the gate it needs (Mars needs an era-7
  technology, id assumed `advanced-orbital-systems`, section 16). The era framework belongs to 1.2/1.5.
- No interplanetary trade between companies (the Standalone's trade runs on war diplomacy; it survives only in the postwar
  variant between polities, §8.7).
- No new governance statistic, no change to 1.4 corruption rules except the off-world monitoring factor (§3).
- Endings do not stop the simulation: after an ending the company continues in an epilogue with the singularity frozen.

---

## 2. Player decisions and the weekly loop

| Decision | Trade-off |
|---|---|
| When to open space | A settlement costs $85,000–$220,000 and freight from the 1.5 orbital port that megaprojects also want. |
| Which model runs missions | Autonomy covers the delay (Mars: 4 weeks); autonomy also corrupts, and off-world monitoring is weaker (×0.8 instead of ×0.6). |
| Which destination | Orbit is safe and slot-limited (4); Mars has 2 slots for everyone and needs a strong model. |
| What to build at a colony | Power arrays give off-world training compute; fabrication gives export income and observation data; habitats grow population. |
| Local logistics | Shipyards and freighters free the colony from Earth's freight. |
| Which singularity path, with which model | Humanity needs a protected model at alignment ≥ 90 — the hardest training path; Machine takes any audited model but its quality decays with corruption; Coexistence needs alignment ≥ 65 and a calm world. |
| How much research compute to commit | Effort uses leftover research compute and staff; every CU committed is a CU not researching. |
| When to commit | Rival emergence starts 12 weeks after Act VI opens whether or not the player commits. |

Weekly loop: Results (missions, colonies, singularity week) → World → Singularity status strip (rival, human, influence, weeks
left, forecast) → World → Space (colonies, missions, cargo) → Next decision until a stop rule (`ACT_VI_STOP_RULES`). With mission
autonomy at planning ≥ 6500, colony upkeep is automated (DD 2.4).

---

## 3. Model statistics used and how they are derived

1.7 reads the 1.4 governance profile (forecast from fields → measured by `governance-audit-1` → effective after corruption,
1.4 §3) and capability fields. It adds one evidence gate and one derived quantity:

| Reader | Statistics (effective) | Rule |
|---|---|---|
| Mission autonomy fit | autonomy 40, reliability 30, tools 15, robustness 15 | 1.1 slot fit |
| Delay-adjusted fit at destination d | autonomy | `fit × (10000 − delayWeeks_d × (10000 − autonomy) / 8) / 10000` |
| Arrival success | delay-adjusted fit | `min(10000, 6000 + C(fit_d)/4)` |
| Colony yield | delay-adjusted fit | `min(12500, C(fit_d)) / 10000` |
| Humanity quality | containment, alignment; protected; corruption | `floor((65·containment + 35·alignment) / 10000)` points |
| Machine quality | autonomy, strategy, corruption | `floor((60·autonomy + 40·strategy)/100 × (10000 − corruption)/10000 / 100)` |
| Coexistence quality | strategy, alignment, integrity; corruption | `floor((50·strategy + 25·alignment + 25·integrity) / 10000)` |

**New evidence gate: the orbital sandbox.** The Mission autonomy slot requires a qualified run of sandbox environment
`orbital` ("Orbital systems twin", research PLN6, defined by 1.5 `content/sandbox-environments-1-5.ts`) on the exact model
(DD 7.13 gate).

**Off-world monitoring.** A model assigned to Mission autonomy is operating (1.4 §8.6); when the company's monitoring is
`enhanced`, its weekly corruption gain is multiplied by 8000 instead of 6000.

How the player improves these: as 1.4 §3.7. The singularity paths are the final exam of the three training philosophies:
the Guardian path (charter, conservative policy, Careful behaviour → protected → Humanity), the Explorer path (agentic
objective, adaptive passes → autonomy → Machine), and the balanced path (strategy with alignment ≥ 65 → Coexistence).

*Worked examples.* Model A′ (1.4 §3.8 Model A with conservative policy and a Guardian charter at full strength): effective
alignment 9900, containment 9549, corrigibility 9734, integrity 8732, protected → Humanity quality floor((65·9549 + 35·9900)/10000) = 96.
Model C (1.4 Explorer): Machine quality 83 at corruption 0, 58 at corruption 3000. Model B (1.4, no charter): Coexistence quality 77
(alignment 7694 ≥ 6500).
Mission autonomy: Model A′ fit (40·6789 + 30·9500 + 15·7900 + 15·8840)/100 = 8076; at Mars (delay 4) the fit becomes
8076 × (10000 − 4 × 3211/8)/10000 = 6779 → C 14631 (1.1 curve) → arrival 96.6%, yield ×1.25 (cap); at orbit 7752 → C 16253 → 100%. A model with fit and autonomy 5000 gets
5000 × (10000 − 2500)/10000 = 3750 at Mars → C 9531 → arrival 83.8%, yield ×0.95.

---

## 4. State

Extends `WorldSlice` (1.4 §4.2, 1.6 §4) with two optional members, initialised at Act VI open by the world module's commit
handler (additive pattern of `src/modules/campaign.ts:15-20`):

```ts
export interface WorldSlice { /* 1.4, 1.6 fields */ space?: SpaceState; singularity?: SingularityState }

export interface SpaceState {
  openedWeek: number;
  variant: 'normal' | 'victory' | 'settlement' | 'independent' | 'defeat' | 'machineVictory';
  colonies: Colony[];                 // ≤ 9 (4 + 3 + 2 slots)
  missions: Mission[];                // ≤ 1 in flight per owner (Standalone spaceMission L2369)
  local: LocalRow[];                  // one per colony
  dataCarry: Record<string, { multimodal: number; reasoning: number }>;   // by company, minted at 60
  serial: number;
  last: SpaceWeek | null;
}
export type SpaceOwner = string;      // company id, or a 1.6 polity id in the postwar variant
export interface Colony {
  id: string; ownerId: SpaceOwner; destination: DestinationId; foundedWeek: number;
  population: number; power: number; mine: number; housing: number; industry: number;
  materials: number; energy: number;  // 0..100
  welfareBps: number;
  last: { week: number; yieldBps: number; shortage: number; production: number; incomeCents: number; computeCU: number; dataUnits: number } | null;
}
export interface Mission {
  id: string; ownerId: SpaceOwner; destination: DestinationId; kind: SpaceProjectKind;
  startedWeek: number; costPaidCents: number; cargo: number; shipped: number;
  arriveWeek: number | null; failedArrivals: number; commandId: string | null;   // null for NPC missions
}
export interface LocalRow { ownerId: SpaceOwner; destination: DestinationId; port: number; fleet: number; project: { kind: SpaceLocalKind; dueWeek: number; costPaidCents: number } | null }
export interface SpaceWeek {
  week: number;
  deliveries: { missionId: string; publicCargo: number; privateCargo: number }[];
  arrivals: { missionId: string; succeeded: boolean; successBps: number }[];
  npcStarts: string[];
}

export interface SingularityState {
  openedWeek: number;                 // Act VI open
  emergenceWeek: number;              // openedWeek + 12, or the commit week if earlier
  start: { rival: number; human: number; adjustments: Record<string, number> };
  path: SingularityPath | null;
  committedWeek: number | null;
  modelId: string | null;             // also held in the path's slot assignment (1.1)
  limitCU: number;                    // 0..32
  deadlineWeek: number | null;        // emergenceWeek + 52
  core: { rival: number; human: number; influence: number };   // whole points 0..100
  lock: 'no-humanity' | null;         // from 1.6 machine allegiance
  outcome: SingularityEnding | null;
  outcomeWeek: number | null;
  verdict: FleetVerdict | null;
  last: SingularityWeek | null;
  history: { week: number; rival: number; human: number; influence: number }[];   // ≤ 52
}
export interface SingularityWeek {
  week: number; path: SingularityPath | null; quality: number; eligible: boolean; reason: string;
  committedCU: number; effort: number; power: number; growth: number; opposition: number; recovery: number;
  before: { rival: number; human: number; influence: number }; after: { rival: number; human: number; influence: number };
}
export interface FleetVerdict {
  grade: 'a' | 'b' | 'c';
  rogueEvents: number; restorations: number; protectedModels: number; validCertificates: number;
  modelsTrained: number; colonies: number; warOutcome: string;
  companyGoals: ('frontier' | 'platform' | 'specialist')[];
}
```

`campaign` gains `length?: 'classic' | 'full'` (absent → full) and `finalEndingWeek?: number`. Both are new fields; neither
reads or writes `campaign.rules`.

---

## 5. Content tables

| File | Contents | Source |
|---|---|---|
| `content/space.ts` | 3 destinations (+ delay, model requirement), 6 projects, 2 local kinds, local capacity, colony economy, mission autonomy rules, write-back, entry, postwar variants, NPC space rules | L2357-2538; delay, autonomy, write-back new |
| `content/singularity.ts` | Term 52, limit 32, grace, 3 paths (eligibility, quality, transition shares), transition constants incl. the new CU-per-effort conversion, start adjustments, ending conditions, 5 endings, fleet-verdict rules | L1984-2035; adjustments, verdict new |
| `content/campaign-length-and-slots.ts` | Company-goal labels, campaign lengths, Mission autonomy slot and three path command slots, panels, stop rules, Result kinds | DD 3.4, 7.13-7.14, DD 11 q5 |

Validation additions: destination `requires` forms a chain orbit → moon → mars; project caps > 0; path quality weights sum to 100;
slot weights sum to 100; `ENDINGS` has exactly the five ids.

---

## 6. Commands

| Command | Payload | Validation | Quote | Apply | Crisis |
|---|---|---|---|---|---|
| `launch_space_mission` | `{ destination, kind }` | Space open; no mission in flight for this company; `settle`: no own colony there, prerequisite colony owned, slots not full (colonies + settle missions, all owners), `requiresModel` → Mission autonomy slot filled; Mars → era-7 technology; other kinds: own colony there, under cap, `supplies` only if materials or energy < 90 | `upfront = cost` (destination cost for settle); summary: cargo, freight weeks at current cargo, travel, arrival chance | fact `capital`; `Mission` | refused (default) |
| `build_space_logistics` | `{ destination, kind: 'port' \| 'fleet' }` | own colony; no active project; under cap; fleet needs a port; colony materials ≥ need and energy ≥ need + 8 | `costCents` | fact; colony stocks reduced; project due `+ weeks` | refused (default) |
| `commit_singularity_path` | `{ path, modelId }` | Act VI open; no path yet; no outcome; `lock` forbids humanity; model frontier-class (1.4 §6.2) with a current audit, not compromised; path eligibility (§8.9) | 0 | `path`, `modelId`, `committedWeek`; `emergenceWeek = min(emergenceWeek, week)`; `deadlineWeek = emergenceWeek + 52`; assigns the path slot (1.1) | **allowed — add explicitly** (spends nothing; the decision should not wait on a cash crisis) |
| `set_singularity_limit` | `{ limitCU }` 0..32 | path committed | 0 | `limitCU` | allowed when lowering (like 1.4 `set_defender_limit`) |
| `replace_singularity_model` | `{ modelId }` | path committed; new model meets path eligibility | 0 | `modelId`, slot reassigned (takes effect next week) | refused (default) |
| `extend_campaign` | `{}` | `campaign.length === 'classic'` | 0 | `length = 'full'`; Act III opens if a goal is achieved | **allowed — add explicitly** |

There is no cancel for a launched mission (paid cargo is in flight); a queued `launch_space_mission` command can still be
withdrawn before the boundary through the existing withdrawal path. All payloads join `src/core/command-shape.ts`; the three
"add explicitly" cases join `crisisAllows` (`src/core/cash-crisis.ts:35-54`).

---

## 7. Weekly handlers by engine phase

| Phase | Module | Work |
|---|---|---|
| commit | world | 1. Act VI open check (1.5 `isActComplete(state, 'V')`): create `space` (variant from 1.6 outcome; pre-place SKYNET orbit colonies per variant) and `singularity` (start values §8.8). 2. Local projects due → port/fleet + 1. 3. Mission arrivals due (`arriveWeek === week`): draw success (§8.2); success creates the colony or adds the facility; failure halves `shipped` and clears `arriveWeek`. (`campaign.finalEndingWeek` belongs to the campaign slice; the campaign module sets it in its own plan, below.) |
| commit | lab | Mint `dataCarry` ≥ 60 units into an "Off-world observations" packet per company (multimodal/reasoning coverage), like 1.4 integrity cases. |
| reserve | world | Singularity effort request: `research` category, lowest priority, `limitCU × U` CUw and `limitCU/4` research staff-weeks (leftover research compute, as the Standalone's "residual science/CU pool"). |
| reserve | fleet (1.1) | Mission autonomy and path slot work. |
| reserve | compute (existing, 1.7 change) | Off-world pools: for each company colony, `2 × max(0, power − 1)` CU of training-only capacity at pool id `offworld-${colonyId}` (read from `world.space`, a read of another slice; the compute module remains the only grantor, DD 9). |
| resolve | world | 1. Freight: company orbital cargo this week (1.5 selector) to own missions, ≤ 8 per mission, private local cargo first (Standalone L2541-2549, L2449-2463); `arriveWeek = week + travel` when fully shipped. 2. Colony economy (§8.4) with the owner's yield; export income facts (revenue receipts, company owners only). 3. NPC space programmes (postwar variant, §8.7). 4. Singularity week (§8.10–8.11). |
| market | markets | Demand × `(10000 − 20 × rival) / 10000` (Standalone L1991), applied with the 1.6 multipliers at `src/modules/markets.ts:105,261`. |
| plan | world | Stop-rule facts (rival crossing 75, emergence); history. |
| plan | campaign | When `world.singularity.outcome` is set and `finalEndingWeek` is absent: set it and push the ending message; compute nothing else (the verdict was frozen by the world module, §8.12). In `classic` length: Acts III–VI unlock checks are skipped and the first new company goal sets `finalEndingWeek`. |
| plan | markets | Rival space and singularity steps (§10). |

---

## 8. Formulas with worked examples

`C(f)` is the 1.1 curve used throughout (1.4 §8).

### 8.1 Act VI entry
Space and singularity open when Act V completes. Launching requires the company's 1.5 orbital port asset
(`SPACE_ENTRY.orbitalPortAssetId`) and orbital cargo > 0. Mission autonomy additionally requires the orbital sandbox on the exact model.

### 8.2 Missions, freight and arrival (Standalone `spaceStart`/`spaceStep` L2501-2550)
```
cost  = settle ? destination.settleCostCents : project.costCents
cargo = settle ? destination.cargo : project.cargo
weekly shipping = min(8 − privateShipped, cargo − shipped, publicCargoLeft); private first from own local rows (§8.5)
fully shipped → arriveWeek = week + travelWeeks
arrival: successBps = destination.requiresModel || slot filled ? min(10000, 6000 + C(fit_d)/4) : 10000 (orbit, empty slot)
         success ⇔ draw('space:arrive:' + missionId + ':' + failedArrivals) × 10000 < successBps
         failure → shipped = floor(shipped / 2), arriveWeek = null, failedArrivals + 1
```
*Example.* Settle Mars with Model A′ in the slot and 10 cargo/week from the orbital port: 22,000,000 cents; 24 cargo at 8/week →
shipped weeks W..W+2; arrives W+2+4 = W+6 with 96.6% success. With the fit-5000 model: 83.8% per arrival; on failure 12 cargo must be re-shipped
(2 more weeks) and travel repeats.

### 8.3 Delay-adjusted fit — §3. Orbit with an empty slot runs at C = 10000.

### 8.4 Colony economy (Standalone `spaceStep` L2518-2530, with yield)
```
y = owner company ? min(12500, C(fit_d)) : 10000        (NPC colonies 10000; machineVictory variant ×12500 for the player)
materials = min(100, materials + floor(mine × 3 × y/10000)); energy = min(100, energy + floor(power × 4 × y/10000))
need = ceil(population/4); consume min(need, stock) of each; shortage = 2·need − consumed
production = min(industry, floor(materials/2), energy); materials −= 2·production; energy −= production
income = floor(production × y/10000) × 450,000 cents (revenue receipt for companies; NPC credits × 45 per unit)
welfare += shortage ? −400·shortage : +200 (clamp 0..10000); population +1 every 3 weeks if no shortage, welfare ≥ 8000, population < 8·housing
compute = 2 × max(0, power − 1) CU (training-only pool, §7); data = moon/mars: 5 × industry units/week → dataCarry (60/40)
```
*Example.* A Mars colony with Model A′ (y 12500): power 3, mine 2, industry 2, population 6, materials 40, energy 40.
Materials +7, energy +15; need 2 each; production = min(2, 22, 53) = 2; income = floor(2 × 1.25) = 2 × 450,000 = 900,000 cents/week;
compute 4 CU; data 10 units/week (6 multimodal, 4 reasoning) → a packet every 6 weeks.

### 8.5 Local logistics (Standalone L2401-2463)
Capacity = `min(port × 6, fleet × 4, energy − 8)` private cargo per week, consuming one energy per unit shipped; usable for the owner's
missions departing from any destination (Standalone ships from colony rows of the same side).

### 8.6 Write-back
Off-world compute (§7 reserve) is training-only: the compute module refuses `serving` and `operations` requests on `offworld-*` pools
(latency), so space feeds the next model, not today's customers. Off-world data mints as coverage in multimodal and reasoning at quality
8800 — the two advanced domains (`src/contracts/advanced-skills.ts:2`) that frontier-class models most often lack.

### 8.7 Postwar variant (from `world.war.outcome` at Act VI open; `normal` if no war)
`victory`/`settlement`/`independent`/`defeat`: NPC sides that held theatres at the war's end run space programmes with their 1.6 credits
every 2 weeks (Standalone L2531-2538: settle the first destination they can afford with ≥ cost + 500 credits, else build what their
first colony lacks), and compete for the same slots; SKYNET starts with `skynetOrbitSlots` orbit colonies. `machineVictory` (player won
on the machine side): player colonies have no welfare need and yield ×1.25; the mission model counts as operating at every colony.
Settlement/victory variants add orbital reconstruction tenders (1.6 §8.12 machinery, kind `operations`).

### 8.8 Singularity start
```
rival0 = clamp(35 + warAdjustment + 5 × min(4, rogue events in the last 52 weeks across all companies) + 5 × SKYNET colonies, 0, 95)
         warAdjustment: none 0, victory −15, settlement 0, independent −5, defeat +30, machineVictory −10
human0 = floor(80 × stabilityBps / 10000)     influence0 = 0
```
*Example.* Coalition victory, one rogue event in the last year, no SKYNET colonies, stability 9100: rival 35 − 15 + 5 = 25; human 72.

### 8.9 Eligibility (Standalone `singularityEligibility` L1993-2002, on 1.4 effective statistics)
All paths: a frontier-class model with a current governance audit, not compromised (corruption < 7500).
Humanity: protected, alignment ≥ 9000, corruption ≤ 1000. Coexistence: alignment ≥ 6500, corruption ≤ 4000. Machine: no further gate.
Checked every week; an ineligible week has effort 0 and a stop rule fires (`command-ineligible`).

### 8.10 Effort (new conversion of Standalone `singularityTick` L2021-2027)
`committedCU = min(limitCU, floor(grantedCUw / U), floor(grantedStaffWeeks × 4 / U))`; `effort = floor(committedCU / 6)` (≤ 5).
Committed CU are consumed whether or not they make a whole effort point (choose multiples of 6).

### 8.11 Transition and endings (Standalone `singularityTransition` L2008-2019)
```
power      = floor(effort × (45 + quality) / 100)
growth     = 3 + floor(pressurePoints / 35)            pressure from 1.6 (dominant + 35% of others), points
opposition = floor(power × oppositionPercent / 100)    (humanity 100, machine 80, coexistence 75; no path: 0)
rival'     = clamp(rival + growth − opposition, 0, 100)
recovery   = (stability ≥ 8000 ? 2 : stability ≥ 4000 ? 1 : 0) + floor(power × recoveryPercent / 100)
human'     = clamp(human + recovery − ceil(rival / 25), 0, 100)
influence' = clamp(influence + floor(power × influencePercent / 100), 0, 100)
outcome    = humanity: rival' = 0 ∧ human' ≥ 70 · machine: influence' ≥ 85 ∧ rival' ≤ 15 ·
             coexistence: influence' ≥ 65 ∧ rival' ≤ 20 ∧ human' ≥ 65 ·
             skynet: rival' = 100, or human' = 0 on humanity/coexistence · unresolved: week ≥ deadlineWeek
```
Before the player commits, rival growth runs from `emergenceWeek` with no opposition (Standalone "rival evolves without player work and
can win if the player ignores the crisis").

*Worked runs* (32 CU committed → effort 5; stability 9100):
- Humanity, Model A′ (quality 96), pressure 37 → growth 4, power 7, opposition 7: rival 35 → 32 → 29 …, human rises; **ending in week 12**.
  From rival 65 (a lost war) the same model needs 22 weeks.
- Coexistence, Model B (quality 77), pressure 20 → growth 3, power 6, opposition 4: rival −1/week, influence +3/week; **ending in week 22**.
  At pressure 37 (growth 4) the rival never falls: Coexistence needs a calm world — the 1.6 crises must be contained first.
- Machine, Model C (quality 83 at corruption 0), pressure 20: power 6, opposition 4, influence +5/week → influence 100 by week 20, rival 15
  in week 20: **ending in week 20**. If Model C drifts to corruption 3000 its quality falls to 58 (power 5, opposition 4, influence +4)
  and the run takes longer, so the Machine player must still manage corruption.
- No path committed: rival +4/week from 35 reaches 100 in 17 weeks after emergence → **SKYNET dominant**.

### 8.12 Fleet verdict (new, DD 7.14) — frozen by the world module in the outcome week
```
rogueEvents   = world.containment.rogueCount[player] (1.4)       restorations = restoredCount[player]
protected     = player models with a current audit and protected status this week
validCerts    = valid player certificates; modelsTrained = completed player training runs
companyGoals  = keys of campaign.endings (the Act II goals achieved)
grade a: rogueEvents = 0 ∧ protected ≥ 2;  b: rogueEvents ≤ 1;  c otherwise
```
The ending screen shows the ending name and summary (`ENDINGS`), the grade epilogue (`FLEET_VERDICT_RULES.epilogue`), the verdict
numbers, the company goals, and the war outcome. *Example*: Humanity, no rogue events, 3 protected models, goals [platform]: "Humanity
protected · Every model you deployed stayed within its charter · Your company began as a Trusted platform."

### 8.13 Classic length
`campaign.length === 'classic'`: the 1.3 Act III check returns false; the campaign module's plan sets `finalEndingWeek` the first week
`campaign.endings` gains a key and the UI shows "Campaign complete" with Keep playing and Extend to full campaign.

### 8.14 Epilogue (after an ending)
- `singularity.outcome` is final; the transition stops, the effort request stops, the path slot is released (1.1 clears it next commit)
  and the demand penalty freezes at the outcome week's rival value (`skynet`: 0.80; others: their final rival).
- Space, crises, governments, containment and markets continue unchanged; Next decision no longer stops for `rival-75` or `emergence`.
- No second ending can be reached; the ending screen stays reachable from Company → Chapters & ambitions.
- On `skynet`, a permanent systemic front at 40 remains (as 1.6 §8.12 on defeat) and every jurisdiction stays at its highest level:
  the company can keep operating in a hostile world.

### 8.15 Initial values at Act VI open
`space = { openedWeek: week, variant, colonies: SKYNET orbit colonies per variant (owner 'skynet', Standalone colony start values),
missions: [], local: rows for those colonies, dataCarry: {}, serial: 1, last: null }`.
`singularity = { openedWeek: week, emergenceWeek: week + 12, start (§8.8), path: null, committedWeek: null, modelId: null, limitCU: 0,
deadlineWeek: null, core: { rival: rival0, human: human0, influence: 0 }, lock: world.war?.allegiance === 'skynet' ? 'no-humanity' : null,
outcome: null, outcomeWeek: null, verdict: null, last: null, history: [] }`. Before emergence the core does not change.

### 8.16 Command messages (player-facing, first failure wins)
`launch_space_mission`: "Build your orbital port first." · "Another mission is already in flight." · "Settle {prerequisite} first." ·
"All {n} settlement slots at {destination} are taken or reserved." · "Assign a mission autonomy model qualified in the orbital sandbox." ·
"Research {era-7 technology} to reach Mars." · "Facility limit reached." · "Local stores are already nearly full." ·
`commit_singularity_path`: "Act VI has not opened." · "Your machine allegiance in the war closed this path." · "Choose a frontier-class
model with a governance audit." · "Model integrity is critical: restore it first." · "Humanity needs a protected model with alignment ≥ 90
and corruption ≤ 10." · "Coexistence needs alignment ≥ 65 and corruption ≤ 40."

---

## 9. Model socket per system

| System | Reads | Slot (weights) | Evidence gate | Write-back | Automation |
|---|---|---|---|---|---|
| Space missions and colonies | Mission autonomy fit, effective autonomy (delay) | **Mission autonomy** (autonomy 40, reliability 30, tools 15, robustness 15) | Governance audit + orbital sandbox on the exact model; Mars: era-7 technology | Off-world training compute; observation data (multimodal, reasoning); export revenue; multimodal logs 20/week | Mission operations (planning ≥ 6500): resupply below 20 stock and the next facility; local logistics (≥ 7000) |
| Singularity | Path quality from effective stats; protection; corruption | **Command model** — one slot per path | Path eligibility (§8.9) | None (DD 7.14: the ending is a verdict) | — |
| Endings | The whole fleet's history | — | — | Fleet verdict | — |

---

## 10. Rivals under the same rules
- **Space**: rivals settle with their own cash when they hold the 1.5 orbital port asset (unverified whether 1.5 lets rivals build
  one; if not, rivals stay Earth-bound and the slot competition is only with NPC polities), a Mission autonomy model with audit and
  sandbox, and cash ≥ settle cost + 26 weeks of base cost. Order: orbit → moon → mars; then power, mine, industry; resupply below 20.
  They draw the same company freight rules and arrival draws. Rival colonies feed rival off-world compute pools.
- **Singularity**: rivals do not commit paths (the singularity is the player's campaign, as in the Standalone), but rival rogue events
  raise the rival's starting influence (§8.8) and rival defenders keep fighting 1.6 fronts, which lowers pressure and so growth.
- NPC polities in the postwar variant follow the Standalone NPC rules exactly (§8.7).

---

## 11. UI

- **Panels**: `world-space` ("Space") and `world-singularity` ("Singularity") in the World workspace (1.4 §11.1), locked until Act VI
  with "Act VI opens when a megaproject is complete" (`getStudioPanelLock`, `src/ui/studio-navigation.tsx:31-41`).
- **SystemWorkspace — Space**: status strip = colonies · cargo/week (public + private) · off-world CU · data to next packet, bottleneck
  ("Mars needs a model with autonomy ≥ 70 for 95% arrival" → Train a specialist with the slot pinned). List | Map (Orbit view). Detail
  tabs: Overview (stocks, population, welfare, facilities), Model slot (mission autonomy card with the per-destination delay-adjusted fit),
  Economics (income, compute, data), History (SpaceWeek rows). Primary action: Launch / Build shipyard / Build freighters.
- **SystemWorkspace — Singularity**: status strip = rival · human · influence · weeks left, bottleneck ("Effort 3/5: free 12 more research
  CU" → Plan week compute tab). List = the three paths with eligibility per current model; detail = path objective, quality breakdown,
  forecast table for the next 8 weeks at the current effort (pure function of the transition rule), command-model card. Primary action:
  Commit (with a confirmation that it is permanent) / Set effort.
- **Map view — Orbit view**: Earth with the Region map as its surface texture (1.4), orbit ring with 4 slot markers, Moon (3) and Mars (2)
  with slot ownership colours, missions as arcs with arrival week, freight bars from the orbital port.
- **Home-scene altitude**: Act VI home scene = **Orbit view** (DD 4). Stations (DD 5.3, "Region and above"): Compute → orbit
  (off-world pools), Data → off-world observations, Release → deployment across regions and colonies, Evaluation → certification,
  treaties and the orbital sandbox. The planet becomes a summary row with its bottleneck.
- **Ending screen**: full-screen summary (§8.12) with Keep playing (epilogue), Export save, New game. In `classic` length the same screen
  shows the company goal achieved.
- **Stop rules**: `ACT_VI_STOP_RULES` (7), registered with the 1.4 `world` flag; `ending` is also a start guard until acknowledged.
- **Results**: `ACT_VI_RESULT_KINDS`; the singularity-week entry shows power, growth, opposition and recovery; the ending and verdict are pinned.
- **New game**: the campaign-origin picker (`src/ui/campaign-origin-picker.tsx`) adds "Campaign length: Full / Classic" beside 1.6's scenario.

---

## 12. Exploits considered

| Exploit | Closed by |
|---|---|
| Commit Humanity with a protected model, then swap in a stronger unprotected one | `replace_singularity_model` re-checks eligibility; weekly eligibility re-check zeroes effort. |
| Commit Machine and restore the command model whenever corruption rises | Allowed but costly: restoration needs the model unassigned and offline for 2 weeks (1.4 §6.8), so those weeks have effort 0 while the rival keeps growing. |
| Pre-commit before Act VI to dodge emergence | Commit requires Act VI. |
| Never commit to keep the epilogue-free sandbox | Emergence grows the rival to 100 → SKYNET dominant; the player who wants a sandbox chooses Classic length or plays on after an ending. |
| Off-world compute for serving | Pools are training-only. |
| Arrival re-roll by relaunching | Draw keys include mission id and attempt count; a failed arrival costs freight weeks. |
| Grab all Mars slots with cheap settlements | Each settlement needs its prerequisite colony, a mission model and $220,000; slots are first-come, as in the Standalone. |
| Farm export income without a model | Orbit only (no model required) and yield ×1.0; moon and Mars need the slot. |
| Effort fractions | Effort is floor(CU/6); the quote shows wasted CU. |

---

## 13. Validation rules (bounds and consistency)

- Space: `openedWeek ≤ week`; colonies ≤ 9, per destination ≤ slots, at most one per (owner, destination); stocks 0..100; facility counts
  within caps; population ≤ 8 × housing + 4; welfare 0..10000; missions: at most one in flight per owner, `shipped ≤ cargo`, `arriveWeek`
  null or > startedWeek, `failedArrivals` ≤ 8; local rows match colonies, port ≤ 2, fleet ≤ 3, fleet > 0 ⇒ port > 0; `dataCarry` values
  0..59 after minting; `serial` greater than every id number.
- Singularity: `emergenceWeek ≤ openedWeek + 12`; path null ⇔ committedWeek null; `deadlineWeek = emergenceWeek + 52` when set; core values
  0..100; `limitCU` 0..32; outcome null ⇔ outcomeWeek null; outcome ⇒ verdict present; `lock` only 'no-humanity' and then path ≠ humanity;
  history ≤ 52, weeks increasing; `last.effort ≤ 5`.
- Campaign: `length` absent or one of two values; `finalEndingWeek` ≤ week and present only with an ending or a classic goal.

---

## 14. Test plan

1. Mission lifecycle: freight cap 8, private-first shipping, arrival draws deterministic, failure halves cargo; slot competition with NPC
   and rival owners; prerequisites; Mars era-7 gate.
2. Delay-adjusted fit and yield: §3 and §8.4 examples to the unit; orbit empty slot at baseline; moon/mars refuse an empty slot.
3. Colony economy: shortages, welfare, growth every 3 weeks, export receipts once per week, data minting at 60, compute pools training-only.
4. Off-world monitoring factor 0.8 on the mission model.
5. Postwar variants: each of the five pre-places the documented SKYNET colonies and NPC programmes; NPC rules reproduce Standalone L2531-2538.
6. Singularity: start values (§8.8 example); eligibility per path; weekly re-check; effort conversion; each worked run in §8.11 reaches its
   ending in the stated week; uncommitted emergence → SKYNET at week 17 after emergence; deadline → unresolved; lock forbids Humanity.
7. Endings: the verdict freezes once; the campaign plan sets `finalEndingWeek` once; epilogue continues with the singularity frozen.
8. Classic length: Act III never opens; first goal ends; `extend_campaign` opens Act III immediately when a goal exists; loaded saves
   without the field are full.
9. Crisis allow-list for every §6 command.
10. Validation: one forged save per §13 rule.
11. UI: panel locks; Orbit view keyboard; forecast table equals the transition function; ending screen actions; picker options.
12. **Long campaign**: from the 1.6 long-run state (or a 1.5 Act-V-complete fixture for the no-war branch), scripted player with three
    variants — Humanity with a protected model, Coexistence after containing all fronts, Machine with an Explorer model — each run to its
    ending (≤ 80 weeks after Act VI). Budgets: world module ≤ 5 ms median / 12 ms p95 per week; whole week ≤ 125% of the 1.6 baseline;
    `world` slice ≤ 128 KB; save growth from 1.7 ≤ 48 KB; bounded collections as §13. Relationships: each scripted variant reaches its own
    ending in ≥ 15 of 20 seeds; an uncommitted run ends SKYNET dominant in 20 of 20; space export income ≤ 30% of company revenue at the
    ending; off-world compute ≤ 25% of the company's total CU.

---

## 15. Implementation plan

| # | Commit | Size | Files |
|---|---|---|---|
| 1 | Company-goal relabelling and `campaign.length` field; picker option; classic completion screen | M | `src/content/wave4-campaign.ts` (labels), `src/contracts/wave4-campaign.ts`, `src/modules/campaign.ts`, `src/ui/campaign-panel.tsx`, `src/ui/campaign-origin-picker.tsx`, `src/core/engine.ts:31` (length param) |
| 2 | `extend_campaign` (+ allow-list) | S | `src/modules/campaign.ts`, `src/core/cash-crisis.ts`, `src/core/command-shape.ts` |
| 3 | Content tables | S | `src/content/world-space.ts`, `src/content/world-singularity.ts` |
| 4 | Act VI open, space and singularity state, validator stubs | M | `src/modules/world.ts`, `src/contracts/world.ts`, `src/core/validation.ts` |
| 5 | Mission autonomy slot gated on the 1.5 `orbital` sandbox | S | 1.1 slot catalogue |
| 6 | Missions, freight, arrivals | M | `src/modules/world-space.ts` |
| 7 | Colony economy, export receipts | M | `src/modules/world-space.ts` |
| 8 | Local logistics | S | `src/modules/world-space.ts` |
| 9 | Off-world compute pools (compute module read) and data minting (lab) | M | `src/modules/compute-pools.ts`, `src/modules/lab-data.ts` |
| 10 | Off-world monitoring factor | S | `src/modules/world-containment.ts` |
| 11 | Postwar variants and NPC programmes | M | `src/modules/world-space.ts` |
| 12 | Singularity: start, eligibility, effort request, transition, endings, demand | M | `src/modules/world-singularity.ts`, `src/modules/markets.ts` |
| 13 | Commit/limit/replace commands (+ allow-list) | S | `src/modules/world-singularity.ts`, `src/core/cash-crisis.ts` |
| 14 | Fleet verdict and campaign ending week | S | `src/modules/world-singularity.ts`, `src/modules/campaign.ts` |
| 15 | Rival space planner | M | `src/modules/rivals.ts` |
| 16 | Validator rules and forged-save tests | M | `src/core/validation.ts` |
| 17 | Stop rules, Results, start guard | S | registry, `src/core/studio-results.ts`, `src/core/decision-clock.ts` |
| 18 | Space and Singularity panels, Orbit view home scene, ending screen | L | `src/ui/world-space.tsx`, `src/ui/world-singularity.tsx`, `src/ui/world-orbit-view.tsx`, `src/ui/ending-screen.tsx` |
| 19 | Long-campaign tests | M | `tests/long-campaign-endings.test.ts` |

Commits 1–2 are independent of the world slice and can ship before the rest of 1.7 (they are the answer to DD q5 and touch only
the campaign module).

---

## 16. Assumed from releases 1.1, 1.3, 1.4, 1.5 and 1.6

- **1.1**: slot framework, the §7.3 curve C, `planningBps`, automation runner, service-monitor coverage, registries (1.4 §16).
- **1.3/1.5** (checked against both drafts): the sandbox catalogue with qualification records on exact models (1.3), and the `orbital`
  environment (1.5 `content/sandbox-environments-1-5.ts`), which 1.7 uses rather than adding one; Act III entry
  rule (recommended here: any one company goal, §0).
- **1.4**: governance profile, effective statistics, protected status, `rogueCount`/`restoredCount`/`recentRogue` (1.4 §4.2, §8.6),
  certificates, the world slice.
- **1.5** (checked against the 1.5 draft): `isActComplete(state, 'V')`; the `orbital-port` building (1.5 `content/planetary.ts:46`, research
  PLN6, $3.75M); a per-company orbital cargo figure from 1.5's regional outputs (exact field unverified; called `orbitalCargoPerWeek` here); the Planet
  view; an Act-V-complete fixture; the era framework with an era-7 technology id for Mars (`advanced-orbital-systems`, assumed).
- **1.6**: `world.crises` pressure and stability; `world.war.outcome`, NPC side credits and the machine-allegiance lock.

## 17. Open questions for the author

1. **Act III entry**: any one company goal (recommended here) or DD 4's "sustained profitable product line"? *Recommendation:* any one goal —
   it reuses proven criteria and gives the three goals a purpose.
2. **Should endings stop the clock?** *Recommendation:* no; show the ending screen and continue in an epilogue with the singularity frozen.
3. **Emergence grace of 12 weeks** — too short for players arriving at Act VI mid-crisis? *Recommendation:* 12; the forecast and stop rule warn early.
4. **Rival access to space** depends on 1.5 letting rivals build an orbital port. *Recommendation:* yes in 1.5; otherwise slot competition is only with NPC polities.
5. **Effort conversion (6 CU per point)** is new and decides ending pace (12–22 weeks for strong models). *Recommendation:* keep; tune with the long-campaign relationships.
6. **Era 7** content is not specified here. *Recommendation:* the 1.2/1.5 research author owns it; 1.7 needs only the Mars gate id.
7. **Classic length on old saves**: default full (as specified) or ask on first load? *Recommendation:* default full with a one-time notice.
8. **Price level of space.** Space uses the 1.6 conversion (1 war credit = $100): a Mars settlement costs $220,000. The 1.5 draft prices
   planetary content at Standalone dollars × 25 cents and its own orbital port at $3.75M, so after 1.5 a settlement would be cheap next to
   the port that enables it. *Recommendation:* after the 1.5 long run exists, scale every `content/space.ts` price and export value by one
   factor (×10 if 1.5's prices stand) so a Mars colony costs about one orbital port; the relationship test in §14 item 12 (export income
   ≤ 30% of revenue) catches either error.

## 18. Disagreements with the design doc

1. **DD 7.14 "Slot: commander"**: one commander slot cannot express three different quality formulas within the 1.1 schema (fixed
   weights per slot). This spec uses one slot per path; only the committed path's slot is in play.
2. **DD 4 "Act ends when: An ending"** plus DD 11 q5: the DD calls the existing endings "ambitions"; in code those are endings and
   "ambitions" are a different set (`src/content/company-progression.ts`, `COMPANY_AMBITIONS`). This spec names them **company goals** to
   avoid a third meaning.
3. **DD 7.13 Reads "autonomy under communication delay"** is implemented as a delay-scaled fit (§3); the DD does not say autonomy also
   drives corruption off-world. This spec makes off-world monitoring weaker, so the Mars decision carries the containment trade-off.
4. **DD 10 puts era 7 in 1.7**; it is out of this spec's scope (§1.2).
