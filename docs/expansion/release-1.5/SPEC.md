# Release 1.5 — Supply chain and planetary network

> **Status note (alpha.16):** Materials are no longer required. Kits and substrate in regional stock are used automatically for a discount on site, fab and batch prices (`MATERIAL_DISCOUNTS` in `src/content/supply/commodities.ts`); without stock, building and fabrication go ahead at the full price, as before SUP1. Where this spec says construction or fabrication waits for materials, read it as this discount rule. Records already in flight keep the materials they recorded.

Status: alpha.15 implements regional materials and freight. This specification also describes later Expansion 1.5 work. Written against `docs/EXPANSION_DESIGN.md`
(the design doc), the Original at this repository as read on 2026-12-02, and the
release 1.3 spec next to this folder (`../release-1.3/SPEC.md`), on which it builds.

In alpha.15, **Operations → Supply chain** shows the eight regional markets, company stock, and carrier lanes. Completing Regional supply markets (SUP1) opens spot buying and starts material requirements for new construction and fabrication orders. Interregional freight (FRT1) opens dispatch. Existing paid work keeps its saved terms. The first slice uses energy-linked market availability and scheduled restocking. Extraction, supplier ownership and contracts, and planetary construction remain on the Expansion 1.5 roadmap.

Conventions (as 1.3): money is integer cents; rates and shares are bps; `U` = 1e9
(`src/contracts/types.ts:42`); `mulDiv` floor unless `ceil` is stated; randomness is
`ctx.random.draw(key)`, reproduced outside a module context by `drawOnce(state.seed,
moduleId + ':' + key)` (`src/core/random.ts:17`, `src/core/engine.ts:223`). Commodity
quantities, ore, cargo and construction work are integers in plain units (not `U`).
"Standalone" line refs are to its `engine.js`; planetary refs are to `planetary-content.js`.
Content tables are in `content/` and are copied unchanged to `src/content/supply/`; their
imports are written for that location (1.3 tables live in `src/content/industry/`).

**Money conversion for this release** (stated once; every table header repeats it):
Standalone dollars x 25 = Original cents for prices and capital; x 10 for weekly upkeep;
CU and MU outputs / 10. Rationale: a regional data center then costs 2,292 dollars per CU,
against 2,250 for a general rack (`src/content/catalog.ts:86`).

Contents

1. Scope and non-goals
2. Player decisions and the weekly loop
3. State
4. Content tables
5. Commands
6. Weekly handlers by engine phase
7. Formulas with worked examples
8. Model sockets
9. Rivals and suppliers under the same rules
10. UI
11. Exploits considered
12. Validation rules
13. Test plan and budgets
14. Implementation plan
15. Assumed from release 1.1 (and from 1.3 and 1.4)
16. Open questions for the author
17. Disagreements with the design doc

---

## 1. Scope and non-goals

### 1.1 In scope

| # | System | Summary |
|---|---|---|
| A | **Regional markets** | 2 commodities (construction kits, fabrication substrate) x 8 world regions = 16 market rows. Price rises with scarcity and regional disruption. |
| B | **Company stock** | Per company, per region, per commodity, capped. Bought, mined, shipped, consumed. |
| C | **Material requirements** | New site, campus and fab construction need kits in the build region; fab batches need substrate in the fab's region; planetary construction needs kits. Delivered through a new materials request/grant pass. |
| D | **Extraction and refining** | 16 finite deposits shared by the region's supplier and company plants. Company mines and refineries: prepaid capex, 2-week commissioning, separate pause, unit costs tied to the 1.3 energy index. |
| E | **Freight** | 28 lanes, 2,000 slots a week each, shared by both directions and all companies; 1-4 week transit slowed by disruption; kits weigh 20, substrate 1. |
| F | **16 autonomous suppliers** | Persistent firms with treasuries; they pay to mine and refine, mothball when stocked, expand once, can become distressed; 13-week supply contracts; stabilization grants. |
| G | **Equity** | 25/50/75/100% blocks at 110%/90% of an asset valuation; control above 50%; capital contributions; retain/balanced/distribute policies; quarterly dividends. Any company (player or rival) may hold shares. |
| H | **Planetary network** | 10 regional buildings, 3 link types, 4 megaprojects; land slots; regional power, cooling and network balance; outputs: compute pools, research and data points, construction capacity, orbital cargo. |
| I | **Living World** | Per-region access (hook, 10000 in 1.5), disruption from the energy index, seeded regional events and a stability hook; availability scales every regional output; 13-week continuity agreements halve disruption. |
| J | **Slots** | Site operator, freight router, project director; one new automation on the 1.3 capacity planner (continuity renewal). |
| K | **Sandbox environments** | research, logistics, extraction (new), planetary, orbital — on the 1.3 sandbox run. |

### 1.2 Non-goals

- Research eras 4-6 (the design doc puts them in 1.5, section 10). This spec only adds its own
  research entries and says which era each belongs to (`content/planetary-research.ts`). See
  section 17.
- Space destinations, settlements, the singularity (1.7). The two orbital megaprojects and the
  orbital compute array are in scope because they are planetary-network content; their gate
  environment (`orbital`) is defined here.
- World crises and war (1.6). They write the `stabilityBps` and `accessBps` hooks defined here.
- Governments and certification (1.4). If 1.4 restricts a region, it writes `accessBps`.
- Scrap recycling, intermediate components, owned freight fleets, raw-ore transport, prospecting
  (Standalone limitations, LIVING-WORLD-ROADMAP.md lines 154, 164, 179): not ported.
- Supplier-to-supplier competition and firm-specific pricing (Standalone limitation, roadmap
  line 179): one supplier per region and commodity, as the Standalone.

---

## 2. Player decisions and the weekly loop

### 2.1 Decisions

| Decision | Trade-off | Where |
|---|---|---|
| Buy spot or sign a supplier contract | Locked 90% price and a weekly quota for an upfront fee versus spot exposure | Supply chain → Markets |
| Mine and refine yourself, and where | Capex and operating cost versus scarce, rising spot prices; deposits are finite and shared | Supply chain → Extraction |
| Ship from a cheaper region | Freight fee and transit weeks versus local scarcity | Supply chain → Freight |
| Standing reorder points | Automation (with a qualified freight router) versus cash tied up in stock | Supply chain → Stock |
| Buy shares; take control; set dividend policy | Capital and valuation premium versus dividends, supply security and a slot to put a model in | Company → Finance → Holdings |
| Rescue a distressed supplier | A grant with no ownership versus losing that region's supply | Supply chain → Suppliers |
| Where to build planetary assets | Land, utilities, energy basis, disruption risk | World → Map |
| Utilities versus output | A data center starved of cooling delivers less; support buildings cost land and upkeep | World → Map, region detail |
| Megaproject: which, where, when | Huge capital and upkeep versus planetary compute, science and cargo | World → Map → Megaprojects |
| Continuity agreements | Fee versus halving disruption losses in a region | World → Map, region detail |
| Which model runs each operation | Fit, cost, risk, and whether it unlocks automation | Model slot tabs, Fleet |

### 2.2 The weekly loop

1. **Commit**: commands apply (purchases move stock immediately; freight departs; trades settle).
2. **Reserve**: world requests construction compute and ML staff and **materials**; industry
   requests extraction staff; compute requests unchanged.
3. **Grant**: company (staff), compute (work), **industry (materials)** grant in that order.
4. **Execute**: world advances construction and books planetary upkeep and grid energy; industry
   runs extraction (alternating first access with the supplier), supplier production and costs,
   freight progress, deliveries.
5. **Resolve**: supplier settlement and expansion; contract quota reset; quarterly dividends;
   construction completion; asset outputs recorded for next week.
6. **Settle**: company module posts all facts (one ledger).
7. **Market**: world computes next week's regional snapshot (events, disruption, availability,
   agreements expiry) — held constant through the next week, as the Standalone
   ("The operating snapshot is held constant through a turn", roadmap line 18); industry
   recomputes displayed prices.
8. **Plan**: markets proposes rival commands (section 9).

---

## 3. State

### 3.1 Slice ownership

| Slice | Owner | 1.5 fields |
|---|---|---|
| `industry` (1.3) | `industry` | markets, deposits, suppliers, company stocks, extraction plants, shipments, lane departures, supplier contracts, equity holdings, reorder points, material events |
| `world` (1.4, or created here) | `world` (`src/modules/world.ts`) | regions (operating snapshot), events, continuity agreements, planetary assets, links, constructions, planetary plans, regional outputs |
| `compute` | `compute` | `FacilityProject.materials?` (kit claim state) |
| `models` | `lab` | new sandbox environments only (content) |

Engine changes:
- If 1.4 has not added `world`, add it to the slice lists in `src/core/engine.ts:54` and
  `src/core/validation.ts:85-86`, to `createInitialState`, and register `createWorldModule` after
  `createIndustryModule` in `src/core/foundation-modules.ts:12-14`.
- **Materials grant pass** (design doc 9, third row): `ResourceFrame`
  (`src/contracts/types.ts:136`) gains `materialRequests: MaterialRequest[]` and
  `materialGrants: MaterialGrant[]`; `DomainResult` (`types.ts:151`) gains both optional arrays;
  `collectResourceResult` (`src/core/resources.ts:40-216`) validates them (section 6.2);
  `checkModules` (`engine.ts:59`) allows `grantResources` for owners of `company`, `compute` or
  `industry`; `engine.ts:250` keeps company first, then compute, then industry (sort by a fixed
  rank instead of the current boolean).

