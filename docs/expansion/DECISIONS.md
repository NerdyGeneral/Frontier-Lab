# Decisions before building the expansion

This is the single list of decisions the author must make before each expansion release is built.
It collects every "open question for the author" and every "disagreement with the design doc" from
the seven release specifications, plus the places where the specifications disagree with each
other. The design itself is [../EXPANSION_DESIGN.md](../EXPANSION_DESIGN.md); the specifications
are in the `release-1.x/` folders next to this file.

How to read an entry:

- **Id.** `X-nn` is a disagreement between specifications. `R1` to `R7` are releases 1.1 to 1.7;
  `Q` is that spec's open question number and `D` its disagreement number, so `R3-Q7` is release
  1.3, section 16, question 7. `DD-n` is an open question of the design document itself.
- **Recommended by.** The spec (and section) that recommends the answer. "Design doc" means the
  answer is a proposal made in this revision of the design document.
- **Change later.** What it costs to change the answer once the release that depends on it has
  shipped.
- **Status.** *Adopted (pending author confirmation)*: the design document now follows this answer,
  and it stays in force unless the author overrules it. *Open*: the design document leaves the
  question open; the recommendation is the default if the author says nothing. *Decided by the
  owner (date)*: the author has settled it.

Count: 107 decisions, of which 54 are adopted (pending author confirmation), 51 are open and 2 were
decided by the owner.
Entries that several specs raise appear once, with every source listed.

---

## Decide these first

The ten decisions that shape the most releases and are the most expensive to reverse.

### X-01 · One money conversion and a price ladder by act
- **Question.** The specs turn Standalone dollars into cents at different rates, so late prices do
  not line up: a Mars settlement in 1.7 costs $220,000 while the orbital port it depends on costs
  $3.75M in 1.5. Which single rule applies?
- **Options.** (a) Keep each spec's own rate (1.1 and 1.4: ×100; 1.2 research: ×200; 1.5: ×25 on
  prices and ×10 on upkeep; 1.6 and 1.7: 1 war credit = 10,000 cents; 1.3: no conversion, priced
  against the Original). (b) ×100 everywhere. (c) One conversion plus a ladder factor per act.
- **Recommendation.** (c), as the design doc's proposal (section 4.1): 1 Standalone dollar = 100
  cents for prices, capital and upkeep alike; 1 war credit = 100 Standalone dollars. Converted
  prices are multiplied by the act's ladder factor: Act II ×1, Act III ×1, Act IV ×1, Act V ×¼,
  Act VI ×10. Research fees and tables priced against an Original neighbour (1.2's ×200 rule,
  1.3's fabs and robots, all `IND`, `G`, `PLN`, `MEGA` research) are not conversions and keep their
  numbers. Net changes: 1.5 upkeep rises from ×10 to ×25 (a data center's upkeep from $750 to
  $1,875 a week); 1.7 space prices and export values ×10 (1.7 §17 Q8). Recommended by: design doc,
  using 1.1 `content/finance.ts`, 1.5 §0 and 1.7 §17 Q8.
- **Affects.** 1.1 to 1.7.
- **Change later.** Low for prices of things not yet bought (saved records store what was paid,
  `docs/validator-audit/PLAN.md`), but every balance test and long-campaign band moves.
- **Status.** Adopted (pending author confirmation). R4-Q5 (Act IV price level) and R5-Q1 (Act V
  affordability) stay open inside this rule.

### X-02 · One slot schema
- **Question.** 1.1 defines a rich slot schema; 1.3 to 1.7 wrote theirs against the design doc's
  shorter schema and each added an adapter: 1.3 and 1.5 split a `planning` weight into tools and
  reasoning, 1.6 adds `planning` as a dimension, 1.3 adds sandbox gates and per-fab scope, 1.4 adds
  governance statistics and an `operating` flag. Which schema do all releases use?
- **Options.** (a) 1.1's schema with per-release adapters. (b) One schema now, built in 1.1, that
  already has the fields later releases need.
- **Recommendation.** (b): 1.1's schema plus a scope id, a list of evidence gates (suite, sandbox,
  certification), `planning` and the nine governance statistics as dimensions, an `operating` flag
  and an `effect` unit; full definition in design doc section 3.2. Recommended by: design doc,
  from 1.3 §15, 1.4 §16 and 1.6 §16.
- **Affects.** 1.1 (builds it) and every later release.
- **Change later.** High: slot definitions, assignments and receipts are saved records.
- **Status.** Adopted (pending author confirmation).

### X-09 · How saves cross releases (covers R1-D10)
- **Question.** 1.1 assumes the 1.0 fresh start and converts no saves; 1.4 fills its new slice in
  the save decoder; 1.6 and 1.7 add optional fields that the world module fills when absent. The
  house rules forbid optional-forever fields and call for a migrations table once 1.0 ships
  (`docs/ADDING_A_SYSTEM.md` rules 7 and 8). Which path?
- **Options.** (a) Each release does what its spec says. (b) One migrations table (the
  `migrateState` hook of `docs/validator-audit/PLAN.md` batch 0); every release adds one step that
  fills its new fields before validation. (c) No conversion: each release is a fresh start.
