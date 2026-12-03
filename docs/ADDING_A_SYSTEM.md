# Adding a game system

This is a checklist for adding a new game system end to end: state, commands, weekly rules,
interface, rivals and tests. It was written by tracing one existing system, **batch inference**,
through every layer. Batch inference lets a company with a paying Developer API install a batch
scheduler and accept fixed backlogs of work ("batch orders"), run them on spare serving capacity
with a frozen model, and bill once when each order ends.

Read [START_HERE.md](../START_HERE.md) first; this page assumes you know the weekly phases and the
command lifecycle. The house rules at the end apply to every step.

Batch inference predates some of the house rules. Where it breaks one, this page says so: copy
its wiring, not those parts.

## Where batch inference lives

| Layer | File |
| --- | --- |
| Contract types and command payloads | `src/contracts/wave14-batch.ts` |
| Balance table and command list | `src/content/wave14-batch.ts` (`BATCH_ORDERS`, `BATCH_RULES`, `BATCH_COMMANDS`) |
| Rules | `src/modules/batch-inference.ts` |
| Owner module that composes it | `src/modules/products.ts` (owns the `products` slice) |
| Command shape and state validation | `src/core/wave14-batch-validation.ts` (`assertBatchCommand`, `assertBatchState`) |
| Interface | `src/ui/batch-inference-panel.tsx`, `src/ui/batch-planning-panel.tsx`, mounted from `src/ui/product-panels.tsx` |
| Tests | `tests/wave14-batch.test.ts`, `tests/wave14-batch-integration.test.ts`, `tests/wave14-progression.test.ts`, fixture `tests/fixtures/wave14-batch.ts` |

## The checklist

### Design first

1. **Write the model socket.** Before any code, write down the four lines that
   [docs/EXPANSION_DESIGN.md](EXPANSION_DESIGN.md) requires (design standard 8 and section 2):
   what the system reads from a model, which model slot a model fills, what evidence it demands
   (the evidence gate), and what it gives back to model development (the write-back). If you
   cannot fill in all four, the system is not ready to build. Batch inference has a slot and a
   gate (an exact evaluated model with its paid capability report, see `batchModelBinding`) but
   no write-back.
2. **Decide the owner slice.** A new system normally lives inside one existing slice and is
   composed by that slice's owner module (batch inference lives in `products`). Pick the slice
   whose data you mostly write. Read other slices; never write them.

### Contracts and content

3. **Contract types** in a new file `src/contracts/<system>.ts`:
   - the command payloads as a union with string `kind`s (see `BatchCommand`);
   - the saved records (see `BatchScheduler`, `BatchJob`, `BatchInvoice`);
   - a `<System>Fields` interface with the new slice fields (see `Wave14BatchFields`);
   - the view type the interface will read (see `BatchView`).
4. **Wire the contracts into the shared types** in `src/contracts/types.ts`: add your command
   union to `CommandPayload`. Add your fields interface to the owning slice's interface (the
   `products` slice is `ProductsSlice` in `src/contracts/wave1.ts`, which extends
   `Wave14BatchFields`).
5. **Content table** in `src/content/<system>.ts`: every price, duration, cap, threshold and
   limit, plus an exported `as const` list of the command kinds (see `BATCH_COMMANDS` and
   `BATCH_RULES`). Integer cents, basis points and `RESOURCE_SCALE` units only. If the system adds
   research, add it to the catalogue in `src/content/catalog.ts` and keep `validateContent`
   (`src/content/validate.ts`) passing.

### Rules

