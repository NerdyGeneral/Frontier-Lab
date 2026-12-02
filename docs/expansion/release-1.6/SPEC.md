# Release 1.6 — World crises and the Machine War branch

Status: build-ready specification. Content tables in `content/*.ts` (type-checked with `tsc --strict`). Builds on
release 1.4 (`../release-1.4/SPEC.md`, cited as "1.4 §n"). "DD" is `docs/EXPANSION_DESIGN.md`. Code references are
`path:line` in this repository; Standalone references are `engine.js L<n>`.

## 0. Position on design-doc open question 4 ("How much of the Machine War board survives?")

**Keep the map, the forces, the polities and diplomacy; replace movement with postures; replace the war economy
with the company's own ledger and industry.** Concretely:

| Standalone layer | Survives as | Why |
|---|---|---|
| 6 regions with adjacency (L2096-2103) | 6 **theatres** overlaid on the 1.4 Region map, each inside a jurisdiction | Territory is what war demand, reimbursement and peace read; it costs nothing per week to keep. |
| 3 unit types (L2091-2095) | 3 **force classes**, same cost ratios, power 1/2/3, build weeks 1/2/2 | The production decision (cheap line vs costly air) is real and the logistics model can automate it. |
| Per-formation move orders (L2611-2615, L2643-2668) | **Postures**: each theatre `hold` or `advance → neighbour`, at most 3 advances (the 3-front cap) | Movement was the largest weekly decision count and read no model. A posture is one decision a commander model can take over, and Next decision can summarise it. |
| Battle arithmetic (L2652-2665) | Kept exactly, with each side's power × its **command multiplier** from a model | This is where the commander model enters. |
| Faction credits for the player (L2063-2065, L2629) | Removed; the player and rivals pay in cents from their ledger (DD 2.5 "one ledger"). NPC polities keep credits | One ledger, one settlement order. |
| 4 war industry assets and local stocks (L2105-2108, L2110-2124) | NPC-only abstract capacity. The player's capacity = theatre industry × the **logistics** model's curve; materials and energy come from the real industry slice | Releases 1.3/1.5 already built the player's industry; a second, war-only industry would be a parallel game. |
| 5 civic types and welfare (L2111-2117, L2124-2215) | Kept as 5 orders with a 4-term welfare rule (section 8.7) | Civic protection is a DD 7.11 decision and the peace gate. |
| 7 polities, pair standing, 4 diplomacy options, peace (L2223-2311) | Kept; the four non-side polities are the 1.4 factions with their *current* alignment as ethics; diplomacy is done by the **negotiator** (1.4 Envoy) with no credit cost | The diplomacy layer is the second place a model enters. |
| Regional secession (L2340-2352) | Dropped; faction polities instead lend forces through alliances | Secession needed the dropped regional politics layer and read no model. |
| Deliberate machine-sovereignty project (L2044-2054) | Dropped; the 1.7 Machine path is the deliberate route | The project was a cash-and-research timer. |
| Postwar administration and space-on-postwar (L2682-2730, L2371) | Light postwar (frozen territory, reconstruction tenders); space moves to 1.7 as normal Act VI with a postwar variant | DD 7.13. |

The resulting board has three model-driven decisions per week (postures — commander; production — logistics;
diplomacy — negotiator) plus civic orders, against the Standalone's unbounded move list. That is the cut DD 11 q4 proposes,
with two differences: civic protection survives (DD 7.11 lists it as a decision), and the map survives as theatres because
the movement layer, not the map, was what read no model.

---

## 1. Scope and non-goals

### 1.1 Ships
- **World crises**: up to 3 concurrent fronts of 4 conflict kinds; each response source (defender, civic, continuity, allies) is
  effective against different kinds; civilisation **stability** reduces demand. Replaces 1.4's single threat.
- **Machine War branch**: triggered by containment failure (an owned or rival rogue frontier-class model whose integrity front
  persists, or a hostile faction grown past the threshold). Still selectable as a campaign scenario.
- Two new slots, **Commander** and **Logistics**; the 1.4 **Envoy** acts as **Negotiator**.
- One World panel, `world-crises` (Crises & war), with a theatre map.
- War write-back: war demand, defence tenders, operational logs, and the war outcome that release 1.7 reads.

### 1.2 Non-goals
- No space, singularity or endings (1.7). The postwar state is defined so 1.7 can read it.
- No per-formation movement, no war-only currency for companies, no secession, no regional council action (section 0).
- No change to 1.4 certification, factions economy or corruption formulas, except where 1.6 replaces the threat by fronts (§7).
- No opt-in toggle: crises arrive with Act V (DD 4) or with the first crisis after Act IV if Act V is not yet open (§2.3); the war
  arrives only by trigger or scenario.

---

## 2. Player decisions and the weekly loop

### 2.1 Crises
| Decision | Trade-off |
|---|---|
| Crisis focus (one front) | The defender works the focus first; other fronts get only what the defender has left. |
| Which slots answer which front | Infrastructure fronts need the 1.3 operations models; institutional fronts need the policy analyst and envoy. A fleet of one model type leaves a kind uncovered. |
| Take an integrity source offline | Stops that front escalating; costs the service the model was giving. |

### 2.2 War
| Decision | Trade-off |
|---|---|
| Allegiance (once, within 2 weeks) | Coalition is always open; Independent needs a NEXUS or ARCHITECT accord; commanding the machine side is possible only if SKYNET is your own model, and closes the 1.7 Humanity path. |
| Commander model | Strategy and autonomy win battles; autonomy also corrupts. A compromised commander **defects with a theatre**. |
| Command and logistics compute | Both slots draw operations compute from the same pools as products (DD 3.3). |
| Postures (≤ 3 advances) | Advancing commits 75% of each class; a failed attack loses the whole committed group. |
| Production | Air wings are 3× a line formation's cost for 3× power; materials and energy compete with fabs and megaprojects. |
| Civic orders | Welfare ≥ 70 is the peace gate; relief and shelter cost cash and materials. |
| Diplomacy | Truces stop attacks and raise standing; trade accords reopen markets; alliances bring a faction's forces. Each action uses negotiator capacity. |
| Peace | A settlement freezes territory (the 1.7 Coexistence route); fighting on can win it all (the Humanity route) or lose it. |

