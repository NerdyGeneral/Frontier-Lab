# Validator audit: status

The audit ([INVENTORY.md](INVENTORY.md)) found 406 places where the game compared a saved record
with today's content tables or re-ran today's formulas on it, so that changing a balance number
broke saves. [PLAN.md](PLAN.md) grouped the fixes into thirteen batches. All of them are merged,
the leftovers they reported are closed or listed below, and one test now applies a broad balance
patch to late saves.

The rule every batch applied: a saved record keeps what was paid, earned or measured when it
happened. Validators check shape, bounds, consistency between saved records, and stored
fingerprints. A new saved field is required, written when the record is created, and filled for
older saves by the upgrade step of the content version that added it.

## What each batch did

| Batch | Result |
| --- | --- |
| 0 | Save migrations (`src/core/migrations.ts`), a stored model identity fingerprint, loan totals on the loan, and the retired-id registry (`src/content/retired-ids.ts`). |
| C0 | Facility work receipts keep the rate they were charged; the tariff check proves the profile, not the price. |
| A | Policy, holdout, workload and challenge evidence is checked against its saved run, admission and cases; nothing is simulated again. |
| B | Data, training plans, evaluation runs and research projects store what they were admitted with; one source for each suite cost. |
| C | Racks, sites, moves, chip orders and hardware sales keep what they were bought with; compute cost reports are reconciled, not re-derived. |
| D1 | Commercial contracts, indexes, licences and appliance orders store their signed terms. |
| D2 | Customer briefs store their fee and delivery streak; specialist briefs their requirements and proof identity; systems terms and plan stages are stored history. |
| E1 | Each week's usage meter, evidence check work and review staff cap is stored; market usage and feedback are checked against them. |
| E2 | Prepared releases, rehearsals and canaries are checked as stored history; each canary decision records its reason code and numbers. |
| F | Runtime guardrails, assured API contracts and batch jobs keep the terms they were installed or signed with. |
| G | Agent jobs are checked against their own stored terms and journal. |
| H | Settled campaign weeks are judged once and stored; chapters store their required weeks; the company world, experiment terms, ambitions, founding research and team thresholds are kept as saved. |
| I | Content is validated for well-formedness instead of against a fixed catalogue; command kinds come from one table and shape checks fail closed. |

Each batch added a history test that changes its tables and checks late saves:
`tests/*-history.test.ts`, `tests/validator-foundations.test.ts`, `tests/content-extension.test.ts`.

## Leftovers closed in this pass

New saved fields are filled for older saves by `src/core/migrations-alpha6-leftovers.ts`.

| Finding | What changed |
| --- | --- |
| Preset routing share (GR-2 follow-up) | A routing installation stores `presetShareBps`, written at installation and when the policy is changed. A change to `ROUTING_POLICIES` no longer moves an installed route or makes a paid guardrail stale. |
| GR-2 / CR-1 | Already closed by batch A: `assertCalibratedRoutingBinding` checks each workload report once and compares stored ids and fingerprints. Nothing re-derives. |
| CN-2 | A canary's segment accounts are bounded by the hard segment limit, and its segment list must be distinct, known or retired, and the same in both arms, instead of equal to today's product segments. |
| RF-2 | A retrofit stores the envelope units, upkeep and operating staff it was bought with, and its live effect reads them. |
| IN-3, W1-1, SV-4, CP-6 | The retired-id registry gains `hardware`, `origins` and `chapters`. A retired hardware kind keeps its last definition in `RETIRED_HARDWARE`, so racks bought with it keep running. Rack, receipt and pool checks resolve hardware through `standardHardware`. Origins and chapters in saved history resolve through the registry. Founding research is read from `campaign.foundingKnowledge`, not the origin table. Any listed standard rack can be bought (the purchase check had a fixed list of three). |
| CMD-1 (hardware sales) | A queued order for a retired buyer passes the shape check and is refused when it falls due; the foundry capacity count skips it instead of crashing. Queued foundry orders are no longer compared with today's foundry capacity: they are admitted again when they apply. |
| RI-4 | Kept, not stored. Inherited model rights walk saved lineage (versions, training runs, the corpus rights stored on each plan) and two identity anchors (the seed model id and the rival starting model ids). No balance number enters it, so a balance change cannot alter it. Storing it would add a field that duplicates what the lineage already proves. |
| CB-1, SY-5 | Kept as code-level types. Each brief id has its own delivery criteria in code, so a brief cannot be removed by a table edit; to stop offering one, take it out of the offered list and keep the id. Not worth a registry. |
| Research offered by a separate list | Found by the balance patch: `start_research` checked a fixed id list (`IMPLEMENTED_RESEARCH_IDS`) instead of the content entry's `implemented` flag, so a research program added to content could never be started. It now reads the flag. The two were identical for today's content. |
| Loan terms | The emergency loan's numbers move into one table (`LOAN_RULES`) so a patch can change them; a loan already taken keeps its stored total and instalment. |