6. **Rules module** `src/modules/<system>.ts`, written as functions the owner module calls (batch
   inference exports one function per hook):
   - `validate<System>Command(state, command, content)`: return a `Rejection` with a
     `ReasonCode` and a message for the player, or `undefined`. Check ownership, readiness,
     duplicates already in `state.queuedCommands`, caps, and evidence. Reject with `ARREARS` when
     `operationsSuspended(state, companyId)` (`src/core/cash-crisis.ts`) is true.
   - `quote<System>Command`: `upfrontCostCents`, `weeklyCostDeltaCents` and a `summary` for the
     player.
   - `apply<System>Command`: clone the slice, change the clone, return `{ updates, facts,
     messages }`. The expense facts must add up to exactly the quoted `upfrontCostCents`, or the
     engine cancels the command with `COMMAND_FAILED`.
   - Weekly hooks by phase, mirroring `commitBatch`, `batchRequests` (reserve),
     `advanceBatch` (execute), `resolveBatch`, `settleBatch`:
     - `commit`: activate things that became ready;
     - `reserve`: return `WorkRequest`s for staff and compute; skip companies whose operations are
       suspended;
     - `execute`: read your grants from `ctx.resources.computeGrants` and `staffGrants` and record
       progress; never assume a grant you did not get;
     - `resolve`: finish work, set statuses, add `schedule` items;
     - `settle`: return `LedgerFact`s with deterministic IDs built from the record ID (and the
       week, for weekly charges), for example `batch-invoice:<jobId>`.
   - Messages: `{ category, companyId, message }`. Write them for the player
     ([docs/PLAYER_COPY.md](PLAYER_COPY.md)).
   - Randomness, if any: `ctx.random.draw(key)` with a unique key; include the week for weekly
     variation. Nothing is stored.
   - A view function for the interface (see `getBatchView`). It reads the state and returns plain
     data; it never changes anything.
7. **Compose into the owner module** (`src/modules/products.ts` for batch inference):
   - spread your command list into the module's `commandKinds` (`...BATCH_COMMANDS`);
   - route your kinds in `validateCommand`, `quoteCommand` and `applyCommand`;
   - call your hooks from `handlers.commit`, `reserve`, `execute`, `resolve` and `settle`.
8. **Initial state.** Give every new field its empty value for a new game in
   `createInitialState` (`src/core/engine.ts`), next to the slice's other fields. Rival companies
   are seeded in `seedRivals` (`src/core/wave2-state.ts`); give them their records too if the
   system keeps per-company data.
9. **Recurring costs.** If the system adds a fixed weekly bill, include it in
   `getWeeklyBaseCost` and `getKnownWeeklyBaseCost` (`src/core/selectors.ts`). The decision clock's
   cash guard, the cash-crisis loan size and the preview's unpaid-bills warning read these.
10. **Long-lived fact IDs.** The `company` module drops old IDs from `postedFacts` after the
    200-line ledger window. If your rules look up a posted fact later (batch admission checks the
    API invoice in `postedFacts`), add those IDs to the `retained` set in the `company` module's
    `settle` (`src/modules/company.ts`), as is done for `batchInvoices`.

### Registration: every list a new command kind must join

Missing one of these is the classic mistake. The type checker catches only the ones marked so.

| # | List | File | If you miss it |
| --- | --- | --- | --- |
| 11 | `CommandPayload` union | `src/contracts/types.ts` | Type errors everywhere (caught) |
| 12 | An entry in `COMMAND_KIND_TABLE` (`COMMAND_KINDS` is derived from it) | `src/core/command-shape.ts` | Type error: the table must cover `CommandPayload` exactly (caught) |
| 13 | A `case` in `assertCommandShape`, calling your shape check (see `assertBatchCommand`) | `src/core/command-shape.ts` | Type error at the switch's default (caught); at run time the command is refused |
| 14 | Owner module `commandKinds` and the routing in validate/quote/apply | e.g. `src/modules/products.ts` | "This action has no registered implementation." |
| 15 | Cash-crisis allow-list `crisisAllows` | `src/core/cash-crisis.ts` | See step 16 |
| 16 | `commandLabel` | `src/ui/components.tsx` | Type error: the function has no default return (caught) |
| 17 | `queuedStation` (which studio station shows the queued change) | `src/core/studio.ts` | Queued change shows under no station |
| 18 | `getStudioCommandReviewReason`, only for irreversible actions | `src/ui/studio-command-flow.ts` | No extra confirmation step |
| 19 | A `case` in `getStudioManagementReview` for readable facts about the payload | `src/ui/studio-management-review.ts` | Review falls back to generic field names |