- **Recommendation.** (b) from 1.1 on, unless 1.0 is never released to players before 1.1, in which
  case 1.1 alone may assume the fresh start (1.1 §16 D10). Recommended by: design doc, from the house
  rules and 1.1 §16 D10.
- **Affects.** 1.1 (deletes the research assistant record), 1.4, 1.6, 1.7, and every release that
  adds saved fields.
- **Change later.** High: players' saves either load or do not.
- **Status.** Open.

### X-05 · Common model statistics and where corruption lives (covers R4-Q1, R4-D1)
- **Question.** Models today have no alignment, autonomy or corruption. 1.4 derives nine
  statistics from existing fields, measures them with a governance audit and reduces them by
  corruption; 1.6 and 1.7 read the same values. The design doc stored corruption in a `fleet`
  slice. Are 1.4's statistics the common ones, and which slice holds corruption?
- **Options.** (a) 1.4's governance profile for 1.4 to 1.7, corruption in `world` with a read
  selector for Fleet. (b) Corruption in `fleet`, written by the fleet module.
- **Recommendation.** (a). Corruption has one writer, the containment handler in `world`, and 1.1
  ships without containment (1.4 §17 Q1, §3.5). Skill-only slots lose `corruption × 2500 / 10000`
  of fit; governance-weighted slots already read reduced values (1.4 §16 item 2).
- **Affects.** 1.1 (hook returns 0), 1.4, 1.6, 1.7.
- **Change later.** High: moving a saved record between slices needs a migration and new writers.
- **Status.** Adopted (pending author confirmation).

### X-04 · Who builds research eras 4 to 7 (covers R5-D1, R7-Q6, R7-D4)
- **Question.** The design doc puts eras 4–6 in 1.5 and era 7 in 1.7. 1.5 says eras 4–6 are a
  release of their own size and covers only its own research ids; 1.7 covers only the Mars gate and
  says era 7 belongs to the 1.2/1.5 author. 1.2 mapped all 250 technologies but deferred 179 of them
  (23 to 1.3, 121 to 1.5, 35 to 1.7).
- **Options.** (a) Keep them in 1.5 and 1.7. (b) A separate research release "1.5b" after 1.5.
  (c) Fold eras 4–6 into 1.4 and 1.6.
- **Recommendation.** (b) (1.5 §17 D1). Era 7 goes with it or with 1.7, but one owner must be named.
- **Affects.** 1.5, 1.6, 1.7 (Mars needs an era-7 technology), the eras 4–6 balance pass that 1.5's
  money scale relies on (R5-Q1).
- **Change later.** Medium: release planning only, but 1.7 cannot ship Mars without it.
- **Status.** Open.

### X-03 · Which release owns sandboxes (covers R2-Q8, R2-D4, R3-D4)
- **Question.** The design doc places "Sandboxes & trials" in Models and describes sandboxes,
  robots and self-improvement, but no release schedules them. 1.2 ships the panel with trials only;
  1.3 needs sandbox runs for robots and defines the run.
- **Options.** (a) 1.3 owns the sandbox run (`models.sandboxRuns`, lab module); 1.5 adds four
  environments; 1.7 uses `orbital`. (b) A separate sandbox release.
- **Recommendation.** (a). Recommended by 1.2 §19 Q8 and 1.3 §17 D4.
- **Affects.** 1.2 (locked card), 1.3, 1.5, 1.7.
- **Change later.** Medium: sandbox results are evidence on exact versions and are saved.
- **Status.** Adopted (pending author confirmation). Whether trials share the record type stays
  open (R3-Q7).

### X-07 · What opens Act III (covers R7-Q1)
- **Question.** 1.3 defines Act II as complete after 13 consecutive profitable weeks with an active
  product (the design doc's "sustained profitable product line"). 1.7 recommends that any one of the
  three company goals opens Act III instead.
- **Options.** (a) 13-week profit streak (1.3 §7.0). (b) Any one company goal (1.7 §0, §17 Q1).
  (c) Either.
- **Recommendation.** No single recommendation: 1.3 recommends (a), 1.7 recommends (b).
- **Affects.** 1.3 (industrial activation, rival standing), 1.4 (Act IV unlock reads Act III), 1.7
  (classic length ends at the first goal).
- **Change later.** Medium: it decides when wear, energy pricing and governance switch on.
- **Status.** Open.

### R1-Q2 · Incidents: seeded weekly draw or predictable build-up
- **Question.** The Standalone accumulates fractional expected incidents and fires on whole
  numbers, which is predictable to the week. 1.1 draws incidents with a week-keyed seed and shows
  the expected rate.
- **Options.** (a) Seeded draw, rate shown as "about N a year". (b) Standalone build-up.
- **Recommendation.** (a) (1.1 §15 Q2). The draw cannot be re-rolled (key has no command id).
- **Affects.** 1.1 (incidents, trust, loan pricing), 1.4 (integrity incidents).
- **Change later.** Medium: changes every trust and incident balance band.
- **Status.** Open.

### X-06 · How rival behaviour is extended
- **Question.** Only the markets module may propose rival commands, in the plan phase
  (`src/core/engine.ts:237-247`), and rival research follows fixed lists. Every release adds rival
  behaviour in its own way: 1.3 `rival-industry.ts`, 1.5 `rival-supply.ts`, 1.4 a governance step,
  1.2 a research fallback.
- **Options.** (a) Each release edits `src/modules/rivals.ts`. (b) An ordered list of rival plan
  steps in `rivals.ts`; each release registers its steps; every step proposes through the existing
  `propose` (same validation, quotes and budget reserve) and each release states its per-week limit;
  the planner's owner list includes every module whose commands rivals use (fleet, industry,
  world); research uses 1.2's track-interest fallback, and releases append ids to it.
