# Release 1.1 — The spine: model slots, Fleet, finance, public trust, rivals in crisis

Status: build-ready specification. No code exists for anything described here.
Read with: `docs/EXPANSION_DESIGN.md` (the design doc). Content tables: `content/slots.ts`,
`content/incidents.ts`, `content/finance.ts`, `content/rival-parity.ts` (next to this file; target
paths `src/content/*.ts`).

Conventions used throughout:
- `U` = `RESOURCE_SCALE` = 1e9 (`src/contracts/types.ts:42`). 1 U of work = 1 CU-week (CUw); 1 U of
  staff = 1 staff-week = 20 work points (`WORK_POINTS_PER_UNIT`, `src/modules/workforce-points.ts:7`).
- Money is integer cents; rates and scores are basis points (bps, 0..10000 unless stated).
- All arithmetic on stored values uses `mulDiv` / `checkedAdd` (`src/core/math.ts:14`). `mulDiv`
  rejects negative operands, so every formula below is written with non-negative terms; a signed
  change is applied as "add gain" or "subtract loss", never as a negative product.
- "Draw" means `ctx.random.draw(key)` (one-shot, nothing stored; `src/contracts/types.ts:150`). The
  engine prefixes the module id (`src/core/engine.ts:223`), so two modules never share a draw. Every
  draw key below contains the week.
- File references are `path:line` against the current branch. "unverified" marks a claim I could not
  confirm by reading the code.

---

## 1. Scope and non-goals

### 1.1 In scope

| # | Item | Summary |
|---|---|---|
| a | Model-slot framework | Content schema for slots; an `assignment` record per (company, slot); weekly resolution of fit, output, compute and memory taken from the same pools as products, human oversight, risk (faults or public incidents), operational logs that the player packages into datasets, and automation of routine decisions by qualified models. Four slots: research assistant (replaces the existing `ResearchAssistant`), data curator, support agent, service monitor. |
| b | Fleet view | One table of every model version: where it works, what it earns or saves, what it costs to run, its risk, its incidents and its evidence; replace, roll back and remove from there. Plus the shared `SystemWorkspace` screen and `ModelSlotCard`. |
| c | Finance | Term loans (52 or 104 weeks, amortising, model-driven pricing and a trust covenant), four equity rounds gated by published evidence, dividends. Built on the existing emergency loan and cash-crisis window. |
| d | Public trust and incidents | Four incident types computed from measured model behaviour, product sensitivity and monitoring; response costs; trust loss; player responses (investigate, compensate); incident cases written back as behaviour training data. Trust stays `markets.companyTrustBps`. |
| e | Rivals in the crisis rules | Rivals get the same four-week recovery window, emergency loan and bankruptcy as the player; the rival planner learns crisis recovery, slots, term loans, equity and incident responses. |

Chapter: "The Company" (Act II) guided first run — see §10.9.

### 1.2 Non-goals (and where they land)

- Corruption growth, containment, protected models: 1.4. 1.1 keeps a `slotCorruptionBps()` hook that
  returns 0 (§7.3, §16 D3).
- Privacy and fairness incidents, the Standalone eight-stat behaviour profile and charters: need
  profile dimensions the Original does not have (§16 D4). 1.4 with containment.
- Incident-derived *evaluation suites*: 1.1 writes incidents back as training data only.
- Site-level slots (`siteId`): the field exists and must be `null` in 1.1; sites get slots in 1.3.
- Energy/materials granters and the `industry`/`world` slices: 1.3+.
- Holdings in suppliers, patents, consortiums: 1.2/1.5.
- Self-improved candidates: none exist in the Original, so design rule 2 of §3.3 is vacuous in 1.1;
  the eligibility check reserves a branch for it (§5.2).
- A fourth compute allocation category: rejected (§16 D1); slots are tagged instead.
- Commercial (business) contracts as an incident exposure: only product offers in 1.1 (§15 Q6).
- No save migration. This release assumes the 1.0 fresh start (design doc §9): `assistantsByCompany`
  and `configure_research_assistant` are deleted, not migrated.

---

## 2. Player decisions and the weekly loop

### 2.1 Decisions this release adds

| Decision | Where | Trade-off |
|---|---|---|
| Which exact evaluated version fills a slot | Slot card (system tab or Fleet) | Fit vs serving CU and memory taken from customers; safety vs oversight points |
| Slot scale (max CU per week) | Slot card | More output and logs vs serving capacity |
| Oversight share (25/50/75/100%) | Slot card | Staff points vs risk |
| Hand a routine decision to the model | Slot card, "Handles" row | Less micromanagement vs a model that is only as quick as its planning score |
| Package operational logs into a dataset | Data desk, Fleet | A domain dataset for the next training run |
| Respond to an incident | Public trust | ML points + training data vs cash for faster trust recovery vs nothing |
| Term loan size and term | Finance → Loans | Runway now vs debt service, covenant risk |
| Equity round | Finance → Equity | Cash vs ownership; better evidence and trust mean a smaller stake |
| Dividend | Finance → Equity & dividends | Founder proceeds vs training budget; blocked while indebted |
| Respond to rival distress | Market & rivals | A rival in crisis is weaker; a bankrupt rival's customers return to the market |

### 2.2 The core loop (design doc §6.2)

1. A system shows a need: the slot tab says "Empty — research assistant would add up to 12
   Research points a week here" or the Public trust strip says "Confident errors on Basic Chat
   cause 38% of expected incidents".
2. **Compare candidates** opens Compare with the slot's weights; **Train a specialist** opens
   Develop with the slot's weights pinned as the objective (existing pinned-objective flow).
3. The player proves the version (capability report; plus behaviour or advanced reports where the
   slot needs them).
4. `assign_model_slot` applies at the next boundary. From then on the slot card and Fleet show fit,
   output, cost, risk and logs every week.
5. Logs accumulate; incidents produce cases; both become datasets that feed the next version.

### 2.3 One week, end to end (player view)

Week N+1 boundary: queued slot/finance/incident commands apply (commit) → slots request serving CU,
memory and oversight points (reserve) → grants → slot output is measured and its effects are
published (execute) → research/data owners add the published points, incidents are drawn, logs and
cases accumulate (resolve) → response costs, loan payments and revenue settle; crisis windows advance
for every company (settle) → trust moves and churn applies (market) → rivals plan (plan) → qualified
models queue their automated commands for N+2 (post-phase hook) → Results and Next decision read
the retained records.

---

## 3. State

### 3.1 Slices and owners

| Slice | Owner module | 1.1 additions |
|---|---|---|
| `company` | `company` (`src/modules/company.ts:50`) | `CompanyRecord.finance` (term loan, rounds, dividends, revenue window); emergency `loan.totalRepayableCents`; crisis/bankruptcy/loan records allowed on rivals |
| `compute` | `compute` | `ComputeFleet.lastOperationsWork` |
| `data` | `lab` (`src/modules/lab.ts:260`) | `DataSlice.operationalLogs` |
| `research` | `research` | **removes** `assistantsByCompany` |
| `markets` | `markets` | none (trust already here); reads fleet records |
| **`fleet`** (new, tenth slice) | **`fleet`** (new, `src/modules/fleet.ts`) | assignments, receipts, incidents, automation log, assignment archive |

Module order in `createDefaultModules` (`src/core/foundation-modules.ts:13`) becomes
`[company, compute, fleet, lab, research, products, agents, markets, campaign]`. Fleet must precede
`lab` and `research` so that their `resolve` handlers see fleet's `execute`/`resolve` writes of the
same week (modules in a phase read `next` through `readSnapshot`, `src/core/engine.ts:231`), and it
runs after `compute` only for readability (grants are made after all `reserve` handlers,
`src/core/engine.ts:249-258`). In `settle` the engine already moves the company owner last
(`src/core/engine.ts:226`), so fleet's response-cost facts settle in the same week.

### 3.2 Lifting the engine constraints (design doc §9)

**Nine slices → ten.** Three places hard-code the list and must all change in one commit:
- `checkModules` slice list (`src/core/engine.ts:54`): add `'fleet'`.
- `validateState` expected slices (`src/core/validation.ts:85`): add `'fleet'`.
- `DomainSlices` (`src/contracts/types.ts:120-130`): add `fleet: FleetSlice`.
- `createInitialState` (`src/core/engine.ts:34-41`): add `fleet: emptyFleetSlice()`.
Recommendation: replace the two string arrays with one exported `SLICE_KEYS` constant in
`src/contracts/types.ts` so 1.3 (`industry`) and 1.4 (`world`) add one entry each.

**Three work categories → tagged operations work, not a fourth category.** `WorkCategory` stays
`'serving' | 'development' | 'research'` (`src/contracts/types.ts:51`). `WorkRequest` gains
`workClass?: 'operations'`. Slot requests are `category: 'serving'` with `workClass: 'operations'`,
so they consume the serving allocation and compete with customers, as the design doc requires.
`collectResourceResult` (`src/core/resources.ts:63-92`) adds: `workClass` must be absent or
`'operations'`, and `'operations'` requires `category === 'serving'`. `compute.execute`
(`src/modules/compute.ts:279-286`) sums `grant.physicalCUw` of operations requests into the new
`ComputeFleet.lastOperationsWork` (it is also counted in `lastWork.serving`, unchanged). The capacity
planner shows "of which model slots". Rationale in §16 D1.

**Two granters.** Unchanged in 1.1: only `company` (staff) and `compute` (CU/memory) grant
(`src/core/engine.ts:59`). Slots and investigations are ordinary requesters. Lifting this is 1.3.

**Effects across slices.** A slot's output lands in systems it does not own (research projects,
preparation jobs, churn, incident rates). Fleet never writes those slices. It *publishes* effects on
its own receipt in `execute`; each owner applies the ones addressed to it at the start of its own
`resolve` (research, lab) or `market` (markets) handler (§6). The owner trusts the receipt only
after re-checking bounds (the target exists, belongs to the company, and the units do not exceed the
remaining work); a violation throws, which fails the week for diagnosis rather than silently
diverging.

### 3.3 New and changed TypeScript (target `src/contracts/fleet.ts` unless stated)

```ts
import type { AutomationId, SlotId } from '../content/slots';
import type { IncidentTypeId } from '../content/incidents';
import type { CapabilityDomain } from './wave2-lab';

/** One per (company, slot, site). In 1.1 siteId is always null and id = `${companyId}:${slotId}`. */
export interface SlotAssignment {
  id: string;
  companyId: string;
  slotId: SlotId;
  siteId: null;
  /** Exact version and the held-out capability report that admitted it. Never "latest". */
  modelId: string;
  reportId: string;
  assignedWeek: number;            // week the assign command applied
  commandId: string;               // the assign command
  status: 'active' | 'paused';
  scaleCU: number;                 // max CUw requested per week; multiple of slot.scale.stepCU
  oversightBps: 2500 | 5000 | 7500 | 10000;
  automation: Partial<Record<AutomationId, AutomationSetting>>;
  /** Fractional log units carried to next week, 0 <= logCarry < U. */
  logCarry: number;
  /** First week this assignment produced output > 0 (Results "first output"). */
  firstOutputWeek: number | null;
  /** Running totals for Fleet; bounded by validation, never compared to content. */
  totals: { outputUnits: number; executedCUw: number; faults: number; incidents: number; logUnits: number };
  /** The model this assignment replaced, for one-click rollback from Fleet. */
  previous: { modelId: string; reportId: string; untilWeek: number } | null;
}
export interface AutomationSetting {
  sinceWeek: number;
  targetResearchId?: string;       // auto-queue-research only
  maxFeeCents?: number;            // auto-queue-research, auto-prepare-data
}
export type SlotEffect =
  | { kind: 'research-staff'; projectId: string; staffWeeks: number }
  | { kind: 'data-staff'; jobId: string; staffWeeks: number }
  | { kind: 'support-coverage'; productId: string; coveredAccounts: number; accounts: number; reliefBps: number }
  | { kind: 'monitor-coverage'; productId: string; coverageBps: number; reductionBps: number };
/** What one assignment did in one week. Written in fleet.execute; one per assignment (last week only). */
export interface SlotReceipt {
  assignmentId: string;
  week: number;
  modelId: string;
  fitBps: number;                  // 0..10000
  outputBps: number;               // 2500..20000 (curve)
  safetyBps: number;               // 0..10000
  planningBps: number;             // 0..10000
  demandUnits: number;             // in slot.unit
  requestedCUw: number;
  executedCUw: number;             // grant.hardwareEffectiveCUw
  physicalCUw: number;             // grant.physicalCUw
  memoryMU: number;                // grant.memoryMU
  oversightStaff: number;          // staff-weeks granted for review
  outputUnits: number;             // useful units after demand cap and any fault
  riskMicro: number;               // expected faults or incidents per week x 1e6
  fault: boolean;
  logUnits: number;
  logQualityBps: number;
  effects: SlotEffect[];
  bottleneck: string;              // '' when operating normally
}
export type IncidentSource =
  | { kind: 'product'; productId: string; modelId: string }
  | { kind: 'slot'; assignmentId: string; slotId: SlotId; modelId: string };
export interface IncidentRecord {
  id: string;                      // `incident:${companyId}:${week}:${type}:${n}`
  companyId: string;
  week: number;
  type: IncidentTypeId;
  source: IncidentSource;
  /** Paid at the moment of the incident (stored, never recomputed from content). */
  responseCostCents: number;
  trustLossBps: number;
  status: 'open' | 'investigating' | 'investigated' | 'compensated' | 'closed';
  respondByWeek: number;
  investigation: { commandId: string; startedWeek: number; requiredStaff: number; completedStaff: number } | null;
  compensation: { commandId: string; costCents: number } | null;
  resolvedWeek: number | null;     // week investigated/compensated/closed
  trustRecoveredBps: number;       // applied by markets in resolvedWeek
  caseUnits: number;               // behaviour units written back when investigated (0 otherwise)
  promptUntilWeek: number;         // week + INCIDENT_RULES.promptResponseWeeks (owner decision 2026-12-08, §7.8a)
  /** Trust actually charged and when; null while a prompt response is still possible. */
  trustCharge: { week: number; bps: number; prompt: boolean } | null;
}
export interface AutomationLogEntry {
  id: string;                      // `automation:${assignmentId}:${automationId}:${week}`
  companyId: string;
  assignmentId: string;
  automationId: AutomationId;
  week: number;
  outcome: 'queued' | 'waited' | 'blocked';
  commandId: string | null;
  message: string;
}
export interface SlotAssignmentArchive {
  assignmentId: string; companyId: string; slotId: SlotId; modelId: string;
  fromWeek: number; toWeek: number; outputUnits: number; incidents: number; faults: number;
}
export interface FleetSlice {
  assignments: Record<string, SlotAssignment>;
  receipts: Record<string, SlotReceipt>;          // key = assignment id
  incidents: Record<string, IncidentRecord>;
  automationLog: AutomationLogEntry[];            // newest last, <= 200
  archive: SlotAssignmentArchive[];               // <= 32 per company
}
```