Step 15 in detail: during a cash crisis, `crisisAllows` admits commands that cut cost, stop work,
sell something or raise cash. Its default admits any kind starting with `cancel_` and any
`*_paused` command that pauses; everything else is refused. Check your kinds against that: add an
explicit `true` for a cost-cutting command with another name, and an explicit `false` for a
`cancel_` command with a penalty (as `cancel_assurance_contract` does).

20. **State validation.** Write `assert<System>State(state, content)` in
    `src/core/<system>-validation.ts` and call it from the list at the end of `validateState`
    (`src/core/validation.ts`). Check bounds (counts, caps, ranges, safe integers), references
    (company, model, product IDs exist and belong together) and consistency between records
    (progress never above the requirement, an invoice matches its job, a fee fact is posted).
    Do not check equality with today's content table; see the house rules.

### Interface

21. **Panel.** A React component in `src/ui/<system>-panel.tsx` taking `PanelProps`
    (`src/ui/panels.tsx`: `game`, `canAct`, `onQueue`, ...). Show quotes from `previewCommand`
    through `getUiCommandPreview` (`src/ui/command-preview.ts`), submit through `onQueue`, and
    read only your view function. Styles go in an `app/<system>.css` file imported from
    `app/layout.tsx`.
22. **Navigation.** If the system gets its own panel:
    - add its ID and title to `STUDIO_PANEL_TITLES` (`src/core/studio-tasks.ts`);
    - the type checker then requires an entry in `STUDIO_PANEL_DESTINATIONS`
      (`src/core/studio-navigation.ts`) and in `PANEL_COPY` (`src/core/studio-menu-catalog.ts`);
    - add the tab to `SECTIONS` and any lock message to `getStudioPanelLock`
      (`src/ui/studio-navigation.tsx`, visibility flags in `src/ui/guide-links.ts`);
    - mount the component inside `StudioWorkbenchPanel panelId="..."` in `src/ui/FrontierLab.tsx`;
    - `src/core/studio.ts` has its own `StudioPanelId` union for project targets; extend it if
      projects should link to your panel.

    Batch inference has no panel of its own: it is a tab inside the Developer API panel
    (`src/ui/product-panels.tsx`); in the menu it appears only as keywords and text on the
    Developer API entry in `src/core/studio-menu-catalog.ts`.
23. **Task.** For a named decision, add an entry to `STUDIO_TASKS` (`src/core/studio-tasks.ts`);
    the type checker then requires its text in `TASK_COPY` (`src/core/studio-menu-catalog.ts`).
24. **Projects board.** Long-running work should appear as a project in `getStudioView`
    (`src/core/studio.ts`, `StudioProjectKind`). Batch inference does not do this yet.
25. **Decision-clock stops.** Add a stop rule to `nextDecisionStop` (and a deadline to
    `deadlineEntries` if the system has deadlines) in `src/core/decision-clock.ts`, under the
    policy flag that fits (`projects`, `research`, `deadlines`, `opportunities`, `service`).
    Compare `before` and `after` so the stop fires once, on the week the event happens. Batch
    inference has no stop rule yet.
26. **Results entries.** Add finished outcomes to `selectStudioResults`
    (`src/core/studio-results.ts`), derived only from saved records with their real completion
    week. Extend `StudioResultKind` if none fits. Batch inference has no Results entries yet.

### Rivals

27. **Rival behaviour.** Rivals choose commands in the `plan` phase: `planRivals` →
    `planRivalCampaigns` in `src/modules/rivals.ts` (helpers in `rival-systems.ts`,
    `rival-tactics.ts`, `rival-deals.ts`). They submit ordinary payloads that go through the same
    `assessCommand` as the player's. If players can use the system, rivals must be able to as
    well, under the same validation and prices. Batch inference has no rival use yet.