- **Recommendation.** (b). Recommended by: design doc, from 1.2 §13.1, 1.3 §9.1, 1.4 §10, 1.5 §9.2.
- **Affects.** 1.1 to 1.7.
- **Change later.** Low before 1.3; afterwards each release's rival code must move.
- **Status.** Adopted (pending author confirmation).

### X-08 · Is energy rationed or priced (war production)
- **Question.** 1.3 prices energy through a weekly index and does not add an energy grant, because
  site power envelopes already limit capacity (1.3 §17 D1, adopted below as R3-D1). 1.5 adds a
  materials grant. 1.6 assumes `industry` grants both materials and energy, and its force classes
  consume energy units (1.6 §16, `content/machine-war.ts`).
- **Options.** (a) Energy stays priced; 1.6 charges its energy units at the 1.3 index and basis.
  (b) Add an energy grant in 1.6.
- **Recommendation.** (a), for one energy rule. Recommended by: design doc, following 1.3.
- **Affects.** 1.3, 1.5, 1.6.
- **Change later.** Medium: a grant pass is engine work; a price is content.
- **Status.** Open.

---

## Across releases

### X-10 · The 1.2 assistant upgrade must target the 1.1 slot
- **Question.** 1.2's `auto3` raises the research assistant's cap from 20% to 40%
  (`ASSISTANCE.bonusBps`), but 1.1 deletes that record and replaces it with a slot whose cap is
  `demandCapBps` 2000.
- **Recommendation.** `auto3` raises the research-assistant slot's `demandCapBps` to 4000 when the
  assigned model's frontier report meets 1.2 §11.9. Recommended by: design doc.
- **Affects.** 1.1, 1.2. **Change later.** Low. **Status.** Adopted (pending author confirmation).

### X-11 · Stop rules go through the registry (covers R1-D11)
- **Question.** 1.1 adds a decision-stop registry; 1.2 writes its stops into `nextDecisionStop`
  directly (1.2 §14.6). Later releases use the registry.
- **Recommendation.** Every release registers rules; migrating the old checks into the registry is
  a separate, behaviour-neutral commit (1.1 §16 D11).
- **Affects.** 1.1 to 1.7. **Change later.** Low. **Status.** Adopted (pending author confirmation).

### X-12 · Module order and the slice list
- **Question.** Slices are listed in two places (`src/core/engine.ts:54`,
  `src/core/validation.ts:85`), and each release adds one.
- **Recommendation.** One exported `SLICE_KEYS` constant (1.1 §3.2); module order
  `[company, compute, fleet, industry, world, lab, research, products, agents, markets, campaign]`
  (1.4 §4.1, assumed by 1.5).
- **Affects.** 1.1, 1.3, 1.4, 1.5. **Change later.** Low before 1.3. **Status.** Adopted (pending
  author confirmation).

### X-13 · One region map
- **Question.** 1.3 and 1.5 use eight world regions; 1.4 draws four stylised jurisdiction regions.
  1.4 adopts 1.3's regions and the region-to-jurisdiction table.
- **Recommendation.** One map of eight world regions, each coloured by its jurisdiction's law
  level. Recommended by: design doc, from 1.3 `content/world-regions.ts` and 1.4 §16.
- **Affects.** 1.3, 1.4, 1.5, 1.6. **Change later.** Low (interface only). **Status.** Adopted
  (pending author confirmation).

### X-14 · Who writes a region's access number
- **Question.** 1.5 expects 1.4 to write `regions[r].accessBps` when it restricts a region; 1.4
  says its access is per company and model, and that 1.6 writes the region hooks.
- **Recommendation.** 1.4's position: certification access stays per company and model; 1.6 writes
  `accessBps` and `stabilityBps` (1.4 §16).
- **Affects.** 1.4, 1.5, 1.6. **Change later.** Low. **Status.** Adopted (pending author
  confirmation).

### X-15 · Rival parity gaps passed to releases that do not take them
- **Question.** Several specs defer a rival ability to a later release that does not specify it:
  auctions of a bankrupt rival's assets (1.1 Q7 → 1.3 → 1.5, not specified); rival fabs (1.3 Q3);
  rival mines, megaprojects and supplier control (1.5 Q4 → 1.6, not specified); rival envoys and
  accords (1.4 Q6 → 1.6, not specified); rival orbital ports (1.7 Q4 → 1.5, not specified); rival
  fabric sites for tier H2 (1.2 Q3 → 1.3).