### Screens that showed today's table for a past record

Fixed:
- customer briefs (`src/ui/customer-briefs-panel.tsx`): the fee and qualifying weeks of an active or past brief come from the brief;
- assured API contracts (`src/ui/assured-api-panel.tsx`): the audit requirements and term come from the contract;
- rack moves (`src/ui/rack-relocation-controls.tsx`): the stage weeks and staff come from the move;
- retrofits (`src/ui/facility-retrofits-panel.tsx`): a funded retrofit shows the effect it was bought with.

Checked and already showing stored values: commercial contracts' price, term and SLA
(`business-panels.tsx`), batch jobs' terms (`batch-inference-panel.tsx`), guardrail caps
(`runtime-guardrails-panel.tsx` reads no table), canary thresholds (no panel reads `CANARY_RULES`),
relocation fee paid, hardware sale price (`hardware-sales-panel.tsx`), loan remaining and
instalment (`cash-crisis.tsx`). Offer boards and previews of new commands still show today's
terms, which is what a new record would get.

## Still open

| Finding | Why it is open | What it would take |
| --- | --- | --- |
| CMD-1 for other kinds | Queued command shapes still check agent tools, brief ids, training workspaces and facility regions against today's tables, so removing one of those ids rejects a save that has it queued. | The same treatment as hardware buyers: accept known-or-retired ids in `src/core/command-shape.ts` and let admission refuse them when due. Small, but needs a retired kind per table. |
| Retired active chapter | A chapter can be retired from history, but a save whose active selection names a retired chapter still fails (`strategic-variety-validation.ts`, "A saved chapter selection must name an authored goal"). | Clear the selection when the chapter is retired, in the upgrade step that retires it. |
| Basic suite numbers | `EVALUATION_SUITES[0]` reads the global `CONTENT.evaluation`, while new runs read the `content` passed in. With one shipped content they agree; a test that passes patched content sees two values. | Build the basic suite entry from the passed content. |

## The balance patch

`tests/balance-patch.test.ts` changes these tables at once:

- an evaluation suite's work and case count (expanded capabilities: 6 CUw, 120 cases), the basic suite's work and case count, the first training run's work;
- a training recipe's work and fee, a training profile's work multiplier;
- every research fee, work and staff amount, and one added research program;
- rack capacity (8 to 4 CU), the general GPU price, the first site stage's cost and every stage's weeks;
- retrofit price and effect, rack move fee and stage weeks;
- business contract price and SLA, assurance rules and one buyer's audit threshold;
- batch order size, window and price, batch scheduler fee;
- guardrail profile work and block rates and weekly cap;
- routing overhead, prefix cache hit work, evidence check work, product price limits, market segment populations, request counts and reference prices;
- canary regression and fulfilment thresholds;
- agent order fees, customer brief fees, systems brief fees and request counts;
- campaign route (ending) weeks, loan terms, routing policy shares;
- hardware buyer prices and foundry line capacity;
- policy suite work;
- one added company world, and the `training` hardware kind retired while every late save holds eight racks of it.