```ts
export interface MaterialRequest { id: string; companyId: string; region: WorldRegionId; kind: CommodityId; quantity: number; priority: number; consumerId: string }
export interface MaterialGrant { requestId: string; quantity: number }   // 0 or the full quantity
```

### 3.2 `industry` slice additions (`src/contracts/supply.ts`)

```ts
export interface SupplySliceFields {
  supply: {
    /** First week any company activated supply (section 7.0); null until then. Markets are static before. */
    openedWeek: number | null;
    /** Key `${region}:${kind}`; 16 rows. */
    markets: Record<string, MarketRow>;
    deposits: Record<string, DepositState>;
    suppliers: Record<string, SupplierState>;   // key = supplier id
    /** Key `${companyId}:${region}:${kind}`. Absent = 0 stock. */
    stocks: Record<string, CompanyStock>;
    /** Key `${companyId}:${region}:${kind}`. */
    plants: Record<string, ExtractionPlant>;
    shipments: Record<string, Shipment>;
    /** Lane departures this week, reset in commit before commands apply. */
    departures: { laneId: string; shipmentId: string; weight: number; capacity: number }[];
    contracts: Record<string, SupplierContract>;   // key = `${supplierId}:${companyId}`
    reorderPoints: Record<string, ReorderPoint>;   // key as stocks
    events: SupplyEvent[];                          // <= 120, newest last
    companies: Record<string, { activeSinceWeek: number | null; lastExtractionExpenseCents: number }>;
  };
}

export interface MarketRow {
  region: WorldRegionId; kind: CommodityId;
  stock: number;                 // supplier's finished goods on the market, 0..capacity
  received: number; soldToCompanies: Record<string, number>;   // cumulative, for receipts
  lastRestock: number; lastPriceCents: number;
}
export interface DepositState {
  region: WorldRegionId; kind: CommodityId;
  initialUnits: number;          // reserve at creation (stored, so validators never read content)
  remainingUnits: number;        // finite, shared
  publicRaw: number;             // supplier ore buffer
  extractedByPublic: number; extractedByCompanies: number;   // cumulative
}
export interface SupplierState {
  id: string; region: WorldRegionId; kind: CommodityId;
  seedCashCents: number;         // endowment at creation (stored)
  cashCents: number;
  revenueCents: number; contractFeeCents: number; aidCents: number; injectedCents: number;
  operatingCents: number; capitalCents: number; distributedCents: number;   // cumulative
  unitsSold: number; salesAtLastTick: number;
  expansion: { orderedWeek: number; feeCents: number; remainingWork: number; completedWeek: number | null } | null;
  /** Equity: holder company id -> percent (25-step). Outside holders own 100 - sum. */
  stakes: Record<string, number>;
  policy: 'retain' | 'balanced' | 'distribute';
  equityEvents: EquityEvent[];   // <= 24
  last: SupplierWeek | null;
  status: 'operating' | 'stocked' | 'distressed' | 'insolvent' | 'exhausted';
}
export interface SupplierWeek { week: number; openingCashCents: number; sales: number; overheadCents: number; capitalCents: number; productionCostCents: number; extracted: number; refined: number; closingCashCents: number }
export type EquityEvent =
  | { type: 'buy' | 'sell'; week: number; companyId: string; shares: number; amountCents: number; valueCents: number }
  | { type: 'fund'; week: number; companyId: string; amountCents: number }
  | { type: 'policy'; week: number; companyId: string; policy: 'retain' | 'balanced' | 'distribute' }
  | { type: 'dividend'; week: number; amountCents: number; paid: Record<string, number> };

export interface CompanyStock { companyId: string; region: WorldRegionId; kind: CommodityId; units: number; purchased: number; extracted: number; shippedIn: number; shippedOut: number; consumed: number }
export interface ExtractionPlant {
  companyId: string; region: WorldRegionId; kind: CommodityId;
  mine: PlantStage | null; refinery: PlantStage | null;
  rawUnits: number; extracted: number; refined: number; expenseCents: number;
  last: { week: number; extracted: number; refined: number; costCents: number; bottleneck: string } | null;
}
export interface PlantStage { orderedWeek: number; feeCents: number; remainingWork: number; completedWeek: number | null; paused: boolean }
export interface Shipment {
  id: string; companyId: string; from: WorldRegionId; to: WorldRegionId; kind: CommodityId; quantity: number;
  laneId: string; weight: number; feeCents: number; work: number; remainingWork: number;
  departedWeek: number; arrivedWeek: number | null; purpose: 'stock' | 'consumer';
  /** Rival prepaid expansions carry the consumer id (section 9.2). */
  consumerId: string | null;
}
export interface SupplierContract { supplierId: string; companyId: string; signedWeek: number; expiresWeek: number; spotAtSigningCents: number; unitCents: number; weeklyQuota: number; feeCents: number; usedWeek: number; usedUnits: number; savedCents: number }
export interface ReorderPoint { companyId: string; region: WorldRegionId; kind: CommodityId; reorderAt: number; orderUpTo: number }
export interface SupplyEvent { week: number; kind: 'purchase' | 'consume' | 'ship' | 'deliver' | 'extract'; actor: string; region: WorldRegionId; commodity: CommodityId; quantity: number; unitCents: number; ref: string | null }
```

`IndustrySlice` (1.3) gains `supply: SupplySliceFields['supply']`.

### 3.3 `world` slice additions (`src/contracts/world.ts`)

```ts
export interface WorldPlanetaryFields {
  regions: Record<WorldRegionId, RegionSnapshot>;
  regionEvents: RegionEvent[];                       // <= 40, newest last
  agreements: Record<string, ContinuityAgreement>;   // key `${companyId}:${region}`
  assets: Record<string, PlanetaryAsset>;
  links: Record<string, PlanetaryLink>;
  constructions: Record<string, PlanetaryConstruction>;
  plans: Record<string, PlanetaryPlan>;              // key = company id
  /** Computed in resolve for next week's use by compute/company/world readers. Key `${companyId}:${region}`. */
  outputs: Record<string, RegionalOutput>;
}
export interface RegionSnapshot {
  id: WorldRegionId; week: number;                 // the week this snapshot governs
  accessBps: number;                               // hook, 10000 in 1.5
  stabilityBps: number;                            // hook, 10000 in 1.5
  eventId: string | null; eventLossBps: number; energyLossBps: number; crisisLossBps: number;
  disruptionBps: number;                           // sum, capped 2000
  availabilityBps: number;                         // unprotected
}
export interface RegionEvent { id: string; region: WorldRegionId; kind: string; startWeek: number; endWeek: number; severityBps: number }
export interface ContinuityAgreement { companyId: string; region: WorldRegionId; signedWeek: number; throughWeek: number; feeCents: number }
export interface PlanetaryAsset {
  id: string; companyId: string; itemId: string; kind: 'building' | 'project'; region: WorldRegionId;
  commissionedWeek: number; paidCents: number; mothballed: boolean;
}
export interface PlanetaryLink { id: string; companyId: string; linkId: 'fiber' | 'grid' | 'orbital'; regionA: WorldRegionId; regionB: WorldRegionId; commissionedWeek: number; paidCents: number }
export interface PlanetaryConstruction {
  id: string; companyId: string; target: { kind: 'building' | 'project'; itemId: string; region: WorldRegionId } | { kind: 'link'; linkId: string; regionA: WorldRegionId; regionB: WorldRegionId };
  feeCents: number; feeFactId: string; work: number; workDone: number; landSlots: number;
  kitsRequired: number; kitsGrantedWeek: number | null;
  cargoPerWorkBps: number;
  startedWeek: number; paused: boolean; status: 'awaiting-materials' | 'building' | 'complete' | 'cancelled';
  last: { week: number; work: number; limit: string } | null;
  source: 'player' | 'plan';
}
export interface PlanetaryPlan { companyId: string; region: WorldRegionId; focus: 'compute' | 'science' | 'industry'; budgetCents: number; remainingCents: number; weeklyCapCents: number; reserveCents: number; lastOrderWeek: number | null }
export interface RegionalOutput {
  companyId: string; region: WorldRegionId; week: number;
  ratioBps: number; limit: 'power' | 'cooling' | 'network' | 'continuity' | 'none';
  cu: number; memoryMU: number; researchPoints: number; dataPoints: number; constructionWork: number; orbitalCargo: number;
  powerSupply: number; powerDemand: number; cooling: number; coolingDemand: number; network: number; networkDemand: number;
  gridImport: number; upkeepCents: number;
}
```

### 3.4 Changes to 1.3 / existing records

- `FacilityProject` (`src/contracts/wave2-infrastructure.ts`): `materials?: { region: WorldRegionId; kits: number; grantedWeek: number | null }`
  set at `start_facility` for companies with supply active; construction does not progress until
  `grantedWeek !== null`.
- `OwnedFab` (1.3): `materials?: { kits: number; consumedWeek: number }` (kits taken from stock at
  `build_fab`, since industry owns both).
- `FabBatch` (1.3): `substrate?: { region: WorldRegionId; units: number }`.

### 3.5 Size bounds

| Record | Bound |
|---|---|
| markets, deposits, suppliers | exactly 16 each |
| stocks, plants, reorder points | <= 16 per company |
| shipments live | 16 per company, 64 total; completed kept 40 |
| contracts | <= 16 per company (one per supplier) |
| equity events | <= 24 per supplier |
| supply events | <= 120 |
| world assets | <= 96 per company; links <= 28 per company; constructions live <= 4 per company |
| region events | <= 40 |
| outputs | <= 8 per company |

