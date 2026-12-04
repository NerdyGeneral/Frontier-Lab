# Start here

This is the orientation for someone about to change the engine. It explains how a week is
simulated, how a player action becomes a change in the game, and what the code relies on. Every
path below exists in the repository; read the file before you change it.

Running and testing: [README.md](README.md). Adding a system:
[docs/ADDING_A_SYSTEM.md](docs/ADDING_A_SYSTEM.md). Roadmap:
[docs/EXPANSION_DESIGN.md](docs/EXPANSION_DESIGN.md). Many files carry a historical wave number
(`wave14-batch.ts` is batch inference); the number means nothing today.

## 1. The state

The whole game is one plain value, `GameState`, defined in `src/contracts/types.ts`. It has
coordinator fields that the engine itself manages, and fixed slices.

Coordinator fields: `schemaVersion`, `contentVersion`, `buildVersion`, `revision`, `week`,
`nextId`, `seed`, `playerCompanyId`, `queuedCommands`, `commandReceipts`, `scheduled`, `journal`
and `lastTick`.

Slices (`DomainSlices` and `SLICE_KEYS` in the same file). Each slice has exactly one owner module,
and only that module's results may replace it:

| Slice | Owner module | File |
| --- | --- | --- |
| `company` (cash, unpaid bills, ledger, staff) | `company` | `src/modules/company.ts` |
| `compute` (fleets, racks, facilities, chips) | `compute` | `src/modules/compute.ts` |
| `fleet` (model-slot assignments, work receipts and records) | `fleet` | `src/modules/fleet.ts` |
| `models` and `data` | `lab` | `src/modules/lab.ts` |
| `research` | `research` | `src/modules/research.ts` |
| `products` (offers, contracts, batch work, releases) | `products` | `src/modules/products.ts` |
| `markets` (customers, trust, rivals) | `markets` | `src/modules/markets.ts` |
| `agents` | `agents` | `src/modules/agents.ts` |
| `campaign` (milestones, chapters, briefs) | `campaign` | `src/modules/campaign.ts` |

The modules are created in `createDefaultModules` (`src/core/foundation-modules.ts`).
`checkModules` in `src/core/engine.ts` refuses a module list in which a slice has two owners, a
command kind has two owners, or a module other than the `company` or `compute` owner grants
resources. Most files in `src/modules/` are systems that one of these modules composes: for
example `products.ts` calls into `batch-inference.ts` and `assured-api.ts` in each phase and
returns one updated `products` slice.

`createInitialState` in `src/core/engine.ts` builds a new game: the opening values from content,
then the per-system initialisers it calls, then a full validation.

## 2. The week

`advanceWeek` (`src/core/engine.ts`) moves the game one week. It calls `runWeek`, which works on a
copy of the state and runs the seven phases in `PHASES` (`src/contracts/types.ts`) in order. In
each phase, every module with a handler for it runs, in module order.

| Phase | What happens |
| --- | --- |
| `commit` | Handlers activate finished work. Then the engine applies the queued commands due this week (see section 3). |
| `reserve` | Handlers return `workRequests` for staff and compute. Then the `company` module grants staff and the `compute` module grants compute (`grantResources`). |
| `execute` | Handlers read their grants from `ctx.resources` and record progress. |
| `resolve` | Handlers finish work, schedule deliveries and change statuses. |
| `settle` | Handlers return ledger facts (bills and receipts). The `company` module runs last and pays them. |
| `market` | The `markets` module moves customers and trust. No new facts are allowed. |
| `plan` | Rivals choose commands for next week (only the `markets` owner may return commands). No new facts. |

After the phases, delegated development plans advance (`advanceDevelopmentPlans`), the week's
report goes into `lastTick`, and the new state is validated in full. A state that fails
validation is not returned.

Each handler receives a frozen read view of the state and a frozen `ModuleContext`: the week,
phase, content, the facts produced so far this week, the resource frame, and `random.draw(key)`.
Handlers never edit what they receive: they clone the slice they own, change the clone, and
return it in a `DomainResult` (`updates`, `facts`, `workRequests`, `messages`, `schedule`,
`fulfilledScheduleIds`, `commands`). `applyResult` in `engine.ts` checks that every update is to
a slice the module owns and that facts are well formed.