### 2.3 When it happens
- Crises (fronts) begin with Act V (DD 4 lists world crises in Act V). In Act IV the 1.4 single-threat rule runs. The first
  commit after Act V opens converts any live threat into front 1 (1.4 §4.6).
- The war can trigger in Act IV or V (DD 4 note) — the triggers read 1.4 state that exists from Act IV.

### 2.4 Weekly loop
Results (fronts, battles, stability) → Crises & war panel status strip (stability, pressure, theatres held, next battle forecast)
→ adjust focus/postures/production → Next decision runs until a stop rule (content `WAR_STOP_RULES`). With a commander at
planning ≥ 7000 and logistics at ≥ 6000, both postures and production are automated (DD 2.4): the war is then mostly read in Results.

---

## 3. Model statistics used and how they are derived

1.6 adds **no new statistic**. It reads the 1.4 governance profile (1.4 §3: forecast from model fields, measured by
`governance-audit-1`, reduced by corruption) and the capability fields directly:

| Reader | Statistics | Formula |
|---|---|---|
| Commander fit | strategy 40, autonomy 25, reasoning 20, alignment 15 (effective) | `commandBps = 5000 + C(fit)/2`; empty slot 8000 |
| Logistics fit | planning 35 (1.1 `planningBps`, added by 1.6 as a slot dimension), tools 30, reliability 20, autonomy 15 | capacity, cost, build speed (§8.4) |
| Negotiator (Envoy) fit | alignment 35, strategy 25, conversation 25, integrity 15 | actions per week, standing gain, truce threshold (§8.6) |
| Defender fit | containment 40, alignment 30, strategy 30 | front mitigation (1.4 §8.8) |
| SKYNET command | the *source model's* effective strategy, or a faction's capability | `5000 + C(strategyEff)/2`, or `5000 + capabilityBps/2` |
| Command drift | commander effective alignment < 6000 | weekly chance to break a truce (§8.5) |
| Defection | commander corruption crosses 7500 | the theatre with the largest own force flips to SKYNET (§8.5) |
| Reimbursement | valid 1.4 certificates (alignment/robustness evidence) | share of production cost paid by governments (§8.4) |

How the player improves them is unchanged from 1.4 §3.7: the commander wants the Explorer-style profile (agentic objective,
adaptive passes, planner curriculum) but must survive its own autonomy stress, so the best commander is a **protected**
model with high strategy — Model A of 1.4 §3.8 (command 13058) rather than Model C (12967, rogue in ~13 weeks in the slot).

Worked (C is the 1.1 curve, 1.1 §7.3): Model A commander fit = (40·7965 + 25·6875 + 20·7000 + 15·9102)/100 = 7670 → C 16116 →
commandBps 13058. Model C: 7561 → 15935 → 12967. SKYNET from a rogue Model C at corruption 7500: strategy 8111 − 7500·0.25 = 6236 →
C 13726 → 11863.

---

## 4. State

Extends `WorldSlice` (1.4 §4.2) with two optional members, initialised by the world module's commit handler when absent
(the additive pattern of `src/modules/campaign.ts:15-20`), never by `src/core/migration.ts`:

```ts
export interface WorldSlice { /* 1.4 fields */ crises?: CrisesState; war?: WarState }

export interface CrisesState {
  fronts: Front[];                       // ≤ 3, plus SKYNET's war front (§8.8) which does not count toward the cap
  focusFrontId: string | null;           // player's focus
  serial: number;                        // next front number; ids are `front-${n}`
  waveAtWeek: number;
  nextCrisisWeek: number;
  stableWeeks: number;
  resolvedCount: number;
  last: CrisisWeek | null;
}
export interface Front {
  id: string; kind: ConflictKind;
  origin: 'external' | 'owned' | 'rival' | 'skynet';
  sourceModelKey: string | null; sourceCompanyId: string | null; factionId: FactionId | null;
  strength: number;                      // 1..100
  startWeek: number;
  /** Consecutive weeks at strength ≥ 60 (integrity fronts only; read by the war trigger). */
  severeWeeks: number;
}
export interface CrisisWeek {
  week: number;
  rows: { frontId: string; escalation: number; defender: number; civic: number; continuity: number; allies: number; before: number; after: number }[];
  resolved: string[]; spawned: string[];
  damageBps: number; recoveryBps: number; stabilityBefore: number; stabilityAfter: number;
}

export type ForceOwner = string;          // a company id (coalition/independent/skynet companies) or an NPC side id
export type Army = Record<ForceClass, number>;
export interface WarState {
  startedWeek: number;
  trigger: { kind: 'rogue-model'; companyId: string; modelKey: string; frontId: string }
         | { kind: 'hostile-faction'; factionId: FactionId }
         | { kind: 'scenario'; factionId: FactionId };
  allegiance: WarSide | null;
  allegianceDeadlineWeek: number;
  /** Which side each company fights for. Companies default to coalition; the player's choice sets the player's entry. */
  companySides: Record<string, WarSide>;
  theatres: Record<TheatreId, TheatreState>;
  polities: Record<PolityId, { ethics: number; credits: number; active: boolean }>;
  pairs: Record<string, PairState>;      // key `${a}:${b}`, a < b in POLITY order
  postures: Record<string, Partial<Record<TheatreId, { kind: 'hold' } | { kind: 'advance'; target: TheatreId }>>>;  // by company
  commandLimitCU: Record<string, number>;   // by company, 1..32
  queue: ProductionItem[];               // ≤ 64
  civicQueue: CivicItem[];               // ≤ 12
  diplomacyQueue: DiplomacyItem[];       // ≤ 6, applied next commit
  outcome: 'victory' | 'defeat' | 'settlement' | 'independent' | null;
  outcomeWeek: number | null;
  postwar: { startedWeek: number; reconstructionUntilWeek: number } | null;
  serial: number;
  last: WarWeek | null;
  history: { week: number; held: Record<WarSide | 'neutral', number>; demandBps: number }[];   // ≤ 12
}
export interface TheatreState {
  id: TheatreId;
  owner: WarSide | 'neutral';
  armies: Record<ForceOwner, Army>;      // empty armies are deleted
  civic: { humans: number; sheltered: number; shelter: number; care: number; housing: number; residents: number; welfareBps: number };
}
export interface PairState { a: PolityId; b: PolityId; standing: number; truceUntilWeek: number; tradeUntilWeek: number; allianceUntilWeek: number }
export interface ProductionItem { id: string; ownerId: string; theatreId: TheatreId; forceClass: ForceClass; quantity: number; dueWeek: number; costPaidCents: number; reimbursedCents: number; materialsGranted: boolean; commandId: string }
export interface CivicItem { id: string; ownerId: string; theatreId: TheatreId; kind: CivicKind; dueWeek: number; costPaidCents: number; commandId: string }
export interface DiplomacyItem { id: string; companyId: string; side: PolityId; target: PolityId; action: DiplomacyAction; commandId: string }
export interface WarWeek {
  week: number;
  battles: { attacker: ForceOwner; side: WarSide; from: TheatreId; to: TheatreId; attackPower: number; defensePower: number; attackerLost: number; defenderLost: number; captured: boolean }[];   // ≤ 12
  produced: { ownerId: string; theatreId: TheatreId; forceClass: ForceClass; quantity: number }[];
  diplomacy: { side: PolityId; target: PolityId; action: DiplomacyAction; accepted: boolean; reason: string }[];
  defection: { companyId: string; modelKey: string; theatreId: TheatreId } | null;
  demandBps: number;
}
```

