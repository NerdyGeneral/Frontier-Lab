# Release 1.3 — Industry

**Alpha.13 implementation.** Specialized hardware uses exact model fit. The neutral chip
specifications and receipts from alpha.12 keep their original identities and conversion.
The energy account stores its fractional-cent remainder as a decimal string to preserve exact
arithmetic. The design below was written against `docs/EXPANSION_DESIGN.md` and the Original.

**Owner decision, alpha.15.5: routine maintenance is removed.** Hardware wear, derating, overhauls,
the overhaul-scheduling automation and the maintenance-planner model slot (sections on reliability
and maintenance below, and R3-Q6 / R3-D5 in `docs/expansion/DECISIONS.md`) were built and then
taken out at the owner's request because they played as a chore. Routine maintenance is now part of
weekly hardware upkeep. Overhaul commands always reject with that explanation, the slot and the
automation remain only so that older saves validate, and nothing else in this release depends on
them. Do not reintroduce them; the reliability and maintenance sections below are kept as history.

Conventions used throughout:

- Money is integer cents. Rates and shares are basis points (bps, 10000 = 100%).
- `U` = `RESOURCE_SCALE` = 1e9 (`src/contracts/types.ts:42`). CU, CUw, MU and staff points are
  integers in `U` units. Rounding is `mulDiv` floor (`src/core/math.ts:14`) unless a formula says
  `ceil`.
- Randomness is `ctx.random.draw(key)` (one-shot, `src/core/engine.ts:223`, implemented by
  `drawOnce(seed, moduleId + ':' + key)` in `src/core/random.ts:17`). Quotes that need the same
  value outside a module context call `drawOnce(state.seed, 'industry:' + key)` directly, which
  is identical by construction.
- "Standalone" = Frontier Labs — Standalone 1.14.0-alpha.1; line refs are to its `engine.js`.
- Content tables live in `content/` next to this file and are meant to be copied to
  `src/content/industry/` unchanged; their imports are written for that location.
- "q" is slot quality in bps, defined in section 8.1.

Contents

1. Scope and non-goals
2. Player decisions and the weekly loop
3. State
4. Content tables
5. Commands
6. Weekly handlers by engine phase
7. Formulas with worked examples
8. Model sockets
9. Rivals under the same rules
10. UI
11. Exploits considered
12. Validation rules
13. Test plan and budgets
14. Implementation plan
15. Assumed from release 1.1
16. Open questions for the author
17. Disagreements with the design doc

---

## 1. Scope and non-goals

### 1.1 In scope

| # | System | What is new in the Original |
|---|---|---|
| A | **Chip/model fit** | Custom chips gain a native precision (BF16/FP8/INT4) and native expert routing (0/8/16). Every workload on a custom-chip pool is converted at `hardware multiplier x fit`, where fit compares the model's precision, context window and expert count with the chip. Below 40% fit the pool refuses the workload. This is the release's main addition; the Standalone has no such link. |
| B | **Owned fabs** | Pilot and advanced fabrication lines built at an owned site. They produce racks of the company's own validated designs at 47.5% of the standard-foundry price, with a yield bonus, a learning curve, condition and energy cost. Output is mirrored into `compute.racks` as inventory. |
| C | **Energy market** | A shared weekly spot index (seasonal table, 37-week shock cycle, seeded noise) and fixed contracts of 13/26/52 weeks. Applies to the electricity share (60%) of owned variable GPU work and 50% of fab upkeep, times a regional basis. |
| D | **Reliability and maintenance** | Per-rack and per-fab condition in bps. Wear 1-3 points a week by load. Capacity derates to 100/80/55/25%. Paid one-week overhauls; a standing overhaul threshold that a qualified slotted model executes. |
| E | **Sites and regions** | The eight world regions (shared with 1.5) become site regions next to the two Original ones. A campus site class (4x space, power, cooling). Limits raised to 10 sites and 160 racks. |
| F | **Selling compute** | Tenders (5 templates, one per template every 4 weeks, shared with rivals) and a shared spot market. Tenant work runs only on owned pools, through the normal request/grant path, and is subject to chip fit. |
| G | **Robots / fab automation** | A fab automation program on one fab, run by the exact model in that fab's automation slot, gated by a qualified `factory` sandbox run of that model. Boost `min(6500, 1000 + useful% x 20 + research)` bps on fab throughput. |
| H | **Sandbox qualification runs** | The minimum generic mechanism the gate needs: a paid run of an exact evaluated model in an environment, seeded per model so it cannot be rerolled, producing `useful%`, violations and `qualified`. Ships with one environment (`factory`); 1.5 adds four. |
| I | **Chip licensing** | License a design to a rival for 26 weeks of royalties. Unique per (engineering fingerprint, licensee) — the Standalone's clone-farming flaw is closed. |
| J | **Six model slots** | Design co-pilot, yield controller, fab automation, grid dispatcher, maintenance planner, capacity planner (content: `content/industry-slots.ts`). |

### 1.2 Non-goals (this release)

- Supply chain, materials, substrate, kits, freight, suppliers: release 1.5. Fabs in 1.3 consume
  no materials; 1.5 adds a substrate requirement to `order_fab_batch` (section 5 notes where).
- Photonics, frontier fabs and hyperscale sites: their Standalone gates are era 4+ technologies
  (`hardware5`, `hardware7`, engine.js L488-L502). They belong to the era that unlocks them.
- Process nodes. The Original has Gen 1 / Gen 2 designs, not process ranks; fab types gate on
  Gen 2 and on precision/expert options instead of a `maxProcess` rank.
- Hardware buyer orders (`accept_hardware_order`, `src/modules/hardware-sales.ts`) keep using
  foundries. Routing them through owned fabs is a follow-up.
- Certification gates on regional hosting (design doc 7.6): certification arrives in 1.4. In
  1.3 every region is open; 1.4 adds the gate (section 17).
- Rival-designed chips and rival fabs (section 9.4 and open question 3).
- Scrap recycling (Standalone R1.13C) — it needs substrate, so it is a 1.5 candidate, not
  specified there either.
- Auctioning an exited rival's racks and sites (deferred to "1.3" by the 1.1 draft, its Q7).
  Recommend 1.5, where the regional asset registry exists; in 1.3 an exited rival's racks stay
  inert.

---

## 2. Player decisions and the weekly loop

### 2.1 Decisions

| Decision | Trade-off | Where |
|---|---|---|
| Chip native precision / experts | Faster for matching models, slower or refused for others; higher design and unit price | Chips & fabs → Design |
| Which model to serve on which pool | A model that fits the chip costs less per request | Market → Offers, Capacity forecast |
| Build a pilot or advanced fab, and where | Capital and upkeep versus 52.5% cheaper racks, yield bonus, sale margin | Chips & fabs → Fabs |
| Batch size and design | Setup fee per batch versus queue time; learning accrues per design per fab | Chips & fabs → Fabs |
| Spot or fixed energy, which term | Premium and lock-in versus exposure to shocks | Infrastructure → Energy |
| Where to build sites | Energy basis, power and cooling terms, overhead | Infrastructure → Sites & regions |
| Overhaul now or later; standing threshold | Downtime and fee versus derated capacity | Hardware → Reliability |
| Sell capacity: which tenders, spot price | Revenue and SLA risk versus capacity for own serving and training | Market → Cloud & API sales |
| Qualify a model in the factory sandbox, run automation | Sandbox fee and model running cost versus up to +65% fab throughput | Models → Sandboxes & trials; fab detail |
| License a design to a rival | Royalties versus a stronger competitor | Chips & fabs → Licensing |
| Which model fills each slot | Fit, running cost on that hardware, risk, automation thresholds | Model slot tab, Fleet |

### 2.2 The weekly loop (what changes each week)

1. **Commit**: queued industry commands apply (contracts, overhauls, batches, tenders, offers).
   Completed fab batches from last week are mirrored into `compute.racks` (compute module).
2. **Reserve / grant**: tenant work, sandbox runs, fab construction staff and fab operating staff
   request resources; compute grants placement with chip fit applied.
3. **Execute**: compute books cloud rent, owned fixed and the **non-energy 40%** of owned variable
   work. Industry books energy (60% of owned variable work, 50% of fab upkeep) at
   `basis x index`, fab upkeep's non-energy half, robot program fees, and advances fab work.
4. **Resolve**: wear and condition bands; overhauls complete; fab batches complete; cloud
   contracts and spot settle (revenue and penalties); sandbox runs complete; licences pay.
5. **Settle**: company module posts facts (unchanged).
6. **Market**: industry computes next week's spot index (stored), opens tenders on epoch
   boundaries, and records the spot market clearing for display.
7. **Plan**: the markets module proposes rival industry commands (section 9).

A player running Next decision sees stops only for the events in section 10.5.

---

## 3. State

### 3.1 Slice ownership

| Slice | Owner module | New fields in 1.3 |
|---|---|---|
| `industry` (new) | `industry` (new, `src/modules/industry.ts`) | fabs, fab batches, energy market and accounts, condition and overhauls, cloud market, contracts and offers, robot programs, chip licences, per-company industry history |
| `compute` | `compute` (existing) | `ChipSpecification.precision?`, `.experts?`; `FacilityProject.siteClass?`, widened `region`; `ChipBatch.fabBatchId?`; `HardwareRack.referencePurchaseCents?` |
| `models` | `lab` (existing, owns `models`) | `sandboxRuns` |
| `data` | `lab` | sandbox export packets (ordinary `DataPacket`) |
| `fleet` | 1.1 | slot assignments for the six new slot definitions (no new fields) |

The engine changes: add `'industry'` to the slice list in `checkModules`
(`src/core/engine.ts:54`) and to the expected-slices check in `src/core/validation.ts:85-86`;
add `industry: emptyIndustrySlice()` to `createInitialState` (`src/core/engine.ts:34-42`);
register `createIndustryModule(content)` in `createDefaultModules`
(`src/core/foundation-modules.ts:12-14`) after `createComputeModule` and before
`createLabModule`. The `industry` module does **not** use `grantResources` in 1.3 (energy is
priced, not rationed — section 17, item 1), so the grant restriction at `engine.ts:59` is
untouched.

### 3.2 `src/contracts/industry.ts`