- **Options.** (a) Assign each to a named release. (b) Record them as permanent limits.
- **Recommendation.** None given across specs; each spec recommends deferring.
- **Affects.** 1.2 to 1.7 and design standard 6 ("rivals use the same rules").
- **Change later.** Low each, but they accumulate. **Status.** Open.

### X-16 · Incident types after 1.4
- **Question.** 1.1 ports four incident types and leaves privacy and fairness for "charters in 1.4";
  1.4 adds charters and an `integrity` incident but no privacy or fairness measure.
- **Recommendation.** Four types from 1.1, plus `integrity` from 1.4; privacy and fairness are not
  ported until the model has a measure for them. Recommended by: 1.1 §16 D4, 1.4 §8.6.
- **Affects.** 1.1, 1.4. **Change later.** Low. **Status.** Adopted (pending author confirmation).

### X-17 · Which release changes the phone bar
- **Question.** 1.1 says the one-row phone bar is a 1.4 task (no new workspace in 1.1); 1.4 assumes
  1.1 did it or does it first.
- **Recommendation.** The first commit of 1.4, with the World workspace (1.1 §10.8).
- **Affects.** 1.1, 1.4. **Change later.** Low. **Status.** Adopted (pending author confirmation).

### DD-3 · Clock or turns in the late game
- **Question.** The Original runs on a clock; the Standalone is turn based. No spec addresses it.
- **Recommendation.** Keep the clock and lean on Next decision, with a longer default run in later
  acts (design doc section 11).
- **Affects.** 1.3 to 1.7. **Change later.** Medium. **Status.** Open.

---

## Release 1.1 — slots, Fleet, finance, public trust, rivals in crisis

| Id | Question | Recommendation (by) | Affects | Change later | Status |
|---|---|---|---|---|---|
| R1-Q1 | Moving the research assistant into a slot changes review from Business to ML points and makes output depend on fit (+10–40% for a typical model). Accept? | Accept; keep the 20% cap (1.1 §15 Q1). | 1.1, 1.2 | Low | Open |
| R1-Q3 | What are dividends for? | Founder proceeds shown on the company card and read by the 1.7 endings; no other effect (1.1 §15 Q3). | 1.1, 1.7 | Low | Open |
| R1-Q4 | Grace period before public trust applies? | 4 weeks after first recurring revenue, for every company (1.1 §15 Q4). | 1.1 | Low | Open |
| R1-Q5 | One model in several slots (design doc Q1). | Allowed; each assignment pays its own memory; revisit shared residency with sites (1.1 §15 Q5). | 1.1, 1.3 | Low | Adopted (pending author confirmation) |
| R1-Q6 | Business contracts as incident exposure? | Exclude in 1.1; include in 1.3 with cloud sales (1.1 §15 Q6). | 1.1, 1.3 | Low | Open |
| R1-Q7 | Bankrupt rivals. | Permanent exit; no asset auction yet (1.1 §15 Q7; see X-15). | 1.1 | Low | Open |
| R1-Q8 | "Trusted platform" needs 75% trust and incidents make it harder: measured, they lengthened the scripted natural-business campaign by about 40% (platform ending week 180 → 251, both endings 219 → 255, even with every incident compensated; investigating left trust at 74% at week 284). | Keep the threshold. A well-handled incident costs less and does not block trust gain: a response taking effect within 2 weeks charges 30% (compensate) or 35% (investigate) of the trust loss and keeps that week's gain; an ignored incident is charged in full, with the lost gain, the week after that window. Measured (same seed): compensated promptly, platform 200 / both 221; investigated promptly, 204 / 219; ignored, 401 / 488. Old saves keep the old rule for their open incidents (1.1 §7.8a; owner, 2026-12-08). | 1.1 | Low | Decided by the owner (2026-12-08) |
| R1-D1 | Slot work: a fourth compute category, or tagged inside serving? | Tagged `workClass: 'operations'` inside serving; a new category would change the `allocate_compute` payload, the Studio plan and every rival proposal (1.1 §16 D1). | 1.1+ | High | Adopted (pending author confirmation) |
| R1-D2 | Empty slots "run at a staff baseline". | Baseline is parity: at fit 40 one CU-week does a set amount of a named role's work; an empty slot adds nothing unless the job already exists for staff (1.1 §16 D2). | 1.1+ | Medium | Adopted (pending author confirmation) |
| R1-D3 | Slotted models gain corruption from 1.1. | Deferred to 1.4; 1.1 ships a hook returning 0 and a Fleet column (1.1 §16 D3). | 1.1, 1.4 | Low | Adopted (pending author confirmation) |
| R1-D4 | Five incident types from "behaviour profile × sensitivity". | Four: unsafe answer, confident error, over-refusal, service failure; no privacy or fairness measure exists (1.1 §16 D4). | 1.1, 1.4 | Low | Adopted (pending author confirmation) |
| R1-D5 | Oversight stored as staff points. | A share (25/50/75/100%); points derived each week (1.1 §16 D5). | 1.1+ | Medium | Adopted (pending author confirmation) |
| R1-D6 | A slot acts on its system directly. | Fleet publishes effects on its receipt; the owning module applies them, since each slice has one writer (1.1 §16 D6). | 1.1+ | High | Adopted (pending author confirmation) |
| R1-D7 | How automation acts. | Engine post-phase hook that queues ordinary, admitted, withdrawable commands, like development plans (1.1 §16 D7). | 1.1+ | High | Adopted (pending author confirmation) |
| R1-D8 | Support agent automates "support budget"; monitor automates "canary stops, rollbacks". | Neither exists; the support agent renews business licences, the monitor promotes qualified canaries and starts investigations (1.1 §16 D8). | 1.1 | Low | Adopted (pending author confirmation) |
| R1-D9 | A new public-trust number. | `markets.companyTrustBps` is public trust; the panel lives in Company (1.1 §16 D9). | 1.1 | Low | Adopted (pending author confirmation) |