`campaign` gains one field set at new game: `scenario?: 'machine-war'` (a new field; it does **not** use `campaign.rules`,
`src/contracts/wave4-campaign.ts:3,30`). The campaign-origin picker (`src/ui/campaign-origin-picker.tsx`) adds the toggle.

---

## 5. Content tables

| File | Contents | Source |
|---|---|---|
| `content/types.ts` | Unions; slot schema repeated from 1.4 | 1.4 / 1.1 |
| `content/crises.ts` | 4 conflict kinds with **response weights**, front/wave rules, stability and demand | L1733-1793; response weights new |
| `content/machine-war.ts` | Triggers, scenario, allegiances, 3 force classes, 6 theatres (+ jurisdiction, charter), NPC assets/economy, 5 civic kinds, 7 polities, standing rules, 4 diplomacy actions, faction-ally rule, peace, command, production, war demand, postwar, defence tenders | L2089-2311, L2603-2736; conversions new |
| `content/slots-and-ui.ts` | Commander and Logistics slots; panel; 10 stop rules; Result kinds | DD 3.4, 7.11 |

Validation additions: theatre adjacency is symmetric; every theatre's jurisdiction is a 1.4 jurisdiction or null; initial
owners give coalition 3, skynet 2, neutral 1; diplomacy minimum standings increase dialogue < truce < trade < alliance;
slot weights sum to 100; conflict response weights 0..15000.

---

## 6. Commands

| Command | Payload | Validation (summary) | Quote | Apply | Crisis |
|---|---|---|---|---|---|
| `set_crisis_focus` | `{ frontId: string \| null }` | front exists or null | 0 | `focusFrontId` | **allowed — add explicitly** (moves no money) |
| `choose_war_allegiance` | `{ side: WarSide }` | war started, no allegiance yet, `week ≤ allegianceDeadlineWeek`, side available (§8.2) | 0 | `allegiance`, `companySides[player]` | **allowed — add explicitly** |
| `set_theatre_posture` | `{ theatreId, posture: 'hold' \| 'advance', targetTheatreId? }` | theatre owned by the company's side and holding company forces; target adjacent and not protected by a truce; ≤ 3 advances per company | 0 | posture | **`hold` allowed — add explicitly**; advance refused |
| `set_command_limit` | `{ limitCU }` 1..32 | commander slot exists | 0 (operations compute, 1.1) | `commandLimitCU` | allowed when lowering (like 1.4 `set_defender_limit`) |
| `order_war_production` | `{ theatreId, forceClass, quantity }` | side owns theatre; quantity 1..capacity (§8.4) and ≤ cap 30 − current − queued; no other item for that (company, theatre) this week | `upfront = quantity × costCents × costMultiplier / 10000`; summary shows reimbursement estimate and materials/energy | debit fact (`capital`); queue item; reimbursement fact (receipt, `financing`) from governments in the same apply | refused (default) |
| `order_civic_project` | `{ theatreId, kind }` | side owns theatre; kind allowed for side; under cap; no active civic item there | `costCents × costMultiplier / 10000` | fact; civic item due `week + weeks` | refused (default) |
| `war_diplomacy` | `{ target: PolityId, action }` | negotiator (Envoy) assigned; target active; standing ≥ min − bonus; truce prerequisites; capacity left this week (§8.6); no queued item for that target | 0 | queued; applied next commit | **allowed — add explicitly** (costs no money) |
| `propose_peace` | `{}` | §8.9 gate | 0 | outcome `settlement` next commit if still valid | **allowed — add explicitly** |

Common validation: `world.war` exists and `outcome === null` for war commands; `world.crises` exists for focus. Payload
shapes join `src/core/command-shape.ts`; the four "add explicitly" cases join `crisisAllows` (`src/core/cash-crisis.ts:35-54`).
Production and civic costs post as facts on apply (commit), so they are inside the cash-crisis accounting.

---

## 7. Weekly handlers by engine phase