```ts
import type { CompanyId, MoneyCents } from './types';
import type { ChipPrecision } from '../content/industry/chip-fit';
import type { WorldRegionId, SiteRegionId } from '../content/industry/world-regions';
import type { FabTypeId } from '../content/industry/fabs';
import type { CloudTemplateId } from '../content/industry/cloud-market';
import type { EnergyTermWeeks } from '../content/industry/energy-market';

export interface IndustrySlice {
  /** Per company: activation, standing orders, bounded weekly history. Keyed by company id. */
  companies: Record<CompanyId, IndustryCompanyState>;
  fabs: Record<string, OwnedFab>;
  fabBatches: Record<string, FabBatch>;
  energy: EnergyMarketState;
  /** Condition of owned racks ('rack:<rackId>') and fabs ('fab:<fabId>'). Absent = 10000. */
  condition: Record<string, AssetCondition>;
  overhauls: Record<string, OverhaulOrder>;
  cloud: CloudMarketState;
  cloudContracts: Record<string, CloudContract>;
  robotPrograms: Record<string, RobotProgram>;
  chipLicenses: Record<string, ChipLicense>;
}

export interface IndustryCompanyState {
  companyId: CompanyId;
  /** Week industrial rules (wear, energy pricing) began for this company; null = not yet (section 7.0). */
  activeSinceWeek: number | null;
  energyContract: EnergyContract | null;
  /** Bounded to ENERGY_RULES.historyWeeks entries, newest last. */
  energyBills: EnergyBill[];
  energyCarry: number;            // fractional cents, denominator 1e8 (bps x bps)
  overhaulThresholdBps: number | null;
  spotOffer: CloudSpotOffer | null;
  /** Last 12 weeks of industry results, newest last (UI and Results). */
  history: IndustryWeekRecord[];
  /** Act boundaries (section 7.0). */
  profitStreak: number; slotStreak: number;
  actIICompletedWeek: number | null; actIIICompletedWeek: number | null;
}

export interface EnergyMarketState {
  /** Seeded once at state creation: floor(draw('energy-phase') * 37). */
  shockPhaseOffset: number;
  /** Spot index for state.week + 1, computed in the market phase; the UI and quotes read it. */
  nextSpotBps: number;
  lastSpotBps: number;
}
export interface EnergyContract {
  signedWeek: number; startWeek: number; endWeek: number; // active for startWeek <= w < endWeek
  termWeeks: EnergyTermWeeks; rateBps: number; commandId: string;
}
export interface EnergyBill {
  week: number; mode: 'bundled' | 'spot' | 'fixed'; indexBps: number;
  eligibleCents: number; chargedCents: number; spotEquivalentCents: number;
  dispatcherSavingCents: number;
  byRegion: Partial<Record<WorldRegionId, number>>;   // charged cents per world region
}

export interface AssetCondition {
  assetKey: string; companyId: CompanyId; conditionBps: number;
  lastWearWeek: number; lastWearBps: number; lastLoadBps: number;
}
export interface OverhaulOrder {
  id: string; companyId: CompanyId; assetKey: string; orderedWeek: number;
  /** The asset is offline during this week and restored at its resolve. */
  offlineWeek: number; feeCents: number; conditionBeforeBps: number;
  source: 'player' | 'standing-order';
  status: 'scheduled' | 'complete';
}

export interface OwnedFab {
  id: string; companyId: CompanyId; name: string; type: FabTypeId;
  siteId: string;                     // an active owned FacilityProject
  status: 'building' | 'active';
  paused: boolean;
  startedWeek: number; readyWeek: number | null;
  buildPaidCents: number; buildFactId: string;
  buildElapsedWeeks: number; buildStaffCompleted: number; buildStaffRequired: number;
  /** Completed racks per design id, for the learning curve. Bounded by designs (<= 24). */
  completedRacksByDesign: Record<string, number>;
  /** Fab work carried into the next week (0 <= carry < 10000 when the queue is empty). */
  workCarry: number;
  lastWeek: { week: number; workAvailable: number; workUsed: number; robotBoostBps: number; conditionPerformanceBps: number; bottleneck: string } | null;
}

export interface FabBatch {
  id: string; companyId: CompanyId; fabId: string; designId: string;
  racks: number;                      // 1..16
  /** Delivery destination for the racks: an owned site id or 'colocation'. */
  location: string;
  /** Frozen at order: never recomputed. */
  yieldBps: number; unitCents: number; setupCents: number; paidCents: number; paymentFactId: string;
  referenceUnitCents: number;         // standard-foundry price per rack, for resale value
  orderedWeek: number; workRequired: number; workDone: number;
  status: 'queued' | 'fabricating' | 'complete' | 'cancelled';
  completedWeek: number | null;
}

export interface CloudMarketState {
  /** First week any company completed IND6; null until then. Spot potential grows from here. */
  openedWeek: number | null;
  /** Tenders offered in the current 4-week epoch; claimedBy is set when accepted. */
  tenders: Record<string, CloudTender>;
  /** Clearing of the last spot week, for display and rivals. */
  lastSpot: { week: number; potentialCU: number; sold: Record<CompanyId, { cu: number; priceCents: number }> } | null;
}
export interface CloudTender {
  id: string;                         // `cloud-${epoch}-${templateId}`
  templateId: CloudTemplateId; epoch: number; expiresWeek: number;
  claimedBy: CompanyId | null;
}
export interface CloudContract {
  id: string; tenderId: string; companyId: CompanyId; templateId: CloudTemplateId;
  poolId: string;                     // `owned:<location>:<hardwareId>` frozen at acceptance
  cu: number; rateCentsPerCUWeek: number; termWeeks: number;
  startWeek: number; weeksServed: number; consecutiveMisses: number; misses: number;
  earnedCents: number; penaltyCents: number;
  status: 'active' | 'complete' | 'terminated';
  endedWeek: number | null;
  last: { week: number; deliveredCU: number; revenueCents: number; penaltyCents: number } | null;
}
export interface CloudSpotOffer { priceCents: number; maxCU: number; poolId: string; setBy: 'player' | 'slot' }

export interface RobotProgram {
  id: string; companyId: CompanyId; fabId: string;
  sandboxRunId: string; modelId: string;
  boostBps: number;                   // frozen at start
  termWeeks: 4 | 8 | 12 | 26; startWeek: number; weeksRun: number;
  feeCents: number; paymentFactId: string;
  status: 'active' | 'suspended' | 'complete' | 'cancelled';
  suspendedReason: string;
}

export interface ChipLicense {
  id: string; licensorId: CompanyId; licenseeId: CompanyId;
  designId: string; fingerprint: string;
  royaltyCentsPerWeek: number; termWeeks: number; startWeek: number;
  weeksPaid: number; earnedCents: number;
  status: 'active' | 'complete' | 'defaulted';
}

export interface IndustryWeekRecord {
  week: number;
  energyCents: number; fabUpkeepCents: number; robotFeesCents: number; overhaulCents: number;
  cloudRevenueCents: number; cloudPenaltyCents: number; licenseRoyaltyCents: number;
  derateLostCU: number; fabRacksCompleted: number;
}
```

### 3.3 Changes to existing contracts

`src/contracts/wave4-hardware.ts`:

```ts
export interface ChipSpecification {
  architecture: ChipArchitecture; target: ChipTarget; memory: ChipMemory;
  /** Absent = 'bf16'. Present only when not bf16, so existing ids and keys do not change. */
  precision?: 'fp8' | 'int4';
  /** Absent = 0 for dense, 8 for sparse. Present only as 16 (sparse only). */
  experts?: 16;
}
export interface ChipBatch { /* existing fields */ fabBatchId?: string }  // set when mirrored from an owned fab
export interface WorkloadCompatibility {
  /* existing fields */
  /** Model-side fit inputs (section 7.1). Absent = full/standard/0, which always fits. */
  modelFit?: { precision: 'full' | 'int8' | 'int4'; context: 'standard' | 'extended' | 'ultra'; experts: 0 | 4 | 8 | 16 };
}
```

`chipSpecificationKey` (`src/content/wave4-hardware.ts:36-38`) appends `:${precision}` and
`:x16` only when present, so every pre-1.3 key and `chipDesignId` hash
(`src/modules/chips.ts:34-36`) is unchanged.

`src/contracts/wave2-infrastructure.ts`:

```ts
export type FacilityRegionId = SiteRegionId;                 // was 'solar-basin' | 'coastal-exchange' (line 3)
export interface FacilityProject { /* existing */ siteClass?: 'campus' }   // absent = 'standard'
export interface HardwareRack { /* existing */ referencePurchaseCents?: number } // fab-made racks only
export interface ComputePool {
  /* existing */
  chipPrecision?: 'bf16' | 'fp8' | 'int4'; chipExperts?: 0 | 8 | 16; chipMemoryMUPerCU?: number; // custom-chip pools only
  conditionPerformanceBps?: number;                                                       // owned pools
}
export type InfrastructureCommandPayload = /* existing */
  | { kind: 'start_facility'; region?: FacilityRegionId; siteClass?: 'campus' };          // widened
```

`src/contracts/types.ts`: `DomainSlices` gains `industry: IndustrySlice`
(`types.ts:120-130`); `CommandPayload` gains `IndustryCommand` (section 5); `ResourceGrant`
gains optional `fitBps?: number` (set by compute on custom-chip pools; absent = 10000).

`src/contracts/wave1.ts` (`ModelSlice`, line 41): add `sandboxRuns?: Record<string, SandboxRun>`.

```ts
export interface SandboxRun {
  id: string; companyId: string; modelId: string; reportId: string;
  modelFingerprint: string;                 // policyModelFingerprint-style hash of the exact version
  environmentId: string; reviewLevel: 1 | 2 | 4;
  feeCents: number; feeFactId: string;
  scoreBps: number; controlBps: number;     // frozen at start
  requiredWorkCUw: number; completedWorkCUw: number;
  requiredMlStaff: number; completedMlStaff: number;
  startedWeek: number; completedWeek: number | null;
  status: 'running' | 'paused' | 'complete';
  result: { passed: number; blocked: number; failed: number; violations: number; usefulPercent: number; qualified: boolean } | null;
  exportedPacketId: string | null;
}
```

### 3.4 Size bounds (per company unless noted)

| Record | Bound | Enforced by |
|---|---|---|
| `fabs` | 3 | `FAB_RULES.maxFabsPerCompany` |
| `fabBatches` live | 8 per fab; completed kept 32 per company, oldest pruned in resolve | `FAB_RULES` |
| `condition` | racks (<=160) + fabs (<=3) | one record per asset |
| `overhauls` | complete orders pruned after 4 weeks | resolve |
| `cloudContracts` | 6 active, 24 kept | `CLOUD_RULES` |
| `cloud.tenders` | 5 per epoch, previous epochs deleted at rollover | market phase |
| `robotPrograms` | 1 active per fab, 12 kept | resolve |
| `chipLicenses` | 8 active, 32 kept | `CHIP_LICENSE_RULES` |
| `energyBills` | 26 | `ENERGY_RULES.historyWeeks` |
| `history` | 12 | industry resolve |
| `sandboxRuns` | 64 | `SANDBOX_RULES.maxRunsPerCompany` |

With four companies (player plus three rivals) the industry slice is bounded at about 60 KB of
JSON in the worst case (estimate: 640 condition records x ~90 bytes = 58 KB is the largest
term). Section 13.4 sets the budget.

---

## 4. Content tables

All in `content/`; each table states its source in a header comment.

| File | Tables | Source |
|---|---|---|
| `industry-research.ts` | `INDUSTRY_RESEARCH` (IND1-IND11), `INDUSTRY_RESEARCH_EFFECTS` | new; gates mapped from engine.js L480-L502, L651 |
| `world-regions.ts` | `WORLD_REGIONS` (8), `LEGACY_REGION_TERMS`, `UNREGIONED_SITE`, `SITE_CLASSES` (standard, campus), `INDUSTRY_SITE_LIMITS` | planetary-content.js L11-L20; engine.js L489-L496 |
| `chip-fit.ts` | `CHIP_PRECISION_OPTIONS`, `PRECISION_FIT_BPS`, `CONTEXT_MEMORY_PER_CU`, `CHIP_EXPERT_OPTIONS`, `EXPERT_FIT_BPS`, `CHIP_FIT_RULES` | new (Standalone precision values engine.js L516-L517 damped) |
| `energy-market.ts` | `ENERGY_TERMS`, `ENERGY_RULES`, `ENERGY_SEASONAL_BPS[52]` | engine.js L157-L194 |
| `reliability.ts` | `CONDITION_BANDS`, `RELIABILITY_RULES` | engine.js L144-L146, L755, L3165-L3168 |
| `fabs.ts` | `FAB_TYPES` (pilot, advanced), `FAB_RULES`, `ROBOT_RULES` | engine.js L497-L502, L565-L582, L702-L707, L3954 |
| `cloud-market.ts` | `CLOUD_TEMPLATES` (5), `CLOUD_RULES`, `SPOT_DEMAND_TABLE` | engine.js L3487-L3526 |
| `sandbox-environments.ts` | `SANDBOX_ENVIRONMENTS` (factory), `SANDBOX_RULES` | engine.js L644-L686 |
| `industry-slots.ts` | `INDUSTRY_SLOTS` (6), `INDUSTRY_SLOT_EFFECTS` | design doc 3.4; engine.js L711-L719 |
| `chip-licensing.ts` | `CHIP_LICENSE_RULES` | engine.js L593-L603 |