Result: six late saves (weeks 553 to 771, including the largest) validate under the patch with
no errors, play eight weeks each under it with no rejected or recovered week, keep every stored
term on racks, retrofits, sites, contracts, assurance requirements, batch terms, guardrails, agent
jobs and research fees, and a new research project, a new rack and a new customer brief carry the
patched values. A routing installation keeps its stored preset share when the policy table moves.
No table change from the list above had to be left out.

What a designer can now change freely: every number in the tables above; adding a research
program, a world, a hardware kind, a role or a roadmap wave; retiring a hardware kind (move its
definition to `RETIRED_HARDWARE`) or an id of any registered kind.

What still needs care: removing an id that a queued command may name (see CMD-1 above),
retiring a chapter that a save has selected, renaming a code-level id (brief, chapter, product
kind, retrofit kind), and any change to a formula whose result is stored as a fingerprint (model
identity, workload evidence protocol): those need a new protocol version listed as supported, not
an edit.

## BUGS.md roll-call

1. Release identity cache bypass: fixed in 1ac5ff0 (no scoped copy is built any more).
2. Two sources for suite numbers: fixed in 941537d (the basic suite and the holdout suite each read one table); see the open note on the global `CONTENT` above.
3. Fees checked against definitions instead of stored terms: fixed in 7bb7f1b (agents), 9ed99be (retrofits, relocation), c5378f6 (appliance), 227fdc9 (batch).
4. Market current-week re-derivations: fixed in f414e04 (usage checked against its stored meter).
5. Dead `check(true, …)` gates: removed in c5378f6 (appliance) and 9ed99be (hardware); none remain.
6. Synthetic source check used the global starter data: fixed in 941537d.
7. Specialist brief proof id from current rules: fixed in d330813 (identity stored at signing).
8. Company world from a modulo of the world list: fixed in dbe9ed9 (the world is stored).
9. Holdout cases tied to the agent order list: fixed in ba556bb (saved reports are not simulated again).
10. Canary stop message compared as text: fixed in acc0f2d (decision stored with a reason code).
11. Performance: calibration double work fixed in ba556bb; assurance re-running the guardrail audit fixed in 70dee21; canary O(n²) decision replay fixed in acc0f2d; foundry booking scans removed from the appliance check in this pass and from the hardware check in 9ed99be.

## Measurements

Validating the five late-game test saves in strict mode, summed (`tests/validation-timing.test.ts`,
median of three runs):

| When | Total |
| --- | --- |
| After the groundwork batch, before the area batches | about 272 ms |
| After batches A, B and C | about 156 to 196 ms |
| Now, with every batch and the leftovers in | about 79 ms |

The machine was shared for the earlier figures, so treat them as rough; the direction is not in
doubt. The largest single gains were the commerce check (about 13 ms to 3 ms), the campaign check
(about 20 ms to 1 ms), release rehearsals (about 7 ms to 1 ms) and the policy and batch checks
once they stopped regenerating evidence.

Not re-measured after the final batches: the weekly tick over a 1,000-week campaign. The last
figure is from before batches D1 to I: a median of about 220 ms of wall time at week 1,000 on a
busy machine, against a target of 150 ms, and about 73 ms of processor time over the first 150
weeks on an idle one. `scripts/growth-report.ts 1000` gives the current figure.

## Not done in this pass

The campaign bot (`tests/fixtures/campaign-bot.ts`) still starts chip research before it has the
hardware staff that research needs and then waits on that one project, so it does not reach
campus, chips, synthetic data, canaries, assurance, guardrails, routing or rival deals. The
long-run budget tests therefore exercise fewer systems than a real late campaign does.