R1-D10 is part of X-09; R1-D11 is part of X-11.

---

## Release 1.2 — research eras, trials, patents

| Id | Question | Recommendation (by) | Affects | Change later | Status |
|---|---|---|---|---|---|
| R2-Q1 | Merge the Standalone's era-1 technologies into the 68 existing discoveries and add no era-1 nodes? | Yes: 31 merge, 4 are cut, `o6` moves to 1.3 (1.2 §19 Q1). | 1.2 | Medium | Open |
| R2-Q2 | Era-3 gate threshold. | Average 4000 bps on the frontier report (1.2 §19 Q2). | 1.2, rivals | Low | Open |
| R2-Q3 | Tier H2 for rivals: if fabric cannot be installed at colocation and rivals cannot own sites, no rival opens era 3. | Count colocation racks behind fabric if allowed; else rivals stay in era 2 until 1.3 (1.2 §19 Q3; see X-15). | 1.2, 1.3 | Low | Open |
| R2-Q4 | Exclusive patents? | Non-exclusive in 1.2; revisit with laws in 1.4 (1.2 §19 Q4). | 1.2, 1.4 | Low | Open |
| R2-Q5 | Show deferred era-2/3 technologies as Planned? | Yes, 39 rows, not researchable (1.2 §19 Q5). | 1.2 | Low | Open |
| R2-Q6 | Fee scale ×200 cents per Standalone dollar. | Kept as a research calibration against the 68 discoveries, outside the money conversion (X-01). | 1.2 | Low | Adopted (pending author confirmation) |
| R2-Q7 | Trial uniqueness by model fingerprint rather than id. | Fingerprint; closes the copy-and-rename re-roll, as the design doc already does for chip licences (1.2 §19 Q7). | 1.2, 1.3 | Low | Adopted (pending author confirmation) |
| R2-D1 | Every era opens with a qualified frontier report. | Era 2 opens by prerequisites (the frontier suite is itself the era-2 technology `verify2`); era 3 by an unqualified report (average ≥ 4000) plus tier H2; eras 4–7 qualified (1.2 §20 D1). | 1.2, 1.5, 1.7 | Medium | Adopted (pending author confirmation) |
| R2-D2 | "About 250 technologies." | 31 merge and 9 are cut, so the full port adds 210 nodes to 68: 278 in total (1.2 §20 D2). | 1.2+ | — | Adopted (pending author confirmation) |
| R2-D3 | Design caps as write-back. | Size caps matter only from `arch3`; the era-2 write-back is new design values and modifiers (1.2 §20 D3). | 1.2 | — | Adopted (pending author confirmation) |
| R2-D5 | Consortiums are listed under Research but scheduled nowhere. | 1.2 reserves hooks; 1.4 ships them (1.2 §20 D5, 1.4 §1.1). | 1.2, 1.4 | Low | Adopted (pending author confirmation) |
| R2-D6 | "At least two slots per release." | "At least one slot added or upgraded"; 1.2's socket is the upgraded research assistant (1.2 §20 D6). | All | — | Adopted (pending author confirmation) |
| R2-D7 | Rivals own sites (design doc 8). | Unverified for rivals today; recorded as a 1.2 parity limit (1.2 §20 D7; see R2-Q3, X-15). | 1.2 | — | Adopted (pending author confirmation) |
| R2-D8 | Planetary technologies sit in eras 2–3. | Shown as Planned until 1.5 (1.2 §20 D8). | 1.2, 1.5 | Low | Adopted (pending author confirmation) |
| R2-D9 | The 98 stand-in technologies (written for space, megaprojects, the planetary network, robots and agents, and given a smaller effect on an existing system) kept names that promised those systems, such as "Orbital compute arrays" for cheaper freight. | Name each for what it does today. Orbital compute and the other space ideas are wanted as a real system later; their names are reserved for it in `release-1.7/RESERVED_NAMES.md`, the checklist for giving them real mechanics. Ids, effects and saves are unchanged (owner, 2026-12-08). | 1.2, 1.3, 1.5, 1.7 | Low | Decided by the owner (2026-12-08) |
| R2-D10 | The owner asked for a tier-2 discovery that links memory pools across sites once fast fabric is installed (2026-12-09). | Built as **Linked memory pools** (`pc-link2`, era 2, after Cross-rack link tuning). Defaults chosen while building: the link is automatic for every owned pool behind active fast fabric, with no command and nothing new saved; it lends memory to training, evaluation and research only, so serving still fits in one pool; compute is not pooled, so a job runs on one host pool's CU; any linked pool lends, whatever its hardware; a job larger than its host pool runs at the fast-fabric cross-rack rate and pays no further penalty; cloud memory stays separate; rivals follow the same rule. | 1.2, 1.3 | Low: the rules live in `compute-pools.ts` (`poolWorkMemoryMU`, `usesCrossRackTraining`) and the grant loop in `compute.ts` | Adopted (pending author confirmation of the defaults) |
| R2-D11 | The owner asked why a compact base model beat a better-trained edge model at a lower serving cost, and said distillation saved nothing (2026-12-09). Two answers chosen by the owner: distillation saves every time, and a continued run starts from the parent. | **Distil and compress** now saves again on every round: serving work −17% and resident memory −10% of where the starting model already is, down to 50% of the undistilled design. The temporary 6% skill-limit cut during the stage is replaced by a lasting one tied to the savings: limits fall by 3% for each 17% of serving work saved (9700 at one round, 9118 at the floor), for as long as the line stays distilled. **Continued training** that raises a skill starts that skill from the parent's score rather than the original starting score, so good data always closes part of the remaining gap; skills the run does not raise are unchanged. New plans carry `learnsFromParent`; runs paid before the change finish as they were forecast. Rivals use the same planner. | 1.2 | Low: `COMPRESS_RULES`, `distilledEnd` / `distilledCeilingBps` in `studio-curriculum.ts`, and the anchor in `expectedTrainingOutcome` | Adopted (owner chose both rules) |