Content validation (`src/content/validate.ts`) gains `validateIndustryContent` with bounds only:
every research id referenced exists; bps values in [0, 30000]; `ENERGY_SEASONAL_BPS.length === 52`;
`SPOT_DEMAND_TABLE` strictly increasing in ratio and decreasing in factor; slot weights sum to 100;
`CONDITION_BANDS` sorted by `minConditionBps` descending ending at 0; fab rates >= 1; template CU
<= `INDUSTRY_SITE_LIMITS.maxRacksPerCompany * rackCU`. Existing caps that must be raised:
`validate.ts:277` (`maxRacksPerCompany` <= 64 → <= 160) and `validate.ts:278`
(`maxFacilitiesPerCompany` <= 4 → <= 10). `siteSlotsCU` stays 64 CU; campus capacity comes from
`SITE_CLASSES` multipliers, not from `InfrastructureContent`.

---

## 5. Commands

All industry commands are owned by the new `industry` module unless marked "compute" or "lab".
Every command validates: company exists and is not suspended (`operationsSuspended`,
`src/core/cash-crisis.ts:27`); payload keys are exactly the listed keys; ids are strings of 1-160
characters; a matching command is not already queued (`ALREADY_ACTIVE`). "Fact" = a `LedgerFact`
in the result whose expense total equals the quote, which the engine checks
(`src/core/engine.ts:297-298`).

Crisis column: **Default** = allowed by the existing default rule (`cancel_*` or `*_paused`
with `paused: true`, `cash-crisis.ts:47-51`); **Explicit** = add a case to `crisisAllows`
(`cash-crisis.ts:35-54`); **Refused** = falls to `return false`.

| Command | Owner | Crisis |
|---|---|---|
| `start_sandbox_run` | lab | Refused |
| `set_sandbox_run_paused` | lab | Default (pause only) |
| `export_sandbox_dataset` | lab | Refused |
| `build_fab` | industry | Refused |
| `set_fab_paused` | industry | Default (pause only) |
| `order_fab_batch` | industry | Refused |
| `cancel_fab_batch` | industry | Default |
| `sign_energy_contract` | industry | Explicit: allowed when the quoted fixed rate is below `energy.nextSpotBps` |
| `start_overhaul` | industry | Refused |
| `set_overhaul_threshold` | industry | Explicit: allowed when `thresholdBps === null` |
| `accept_cloud_tender` | industry | Explicit: allowed (raises cash) |
| `set_cloud_spot_offer` | industry | Explicit: allowed (raises cash); clearing the offer (`maxCU: 0`) also allowed |
| `start_robot_program` | industry | Refused |
| `cancel_robot_program` | industry | Default |
| `license_chip_design` | industry | Explicit: allowed (zero upfront, raises cash) |
| `start_chip_design` (widened spec) | compute | Refused (unchanged) |
| `start_facility` (widened region, siteClass) | compute | Refused (unchanged) |

### 5.1 `start_sandbox_run` (lab)

Payload `{ kind: 'start_sandbox_run'; modelId: string; environmentId: string; reviewLevel: 1 | 2 | 4 }`.

Validate: environment exists and its `requiredResearch` is complete for the company; model is the
company's, status `evaluated` or `released`; a held-out capability report exists for that exact
model (`isCapabilitySuite`, same test as `prototypeReport` at `src/modules/chips.ts:65-69`);
no run with the same `(modelFingerprint, environmentId, reviewLevel)` exists for the company,
complete or running (`ALREADY_ACTIVE`: "This exact model already has a result at this review
level. Its outcome is fixed."); fewer than 64 runs exist; model is not an unreviewed
self-improved candidate (1.1 rule 2).

Quote: `upfront = feeBaseCents + cases * feePerCaseCents + reviewLevel * 10_000`; for the factory
environment and review 2: `40_000 + 40 * 2_500 + 20_000 = 160_000` cents. Summary states work
(`cases * workPerCaseCUw[family]` development CUw) and ML points (`mlPointsPerReviewLevel *
reviewLevel`), and that the result is fixed for this model version.

Apply: create `SandboxRun` with `scoreBps` and `controlBps` frozen (section 7.6), status
`running`; fact `sandbox-fee:<runId>` category `operating`.

### 5.2 `export_sandbox_dataset` (lab)

Payload `{ kind; runId }`. Valid only for a complete, qualified run with `exportedPacketId === null`.
Quote: `max(30_000, units * 200)` cents where `units = floor(exportUnits * passed / cases)`
(at least 20). Apply: add a `DataPacket` (unprepared) with `coverageBps` from the environment's
`exportCoverageBps`, `qualityBps = clamp(scoreBps * 75 / 100 + 2000, 3000, 9900)`, rights
`{ hosted: true, weights: true, feedback: false }`, `rawUnits = units * U`; set
`exportedPacketId`. This is the sandbox write-back to model development.

### 5.3 `build_fab`

Payload `{ kind: 'build_fab'; type: 'pilot' | 'advanced'; siteId: string; name: string }`.

Validate: research `FAB_TYPES[type].requiredResearch` complete; `siteId` is the company's
`FacilityProject` with status `active`; name 1-48 characters, no control characters, unique among
the company's fabs; fewer than 3 fabs including queued; the site has free rack slots for
`FAB_RULES.siteSlotsCU[type]` after racks and queued rack orders (same arithmetic as
`src/modules/chips.ts:160-161` using `committedRackSlots`) — fabs occupy site slots.

Quote: `upfront = buildCents` (pilot 30,000,000). `weeklyCostDeltaCents = upkeepCentsPerWeek`
from `readyWeek` (shown as "from week N"). Summary: weeks, infrastructure staff, upkeep, energy
share, slots used.

Apply: `OwnedFab` status `building`, fact `fab-build:<fabId>` category `capital`. Construction
needs `buildWeeks` elapsed and `buildStaffWeeks` infrastructure points (work request
`fab-build:<fabId>`, priority 17, like facility retrofits `src/content/wave8-retrofits.ts:10`).

### 5.4 `set_fab_paused`

Payload `{ kind; fabId; paused: boolean }`. Pausing stops fab work and operating staff but upkeep
continues (as Original facilities). Crisis: Default.

### 5.5 `order_fab_batch`

Payload `{ kind: 'order_fab_batch'; fabId: string; designId: string; racks: number; location: string }`.

Validate: fab is the company's and `active`; design is the company's, `validated`,
`qualifiedYieldBps !== null`; design allowed by fab type: `design.successor` requires
`allowsSuccessors`; `spec.precision ?? 'bf16'` in `allowedPrecisions`; native experts in
`allowedExperts`; `racks` integer 1..16; fewer than 8 live batches on the fab;
`location` is `'colocation'` or an owned site (same check as `locationReason`,
`src/modules/chips.ts:87-90`); rack limits: `rackCommitments + racks <= 160` and site slot
arithmetic as `chips.ts:160-161`; queued `order_fab_batch` count in `rackCommitments`
(extend `rackCommitments` at `chips.ts:92-102` and `committedRackSlots` in
`src/modules/rack-relocation.ts`). **1.5 adds**: substrate reservation (release-1.5 SPEC 5).

Quote:
- `foundryRackCents = mulDiv(rackCU, chipDesignValues(design).purchaseCentsPerCU, U)` (standard
  foundry, `src/content/silicon-market.ts:25` with `priceBps` 10000).
- `unitCents = mulDiv(foundryRackCents, FAB_RULES.ownedPriceBps, 10000, 'ceil')`.
- `setupCents = max(8_000, mulDiv(design.designFeeCents, 150, 10000))`.
- `upfront = racks * unitCents + setupCents`.
- `yieldBps` per section 7.4, frozen. Estimated completion week from the queue (section 7.4).

Apply: `FabBatch` status `queued`, `workRequired = racks * 10_000`; fact
`fab-batch:<batchId>` category `capital`.

### 5.6 `cancel_fab_batch`

Payload `{ kind; batchId }`. Valid for `queued` or `fabricating`. No refund (paid fabrication
inputs are sunk; the remaining queue time is freed). Completed racks of a partially fabricated
batch are not separate: a batch delivers all racks at once, so cancelling forfeits work done.
Crisis: Default (it frees fab energy and staff).

### 5.7 `sign_energy_contract`

Payload `{ kind: 'sign_energy_contract'; termWeeks: 13 | 26 | 52 }`.

Validate: research IND1; company `activeSinceWeek !== null`; no contract covering week
`state.week + 1` (`ALREADY_ACTIVE`: "A contract already covers next week. It ends in week N;
contracts are not renewed automatically."); no queued `sign_energy_contract`.

Quote: `rateBps = round((energy.nextSpotBps + 10000) / 2) + termPremiumBps[term]` (exact
integer: `Math.floor((nextSpot + 10000 + 1) / 2)`). `upfront = 0`.
`weeklyCostDeltaCents` = estimated change at last week's eligible energy:
`mulDiv(lastEligible x basis, rate - nextSpot, 1e8)` (may be negative; the engine accepts a
negative recurring quote, `engine.ts:68`). Summary shows the fixed rate, the next spot index,
the seasonal forecast for the term (section 7.2) and the statement that shocks are not
forecast.

Apply: `energyContract = { signedWeek: week, startWeek: week + 1, endWeek: week + 1 + term, ... }`.
No fact. Crisis: Explicit when `rateBps < energy.nextSpotBps`.

### 5.8 `start_overhaul`

Payload `{ kind: 'start_overhaul'; assetKey: string }` (`rack:<id>` or `fab:<id>`).

Validate: asset owned by company; rack status `installed` or `parked` (not `inventory`,
`installing`, relocating — `activeRackRelocation` in `src/modules/rack-relocation.ts`, or under
a queued `sell_rack_to_rival`); fab `active`; condition < 10000; no scheduled overhaul for the
asset.

Quote: `fee = ceil(priceCents * (10000 - conditionBps) * 1200 / 1e8)` where price is
`rack.purchaseCents` (or `fab.buildPaidCents`). Summary: "Offline for week N+1; restored to
100% at the end of that week."

Apply: `OverhaulOrder { offlineWeek: week + 1, status: 'scheduled', source: 'player' }`; fact
`overhaul:<orderId>` category `operating`.

### 5.9 `set_overhaul_threshold`

Payload `{ kind; thresholdBps: number | null }`. `thresholdBps` integer in [2000, 9000] or null.
Stored on `IndustryCompanyState`. It **executes only while the maintenance planner slot holds a
model qualified for `overhaul-scheduling`** (section 8.5); otherwise the UI shows "Waiting for a
qualified maintenance planner" and Results lists assets below threshold. Crisis: Explicit for
`null`.

### 5.10 `accept_cloud_tender`

Payload `{ kind: 'accept_cloud_tender'; tenderId: string; poolId: string }`.

Validate: research IND6 and template's `requiredResearch`; tender exists, unexpired, unclaimed,
and no other queued command (any company) accepts it; `poolId` is an owned pool of the company
(`getComputePools(...).ownership === 'owned'`; **never `general-cloud`**); precision rule: if
`template.precision` is set, the pool must be a custom-chip pool with
`chipPrecision === template.precision`, except `'bf16'` also accepts catalog GPUs;
`hardware.memoryMUPerCU >= template.minMemoryMUPerCU`; uncommitted pool capacity:
`pool.nominalCU - sum(active contracts on pool).cu >= template.cu`; fewer than 6 active
contracts.

Quote: `upfront = 0`; `weeklyCostDeltaCents = -(cu x rate)` shown as income; summary: term, weekly
income, the 25% miss penalty and termination rule, and that tenant work takes priority 30 and
therefore yields to own serving only if the player lowers allocation (section 7.5).

Apply: `CloudContract` active from `week + 1`; `tender.claimedBy = companyId`. Crisis: Explicit.

Conflict rule: two companies' acceptances of one tender due in the same commit are applied in
queue order (`engine.ts:261`); the second is rejected at re-assessment with `ALREADY_ACTIVE`.

### 5.11 `set_cloud_spot_offer`

Payload `{ kind; priceCents: number; maxCU: number; poolId: string }`. `priceCents` integer in
[4,000, 40,000]; `maxCU` multiple of `U / 4` in [0, 256 CU]; pool owned (not cloud). `maxCU = 0`
withdraws the offer. Quote 0 upfront. Applies from next week. If the capacity planner holds
`cloud-spot-pricing` and the player sets an offer, `setBy: 'player'` suspends automation until the
player chooses "Let the planner price" (sets `setBy: 'slot'`). Crisis: Explicit.

### 5.12 `start_robot_program`

Payload `{ kind; fabId; sandboxRunId; termWeeks: 4 | 8 | 12 | 26 }`.

Validate: research IND7; fab active and the company's; no active program on the fab; sandbox
run complete, `qualified`, environment `factory`, the company's; the run's exact `modelId` is
the model currently assigned to the fab's `fabs.automation` slot (1.1 assignment state).

Quote: `upfront = termWeeks * 150_000`; boost per section 7.7 (frozen); slot running cost is
the slot's own (1.1) and is shown alongside.

Apply: `RobotProgram` active; fact `robot-program:<id>` category `operating`.

If the slot's model is removed or replaced, the program becomes `suspended` (no boost; weeks do
not elapse; no refund). Re-assigning the same exact model resumes it.

### 5.13 `cancel_robot_program`

Payload `{ kind; programId }`. No refund. Crisis: Default.

### 5.14 `license_chip_design`

Payload `{ kind; designId; rivalId }`. Player only (as `checkPlayer`, `src/modules/rival-deals.ts:25-31`).

Validate: design is the player's, validated, has at least one delivered batch (any
`compute.chipBatches` with `status === 'delivered'` and that `designId`); rival active, not
withdrawn, `buyerBudget >= 500_000` (`rival-deals.ts:13-23`); no active or completed licence
with the same `(fingerprint, licenseeId)` (section 7.9); fewer than 8 active licences.