Estimated worst case with 4 companies: industry supply fields ~110 KB, world planetary fields
~90 KB (assets 384 x ~140 bytes = 54 KB is the largest term).

---

## 4. Content tables

| File | Tables | Source |
|---|---|---|
| `commodities.ts` | `SUPPLY_TYPES`, `SUPPLY_RULES`, `MATERIAL_REQUIREMENTS` | engine.js L936-L946, SUPPLY_TYPES dump |
| `deposits.ts` | `EXTRACTION_GEOLOGY`, `DEPOSITS` (16, generated), `EXTRACTION_RULES` | engine.js L962-L969 |
| `suppliers.ts` | `SUPPLIERS` (16, generated), `SUPPLIER_RULES` | engine.js L971-L1000 |
| `freight.ts` | `FREIGHT_LANES` (28, generated), `FREIGHT_RULES` | engine.js L1066-L1094; planetary-content.js x/y |
| `equity.ts` | `EQUITY_RULES` | engine.js L1003-L1022 |
| `planetary.ts` | `PLANETARY_BUILDINGS` (10), `MEGAPROJECTS` (4), `PLANETARY_LINKS` (3), `PLANETARY_RULES` | planetary-content.js L31-L48; engine.js L878-L882, L1170-L1238 |
| `living-world.ts` | `LIVING_WORLD_RULES` | engine.js L895-L896, L1131-L1158 |
| `sandbox-environments-1-5.ts` | `SANDBOX_ENVIRONMENTS_1_5` (5) | engine.js L644-L651 |
| `supply-slots.ts` | `SUPPLY_SLOTS` (3), `CAPACITY_PLANNER_AUTOMATION_1_5`, `SUPPLY_SLOT_EFFECTS` | design doc 3.4, 7.7, 7.12 |
| `planetary-research.ts` | `PLANETARY_RESEARCH` (16) | new; pc-* gates mapped |

`WORLD_REGIONS` comes from `../release-1.3/content/world-regions.ts` and is not duplicated.

`validateSupplyContent` / `validatePlanetaryContent` (bounds only): exactly 16 deposits and
suppliers, one per (region, kind); 28 lanes covering every unordered pair once; ore ratios >= 1;
reserves > 0; prices > 0; research ids exist; environments referenced exist; slot weights sum to
100; megaproject `regionalCount` <= 8; land slots of every item <= the smallest region's slots
that can host it (28).

---

## 5. Commands

Common validation as 1.3 section 5 (company exists, not suspended, exact keys, no duplicate
queued). Crisis: **Default** (`cancel_*`, `*_paused` with `paused: true`,
`src/core/cash-crisis.ts:47-51`), **Explicit** (new case in `crisisAllows`, `cash-crisis.ts:35-54`),
**Refused**.

| Command | Owner | Crisis |
|---|---|---|
| `buy_materials` | industry | Refused |
| `dispatch_freight` | industry | Refused |
| `set_reorder_point` | industry | Explicit when `reorderAt === null` |
| `commission_extraction` | industry | Refused |
| `set_extraction_paused` | industry | Default |
| `sign_supplier_contract` | industry | Refused |
| `stabilize_supplier` | industry | Refused |
| `trade_supplier_equity` | industry | Explicit when `side === 'sell'` |
| `contribute_supplier_capital` | industry | Refused |
| `set_supplier_policy` | industry | Explicit (no cost) |
| `start_planetary_construction` | world | Refused |
| `set_planetary_construction_paused` | world | Default |
| `cancel_planetary_construction` | world | Default |
| `set_planetary_asset_paused` | world | Default (mothball) |
| `retire_planetary_asset` | world | Explicit (cuts cost; irreversible) |
| `sign_continuity_agreement` | world | Refused |
| `set_planetary_plan` | world | Explicit when `budgetCents === 0` |

### 5.1 `buy_materials`

Payload `{ kind: 'buy_materials'; region: WorldRegionId; commodity: CommodityId; quantity: number; useContract: boolean }`.

Validate: supply active for the company (section 7.0); research SUP1; `quantity` integer
1..100,000; `quantity <= market.stock` minus units already reserved by queued purchases of all
companies for that row; `stock.units + inbound shipments to that region + quantity <=
companyStorageUnits`; with `useContract`: an active contract with the supplier and `quantity <=
weeklyQuota - usedUnits` this week.

Quote: `unit = useContract ? contract.unitCents : spotPrice(region, kind)` (section 7.1);
`upfront = unit * quantity`. The spot price is the price at quote time; at apply the price is
re-read and the command is rejected if it rose (`NOT_READY`, "The price changed; review the new
quote"), never silently charged more.

Apply: `market.stock -= quantity`; company stock `+= quantity`; supplier `cashCents +=` amount,
`revenueCents +=` amount, `unitsSold += quantity`; contract `usedUnits`, `savedCents += (spot -
unit) * quantity`; fact `materials:<commandId>` (expense, `operating`); supply event.

### 5.2 `dispatch_freight`

Payload `{ kind; from; to; commodity; quantity }`. Validate: FRT1; `from !== to`; quantity integer
>= 1 with `weight = quantity * weightPerUnit <= laneCapacity - laneUsedThisWeek` (section 7.4);
`quantity <= stock(from)`; destination storage incl. inbound; company live shipments < 16 and
total < 64. Quote: fee (7.4), transit estimate at the current availability. Apply: stock(from)
`-= quantity`, `shippedOut`; `Shipment` with `remainingWork = transitWeeks * 10000`; departure
record; fact `freight:<shipmentId>` (expense, `operating`).

### 5.3 `set_reorder_point`

Payload `{ kind; region; commodity; reorderAt: number | null; orderUpTo: number }`. Validate
`0 <= reorderAt < orderUpTo <= companyStorageUnits`. Stored; executed only by a freight router
holding `reorder-points` (section 8.3). Crisis: Explicit for null.

### 5.4 `commission_extraction`

Payload `{ kind; region; commodity; stage: 'mine' | 'refinery' }`. Validate: EXT1; the stage is
not already ordered for this company/region/commodity; for a mine, `deposit.remainingUnits > 0`;
fewer than 16 plants. Quote: `deposit.mineCapexCents` or `refineryCapexCents`. Apply:
`PlantStage { remainingWork: 20000 }`; fact `extraction-capex:<company>:<region>:<kind>:<stage>`
(expense, `capital`). Commissioning advances by the region's availability each week (7.2).

### 5.5 `set_extraction_paused`

Payload `{ kind; region; commodity; stage; paused }`. A paused stage produces nothing and costs
nothing (Standalone: stages pause separately). Crisis: Default.

### 5.6 `sign_supplier_contract`

Payload `{ kind; supplierId }`. Validate: SUP1; no active contract between this company and
supplier; supplier cash > 0 (status not insolvent). Quote (7.5): `unit = max(1, floor(spot *
9000/10000))`, `quota = baseRestockPerWeek`, `fee = quota * max(1, spot - unit)`. Apply: supplier
`cashCents += fee`, `contractFeeCents += fee`; contract `expiresWeek = week + 13`; fact. Contracts
are non-exclusive: the supplier may sign one per company.

### 5.7 `stabilize_supplier`

Payload `{ kind; supplierId }`. Valid when supplier cash < 25% of its stabilization fee. Upfront
`stabilizationFeeCents`. Supplier `cashCents +=`, `aidCents +=`. No ownership is conferred.

### 5.8 `trade_supplier_equity`

Payload `{ kind; supplierId; shares: 25 | 50 | 75 | 100; side: 'buy' | 'sell' }`. Validate: EQ1;
buy: `sum(stakes) + shares <= 100`; sell: `stakes[company] >= shares`. Quote: valuation (7.6);
buy `ceil(value * shares * 11000 / 1e6)`; sell `floor(value * shares * 9000 / 1e6)`. Apply: buy
→ expense fact `equity-buy:<commandId>` (`capital`); sell → receipt fact `equity-sell:<commandId>`
(`capital`); stakes updated; if no holder now exceeds 50%, `policy = 'balanced'`. Supplier cash is
unchanged (the counterparty is the outside market). Crisis: Explicit for sell.

### 5.9 `contribute_supplier_capital`

Payload `{ kind; supplierId }`. Controller only (`stakes[company] > 50`). Upfront =
`turnoverCents`. Supplier cash and `injectedCents` increase; no shares issued.

### 5.10 `set_supplier_policy`

Payload `{ kind; supplierId; policy }`. Controller only; policy differs from current. Zero cost.

### 5.11 `start_planetary_construction`

Payload `{ kind; target: { kind: 'building' | 'project'; itemId; region } | { kind: 'link'; linkId; regionA; regionB } }`.

Validate (port of `planetQuote`, Standalone L1212-L1238, minus cash-only gates):
- research of the item; at least one ML staff point available (`getWorkforce(...).capacity.ml > 0`);
- building/project: free land = `landSlots(region) - used - reserved by live constructions >= item.landSlots`;
- project: `onePerCompany` (not built, not under construction for this company);
  regions with at least one company asset or active site `>= regionalCount`;
  **evidence**: the company's `megaprojects.project-director` slot holds a model whose qualified
  sandbox run in `item.evidence` exists (1.3 `models.sandboxRuns`) — and for the orbital pair, the
  same model also holds a qualified `planetary` run;
- building with `evidence` (laboratory, robotics, orbital port, orbital compute): a qualified run
  in that environment by any of the company's models (the building is operated by a team, not a
  slot; the run proves the operating procedure);