Messages become journal lines (last 120 kept) only for the player or when marked `public`.

### When a week goes wrong

- A due command that throws while being applied is cancelled on its own: it gets a
  `COMMAND_FAILED` receipt and a journal line, nothing is charged, and the other commands and the
  week carry on. Each command is applied to a private candidate that is adopted only if every
  step succeeds.
- If the week still cannot finish, `advanceWeek` retries it with the player's due commands
  cancelled, then with every due command cancelled, and reports this in `TickResult.recovered`.
  This retry ladder is off when `FRONTIER_ENGINE_STRICT=1`, so tests see the original failure.
- A week that cannot finish at all returns `accepted: false` and `TickResult.failedIn` (module and
  phase). The state is unchanged.

## 3. A player action: the command lifecycle

All player and rival actions are commands. The payload union is `CommandPayload` in
`src/contracts/types.ts`; each system defines its own payload types in its contract file.

1. **Preview.** `previewCommand(state, payload)` runs the same admission check as submission and
   returns a `PreviewResult`: accepted or not, the reason, a summary, the upfront cost, the
   weekly cost change, cash after commitments, and `leavesBillsUnpaid` when the action is allowed
   but next week's known bills would not be covered. It never changes the state. The UI caches
   previews per state in `src/ui/command-preview.ts`.
2. **Submit.** `submitCommand(state, payload)` assesses the command and, if admitted, appends it to
   `queuedCommands` for next week with `reservedCents` set to its upfront cost. The queue holds at
   most 128 commands.
3. **Assess** (`assessCommand` in `engine.ts`). In order: the kind is in `COMMAND_KINDS`
   (`src/core/command-shape.ts`); a development plan's stage is admitted; the company exists and
   is not bankrupt; unpaid bills or the cash-crisis allow-list (`src/core/cash-crisis.ts`); Studio
   plan conflicts; then the owner module's `validateCommand` and `quoteCommand`; then uncommitted
   cash covers the upfront cost.
4. **Withdraw** (optional). `withdrawQueuedCommand` takes one of the player's queued commands back
   with a `WITHDRAWN` receipt and frees its reserved cash.
5. **Apply.** In next week's `commit` phase the command is assessed again against the current
   state, then the owner's `applyCommand` runs. The expense facts it returns must add up to exactly
   the quoted upfront cost, or the command fails.
6. **Receipt.** The outcome is stored in `commandReceipts` (`accepted` or `rejected` with a
   `Rejection`). A receipt also stops the same command ID from being submitted again.

Rejections carry a `ReasonCode` (the union is in `src/contracts/types.ts`, for example
`NOT_READY`, `INSUFFICIENT_FUNDS`, `ARREARS`, `COMMAND_FAILED`, `WITHDRAWN`, `BANKRUPT`) and a
message written for the player.

Command shape (field types, allowed values, no unknown keys) is checked by `assertCommandShape`
in `src/core/command-shape.ts`, and on its own by `assertQueuedCommand` in
`src/core/validation.ts` at submission.

Rivals use the same path: their planned commands are assessed with `assessCommand` and queued.
One difference remains: in a cash crisis the player gets a recovery window, while a rival with an
unpaid bill stops operating (`operationsSuspended` in `src/core/cash-crisis.ts`).

## 4. Money, units and resources

- **Money is integer cents** (`MoneyCents`). Every number stored in the state must be a safe
  integer; validation rejects anything else. Multiply and divide with `mulDiv` from
  `src/core/math.ts` (exact, using BigInt, with explicit rounding), add with `checkedAdd`.
- **Rates and scores are basis points**: 10000 means 100% (`capabilityBps`, `reliabilityBps`,
  `founderOwnershipBps`).
- **Compute, work, memory and staff time use a scale of 1e9** (`RESOURCE_SCALE`): CU is compute
  capacity, CUw is compute work, MU is memory, and one full-time staff-week is `RESOURCE_SCALE`.