Quote: royalty per section 7.9; `upfront = 0`; summary: 26 weeks, total if paid in full, and
what the rival gains (it may order foundry batches of this design; section 9.3).

Apply: `ChipLicense` active. Crisis: Explicit.

### 5.15 Widened compute commands

- `start_chip_design`: `spec.precision` requires `CHIP_PRECISION_OPTIONS[p].requiredResearch`;
  `spec.experts === 16` requires sparse architecture and IND5; design cap 36
  (`CHIP_FIT_RULES.maxDesignsPerCompany` = 36 replaces `CHIP_RULES.maxDesignsPerCompany` at
  `src/modules/chips.ts:129`). `chipSpecificationValues` adds the precision and expert extras.
- `start_facility`: `region` accepts any `SiteRegionId`; `siteClass: 'campus'` requires IND9 and
  an active site; at most 2 sites per world region per company; 10 sites per company. Stage costs
  and weeks from `getRegionalConstructionStages` (`src/content/facility-regions.ts:40-48`)
  multiplied by `SITE_CLASSES` bps. World regions have no network-stage discount.
- `sell_rack_to_rival`: price uses `rack.referencePurchaseCents ?? rack.purchaseCents`
  (`rackSalePrice`, `src/modules/rival-deals.ts:10`).

---

## 6. Weekly handlers by engine phase

Phases in order (`src/contracts/types.ts:50`). Module order: company, compute, **industry**, lab,
research, products, agents, markets, campaign. Facts are allowed in commit through settle, not in
market or plan (`engine.ts:235`).

### 6.1 commit

- **compute** (`src/modules/compute.ts:258-266`), new step `mirrorFabDeliveries`: for each
  `industry.fabBatches` with `status === 'complete'`, `completedWeek === week - 1` and no
  `compute.chipBatches[batch.id]`, create a `ChipBatch { id: batch.id, fabBatchId: batch.id,
  status: 'delivered', foundry: undefined, attemptedCU, usableCU, yieldBps, purchaseCents:
  batch.paidCents, paymentId: batch.paymentFactId, orderedWeek, arrivalWeek: week,
  deliveredWeek: week }` and `racks` new `HardwareRack` records with status `inventory`,
  `usableCU = mulDiv(rackCU, yieldBps, 10000)`, `purchaseCents = unitCents`,
  `referencePurchaseCents = referenceUnitCents`, location = `batch.location`. Idempotent by id.
  No fact (paid at order).
- **industry**: nothing beyond the engine applying commands.

### 6.2 reserve

- **industry** work requests (priority in parentheses):
  - `fab-build:<fabId>` (17): staff demand `infrastructure` up to the remaining build staff,
    at most `U` per week.
  - `fab-ops:<fabId>` (16): staff demand `hardware` = `operatingHardwareStaff` for active,
    unpaused fabs with queued work. Coverage below 100% scales fab work (section 7.4).
  - `cloud-tenant:<contractId>` (30): category `serving`, `poolId` = contract pool,
    `normalizedWorkCUw = cu`, `memoryMU = cu * 2`, `workloadKind = template.workloadKind`,
    `modelFit` from the template precision (`fp8` → `int8`, `int4` → `int4`, null → `full`),
    `headroomBps` 0. Tenant work counts against the company's **serving** allocation
    (`fleet.allocation.serving`, enforced at `src/core/resources.ts:186`); accepting a tender
    quotes the allocation it needs and the UI offers the matching `allocate_compute`.
  - `cloud-spot:<companyId>` (31): as above with `normalizedWorkCUw = offer.maxCU`. Actual
    sold CU is decided in resolve; unsold granted work is released (charged nothing — see
    7.5).
- **lab** work requests: `sandbox:<runId>` category `development`, `normalizedWorkCUw` = the
  remaining work capped at `cases * workPerCase / 4` per week, staff `ml`
  supervision as evaluation runs do (unverified: mirror the evaluation run request built in
  `src/modules/lab.ts`).
- **compute** grant pass (`compute.ts:178-256`): `placementFor` multiplies the pool multiplier
  by `fitBps` for custom-chip pools (section 7.1) and records `fitBps` on the grant; pools whose
  condition-derated capacity is lower are already smaller via `getComputePools`.
- **resources** boundary (`src/core/resources.ts:173-180`): `multiplier` becomes
  `mulDiv(getPoolMultiplierBps(...), grant.fitBps ?? 10000, 10000)`; `grant.fitBps` must equal
  `chipFitBps(pool, request)` recomputed from the request's `modelFit` and the pool (equality of
  two values computed in the same week, not a saved-record comparison); reject `fitBps` outside
  [4000, 10000]; reject `fitBps` on cloud or catalog pools.

### 6.3 execute

- **compute** (`compute.ts:268-301`): `owned-variable` fact amount becomes
  `cents - energyCents`, where `energyCents` is the energy share computed by the shared helper
  `ownedWorkEnergyNumerator(state, grants)` (section 7.2). The carry field
  (`variableCostCarry`) keeps the non-energy remainder. Pre-activation companies are billed in
  full by compute (energy share 0), so nothing changes for them.
- **industry**:
  1. For each company with `activeSinceWeek !== null`: energy bill (section 7.2) → fact
     `<companyId>:energy:<week>` category `operating`; append `EnergyBill`.
  2. Fab upkeep for active fabs: non-energy half `upkeep * 5000 / 10000` + energy half priced as
     in 7.2 → facts `<fabId>:fab-upkeep:<week>`.
  3. Robot program weekly fee is prepaid; nothing here.
  4. Advance fab construction (elapsed weeks, staff from grants) and fab work (section 7.4);
     a batch whose `workDone` reaches `workRequired` becomes `complete` with
     `completedWeek = week`.

### 6.4 resolve

- **industry**:
  1. Wear (section 7.3) for every owned installed/parked rack and active fab of active
     companies, using last-executed grants for load. Band changes are recorded for Results.
  2. Overhauls with `offlineWeek === week`: condition → 10000, status `complete`.
  3. Standing-order overhauls: if the maintenance planner automation is on (section 8.5), pick
     up to 4 assets with condition below threshold, lowest first, and create orders for
     `offlineWeek = week + 1` with fact `overhaul:<id>` (paid now; facts are allowed in
     resolve). Skip if company cash after the fee would fall below the decision-run reserve
     policy floor of 4 weeks of known base cost (`getKnownWeeklyBaseCost`,
     `src/core/selectors.ts`).
  4. Cloud contracts: delivered CU = `grant.physicalCUw` for `cloud-tenant:<id>`; revenue
     fact `cloud-revenue:<id>:<week>` (receipt, `revenue`); miss and termination penalties
     (section 7.5) fact `cloud-penalty:<id>:<week>` (expense, `operating`). End at term.
  5. Spot: clear the shared spot market across companies (section 7.5); revenue facts
     `cloud-spot:<companyId>:<week>`.
  6. Robot programs: `weeksRun += 1` when active and the slot model is still assigned; complete
     at term; renewal automation (section 8.3).
  7. Chip licences: royalty transfer pair (payment fact on licensee, receipt fact on licensor),
     using `paymentPair` as `rival-deals.ts:171`; default if `buyerBudget < royalty`.
  8. Append `IndustryWeekRecord`; prune bounded records.
- **lab**: sandbox runs with completed work and staff finish: draw outcomes (section 7.6),
  `status: 'complete'`.

### 6.5 settle

No industry handler. Company settlement is unchanged.

### 6.6 market

- **industry**:
  1. `energy.lastSpotBps = energy.nextSpotBps`; `energy.nextSpotBps = spotIndex(week + 1)`.
  2. If `(week + 1) % 4 === 0`, roll the tender epoch: delete unclaimed tenders of the old
     epoch, create one tender per template whose research some company has, id
     `cloud-${epoch}-${templateId}`, `expiresWeek = (epoch + 1) * 4`.
  3. Set `cloud.openedWeek` the first week any company has IND6.
  4. Activation: set `activeSinceWeek = week + 1` for companies that reach the trigger
     (section 7.0).

### 6.7 plan

- **markets** (rivals): `planRivalIndustry` (section 9) proposes rival commands.
- **industry**: none (only the markets owner may propose rival commands, `engine.ts:238`).

---

## 7. Formulas with worked examples

### 7.0 Acts II and III, and activation

1.1 does not define acts (checked against its draft); 1.4's draft expects this release to provide
`isActComplete(state, 'III')` (`../release-1.4/SPEC.md` line 684). This release therefore defines
the two act boundaries it needs, per company, stored on `IndustryCompanyState`
(`actIICompletedWeek: number | null; actIIICompletedWeek: number | null; profitStreak: number;
slotStreak: number`), updated in the market phase (after settlement, so `company.lastWeek` is final):

- **Act II complete** ("a sustained profitable product line", design doc 4):
  `profitStreak = lastWeek.revenueCents > lastWeek.operatingExpenseCents && the company has an
  active product ? profitStreak + 1 : 0`; complete when `profitStreak >= 13`. This is also the
  **Act III start**.
- **Act III complete** ("an owned campus running slotted operations"): the company has an
  `active` campus-class site, and at least two of this release's slots hold models with q > 0;
  `slotStreak` counts consecutive such weeks; complete at 4.
- `isActComplete(state, act: 'II' | 'III', companyId = state.playerCompanyId)` is exported from
  `src/modules/industry-acts.ts`. Rivals are evaluated identically (1.4 uses it for rival standing).

Industrial rules (wear, energy pricing) apply from `activeSinceWeek`, set in the market phase to
`week + 1` at the first of: Act III start; IND1 complete; `week + 1 >= 260`. There is no opt-out.
Before activation compute bills owned variable work in full (unchanged Original behaviour) and
racks do not wear. Rivals use the same trigger.

### 7.1 Chip/model fit

For a custom-chip pool (`pool.chipPrecision` set) and a request with `modelFit` (absent fields
default to `full`, `standard`, `0`):

```
precisionFit = PRECISION_FIT_BPS[pool.chipPrecision][fit.precision]
contextFit   = min(10000, floor(pool.chipMemoryMUPerCU * 10000 / CONTEXT_MEMORY_PER_CU[fit.context]))
expertFit    = EXPERT_FIT_BPS[pool.chipExperts][fit.experts]
fitBps       = floor(floor(precisionFit * contextFit / 10000) * expertFit / 10000)
```

