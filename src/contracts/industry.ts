import type { CompanyId } from './types';
import type { WorldRegionId } from '../content/industry/world-regions';
import type { FabTypeId } from '../content/industry/fabs';
import type { CloudTemplate, CloudTemplateId } from '../content/industry/cloud-market';
import type { EnergyTermWeeks } from '../content/industry/energy-market';
import type { SupplyCommand, SupplySlice } from './supply';

export const OVERHAUL_BATCH_LIMIT = 16;
export const OVERHAUL_BATCH_HORIZON_WEEKS = 32;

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
  supply?: SupplySlice;
}

export interface IndustryCompanyState {
  companyId: CompanyId;
  /** Week industrial rules (wear, energy pricing) began for this company; null = not yet (section 7.0). */
  activeSinceWeek: number | null;
  energyContract: EnergyContract | null;
  /** Bounded to ENERGY_RULES.historyWeeks entries, newest last. */
  energyBills: EnergyBill[];
  energyCarry: string;            // Canonical decimal remainder of the 10^21 billing denominator.
  overhaulThresholdBps: number | null;
  /** Player opted into standing service without requiring a maintenance planner. */
  maintenanceCrew?: true;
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
  spotIndexBps: number;
  eligibleCents: number; chargedCents: number; spotEquivalentCents: number;
  dispatcherSavingCents: number;
  byRegion: Partial<Record<WorldRegionId, number>>;   // charged cents per world region
}

export interface AssetCondition {
  assetKey: string; companyId: CompanyId; conditionBps: number;
  lastWearWeek: number; lastWearBps: number; lastLoadBps: number;
  firstBandWeeks?: Partial<Record<'Worn' | 'Degraded' | 'Failing', number>>;
}
export interface OverhaulOrder {
  id: string; companyId: CompanyId; assetKey: string; orderedWeek: number;
  /** The asset is offline during this week and restored at its resolve. */
  offlineWeek: number; feeCents: number; conditionBeforeBps: number;
  source: 'player' | 'standing-order';
  batchCommandId?: string;
  status: 'scheduled' | 'complete';
}

export interface OwnedFab {
  id: string; companyId: CompanyId; name: string; type: FabTypeId;
  siteId: string;                     // an active owned FacilityProject
  status: 'building' | 'active';
  paused: boolean;
  startedWeek: number; readyWeek: number | null;
  materials?: { kits: number; consumedWeek: number };
  buildPaidCents: number; buildFactId: string;
  buildElapsedWeeks: number; buildWeeksRequired: number; buildStaffCompleted: number; buildStaffRequired: number;
  siteSlotsCU: number;
  /** Completed racks per design id, for the learning curve. Bounded by designs (<= 24). */
  completedRacksByDesign: Record<string, number>;
  lastOrder: { designId: string; location: string } | null;
  /** Fab work carried into the next week (0 <= carry < 10000 when the queue is empty). */
  workCarry: number;
  lastWeek: { week: number; workAvailable: number; workUsed: number; robotBoostBps: number; conditionPerformanceBps: number; bottleneck: string } | null;
}

export interface FabBatch {
  id: string; companyId: CompanyId; fabId: string; designId: string;
  racks: number;                      // 1..16
  substrate?: { region: WorldRegionId; units: number };
  /** Delivery destination for the racks: an owned site id or 'colocation'. */
  location: string;
  /** Frozen at order: never recomputed. */
  yieldBps: number; unitCents: number; setupCents: number; paidCents: number; paymentFactId: string;
  referenceUnitCents: number;         // standard-foundry price per rack, for resale value
  rackFootprintCU: number; memoryMUPerCU: number;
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
  precision: CloudTemplate['precision'];
  workloadKind: CloudTemplate['workloadKind'];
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
  endedWeek: number | null;
  feeCents: number; paymentFactId: string;
  status: 'active' | 'suspended' | 'complete' | 'cancelled';
  suspendedReason: string;
  lastSuspension?: { week: number; reason: string };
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
  spareOwnedPool?: { poolId: string; usableCU: number; idleCU: number };
}

export type IndustryCommand =
  | SupplyCommand
  | { kind: 'build_fab'; type: FabTypeId; siteId: string; name: string; includeMaterials?: boolean }
  | { kind: 'set_fab_paused'; fabId: string; paused: boolean }
  | { kind: 'order_fab_batch'; fabId: string; designId: string; racks: number; location: string; includeMaterials?: boolean }
  | { kind: 'cancel_fab_batch'; batchId: string }
  | { kind: 'sign_energy_contract'; termWeeks: EnergyTermWeeks }
  | { kind: 'start_overhaul'; assetKey: string }
  | { kind: 'start_overhaul_batch'; assetKeys: string[] }
  | { kind: 'set_overhaul_threshold'; thresholdBps: number | null; crew?: true }
  | { kind: 'accept_cloud_tender'; tenderId: string; poolId: string }
  | { kind: 'set_cloud_spot_offer'; priceCents: number; maxCU: number; poolId: string; usePlanner?: true }
  | { kind: 'start_robot_program'; fabId: string; sandboxRunId: string; termWeeks: 4 | 8 | 12 | 26 }
  | { kind: 'cancel_robot_program'; programId: string }
  | { kind: 'license_chip_design'; designId: string; rivalId: string };