### Tests

28. **Engine suite** `tests/<system>.test.ts`. It is picked up automatically by
    `npm run test:engine`; run it alone with `npm run test:engine -- <system>`. If it takes more
    than about 8 seconds, add its name to `slow` in `scripts/test-groups.json`.
    - Reach a starting state through ordinary commands: the scripted player
      `NaturalBusinessCampaign` (`tests/fixtures/wave5-business.ts`; `queue`, `step`, `until`), a
      captured late-game save (`loadEarned` in `tests/fixtures/earned.ts`), or a scenario builder
      of your own in `tests/fixtures/<system>.ts` like `batchScenario`. Do not hand-edit records
      to fake progress; `makeBankrupt` (`tests/fixtures/bankrupt.ts`) is the exception for crisis
      states.
    - Assert relationships, not literal balance numbers: the charge equals the quote, revenue
      equals completed work times the rate in the content table, a paused job makes no progress,
      cash changes by exactly the posted facts. Import the content table rather than repeating
      its numbers (the batch tests still assert literals such as `150_000`; do not copy that).
    - Cover: admission and every rejection reason; the charge matches the quote; a forged or
      inconsistent saved record is rejected by `validateState`; save and reload round-trips; the
      cash-crisis allow-list; a rival using the system.
29. **Long-campaign budget test.** Play a long campaign with the system active and assert that the
    save stays within its size limit (`assertSnapshotCapacity`, `src/core/snapshot.ts`) and that a
    week stays within a time budget. No shared helper exists yet; `tests/engine-modes.test.ts`
    and `tests/snapshot-capacity.test.ts` show the patterns, and `npm run bench` gives timings.
30. **UI test** `tests/<system>-ui.test.tsx`: render the panel with `renderToStaticMarkup` from a
    real state and check the text, the disabled states and that rendering queues nothing (see
    `tests/cash-crisis-ui.test.tsx`).
31. **Before you push:** `npm run typecheck`, `npm run lint`, `npm test`.

## House rules

1. **Balance numbers live only in `src/content/`.** Modules, validators, the interface and tests
   import them; none repeats a number.
2. **Saved records store what was actually paid or earned.** When a player commits to something,
   copy the terms into the record (batch inference copies the whole order into `job.terms`), and
   bill from the record, not from today's table. That way a balance change never rewrites a
   running contract.
3. **Validators check bounds and consistency, never equality with today's content tables.**
   `assertBatchState` breaks this rule (it requires `scheduler.feeCents === BATCH_RULES.schedulerFeeCents`
   and `job.terms` equal to the current order). With such a check, changing a price makes every
   save that holds the old price invalid. Check instead that the stored fee is a positive integer
   and matches the posted fee fact.
4. **No opt-in toggles.** A system is always on and arrives through play (research, a chapter, a
   customer), not through a setting that changes the rules.
5. **Rivals play by the same rules** (section 8 of [EXPANSION_DESIGN.md](EXPANSION_DESIGN.md)).
6. **Every system has a model slot, an evidence gate and a write-back** (sections 2 and 3 of
   [EXPANSION_DESIGN.md](EXPANSION_DESIGN.md)).
7. **No optional-forever saved fields.** Give each new field a value in a new game and make the
   validator require it. Batch inference uses optional collections that stay absent until the
   first install (`batchSchedulers?`) and an optional `placementHistory` whose absence means an
   older rule; do not copy that.
8. **Changing the save format.** A new or changed saved field needs a content version bump
   (`CONTENT_VERSION` in `src/content/catalog.ts`) and a step at the end of `MIGRATIONS` in
   `src/core/migrations.ts` that upgrades the previous version and fills the field from the
   save's own records. A shipped step never changes. A removed content id goes into
   `RETIRED_IDS` (`src/content/retired-ids.ts`) so that saves that recorded it still load.
9. **Bounded history.** Every list or record that grows needs a cap, enforced by the rules and
   checked by the validator. The whole save must stay within 2 MB compressed.