R2-Q8 and R2-D4 are part of X-03.

---

## Release 1.3 — industry

| Id | Question | Recommendation (by) | Affects | Change later | Status |
|---|---|---|---|---|---|
| R3-Q1 | Chip and model fit for custom chips only, or for catalogue GPUs and rented cloud too? | Custom chips only; keeps Act II balance (1.3 §16 Q1). | 1.3 | Medium | Open |
| R3-Q2 | What switches on wear and energy pricing? | The first of: Act III start, research IND1, or week 260; no opt-out (1.3 §16 Q2). | 1.3, rivals | Medium | Open |
| R3-Q3 | Rival fabs. | Defer; rivals only license player designs in 1.3 (1.3 §16 Q3; see X-15). | 1.3 | Low | Open |
| R3-Q4 | Hardware buyer orders through owned fabs. | A later release; buyer lead times do not fit a fab queue (1.3 §16 Q4). | 1.3 | Low | Open |
| R3-Q5 | Should energy prices float on site fixed cost? | No; only variable work and fab upkeep float (1.3 §16 Q5). | 1.3 | Low | Open |
| R3-Q6 | Wear speed (3 points a week at full load). | Keep; revisit if overhaul spend exceeds 10% of rack capital a year (1.3 §16 Q6). | 1.3 | Low | Withdrawn: routine maintenance removed by the owner in alpha.15.5 (see the note at the top of the 1.3 spec) |
| R3-Q7 | One record type for 1.2 trials and 1.3 sandbox runs? | One run type in `models`, owned by `lab` (1.3 §16 Q7); 1.2 stores trials in `research`. | 1.2, 1.3, 1.5 | Medium | Open |
| R3-Q8 | Tenant work versus own serving. | Tenants after products (priority 30) (1.3 §16 Q8). | 1.3 | Low | Open |
| R3-D1 | `industry` grants energy (design doc 9). (Also 1.5 §17 D3.) | Energy is priced, not rationed; site power envelopes already limit capacity. 1.5 adds a materials grant (1.3 §17 D1). | 1.3, 1.5, 1.6 | Medium | Adopted (pending author confirmation) |
| R3-D2 | Hosting gated by regional certification in Act III. (Also 1.4 §18 D4.) | Certification arrives in 1.4; the gate belongs there (1.3 §17 D2). | 1.3, 1.4 | Low | Adopted (pending author confirmation) |
| R3-D3 | Fabs have one slot. | Two: yield controller, and fab automation for robots (1.3 §17 D3). | 1.3 | Low | Adopted (pending author confirmation) |
| R3-D5 | Reliability reads forecasting and tools only. | The maintenance planner also weights reliability 35 (1.3 §17 D5). | 1.3 | — | Withdrawn: routine maintenance removed by the owner in alpha.15.5 (see the note at the top of the 1.3 spec) |
| R3-D6 | "Twelve slices." | Correct, but the list is hard-coded in two places (1.3 §17 D6; see X-12). | 1.1–1.4 | Low | Adopted (pending author confirmation) |