Changes to existing contracts:

```ts
// src/contracts/types.ts
export interface WorkRequest extends WorkloadCompatibility { /* existing fields */ workClass?: 'operations' }
export interface ComputeFleet { /* existing */ lastOperationsWork: ResourceUnits }
export interface CompanyRecord {
  /* existing fields, unchanged */
  crisis?: { sinceWeek: number; deadlineWeek: number };          // now valid on any company
  bankruptWeek?: number;                                          // now valid on any company
  loan?: { takenWeek: number; principalCents: number; weeklyPaymentCents: number; remainingCents: number;
           totalRepayableCents: number };                         // NEW field: what it will repay in total
  finance: CompanyFinance;                                        // NEW, required (fresh start)
}
export interface DomainSlices { /* nine existing */ fleet: FleetSlice }
export type CommandPayload = /* existing union minus configure_research_assistant */ | FleetCommand | FinanceCommand
  | { kind: 'package_operational_logs'; source: LogSource };

// src/contracts/finance.ts
export interface TermLoan {
  id: string;                      // `term-loan:${commandId}`
  takenWeek: number; termWeeks: 52 | 104;
  principalCents: number; balanceCents: number;
  baseAprBps: number; aprBps: number;   // aprBps may step up once (covenant)
  weeklyPaymentCents: number;      // re-amortised on step-up
  elapsedWeeks: number; interestPaidCents: number;
  covenantStrikes: number;         // consecutive settlements below the trust floor
  steppedUp: boolean;
}
export interface ClosedLoan { id: string; takenWeek: number; closedWeek: number; principalCents: number; interestPaidCents: number; early: boolean }
export interface EquityRoundRecord { roundId: EquityRoundId; week: number; commandId: string; amountCents: number; stakeBps: number; valuationMultiplierBps: number; founderAfterBps: number }
export interface DividendRecord { week: number; commandId: string; amountCents: number; founderCents: number }
export interface RevenueWindowRow { week: number; recurringCents: number; incidentCostCents: number }
export interface CompanyFinance {
  termLoan: TermLoan | null;
  closedLoans: ClosedLoan[];       // <= 8
  rounds: EquityRoundRecord[];     // <= 4, in EQUITY_ROUNDS order
  dividends: DividendRecord[];     // <= 26
  founderProceedsCents: number;
  investorProceedsCents: number;
  revenueWindow: RevenueWindowRow[]; // last 8 settled weeks
}

// src/contracts/wave2-lab.ts (DataSlice is in wave1.ts:42; add the field there)
export type LogSource = CapabilityDomain | 'incident-cases';
export interface OperationalLogBucket { units: number; qualityUnits: number; lastWeek: number }
export interface DataSlice { /* existing */ operationalLogs: Record<string /*companyId*/, Partial<Record<LogSource, OperationalLogBucket>>> }

// src/contracts/wave4-research.ts
// - delete ResearchAssistant, Wave4ResearchFields.assistantsByCompany, the configure_research_assistant member,
//   AppliedResearchView.assistant.
// - keep SystemRollout and 'research-assistant' as a SystemRolloutKind (it is the install step).
```

`fleet` initial value: `{ assignments: {}, receipts: {}, incidents: {}, automationLog: [], archive: [] }`.
`finance` initial value (player in `createInitialState`, rivals in `seedRivals`,
`src/core/wave2-state.ts:16`): `{ termLoan: null, closedLoans: [], rounds: [], dividends: [],
founderProceedsCents: 0, investorProceedsCents: 0, revenueWindow: [] }`.

### 3.4 Who writes what, by phase

| Record | Created | Updated | Deleted / pruned |
|---|---|---|---|
| `SlotAssignment` | fleet `applyCommand` (assign) | fleet commands; fleet `execute` (`logCarry`, `totals`, `firstOutputWeek`); automation hook (`automation` only, to drop settings a new model no longer qualifies for) | fleet `applyCommand` (clear) → archive row |
| `SlotReceipt` | fleet `execute` | — | replaced next week; deleted with the assignment |
| `IncidentRecord` | fleet `resolve` | fleet commands (respond); fleet `commit` (close overdue); fleet `execute` (investigation progress); fleet `resolve` (complete investigation) | fleet `commit`: closed and older than 52 weeks, or beyond 64 per company (oldest closed first) |
| `AutomationLogEntry` | automation hook | — | hook keeps the newest 200 |
| `operationalLogs` | lab `resolve` | lab `resolve`, lab `package_operational_logs` | bucket reset to zero when packaged |
| `CompanyFinance` | initial state | company commands; company `execute` (term-loan facts); company `settle` (balances, covenant, revenue window) | histories trimmed to their bounds |

The automation hook is an engine-level post-phase step like `advanceDevelopmentPlans`
(`src/core/engine.ts:312`), which already writes the `models` slice and the queue outside any
module. It writes only `fleet.automationLog`, `fleet.assignments[*].automation` and
`state.queuedCommands`.

---

## 4. Content tables

All tables live in the data files next to this spec; each table carries a source comment (Standalone
`engine.js` line or "new"). Summary:

| File | Tables | Used by |
|---|---|---|
| `content/slots.ts` | `SLOT_DIMENSIONS`, `DIMENSION_RULES`, `BEHAVIOR_SCORE_MULTIPLIER`, `SAFETY_WEIGHTS`, `PLANNING_RULES`, `OUTPUT_CURVE`, `REVIEW_RULES`, `SLOT_DEFINITIONS` (4 slots), `SLOT_EFFECT_RULES`, `AUTOMATIONS` (5), `AUTOMATION_RULES` | `src/modules/slot-math.ts`, `fleet.ts`, automation hook, UI |
| `content/incidents.ts` | `INCIDENT_TYPES` (4), `SERVICE_FAILURE_RULES`, `PRODUCT_SENSITIVITY_BPS`, `INCIDENT_RULES`, `INCIDENT_RESPONSES`, `TRUST_RULES` | `fleet.ts` (resolve), `markets.ts` (trust, churn), finance pricing |
| `content/finance.ts` | `TERM_LOAN_OPTIONS`, `TERM_LOAN_RULES`, `TERM_LOAN_PRICING`, `TERM_LOAN_COVENANTS`, `EQUITY_ROUNDS` (4), `EQUITY_RULES`, `DIVIDEND_RULES` | `company.ts`, `src/core/finance.ts`, finance UI |
| `content/rival-parity.ts` | `RIVAL_SLOT_ORDER`, `RIVAL_SLOT_RULES`, `RIVAL_SLOT_RESEARCH`, `RIVAL_FINANCE_RULES`, `RIVAL_INCIDENT_RULES` | `rivals.ts` |

The four slots at a glance (full values in `content/slots.ts`):

| Slot | Weights | Gate (research / install / extra suites) | Parity per CUw | Oversight | Risk → | Logs | Automates |
|---|---|---|---|---|---|---|---|
| Research assistant | coding 30, reasoning 30, tools 25, documents 15 | R15 / `research-assistant` rollout / — | 0.8 research staff-weeks (16 pts), cap 20% of ordinary grants | ML | faults | coding 40/CUw | queue next discovery |
| Data curator | documents 40, longContext 25, reliability 20, tools 15 | R2A / `deduplication` rollout / — | 1.0 data staff-week (20 pts), cap 25% | ML | faults | documents 40/CUw | prepare new datasets |
| Support agent | conversation 40, calibration 20, helpfulness 15, reliability 15, policy 10 | R9A / `action-receipts` rollout / behavior-cases-1 | 1,000 paid accounts | commercial | public incidents | conversation 60/CUw | renew healthy business licenses |
| Service monitor | reliability 30, calibration 25, tools 25, reasoning 10, documents 10 | R1A / — / behavior-cases-1 | 200,000 exchanges | ML | faults | tools 30/CUw | promote qualified canaries; investigate incidents |

Content validation (add to `src/content/validate.ts`): weights are positive integers summing to 100
and name only `SLOT_DIMENSIONS`; `OUTPUT_CURVE` x strictly increasing from 0 to 10000 and y
non-decreasing; every `requires.research` id exists in `content.research`; every `installStep` is a
`SystemRolloutKind`; every automation's `slotId` lists it in `automates`; incident `denominator > 0`;
`EQUITY_ROUNDS` ids unique and amounts increasing; loan options have distinct terms.

---

## 5. Commands

General rules for every new command:
- Shape check in `assertCommandShape` (`src/core/command-shape.ts:25`); kind added to
  `COMMAND_KINDS` (`:23`) and to `CommandPayload`. Exact key sets, safe integers, ids ≤ 160 chars.
- Owner module validates against the *company issuing it* (`command.companyId`), never the player
  only, so rivals use the same commands.
- A second queued command for the same target (`slotId`, `incidentId`, or finance kind) is
  `ALREADY_ACTIVE`.
- "Crisis" column = result of `crisisAllows` (`src/core/cash-crisis.ts:251`), which now applies to
  every company (§9.1).
- Quotes never mutate; `upfrontCostCents` must equal the expense facts of `applyCommand`
  (`src/core/engine.ts:297-298`).

### 5.1 Fleet commands (owner: `fleet`)

```ts
export type FleetCommand =
  | { kind: 'assign_model_slot'; slotId: SlotId; modelId: string; reportId: string; scaleCU: number; oversightBps: number }
  | { kind: 'clear_model_slot'; slotId: SlotId }
  | { kind: 'set_slot_paused'; slotId: SlotId; paused: boolean }
  | { kind: 'configure_model_slot'; slotId: SlotId; scaleCU: number; oversightBps: number }
  | { kind: 'set_slot_automation'; slotId: SlotId; automationId: AutomationId; enabled: boolean; targetResearchId?: string; maxFeeCents?: number }
  | { kind: 'respond_to_incident'; incidentId: string; response: 'investigate' | 'compensate' };
```

| Command | Validation (reject code) | Quote | Apply | Crisis |
|---|---|---|---|---|
| `assign_model_slot` | slot exists (`INVALID_COMMAND`); company not bankrupt (`BANKRUPT`); every `requires.research` completed **and available** (`project.availableWeek <= week`, same rule as `runtimeGuardrailResearchReady`, `src/modules/runtime-guardrails.ts:29`) and the `installStep` rollout `active` (`systemApplied`, `src/modules/applied-research.ts:105`) (`NOT_READY`); model exists and `companyId` matches (`INVALID_COMMAND`); **eligibility** §5.2 (`NOT_READY`); `scaleCU` in `[minCU, maxCU]` and a multiple of `stepCU`; `oversightBps` ∈ `REVIEW_RULES.oversightChoicesBps` (`INVALID_ALLOCATION`); if an assignment exists with the same `modelId` and `reportId` → `NO_IMPROVEMENT` | upfront 0, weekly 0. Summary from `slotForecast()` (§7.12): fit, output, demand now, CU, MU, oversight points, risk per year, automations it qualifies for. When replacing: "Replaces X (fit A) with Y (fit B)" | Create or replace `fleet.assignments[id]`. On replace: keep `automation` entries, `previous = {old model, old report, untilWeek: week}`, reset `firstOutputWeek` to null, archive the old model's totals (§3.4). Message | no |
| `clear_model_slot` | assignment exists for this company | weekly 0; summary "frees X CU and Y MU from next week" | Archive row; delete assignment and its receipt | yes |
| `set_slot_paused` | assignment exists; `paused` differs from current status | 0 | `status` | `paused: true` only (existing `_paused` rule, `src/core/cash-crisis.ts:266`) |
| `configure_model_slot` | assignment exists; scale/oversight as above; at least one value changes | 0; summary shows new CU/oversight/risk | update `scaleCU`, `oversightBps` | only if `scaleCU <= current` (mirrors `set_cloud_capacity`, `:257`) |
| `set_slot_automation` | assignment exists; `automationId` in slot's `automates`; enabling: receipt `planningBps >= minPlanningBps` from last week, or forecast if no receipt (`NOT_READY`, message names the threshold); `auto-queue-research` needs `targetResearchId` in `content.research`, not completed by the company; `maxFeeCents` 0..10,000,000,000 and required where listed in `params` | 0 | set or delete `automation[automationId]` (`sinceWeek = week`) | `enabled: false` only |
| `respond_to_incident` | incident exists, belongs to the company, `status === 'open'`, `week <= respondByWeek` (`NOT_READY`) | investigate: upfront 0; summary "1 ML staff-week (20 points) over at least 2 weeks; writes N behaviour cases" plus the trust line. compensate: upfront = `mulDiv(responseCostCents, 20000, 10000)`. Trust line (§7.8a): prompt "costs X trust points instead of Y, and this week's trust gain is kept"; late "restores Z" | investigate: `status='investigating'`, `investigation={commandId, startedWeek, requiredStaff: U, completedStaff: 0}`. compensate: `status='compensated'`, `resolvedWeek=week`, `trustRecoveredBps = mulDiv(trustLossBps, 5000, 10000)` when late, 0 when prompt (prompt sets `trustCharge`, §7.8a), expense fact `compensation:${command.id}` category `operating` | `investigate` only |

### 5.2 Slot eligibility (one function, used by validation, UI and rivals)

`slotEligibility(state, companyId, slotId, modelId, reportId): string | null` returns a reason or
null. A version is eligible when all hold:
1. `models.versions[modelId]` exists and belongs to `companyId`.
2. `reportId` names a report in `models.reports` with `modelId` equal, same company, `heldOut`, and
   `isCapabilitySuite(report.suiteId)` (`src/modules/evaluation-classification.ts:2`). This is the
   "exact evaluated version" rule; a runtime variant needs its own report (existing rule,
   `src/modules/applied-research.ts:40`).
3. For each suite in `slot.requires.suites`: some held-out report of that suite exists for this exact
   `modelId` (e.g. `behavior-cases-1`).
4. Reserved for 1.3/1.4: not an unreviewed self-improved candidate (always passes in 1.1).
5. Not corrupted beyond the critical threshold (always passes in 1.1; `slotCorruptionBps` = 0).

Missing advanced or behaviour evidence does **not** block assignment unless the slot lists the suite;
it lowers fit through the unproven-dimension rule (§7.1).

### 5.3 Finance commands (owner: `company`)