- items with `cargoPerWorkBps > 0`: region currently produces orbital cargo (`outputs` > 0);
- link: distinct regions; both have an asset; no existing link of that type between them; orbital
  links need an orbital port at both ends;
- live constructions < 4.

Quote: building/project `fee = mulDiv(price, overheadBps(region), 10000)`; link `fee =
price * (overheadA + overheadB) / 2 / 10000 * linkDistanceBps / 10000`, `work = ceil(work *
linkDistanceBps / 10000)`; kits `= ceil(work / 100)` when supply is active; estimated weeks
(7.8). Apply: construction `status: 'awaiting-materials'` (or `'building'` when supply inactive
for the company); fact `planetary:<id>` (expense, `capital`).

### 5.12 Other world commands

- `set_planetary_construction_paused { constructionId; paused }`: paused constructions request
  nothing. Default.
- `cancel_planetary_construction { constructionId }`: no refund; granted kits are consumed.
  Default.
- `set_planetary_asset_paused { assetId; paused }`: mothballed assets pay 50% upkeep and produce
  nothing. Default (pause).
- `retire_planetary_asset { assetId }`: removes the asset, frees land, no refund; links touching a
  retired last asset in a region stay but carry nothing until an asset exists. Explicit.
- `sign_continuity_agreement { region }`: company has at least one asset, site, fab or plant in
  the region; no active agreement there. Fee (7.9). Apply `throughWeek = week + 13`; fact.
- `set_planetary_plan { region; focus; budgetCents; weeklyCapCents; reserveCents }`: stores the
  standing plan executed by the project director's `stage-sequencing` automation (8.4);
  `budgetCents = 0` clears it.

### 5.13 Material requirements added to existing commands

| Command | Owner | Requirement | How |
|---|---|---|---|
| `start_facility` (incl. campus) | compute | `ceil(sqrt(totalStageCents / 2,500,000))` kits in the site region | `FacilityProject.materials`; compute emits a `MaterialRequest` each reserve until granted; stages do not progress before |
| `build_fab` (1.3) | industry | `ceil(sqrt(buildCents / 2,500,000))` kits in the host site's region | validated and taken from stock at apply (industry owns both) |
| `order_fab_batch` (1.3) | industry | `racks * 100 * tier` substrate in the fab's region (tier 2 for Gen 2, INT4 or 16 experts, else 1) | validated and taken at apply |
| `start_planetary_construction` | world | `ceil(work / 100)` kits in the region (links: in `regionA`) | `MaterialRequest` until granted |

The Standalone refuses to queue construction without stock (`materialRequirement`, L955). Here a
construction may be started and waits, showing "Needs N kits in <region> (M in stock)" with
shortcuts to buy, ship, or start a contract — fewer dead ends, same conservation.

---

## 6. Weekly handlers by engine phase

Module order: company, compute, industry, **world**, lab, research, products, agents, markets,
campaign.

### 6.1 commit

- industry: `supply.departures = []` before commands; expire contracts with `expiresWeek <= week`;
  reset `usedUnits` when `usedWeek < week`.
- world: expire agreements with `throughWeek <= week` (inclusive end at `throughWeek - 1`).

### 6.2 reserve and grant

- compute: `facility-materials:<siteId>` `MaterialRequest` (priority 10) for sites with
  ungranted materials and paid current stage.
- world: per live, unpaused construction: `planetary-build:<id>` work request (category
  `development`, `normalizedWorkCUw = min(remainingWork, cap) * U / 25`, staff `ml` =
  `... * U / 100`, priority 19); `planetary-materials:<id>` MaterialRequest (priority 20) until
  granted.
- industry: `extraction-staff:<companyId>` staff request `infrastructure` = 0.25 points per
  commissioned unpaused stage not automated by a site operator (section 8.2).
- **industry `grantResources`** (new): for each MaterialRequest sorted by priority then id, grant
  the full quantity if `stock(company, region, kind) >= quantity` after earlier grants this week,
  else 0. Returns the updated `industry` slice with stocks decremented, `consumed +=`, and supply
  events. `collectResourceResult` checks: requests only in reserve; grants only from a module
  owning `industry`; each grant is 0 or the request's quantity; per (company, region, kind), the
  sum of grants <= the stock at the start of the week (read from state); request ids unique.

### 6.3 execute