R3-D4 is part of X-03.

---

## Release 1.4 — governance

| Id | Question | Recommendation (by) | Affects | Change later | Status |
|---|---|---|---|---|---|
| R4-Q2 | Hosting gate: enforce certification on new deployments and slot assignments at sites in a jurisdiction at law level ≥ 1? | Yes, new assignments only, with an 8-week grace at a law change (1.4 §17 Q2). | 1.3, 1.4 | Low | Open |
| R4-Q3 | Should certificates expire? | No; weekly runtime validity already forces upkeep (1.4 §17 Q3). | 1.4 | Low | Open |
| R4-Q4 | A second-opinion audit for borderline models? | Not in 1.4 (1.4 §17 Q4). | 1.4 | Low | Open |
| R4-Q5 | Price level at Act IV revenue (certification $1,000/$2,000, grants $4,000–$6,000). | Keep, retune from the 1.3 long-campaign numbers (1.4 §17 Q5); ladder factor ×1 under X-01. | 1.4 | Low | Open |
| R4-Q6 | Rivals open faction channels and sign accords in 1.4? | No; add rival envoys in 1.6 (1.4 §17 Q6; see X-15). | 1.4, 1.6 | Low | Open |
| R4-Q7 | Compromised products keep serving? | Keep serving; incidents read effective alignment (1.4 §17 Q7). | 1.4 | Low | Open |
| R4-Q8 | Protected status permanent while held? | Yes; the Humanity ending depends on it (1.4 §17 Q8). | 1.4, 1.6, 1.7 | Medium | Open |
| R4-D2 | "Output = baseline × curve of fit." | Output also scales with granted compute, as 1.1 computes it; multiplier slots (commander, command models) use the curve alone (1.4 §18 D2). | 1.1+ | Low | Adopted (pending author confirmation) |
| R4-D3 | "A model in a slot is exposed." | Products, contracts, agents, the research assistant and tender programmes are exposed too; only *operating* exposure carries autonomy stress (1.4 §18 D3). | 1.4+ | Low | Adopted (pending author confirmation) |
| R4-D6 | Factions have no slot. | An Envoy slot negotiates accords and is reused as 1.6's negotiator (1.4 §18 D6). | 1.4, 1.6 | Low | Adopted (pending author confirmation) |
| R4-D7 | The engine constraints list is incomplete. | Rival commands come only from the markets module in plan; `createEvaluationReport` is a hard-coded branch list, so each new suite is a lab change (1.4 §18 D7). | 1.2+ | — | Adopted (pending author confirmation) |
| R4-D8 | "Decides: monitoring level." | No toggle: a company is *enhanced* in a week when its service monitor covered ≥ 80% of served exchanges (1.4 §18 D8). | 1.1, 1.4, 1.7 | Low | Adopted (pending author confirmation) |

R4-Q1 and R4-D1 are part of X-05; R4-D4 is R3-D2; R4-D5 is R7-D2.

---

## Release 1.5 — supply chain and planetary network

| Id | Question | Recommendation (by) | Affects | Change later | Status |
|---|---|---|---|---|---|
| R5-Q1 | Megaprojects cost $30M–$200M and the orbital array gives 12,000 CU, far beyond today's late game (about $45,000 a week of revenue). | Keep and let the eras 4–6 balance pass scale demand up; if that pass is not coming, divide megaproject prices and outputs by 10 together (1.5 §16 Q1). | 1.5, 1.7 | Medium | Open |
| R5-Q2 | Construction waits for materials or refuses to start? | Waits, with the shortage shown as the bottleneck (1.5 §16 Q2). | 1.5, 1.6 | Low | Open |
| R5-Q3 | Regional base utilities per company or shared? | Per company (1.5 §16 Q3). | 1.5 | Medium | Open |
| R5-Q4 | Rival mines, megaprojects and supplier control. | Defer to 1.6 (1.5 §16 Q4; 1.6 does not specify them, see X-15). | 1.5, 1.6 | Low | Open |
| R5-Q5 | May companies sell their output to the market? | No; suppliers stay the market makers (1.5 §16 Q5). | 1.5 | Low | Open |
| R5-Q6 | Supplier failure end state. | Later: a controller may re-open it by funding a new deposit lease; in 1.5 the region imports (1.5 §16 Q6). | 1.5 | Low | Open |
| R5-Q7 | Regional events before 1.6. | Mild (1.5%/week, 4–15% loss) (1.5 §16 Q7). | 1.5, 1.6 | Low | Open |
| R5-Q8 | Orbital megaprojects in 1.5 or 1.7? | 1.5 (1.5 §16 Q8). | 1.5, 1.7 | Low | Open |
| R5-D2 | Supply chain spans Acts III–V. | Materials arrive in 1.5 (Act V); 1.3 fabs use no substrate for two releases (1.5 §17 D2). | 1.3, 1.5 | Low | Adopted (pending author confirmation) |
| R5-D4 | "Named sandbox environments per megaproject." | The evidence is the project director's exact version, not any company run (1.5 §17 D4). | 1.5 | Low | Adopted (pending author confirmation) |
| R5-D5 | Holdings in Company → Finance. | Kept; the site-operator slot for a controlled supplier lives in Supply chain and Holdings links to it (1.5 §17 D5). | 1.5 | Low | Adopted (pending author confirmation) |
| R5-D6 | World workspace timing. | Assumes 1.4 ships it; 1.5 gives a fallback if 1.4 slips (1.5 §17 D6). | 1.4, 1.5 | Low | Adopted (pending author confirmation) |