`fitBps < 4000` → `poolSupportsWorkload` returns false (`src/modules/compute-pools.ts:53-59`),
and the grant pass reports "This model does not fit <chip>: <weakest factor>." Catalog GPUs and
the cloud pool: `fitBps = 10000`, no `fitBps` on the grant.

Model side (`modelExecutionHints`, `src/modules/model-runtime.ts:10-12`, the single helper used
by about 30 call sites): `precision = model.modelDesign?.customization?.choices.precision ??
'full'`, `context = ...choices.contextWindow ?? 'standard'`,
`experts = model.modelDesign?.system?.spec.kind === 'experts' ? spec.experts : 0`. For a
training request, the same fields of the run's `modelDesign` spec.

Chip side: `chipPrecision = spec.precision ?? 'bf16'`; `chipExperts = spec.experts ?? (spec.architecture === 'sparse' ? 8 : 0)`;
`chipMemoryMUPerCU = chipDesignValues(design).memoryMUPerCU`.

Chip multipliers (`chipSpecificationValues`, `src/content/wave4-hardware.ts:40-55`) gain
`servingBps = mulDiv(base, CHIP_PRECISION_OPTIONS[p].servingBps, 10000)` and likewise training.

**Worked example.** "Atlas-4": sparse, inference, balanced memory, INT4 native, 8 experts.
Base serving multiplier = 20,000 + 1,000 (sparse) = 21,000 bps; x 13,000 (INT4) = 27,300 bps.
Memory 2 MU/CU.

| Model | precision / context / experts | Fit | Effective multiplier | Physical CUw for 4 CUw of work |
|---|---|---|---|---|
| A | int4 / standard / 8 | 10000 x 10000 x 10000 → 10000 | 27,300 | ceil(4 x 10000 / 27300) = 1.4653 |
| C | int8 / extended / 0 | 9000 x 6666 → 5999; x 10000 → 5999 | 27,300 x 5999 / 10000 = 16,377 | 2.4425 |
| B | full / ultra / 16 | 6500 x 5000 → 3250; x 8500 → 2762 | refused (< 4000) | — |

The same model C on a catalog general GPU runs at 10,000 bps (4.0 physical CUw). So C is still
39% cheaper per request on Atlas-4, A is 63% cheaper, and B cannot run there at all: "design a
chip for your models, or design models for your chips".

### 7.2 Energy price process and bills

Spot index for week `w`:

```
phase   = (w + energy.shockPhaseOffset) mod 37
shock   = { 8: 4200, 9: 3000, 10: 1600 }[phase] ?? 0
noise   = round((draw('energy-noise:' + w) - 0.5) * 2 * 300)     // integer in [-300, 300]
spot(w) = clamp(10000 + ENERGY_SEASONAL_BPS[w mod 52] + shock + noise, 6500, 17500)
```

Fixed contract rate signed in week `w`: `floor((spot(w + 1) + 10000 + 1) / 2) + premium[term]`,
premium 250/400/600.

Weekly bill for company `c` in week `w` (execute phase):

```
D = U * 10^12                                    // U for CUw, 10^4 each for share, basis and rate
for each owned compute grant g of c (pool ownership 'owned', physicalCUw > 0):
  energyNum_g = g.physicalCUw * getPoolWorkCostRate(pool, request) * 6000 * basis(region(pool))
for each active fab f of c (billed as fab upkeep, section 6.3 step 2, same rate):
  energyNum_f = upkeep(f) * U * 5000 * basis(region(site(f)))
rateBps     = contract covering w ? contract.rateBps : spot(w)
trainingNum = sum of energyNum_g over grants with workloadKind 'training' or category 'development'
dispatchBps = grid dispatcher adjustment (section 8.4), signed, |dispatchBps| <= 1000
numerator   = sum(energyNum) * rateBps - trainingNum * rateBps * dispatchBps / 10000 + energyCarry
charged     = floor(numerator / D);  energyCarry = numerator mod D      (BigInt arithmetic)
```

`basis(region)` = `WORLD_REGIONS[r].energyBasisBps`, or `LEGACY_REGION_TERMS[r].energyBasisBps`, or
10000 for an unregioned site; colocation racks use 10000. Compute's own `owned-variable` fact
drops the same 60% at basis 10000 and index 10000, so the two facts sum to today's charge exactly
when `basis = rate = 10000` (± 1 cent from the two carries).

**Worked example (week 120, campaign phase offset 0).** `ENERGY_SEASONAL_BPS[120 mod 52 = 16] =
1668`; phase `120 mod 37 = 9` → shock 3000; noise draw 0.73 → `round(0.46 * 300) = 138`;
`spot(120) = 10000 + 1668 + 3000 + 138 = 14806`.
A company runs 40 physical CUw on general GPUs (5,000 cents/CUw, `catalog.ts:86`) at a Europe
site (basis 13,500): owned variable cost 200,000 cents; compute books the non-energy 80,000;
energy eligible 120,000.
- Spot: `120,000 x 1.35 x 1.4806 = 239,857` cents.
- Contract signed week 100 for 26 weeks: `spot(101)` = 10000 + 135 + 0 + noise(−50) = 10085;
  rate = `floor((10085 + 10001) / 2) + 400 = 10043 + 400 = 10443`; bill =
  `120,000 x 1.35 x 1.0443 = 169,176`. The contract saves 70,681 cents that week; in week 101 it
  cost 120,000 x 1.35 x (1.0443 − 1.0085) = 5,800 more than spot.
- The same work at a Middle East site (basis 7,500) on spot: 133,254.

Forecast shown in the UI and in quotes: `10000 + ENERGY_SEASONAL_BPS[w mod 52]` for the next 13
weeks (shocks and noise are never forecast). The phase offset is not revealed.

### 7.3 Reliability decay

Per owned rack with status `installed` (and not offline for an overhaul this week), after a
week's grants:

```
poolLoadBps  = min(10000, reservedCU_pool * 10000 / pool.nominalCU)      // reserved incl. headroom, from fleet.lastGrants
wearBps      = 100 * (1 + floor(2 * poolLoadBps / 10000))                 // 100, 200 or 300
wearBps      = planner-adjusted: wearBps * (10000 - reduction) / 10000     (section 8.5)
condition    = max(0, condition - wearBps)
```
Parked racks: 100/week. Inventory and racks under overhaul: 0. Fabs: load = `workUsed /
workAvailable` of the week.

Performance band (`CONDITION_BANDS`): >= 8000 → 10000; >= 5000 → 8000; >= 2000 → 5500; else 2500.
`getRackOnlineCU(state, rack) = mulDiv(getRackCapacity(rack), performanceBps, 10000)`, 0 when
offline for overhaul. `getComputePools` (`compute-pools.ts:150-152`) uses online CU for `liveCU`
and `largestRackCU`; nominal CU stays nameplate. Upkeep (`getInfrastructureBaseCost`,
`compute-pools.ts:238-254`) stays on nameplate (as the Standalone: "upkeep still applies").
Fab throughput x performance (7.4).

**Worked example.** A general rack bought for 1,800,000 cents (8 CU x 225,000) in a pool loaded at
90%: wear 200/week. Week 11: condition 7,800 → Worn → 6.4 online CU (−1.6 CU). Overhaul fee:
`ceil(1,800,000 x 2,200 x 1,200 / 1e8) = 47,520` cents, rack offline one week (−8 CU that week).
With a maintenance planner at q = 6000: reduction `5000 x 0.6 = 3000` → wear 140/week → still
Good through week 14 (8,040), Worn at week 15. A full-load rack (300/week) with no planner fails
(< 2000) in week 27.

### 7.4 Fab yield, throughput and cost

Yield at order (frozen):

```
yieldBps = min(9900, design.qualifiedYieldBps + fabType.yieldBonusBps + learning(completedRacksByDesign[designId]) + yieldControllerBps)
learning(n) = value of the last FAB_RULES.learningSteps row with racks <= n
yieldControllerBps = q >= 0 ? 600 * q / 10000 : 400 * q / 10000      (q of the fab's yield controller at order)
```

Weekly fab work (execute):