```ts
export type FinanceCommand =
  | { kind: 'take_term_loan'; amountCents: number; termWeeks: 52 | 104 }
  | { kind: 'repay_term_loan' }
  | { kind: 'raise_equity_round'; roundId: EquityRoundId }
  | { kind: 'pay_dividend'; amountCents: number };
```

| Command | Validation | Quote | Apply | Crisis |
|---|---|---|---|---|
| `take_emergency_loan` (exists) | unchanged except: allowed for rivals (delete the player-only line, `src/core/cash-crisis.ts:285`); refused within 8 weeks after a dividend (`DIVIDEND_RULES.emergencyLoanCooldownWeeks`) | unchanged | also stores `totalRepayableCents = terms.totalRepaidCents` | yes |
| `take_term_loan` | no term loan and no emergency loan outstanding (`ALREADY_ACTIVE`); term in `TERM_LOAN_OPTIONS`; `amountCents` ≥ 500,000, multiple of 10,000, ≤ `termLoanQuote().limitCents`; `weeklyPaymentCents ≤ 85%` of margin; `cashCents ≥ 0` (`NOT_READY` with the quote's reason) | upfront 0; weekly = payment; summary: APR and each adjustment with its cause, payment, total interest, covenant text | receipt fact `term-loan:${command.id}` (`financing`); `finance.termLoan = {...}` | no |
| `repay_term_loan` | term loan exists | upfront = `balanceCents`; weekly = −payment | expense fact `term-loan-repay:${command.id}` (`financing`); move to `closedLoans` with `early: true` | no |
| `raise_equity_round` | round id known; not yet raised; all earlier rounds raised (order); gates §7.10 (`NOT_READY`, first failing gate named) | upfront 0; summary: amount, stake, valuation multiplier with its two inputs, founder ownership after | receipt fact `equity:${command.id}` (`financing`); push `EquityRoundRecord`; `founderOwnershipBps = mulDiv(founder, 10000 - stake, 10000)` | **yes**, at the distressed multiplier (`EQUITY_RULES.distressedPenaltyBps`) |
| `pay_dividend` | no loan outstanding (covenant); `amountCents ≥ 10,000` and ≤ `dividendCapacity()` (`INSUFFICIENT_FUNDS`) | upfront = amount | expense fact `dividend:${command.id}` (`financing`); `founderCents = mulDiv(amount, founderOwnershipBps, 10000)`; proceeds totals; push record | no |

### 5.4 Lab command

`{ kind: 'package_operational_logs'; source: LogSource }` (owner `lab`).
Validation: bucket exists for the company with `units >= 100` (`NOT_READY`); fewer than 32
packets with `catalogId === 'operational-logs'` for the company (`CAPACITY_EXCEEDED`).
Quote: upfront 0; summary "N units of <domain> logs at quality Q; prepare before training".
Apply: new `DataPacket` id `oplog:${command.id}`, `name` "<Company> <domain> operations logs,
week N", `companyId`, `catalogId: 'operational-logs'`, `sourceIds: ['oplog-source:' + companyId +
':' + source]`, `rawUnits = units`, `readyUnits 0`, `prepared false`, `qualityBps =
floor(qualityUnits / units)`, `coverageBps` = 8000 in the source domain and 1500 elsewhere (for
`incident-cases`: 3000 conversation, 1500 elsewhere), `behaviorUnits` = units for `incident-cases`
else 0, `broadUnits` 0, `rights { hosted: true, weights: true, feedback: false }`. Reset the bucket.
Crisis: no.

### 5.5 Removed command

`configure_research_assistant` is deleted from the union, `COMMAND_KINDS`, `command-shape.ts:181`,
`SYSTEM_APPLICATION_COMMANDS` (`src/modules/applied-research.ts:17`), `commandLabel`
(`src/ui/components.tsx:127`) and the applied-research panel (`src/ui/applied-research-panel.tsx:75`).

### 5.6 Crisis allow-list changes (`src/core/cash-crisis.ts:251`)

Add explicit cases: `clear_model_slot` → true; `configure_model_slot` → `scaleCU <= current`;
`set_slot_automation` → `enabled === false`; `respond_to_incident` → `response === 'investigate'`;
`raise_equity_round` → true; `take_term_loan`, `repay_term_loan`, `pay_dividend`,
`assign_model_slot`, `package_operational_logs` → false. `set_slot_paused` is covered by the existing
`_paused` default. `crisisAllows` already receives `companyId`, so nothing else changes for rivals.

---

## 6. Weekly handlers by engine phase

Phase order is fixed: `commit, reserve, execute, resolve, settle, market, plan`
(`src/contracts/types.ts:50`). Facts may be added through `settle` only
(`src/core/engine.ts:235`). Grants happen after all `reserve` handlers (`:249-258`).

### 6.1 commit
- Engine applies due commands (unchanged).
- **fleet.commit** (before the due commands apply): (0) charge unanswered incidents: `trustCharge === null &&
  promptUntilWeek < week` → `trustCharge = { week, bps: trustLossBps, prompt: false }` (§7.8a); (1) close overdue
  incidents: `status === 'open' && week > respondByWeek` → `closed`, `resolvedWeek = week`, recovery 0; (2) prune incidents: drop `closed`/`investigated`/
  `compensated` older than 52 weeks; then if a company still has > 64, drop its oldest non-open
  ones; (3) for bankrupt companies set every assignment `paused` (no requests next).
- company, compute, products: unchanged.

### 6.2 reserve
**fleet.reserve** emits, for each assignment with `status === 'active'`, company not bankrupt, model
present:
1. `demandUnits = slotDemand(state, assignment, week)` (§7.4). If 0: no request; receipt later says
   "No eligible work this week."
2. `unitsPerCUw = mulDiv(slot.parityUnitsPerCUw, outputBps, 10000)`.
3. `needCUw = min(scaleCU, mulDiv(mulDiv(demandUnits, U, unitsPerCUw, 'ceil'), modelWorkBps(model), 10000, 'ceil'))`
   (`modelWorkBps`, `src/modules/model-runtime.ts:7`).
4. Request:
   `{ id: 'slot:' + assignment.id, companyId, taskId: assignment.id, category: 'serving',
   workClass: 'operations', normalizedWorkCUw: needCUw, memoryMU: model.residentMU,
   ...modelExecutionHints(model, 'inference'), priority: slot.priority, poolId: 'auto',
   staffDemand: [{ role: slot.oversightRole, staffWeeks: oversightStaff }],
   supervision: { role: slot.oversightRole, workPerStaffWeek } }` where
   `reviewPerCUw = mulDiv(REVIEW_RULES.baseReviewPerCUw, reviewFactorBps(safety), 10000)`,
   `perCUwAtShare = max(1, mulDiv(reviewPerCUw, oversightBps, 10000, 'ceil'))`,
   `oversightStaff = mulDiv(needCUw, perCUwAtShare, U, 'ceil')`,
   `workPerStaffWeek = mulDiv(U, U, perCUwAtShare)`. The supervision field makes the existing
   allocator cap compute by the oversight actually granted (`src/core/resources.ts:144-149`,
   `src/modules/compute.ts:207-210`).
5. For each incident with `status === 'investigating'`: `{ id: 'incident-investigation:' + id,
   companyId, taskId: id, category: 'development', normalizedWorkCUw: 0, memoryMU: 0, priority: 25,
   poolId: 'auto', staffDemand: [{ role: 'ml', staffWeeks: min(U / 2, required - completed) }] }`
   (the zero-compute staff pattern used for deployment work, `src/modules/products.ts:304`; the
   allocator returns an empty compute grant for it, `src/modules/compute.ts:63`).

**research.reserve / applied-research**: delete `researchAssistantRequests` from `requests()`
(`src/modules/research.ts:104`).

### 6.3 execute
**fleet.execute** for each assignment (requested or not) writes a fresh `SlotReceipt`:
- `executedCUw = grant?.hardwareEffectiveCUw ?? 0`, `physicalCUw`, `memoryMU`, `oversightStaff`
  from the grants (`ctx.resources`).
- `rawUnits = mulDiv(mulDiv(executedCUw, 10000, modelWorkBps(model)), unitsPerCUw, U)`;
  `outputUnits = min(demandUnits, rawUnits)`.
- `riskMicro` (§7.6). For `riskOutcome === 'fault'`: `fault = executedCUw > 0 &&
  floor(draw('slot-fault:' + assignment.id + ':' + week) * 1e6) < riskMicro` (risk capped at 1e6). A
  fault sets `outputUnits = 0`, `effects = []`, bottleneck "Review caught a fault; this week's
  output was discarded."
- `effects` (§7.5) allocated deterministically (targets sorted by id).
- `logUnits`: `numerator = executedCUw * slot.logs.unitsPerCUw + logCarry`;
  `logUnits = floor(numerator / U)` and `logCarry = numerator % U` (use `accumulateFraction`,
  `src/core/math.ts:21`); `logUnits = 0` on a fault (carry kept). `logQualityBps` (§7.7).
- Update assignment `totals`, `firstOutputWeek`.
- Investigations: add granted ML staff to `investigation.completedStaff` (bounded by required).
- Bottleneck text precedence: "Paused" > "No eligible work" > the compute grant reason from
  `fleet.lastGrants` (`src/modules/compute.ts:249`) > "Oversight points limited this week" (when
  staff granted < demanded) > ''.

**compute.execute**: sum operations grants into `lastOperationsWork` (§3.2). Skip cloud rent and
owned fixed cost facts for bankrupt companies (new; today the player cannot advance after
bankruptcy, so this never mattered, but a bankrupt rival would otherwise accrue arrears forever).

**company.execute** (facts are emitted in `execute`, like the emergency loan,
`src/modules/company.ts:280-285`): for each non-bankrupt company with `finance.termLoan` and
`takenWeek < week`: `interest = mulDiv(balance, aprBps, 520000, 'ceil')`;
`principal = elapsed + 1 >= termWeeks ? balance : min(balance, max(0, payment - interest))`
(computed as `payment > interest ? payment - interest : 0`); facts `companyId:term-loan-interest:week`
and `companyId:term-loan-principal:week`, both `financing`. Skip overhead, payroll and loan facts for
bankrupt companies.

**research.execute**: no assistant code (delete `applyResearchAssistance`, `:123`).

### 6.4 resolve
Order inside the phase follows module order: fleet → lab → research → products → agents.

**fleet.resolve**
1. Complete investigations whose `completedStaff >= requiredStaff`: `status = 'investigated'`,
   `resolvedWeek = week`, `trustRecoveredBps = mulDiv(trustLossBps, 3000, 10000)`,
   `caseUnits = INCIDENT_TYPES[type].caseUnits`.
2. Draw incidents for every company eligible for public exposure (§7.8): one draw per (company,
   type, week) plus one source draw per incident. Create `IncidentRecord`s with
   `responseCostCents`, `trustLossBps` copied from content, `status 'open'`,
   `respondByWeek = week + 4`. Increment the source assignment's `totals.incidents` when the source
   is a slot.
3. Messages: player incidents as `market` journal lines; rival incidents with `public: true`.

**lab.resolve** (first thing, before the preparation-job completion loop at `src/modules/lab.ts:207`):
- Apply `data-staff` effects from this week's receipts: for each effect, the job must exist, belong to
  the receipt's company, be `running`, and `staffWeeks <= requiredStaff - completedStaff`; add to
  `completedStaff` and to `job.lastProgress`.
- Accumulate logs: for each receipt of this week with `logUnits > 0`,
  `bucket.units += logUnits`, `bucket.qualityUnits += logUnits * logQualityBps`,
  `bucket.lastWeek = week`. Cap `units` at 50,000 per bucket (drop the excess; message once).
- Accumulate cases: for each incident with `status === 'investigated' && resolvedWeek === week`,
  add `caseUnits` to `incident-cases` at quality 8500.

**research.resolve** (before the completion loop at `src/modules/research.ts:192`): apply
`research-staff` effects the same way to `project.completedStaff` and `project.assistanceStaff`.

### 6.5 settle (company owner last)
**fleet.settle**: one expense fact per company per week with new incidents:
`{ id: companyId + ':incident-response:' + week, sourceId: 'public-incidents', category:
'operating', amountCents: Σ responseCostCents, label: 'Incident response (N)', kind: 'expense' }`.

**company.settle** (after posting facts, before the crisis block at `src/modules/company.ts:327`):
1. Term loan: read this week's two facts; `balance -= principal`, `interestPaid += interest`,
   `elapsed += 1`; close when balance reaches 0 (`closedLoans`, `early: false`).
2. Covenant: `trust = markets.companyTrustBps[id] ?? 5000` (last week's market phase);
   `covenantStrikes = trust < 3500 ? strikes + 1 : 0`; at `strikes >= 4 && !steppedUp`: `aprBps +=
   400` (cap 3000), re-amortise the remaining balance over the remaining weeks (§7.9),
   `steppedUp = true`, message.
3. Revenue window: push `{ week, recurringCents: getRecentRecurringRevenueCents(state, id),
   incidentCostCents: this week's incident-response fact or 0 }`, keep 8.
4. Crisis block runs for **every** company (§9.1).
5. `periodicNamespaces` (`src/modules/company.ts:28-36`) gains `incident-response`,
   `term-loan-interest`, `term-loan-principal`, so these week-suffixed ids expire from `postedFacts`.

### 6.6 market
**markets.market** (`src/modules/markets.ts:130`):
1. Churn: in the non-business branch (`:193-195`) compute
   `supportRelief = mulDiv(baseChurn, reliefBps, 10000)` from this week's `support-coverage` effect
   for `p.id`, and `lowTrust = min(240, mulDiv(max(0, 4000 - trust), 6, 100))` (trust at the start
   of the market phase, before step 2); churn becomes
   `max(0, min(2500, baseChurn - sessionRelief - workloadRelief - supportRelief + existing terms +
   lowTrust))`. (`lowTrust` for business renewals: subtract it from `renewalRate`.)
2. Trust (`:217-218`): for each company, `incidentLoss = min(1500, Σ trustCharge.bps of incidents with
   trustCharge.week === ctx.week)`, `recovery = Σ trustRecoveredBps of incidents with resolvedWeek === ctx.week`;
   `gain = (some incident charged this week has trustCharge.prompt === false) ? 0 : existing pacing gain`
   (a prompt response keeps the gain, §7.8a); `loss = existing poor-week loss + incidentLoss`; `trust = clamp(trust + gain + recovery - loss)`. Companies with no offers still
   get incident and recovery terms (today only observed companies are updated).
3. `lastExplanation` adds "N incidents cost X trust" when non-zero.

### 6.7 plan
**markets.plan → planRivals**: crisis branch and new steps (§9).

### 6.8 Post-phase hooks (engine, `src/core/engine.ts:312`)
After `advanceDevelopmentPlans`: `advanceSlotAutomation(next, content, admit, announce)` (§7.11),
where `admit = command => assessCommand(next, command, content, modules)` exactly as development
plans do. Then validation.

---

## 7. Formulas

All functions below are pure and live in `src/modules/slot-math.ts` (slots), `src/modules/incidents.ts`
(incidents) and `src/core/finance.ts` (finance), so the fleet module, owners, previews, the rival
planner and the UI compute identical numbers. `clamp(x) = max(0, min(10000, x))`.

### 7.1 Dimensions

For model `m` and company `c` (the model's owner):

| Dimension | Value | Proven when the exact version has |
|---|---|---|
| conversation, documents, coding, tools | `m.capabilityBps[d]` | a capability report (always, gate §5.2) |
| reasoning, longContext, multimodal | `advancedScores(m)[d]` (`src/modules/advanced-skills.ts:10`) | an `advanced-capabilities-1` report |
| reliability | `m.reliabilityBps` | a capability report |
| calibration | `clamp(10000 - 5 × (m.behavior ?? BASE_BEHAVIOR).confidentErrorBps)` | a `behavior-cases-1` report |
| helpfulness | `clamp(10000 - 5 × (m.behavior ?? BASE_BEHAVIOR).falseRefusalBps)` | a `behavior-cases-1` report |
| policy | `clamp(10000 - 5 × (m.policy?.currentUnsafeComplianceBps ?? 1200))` | a `policy-boundaries-1` report |

`BASE_BEHAVIOR = { confidentErrorBps: 1000, falseRefusalBps: 700 }` (`src/modules/lab-planner.ts:35`).
Unproven rule: `value = min(value, DIMENSION_RULES[d].unprovenCapBps)` (0 for advanced skills, 5000
calibration, 6500 helpfulness, 4000 policy). Fit and safety read only these evidence-adjusted values.

Derived:
- `safetyBps = floor((4 × policy + 3 × calibration + 3 × reliability) / 10)`.
- `planningBps = floor((tools + reasoning + plannerEfficiency) / 3)`,
  `plannerEfficiency = clamp((10000 - (m.planner?.currentRepeatBps ?? 10000)) × 5)`.

### 7.2 Fit
`fitBps = max(0, floor(Σ_d weights[d] × value_d / 100) - slotCorruptionBps(state, m.id))`, where
`slotCorruptionBps` returns 0 in 1.1 (1.4 replaces it).

### 7.3 Output curve
Piecewise linear over `OUTPUT_CURVE` = (0, 2500), (4000, 10000), (7000, 15000), (10000, 20000):
for `x0 <= fit <= x1`, `outputBps = y0 + floor((fit - x0) × (y1 - y0) / (x1 - x0))`.
Parity (outputBps 10000) is fit 4000; a fit-20 model needs 1.6× the compute of a parity model for the
same work, a fit-100 model half.

### 7.4 Demand (units the system can use this week; computed in `reserve` from start-of-week state)

| Slot | `demandUnits` |
|---|---|
| research-assistant | `min(Σ over the company's running research projects with role 'research' and researchId ≠ 'R15' of (requiredStaff − completedStaff), mulDiv(readyResearchCapacity, 2000, 10000))` where `readyResearchCapacity = getWeeklyStaffSupply(state, c, week).capacity.research` (`src/modules/workforce.ts`) |
| data-curator | `min(Σ over running preparation jobs (all kinds) of (requiredStaff − completedStaff), mulDiv(readyDataCapacity, 2500, 10000))` |
| support-agent | Σ paid accounts in cohorts with `activeWeek <= week` of the company's active `basic-chat` and `developer-api` offers |
| service-monitor | Σ `lastUsage[p].exchanges` of the company's offers with `lastUsage[p].week === week − 1` |

In `execute` the research and data effects are further capped per target by
`mulDiv(ordinaryGrant, demandCapBps, 10000)` where `ordinaryGrant` is that project's/job's own staff
grant this week (existing research rule, `src/modules/applied-research.ts:205`). Output that cannot
be placed is wasted and the receipt says so.

### 7.5 Effects
- **research-staff / data-staff**: iterate targets by id; `units = min(remainingOutput,
  mulDiv(ordinaryGrant, cap, 10000), required − completed − ordinaryGrant)`.
- **support-coverage**: `coveredTotal = outputUnits`; per product (id order) `covered =
  min(accounts_p, remaining)`; `coverageBps = mulDiv(covered, 10000, accounts_p)`;
  `reliefBps = mulDiv(2000, coverageBps, 10000)`.
- **monitor-coverage**: per product (id order) monitored exchanges = `min(exchanges_p, remaining)`;
  `coverageBps` likewise; `strengthBps = min(7000, mulDiv(outputBps, 3500, 10000))`;
  `reductionBps = mulDiv(coverageBps, strengthBps, 10000)`.

### 7.6 Oversight and risk
- `reviewFactorBps = min(85000, 10000 + max(0, 7000 − safety) × 25)`.
- `reviewPerCUw = mulDiv(U / 10, reviewFactorBps, 10000)` staff-weeks per CUw at 100% oversight.
- Oversight multiplier on risk: `oversightRiskBps = 10000 − mulDiv(8000, oversightBps, 10000)`
  (25% → 8000, 50% → 6000, 75% → 4000, 100% → 2000).
- Fault slots: `riskBps = mulDiv(mulDiv(10000 − safety, sensitivityBps, 10000), oversightRiskBps, 10000)`;
  `riskMicro = min(1e6, mulDiv(mulDiv(executedCUw, riskBps, 10000), faultsPerCUwAtFullRiskMicro, U))`.
- Incident slot (support-agent): exposure `exchanges = coveredAccounts × 20`; per-type expected
  incidents as §7.8 with the slot model's behaviour, `sensitivityBps = 8000` (slot) and the
  `oversightRiskBps` multiplier; `riskMicro` on the receipt = the sum over types (display only; the
  draw happens in §7.8 with all other sources).

### 7.7 Logs
`logUnits` per §6.3; `logQualityBps = min(9000, 4000 + floor(fitBps / 2))`.

### 7.8 Incidents

**When exposure is on.** For company `c` in week `w`: `c` is not bankrupt and some
`finance.revenueWindow` row has `recurringCents > 0` and `row.week <= w − 4`. This gives every company
(player and rivals alike, since rivals start with an empty window) a four-week grace after its first
recurring revenue, needs no new field, and switches off for a company with no recurring revenue for
eight weeks (it has no paying customers to harm).

Sources for company `c` this week:
- every offer `p` of `c` with `lastUsage[p].week === week` and `exchanges > 0`, model =
  `productDemand(...).model` (the served primary; routing secondaries are attributed to the primary
  in 1.1);
- every support-agent assignment of `c` with `coveredAccounts > 0` this week.

Per source and type, value read (bps):

| Type | Product source | Support-agent source |
|---|---|---|
| unsafe-answer | `usage.guardrail?.guardedUnsafeComplianceBps ?? model.policy?.currentUnsafeComplianceBps ?? 1200` | `model.policy?.currentUnsafeComplianceBps ?? 1200` |
| confident-error | `usage.behavior?.confidentErrorBps ?? model behaviour` | model behaviour |
| over-refusal | `usage.behavior?.falseRefusalBps ?? model behaviour` | model behaviour |
| service-failure | `max(0, 9000 − model.reliabilityBps)` | same |

`ip10m = floor(max(0, value − thresholdBps) × numerator / denominator)` (content/incidents.ts).

`λµ(source,type) = mulDiv(mulDiv(mulDiv(exchanges, ip10m, 10), sensitivityBps, 10000), 10000 − reductionBps, 10000)`
then × `oversightRiskBps / 10000` for slot sources. `sensitivityBps` = `PRODUCT_SENSITIVITY_BPS[kind]`
for products, 8000 for the support agent. `reductionBps` = this week's `monitor-coverage` effect for
that product (0 for slot sources). The `/10` turns "per 10M exchanges" into millionths
(`exchanges × ip10m × 1e6 / 1e7`).
Service-failure adds per product with paid accounts:
`mulDiv(max(0, 9500 − fulfillmentBps), 200, 1) × (10000 − reductionBps) / 10000`.

Per company and type: `Λµ = Σ λµ`. `count = min(3, floor(Λµ / 1e6) + (floor(draw('incident:' + c +
':' + type + ':' + week) × 1e6) < Λµ mod 1e6 ? 1 : 0))`. For each of the `count` incidents `n`, pick
the source with `floor(draw('incident-source:' + c + ':' + type + ':' + week + ':' + n) × Λµ)`
falling in the source's cumulative λµ range (sources ordered by id).

**Worked example (player, Basic Chat, no monitor).** 1,000 paid accounts, `exchanges` 100,000 this
week, model behaviour `{ confidentErrorBps: 1000, falseRefusalBps: 700 }`, no policy training (1200),
no guardrail, reliability 8800, fulfilment 9900.
- ip10m: unsafe `floor(1000 × 5 / 1000) = 5`; confident `floor(700 × 6 / 700) = 6`; refusal
  `floor(200 × 4 / 200) = 4`; service `floor(200 × 5 / 1000) = 1`.
- λµ: unsafe `100000 × 5 / 10 = 50,000` (5%); confident 60,000; refusal 40,000; service 10,000 + 0
  (fulfilment above 9500). Total 0.16 expected incidents a week, about 8 a year.
- Draw for confident-error = 0.031 → `31,000 < 60,000` → one incident: response cost 18,000 cents,
  trust loss 50.
- With a service monitor at fit 7085 covering all traffic: `outputBps 15141`,
  `strength = min(7000, 15141 × 3500 / 10000) = 5299`; every λµ is multiplied by 0.4701 → total
  75,216 (about 4 a year). With a calibration-trained model (confidentErrorBps 500): confident
  ip10m `floor(200 × 6 / 700) = 1` → 10,000.

### 7.8a Prompt responses (owner decision 2026-12-08)

Incidents are intended, but they must not stretch the campaign: a well-handled incident costs less and
does not stop the week's trust gain; an ignored one keeps the full cost and the lost gain.

- A new incident is not charged in its own week: `promptUntilWeek = week + INCIDENT_RULES.promptResponseWeeks`
  (2) and `trustCharge = null`. Responses take effect at the next weekly boundary, so a response chosen at the
  stop where the incident appears (taking effect in `week + 1`) is prompt, and one more decision point is spare.
- A response that takes effect in a week `≤ promptUntilWeek` while `trustCharge === null` is **prompt**: it sets
  `trustCharge = { week, bps: mulDiv(trustLossBps, promptTrustShareBps, 10000), prompt: true }`
  (compensate 3000 = 30%, investigate 3500 = 35%, `INCIDENT_RESPONSES`), and its `trustRecoveredBps` stays 0
  (the saving replaces the late recovery). Investigation still writes back its behaviour cases.
- Otherwise fleet's commit charges the incident in full the week after the window, before that week's commands
  apply: `trustCharge = { week, bps: trustLossBps, prompt: false }`; markets stops that week's gain. A **late**
  response (until `respondByWeek`) restores `recoveryShareBps` as before (compensate 50% when paid, investigate
  30% when finished). Ignored, the incident closes after `respondByWeek` with nothing restored.
- The charge is deferred rather than refunded: nothing is charged and then taken back, and deferring cannot be
  gamed, because the response is a committed command (compensation is paid, the investigation takes its ML
  points) and an unanswered incident is charged the same full amount a week or two later.
- Rivals answer through the same `respond_to_incident` command and prefer an incident whose prompt window is
  still open; the monitor's auto-investigate automation does the same. Support and monitoring keep reducing
  how often incidents happen.
- Saves: incidents saved before this rule were charged in their own week; the alpha.16 backfill
  (`migrations-alpha16-incidents.ts`) records `trustCharge = { week, bps: trustLossBps, prompt: false }` and
  `promptUntilWeek = week`, so they keep the old rule and any response to them is late.

Measured on the scripted natural-business campaign (same seed; `playNaturalBusiness`, week the ending is
earned, "both" = platform and specialist endings):

| Response to every incident | Platform ending | Both endings |
|---|---|---|
| Before incidents (release 1.0) | 180 | 219 |
| Old rule, compensated at once | 251 | 255 |
| Old rule, investigated at once | 328 | 405 |
| Old rule, ignored | 431 | not within 658 |
| Prompt rule, compensated promptly | 200 | 221 |
| Prompt rule, investigated promptly | 204 | 219 |
| Prompt rule, ignored | 401 | 488 |

**Trust per week (markets.market).** Example (old rule, or an incident charged after its window): trust 5600, a good calibrated week (+25 pacing) with one
confident-error (50) and one unsafe-answer (120) incident: loss 170, gain 0 → 5430. Next week the
player's investigation of the unsafe incident completes: recovery `mulDiv(120, 3000, 10000) = 36`;
with a good calibrated week: 5430 + 25 + 36 = 5491.
**Low-trust churn.** Trust 3000: `min(240, mulDiv(1000, 6, 100)) = 60` bps added to a 100-bps base
churn (regular consumers, `src/content/wave2-market.ts:6`).
**Support relief.** Full coverage: `reliefBps 2000` → base 100 bps becomes 80 bps.

### 7.9 Term loans

Inputs (all from stored records):
- `avgRecurringCents` = mean of `finance.revenueWindow[].recurringCents` (0 if empty), floor.
- `avgIncidentCents` = mean of `revenueWindow[].incidentCostCents`.
- `base = getWeeklyBaseCost(state, content, c)` (`src/core/selectors.ts:15`; includes debt service
  after §9.4).
- `marginCents = max(0, avgRecurringCents − base − avgIncidentCents)`.
- `limitCents = floor(min(10,000,000,000, 26 × avgRecurringCents, mulDiv(52 × marginCents, 7000, 10000)) / 10,000) × 10,000`.
- `aprBps = clamp(baseApr(term) + (trust < 4000 ? 300 : 0) − (trust >= 7000 ? 100 : 0) +
  (unsafe-answer incident in the last 8 weeks ? 200 : 0), 500, 3000)`.
- Payment (exact annuity in integers, BigInt): `A = 520000 + apr`, `B = 520000`,
  `payment = ceil(P × apr × A^n / (B × (A^n − B^n)))`.
- Valid iff limit ≥ 500,000, `P` in range, no loan outstanding, `cashCents ≥ 0`, and
  `payment ≤ mulDiv(marginCents, 8500, 10000)`.
- Weekly: `interest = ceil(balance × apr / 520000)`; principal as §6.3; last week pays the balance.
- Step-up re-amortisation: `payment = annuity(balance, apr + 400, termWeeks − elapsedWeeks)`.

**Worked example.** Revenue window mean 1,200,000 cents/week; base cost 700,000; incident mean
20,000 → margin 480,000. Limit `min(1e10, 31,200,000, 17,472,000)` → 17,470,000. Player asks
2,000,000 for 52 weeks at trust 5,600 with no unsafe incidents → APR 900. Payment
`ceil(2,000,000 × 900 × 520900^52 / (520000 × (520900^52 − 520000^52))) = 40,252` (≤ 85% of margin
= 408,000 ✓). Week 1: interest `ceil(2,000,000 × 900 / 520000) = 3,462`, principal 36,790, balance
1,963,210. Week 52: interest 70, principal 40,184, balance 0. Total interest 93,106. Same principal
for 104 weeks at 1200: payment 21,653.

### 7.10 Equity rounds and dividends

- `paidAccounts` = Σ cohort counts of the company with `activeWeek <= week` (all segments).
- `weeklyRecurring = getRecentRecurringRevenueCents(state, c)`.
- **Evidence gate.** A *published* model: `status === 'released'`, holds a capability report, and an
  offer of the company has served it (`deployments[offer.deploymentId].modelId === m.id`) with paid
  accounts in each of the last 4 settled weeks (read `products.invoices`, which keep 100 rows,
  `src/modules/products.ts:381`; unverified whether 100 always covers 4 weeks for every company — if
  not, store `servingSinceWeek` on the deployment instead). `evidence: 'advanced'` additionally needs
  an `advanced-capabilities-1` report on that model.
- `bestScore` = max over published models of `floor(Σ four capability domains / 4)`.
- `multiplier = clamp(10000 + (bestScore − 6000) × 6/10 + (trust − 5000) × 4/10 − (inCrisis ?
  2000 : 0), 7000, 13000)` (apply the signed terms as separate add/subtract steps).
- `stakeBps = ceil(baseStakeBps × 10000 / multiplier)`;
  `founderAfter = floor(founder × (10000 − stake) / 10000)`.
- Gates: previous rounds raised; `paidAccounts >= min`; `weeklyRecurring >= min`; research completed;
  evidence; `trust >= minTrustBps`.

**Worked example (seed).** Published model capabilities 7200/6000/4500/6500 → bestScore 6050;
trust 5600 → multiplier `10000 + 30 + 240 = 10270`; stake `ceil(1500 × 10000 / 10270) = 1461`;
founder 10000 → 8539; cash +12,500,000. In a crisis: multiplier 8270 → stake 1814.

**Dividend capacity.** `cash − reservedCash − 4 × (getKnownWeeklyBaseCost(...) + avgIncidentCents)`,
floored at 0. Example: cash 30,000,000, nothing reserved, known weekly 900,000, incident mean 20,000
→ 26,320,000. Founder share at 8539 of a 1,000,000 dividend: 853,900.

### 7.11 Automation (post-phase hook)

For each company (player and rivals), not bankrupt, and each active assignment whose receipt this
week has `executedCUw > 0` and `!fault`, and each enabled `automationId`:
1. If `planningBps < minPlanningBps` (receipt): delete the setting, log `blocked` ("Model X no
   longer qualifies: planning 45 < 50"). (A replaced model is the usual cause.)
2. If the company is in a crisis and `!allowedInCrisis`: log `waited`.
3. Find the candidate command (deterministic, first by id):
   - `auto-queue-research`: no running research project of the company and none queued; the
     target not complete; the first available prerequisite on the target's chain (or the target)
     by fee ascending, id ascending, with `fee <= maxFeeCents`.
   - `auto-prepare-data`: a packet of the company with `!prepared`, no running or queued
     preparation job for it, `content.preparation.feeCents <= maxFeeCents`.
   - `auto-renew-business`: an active commercial contract of the company with `!autoRenew` and
     `lastUsage.serviceBps >= 9500`.
   - `auto-promote-canary`: a canary of the company whose `automaticCanaryDecision(...).status ===
     'qualified'` (`src/modules/release-canary.ts:172`) and whose release is not already queued for
     promotion → `promote_prepared_release { releaseId: canary.releaseId }`.
   - `auto-investigate-incidents`: the oldest `open` incident of the company.
4. Act with chance `actBps = clamp(5000 + (planning − minPlanning) × 2, 5000, 10000)`:
   `floor(drawOnce(seed, 'automation:' + assignmentId + ':' + automationId + ':' + week) × 10000) < actBps`;
   otherwise log `waited` ("Planning 52: the model will look again next week").
5. Cash guard: `cash − reservedCash − quote.upfront ≥ 4 × getKnownWeeklyBaseCost`; else `blocked`.
6. Queue `{ id: 'automation-' + nextId, companyId, issuedForWeek: week + 1, payload }` if
   `admit(command)` accepts it and the queue has < 128 entries; set `reservedCents`; log `queued`.
At most one command per assignment per week. Automated commands are ordinary: they show in the
queue, can be withdrawn (`withdrawQueuedCommand`, `src/core/engine.ts:351`, needs no change), and
get receipts.

**Example.** Data curator model with tools 6500, reasoning 5500 (advanced report) and a trained
planner (repeat 8000): planning `floor((6500 + 5500 + 10000) / 3) = 7333`; `auto-prepare-data`
(min 4000) acts every week it has a candidate. Without the planner trait: planning 4000 →
50% chance a week.

### 7.12 Forecast and worked slot examples

`slotForecast(state, companyId, slotId, modelId, reportId, scaleCU, oversightBps)` runs §7.1–§7.7
against the current state with §7.4 demand, assumes the request is granted in full, and returns
`{ fitBps, outputBps, safetyBps, planningBps, demandUnits, needCUw, memoryMU, oversightStaff,
outputUnits, riskMicro, logUnits, qualifiedAutomations }`. Quotes, the slot card, Fleet and the rival
planner use it; the weekly receipt is the measured counterpart.


**Research assistant.** Model: coding 7000, tools 6500, documents 6000, reasoning 5500 (advanced
report), reliability 9000, base behaviour, no policy report.
- Dimensions: calibration 5000 (base), policy `min(4000, 4000) = 4000`; safety
  `(16000 + 15000 + 27000) / 10 = 5800`.
- Fit `(30×7000 + 30×5500 + 25×6500 + 15×6000) / 100 = 6275`; output `10000 + 2275 × 5000 / 3000 =
  13791`; units per CUw `mulDiv(0.8U, 13791, 10000) = 1.10328U`.
- Ordinary research grant 3U this week → cap 0.6U (12 points); `needCUw = ceil(0.6U × U / 1.10328U)`
  = 0.5438U (scale 1U not binding).
- Review factor `10000 + 1200 × 25 = 40000` → 0.4 staff-weeks per CUw at 100%; at 50% oversight
  `oversightStaff = 0.1088U` (2.2 ML points).
- Risk `mulDiv(4200, 3000, 10000) = 1260` × 0.6 = 756 bps; `riskMicro = 0.5438 × 0.0756 × 2e6 ≈
  82,227` → about one fault in 12 weeks.
- Logs `0.5438 × 40 = 21` units a week (quality `4000 + 3137 = 7137`).
- Same model without the advanced report: reasoning counts 0 → fit 4625 → output 11041.

**Support agent.** Model: conversation 7200, documents 6000, coding 4500, tools 6500, reliability
9100, behaviour `{600, 600}` (behaviour report), policy unsafe 800 (policy report).
- calibration 7000, helpfulness 7000, policy 6000; safety `(24000 + 21000 + 27300)/10 = 7230`.
- Fit `(40×7200 + 20×7000 + 15×7000 + 15×9100 + 10×6000)/100 = 7295`; output 15491; 1,549 accounts per
  CUw.
- 1,200 accounts → `needCUw = 0.7747U`; review factor 10000 → 0.1 staff-week per CUw; 50% oversight
  → 0.0387 staff-weeks (0.8 commercial points).
- Exposure 24,000 support exchanges; confident ip10m `floor(300 × 6/700) = 2`, unsafe `floor(600 ×
  5/1000) = 3`, refusal `floor(100 × 4/200) = 2`, service `floor(0) = 0` → λµ `(2+3+2) × 2400 × 0.8 ×
  0.6 = 8,064` (≈ 0.4 a year). Churn relief 20% on all 1,200 accounts.

**Service monitor.** Model: reliability 9200, tools 7000, documents 5000, reasoning 4500, behaviour
`{700, 700}` (report). Fit 7085, output 15141, 302,820 exchanges per CUw; last week's 120,000
exchanges → 0.3963 CU.

---

## 8. Model socket summary (design doc standard 8)

| System | Reads from the model | Slots | Evidence gate | Writes back to model development |
|---|---|---|---|---|
| Research | coding, reasoning, tools, documents; safety for review cost; planning for automation | research assistant | capability report; advanced report raises fit; R15 + rollout | coding logs → dataset; faster discoveries |
| Data | documents, long context, reliability, tools | data curator | capability report; R2A + deduplication rollout | documents logs → dataset; datasets prepared sooner |
| Products — support | conversation, calibration, helpfulness, reliability, policy | support agent | capability + behaviour-cases reports; R9A + action-receipts rollout | conversation logs; incident cases from its own incidents |
| Products — monitoring | reliability, calibration, tools, reasoning, documents | service monitor | capability + behaviour-cases reports; R1A | tools logs; fewer incidents → trust; automated canary promotion |
| Public trust & incidents | served behaviour per request: unsafe compliance (or guarded), confident errors, false refusals, reliability; product sensitivity | (support, monitor) | — (consequence system) | investigated incidents → `incident-cases` behaviour data (feeds calibration/behaviour recipes via `behaviorUnits`); trust → conversion, churn, loan APR, equity valuation |
| Finance | best published model's capability mean; trust; incidents | none | equity: released model with capability report serving ≥ 4 weeks; growth/industrial: advanced report; loan: positive margin | training budget (cash); covenant pressure to keep trust ≥ 35% |
| Fleet | everything above | all | — | the "Train a specialist" and "Compare candidates" entry points |

Logs and cases become a dataset only through `package_operational_logs` and then the ordinary
`prepare_data` (or the data curator's automation). This keeps one data pipeline.

---

## 9. Rivals: the same rules

### 9.1 Engine and module changes (rivals enter the crisis window)

| Today | Change |
|---|---|
| `inCashCrisis` is player-only (`src/core/cash-crisis.ts:237`) | `!!company && company.arrearsCents > 0 && !isBankrupt(company)` for any company |
| `operationsSuspended` suspends a rival with any arrears (`:246`) | `isBankrupt(company)` only |
| `emergencyLoanBlocker` refuses rivals (`:285`) | delete that line; add the dividend cooldown |
| `company.settle` skips rivals before clearing arrears and running the window (`src/modules/company.ts:336`) | delete the `continue`; crisis messages for rivals are `public: true` and name the company: "Swiftworks has unpaid bills (X). It has until Week N to recover." / "... recovered." / "... went bankrupt." |
| `assessCommand` rejects a rival with arrears outright (`src/core/engine.ts:79-83`, comment "A rival with unpaid bills still stops entirely") | no change needed once `inCashCrisis` covers rivals: the crisis allow-list path applies; update the comment |
| Validation: crisis, bankruptcy and emergency loan must be the player's (`src/core/validation.ts:97,101,106`) | drop `key !== state.playerCompanyId`; bounds per §12 |
| Planner marks a rival `withdrawn` on any arrears and never clears it (`src/modules/rivals.ts:32,194-197`) | `withdrawn = isBankrupt(company)`; in a crisis run the crisis branch (§9.2) |
| `decisionCashGuard`/`nextDecisionStop` read the player only | unchanged; rival distress adds an opportunities stop (§10.6) |
| Bankrupt companies keep accruing overhead, payroll, rent | skipped (§6.3) |

A bankrupt rival: `withdrawn = true`, all assignments paused, offers ineligible
(`offerEligible` already checks `operationsSuspended`, `src/modules/markets.ts:38`), its compute
pools zeroed (existing, `src/modules/compute.ts:187-189`), so its customers get 0% fulfilment,
churn at the capped rate and return to the market. Its records stay for the market view and rival
deals refuse it (`src/modules/rival-deals.ts:16,51` already check `withdrawn`).

Existing test to invert: `tests/cash-crisis.test.ts:154` ("a rival with unpaid bills still stops
operating, as before").

### 9.2 Rival planner: crisis branch (`planRivalCampaigns`, `src/modules/rivals.ts:186`)

Replace the early `continue` at `:194-198` with: if `inCashCrisis(state, rival.companyId)`, set
`campaign.status = 'protecting-cash'`, then propose (through the existing `propose`, which
validates and quotes with the real owner modules) the first that is accepted, in
`RIVAL_FINANCE_RULES.crisisOrder`:
1. `take_emergency_loan`.
2. `allocate_compute` that drops development and research to 0 (keep serving) if both are > 0.
3. `set_cloud_capacity` to `max(serving allocation rounded up to 1 CU, 4 CU)` if lower than current.
4. `dismiss_staff` of the highest-paid non-commercial employee (severance joins the arrears; the
   allow-list already permits it).
5. `set_job_paused` for its running training run, if any.
6. `clear_model_slot` for its highest-CU slot.
The budget check inside `propose` (`:220`) must be skipped in a crisis, because the crisis admits
commands without cash (`src/core/engine.ts:108`); pass a flag. `nextPlanWeek` is ignored in a crisis
(plan every week). Message: public activity "Cutting costs to clear unpaid bills."

The legacy planner `planLegacyRivals` (`:27`) is being deleted with the 1.0 fresh start; do not
port these changes there.

### 9.3 Rival planner: new ordinary steps

Inserted after the capacity steps and before the campaign steps (`:286`), each one command, all
through `propose` and therefore the same validation, quotes and budget reserve as everything else:
1. **Incident response** (any status): oldest open incident → `respond_to_incident` with
   `compensate` if `financial.budget >= 2 × compensation cost`, else `investigate`.
2. **Term loan** (status `protecting-cash`, no loan): if `termLoanQuote(52).limitCents >= 8 ×
   base`, `take_term_loan { amountCents: min(limit, floor(16 × base / 10000) × 10000), termWeeks: 52 }`.
3. **Equity** (status `protecting-cash`): the next round if its gates pass.
4. **Slot step** (status `pursuing`, `!unfinished`): for the first slot in
   `RIVAL_SLOT_ORDER[style]` whose requirements are met: if empty, pick the eligible model with the
   highest fit ≥ 4500 and propose `assign_model_slot` with `oversightBps 5000` and `scaleCU =
   max(minCU, min(slot.defaultCU, floor(spareServing × 5000/10000 / stepCU) × stepCU))`, where
   `spareServing = allocation.serving − lastWork.serving`; if filled and another eligible model beats
   it by ≥ 800 fit, propose a replacement. If everything but the install step is met, propose
   `start_system_rollout { method: slot.requires.installStep }` instead (existing command,
   `src/modules/applied-research.ts:109`).
5. **Slot research**: prepend `RIVAL_SLOT_RESEARCH[style]` to the research priority list at
   `:340-343`.
6. **Automation**: rivals enable every automation their assigned model qualifies for, the week after
   assignment (`set_slot_automation`, no params except `auto-queue-research` which rivals do not
   enable, and `auto-prepare-data` with `maxFeeCents = financial.budget`).

The planner's `owners` list (`:191`) gains `createFleetModule(content)`. Rivals have the same
incidents, trust, covenant and equity terms as the player because all of those are computed per
company from records.

### 9.4 Debt service in known costs (shared by player and rivals)

`getWeeklyBaseCost` (`src/core/selectors.ts:15`) and therefore `getKnownWeeklyBaseCost` (`:21`)
exclude loan repayments today, so `leavesBillsUnpaid` (`src/core/engine.ts:177`), the decision-run
cash guard (`src/core/decision-clock.ts:32`) and the rival reserve (`src/modules/rivals.ts:120`)
underestimate bills while a loan is open. Add `getDebtServiceCents(state, companyId)` =
`min(loan.weeklyPaymentCents, loan.remainingCents)` (emergency, if `takenWeek < week + 1`) +
`termLoan.weeklyPaymentCents` (or the balance plus final interest in the last week) and include it in
`getWeeklyBaseCost`. The emergency-loan principal formula (`src/core/cash-crisis.ts:276`) then
includes four weeks of any other debt service, which is correct for a runway.

---

## 10. UI

### 10.1 Navigation, panels and tasks

| File | Change |
|---|---|
| `src/core/studio-tasks.ts` `STUDIO_PANEL_TITLES` (`:14`) | add `fleet: 'Fleet'`, `'public-trust': 'Public trust'` |
| `src/core/studio-navigation.ts` `STUDIO_PANEL_DESTINATIONS` (`:26`) | `fleet: 'projects'`, `'public-trust': 'company'` |
| `src/core/studio-navigation.ts` `resolveStudioHash` (`:58`) | `#fleet/<slotId>` → `{ screen: 'projects', panel: 'fleet', intent: { kind: 'slot', slotId } }`; `#public-trust/<incidentId>` → `{ screen: 'company', panel: 'public-trust', intent: { kind: 'incident', incidentId } }` (decode as `research-experiment/` does, `:64`) |
| `src/core/studio-tasks.ts` `STUDIO_TASKS` (`:33`) | `'fill-slot': { owner: 'fleet', title: 'Put a model to work' }`, `'respond-incident': { owner: 'public-trust', title: 'Respond to an incident' }`, `'raise-capital': { owner: 'business', title: 'Borrow or raise capital' }`, all `pauseOnEntry: true` |
| `StudioIntent` / `StudioResolvedTarget` (`:83`, `:98`) | `{ kind: 'slot'; slotId: SlotId }` (resolves when the slot exists in content), `{ kind: 'incident'; incidentId: string }` (resolves when the incident is the player's) |
| `src/core/studio-menu-catalog.ts` `PANEL_COPY` (`:36`) | `fleet: { label: 'Fleet', description: 'Every model version: where it works, what it earns and costs, its risk and evidence.', keywords: 'slots assignments deployed models running cost risk oversight automation logs replace rollback retire specialist' }`; `'public-trust': { label: 'Public trust', description: 'Trust, incidents and how you respond to them.', keywords: 'trust reputation incidents safety complaints harmful confident errors refusals outage investigate compensate monitoring' }`; extend `business.keywords` with `loan term loan equity investors seed series dividend ownership covenant` |
| `TASK_COPY` | `'fill-slot': 'Choose an evaluated model for a job and set its scale and oversight.'`, `'respond-incident': 'Investigate or compensate for an incident before its response window closes.'`, `'raise-capital': 'Compare a term loan and the next equity round.'` |
| `FEATURE_ACTIONS` (`:126`) | `'panel:fleet': [taskAction('fill-slot')]`, `'panel:business': [taskAction('raise-capital', 'Loans & equity')]`, `'panel:public-trust': [taskAction('respond-incident')]` |
| `getStudioPanelLock` (`src/ui/studio-navigation.tsx:31`) | `'public-trust'` locked until the player's exposure is on (§7.8): "Public trust starts four weeks after your first recurring revenue." Fleet is never locked (it lists the seed model). |

Existing panel ids `models`, `market`, `infrastructure` and workspace ids are untouched (design doc
§5.1).

### 10.2 `SystemWorkspace` (extracted from `src/ui/studio-research-tree.tsx`)

New `src/ui/system-workspace.tsx`. The research tree keeps its map renderer and becomes the first
consumer (no visual change; its tests must stay green).

```ts
export interface SystemWorkspaceProps<Item> {
  id: string;                                   // DOM id prefix and panel anchor
  title: string;
  status: readonly { label: string; value: string; tone?: 'warning' | 'info' }[];   // 3–4 entries
  bottleneck?: { text: string; action?: { label: string; href: string } } | null;
  items: readonly Item[];
  itemId: (item: Item) => string;
  itemLabel: (item: Item) => string;
  itemStatus: (item: Item) => { label: string; tone?: 'warning' | 'info' | 'done' };
  itemDetail?: (item: Item) => string;          // one line under the label
  filters?: readonly { id: string; label: string; options: readonly { id: string; label: string }[]; match: (item: Item, optionId: string) => boolean }[];
  search?: (item: Item, query: string) => boolean;
  sort?: (a: Item, b: Item) => number;          // "decision order"
  views?: readonly ('list' | 'map')[];          // default ['list']
  renderMap?: (args: { items: readonly Item[]; selectedId: string | null; onSelect: (id: string) => void }) => ReactNode;
  selectedId: string | null;
  onSelect: (id: string) => void;
  tabs: readonly { id: string; label: string; render: (item: Item) => ReactNode }[];   // e.g. Overview | Model slot | Economics | History
  action?: (item: Item) => { payload: CommandPayload | null; label: string; emptyReason?: string } | null;
  game: GameState; canAct: boolean; onQueue: (payload: CommandPayload) => void;
  pageSize?: number;                            // default RESEARCH_PAGE_SIZE (5), resized like the tree (:62)
  emptyText: string;
}
```
Behaviour carried over from the tree: query/filter reset to page 0 on change (`:404-405`),
keyboard list navigation, focus moves to the detail on select (`:432-439`), pager "1–5 of 23",
selection anchored when an intent arrives (`selection` prop pattern, `:360-367`), sticky action box
built from `ActionControl` (`src/ui/components.tsx:249`) so the quote and the new "leaves bills
unpaid" warning (`:238`) come for free.

### 10.3 `ModelSlotCard`

New `src/ui/model-slot-card.tsx`; props `{ game, slotId, canAct, onQueue, onCompare, onTrainSpecialist }`.
Reads `fleet.assignments[companyId + ':' + slotId]`, its receipt, and `slotForecast()` for drafts.

```
┌ Support agent ─────────────────────────────────────────── [Active] ┐
│ Assigned: Helper-3 (evaluated week 41, report R-118)   Fit 73  ▲ +9 │
│ Conversation ████████░░ 72   Calibration ███████░░░ 70   ...       │
│ Output: 1,200 of 1,200 accounts supported · churn −20%              │
│ Running cost: 0.77 CU serving, 4 MU memory, 0.8 Business points/wk  │
│ Risk: about 0.4 incidents a year · Oversight [25 50 75 100]%        │
│ Logs: 46 conversation units this week (quality 76) · 1,180 waiting  │
│ Handles: renew business licenses ✓   (needs planning 45; model 52)  │
│ [Compare candidates] [Train a specialist] [Pause] [Remove]          │
└─────────────────────────────────────────────────────────────────────┘
```
- Dimension bars: the slot's weighted dimensions, highest weight first; an unproven dimension shows
  "unproven — run <suite>" with a link to evaluate.
- "▲ +9" compares with `previous` when present.
- Empty state: requirements checklist (research, rollout, suites) with links; "This job is not done
  by anyone until you assign a model."
- Draft controls: model picker (eligible versions sorted by fit, ineligible greyed with
  `slotEligibility` reason), scale stepper (`scale.stepCU`), oversight segmented control; one
  `ActionControl` with `assign_model_slot` or `configure_model_slot`.
- **Compare candidates** → `#model-corpus-compare` with a `compareWeights` intent (the slot's
  weights become the sort key). **Train a specialist** → Develop (`lab-projects`) with the existing
  pinned-objective flow, objective "Fit for <slot>" = the weight vector (unverified: the
  pinned-objective API in `src/ui/development-goals.ts` takes skill targets; map weights ×100 to
  targets of `max(current, 7000)` for weighted dimensions).
- Where shown: Fleet detail (all four); Research → Applications tab for R15 (replaces the assistant
  form in `src/ui/applied-research-panel.tsx`); Datasets & marketplace → "Model slot" tab; product
  panels (Basic Chat, Developer API) → "Model slot" tab with support agent and service monitor.

### 10.4 Fleet panel (`src/ui/fleet-panel.tsx`, anchor `#fleet`)

Built on `SystemWorkspace`, items = the company's model versions (plus one synthetic row per empty
unlocked slot, labelled "Empty slot"). Status strip: "Models working: N", "Serving CU on slots:
X of Y", "Expected incidents/yr: Z", "Logs waiting: U units" + bottleneck (largest of: stalled slot,
highest-risk source, unpackaged logs > 500).

Table (list view; desktop shows it as a table, phone as cards):

| Column | Source |
|---|---|
| Model | name, family, status (`checkpoint/evaluated/released`), created week |
| Evidence | report suites held (chips: Capability, Behaviour, Advanced, Policy, Holdout) |
| Works in | products (offer names where `deployments[...].modelId` or `publicModelId` is this model), slots, active agent jobs (`agents.jobs[*].model.id`), canary candidate |
| Earns / saves per week | products: last week's `billedCents` of offers whose primary is this model; slots: estimate = `outputUnits × role weekly salary / U` for staff slots, support: `coveredAccounts × baseChurn × relief × price` (labelled "estimate") |
| Running cost | last week: serving CU (product grants + slot `executedCUw`), resident MU, oversight points |
| Risk | expected incidents (or faults) per year = Σ riskMicro × 52 / 1e6 |
| Incidents (12 wk) | count by type from `fleet.incidents` |
| Corruption | "—" with tooltip "Arrives with Containment (Act IV)" |
| Actions | Compare · Replace (opens slot card / product model picker) · Roll back (slot: assign `previous`; product: existing `start_release_rollback` when a prepared release exists) · Remove (slot: `clear_model_slot`; product: `retire_product` with its existing confirmation) |

Detail tabs: Overview (where it works, what changed), Model slot (one card per slot it fills or
could fill), Economics (weekly value and cost, 12-week spark from receipts history = archive +
current), History (assignments archive, incidents).

### 10.5 Public trust panel (`src/ui/public-trust-panel.tsx`, anchor `#public-trust`) and finance tabs

Public trust uses `SystemWorkspace` over incidents (newest first; filter by status and type).
Status strip: Trust %, change last week with reason, incidents last 12 weeks, expected incidents per
week. Bottleneck: the source × type with the largest λµ, with a fix link ("Train calibration" →
Develop with the calibration recipe; "Add a service monitor" → `#fleet/service-monitor`; "Install a
runtime guardrail" → `#developer-api`). Detail tabs: Overview (what happened, which exact model,
exposure), Response (two `ActionControl`s; countdown to `respondByWeek`), Model (that model's Fleet
row), History.

Finance (`src/ui/finance-workspace.tsx`, `FINANCE_VIEWS` at `:12`): add tabs `loans` ("Loans") and
`equity` ("Equity & dividends") between Transactions and Company name. Loans: the emergency loan
summary (moved from `CashRecoveryPanel`'s loan-only branch, `src/ui/cash-crisis.tsx:41-45`), the term
loan record (balance, APR with adjustments, covenant strikes), a form (amount slider in 10,000 steps
up to the limit, 52/104 toggle) with `ActionControl`, closed loans. Equity: ownership donut (text
fallback), rounds table (raised / next with each gate ✓/✗ and its link), the next round's
`ActionControl`, dividend capacity and form, founder proceeds. Base-costs card adds "Debt service".
`CashRecoveryPanel` adds "Raise the next equity round (distressed terms)" as a lever when its gates
pass.

### 10.6 Next decision stop rules (`src/core/decision-clock.ts`)

Introduce a registry so systems add rules without editing `nextDecisionStop`:
```ts
export interface DecisionStopRule { id: string; policy: keyof DecisionClockPolicy | 'always'; order: number;
  check: (before: GameState, after: GameState) => DecisionStop | null }
export const DECISION_STOP_RULES: DecisionStopRule[] = [ /* 1.1 rules below */ ];
```
`nextDecisionStop` runs the existing hard-coded checks, then the registry sorted by `order`, before
the `maxWeeks` check (`:144`). Migrating the existing checks into the registry is optional in 1.1.
`DecisionClockPolicy` (`:9`) gains `incidents: boolean` (default true).

| id | policy | Stops when | Target |
|---|---|---|---|
| `incident-new` | incidents | the player has an incident with `week === after.week` | `#public-trust/<id>` |
| `incident-deadline` | deadlines | an open incident's `respondByWeek === after.week + 1` (also added to `deadlineEntries`, `:56`) | `#public-trust/<id>` |
| `slot-stalled` | projects | an active player assignment had `executedCUw === 0` and `demandUnits > 0` this week and last | `#fleet/<slotId>` |
| `slot-first-output` | projects | `firstOutputWeek === after.week` | `#fleet/<slotId>` |
| `automation-blocked` | projects | a player automation log entry with `outcome === 'blocked'` this week | `#fleet/<slotId>` |
| `covenant-strike` | always | `covenantStrikes` rose to 2 or the APR stepped up | `#business` |
| `equity-open` | opportunities | the next equity round's gates newly pass | `#business` |
| `rival-distress` | opportunities | a rival entered a crisis or went bankrupt | `#market` |

### 10.7 Results inbox (`src/core/studio-results.ts`)

`StudioResultKind` (`:19`) gains `'slot' | 'incident' | 'finance'`. Entries are derived from retained
records only (rule at `:61-63`):
- slot: first output (`firstOutputWeek`), each fault (from the receipt of that week only — faults are
  not retained beyond a week, so Results shows the current week's fault; the count stays in
  `totals.faults`), each automation log entry with `queued`/`blocked` (title "Handled by <model>:
  <action>"), archive rows ("<model> left the <slot>").
- incident: one per incident (title type name; details exposure, model, cost, trust; action →
  `#public-trust/<id>`), and one per resolution.
- finance: each equity round, term loan funded/closed, dividend.
Each entry's `key` uses the existing `resultKey(kind, sourceId, week, identity)` (`:56`).

### 10.8 Phone layout

- `SystemWorkspace`: below 720 px the list becomes a compact select + pager above the detail; tabs
  scroll horizontally; the action box is sticky at the bottom of the viewport (above the bottom
  bar).
- Fleet table → one card per model: name, "works in" chips, value/cost line, risk badge; actions in
  an overflow menu.
- Slot card: dimension bars stack one per line; oversight control becomes a select.
- No new workspace in 1.1, so the bottom bar change of design doc §5.4 is not needed yet (it is a
  1.4 task with World).

### 10.9 Chapter: "The Company" (guided first run)

Registered in `src/core/studio-journey.ts` after milestone `first-paid-customer`
(`src/modules/campaign.ts:32`). Steps (each completes on a milestone): 1. "Read your Fleet" (opens
`#fleet`; completes on visit — UI-only flag, not saved state). 2. "Put a model to work" (completes on
`first-slot-output`). 3. "Check public trust" (completes on first incident response or 12 weeks
without an incident). 4. "Fund the next stage" (completes on a term loan or equity round).
New milestones in `campaign.plan` conditions (`src/modules/campaign.ts:27-44`):
`first-slot-output`, `first-incident-response`, `first-term-loan`, `first-equity-round`. Replace the
`first-research-assistance` condition (`:41`) with "some research project of the player has
`assistanceStaff > 0`".

---

## 11. Exploits considered

| # | Exploit | Closed by |
|---|---|---|
| X1 | Idle slot at maximum scale to farm logs | Requests are sized to demand (§6.2 step 3); logs scale with executed CUw, which is capped by demand; no demand → no request, no logs. |
| X2 | Credit for untested skills | Unproven-dimension rule (§7.1): never above an ordinary model's value. |
| X3 | "Latest model" drift / swapping in an unevaluated variant | Assignment stores `modelId` + capability `reportId`; variants need their own report (§5.2). |
| X4 | Zero oversight for free output | Minimum share 25%; risk multiplier 0.8 at 25%; the supervision field caps compute by granted review (§6.2). |
| X5 | Re-rolling incident or fault draws by withdrawing and re-queuing commands | Draw keys contain only company/assignment, type and week (§6.3, §7.8), never a command id; queue edits cannot change them. |
| X6 | Pausing a product the week an incident is likely | Legitimate risk management, but paused offers bill nobody and still churn (paid demand at 0% fulfilment, `src/modules/products.ts:331` + `src/modules/markets.ts:194`). The design-doc fix "a paused offer loses accounts each week" already holds. |
| X7 | Equity valuation spike: release a strong model for one week, raise, roll back | Published-model rule requires 4 consecutive weeks of paid service (§7.10). |
| X8 | Dividend out, then crisis, then emergency loan | 4-week reserve on dividends; emergency loan refused within 8 weeks of a dividend; no dividends while any loan is open. |
| X9 | Loan limit inflated by one-off receipts (hardware sales, briefs) | Limit uses recurring invoices only (`getRecentRecurringRevenueCents` rows in the revenue window). |
| X10 | Two term loans by repaying and re-borrowing the same week | Only one loan at a time; `take_term_loan` is refused while `repay_term_loan` is queued (`ALREADY_ACTIVE` across the finance kinds). |
| X11 | Same model in four slots, paying memory once | Each assignment requests its own resident memory (design doc §11 Q1; open question Q5). |
| X12 | Farming incident cases with a bad model | Each incident costs cash and trust; case units per incident are small (10–40) and behaviour data from catalog/feedback is cheaper. Long-campaign test asserts no positive-cash incident loop (§13.3 S9). |
| X13 | Automation spending past the player's intent | Fee caps (`maxFeeCents`), 4-week cash guard, one command per assignment per week, ordinary admission, withdrawable. |
| X14 | Rival bankruptcy by predatory pricing | Allowed competition; the bankrupt rival's customers return through ordinary churn and shopping, no windfall. |
| X15 | Equity during a crisis to dodge bankruptcy at par | Distressed multiplier −2000 (still clamped ≥ 7000). |
| X16 | Price change billing the same week (Standalone flaw) | Not touched: term changes already apply at the next boundary as commands. Low-trust churn is an added term, uncapped except by the existing 2500 bps ceiling (`src/modules/markets.ts:194`) — no 65% cap is introduced. |
| X17 | Uniqueness by name (Standalone flaw) | Assignments keyed by `companyId:slotId`, rounds by `roundId`, incidents by deterministic id; no lookup by display name. |
| X18 | Validators that compare saved records to current tables | §12 checks bounds only; existing equality checks are removed (§12.3). |
| X19 | Systems gated only by cash | Every slot needs research, an install step and exact evidence; equity needs published evidence; loans need margin. |
| X20 | Opt-in layers | Incidents and trust effects are always on once a company has recurring revenue; automation is a per-decision choice, not a layer toggle. |

---

## 12. Validation rules

New file `src/core/fleet-validation.ts` (`assertFleetState`) and additions to
`src/core/validation.ts`. Bounds and cross-references only; never equality with content tables.

### 12.1 Fleet slice
- Shape: `assignments`, `receipts`, `incidents` records; `automationLog` ≤ 200; `archive` ≤ 32 per
  company and ≤ 320 total.
- Assignment: key = `companyId + ':' + slotId`; company exists; `slotId` ∈ `SLOT_IDS`; `siteId ===
  null`; model exists and belongs to the company; `reportId` exists, belongs to that model, is
  held-out (the report is immutable, so this is a reference check); `assignedWeek <= week`;
  `status` ∈ {active, paused}; `scaleCU` > 0 and ≤ 64U (a generous ceiling, not the content max) and
  a multiple of `U / 4`; `oversightBps` ∈ {2500, 5000, 7500, 10000}; `0 <= logCarry < U`;
  `firstOutputWeek` null or in `[assignedWeek, week]`; totals non-negative safe integers; automation
  keys ∈ `AUTOMATION_IDS`, `sinceWeek <= week`, `maxFeeCents` ≤ 1e10.
- Receipt: key = an existing assignment id; `week <= state.week`; `week === state.week` for receipts
  of active assignments after any advanced week (a receipt is rewritten every week); all scores
  0..10000 except `outputBps` 0..20000; `executedCUw <= requestedCUw`; `physicalCUw > 0` iff
  `executedCUw > 0`; `outputUnits <= demandUnits`; `fault` → `outputUnits === 0 && effects.length === 0`;
  `riskMicro <= 1e6` for fault slots; effects reference existing targets of the same company; Σ
  effect units ≤ `outputUnits`.
- Incident: id unique; company exists; type ∈ `INCIDENT_TYPE_IDS`; `week <= state.week`;
  `respondByWeek > week` and `respondByWeek - week <= 12`; `responseCostCents` 0..10,000,000;
  `trustLossBps` 0..1500; `trustRecoveredBps <= trustLossBps`; status/field consistency (`investigating`
  → investigation non-null and `completedStaff < requiredStaff`; `investigated` → resolvedWeek set and
  `completedStaff >= requiredStaff`; `compensated` → compensation non-null; `open` →
  `resolvedWeek === null`); per company ≤ 64.
- Cross-slice: `research.projects[*].assistanceStaff > 0` implies the company has (or had) the
  `research-assistant` rollout (replace `src/core/wave4-research-validation.ts:124`, which today
  demands a *current* assistant record and would fail after `clear_model_slot`).

### 12.2 Company finance
- `finance` present on every company; `termLoan` null or: `principalCents` in
  [500,000, 1e10]; `0 <= balanceCents <= principalCents`; `termWeeks` ∈ {52, 104} (a type, not the
  content table); `0 < aprBps <= 3000`; `baseAprBps <= aprBps`; `weeklyPaymentCents > 0`;
  `0 <= elapsedWeeks <= termWeeks`; `takenWeek <= week`; `covenantStrikes <= week - takenWeek + 1`.
- `rounds`: ≤ 4, unique `roundId`s, weeks non-decreasing, each `stakeBps` 1..5000,
  `founderAfterBps` strictly decreasing and ≥ 2500; last `founderAfterBps === company.founderOwnershipBps`
  (internal consistency, not content); `founderOwnershipBps === 10000` when no rounds.
- `dividends` ≤ 26; `founderCents <= amountCents`; proceeds totals ≥ Σ retained rows.
- `revenueWindow` ≤ 8 rows, weeks strictly increasing and ≤ `state.week`.
- Emergency loan (any company): `remainingCents <= totalRepayableCents`, `totalRepayableCents >=
  principalCents`, `totalRepayableCents <= 3 × principalCents`; no term loan while it is open.

### 12.3 Existing checks to relax (they compare saved records to current constants)
- `src/core/validation.ts:97`: `deadlineWeek !== sinceWeek + CRISIS_WEEKS` → `deadlineWeek >
  sinceWeek && deadlineWeek - sinceWeek <= 12`.
- `src/core/validation.ts:106-107`: `remainingCents > ceil(principal × LOAN_REPAYMENT_PERCENT/100)` →
  `remainingCents <= totalRepayableCents` (new stored field).
- `src/core/validation.ts:97,101,106`: drop `key !== state.playerCompanyId`.
- `src/core/wave4-research-validation.ts:111-124`: delete the assistant block (§12.1 cross-slice
  replaces it).

### 12.4 Data and compute
- `operationalLogs`: keys are companies; buckets ∈ `LogSource`; `units` ≤ 50,000;
  `qualityUnits <= units × 10000`; `lastWeek <= week`.
- Packets with `catalogId === 'operational-logs'`: ≤ 32 per company; `sourceIds.length === 1`.
- `ComputeFleet.lastOperationsWork <= lastWork.serving`.
- `WorkRequest.workClass` checked in `collectResourceResult` (§3.2).

---

## 13. Test plan

Engine tests under `tests/` (node test runner via `scripts/test-wave0.mjs`), UI tests as `*.test.tsx`.
Fixture helper: `fleetLab(options)` builds a state with the research, rollouts and evaluated models
needed, using ordinary commands only (no forged state), so the tests exercise admission.

### 13.1 Invariants (property-style, run on every scenario's final state and on the long campaign)
I1 `validateState` passes every week. I2 Ledger reconciles: Σ receipts − Σ paid expenses = cash
change (existing pattern). I3 No grant exceeds its pool or allocation (existing
`collectResourceResult` throws). I4 Σ effects of a receipt ≤ its `outputUnits`; owners applied
exactly those (research `assistanceStaff` delta = Σ research-staff effects). I5 Trust ∈ [0, 10000].
I6 No company has two loans; `founderOwnershipBps` never increases. I7 `fleet` and `postedFacts`
sizes bounded (≤ limits in §12). I8 Preview is pure for every new command (hash unchanged,
`src/core/engine.ts:386` pattern). I9 Determinism: two runs from the same seed give the same hash.

### 13.2 Unit tests (`tests/slot-math.test.ts`, `tests/incidents-math.test.ts`, `tests/finance-math.test.ts`)
- Dimension rules: unproven caps; behaviour/policy conversions at BASE values (5000, 6500, 4000).
- Fit/curve: the four worked examples of §7.12 reproduce exactly; curve monotone; fit 4000 → 10000.
- Review factor at safety 7000 (10000), 5800 (40000), 0 (85000 cap).
- Incident λµ example of §7.8 reproduces 50,000/60,000/40,000/10,000.
- Annuity: 2,000,000 @ 900 × 52 → 40,252; @ 1200 × 104 → 21,653; amortisation ends at balance 0
  with total interest 93,106.
- Equity seed example → stake 1461, founder 8539; distressed → 1814.

### 13.3 Scenario tests
S1 Assign → output: research assistant adds exactly the receipt's units to a project; project
completes a week earlier than without it (`tests/fleet-research.test.ts`).
S2 Oversight shortage: zero ML capacity → executed 0, bottleneck "Oversight points limited", no logs.
S3 Customers first: serving allocation exactly covers products → slot gets 0 CU; products keep
≥ 98% fulfilment.
S4 Replace and roll back: replace model; `previous` set; assigning `previous` restores fit; archive
row written.
S5 Faults: forced high risk (unsafe model, 25% oversight) → a fault week produces 0 effects and the
draw key ignores command ids (re-queue cannot change the outcome).
S6 Logs → dataset: 3 weeks of logs, package, prepare, train on the packet (ordinary commands); the
packet's coverage domain is the slot's.
S7 Incidents: Basic Chat with base model at 1,000 accounts for 52 weeks gives 4–14 incidents
(seeded); with calibration training + monitor, fewer than half as many; trust ends higher.
S8 Responses: investigate completes in ≥ 2 weeks, restores 30%, adds `caseUnits` to the
`incident-cases` bucket; compensate charges 2× cost and restores 50% next week; ignoring closes after
4 weeks with no recovery.
S9 No profitable incident loop: deliberately unsafe model for 26 weeks loses more cash (response +
churn) than the data is worth at catalog prices.
S10 Term loan: funded receipt; 52 interest/principal facts; balance 0; `closedLoans`; facts expire
from `postedFacts`; covenant step-up after 4 weeks under trust 3500.
S11 Equity: gates fail with named reasons; seed with a 4-week-served released model; round order
enforced; crisis round uses distressed terms.
S12 Dividends: capacity formula; refused with a loan open; emergency loan refused within 8 weeks.
S13 Crisis allow-list: each new command allowed/refused per §5.6 for player **and** rival.
S14 Rival crisis: force a rival into arrears → crisis record with deadline, public message, planner
takes the emergency loan, arrears clear, crisis ends; second scenario: rival cannot clear → bankrupt,
`withdrawn`, operations suspended, no further facts, its customers churn back to the market.
(Inverts `tests/cash-crisis.test.ts:154`.)
S15 Rival slots: rival reaching R1A fills service-monitor with its best eligible model through
ordinary admission.
S16 Automation: data curator with planning 7333 prepares a newly bought dataset the next week; with
planning 4000 acts about half the weeks (seeded); disabling or withdrawing the queued command stops
it; crisis blocks non-crisis automations; a replaced model below threshold deletes the setting with a
`blocked` log.
S17 Decision clock: each §10.6 rule stops exactly once at the right week.
S18 Results: each §10.7 entry appears once with a valid target.
S19 UI: Fleet table renders all columns for a fixture; slot card assign/configure/pause/remove via
`ActionControl`; public trust response actions; finance Loans and Equity tabs; phone width snapshot
(< 720 px) uses cards (`tests/fleet-workspace-ui.test.tsx`, `tests/public-trust-ui.test.tsx`,
`tests/finance-capital-ui.test.tsx`; extend `tests/finance-workspace-ui.test.tsx`).
S20 `SystemWorkspace` extraction: existing research UI tests (`tests/research-*-ui.test.tsx`,
`tests/wave30d-research-ui.test.tsx`, `tests/wave30e-research-ui.test.tsx`) pass unchanged.

### 13.4 Long-campaign budget test (`tests/long-campaign-1.1.test.ts`, group "slow")
A scripted player bot plays 260 weeks from a garage start using only `submitCommand` /
`advanceWeek`: buy/prepare data, train, evaluate (capability, behaviour, advanced), launch Basic Chat,
hire to a fixed plan, research R1A, R2A, R6, R9, R9A, R10, R5, R11, R15 in that order (with their rollouts), fill all four slots when eligible,
enable automations, package logs every 12 weeks, respond to every incident (investigate), take a
term loan when offered, raise rounds when open, pay no dividends. Assertions:
- every week accepted with no `recovered` (no cancelled commands except deliberate withdrawals);
- I1–I9 hold at weeks 52, 104, 156, 208, 260;
- **size budget**: serialized save at week 260 ≤ 1.15 × the same bot's save without 1.1 content
  (measure once and pin the absolute byte ceiling in the test), `fleet` slice ≤ 64 KB,
  `postedFacts` ≤ 2,000 keys, journal ≤ 120;
- **speed budget**: `advanceWeek` mean over weeks 200–260 ≤ 1.15 × the pre-1.1 mean on the same
  machine (measured in the same test run against a 1.0 baseline save), and `previewCommand` for
  `assign_model_slot` ≤ 25 ms median (bench harness `scripts/bench-engine.ts` gains these two lines);
- **balance bands** (seeded, so exact, but asserted as bands to survive tuning): player trust at week
  260 in [5000, 9000]; incidents total in [10, 120]; at least one equity round raised; at least one
  automated command queued and applied; at least one rival assignment made; each rival either solvent
  or bankrupt through the window (never "withdrawn with arrears and no crisis record").

---

## 14. Implementation plan (ordered, small commits)

| # | Commit | Size | Files |
|---|---|---|---|
| 1 | Store what the emergency loan repays; relax equality validators | S | `src/contracts/types.ts`, `src/core/cash-crisis.ts`, `src/modules/company.ts`, `src/core/validation.ts`, `tests/cash-crisis.test.ts` |
| 2 | Debt service in base and known costs | S | `src/core/selectors.ts`, `src/ui/finance-workspace.tsx`, `tests/decision-clock.test.ts`, `tests/cash-crisis.test.ts` |
| 3 | Rivals under the crisis window (engine side): `inCashCrisis`, `operationsSuspended`, settle for all, bankrupt companies stop accruing, validation, public messages | M | `src/core/cash-crisis.ts`, `src/modules/company.ts`, `src/modules/compute.ts`, `src/core/engine.ts` (comment), `src/core/validation.ts`, `tests/cash-crisis.test.ts`, new `tests/rival-crisis.test.ts` |
| 4 | Rival planner crisis branch | M | `src/modules/rivals.ts`, `src/content/rival-parity.ts`, `tests/rival-crisis.test.ts` |
| 5 | `SLICE_KEYS`; empty `fleet` slice and module; validation scaffold | M | `src/contracts/types.ts`, new `src/contracts/fleet.ts`, `src/core/engine.ts`, `src/core/validation.ts`, new `src/core/fleet-validation.ts`, `src/core/foundation-modules.ts`, new `src/modules/fleet.ts`, `src/core/wave2-state.ts` (finance init) |
| 6 | `workClass: 'operations'` + `lastOperationsWork` | S | `src/contracts/types.ts`, `src/core/resources.ts`, `src/modules/compute.ts`, `src/core/validation.ts`, `tests/wave1-resources.test.ts` |
| 7 | Slot content + pure math | M | new `src/content/slots.ts`, new `src/modules/slot-math.ts`, `src/content/validate.ts`, new `tests/slot-math.test.ts` |
| 8 | Fleet commands (assign/clear/pause/configure), reserve requests, execute receipts and effects, faults | L | `src/modules/fleet.ts`, `src/core/command-shape.ts`, `src/contracts/types.ts`, `src/core/cash-crisis.ts`, `src/core/fleet-validation.ts`, `src/ui/components.tsx` (`commandLabel`), new `tests/fleet-slots.test.ts` |
| 9 | Research assistant moves into the slot; delete `assistantsByCompany` and `configure_research_assistant` | M | `src/modules/applied-research.ts`, `src/modules/research.ts`, `src/contracts/wave4-research.ts`, `src/core/wave4-research-validation.ts`, `src/core/wave4-state.ts`, `src/core/engine.ts` (initial state), `src/modules/campaign.ts`, `src/ui/applied-research-panel.tsx`, `src/ui/studio-research-tree.tsx:234`, `tests/wave4-research.test.ts` |
| 10 | Data curator effects; operational logs; `package_operational_logs` | M | `src/modules/lab.ts`, `src/contracts/wave1.ts`, `src/contracts/wave2-lab.ts`, `src/core/command-shape.ts`, validation, new `tests/fleet-logs.test.ts` |
| 11 | Incident content + math + draws in fleet.resolve; response-cost facts; `respond_to_incident`; investigation staff | L | new `src/content/incidents.ts`, new `src/modules/incidents.ts`, `src/modules/fleet.ts`, `src/modules/company.ts` (`periodicNamespaces`), validation, new `tests/incidents.test.ts` |
| 12 | Trust, low-trust churn, support relief in markets | M | `src/modules/markets.ts`, `tests/gameplay-markets.test.ts`, new `tests/public-trust.test.ts` |
| 13 | Support agent and service monitor effects | M | `src/modules/fleet.ts`, `src/modules/slot-math.ts`, tests |
| 14 | Finance: term loans, equity, dividends; revenue window; covenant | L | new `src/content/finance.ts`, new `src/contracts/finance.ts`, new `src/core/finance.ts`, `src/modules/company.ts`, `src/core/cash-crisis.ts`, `src/core/command-shape.ts`, validation, new `tests/finance.test.ts` |
| 15 | Automation hook | M | new `src/modules/slot-automation.ts`, `src/core/engine.ts`, new `tests/slot-automation.test.ts` |
| 16 | Rival planner: slots, incident responses, loans, equity, slot research | M | `src/modules/rivals.ts`, `tests/rival-slots.test.ts` |
| 17 | Extract `SystemWorkspace`; research tree uses it | M | new `src/ui/system-workspace.tsx`, `src/ui/studio-research-tree.tsx`, CSS |
| 18 | `ModelSlotCard` + slot tabs in research, data, products | M | new `src/ui/model-slot-card.tsx`, `src/ui/applied-research-panel.tsx`, `src/ui/data-workspace.tsx`, product panels, tests |
| 19 | Fleet panel; navigation, tasks, menu, intents | M | new `src/ui/fleet-panel.tsx`, `src/core/studio-tasks.ts`, `src/core/studio-navigation.ts`, `src/core/studio-menu-catalog.ts`, `src/ui/studio-navigation.tsx`, `src/ui/panels.tsx` (unverified: panel registry file), tests |
| 20 | Public trust panel; finance Loans and Equity tabs | M | new `src/ui/public-trust-panel.tsx`, `src/ui/finance-workspace.tsx`, `src/ui/cash-crisis.tsx`, tests |
| 21 | Decision-stop registry + 1.1 rules; Results entries | M | `src/core/decision-clock.ts`, `src/core/studio-results.ts`, `src/ui/decision-clock-controls.tsx`, tests |
| 22 | Chapter journey + milestones | S | `src/core/studio-journey.ts`, `src/modules/campaign.ts`, tests |
| 23 | Long-campaign budget test + bench lines; tune constants within bands | M | new `tests/long-campaign-1.1.test.ts`, `scripts/bench-engine.ts`, content tuning |

Commits 1–4 are independent of the slot framework and can ship first (they also fix real issues in
today's code). 5–8 are the critical path.

---

## 15. Open questions for the author (with recommended answers)

1. **Research assistant rebalance.** Moving it into the slot changes review from Business to ML
   points and makes output depend on fit (a typical model gets +10–40% versus today's fixed rate).
   *Recommend:* accept; it is the point of the slot. Keep the 20% cap.
2. **Random or deterministic incidents?** The Standalone accumulates fractional expected events and
   fires on whole numbers (L2941-L2946), which is predictable to the week. *Recommend:* seeded draws
   (§7.8) with the expected rate shown everywhere; predictability is kept by showing "about N a
   year", and the week-keyed draw cannot be re-rolled.
3. **What are dividends for?** In the Standalone they only move a score. *Recommend:* keep them as
   founder proceeds, shown on the company card and read by the 1.7 endings; no other effect.
4. **Should public trust have a grace period?** *Recommend:* yes, 4 weeks after first recurring
   revenue for every company (§7.8).
5. **One model in several slots.** *Recommend:* each assignment pays its own memory in 1.1 (design
   doc Q1 says "each paying its own running cost"); revisit shared residency with sites in 1.3.
6. **Business contracts as incident exposure.** Commercial contracts serve through their own usage
   records. *Recommend:* exclude in 1.1 (only product offers), include in 1.3 with cloud sales.
7. **Bankrupt rivals.** *Recommend:* permanent exit; no asset auction until 1.3 (racks, sites).
8. **Existing ambitions.** "Trusted platform" needs 75% trust (`src/modules/campaign-progress.ts:115`);
   incidents make it harder. *Recommend:* keep the threshold and tune incident rates so a player with
   calibration training and a monitor reaches it in the long-campaign test.
   *Decided by the owner (2026-12-08):* keep the threshold; a well-handled incident costs less and
   does not block trust gain (§7.8a).

---

## 16. Disagreements with the design doc

- **D1 — No fourth work category.** §9 proposes adding `operations` to the three work categories.
  `WorkCategory` keys `Allocation`, which is the payload of `allocate_compute`
  (`src/contracts/types.ts:88,105`), the Studio plan, every rival `allocate_compute` proposal
  (`src/modules/rivals.ts:258,272,283`) and the fleet validators (`src/core/validation.ts:125-128`).
  A new allocation bucket would also make the player pre-split serving between customers and slots,
  which contradicts "a slot competes with customers for serving capacity". I tag slot requests
  (`workClass: 'operations'`) inside serving and account for them separately, which gives the planner
  the split the doc wants with no new allocation decision.
- **D2 — Empty slots do not fall back to staff.** §2.1/§3.2 say an empty slot "runs at a human
  baseline using staff points". None of the four 1.1 jobs exists in the Original without a model;
  inventing a staffed version would silently take points from existing work and rebalance Act I–II.
  `baseline` is instead expressed as *parity*: at fit 40, one CUw does the work of N staff-weeks of a
  named role (`baselineRole`, `parityUnitsPerCUw`). The "below about 40 worse than staff" rule (Q2)
  holds against that parity. Slots whose job already exists for staff (1.3 maintenance, energy) can
  use a real staffed baseline then.
- **D3 — Corruption deferred.** §3.3 rule 3 says a slotted model accumulates corruption. The
  Standalone's corruption needs resilience and cognition profiles (L1578-L1600) the Original lacks.
  1.1 ships the hook (`slotCorruptionBps` = 0) and the Fleet column; growth arrives with
  containment (1.4).
- **D4 — Four incident types, not five.** §7.3 reads "behaviour profile × product sensitivity". The
  Original's measured behaviour is confident errors, false refusals, unsafe compliance and reliability
  (`src/contracts/wave2-lab.ts:19`, `src/contracts/wave11-policy.ts:5`); there is no privacy or
  fairness measure. Ported types: unsafe answer, confident error, over-refusal (new), service failure.
  Privacy/fairness need new profile dimensions and should come with charters in 1.4.
- **D5 — Oversight is a share, not points.** §3.2 stores `oversight` as staff points per week. Points
  go stale whenever scale or the model changes; a share (25–100%) stays meaningful and the points
  are derived each week (§6.2).
- **D6 — Slot effects are published, owners apply them.** §3/§9 imply a slot acts on its system.
  With one writer per slice, fleet publishes effects on its receipt and research, lab and markets
  apply them (§3.2). This should be the documented pattern for every later slot.
- **D7 — Automation is an engine hook issuing ordinary commands.** Only the market planner may
  propose commands in the plan phase and never for the player (`src/core/engine.ts:238-240`).
  Automation therefore follows the development-plan precedent (`:312`): a post-phase hook that queues
  admitted, withdrawable commands. §6.4 "standing orders" should be built the same way.
- **D8 — Slot catalogue adjustments.** §3.4 has the support agent automate "support budget" and the
  service monitor "canary stops, rollbacks". The Original has no support budget, and canaries already
  stop automatically (`automaticCanaryDecision`, `src/modules/release-canary.ts:172`). The support
  agent automates business-licence renewals; the monitor promotes qualified canaries and starts
  incident investigations.
- **D9 — Trust already exists.** §7.3 says "Exists: market trust ... No public opinion". 1.1 makes
  `markets.companyTrustBps` the public trust rather than adding a second number; the Public trust
  panel lives in Company but the value stays owned by `markets`.
- **D10 — Release 1.1 depends on the 1.0 fresh start.** Deleting `assistantsByCompany` and
  `configure_research_assistant`, and making `CompanyRecord.finance` required, assume no old saves
  (design doc §9 "still to come"). If 1.1 must load 1.0 saves, these become optional fields with
  defaults and the assistant needs a one-time conversion — add a commit before #5.
- **D11 — "Stop rules registered rather than hard-coded"** is right but `nextDecisionStop` is a
  single function today (`src/core/decision-clock.ts:81-146`); 1.1 adds the registry and puts only
  new rules in it (§10.6). Migrating the old checks is a separate, behaviour-neutral commit.