R5-D1 is part of X-04; R5-D3 is R3-D1.

---

## Release 1.6 — world crises and the Machine War

| Id | Question | Recommendation (by) | Affects | Change later | Status |
|---|---|---|---|---|---|
| R6-Q1 | May the player command the machine side? | Only when its source is the player's own model; this closes the Humanity path (1.6 §17 Q1). | 1.6, 1.7 | Low | Open |
| R6-Q2 | Does a defecting commander flip a whole theatre? | Yes (1.6 §17 Q2). | 1.6 | Low | Open |
| R6-Q3 | Crisis fronts from Act IV or Act V? | Act V; Act IV keeps 1.4's single threat (1.6 §17 Q3). | 1.4, 1.6 | Low | Open |
| R6-Q4 | Keep all five civic order kinds? | Yes (1.6 §17 Q4). | 1.6 | Low | Open |
| R6-Q5 | Should rivals ever advance? | Rivals only hold in 1.6; frontier-style rivals with commander fit ≥ 8000 may advance in a later patch (1.6 §17 Q5). | 1.6 | Low | Open |
| R6-Q6 | Should war change research costs? | No; defence tenders carry the war's research priority (1.6 §17 Q6). | 1.6 | Low | Open |
| R6-Q7 | Credit conversion (1 credit = $100). | Kept as part of X-01 (1 credit = 100 Standalone dollars). | 1.6, 1.7 | Low | Adopted (pending author confirmation) |
| R6-D1 | How much of the Machine War board survives (design doc Q4). | Map as six theatres, forces, polities, diplomacy and civic orders; movement replaced by postures; the war economy replaced by the company ledger (1.6 §0, §18 D1). | 1.6 | Medium | Adopted (pending author confirmation) |
| R6-D2 | One "World: Commander" slot. | Commander and Logistics slots; the 1.4 Envoy negotiates (1.6 §18 D2). | 1.6 | Low | Adopted (pending author confirmation) |
| R6-D3 | War in Act V. | The war can start in Act IV (design doc 4 note); fronts are Act V (1.6 §18 D3). | 1.4, 1.6 | Low | Adopted (pending author confirmation) |
| R6-D4 | "Rivals use the same rules." | Not fully in war: rivals defend only, recorded (1.6 §18 D4). | 1.6 | — | Adopted (pending author confirmation) |

---

## Release 1.7 — space and endings

| Id | Question | Recommendation (by) | Affects | Change later | Status |
|---|---|---|---|---|---|
| R7-Q2 | Do endings stop the clock? | No; ending screen, then an epilogue with the singularity frozen (1.7 §17 Q2). | 1.7 | Low | Open |
| R7-Q3 | Emergence grace of 12 weeks after Act VI opens. | 12; the forecast and a stop rule warn early (1.7 §17 Q3). | 1.7 | Low | Open |
| R7-Q4 | Rival access to space needs a rival orbital port in 1.5. | Yes in 1.5; otherwise slot competition is only with NPC polities (1.7 §17 Q4; see X-15). | 1.5, 1.7 | Low | Open |
| R7-Q5 | Effort conversion (6 CU per point) sets the pace of endings (12–22 weeks for strong models). | Keep; tune with the long-campaign relationships (1.7 §17 Q5). | 1.7 | Low | Open |
| R7-Q7 | Classic length on loaded saves. | Default "full" with a one-time notice (1.7 §17 Q7). | 1.7 | Low | Open |
| R7-Q8 | Space prices sit far below planetary prices. | Scale every space price and export value ×10 (1.7 §17 Q8); part of X-01. | 1.7 | Low | Adopted (pending author confirmation) |
| R7-D1 | One commander slot for the singularity. | One command-model slot per path, because one slot has fixed weights (1.7 §18 D1). | 1.7 | Low | Adopted (pending author confirmation) |
| R7-D2 | The design doc calls the three existing endings "ambitions". (Also 1.4 §18 D5.) | Call them **company goals**; in code they are `ENDING_RULES`, and "ambitions" are a different set (1.7 §18 D2). | 1.7 | Low | Adopted (pending author confirmation) |
| R7-D3 | Autonomy under communication delay. | Delay-scaled fit; off-world, enhanced monitoring cuts corruption gain to 80% instead of 60% (1.7 §18 D3). | 1.7 | Low | Adopted (pending author confirmation) |

R7-Q1 is X-07; R7-Q6 and R7-D4 are part of X-04. The design doc's question 5 (existing endings) is
answered by 1.7 §0: the three endings become company goals and a "Classic length" option keeps
today's shorter game (adopted with R7-D2).