- world:
  1. record granted materials (`kitsGrantedWeek = week`, status `building`);
  2. advance constructions with their compute and staff grants (7.8); completion in resolve;
  3. planetary upkeep facts `<companyId>:planetary-upkeep:<week>` (sum of assets' upkeep,
     mothballed at 50%, links' upkeep) and grid energy facts `<companyId>:planetary-grid:<week>`
     = `gridImport * 1,000 * basis * index / 1e8` per region (7.7).
- industry:
  1. Commissioning: each unfinished `PlantStage` and supplier expansion advances
     `remainingWork -= availabilityBps(region)`; completion sets `completedWeek = week`
     (production starts the week after, as the Standalone `completed < week`).
  2. Extraction for each of the 16 rows, alternating first access by `week % 2` (odd: supplier
     first): supplier step then company steps (each company's plant, in company-id order), or
     the reverse (7.2, 7.3). Company costs within budget (7.2) → one fact per company
     `<companyId>:extraction:<week>` (`operating`). Supplier costs debit supplier cash.
  3. Freight: each live shipment `remainingWork -= min(availabilityBps(from), availabilityBps(to))`
     (unprotected); at 0, deliver to `stock(to)` (`shippedIn`), `arrivedWeek = week`.

### 6.4 resolve

- industry:
  1. Supplier settlement (`SupplierWeek`), status, and expansion decision (7.3).
  2. Quarterly dividends when `(week - supply.openedWeek) % 13 === 0` and `week > openedWeek`
     (7.6): supplier cash debit; receipt facts `dividend:<supplierId>:<week>:<companyId>`
     (`financing`).
  3. Reorder automation and routing (8.3) — queued as ordinary commands for next week via the
     1.1 slot automation path, reported in Results.
  4. Prune events, completed shipments.
- world:
  1. Complete constructions with `workDone >= work`: create asset or link; journal.
  2. Compute `outputs` per company and region for next week (7.7), using next week's snapshot
     only after market; so outputs are recomputed in market (below) — resolve only completes.

### 6.5 settle

Unchanged. All 1.5 money is facts; the company module posts them once.

### 6.6 market

- world:
  1. Next week's snapshot per region (7.9): events (draws), energy loss from `industry.energy.nextSpotBps`
     (1.3), crisis loss from `stabilityBps`, access hook; availability.
  2. Recompute `outputs` for every company and region with the new snapshot (7.7).
  3. Journal and Results notices for availability changes >= 1000 bps.
- industry: store `lastPriceCents` per market row from next week's snapshot.

### 6.7 plan

- markets: `planRivalSupply` and `planRivalPlanetary` (section 9) propose rival commands.

### 6.8 Readers of world outputs

- compute `getComputePools` (`src/modules/compute-pools.ts:115-176`): for each `outputs` row of
  the company with `cu > 0`, add an owned pool `planetary:<region>`: hardware `general`
  (`catalog.ts:86`), `capacityCU = cu`, `memoryMU = memoryMU`, `rackCount 1`,
  `singleRackCU = cu`, staff/power/cooling coverage 10000 (already in `ratioBps`), bottleneck
  from `limit`. Energy basis = region's. No condition wear (Standalone parity). Variable cost =
  general GPU rate, so the 1.3 energy split applies.
- company `getWeeklyStaffSupply` (`src/modules/workforce.ts:72`): add `researchPoints` and
  `dataPoints` from `outputs` to the `research` and `data` role capacity (read only; staff grants
  still come from company).
- compute `getComputePools` for owned **sites** (1.3): multiply `availability` by the region's
  protected availability (agreement-aware) — disruption now reaches racks.
- industry fab work (1.3 section 7.4): `siteAvailability x regional availability`.

---

## 7. Formulas with worked examples

### 7.0 Activation

Act V starts when Act IV is complete — `world.actIV.completedWeek !== null` in the parallel 1.4
draft (`../release-1.4/SPEC.md` line 354). Act V is complete ("a megaproject completed", design
doc 4) when the company commissions any megaproject; `isActComplete(state, 'V')` joins the 1.3
selector in `src/modules/industry-acts.ts`, and 1.6 reads it.

Supply rules (material requirements, extraction, freight) apply to a company from the first of:
Act V start, completing SUP1, or week 400. `supply.openedWeek`
is the first week any company is active; before it, market stock is at capacity and static,
suppliers do nothing. Rivals use the same trigger. No opt-out.

### 7.1 Spot price

```
unit = ceil(basePriceCents * overheadBps(region) * (10000 + 8000 * (cap - stock) / cap
                                                    + 7500 * (10000 - availabilityBps) / 10000) / 1e8)
```
(integer: compute the bracket in bps with floor divisions, then one ceil.)

**Example.** North America kits: base 45,000, overhead 11,200, capacity 1,000, stock 600,
availability 9,108 → bracket `10000 + 3200 + 669 = 13869` → `ceil(45,000 x 11,200 x 13,869 /
1e8) = 69,900` cents. At full stock and availability 10000: 50,400.

### 7.2 Extraction (company plant)

Unit costs (week w, index = `industry.energy` index for w from 1.3):
```
mineUnit     = ceil(price * overhead * 2000 / (oreRatio * 1e8))
refineryUnit = ceil(price * overhead * (1700 * 1e8 + 1700 * energyBasis * indexBps) / 1e16)
siteOperator: unit = ceil(unit * (10000 - 2000 * q/10000) / 10000)   (q < 0: + 1000 * |q|/10000)
```
Budget (one ledger): `budget = cash - reservedCash - sum(unposted expense facts this week, ctx.facts)
- getKnownWeeklyBaseCost`, floored at 0, shared by all of the company's plants in row order. The
Standalone's "marketing and extraction both spend opening cash" flaw cannot occur: every spend is
a fact, settled once by the company module, and extraction only spends what remains after facts
already raised this week.

Weekly step (refine first, then mine — refining uses ore mined in earlier weeks):
```
rate     = companyOutputPerWeek * (10000 + rateBonus) / 10000 * availability(protected) / 10000
refined  = refinery commissioned before w and not paused ?
           min(storageRoom, floor(rate), floor(raw / oreRatio), floor(budget / refineryUnit)) : 0
raw     -= refined * oreRatio;  stock += refined
rawRate  = companyRawPerWeek * (10000 + rateBonus) / 10000 * availability / 10000
mined    = mine commissioned before w and not paused ?
           min(deposit.remainingUnits, rawStorage - raw, floor(rawRate), floor((budget - refined*refineryUnit) / mineUnit)) : 0
deposit.remainingUnits -= mined; raw += mined
cost     = refined * refineryUnit + mined * mineUnit
```
Without a site operator automating the plant, each stage needs 0.25 infrastructure points; a
stage with a partial staff grant runs at that coverage.

**Example (North America kits, availability 10000, index 10000).** mineUnit = `ceil(45,000 x
11,200 x 2,000 / (2 x 1e8)) = 5,040`; refineryUnit = `ceil(50,400 x (1700 + 1955) / 10000) =
18,422`. Week 1: no ore → mines 36 (181,440). Week 2 on: refines 18 kits (331,596) and mines 36
(181,440): 513,036 cents for 18 kits = 28,502 per kit against a spot price of at least 50,400.
Capex 1,814,400 + 2,721,600; at full use it saves ~394,000 cents a week versus buying at 50,400 —
but only if the company needs 18 kits a week; output cannot be sold to the market (Standalone
rule: "Company output is physical inventory, not automatic revenue"). At index 14,806 the
refinery unit rises to 23,157. A site operator at q = 8000: rate +2,000 bps → 21 kits, mine
unit 4,234.

### 7.3 Supplier behaviour (each of the 16, each week)

```
turnover = SUPPLIERS[i].turnoverCents; t = SUPPLY_TYPES[kind]
sales    = unitsSold - salesAtLastTick; salesAtLastTick = unitsSold
expansion commissioning: remainingWork -= availability(unprotected); at 0 completedWeek = w
expand when: no expansion yet AND sales >= ceil(weekly * 0.8) AND stock < cap * 0.5
             AND deposit.remaining >= publicRaw * 26 AND cash >= expansionFee + 4 * turnover
             → cash -= expansionFee; capital += fee; expansion = { remainingWork: 30000 }
needsStock = stock < cap * 0.85 AND (deposit.remaining > 0 OR publicRaw >= oreRatio)
overhead   = needsStock ? min(cash, ceil(turnover * 350 / 10000)) : 0
budget     = needsStock ? cash - overhead : 0
rates      = expansion complete before w ? 1.5x publicRaw / publicOutput : 1x
step (same as 7.2 with public rates, the market as storage (room = cap - stock), budget, unprotected availability)
cash -= production cost; status from: exhausted (no ore and deposit empty) > insolvent (cash 0)
        > distressed (cash < 25% of stabilization fee) > stocked (stock >= 85%) > operating
```
Order with company plants alternates by week parity (Standalone L1037: "alternate first access to
the shared deposit to avoid a permanent priority bias").

**Example (North America kits).** Turnover 1,814,400; seed 7,257,600. Stock 400 (< 850): overhead
63,504. It refines up to 36 (needs 72 ore) and mines up to 72; at index 10000 cost =
36 x 18,422 + 72 x 5,040 = 1,026,072. A player buying 30 kits at 69,900 pays it 2,097,000.
Expansion needs last-week sales >= 29 kits, stock < 500, reserve >= 1,872 ore, cash >= 2,268,000
+ 7,257,600. With an expansion it produces 54 kits a week.

### 7.4 Freight

```
lane       = FREIGHT_LANES[{from, to}]
capacity   = floor(2000 * min(availability(from), availability(to)) / 10000)     (unprotected)
weight     = quantity * (kits ? 20 : 1)       must be <= capacity - sum(departures on lane this week)
fee        = (2,500 + weight * (2 + transitWeeks) * 25) * (10000 - 1500 * q/10000) / 10000    (freight router q)
transit    = remainingWork = transitWeeks * 10000; each week -= min(availability(from), availability(to))
```
**Example.** Europe → Africa, 90 kits (lane distance 151 → 1 week). Africa has an event
(availability 9,000): capacity 1,800 slots → at most 90 kits. Fee = 2,500 + 1,800 x 3 x 25 =
137,500; with a freight router at q = 6000, 125,125. Transit 10,000 work at 9,000 per week →
arrives in week 2. 2,000 units of substrate North America → East Asia (626, 3 weeks): 2,500 +
2,000 x 5 x 25 = 252,500.

### 7.5 Supplier contract

```
spot  = current spot price; unit = max(1, floor(spot * 9000 / 10000)); quota = baseRestockPerWeek
fee   = quota * max(1, spot - unit); term 13 weeks; at most quota units a week at `unit`
```
**Example.** Spot 60,000: unit 54,000, fee 36 x 6,000 = 216,000. Buying 36 kits every week for 13
weeks saves 2,808,000 if spot stays at 60,000 — but the contract does not reserve stock: when the
market is empty nobody can buy (Standalone: "No inventory is guaranteed").

### 7.6 Equity valuation, trades and dividends

```
inventory = floor(stock * basePrice * overhead / 10000 * 6000 / 10000) + publicRaw * mineUnit
plant     = floor((2 * turnover + capital * 5000 / 10000) * min(10000, (remaining + publicRaw) * 10000 / (publicRawPerWeek * 104)) / 10000)
value     = max(1, cash + inventory + plant)
buy       = ceil(value * shares * 11000 / 1,000,000);   sell = floor(value * shares * 9000 / 1,000,000)
every 13 weeks from openedWeek:
  reserve   = turnover * (expansion commissioning ? 5 : 4)
  earnings  = revenue + contractFees - operating - capital - distributed     (cumulative)
  available = max(0, min(cash - reserve, earnings))
  amount    = retain 0 | balanced floor(available / 2) | distribute available
  each holder: floor(amount * stake / 100); remainder to outside holders; cash -= amount
```
**Example.** Cash 7,000,000; stock 800 kits; raw 100; reserve 50,000 (ratio cap 1): inventory
`800 x 50,400 x 0.6 + 100 x 5,040 = 24,696,000`; plant 3,628,800; value 35,324,800. Buy 25%:
9,714,320; sell 25%: 7,948,080. A quarter later: cash 12,000,000, cumulative revenue 20,000,000,
fees 200,000, operating 12,000,000 → earnings 8,200,000; reserve 7,257,600; available 4,742,400;
balanced pays 2,371,200: the player at 25% receives 592,800, a rival at 50% 1,185,600 (and, as
controller, could have chosen `distribute` for 2,371,200).

Contributions (`turnover`) are not revenue and are not earnings; dividends cannot distribute
paid-in capital alone (Standalone rule, kept).

### 7.7 Regional utilities and outputs (per company per region)

Assets of the company in the region (not mothballed), plus links touching it:
```
generation   = sum(energy * (fuel solar ? solarBps : fuel wind ? windBps : 10000) / 10000)
supportPower = energyUse of assets with cooling or network and no cu/science/data/construction/cargo
consumer     = powerDemand - supportPower
grid transfer: each 'grid' link moves up to 250 units of owned surplus to the other end, once, A→B else B→A
power        = max(0, generation + imported - exported + gridUnits(region))
supportRatio = supportPower ? min(10000, power * 10000 / supportPower) : 10000
cooling      = baseCooling + (built cooling) * supportRatio / 10000;  network likewise (+ links' network)
ratio        = min(10000, consumer ? (power - supportPower*supportRatio/10000) * 10000 / consumer : 10000,
                   coolingDemand ? cooling * 10000 / coolingDemand : 10000, networkDemand ? network * 10000 / networkDemand : 10000)
limit        = the factor achieving the minimum (ties: power, cooling, network) — the 1.3 fix applied here
outputs      = raw outputs * ratio / 10000 * availability(protected) / 10000
gridImport   = min(gridUnits, powerUsed - (generation + imported - exported))
```
Laboratory: `researchPoints = science * U / 20`, `dataPoints = data * U / 20`. Construction
capacity adds to the company's construction cap (7.8); orbital cargo feeds cargo-limited work.

Base grid, cooling and network are per company (each company sees the region's base capacity);
the Standalone does the same (one player). Rival assets do not consume the player's utilities.

**Example (Europe: grid 120, cooling 80, network 160).** Data center + laboratory: power demand
130, cooling 100, network 115 → ratio `min(9230, 8000, 10000) = 8000`, limit cooling: 96 CU and
32 science. Add a cooling plant (+400 cooling, 20 support power): cooling 480; power ratio =
(120 − 20) x 10000 / 130 = 7692 → limit power: 92.3 CU. Add a solar field (180 x 0.80 = 144):
power 264 → ratio 10000: 120 CU, 600 MU, 2 research points, 1 data point. Grid import =
min(120, 150 − 144) = 6 units → 6 x 1,000 x 1.35 = 8,100 cents a week at index 10000.

### 7.8 Construction and megaproject progress

```
cap      = 100 + sum over company regions(construction outputs) (robotics 30, world lab 100, x ratio x availability)
work     = min(remaining, granted dev CUw * 25 / U, granted ML staff * 100 / U, capShare)
           where capShare splits cap across the company's live constructions in start order
director = work * (10000 + 2500 * q/10000) / 10000     (q < 0: - 1500 * |q| / 10000)
cargo    = cargoPerWorkBps > 0 ? work limited to floor(cargoAvailable(region) * 10000 / cargoPerWorkBps)
progress = floor(director-adjusted work); in-region constructions also x availability(protected)
```
**Example (continental grid in Europe).** Fee `3,000,000,000 x 1.18 = 3,540,000,000`; work 12,000;
120 kits. Gates: MEGA1, assets or sites in 4 regions, a project director holding a qualified
`planetary` run, 6 free land slots. With 8 development CU and 2 ML points granted: 200 and 200;
cap 100 + 30 (one robotics works at ratio 1, availability 9,500 → 28) = 128; director q = 6000:
+1,500 bps → 147 work a week → 82 weeks. Without the director 94 weeks; with a director at
q = −4000: 120 work → 100 weeks. On completion Europe gains 10,000 energy, 5,000 cooling, 5,000
network; grid links distribute surplus.

### 7.9 Regional snapshot, events and continuity

For week w+1 (market phase of w):
```
event         = active event, or start one when draw('region-event:' + r + ':' + (w+1)) * 10000 < 150:
                severity = 400 + floor(draw('region-event-size:'...) * 1100); length 2 + floor(draw('region-event-length:'...) * 5)
energyLoss    = clamp((nextSpotBps - 11000) * 10000 / 65000, 0, 800)
crisisLoss    = min(1200, (10000 - stabilityBps) * 12 / 100)
disruption    = min(2000, eventLoss + energyLoss + crisisLoss)
availability  = accessBps * (10000 - disruption) / 10000                    (unprotected)
protected     = accessBps * (10000 - floor(disruption / 2)) / 10000         (company holds an agreement)
fee           = 25,000 + regionalUpkeep * 15000 / 10000                     (13 weeks)
```
`regionalUpkeep` = the company's weekly upkeep in the region: planetary assets and links (half of
a link per endpoint), site fixed costs, fab upkeep, and extraction capex / 52 per commissioned
stage (Standalone `worldContinuityQuote`).

**Example (Europe).** Data center 75,000, laboratory 90,000, solar 5,000, cooling 9,000, campus
fixed 84,960 → 263,960/week → fee 420,940 for 13 weeks. A heat wave of 1,200 bps during a spot
shock (index 14,806 → energy loss 585): disruption 1,785, availability 8,215; with the agreement
9,108. The data center then delivers 98.6 CU instead of 109.3 CU, and a 64-CU campus pool 52.6
instead of 58.3.

---

## 8. Model sockets

Slot quality `q` is defined in 1.3 section 8.1 (from 1.1's `outputBps`).

### 8.1 Summary

| System | Slot | Reads (weights) | Gate | Write-back | Automates |
|---|---|---|---|---|---|
| Extraction (and controlled suppliers) | `supply.site-operator` (scope `region:kind`) | tools 35, reliability 35, planning 30 | qualified **extraction** run of the exact version | tools logs 2/wk; materials feed fabs and megaprojects | `extraction-rates` |
| Freight and procurement | `supply.freight-router` (company) | planning 40, tools 30, reasoning 20, reliability 10 | qualified **logistics** run | reasoning logs | `reorder-points`, `freight-routing`, `supplier-contract-renewal` |
| Megaprojects and planetary building | `megaprojects.project-director` (company) | planning 45, reasoning 25, longContext 15, reliability 15 | qualified **planetary** run (+ **orbital** for orbital megaprojects) | longContext logs 2/wk; planetary compute and science feed training | `stage-sequencing` |
| Continuity | 1.3 `sites.capacity-planner` | as 1.3 | as 1.3 | — | `continuity-renewal` |

### 8.2 Site operator

- Scope: one slot per `(region, kind)` where the company has a plant, **or** where it controls the
  supplier (stake > 50). This is the equity system's model link: control lets you put your model
  into the supplier's operations.
- Effects (company plant): unit costs −2,000 bps x q, rates +2,500 bps x q (q < 0: costs +1,000 x
  |q|); with the slot filled the plant needs no infrastructure staff (autonomous operation).
- Effects (controlled supplier): the same unit-cost and rate effects on the supplier's step —
  higher supplier earnings, hence dividends, and more market stock for everyone.
- `extraction-rates` (planning >= 6000): each week before extraction, pause refining if
  `stock >= 90%` of storage or `refineryUnit + oreRatio * mineUnit >= local spot`, and resume
  otherwise (writes the paused flags through ordinary `set_extraction_paused` commands queued by
  the slot path, visible in Results).
- Risk: safety sensitivity 3,000 → incident probability per 1.1 rules (e.g. an incident pauses a
  plant one week).

### 8.3 Freight router

- Effect: freight fees −1,500 bps x q (penalty +750 x |q|).
- `reorder-points` (>= 6000): for each standing point with `stock + inbound < reorderAt`, buy
  `orderUpTo - stock - inbound` at the cheapest **landed** cost: local spot, local contract, or
  another region's spot + freight (if FRT1 and lane capacity), capped by the cash guard (cash
  after purchase >= 4 weeks of known base cost).
- `freight-routing` (>= 6500): also applied to construction shortages: when a construction waits
  for materials, source them the same way.
- `supplier-contract-renewal` (>= 7000): when a contract expires and its `savedCents` was positive,
  sign again.
- Every automated action is an ordinary command queued for next week with the slot as source, so
  quotes, crisis rules and validation are identical.

### 8.4 Project director

- Effect: construction work +2,500 bps x q (penalty −1,500 x |q|) for all the company's planetary
  constructions.
- Gate doubles as the megaproject evidence gate (5.11): the exact version in this slot must hold
  the environment's qualified run. Replacing the director with an unqualified model **pauses**
  megaproject constructions (status unchanged, no work), shown as the bottleneck.
- `stage-sequencing` (>= 6500): port of the Standalone planetary automation
  (`planetAutomationPreview`, L1246): one order a week at most, only when no planetary
  construction is live, only within `remainingCents`, `weeklyCapCents` and `reserveCents`; picks
  for the plan's focus the building that raises the region's focus output most per cent, or the
  utility that lifts the binding limit (the `limit` of 7.7) when the ratio is below 10000.

### 8.5 Continuity renewal (capacity planner, 1.3 slot)

`continuity-renewal` (>= 6500): sign an agreement in a region where `0.5 x expected disruption x
output value over 13 weeks > fee`, with expected disruption = current disruption (no forecast of
future events). Output value = owned CU there x the company's mean revenue per serving CU over the
last 4 weeks (unverified helper; if absent use the 1.3 spot benchmark 12,000 c/CU-week).

### 8.6 Evidence gates in this release

| Step | Evidence |
|---|---|
| Autonomous extraction (plant runs without staff; site operator) | qualified extraction run, exact version |
| Freight and procurement automation | qualified logistics run, exact version |
| Laboratory | any qualified research run of the company |
| Robotic works, orbital port | any qualified factory run (1.3) |
| Orbital compute array | any qualified planetary run |
| Continental grid, world laboratory | director's exact version qualified in planetary |
| Orbital ring, solar collector | director's exact version qualified in orbital and planetary |

---

## 9. Rivals and suppliers under the same rules

### 9.1 Suppliers

Suppliers are rule-driven NPC firms, not companies; their whole behaviour is section 7.3. They
are never bailed out by the engine; only `stabilize_supplier` (any company) adds cash. Their
cash identity holds every week (section 12).

### 9.2 Rivals

Proposed in the markets plan phase (`src/core/engine.ts:237-247`) by
`src/modules/rival-supply.ts` called from `src/modules/rivals.ts`. Rivals use the same commands,
quotes, gates and activation. Each rival has a **home region** chosen at world creation:
`WORLD_REGIONS[floor(drawOnce(seed, 'world:rival-home:' + companyId) * 8)]`, distinct where
possible.

Rules (one supply and one planetary command per rival per week at most):
1. Research: extend the priority lists at `src/modules/rivals.ts:340-341` with SUP1, PLN1, PLN2,
   EXT1 once the rival's cash exceeds 20 weeks of its known base cost.
2. Expansion: with PLN1 and cash >= 3 x the quote, start a data center in the home region when
   its serving demand exceeded its capacity in 3 of the last 4 weeks (unverified signal: use the
   same fulfilment test as `src/core/decision-clock.ts:119` (`fulfillmentBps < 9500`) on the rival's products).
3. Materials: when a construction waits for kits: buy locally if stock suffices; else the
   cheapest other region by landed cost, then `dispatch_freight` (same lanes and slots as
   everyone; at most one rival shipment in flight, Standalone parity, L1076-L1081).
4. Contracts: sign a kits contract with the home supplier while it has a live construction.
5. Continuity: sign in a region with its assets when disruption >= 800 bps and cash >= 4 x fee.
6. Equity: buy a 25% block of the home kits supplier when cash >= 25 x the block price; never
   seek control (recorded limitation).
7. Utilities: when its region's `limit` is not `none`, build the matching utility.
8. Slots: per 1.1, frozen versions, same sandbox evidence.

### 9.3 Not at parity (recorded)

Rivals do not build mines or megaprojects; they do not take supplier control. Open question 4.

---

## 10. UI

### 10.1 Panels

| Panel id | Title | Workspace | Gate |
|---|---|---|---|
| `supply-chain` | Supply chain | operations | SUP1 or a material shortage |
| `holdings` | Holdings | company (Finance tab) | EQ1 |
| `world-map` | Map | world (new workspace per design doc 5.2, from 1.4) | PLN1 or any site in a world region |
| `megaprojects` | Megaprojects | world | MEGA1-4 any |

`supply-chain` has tabs Markets, Stock, Extraction, Freight, Suppliers. Menu catalog keywords:
supply-chain "materials kits substrate market price stock reorder mine refinery ore freight
shipping lane supplier contract"; holdings "equity shares stake dividend subsidiary control
policy"; world-map "planet region land utilities power cooling network continuity disruption
event"; megaprojects "backbone science complex ring collector orbital".

### 10.2 SystemWorkspace configurations

| Panel | Status strip | List | Detail tabs | Primary action |
|---|---|---|---|---|
| supply-chain | kits and substrate in stock (all regions), weekly use (12-week mean), live shipments, extraction cost last week; bottleneck: first construction waiting for materials | 16 market rows; then company stocks | Overview (price, stock, restock, events), Model slot (freight router / site operator), Economics (landed cost comparison), History | Buy / Ship / Commission |
| holdings | holdings value, dividends 52 weeks, controlled firms, group cash | 16 suppliers | Overview (valuation parts, status), Model slot (site operator if controlled), Economics (earnings, reserve, next dividend), History (equity events) | Buy / Sell block |
| world-map | regions developed, planetary CU, research/data points, regions disrupted | 8 regions (map or list) | Overview (utilities bars, limit), Model slot (project director; capacity planner continuity), Economics (upkeep, grid energy, continuity fee), History (events) | Build / Sign continuity |
| megaprojects | eligible, under construction, weeks to finish, director fit | 4 projects | Overview (gates checklist), Model slot (director), Economics, History | Start megaproject |

The gate checklist shows each requirement with its state (research, regions, land, director
evidence, cargo, kits) — never only "insufficient cash".

### 10.3 Map views

The map is the 1.3 regional map at planet scale: 8 regions at their schematic positions, layers
toggled from a segmented control: **Sites** (1.3), **Utilities** (ratio and limit colour),
**Supply** (stock and price per commodity), **Freight** (lanes with this week's used slots,
shipments in flight as dots with ETA), **Disruption** (availability, events, agreements). Links
are drawn between regions by type. Selecting a region opens its detail on the right (the
SystemWorkspace detail). The home scene gains the Planet altitude (design doc 4, Act V) showing the
same layers summarised.

### 10.4 Results entries

`StudioResultKind` `'industry'` (1.3) and `'world'` (new): shipment delivered; construction
waiting for materials (once per construction); materials granted; plant commissioned; deposit
below 26 weeks of public extraction; supplier status change (distressed, insolvent, exhausted,
expanded); contract expired (with saving); dividend received; control gained/lost; construction
complete; megaproject complete; region event started/ended; availability change >= 1,000 bps;
continuity agreement ended; every slot automation action.

### 10.5 Next decision stop rules

1. A construction is waiting for materials and no freight router automation covers it (projects).
2. A region where the company has assets starts an event or loses >= 1,000 bps availability and
   has no agreement (service).
3. A supplier the company depends on (contract or >= 25% stake) becomes distressed or insolvent
   (opportunities).
4. A megaproject completed, or became eligible (opportunities).
5. A deposit the company mines falls below 13 weeks of its rate (deadlines).
6. A shipment arrived for a waiting construction (projects; suppressed when automation started it).

---

## 11. Exploits considered

| # | Exploit | Closure |
|---|---|---|
| 1 | Marketing and extraction both spend opening cash (Standalone) | One ledger; extraction budget subtracts unposted facts this week; company posts once in settle |
| 2 | Buy low, sell back to the market | No sell-to-market command; company output is inventory only |
| 3 | Mint stock by freight (send, cancel, keep) | No freight cancel; stock leaves origin at dispatch, arrives once; conservation check |
| 4 | Double use of kits by two constructions | Grants are all-or-nothing against start-of-week stock; per-row sum check in `collectResourceResult` |
| 5 | Lane hogging to starve rivals | Lanes are shared and first-come; a full lane is paid per slot; rivals face the same rule; capacity resets weekly |
| 6 | Pump a supplier's value then sell shares | Valuation uses cash, conservative stock (60%), and plant life; 10% spread each way; buying stock from the supplier raises its cash but costs the same cash |
| 7 | Contribute capital, then distribute it back as dividends | Dividends limited by cumulative operating earnings, which exclude contributions |
| 8 | Stabilization grant to a controlled firm to bypass contribution limits | Grants are only allowed when distressed and confer nothing; contributions are limited to one turnover per command and recorded |
| 9 | Contract reserving stock | Contracts lock a price, not stock; the quota resets weekly; unused quota expires |
| 10 | Validators comparing saved records to current tables | Records store what was paid (fees, units, unit prices); validators check identities and bounds (section 12) |
| 11 | Reroll regional events by reloading | Events are seeded draws keyed by region and week |
| 12 | Megaproject gate passed with any model's evidence | The director's exact version must hold the run; replacing the director pauses work |
| 13 | Megaproject started then cancelled to farm kits | No refund; kits consumed when granted |
| 14 | Continuity agreement for free protection of a rival's region | Agreements are per company and protect only that company's assets (Standalone: "not shared free of charge") |
| 15 | Retire assets during a crisis to dodge fees after collecting outputs | Retire refunds nothing; upkeep for the current week is already booked in execute |
| 16 | Storage overflow by inbound shipments | Destination storage counts inbound at dispatch |
| 17 | Rival free capacity | Rival expansions pay the same quotes; capacity arrives on completion only |
| 18 | Extraction ignoring the energy index | Refinery unit cost uses the week's index and regional basis |

---

## 12. Validation rules (bounds and consistency)

Never compare a saved record with a current content value by equality. Identities below are
internal to the save.

- Markets: `0 <= stock <= marketCapacityUnits`; exactly 16 rows; keys match fields.
- Deposits: `0 <= remainingUnits`; `remainingUnits + extractedByPublic + extractedByCompanies` is
  constant across weeks (store the initial reserve on the record: `initialUnits`) and equals
  `initialUnits`.
- Suppliers: `cashCents >= 0`; `cashCents = seed + revenue + contractFees + aid + injected -
  operating - capital - distributed` where `seed` is stored on the record at creation
  (`seedCashCents`); stakes are multiples of 25, sum <= 100; `policy` = 'balanced' unless some
  stake > 50; `equityEvents.length <= 24`.
- Stocks: `units = purchased + extracted + shippedIn - shippedOut - consumed >= 0`;
  `units + inbound <= companyStorageUnits` at dispatch time (stored check: `units <= storage`).
- Plants: stage `remainingWork` 0..20000; `rawUnits <= rawStorageUnits`; production > 0 only when
  the stage `completedWeek < week`.
- Shipments: `remainingWork` 0..`work`; `work = transitWeeks x 10000` for its lane; weight equals
  quantity x weight per unit; live <= 64; per lane, this week's departures' weights <= 2000.
- Per commodity and company: `sum(shippedOut) - sum(shippedIn) = sum(quantity of live shipments)`.
- Contracts: `expiresWeek = signedWeek + 13`; `usedUnits <= weeklyQuota`; `unitCents <= spotAtSigningCents`.
- World: snapshot `disruptionBps` 0..2000, `availabilityBps` 0..10000, `accessBps` 0..10000;
  events <= 40 with `endWeek > startWeek`; agreements `throughWeek = signedWeek + 13`;
  constructions `workDone <= work`, live <= 4 per company; land used per region and company <=
  the region's land slots; assets per company <= 96; one per company for megaprojects.
- Facts: all 1.5 fact ids are unique per week and `<companyId>`-prefixed or command-prefixed.

---

## 13. Test plan

### 13.1 Unit

1. Price formula at stock and availability extremes; integer ceil.
2. Extraction step: refine-before-mine ordering, storage room, budget cut-off, paused stages,
   commissioning by availability, unit costs with index and basis.
3. Supplier: mothball at 85%, overhead, expansion conditions each false in turn, status order.
4. Alternating access: odd and even weeks favour different extractors on a near-empty deposit.
5. Freight: lane capacity at availability, shared by directions and companies; transit delay;
   storage including inbound.
6. Equity: valuation parts; buy/sell rounding; control loss resets policy; dividend limits
   (earnings, reserve, retain/balanced/distribute); remainder to outside holders.
7. Material grants: all-or-nothing, priority order, start-of-week stock, rejection of foreign
   granters (`collectResourceResult`).
8. Utilities: support-first power, grid link transfer once, limit naming ties.
9. Events and disruption: same seed → same events; agreement halving; access hook.
10. Megaproject gates: each gate false in turn; director replacement pauses.
11. Crisis allow-list for each command.

### 13.2 Integration

1. Materials end-to-end: buy in Africa, ship to Europe, start a campus in Europe, wait, grant,
   build.
2. Fab batch consumes substrate in the fab's region (1.3 + 1.5).
3. Extraction feeds a planetary data center whose pool serves a product (compute pool present,
   energy billed at region basis).
4. Laboratory points appear in staff supply and speed research.
5. Supplier distress and recovery by a player grant; insolvent supplier stops restocking; prices
   climb; freight from elsewhere.
6. Equity: buy 75%, contribute, set distribute, receive dividend, sell to 50%: policy resets.
7. Cash crisis: allowed commands (sell shares, retire asset, clear plan) pass; others refused.
8. Save/load round trip; withdraw a queued `buy_materials`.

### 13.3 Long-campaign budgets

`tests/long-campaign-planetary.test.ts`: player and 3 rivals, 780 weeks, 1.3 actions as in 1.3's
test, supply activation at ~week 400, player builds in 5 regions, 2 plants, 6 shipments a month,
holds 3 suppliers (one controlled), completes the continental grid; rivals expand by rules.

| Budget | Limit |
|---|---|
| State JSON at week 780 | <= the 1.3 test's week-780 state + 300 KB; industry supply fields <= 150 KB; world planetary fields <= 120 KB |
| Mean `advanceWeek`, weeks 650-780 | <= 1.20 x the 1.3 baseline (same machine, median of 3) |
| Max single week | <= 2 x baseline max |
| Determinism | identical `canonicalStateHash` across two runs |
| Conservation | every week: for each commodity, market + company stocks + in transit + consumed − purchased-from-thin-air = constant (no creation); supplier cash identities; sum of company cash changes = posted facts |
| Supplier survival | no supplier insolvent for more than 26 consecutive weeks without player action in the scripted run (balance smoke test) |

---

## 14. Implementation plan

| # | Commit | Size | Files |
|---|---|---|---|
| 1 | Supply and planetary content, research, validators | M | `src/content/supply/*`, `src/content/catalog.ts`, `src/content/validate.ts` |
| 2 | `world` slice (if 1.4 absent) and module skeleton | M | `src/contracts/world.ts`, `src/contracts/types.ts`, `src/core/engine.ts:34-54`, `src/core/validation.ts:85-86`, `src/core/foundation-modules.ts`, `src/modules/world.ts` |
| 3 | Materials request/grant pass in the engine | M | `src/contracts/types.ts:136,151`, `src/core/resources.ts`, `src/core/engine.ts:59,250` |
| 4 | Markets, stocks, `buy_materials`, events | M | `src/contracts/supply.ts`, `src/modules/industry-supply.ts` |
| 5 | Material requirements on site, fab, batch | M | `src/modules/infrastructure.ts:96-118,240-283`, `src/modules/industry-fabs.ts` |
| 6 | Deposits, plants, extraction step, budget | L | `src/modules/industry-extraction.ts` |
| 7 | Suppliers: production, overhead, expansion, status, contracts, stabilization | L | `src/modules/industry-suppliers.ts` |
| 8 | Freight lanes and shipments | M | `src/modules/industry-freight.ts` |
| 9 | Equity: valuation, trades, contributions, policies, dividends | M | `src/modules/industry-equity.ts` |
| 10 | Regional snapshot, events, continuity | M | `src/modules/world-regions.ts` |
| 11 | Planetary construction, assets, links, utilities, outputs | L | `src/modules/world-planetary.ts` |
| 12 | Planetary pools and staff supply readers; regional availability on sites and fabs | M | `src/modules/compute-pools.ts:115-176`, `src/modules/workforce.ts:72`, `src/modules/industry-fabs.ts` |
| 13 | Megaprojects and gates | M | `src/modules/world-planetary.ts` |
| 14 | Sandbox environments 1.5 | S | `src/content/industry/sandbox-environments.ts` |
| 15 | Slots and automations | M | `src/content/supply/supply-slots.ts`, slot hooks in modules above |
| 16 | Rival supply and planetary planner | M | `src/modules/rival-supply.ts`, `src/modules/rivals.ts` |
| 17 | Crisis allow-list | S | `src/core/cash-crisis.ts`, tests |
| 18 | Supply chain and holdings panels | L | `src/ui/supply-chain-panel.tsx`, `src/ui/holdings-panel.tsx`, navigation and menu catalog |
| 19 | World map layers and megaproject panel | L | `src/ui/world-map.tsx` (extends `regional-expansion-map.tsx`), `src/ui/megaprojects-panel.tsx` |
| 20 | Stop rules and Results | M | 1.1 registries, `src/core/studio-results.ts` |
| 21 | Act V chapter and guided first run | M | 1.1 chapter framework |
| 22 | Long-campaign test and budgets | M | `tests/long-campaign-planetary.test.ts` |

---

## 15. Assumed from release 1.1 (and from 1.3 and 1.4)

From 1.1 (same list as 1.3 section 15): `fleet` slot framework and registry; `slotOutput`
selector with `planningBps` and automation flags; slot running cost through work requests;
sandbox evidence gate type; SystemWorkspace, slot card, Fleet;
stop-rule and Results registries; rivals in the cash-crisis window. Additionally:
- A slot **scope id** that can name `region:kind` (site operator) — generic string scope ids.
- Slot automations issue ordinary commands for next week with a `source` tag, going through
  `assessCommand` (so crisis rules apply), rather than writing slices directly.
- Finance → Holdings has a place in Company → Finance (design doc 7.2).

From 1.3: `industry` slice and module, world regions and site classes, energy index
(`industry.energy.nextSpotBps`) and basis, fabs and batches, sandbox runs, the capacity planner
slot, the bottleneck-ordering fix.

From 1.4: the `world` slice and `world` workspace, and `world.actIV.completedWeek` (Act IV
complete). If 1.4 does not create the slice, commit 2 does. If 1.4 restricts a region (sanctions
or certification), it writes `regions[r].accessBps`; its four jurisdictions map to the eight world
regions by `WORLD_REGION_JURISDICTIONS` (1.3 `content/world-regions.ts`).

---

## 16. Open questions for the author

1. **Money scale of planetary content.** One factor (x25 cents; upkeep x10; CU/10) keeps tables
   honest but makes megaprojects cost 30-200 million dollars and the orbital array 12,000 CU,
   far beyond today's late game (fixtures: ~45,000 dollars weekly revenue at week 500-770).
   Recommendation: keep the factor, and let the eras 4-6 balance pass scale demand up; if that
   pass is not coming, divide megaproject prices and outputs by 10 together.
2. **Should construction wait for materials or refuse to start?** Recommendation: wait (this
   spec); the Standalone refuses. Waiting keeps the decision in one place and shows the
   shortage as a bottleneck.
3. **Regional base utilities per company or shared?** Recommendation: per company (this spec,
   Standalone parity). Shared base grid would need contention rules between companies.
4. **Rival mines, megaprojects and supplier control.** Recommendation: defer to 1.6, where rival
   behaviour is reworked for war; record the limitation now.
5. **Selling company output to the market.** Recommendation: no (Standalone rule). It avoids an
   arbitrage loop and keeps suppliers as the market makers.
6. **Supplier failure end state.** An insolvent supplier with an exhausted deposit never recovers.
   Recommendation: allow a controller to "re-open" it by funding a new deposit lease (later
   release); in 1.5, the region simply imports.
7. **Regional events before 1.6.** Recommendation: keep them mild (1.5%/week, 4-15% loss) so
   continuity matters before crises exist; 1.6 may lower the event rate when crises add loss.
8. **Orbital megaprojects in 1.5 or 1.7.** Recommendation: keep them here (they are
   planetary-network content and give Act V a long goal); 1.7 adds destinations that consume
   their cargo.

---

## 17. Disagreements with the design doc

1. **Eras 4-6 in release 1.5 (section 10).** That is a research release of its own scale; this
   spec does not cover it and would be twice the size if it did. Recommend a separate 1.5b or
   folding eras 4-6 into 1.4/1.6. Research ids here are tagged to eras for when they exist.
2. **"Supply chain (Acts III–V)" (section 7.7).** Materials only arrive in 1.5 (Act V). Act III
   fabs in 1.3 therefore run without substrate for two releases. That is fine, but the doc's act
   range should read "Act V", or 1.3 must ship a minimal substrate market.
3. **Request/grant for energy** (section 9): see 1.3 section 17 item 1. Materials do use the
   grant pattern here.
4. **Megaproject evidence is per model, not per company.** The doc says "named sandbox
   environments per megaproject"; this spec binds the evidence to the director's exact version
   (stricter than the Standalone). Recorded in case the author intended any company evidence.
5. **Holdings in Company → Finance (5.2 map)** fits, but the site-operator slot for controlled
   suppliers lives in Infrastructure → Supply chain. A holding therefore has two homes; the
   Holdings detail links to the slot.
6. **World workspace timing.** The doc adds World in Act IV (1.4). If 1.4 slips, the map and
   megaprojects need a home in 1.5; this spec assumes 1.4 shipped it and gives the fallback.