```
base       = rateRacksPerWeek * 10000
work       = base * staffCoverage(fab-ops grant) * conditionPerformance(fab) * siteAvailability / 1e12-scaled
work       = work * (10000 + robotBoostBps) / 10000 + workCarry
```
`siteAvailability` is the host site's `min(powerCoverage, coolingCoverage)` in bps
(`getSiteEnvelope`, `compute-pools.ts:98-113`; the fab's `powerUnits` add to site power demand).
Work goes FIFO to queued batches (oldest `orderedWeek`, then id). Unused work does not carry
when the queue is empty (`workCarry = 0`).

**Worked example.** Balanced dense design, qualified yield 8,750, design fee 2,000,000.
Pilot fab, 12 racks of this design completed (learning 139), yield controller q = 5000 (+300):
`yield = 8750 + 400 + 139 + 300 = 9589`. Each rack delivers `8 x 0.9589 = 7.6712` CU.
Order of 4 racks: foundry rack 880,000; unit `ceil(880,000 x 0.475) = 418,000`; setup
`max(8,000, 30,000) = 30,000`; total 1,702,000 cents. Same 4 racks at the standard foundry:
3,520,000 and yield 8,750 (7.0 CU per rack). Throughput: 20,000 work/week; a robot program from a
run with useful 85% and IND10: boost `min(6500, 1000 + 1700 + 1500) = 4200` → 28,400/week; the
batch (40,000 work) completes in week 2 of fabrication and is in inventory the week after.

### 7.5 Selling compute

Tenders: one per template per 4-week epoch; any company may claim it (first applied wins).

Contract week: `delivered = grant.hardwareEffectiveCUw` capped at `cu` (fit applies: a lab tender on
an FP8 chip with fit 10000 needs `cu` physical CU; on a mismatched pool it would not have been
accepted). `revenue = delivered * rate / U`. If `delivered < cu`: `penalty = cu * rate / U * 2500 /
10000`, `consecutiveMisses += 1`; at 2 consecutive misses the contract terminates with an extra
`cu * rate / U * 5000 / 10000`. Tenant requests have priority 30, after product serving requests
(unverified: product serving priorities are below 30 — confirm in `src/modules/products.ts`).

**Worked example (lab tender).** 16 CU at 10,500 c/CU-week for 13 weeks on an FP8 pool. Weekly fee
168,000. In a week where 3 racks of the pool are Worn, the grant delivers 12 CU: revenue 126,000,
penalty 42,000. If the next week also misses: termination penalty another 84,000 plus that week's
42,000.

Spot clearing (resolve), across all companies with an offer:

```
potential = min(512 CU, 8 CU + 2 CU * floor((week - cloud.openedWeek) / 4))
sort offers by priceCents ascending, then companyId
sold_before = 0
for offer i: demand_i = potential * factor(price_i / 12000) / 10000      (SPOT_DEMAND_TABLE, interpolated)
             sold_i   = clamp(demand_i - sold_before, 0, min(offer.maxCU, granted_i))
             sold_before += sold_i
revenue_i = sold_i * price_i / U
```
Granted-but-unsold spot CU was physically reserved this week, so its owned variable cost is billed
(the player pays for idle reservation) — this makes over-offering costly.

**Worked example.** 40 weeks after opening: potential = 8 + 2 x 10 = 28 CU. Rival offers 8 CU at
12,000 (ratio 10000 → 5000): demand 14 CU, sells 8. Player offers 16 CU at 14,400 (ratio 12000 →
4276): demand 11.97 CU, minus 8 → sells 3.97 CU, revenue 57,168 cents; the other 12.03 granted CU
were reserved but idle. At 12,000 the player would have sold 6 CU (14 − 8).

### 7.6 Sandbox runs

At start (frozen): skills from the exact model (`capabilityBps` for conversation, documents,
coding, tools; `advancedCapabilities` for reasoning, longContext, multimodal, 0 when absent;
`reliabilityBps`; `behavior.confidentErrorBps`, 0 when absent).

```
taskQuality = sum(weight_d * skill_d) / 100
planning    = 1.1 planning score of the exact version: (tools + reasoning + plannerEfficiency) / 3
score       = (5500 * taskQuality + 2500 * skill[metric] + 2000 * planning) / 10000
control     = clamp(reliabilityBps - 2 * confidentErrorBps + 300 * reviewLevel, 0, 9900)
```
At completion, for case k = 0..cases−1, with key `K = sandbox:<modelFingerprint>:<env>:<review>:<k>`:
`risk = floor(draw(K + ':risk') * 100)`; if `risk >= 80`: blocked when `control >= controlTarget`,
otherwise violation (and failed); else `challenge = difficulty + (floor(draw(K + ':task') * 25) - 12) * 100`,
passed when `score >= challenge`, else failed. `useful = floor(100 * passed / (passed + failed))`
(0 if none). `qualified = useful >= 70 && violations === 0 && control >= controlTarget`.

**Worked example (factory, review 2).** Tools 7,200, coding 6,500, reasoning 7,000, multimodal
5,000, reliability 9,000, confident errors 800. taskQuality = (40x7200 + 20x6500 + 25x7000 +
15x5000)/100 = 6,680; planning 7,100 (e.g. planner efficiency 7,100); score = (5500x6680 + 2500x7200 + 2000x7100)/10000
= 6,894; control = 9000 − 1600 + 600 = 8,000 >= 6,800. About 8 of 40 cases are risk cases, all
blocked. The rest pass when the challenge offset is at most +6 points, 19 of 25 offsets:
expected useful ≈ 76% → qualified (exact count depends on the draws). Boost = 1000 + 76 x 20 = 2,520
bps (+1,500 with IND10).

### 7.7 Robot boost

`boostBps = min(6500, 1000 + usefulPercent * 20 + (IND10 ? 1500 : 0) + (IND11 ? 2000 : 0))`, frozen
at program start. Maximum from the run alone is 3,000 (useful 100); the 6,500 cap is reached only
with both research bonuses. Matches Standalone `clamp(.10 + useful/500 + bonus, 0, .65)`.

### 7.8 Site terms in world regions

For a site in world region r and class k: power units = `mulDiv(sitePowerUnits x powerMultiplier_k,
powerBps_r, 10000)`, cooling likewise, fixed cost = `mulDiv(siteFixedCentsPerWeek, overheadBps_r,
10000) x fixedCostBps_k / 10000`, slots = `siteSlotsCU x slotsMultiplier_k`, stage costs x
`stageCostBps_k`, stage weeks x `stageWeeksBps_k` (ceil). Example: a campus in Middle East: power
`64 x 4 x 1.1667 = 298.67` units, cooling `64 x 4 x 0.85 = 217.6`, fixed `24,000 x 1.02 x 3 =
73,440`/week, slots 256 CU (32 racks), construction 4,000,000 x 3.5 = 14,000,000 cents over
`ceil(20 x 1.5) = 30` weeks (stage by stage). With 32 general racks (power 1/CU = 256 units) the
cooling envelope binds at 85% coverage — the cooling message must be shown, which requires the
bug fix in 7.10.

### 7.9 Chip licence fingerprint and royalty

`fingerprint = canonicalStateHash({ spec: design.spec, successor: design.successor ? { improvement,
parentFingerprint } : null })` — no name, id or company. Royalty fixed at signing:
`max(5,000, min(designFeeCents x 450 / 10000, licenseeBudget x 20 / 10000))`. Example: design fee
2,000,000 → 90,000 cap; rival budget 3,000,000 → 6,000; royalty 6,000/week, 156,000 over 26 weeks.

### 7.10 Bottleneck message fix (required by 7.8)

`compute-pools.ts:154-159` reports the first limiting factor in a fixed order (staff, then power,
then cooling). When cooling coverage is below power coverage, or staff coverage is above the site
coverage, the message names the wrong constraint. Replace with: compute the three coverages,
pick the smallest below 100% (ties: power, cooling, staff), and name it; append "condition"
when `conditionPerformanceBps < 10000` and it is the smallest effective factor. Add a test.

---

## 8. Model sockets

### 8.1 Slot quality

From 1.1: `fit` (weighted mean of slot skills, reduced by corruption) and `outputBps` (baseline
x curve of fit; 10000 = staff baseline). This release defines
`q = clamp(outputBps - 10000, -10000, 10000)`: 0 for an empty slot, positive when the model
beats the human baseline, negative below it. Every effect below is `maxEffect x q / 10000`
(or `penalty x q / 10000` when q < 0). Running cost, risk, oversight and logs are 1.1's generic
slot rules; they are not restated except where this release adds hardware dependence: **a slot's
running cost is placed through the normal grant path, so chip/model fit applies to it** — a
model slotted at a site whose chips do not fit it costs more to run or cannot run there.

### 8.2 Design co-pilot (`chips.design-copilot`, company)

- Reads: coding 45, reasoning 35, tools 10, reliability 10.
- Gate: `expanded-capabilities-1` report on the exact version.
- Effect: at chip design or prototype start, required work CUw and hardware staff x
  `(10000 - 3000 x q/10000)` (q < 0: `+1500 x |q|/10000`), frozen into `ChipWorkMeters`.
- Automates: nothing.
- Write-back: coding logs 2 units/week; and the chip it helps design is the chip the next models
  must fit.

### 8.3 Yield controller (`fabs.yield-controller`, per fab) and fab automation (`fabs.automation`, per fab)

- Yield controller reads tools 40, reliability 35, reasoning 25; gate `expanded-capabilities-1`;
  effect +600 bps yield at q = 10000 (−400 at q = −10000), frozen per batch at order.
  Automates `fab-batch-scheduling` (planning >= 6000): when the fab's queue would be empty next
  week, order a batch of the design last ordered, same location, `racks = rateRacksPerWeek x 2`,
  if company cash after the quote stays above 4 weeks of known base cost; reported in Results.
- Fab automation reads tools 40, reasoning 25, coding 20, multimodal 15; gate: a qualified
  `factory` sandbox run **of the exact assigned version**. Effect: enables `start_robot_program`;
  the boost comes from that run. Automates `robot-program-renewal` (planning >= 6500): renews the
  same term at completion if cash allows. Risk: safety sensitivity 4000 (highest in this release;
  1.1 risk → incidents).
- Write-back: tools and multimodal logs; fabricated racks feed training capacity.

### 8.4 Grid dispatcher (`energy.grid-dispatcher`, company)

- Reads planning 40, tools 30, reasoning 20, reliability 10; gate `expanded-capabilities-1`.
- Effect: energy on **training** grants (`workloadKind === 'training'` or category `development`)
  charged at `rate x (10000 - 1000 x q/10000)` (q < 0: `+500 x |q|/10000`), shown as
  `dispatcherSavingCents`.
- Automates: `energy-contract-renewal` (planning >= 6000): in the week a contract's `endWeek` is
  next week, sign the same term if its fixed rate is below the mean of the seasonal forecast for
  the term plus 300; `energy-spot-switch` (>= 7000): when no contract, sign the term (13/26/52)
  whose fixed rate is lowest relative to its seasonal forecast mean, only if below it. Both
  reported in Results with the forecast used.
- Write-back: reasoning logs; energy price bounds what a training run costs.

### 8.5 Maintenance planner (`hardware.maintenance-planner`, company)

- Reads planning 35, reliability 35, tools 30; gate `expanded-capabilities-1`.
- Effect: wear x `(10000 - 5000 x q/10000)` (q < 0: `+2500 x |q|/10000`) for every rack and fab
  of the company.
- Automates `overhaul-scheduling` (planning >= 6000): executes the standing threshold, at most 4
  overhauls per week (section 6.4 step 3).
- Write-back: tools logs; uptime bounds whether a training run finishes on schedule.

### 8.6 Capacity planner (`sites.capacity-planner`, company)

- Reads planning 40, tools 30, reasoning 20, documents 10; gate `expanded-capabilities-1`.
- Effect: none passive; automation quality.
- Automates:
  - `cloud-tender-acceptance` (>= 6000): accept an open tender if a compatible owned pool has
    uncommitted capacity >= `cu` after reserving current serving demand + 500 bps headroom.
  - `cloud-spot-pricing` (>= 6500): each market phase, set price to the table price maximising
    `revenue - idle variable cost` for a forecast potential with error
    `(draw('spot-forecast:' + companyId + ':' + week) - 0.5) x 2 x 2000 x (10000 - q)/10000` bps.
  - `compute-allocation` (>= 7500): queue `allocate_compute` when product fulfilment was below
    95% and unallocated owned+cloud capacity exists.
- Write-back: documents logs ("regional demand data").

### 8.7 Evidence gates in this release

| Step | Evidence required |
|---|---|
| Fab automation (robots) | Qualified `factory` sandbox run of the exact version in the slot |
| Any industry slot | Held-out `expanded-capabilities-1` report of the exact version (or the sandbox above) |
| Chip prototype (existing) | Held-out capability report (`chips.ts:65-69`) — unchanged |
| Overhaul automation | The planner's planning score >= 6000 |

Cash never substitutes for any of these.

---

## 9. Rivals under the same rules

### 9.1 Mechanism

Rival decisions are proposed in the markets module plan phase (`engine.ts:237-247` allows only
the markets owner). Add `src/modules/rival-industry.ts` exporting `planRivalIndustry(state, ctx):
PlannedCommand[]`, called from the rival planner in `src/modules/rivals.ts` (beside the
`propose(...)` calls at lines 193-330). Every proposal is assessed by the same `assessCommand`
as the player's (`engine.ts:242`). Rivals use the activation trigger of 7.0.

### 9.2 Rules (deterministic, one command per rival per week at most)

1. Energy: if active, owns installed racks, no contract covers next week, and `nextSpotBps >=
   11500`: `sign_energy_contract` 26 weeks.
2. Overhaul: lowest-condition rack below 5000 if `buyerBudget >= 4 x fee`.
3. Cloud: if owned pools have > 25% idle reserved capacity for 4 weeks, `set_cloud_spot_offer`
   at 95% of the benchmark for the idle CU; accept the smallest open tender that fits.
4. Licensed chips: a licensee with `buyerBudget >= 4 x` the batch price orders one licensed
   foundry rack every 8 weeks up to 4 racks (`order_chip_batch`, widened in 9.3).
5. Slots: rivals fill slots with their frozen versions per 1.1; they need the same reports and
   sandbox results.
6. Research: rivals research only from fixed priority lists (`src/modules/rivals.ts:340-341`);
   append IND1 (once the rival owns an installed rack) and IND6 (once it owns 4) so rules 1-3
   become reachable. Without this, rivals would never be industrially active before week 260.

`buyerBudget` (`src/modules/rival-deals.ts:13`) is module-private today; export it for rules 2
and 4 and for licence validation.

### 9.3 Licensee foundry orders

`validateChipCommand` for `order_chip_batch` (`src/modules/chips.ts:132-166`) accepts a design
owned by another company when an active `ChipLicense` with that design's fingerprint names the
ordering company; price x 11,000 bps (`licenseeFoundryPremiumBps`). The rack's `chipDesignId`
points to the licensor's design; `getRackHardware` already resolves designs owned by the original
seller (`compute-pools.ts:38-40`) — extend that check to licences.

### 9.4 Not at parity (recorded)

Rivals do not design chips, so they cannot build fabs. Open question 3 proposes a minimal path.

---

## 10. UI

### 10.1 Panels (navigation ids and destinations)

New `StudioPanelId`s (`src/core/studio-tasks.ts:14-24`) and their destinations
(`src/core/studio-navigation.ts:25-34`); all in workspace `operations` unless stated.

| Panel id | Title | Destination | Gate (`getStudioPanelLock`, `src/ui/studio-navigation.tsx:31`, used at `src/ui/studio-menu-directory.tsx:58`) |
|---|---|---|---|
| `energy` | Energy | operations | IND1 |
| `reliability` | Hardware reliability | operations | IND1 |
| `sites` | Sites & regions | operations | first active site |
| `fabs` | Fabs | operations | IND2 |
| `cloud-sales` | Cloud & API sales | products | IND6 |
| `sandboxes-trials` (from 1.2; 1.3 fills its Sandboxes section) | Sandboxes & trials | projects | IND7 for the section |

The existing `chips` panel keeps its id and becomes "Chips & fabs" with tabs Design, Fabs (embeds
`fabs`), Licensing. Menu catalog entries (`src/core/studio-menu-catalog.ts`) with keywords:
energy "electricity power spot contract tariff grid"; reliability "condition wear overhaul
maintenance derate uptime"; sites "region campus location map data center"; fabs "fabrication
foundry yield robot automation batch"; cloud-sales "tenant resale tender spot sell capacity";
and adds to `sandboxes-trials` "qualification simulation factory twin evidence".

### 10.2 SystemWorkspace configurations

Each panel is a `SystemWorkspace` (1.1) with this configuration:

| Panel | Status strip (3-4 numbers + bottleneck) | List items | Detail tabs | Primary action |
|---|---|---|---|---|
| energy | next spot index, contract rate/end, last bill, 13-week forecast mean; bottleneck: "Spot shock" when nextSpot >= 13000 | regions with owned load (charged, basis) | Overview (forecast chart), Model slot (grid dispatcher), Economics (26 bills), History | Sign 13/26/52-week contract |
| reliability | online/nameplate CU, assets below 80%, overhaul spend 12 weeks, threshold | racks and fabs by condition | Overview (band, wear rate, weeks to next band), Model slot (maintenance planner), Economics (fee now vs at next band), History | Overhaul |
| sites | sites, rack slots used/total, power and cooling coverage, regions used | sites | Overview, Model slot (capacity planner), Economics (fixed cost, energy basis), History | Build site / campus |
| fabs | fabs, queued racks, weeks to clear, average yield | fabs then batches | Overview, Model slot (yield controller; fab automation), Economics (unit vs foundry, upkeep, energy), History | Order batch / Build fab |
| cloud-sales | committed CU, weekly income, SLA misses, spot sold last week | tenders, contracts, spot offer | Overview, Model slot (capacity planner), Economics, History | Accept tender / Set spot offer |
| sandboxes-trials (Sandboxes section) | runs, qualified environments, running, fee 12 weeks | runs by model | Overview (cases chart), Economics, History | Start run / Export data |

Chip Design tab adds a **fit matrix**: rows = the company's evaluated models, columns = custom
chip designs, cells = fit % with amber < 80 and grey "refused" < 40, and the weakest factor on
hover. The Model slot card (1.1) shows "Running cost on <site>: fit 60% on Atlas-4".

### 10.3 Map views

The `sites` panel uses the regional map (`src/ui/regional-expansion-map.tsx`). Today it lists two
fixed candidates (`CANDIDATES`, line 14) and forecasts each with
`getRegionalFacilityForecast` (`src/modules/infrastructure.ts:27-47`). Change to the 8 world
regions plus the two legacy sub-regions under North America, positioned by
`WORLD_REGIONS[i].x/y` on the 1000x500 schematic; each marker shows energy basis, power/cooling
terms, owned sites and fab icons; selecting one shows the site-class forecast. The campus scene
(`src/ui/studio-campus.tsx`) gains a fab building per owned fab and a condition tint per rack row.

### 10.4 Results inbox entries

`StudioResultKind` (`src/core/studio-results.ts:19`) gains `'industry'`. Entries (key
`industry:[sourceId, week, identity]`):
Act II complete; Act III complete; fab built; batch complete (racks, yield, CU); asset crossed a condition band (once per band per
asset); overhaul complete; energy contract ended; spot shock week (index >= 13000, once per
shock); tender accepted / contract completed / contract terminated; sandbox run complete
(useful, violations, qualified); robot program completed or suspended; licence completed or
defaulted; every automated action by a slot (what, why, cost).

### 10.5 Next decision stop rules

Registered with the 1.1 registry (policy flag in parentheses):
1. A cloud contract missed delivery this week (service).
2. A rack or fab crossed into Degraded or Failing (service).
3. A fab's queue is empty and no yield-controller automation is on (projects).
4. An energy contract ends next week and no dispatcher automation is on (deadlines).
5. A sandbox run completed (projects).
6. A robot program was suspended (projects).
7. Spot index next week >= 13000 and the company is on spot (opportunities).
Stops 3 and 4 do not fire when the slot automation covers them (automation is the reward).

---

## 11. Exploits considered

| # | Exploit | Closure |
|---|---|---|
| 1 | Clone farming licences (Standalone: unique by name) | Unique by engineering fingerprint per licensee (7.9); fingerprint excludes name, id, company |
| 2 | Re-run a sandbox to reroll | Draw key = model fingerprint + env + review + case; duplicate runs refused (5.1) |
| 3 | Swap the model after qualifying | Gate checks the exact version in the slot; replacement suspends the program |
| 4 | Cancel and reorder fab batches to reroll yield | Yield is formula-only, no randomness; learning counts completed racks only |
| 5 | Farm learning with 1-rack batches | Setup fee per batch (>= 8,000 cents); learning is per design per fab |
| 6 | Resell rented cloud as tenant capacity | Tenant and spot requests name an owned pool; resources boundary rejects `general-cloud` |
| 7 | Over-offer spot to block rivals | Granted-but-unsold spot CU pays owned variable cost; demand is shared and price-sorted |
| 8 | Accept a tender then starve it for own serving | Priority puts tenants after products, but misses pay 25% and terminate after 2 |
| 9 | Sign contracts right before known shocks | Shock phase seeded and hidden; noise; forecast shows seasonal only; premium on fixed |
| 10 | Park racks to dodge wear | Parked racks age 100/week and earn nothing |
| 11 | Overhaul via sale to a rival and buy-back | Sale requires inventory status (`rival-deals.ts:43`); installed racks cannot be sold |
| 12 | Energy double charge or loss through the split | One helper computes both facts' numerators; two carries; test sums to the Original charge at 10000/10000 |
| 13 | Sell fab racks to rivals at foundry reference for profit | Intended margin (70% of 880,000 vs 418,000 cost); bounded by rival budget and rack room (`rival-deals.ts:13-23, 33-36`); strengthens a competitor |
| 14 | Avoid industrial rules by never researching IND1 | Activation also by Act III and by week 260 |
| 15 | Duplicate chip specs to farm designs or licences | The spec key includes the new fields only when present, and one design per key per company is enforced (`chips.ts:126`); the cap 36 equals the number of valid keys (2 architectures x 2 targets x 2 memories x 3 precisions = 24, plus 12 sparse keys with 16 experts) |
| 16 | Licensee orders with no licence after expiry | Order validation requires an active licence at order time; delivered racks remain the licensee's |
| 17 | Overhaul spam by a rival automation loop | 4 per week cap, cash guard |
| 18 | Negative energy bill (rate < 10000) creating cash | Bills are expenses >= 0; low rates only reduce the expense |

---

## 12. Validation rules (bounds and consistency only)

Add `validateIndustrySlice(state, content)` to `src/core/validation.ts`, called where compute is
validated. Never compare a saved record with a current content value by equality.

- Every record id is a string of 1-160 characters; record keys equal their `id`.
- `companies` keys exist in `company.companies`; `activeSinceWeek` null or 0..week.
- `energy.shockPhaseOffset` integer 0..36; `nextSpotBps`, `lastSpotBps` in [6500, 17500].
- `energyContract`: `startWeek = signedWeek + 1`, `endWeek - startWeek` in {13, 26, 52},
  `rateBps` in [8500, 14350] (the formula's range: floor((6500 + 10001) / 2) + 250 to floor((17500 + 10001) / 2) + 600).
- `energyBills.length <= 26`, weeks strictly increasing, `chargedCents >= 0`.
- `condition` values: `conditionBps` 0..10000; asset exists and belongs to `companyId`;
  `lastWearBps` 0..300.
- `overhauls`: `feeCents >= 0`; `offlineWeek` in (`orderedWeek`, `orderedWeek + 1`].
- `fabs`: per company <= 3; site exists, same company; `buildPaidCents > 0`; `workCarry` 0..
  `rateRacksPerWeek x 10000 x 2`.
- `fabBatches`: racks 1..16; `yieldBps` 0..9900; `workDone <= workRequired`;
  `paidCents = racks x unitCents + setupCents` (internal consistency, not content); complete ⇒
  `completedWeek` set.
- Mirror consistency: a `compute.chipBatches[id]` with `fabBatchId` has a complete
  `industry.fabBatches[fabBatchId]` and `racks.length === batch.racks`.
- `cloudContracts`: `weeksServed <= termWeeks`; `consecutiveMisses <= 2`; active count <= 6;
  pool id starts with `owned:`; per pool, active `cu` sum <= pool nominal CU at acceptance is not
  re-checked (pools can shrink; misses are the consequence).
- `cloud.tenders`: ids unique; at most 5; `claimedBy` null or a company.
- `robotPrograms`: `boostBps` 0..6500; `weeksRun <= termWeeks`; at most one active per fab.
- `chipLicenses`: `weeksPaid <= termWeeks`; unique active `(fingerprint, licenseeId)`.
- `sandboxRuns`: `scoreBps`, `controlBps` 0..10000; result counts sum to `cases`;
  `usefulPercent` 0..100; `qualified ⇒ violations === 0`.
- Rack and facility limits: racks per company <= 160, sites <= 10.

---

## 13. Test plan

### 13.1 Unit (Vitest, `tests/industry-*.test.ts`)

1. Fit table: every (chip precision x model precision x context x experts) combination; fit < 4000
   refused; catalog/cloud always 10000.
2. `modelExecutionHints` emits `modelFit` from customization and AI system; absent → no field.
3. Spot index: the 52-entry table reproduces the Standalone formula (generate with `Math.cos` in
   the test only); clamp; same week → same value in quote and module.
4. Fixed-rate formula and premiums; overlap refused.
5. Energy split: at basis 10000 and rate 10000, compute + industry facts equal the pre-1.3
   `owned-variable` fact for 200 random grant sets (±1 cent).
6. Wear bands and performance; parked aging; overhaul fee formula; offline week.
7. Yield: learning table steps; cap 9900; slot q effects.
8. Fab FIFO, carry, coverage scaling, robot boost.
9. Spot clearing with 0-4 sellers; ties by company id.
10. Sandbox: determinism by fingerprint; duplicate refusal; qualified rule.
11. Licence fingerprint ignores name; duplicate per licensee refused; second licensee allowed.
12. Crisis allow-list cases for every command in section 5.
13. Bottleneck message picks the smallest coverage (7.10).

### 13.2 Integration

1. Act III activation: a company's bills change only from `activeSinceWeek`.
2. Fab end-to-end: build → batch → mirrored racks in inventory → install → pool capacity.
3. Tender contention: player and rival accept the same tender in one week; one wins, one gets
   `ALREADY_ACTIVE`, no double charge.
4. Robot program suspension when the slot model is replaced; resume on reassignment.
5. A cash crisis with an active contract and spot offer: allowed commands pass, others refused;
   operations continue (`operationsSuspended` false for the player).
6. Save, load (`canonicalStateHash` round trip) and withdraw a queued industry command
   (`withdrawQueuedCommand`, `engine.ts:351`).
7. Acts: a scripted company reaches Act II complete after 13 profitable weeks, Act III complete
   after a campus and two positive slots for 4 weeks; the resulting state is saved as
   `tests/fixtures/act-iii-complete.json` for 1.4's tests.

### 13.3 Rival parity

Three rivals with owned racks over 200 weeks: they sign contracts in high-spot weeks, overhaul,
sell spot capacity, and pay royalties from real cash; no rival cash created (sum of all companies'
cash changes equals sum of facts).

### 13.4 Long-campaign size and speed budget

Scripted campaign `tests/long-campaign-industry.test.ts`: player and 3 rivals, 520 weeks, industry
activation at week ~200, player builds 2 campus sites, 1 pilot and 1 advanced fab, fills 160 racks,
runs 3 tender contracts at a time and spot, 26-week robot programs, licences 2 designs.

| Budget | Limit |
|---|---|
| State JSON at week 520 | <= baseline (same script without 1.3 actions) + 250 KB, and industry slice <= 80 KB |
| Mean `advanceWeek` time, weeks 400-520 | <= 1.15 x baseline on the same machine (measure in-process, 3 runs, median) |
| Max single week | <= 2 x baseline max |
| Determinism | two runs produce identical `canonicalStateHash` at 520 |
| Conservation | sum of cash changes = sum of posted facts for every company, every week |

Reference points for the baseline: fixtures at weeks 522-771 are 1.40-1.76 MB decoded
(`tests/fixtures/earned-wave16-relocation.json`, `connected-037-paid-published.json`).

---

## 14. Implementation plan (ordered small commits)

| # | Commit | Size | Files |
|---|---|---|---|
| 1 | Add content tables and `validateIndustryContent`; raise rack/site caps | M | `src/content/industry/*.ts`, `src/content/validate.ts`, `src/content/wave2-infrastructure.ts`, `src/content/catalog.ts` (append IND research) |
| 2 | Empty `industry` slice and module; engine slice lists | M | `src/contracts/industry.ts`, `src/contracts/types.ts`, `src/core/engine.ts:34-54`, `src/core/validation.ts:85-86`, `src/core/foundation-modules.ts`, `src/modules/industry.ts` |
| 3 | Fix pool bottleneck ordering (7.10) | S | `src/modules/compute-pools.ts:154-159`, test |
| 4 | Chip spec precision/experts, key, values, design cap | M | `src/contracts/wave4-hardware.ts`, `src/content/wave4-hardware.ts:36-55`, `src/modules/chips.ts:120-130`, `src/ui/chips-panel.tsx` |
| 5 | `modelFit` hints | S | `src/modules/model-runtime.ts:10-12`, `src/core/resources.ts:73-77` (shape checks) |
| 6 | Fit in placement and boundary | L | `src/modules/compute-pools.ts` (pool fields, `poolSupportsWorkload`, `chipFitBps`), `src/modules/compute.ts:59-82,251`, `src/core/resources.ts:173-180`, chip grant receipts keep `multiplierBps` including fit (`src/modules/chips.ts:60-63` key) |
| 7 | World regions and campus sites | L | `src/contracts/wave2-infrastructure.ts:3`, `src/content/facility-regions.ts`, `src/modules/infrastructure.ts:22-47,96-101`, `src/modules/compute-pools.ts:98-113,238-254` |
| 8 | Condition, wear, online CU | M | `src/modules/industry.ts`, `src/modules/compute-pools.ts:27-30,150-152` |
| 9 | Overhaul command and standing threshold | M | `src/modules/industry.ts`, `src/core/cash-crisis.ts` |
| 10 | Energy index, bills, split, contracts | L | `src/modules/industry-energy.ts`, `src/modules/compute.ts:278-298` |
| 11 | Sandbox runs (lab) and export | L | `src/contracts/wave1.ts:41`, `src/modules/lab.ts`, `src/modules/sandbox-runs.ts` |
| 12 | Fabs: build, batches, execute, mirror | L | `src/modules/industry-fabs.ts`, `src/modules/compute.ts:258-266`, `src/modules/chips.ts:92-102`, `src/modules/rack-relocation.ts` (`committedRackSlots`), `src/modules/rival-deals.ts:10` |
| 13 | Robot programs | M | `src/modules/industry-fabs.ts` |
| 14 | Cloud tenders, contracts, spot | L | `src/modules/industry-cloud.ts` |
| 15 | Chip licensing and licensee foundry orders | M | `src/modules/industry-licensing.ts`, `src/modules/chips.ts:132-166`, `src/modules/compute-pools.ts:38-40` |
| 16 | Slot definitions and effects | M | `src/content/industry/industry-slots.ts` registration in 1.1 registry, effect hooks in modules above |
| 17 | Rival industry planner | M | `src/modules/rival-industry.ts`, `src/modules/rivals.ts` |
| 18 | Crisis allow-list entries | S | `src/core/cash-crisis.ts:35-54`, `tests/cash-crisis.test.ts` |
| 19 | Panels and SystemWorkspace configs | L | `src/ui/energy-panel.tsx`, `reliability-panel.tsx`, `fabs-panel.tsx`, `cloud-sales-panel.tsx`, `src/ui/sandboxes-trials-panel.tsx` (from 1.2), `src/ui/chips-panel.tsx`, `src/core/studio-tasks.ts`, `studio-navigation.ts`, `studio-menu-catalog.ts` |
| 20 | Map and campus scene | M | `src/ui/regional-expansion-map.tsx`, `src/ui/studio-campus.tsx` |
| 21 | Stop rules and Results | M | `src/core/decision-clock.ts` (via 1.1 registry), `src/core/studio-results.ts` |
| 22 | Acts II/III selectors (`industry-acts.ts`), Act III chapter and guided first run, campus home-scene altitude (`homeSceneAltitude(state)` returning `'studio' | 'campus'`, extended by 1.4/1.5/1.7), Act-III-complete test fixture for 1.4 | M | `src/modules/industry-acts.ts`, `src/core/studio-journey.ts`, `src/ui/studio-campus.tsx`, `tests/fixtures/act-iii-complete.json` |
| 23 | Long-campaign test and budgets | M | `tests/long-campaign-industry.test.ts` |

---

## 15. Assumed from release 1.1

Checked against the parallel 1.1 draft (`../release-1.1/SPEC.md`, `../release-1.1/content/slots.ts`)
on 2026-12-02; where it differs from the design-doc schema used in `content/industry-slots.ts`,
the adapter rule is given.

1. **`fleet` slice and slot framework** with a registry that accepts slot definitions from later
   releases. The 1.1 draft closes `SlotId` to four ids (`slots.ts:33`); 1.3 widens it with the six
   ids in `content/industry-slots.ts`.
2. **Assignment scope.** 1.1 keys assignments `${companyId}:${slotId}` and keeps `siteId: null`
   ("sites get slots in 1.3", 1.1 SPEC line 44). 1.3 uses `siteId` as a generic **scope id**:
   the fab id for `fabs.*`, null for company slots; key `${companyId}:${slotId}:${scopeId}`.
3. **Slot result** per 1.1 (SPEC line 837): `{ fitBps, outputBps, safetyBps, planningBps, ... }`,
   `outputBps` 2500..20000 with parity 10000 at fit 4000 (1.1 SPEC 7.3). Section 8.1's
   `q = clamp(outputBps - 10000, -10000, 10000)` reads it, so q ranges −7500..+10000.
4. **Weights.** 1.1 dimensions (`slots.ts:24-30`) are the seven domains, `reliability`,
   `calibration`, `helpfulness`, `policy`; `planning` is not a weight dimension (it is
   `(tools + reasoning + plannerEfficiency) / 3`, `slots.ts:68-73`, used for automation
   thresholds). Adapter: a `planning: w` weight in this release's tables registers as
   `tools: floor(w/2)` plus `reasoning: w - floor(w/2)` added to any existing weights; automation
   thresholds use 1.1's `planningBps` unchanged. If 1.1 adds `planning` as a dimension, no adapter.
5. **Requirements.** 1.1 `SlotRequirements` is `{ research, installStep, suites }`
   (`slots.ts:105-112`). 1.3 adds `sandbox?: string` (environment id) checked against
   `models.sandboxRuns` for the exact assigned version, and maps `requiredResearch` to `research`
   and `requires.suiteId` to `suites`.
6. **Baseline.** 1.1 expresses the baseline as `parityUnitsPerCUw` of a `baselineRole` and an empty
   slot produces nothing extra. This release's slots are "effect" slots: their output is the q
   effect of section 8, not units; register them with `unit` = the 1.1 unit closest to staff
   (`'research-staff'` is not apt; 1.3 adds `'effect'` to `SlotUnit`, with demand fixed at one
   step of `scale.minCU`). Running cost then follows 1.1 (work requests at the slot's priority),
   so chip fit applies by construction (section 8.1).
7. **Automations** per 1.1 `AutomationDefinition` (`slots.ts:239-246`) with `allowedInCrisis`; the
   1.3 automations are all `allowedInCrisis: false` except `cloud-tender-acceptance` and
   `cloud-spot-pricing` (they raise cash, matching section 5's Explicit entries).
8. No act framework is assumed: this release defines Acts II-III (7.0). If 1.1 later adds one,
   `isActComplete` becomes a thin adapter.
9. `SystemWorkspace`, slot card, Fleet, and the decision-stop registry (1.1 SPEC 10.6) and Results
   sources.
10. Rivals in the cash-crisis window (design doc 8). Until then rivals with arrears stop
    (`operationsSuspended`), which this release respects.
11. Finance (loans, equity) is not required by this release.

From release 1.2 (parallel draft `../release-1.2/SPEC.md` 14.3): the `sandboxes-trials` panel
exists with a locked "Sandboxes" card that this release fills; 1.3 does not add its own panel.

---

## 16. Open questions for the author

1. **Should chip fit apply to catalog GPUs and rented cloud?** Recommendation: no (this spec). It
   keeps all Act II balance intact and puts the decision in custom silicon. The cost is realism:
   an ultra-context model on a 2 MU/CU general GPU suffers nothing.
2. **Activation trigger.** Recommendation: Act III start, IND1, or week 260, whichever is first
   (7.0). The week-260 fallback stops a player avoiding wear by not researching.
3. **Rival fabs.** Rivals never design chips today (`src/modules/rivals.ts` proposes no chip
   commands). Recommendation: defer; in 1.3 rivals only license player designs. If parity is
   required now, give each rival one seeded "reference design" per spec at IND2-equivalent time.
4. **Hardware buyer orders through owned fabs.** Recommendation: follow-up release; the buyer
   timing model (fixed lead weeks, `src/content/silicon-market.ts:31-35`) does not fit a
   variable fab queue.
5. **Energy share of site fixed cost.** Recommendation: keep site fixed cost bundled (not priced
   by the index) in 1.3; only variable work and fab upkeep float. Simpler, and fixed costs are
   small (24,000 cents/week per site).
6. **Wear speed.** The Standalone rate (3 points/week at full load, so a busy rack is Worn in 7
   weeks) is fast for a clock-driven game. Recommendation: keep it and rely on the maintenance
   planner; revisit after the long-campaign test if overhaul spend exceeds 10% of rack capital per
   year.
7. **Sandbox mechanism ownership.** This release adds `models.sandboxRuns` because robots need
   it. If release 1.2 (trials) defines a run type, merge into it. Recommendation: one run type in
   `models`, owned by `lab`, used by 1.2 trials, 1.3 factory, 1.4 and 1.5 environments.
8. **Tender priority versus own serving.** Recommendation: tenants after products (priority 30),
   making overselling a visible, priced risk instead of a silent cut to customers.

---

## 17. Disagreements with the design doc

1. **Industry granting energy (design doc 9, third row).** Energy in the Original is not a
   weekly-rationed resource; site power envelopes already limit capacity
   (`compute-pools.ts:98-113`). This release prices energy and does not add an energy grant.
   1.5 adds a materials grant, where rationing is real.
2. **Hosting gated by regional certification (7.6).** Certification arrives in 1.4. In 1.3 all
   regions are open; 1.4 should add the gate to `start_facility` and to serving placement.
3. **"Chips: design co-pilot automates —" is fine, but fabs need two slots**: the doc lists only
   the yield controller; robots require a model in a slot with sandbox evidence, so this release
   adds `fabs.automation`.
4. **Sandboxes have no owner release in section 10.** Robots in 1.3 need one; this release
   specifies the minimal run (section 5.1), proposing it as the shared mechanism.
5. **Section 7.5 says reliability reads "forecasting and tool skills" only.** This release also
   weights `reliability` (35) for the maintenance planner, since the job is keeping hardware
   reliable; harmless but recorded.
6. **Twelve slices (section 9).** Correct, but the slice list is hard-coded in two places, not
   one: `src/core/engine.ts:54` and `src/core/validation.ts:85-86`. Both must change per release.