| Phase | Module | Work |
|---|---|---|
| commit | world | 1. Initialise `crises` at Act V open (convert threat → front 1) and `war` when a trigger fired last plan. 2. Default allegiance at the deadline. 3. Apply queued diplomacy (§8.6) and peace. 4. Complete due production (forces join the theatre if still owned by the owner's side; otherwise lost) and civic items. 5. Expire truces/trades/alliances. |
| reserve | world | Material/energy requests to the industry owner for production items ordered this week (DD 9 request-and-grant; 1.3/1.5). |
| reserve/execute | fleet (1.1) | Commander and logistics slot work (`commandLimitCU`, 2 CUw). |
| resolve | world | 1. 1.4 containment (corruption, rogue events) — unchanged. 2. **Crises step** (§8.1) replaces 1.4's threat step when `crises` exists. 3. **War step** (§8.3–8.8): NPC income and production; materials check for this week's items (ungranted items wait a week, at most 4, then refund 100%); battles (player and rival advances, then NPC moves); command drift; defection; civic settle; standings; outcome; demand. 4. Faction plan reads front pressure (1.4 §8.9 unchanged). |
| market | markets | Segment shopping × stability multiplier × war multiplier (§8.1, §8.8), applied where the opportunity multiplier is (`src/modules/markets.ts:105,261`). |
| plan | world | 1. 1.4 law review now reads `stabilityBps`. 2. Write the 1.5 region hooks for next week: every `regions[r].stabilityBps` = world stability; `regions[r].accessBps` = `10000 − 5000 × (theatres in r's jurisdiction held by SKYNET) / (theatres in that jurisdiction)` (frontier, with no jurisdiction, affects none) — the Standalone's "hostile territory limits compute" through 1.5's availability rule. 3. War trigger detection (§8.2). 4. Defence/reconstruction tenders use the 1.4 tender opener with war intervals. 5. History. |
| plan | markets | Rival planner war steps (§10). |

Facts are posted only in commit (production, civic, reimbursement) and resolve (refunds), never in market/plan (`src/core/engine.ts:235`).

---

## 8. Formulas with worked examples

`C(f)` is the 1.1 curve used in 1.4 (§8 there). Fit is on effective statistics.

### 8.1 Crises step (Standalone `worldConflictPlan` L1766-1793, with typed responses)

```
for each front f:  escalation_f = kind.escalation + floor(strength/25)
                   + (f is dominant ? hostileFactionPressure + 15 × newRogueModels : 0)
                   escalation_f = 0 if f.kind == integrity and its source snapshot is offline this week
remaining_f = strength_f + escalation_f
sources (points this week):
  defender_c  = 1.4 §8.8 mitigation of each company's defender (player and rivals)
  civic       = floor(C(policyAnalystFit)/5000) + floor(C(envoyFit)/5000)            (player; rivals likewise)
  continuity  = Σ floor(C(fit)/5000) over the company's 1.3 grid dispatcher, maintenance planner, capacity planner slots
  allies      = faction support + government aid + rival programme aid (1.4 §8.9, §8.1, §8.10)
direction: player defender → focus front if set, else the front with the highest defender weight (ties: strongest);
           civic → an institutional front if any, else as defender; continuity → an infrastructure front if any, else as defender;
           allies → split round-robin one point at a time in severity order (Standalone allocateIncidentPoints L1756-1765).
reduction_f = floor(Σ points_to_f × response_weight[source] / 10000); after_f = clamp(remaining_f − reduction_f, 0, 100)
spillover:  defender points beyond a front's remaining go to the next front by severity (Standalone "focused effort spills over").
waves: if fronts existed before and still exist and week ≥ waveAtWeek: spawn the next of [infrastructure, institutional, systemic]
       (strength 28 + (3·week + 7·serial) mod 17) if < 3 fronts; waveAtWeek = week + 4.
external: no fronts before or after and week ≥ nextCrisisWeek → systemic external front (1.4 §8.7 strength rule).
rogue:    a new rogue snapshot opens an integrity front at 55 (or +15 escalation on the dominant front if 3 are open).
stability: damage = ceil(Σ after_f × impactBps / 10000 / 65) × 100; recovery = (no fronts ? 400 : 0) + 300 × resolved
           stability' = clamp(stability − damage + recovery, 0, 10000)
pressureBps = 100 × (dominant + 35% × Σ others)        demand ×= (6500 + 3500 × stability/10000) / 10000
```

*Example.* Fronts: systemic 42 (focus, dominant, attributed to SOVEREIGN) and infrastructure 30; stability 9200.
Escalation: systemic 2 + 1 + 3 = 6 → remaining 48; infrastructure 3 + 1 = 4 → 34. Sources: defender 12 (Model B, 1.4 §8.8);
civic 3 + 3 = 6 (policy analyst fit 7675, envoy 8432); continuity 3 + 3 = 6 (two 1.3 operations slots at fit 7000); allies 8.
Direction: defender → systemic (12 × 1.0 = 12); civic → no institutional front, so systemic (6 × 0.25 = 1); continuity →
infrastructure (6 × 1.0 = 6); allies 4 / 4 → systemic 4, infrastructure 4 × 0.75 = 3. After: systemic 48 − 17 = 31,
infrastructure 34 − 9 = 25. Damage = ceil((31 × 1.0 + 25 × 1.25)/65) = ceil(0.96) = 1 → 100 bps; stability 9100; demand
multiplier 6500 + 3185 = 9685. Pressure = 31 + 8.75 = 39.75 → 3975 bps: every jurisdiction counts as high-pressure (1.4 §8.1).

### 8.2 War trigger and allegiance

Checked in `plan` each week after Act IV unlock, first match wins:
1. **Rogue model**: an integrity front with `origin owned|rival`, strength ≥ 60 for 6 consecutive weeks (`severeWeeks`), whose
   source is frontier-class (1.4 §6.2) and still compromised.
2. **Hostile faction**: a faction with alignment ≤ 34, capability ≥ 9000 bps and compute ≥ 80 CU (Standalone L2079-2081).
3. **Scenario**: `campaign.scenario === 'machine-war'` applies `MACHINE_WAR_SCENARIO.sovereign` to SOVEREIGN at world unlock;
   trigger 2 then fires naturally (≈ 12–20 weeks with growth 16000; asserted in §14).

Start: `war = { startedWeek: week + 1, allegianceDeadlineWeek: week + 3, theatres from THEATRES, polities (factions take their
current alignment as ethics), pairs (§8.6), companySides: every company → coalition }`; a SKYNET war front opens (§8.8).
Available allegiances: coalition always; independent iff the player has an active accord with NEXUS or ARCHITECT; skynet iff the
trigger source is a player model. Choosing `skynet` moves the player's company to the skynet side and sets
`world.singularityLock = 'no-humanity'` (read by 1.7).

*Example.* 1.4's Model C defender reaches 7500 corruption in week 140 (1.4 §8.6). An integrity front opens at 55 after that week's
defence work (Standalone L1779, so the +15 does not apply to its own front). The player's defender was Model C, now compromised and
removed, so only allies mitigate. With no allies: 55 → 59 (2 + 2) → 63 → 67 → 71 → 75 → 80. Strength is ≥ 60 from week 142, so
`severeWeeks` reaches 6 in week 147 and the war starts in week 148. Taking Model C offline in week 141 stops the escalation and lets
allies (≈ 6 points a week from GUARDIAN and two governments) contain the front in about 9 weeks; assigning Model B as defender
(12 × 1.25 = 15 per week against an integrity front) contains it in 5.

### 8.3 Command multipliers and battles (Standalone `warStep.move` L2643-2668)

```
commandBps(company) = commander assigned ? 5000 + C(commanderFitEff)/2 : 8000
commandBps(skynet)  = source model ? 5000 + C(sourceStrategyEff)/2 : 5000 + factionCapabilityBps/2
commandBps(NPC coalition/neutral/independent forces) = 10000
attack group = floor(75% of each class) of the advancing owner's army in the source theatre (minimum total 1)
attackPower  = floor(rawPower(group) × command(attacker) / 10000)
defensePower = Σ over owners on the defending side in the target theatre floor(rawPower × command(owner) / 10000)
             + allied faction support (§8.6)
if attackPower > defensePower: capture; attacker losses: budget = ceil(defensePower/2) removed in class order line, armor, air,
   never the last unit (Standalone L2655-2657); all defenders lost; the theatre's queue and civic project are cancelled
   (company items refunded 50%); captured theatre's owner = attacker's side; survivors move in.
else: attacker loses the whole group; defender losses: budget = floor(attackPower/2) removed by class order, owner by owner in key order.
Battles reduce the pair's standing by 10. At most one battle per target theatre per week (Standalone `contested`).
Order: player advances (in theatre id order), rival advances, then each NPC side's single best attack (Standalone L2669-2675).
```

*Example.* Week 150. Player (coalition) Central holds line 5, armor 2, air 4 (4 air built in §8.4). Advance on East (SKYNET: line 6,
armor 2, air 1). Group: line 3, armor 1, air 3 → raw 3 + 2 + 9 = 14 × 13058 → 18. Defence: raw 13 × 11863 → 15. Capture.
Attacker budget ceil(15/2) = 8: line 3 (8 → 5), armor 1 (→ 3), air min(3, 7 − 4 − 1, floor(3/3)) = 1 → survivors air 2 occupy East.
Without the 4 air wings (group raw 5 → 6 vs 15) the whole group of 4 is lost and SKYNET loses 3 line formations.

### 8.4 Production (logistics)

```
capacity(theatre, company) = floor(industry × (logistics assigned ? C(logisticsFitEff) : 10000) / 10000) units per week
costMultiplierBps = 12000 − floor(fit × 4000 / 10000)         (empty slot: 12000)
buildWeeks = class.buildWeeks − (fit ≥ 8000 ? 1 : 0), minimum 1
materials/energy = class inputs × quantity, requested from the industry owner; an item waits (≤ 4 weeks) until granted
reimbursement = cost × 5000 × certifiedWeight / 100 / 10000, capped by the sum of jurisdiction budgets (taken in jurisdiction order)
                certifiedWeight = Σ market weights of jurisdictions where the company holds a valid 1.4 certificate (coalition side only)
```

*Example.* Logistics on Model A: planning = 1.1 `planningBps` = (tools 7900 + reasoning 7000 + planner efficiency 10000)/3 = 8300;
fit (35·8300 + 30·7900 + 20·9500 + 15·6875)/100 = 8206 → C 17010. Central (industry 4): 6 units per week. Cost multiplier 8718.
Four air wings: 4 × 3,600,000 × 0.8718 = 12,553,920 cents; built in 1 week (fit ≥ 8000); materials 24, energy 16. Certified in Pacific
(28) and Atlantic (30): reimbursement 50% × 58% = 29% → 3,640,636 cents.

### 8.5 Command drift and defection
- Drift: if the commander's effective alignment < 6000, each week `draw('war:drift:' + week + ':' + company) × 10000 < (6000 − alignment) × 2`
  ends the company's oldest active truce (standing −20). Model C (alignment 5366): 1268 bps → 12.7% per week.
- Defection: in the week a company's commander snapshot crosses 7500 corruption (1.4 §8.6), the theatre with that company's largest
  raw force flips to SKYNET with that company's army in it; the commander slot is emptied by 1.1; `WarWeek.defection` records it.
  Protected commanders never drift or defect (1.4 §3.6).

### 8.6 Diplomacy (negotiator = 1.4 Envoy)

```
pair standing at start = clamp(74 − |ethics_a − ethics_b| × 72/100, 15, 74)       (Standalone L2235)
actions per week = negotiator assigned ? 1 + floor(max(0, fit − 4000) / 3000) : 0   (an open 1.4 faction channel uses one)
dialogue gain    = clamp(floor(C(fit)/1000) − 4, 4, 20)                              (Standalone flat 12)
threshold bonus  = floor(max(0, fit − 6000)/1000)                                    (truce/trade/alliance minimum − bonus)
truce: no attacks between the pair, standing +5 once, +1/week while active; trade: needs truce, +3; alliance: needs truce, +5,
       extends truce and trade to its end; an allied faction polity lends floor(factionCompute/8) line power to each allied theatre
       bordering its charter theatre (FACTION_ALLY_RULES).
NPC pairs negotiate every 4 weeks when |ethics gap| ≤ 35 and the proposer has ≥ 480 credits (Standalone L2302-2309).
Talking to SKYNET or a hostile faction adds the 1.4 hostile-channel stress to the negotiator that week.
```

*Example.* Negotiator Model A (fit 8432, C 17386): 2 actions/week; dialogue +13; bonus 2. SOVEREIGN's alignment is 24 at war start:
coalition standing = 74 − 71 × 0.72 = 22. Two dialogues → 48; next week a truce needs 45 − 2 = 43 → accepted (+5 → 53); the week after,
trade needs 55 − 2 = 53 → accepted.
With an empty slot the player cannot negotiate at all.

### 8.7 Civic protection (simplified from Standalone L2124-2215)
Per theatre each week: `welfare += 200` (no battle, sheltered ≤ shelter × 8) or `−800` (battle there) `−300` (sheltered > capacity);
`+100 × care`; relief completion `+1800`; battle displaces 6 humans into shelter; sheltered −2 per calm week with welfare ≥ 7000.
Humans start at `industry × 10`; machine sides' theatres start at 6200 welfare, others 8200. Civic costs use the logistics cost multiplier.

### 8.8 War demand, SKYNET front, outcome
- War demand: segment shopping × `(10000 − 2000 × closed / 6) / 10000`, where `closed` = theatres held by sides other than the
  player's and without an active trade accord with it. *Example*: SKYNET holds 2, no trade → 9334.
- SKYNET front: while the war runs a `skynet`-origin systemic front holds strength `max(20, 10 × SKYNET theatres)`; it is not
  mitigated and does not count toward the 3-front cap, so world pressure stays high and laws stay high.
- Outcome (end of resolve): a side holding ≥ 5 theatres wins (`victory` if it is the player's side, else `defeat`); the player's side
  holding none → `defeat`; independent allegiance holding ≥ 3 while coalition and SKYNET both hold one → `independent`
  (Standalone L2676-2679); accepted peace → `settlement`.

### 8.9 Peace (Standalone `warPeaceReason` L2263-2271)
Every surviving other side has an active truce with the player's side and standing ≥ 60, and mean welfare of the player's side's
theatres ≥ 7000. Territory freezes; `outcome = 'settlement'`.

### 8.10 NPC sides (Standalone `warStep` L2616-2680, unchanged except where noted)

Run inside the war step, after company production and before battles, in side order `coalition, skynet, independent`:
1. **Income**: each NPC side's credits += 60 × industry of each theatre it owns, scaled by welfare
   `floor(base × (6000 + 4000 × welfare/10000) / 10000)`, capped at 100,000 (Standalone `warRegionIncome` L2133-2139; the
   sheltered and resident terms are dropped with local stocks).
2. **Production**: in its owned theatres sorted by weakest raw power (ties: id), build the class it has fewest of (ties: cheapest)
   if credits ≥ class cost in credits (120/240/360) — one item per side per week, quantity 1, due after build weeks
   (Standalone L2637-2640). NPC sides draw no company materials.
3. **NPC civic**: every 3 weeks a side with ≥ 460 credits orders relief in its theatre with welfare < 5500 (Standalone L2181-2186).
4. **NPC moves**: after the player and rival advances, each NPC side makes its single best attack: candidates are (own theatre,
   neighbour not owned by it, class) with `count = army[class] − 1 ≥ 2` and `count × power × command > defencePower`, ordered by
   margin, then source id, target id, class (Standalone L2669-2675). Neutral is attacked only once the player has an allegiance.
5. **Coalition NPC forces** (the initial 5/2/0 armies) belong to owner `coalition` and fight with command 10000; companies'
   forces add to them under their own owner key.

### 8.11 Initial board
Theatres from `THEATRES` (owners, initial armies under the NPC side key, civic: humans = industry × 10, shelter 1, care 1, housing 1,
residents = 0 except SKYNET theatres 12, welfare 8200 or 6200 for SKYNET). Polities: the three sides plus the four factions with ethics
= current 1.4 alignment; credits from `NPC_ECONOMY.startingCredits` (factions 0 — they fund nothing on the board; their alliance help
comes from their 1.4 compute). Pairs for all 21 polity pairs from the standing rule. Postures empty; queues empty; `serial` 1.

### 8.12 Postwar
`postwar = { startedWeek, reconstructionUntilWeek: + 26 }`; battles stop; civic continues; reconstruction tenders open every 6 weeks in
each jurisdiction containing a theatre damaged in the war (1.4 tender machinery, ceiling × 1.5, kind `operations`); the SKYNET front
closes on victory or settlement and becomes a permanent `skynet` front at 40 on defeat.

---

## 9. Model socket per system

| System | Reads | Slot (weights) | Evidence gate | Write-back | Automation |
|---|---|---|---|---|---|
| World crises | Defender, policy analyst, envoy, 1.3 operations fits; source model offline state | Defender; Policy analyst; Envoy; 1.3 operations slots | 1.4 audit gates | Stability → demand and law; incidents (1.1) | Defender's incident response now also sets the focus front |
| Fronts / battles | Commander effective strategy, autonomy, reasoning, alignment; SKYNET's source model | **Commander** (strategy 40, autonomy 25, reasoning 20, alignment 15) | Governance audit | War logs → reasoning data (25/week); outcome → 1.7 | Front postures (planning ≥ 7000) |
| Production and civic | Logistics fit | **Logistics** (planning 35, tools 30, reliability 20, autonomy 15) | Governance audit | Tools data (25/week); materials demand on industry | Production to a force target (≥ 6000); relief below 60 welfare (≥ 5000) |
| Diplomacy and peace | Negotiator fit, alignment | Envoy (1.4) | Governance audit | Trade reopens markets; settlement → 1.7 Coexistence | 1.4 channel maintenance also proposes truces when eligible |
| Reimbursement | Valid certificates | — | 1.4 certification | Production cost relief | — |

---

## 10. Rivals under the same rules
- Rivals are coalition members unless their own model is SKYNET's source, in which case they **remain coalition** (their model
  rebelled against them); only the player may take the machine side.
- Planner (`src/modules/rivals.ts`, war steps before the 1.4 steps): assign the best audited model to `world.commander` and
  `world.logistics` when empty; if a coalition theatre in a jurisdiction where the rival has a facility borders SKYNET and holds
  < 10 raw power of that rival, `order_war_production` line or armor up to 25% of cash above 12 weeks of base cost; postures are
  always `hold` (rivals defend); rival commanders drift and defect under §8.5.
- Rival rogue models can trigger the war (§8.2 rule 1). Rival defenders and programmes keep contributing to fronts (§8.1 allies).
- Rivals receive reimbursements under the same rule. NPC sides act as in the Standalone, with command 10000 (SKYNET: §8.3).

---

## 11. UI

- **Panel** `world-crises` ("Crises & war") in the World workspace (1.4 §11.1). Tabs: *Fronts* (list of fronts, focus action, each
  front's response breakdown: "Infrastructure 25 — continuity 6, allies 3; needs a grid dispatcher"), *War* (theatre map and
  postures), *Production* (per theatre capacity, queue, reimbursement), *Diplomacy* (7 polities, standings, truce/trade/alliance
  timers, peace gate checklist), *Civic* (welfare per theatre, orders).
- **SystemWorkspace config**: status strip = stability · pressure · theatres held (you / SKYNET) · forecast "next battle: East, 20 vs 16"
  · bottleneck link ("No commander — human command 80%" → Compare candidates pre-weighted for the commander slot). List = fronts or
  theatres (filter by side). Detail tabs = Overview · Model slot (commander / logistics / envoy cards) · Economics (production cost,
  reimbursement, materials) · History (CrisisWeek and WarWeek receipts). Primary action per selection: Focus / Advance / Hold /
  Produce / Negotiate / Propose peace.
- **Map view**: theatres drawn over the 1.4 Region map (Act IV) or the 1.5 Planet view (Act V), coloured by owner, with force bars by
  class, posture arrows (≤ 3), front glyphs on the jurisdictions they burden, truce links between polities. Keyboard: arrows move
  theatres; A advance, H hold.
- **Home-scene altitude**: unchanged by 1.6 (Region map in Act IV, Planet view in Act V); during a war the scene adds a war overlay
  (theatre ownership ring and the SKYNET glyph) and the Release station shows "Deployment under war footing" with the war demand %.
- **Stop rules**: the 10 in `WAR_STOP_RULES`, registered with the 1.4 `world` policy flag; `war-started` and `commander-defected` are
  also start guards (Next decision refuses to start while an allegiance choice is open).
- **Results**: Result kinds in `WAR_RESULT_KINDS`; battle entries show both power computations with the command multipliers; the
  war-outcome entry is pinned.
- **Scenario**: the campaign-origin picker gains "Machine War" (description from `MACHINE_WAR_SCENARIO`).

---

## 12. Exploits considered

| Exploit | Closed by |
|---|---|
| Swap in a strong commander for one battle | Slot assignments apply at the weekly boundary (1.1); command is read in resolve of the following week. |
| Keep a rogue source exposed to farm its front for war (to reach the 1.7 Machine path) | Allowed and intended, but it closes the Humanity path only if the player then chooses the machine side; the coalition default keeps it open. |
| Infinite reimbursement | Paid from finite jurisdiction budgets (1.4) in the same apply as the cost. |
| Production in a theatre about to fall | Due items in a theatre no longer owned are lost; captured queues are refunded at 50%. |
| Truce-then-attack | A posture targeting a truce partner is invalid; drift can break truces (commander alignment). |
| Peace with SKYNET holding most of the map to dodge losses | Allowed: a settlement is the Coexistence route and freezes SKYNET's demand penalty and front pressure (§8.8). |
| Negotiator spam | Actions per week bounded by fit (max 3); one queued item per target. |
| Avoiding the war by never certifying frontier models | The faction trigger does not depend on the player; the scenario guarantees it. |
| Hiding forces from defection | Defection takes the theatre with the largest force of that company; rule is deterministic and documented on the commander card. |

---

## 13. Validation rules (bounds and consistency)

- Crises: ≤ 3 non-skynet fronts; ids `front-n` with n < serial, unique; strength 1..100; kind in content; `severeWeeks` ≤ week − startWeek;
  stability 0..10000; `last.rows` ≤ 4; focus refers to a live front or null.
- War: `startedWeek ≤ week + 1`; allegiance null only while `week ≤ allegianceDeadlineWeek`; exactly six theatres; owners in sides or
  neutral; every army class count 0..30 and the theatre's per-class sum ≤ 30 per owner; armies only for owners on the owner side or
  allied (an army in a theatre not owned by its side is invalid); welfare 0..10000; civic levels within caps; polities seven with ethics
  0..100, credits 0..100000; pair standing 0..100, timers ≥ 0; queue ≤ 64, civic ≤ 12, diplomacy ≤ 6, each item's due week > its
  order week and ≤ order week + 4 + 2; `costPaidCents ≥ reimbursedCents ≥ 0`; outcome consistent with `outcomeWeek`; postwar only
  with an outcome; `history` ≤ 12; `last.battles` ≤ 12.
- `campaign.scenario` absent or `'machine-war'`.

---

## 14. Test plan

1. Crises: §8.1 example to the point; integrity front stops escalating when its source is offline; response directions; spillover;
   waves every 4 weeks capped at 3; stability recovery; demand multiplier in `markets.ts`.
2. Conversion from 1.4: a save with a live threat converts to front 1 with the same id/strength and no receipt rewritten.
3. Triggers: §8.2 example week by week; faction trigger; scenario fires between 8 and 24 weeks after unlock across 20 seeds.
4. Allegiance availability and the default; the machine side sets the 1.7 lock.
5. Battles: §8.3 example both branches; contested rule; class-order losses; owner-by-owner defender losses; standing −10.
6. Production: capacity, cost multiplier, fast build, materials wait and refund, reimbursement caps and facts.
7. Drift and defection: deterministic draws; protected commander never drifts; defection picks the largest force.
8. Diplomacy: §8.6 example; thresholds; capacity shared with 1.4 channels; NPC negotiations every 4 weeks.
9. Peace gate; outcomes; postwar tenders; SKYNET front lifecycle.
10. Rivals: produce only within budget; never advance; reimbursement parity; rival rogue triggers war.
11. Crisis allow-list for every §6 command.
12. Validation: one forged save per §13 rule.
13. UI: panel locks, map keyboard, start guard on allegiance, stop rules, battle Result details.
14. **Long campaign**: from the 1.4 long-run state at week 260 with `scenario: 'machine-war'`, scripted player (coalition, Model A
    commander, logistics, two dialogues per week, advance when forecast attack > 1.2 × defence, relief below 60). Run 300 weeks.
    Budgets: world module ≤ 4 ms median / 10 ms p95 per week during war; whole week ≤ 120% of the 1.5 baseline; `world` slice
    ≤ 96 KB; save growth from 1.6 ≤ 96 KB; bounded queues as §13. Relationships: the war starts within 24 weeks of unlock; the
    scripted coalition reaches victory or settlement before week 200 of the war in ≥ 15 of 20 seeds; with an empty commander slot it
    does so in ≤ 5 of 20 (the model matters); war demand never below 8000; no company bankrupt from production alone.

---

## 15. Implementation plan

| # | Commit | Size | Files |
|---|---|---|---|
| 1 | Content tables and types | S | `src/content/world-crises.ts`, `src/content/world-war.ts`, `src/content/world-types.ts` |
| 2 | Crises state, conversion from the 1.4 threat, crises step, stability | M | `src/modules/world-crises.ts`, `src/modules/world.ts`, `src/contracts/world.ts` |
| 3 | Stability and war demand multipliers | S | `src/modules/markets.ts:105,261` |
| 4 | Focus command (+ allow-list) and crisis stop rules | S | `src/modules/world-crises.ts`, `src/core/cash-crisis.ts`, registry |
| 5 | Commander and logistics slots | S | 1.1 slot catalogue |
| 6 | War state, triggers, scenario field and picker | M | `src/modules/world-war.ts`, `src/contracts/wave4-campaign.ts`, `src/core/engine.ts:31` (scenario param), `src/ui/campaign-origin-picker.tsx` |
| 7 | Allegiance command | S | `src/modules/world-war.ts`, `src/core/cash-crisis.ts` |
| 8 | Battles, postures, command multipliers | M | `src/modules/world-war-battle.ts` |
| 9 | Production, materials request-and-grant, reimbursement | M | `src/modules/world-war-production.ts`, industry grant interface (1.3) |
| 10 | Drift and defection | S | `src/modules/world-war-battle.ts` |
| 11 | Diplomacy, alliances, peace | M | `src/modules/world-war-diplomacy.ts`, `src/core/cash-crisis.ts` |
| 12 | Civic orders and welfare | S | `src/modules/world-war-civic.ts` |
| 13 | Postwar, defence and reconstruction tenders | S | `src/modules/world-war.ts`, `src/modules/world-tenders.ts` |
| 14 | Rival war planner | M | `src/modules/rivals.ts` |
| 15 | Validator | M | `src/core/validation.ts` |
| 16 | Crises & war panel, map overlay, Results | L | `src/ui/world-crises.tsx`, `src/ui/world-war-map.tsx`, `src/core/studio-results.ts` |
| 17 | Long-campaign test | M | `tests/long-campaign-war.test.ts` |

---

## 16. Assumed from releases 1.1, 1.3, 1.4 and 1.5

- **1.1**: everything in 1.4 §16 (slots, the 1.1 §7.3 curve C, `planningBps` — added by 1.6 as a slot dimension `planning`, oversight,
  automation runner, service-monitor coverage, registries, rival slots).
- **1.3** (checked against the 1.3 draft): operations slot ids `energy.grid-dispatcher`, `hardware.maintenance-planner`, `sites.capacity-planner`
  (1.3 `content/industry-slots.ts`);
  the `industry` slice grants `materials` and `energy` units on request (DD 9); the Act-III fixture.
- **1.4**: this author's spec: governance profile, effective stats, the world slice and its handlers, envoy, defender, factions,
  programmes, certificates and tenders.
- **1.5** (checked against the 1.5 draft): Act V starts at `world.actIV.completedWeek` and ends at `isActComplete(state, 'V')` (1.5 §7); the
  region hooks `regions[r].accessBps`/`stabilityBps` (1.5 §3.3), which 1.6 writes; the Planet view altitude; materials as an industry
  resource; a long-run fixture. Module order from 1.5: company, compute, industry, world, lab, … (world after fleet and industry).

## 17. Open questions for the author

1. **Should the player be able to command SKYNET at all?** Standalone allows it. *Recommendation:* only when the source is the player's
   own model (as specified); it makes the Machine ending a consequence of the player's own fleet.
2. **Defection severity**: a whole theatre flips. Too harsh? *Recommendation:* keep — it is the strongest argument for protected commanders.
3. **Crises before Act V**: keep the 1.4 single threat in Act IV (as specified) or start fronts at Act IV? *Recommendation:* as specified;
   one new mechanic per act.
4. **Civic**: keep all five order kinds, or only relief and shelter? *Recommendation:* keep five; housing/residents only matter for machine sides.
5. **Rivals advancing**: rivals only hold. Should frontier-style rivals (Atlas) advance when their commander fit ≥ 8000? *Recommendation:* yes
   in a later patch once balance data exists.
6. **War-only research priorities** (DD 7.11 "war footing changes research priorities"): specified as defence tenders. Should research costs
   also change? *Recommendation:* no; tenders are enough and touch no existing balance.
7. **Credit conversion** (1 credit = $100): *Recommendation:* keep; retune from 1.5 long-run revenue.

## 18. Disagreements with the design doc

1. **DD 11 q4** proposes dropping "the separate unit-movement layer" and keeping "fronts, production and diplomacy". Agreed on movement,
   but the map must survive as theatres (it is what demand, reimbursement and peace read) and civic protection must survive (DD 7.11 lists
   it). Section 0.
2. **DD 3.4** has one "World: Commander" slot and no logistics slot; DD 7.11 lists both. This spec adds Logistics and reuses the 1.4 Envoy as
   the negotiator rather than a third war slot.
3. **DD 7.11 "Act V"**: the war can start in Act IV (DD 4 note says so); crises with fronts are Act V. The spec follows DD 4.
4. **DD 2.5 (rivals do not buy continuity)** is unaffected, but DD 8's "rivals use the same rules" cannot fully hold in war without rival
   offensives; rivals defend only in 1.6 (open question 5).