- **Resources** are requested and granted inside the week, never stored as a balance. In
  `reserve`, modules return `WorkRequest`s (category `serving`, `development` or `research`,
  normalised work, memory, priority, pool, optional staff demand and supervision). The `company`
  module grants staff and the `compute` module grants compute. `collectResourceResult` in
  `src/core/resources.ts` enforces the rules: requests only in `reserve`, grants only in the
  grant pass and only by those two owners, no grant above its request or above capacity, and no
  staff for a company whose operations are suspended.

## 5. The ledger and facts

Anything that moves cash is a `LedgerFact` (`src/contracts/types.ts`): a unique `id`, the
company, the current week, a `sourceId`, a category (`rent`, `overhead`, `operating`, `revenue`,
`capital`, `financing`), an amount in cents and `kind` `expense` or `receipt`.

In `settle`, the `company` module (`src/modules/company.ts`) posts every fact of the week once:
receipts first, then expenses, paying from cash and adding any shortfall to `arrearsCents`. The
`ledger` keeps the last 200 lines with `paidCents` and `unpaidCents`; `postedFacts` records fact
IDs already posted so a charge is never applied twice. Fact IDs must be deterministic (built
from the record ID and week), because that is what prevents double charging.

Unpaid bills open a cash crisis for the player (four weeks to clear them, an emergency loan, and
an allow-list of cost-cutting commands; all in `src/core/cash-crisis.ts` and the `company`
module's `settle`). Bills still unpaid at the deadline end the run (`bankruptWeek`).

## 6. Validation

`validateState` (`src/core/validation.ts`) checks a whole state: the save format bounds (numbers
are safe integers, text at most 2000 characters, collections at most 10,000 entries, nesting at
most 30), exactly the known top-level fields and slices, then each area's checks. The per-area
checks live in their own files (`src/core/*-validation.ts`, such as
`src/core/wave14-batch-validation.ts`) and are called in a list at the end of `validateState`.

What it is for: to refuse a damaged or edited save, and to stop the engine from ever returning a
state that breaks a rule. It runs on load, at the end of every week, and on submission when the
state is not already known to be valid.

`src/core/engine-mode.ts` remembers state objects the engine produced or loaded, so repeat
validation of the same object is skipped. With `FRONTIER_ENGINE_STRICT=1` (set by the engine
test runner) nothing is skipped. Validation of the week the engine just produced is never
skipped.

## 7. Content

Balance numbers and authored content live in `src/content/`. `CONTENT` (`catalog.ts`) holds the
opening values, staff, hardware, research and version strings, checked by `validateContent`
(`validate.ts`) before a game starts. Each system has its own table, such as `wave14-batch.ts`.

## 8. How the interface reads the state

The interface never changes the state directly. It reads views and submits commands.

- `app/page.tsx` renders `src/ui/FrontierLab.tsx`, which holds the current `GameState` and calls
  `advanceWeek`, `submitCommand` and `withdrawQueuedCommand`.
- Views: `getGameView` (`src/core/selectors.ts`), `getStudioView` (`src/core/studio.ts`) and
  per-system view functions in `src/modules/` such as `getBatchView` in `batch-inference.ts`.
  Panels in `src/ui/` render from these.
- Navigation: six destinations in `STUDIO_DESTINATIONS` and each panel's destination in
  `STUDIO_PANEL_DESTINATIONS` (`src/core/studio-navigation.ts`); panel titles and named tasks in
  `STUDIO_PANEL_TITLES` and `STUDIO_TASKS` (`src/core/studio-tasks.ts`); the searchable menu in
  `src/core/studio-menu-catalog.ts`; workspace tabs and lock messages in
  `src/ui/studio-navigation.tsx`. Panels are mounted in `FrontierLab.tsx` inside
  `StudioWorkbenchPanel`.
- The clock: `BrowserClock` (`src/core/clock.ts`) advances one week per 10 seconds at speed 1
  (speeds 1, 2 and 5) and pauses when the page is hidden.
- The decision clock (run until something needs a decision): `nextDecisionStop`,
  `decisionStartGuard` and `decisionCashGuard` in `src/core/decision-clock.ts`. Stop rules are
  written out there, one per kind of event.
- The Results inbox: `selectStudioResults` (`src/core/studio-results.ts`) derives results from
  saved records; reviewed and dismissed flags are stored separately per browser by
  `src/persistence/studio-results.ts`.
- Player-facing wording follows [docs/PLAYER_COPY.md](docs/PLAYER_COPY.md).

## 9. Saves

`serializeState` and `deserializeState` (`src/core/snapshot.ts`) write and read a JSON envelope
with a checksum. Saves over 2 MB are gzip-compressed and must then fit in 2 MB; the decoded limit
is 32 MiB. A save loads only if its format, checksum and schema version (`SCHEMA_VERSION` = 6)
match, its content version is the current one (`1.0.0-alpha.15.4`) or an earlier one that the
migrations table can upgrade, and the upgraded state passes full validation.

Migrations live in `src/core/migrations.ts`: an ordered list of steps, each a pure function that
upgrades a state from one content version to the next and fills the fields that version added.
The loader walks the chain from the save's version to the current one, refuses a save when the
chain has a gap, stamps the new version fields and then validates. The first step upgrades
`1.0.0-alpha.1`. Saves from before 1.0 have no step and are still refused with a plain message.

In the browser, `src/persistence/wave0-browser.ts` keeps the current and previous save under
`frontier-lab.v1.save` and `frontier-lab.v1.previous`, one writing tab at a time. A pre-1.0 save
found there is never opened; it is offered as a download. Save files for download (which also
carry model drafts and blueprints) are built in `src/persistence/portable-save.ts`.

## 10. Tests

- Engine suites: `tests/*.test.ts`, run by `scripts/test-wave0.mjs` with strict validation. Slow
  suites are listed in `scripts/test-groups.json` and left out of `npm run test:fast`.
- UI tests: `tests/*.test.tsx` and `src/ui/*.test.tsx`; most render a component with
  `renderToStaticMarkup` and check text and structure.
- Fixtures in `tests/fixtures/`: saved games (`*.json`, `loadEarned` in `earned.ts` for late-game
  companies); the scripted campaign player `NaturalBusinessCampaign` (`wave5-business.ts`), which
  makes every change through `submitCommand` and `advanceWeek` and fails the test if a queued
  command is refused or cash runs out; per-system scenario builders such as `batchScenario`
  (`wave14-batch.ts`); `createPlayerOnlyState` (`player-only.ts`) and `makeBankrupt`
  (`bankrupt.ts`).
- `tests/engine-modes.test.ts` plays a late save on both the strict and the fast path and requires
  identical results. `runDiagnostics` in `engine.ts` replays two openings and compares
  fingerprints.

## 11. Invariants you must not break

1. **Determinism.** The same state and the same commands always produce the same next state. No
   `Math.random` or clock time in `src/core`, `src/modules` or `src/content` (none is used there
   today, apart from the browser clock in `src/core/clock.ts`).
2. **No stored randomness.** Use `ctx.random.draw(key)`. A key gives the same value every time
   and nothing is saved; put the week in the key for a value that changes weekly.
3. **One owner per slice.** Only the owning module returns an update for a slice, and it replaces
   the whole slice. Other modules read it.
4. **Handlers and commands do not mutate their inputs.** They receive frozen views; clone, edit
   the clone, return it.
5. **A command failure never aborts a week.** A command that cannot be applied is cancelled with a
   receipt. Do not catch and hide errors inside a command to make it "succeed".
6. **A command charges exactly its quote.** The upfront expense facts of `applyCommand` must equal
   `quoteCommand`'s `upfrontCostCents`.
7. **Integer money and units.** Cents, basis points and 1e9-scaled units, as safe integers. No
   floating point in the state.
8. **Facts are posted once.** Deterministic fact IDs, posted only through the `company` module.
9. **Every state the engine returns is valid.** Validators check bounds and consistency between
   records. They must not compare saved records with today's content tables (see
   [docs/ADDING_A_SYSTEM.md](docs/ADDING_A_SYSTEM.md)).
10. **Retained history is bounded.** Every growing list or record needs a cap; the save must stay
    within 2 MB compressed. Note that `commandReceipts` is never pruned and collections over
    10,000 entries fail validation; how long a campaign can run before receipts reach that limit
    is unverified.
11. **Rivals play by the same rules.** They queue ordinary commands through the same assessment.
