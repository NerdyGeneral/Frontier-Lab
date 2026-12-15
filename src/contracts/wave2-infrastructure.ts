import type { FacilityPoolSpecialization } from './wave28-facilities';
import type { SiteRegionId, WorldRegionId } from '../content/industry/world-regions';

export type FacilityRegionId = SiteRegionId;

/** Wave 2 infrastructure contracts. Resource quantities use 1e9; money uses cents. */
export interface SiteBuildPlan {
  hardwareId: string;
  /** Total including existing racks. Zero finishes just the building. */
  target: number;
  reserveCents: number;
}
export interface SiteBuild extends SiteBuildPlan {
  ordersLeft:number;
  unitPriceCents:number;
  pending?:string;
  blocked?:string;
}
export function validSitePlan(p: SiteBuildPlan){
  return !!p && typeof p.hardwareId==='string' && p.hardwareId.length>0 && p.hardwareId.length<=80
    && Number.isSafeInteger(p.target) && p.target>=0 && p.target<=256
    && Number.isSafeInteger(p.reserveCents) && p.reserveCents>=0 && p.reserveCents<=100_000_000_000;
}
export type InfrastructureCommandPayload =
  | { kind:'set_site_automation'; facilityId:string; plan:SiteBuildPlan|null }
  | { kind: 'order_rack'; hardwareId: string; location: string }
  | { kind: 'install_rack'; rackId: string }
  | { kind: 'set_rack_parked'; rackId: string; parked: boolean }
  | { kind: 'start_facility'; region?: FacilityRegionId; siteClass?: 'campus'; includeMaterials?: boolean; autoBuild?:SiteBuildPlan }
  | { kind: 'fund_facility_stage'; facilityId: string }
  | { kind: 'set_facility_paused'; facilityId: string; paused: boolean };

export interface HardwareRack {
  id: string;
  companyId: string;
  hardwareId: string;
  /** 'colocation' or an owned facility ID. */
  location: string;
  /** Original delivery destination, captured on the first paid relocation. */
  purchaseLocation?: string;
  referencePurchaseCents?: number;
  status: 'ordered' | 'inventory' | 'installing' | 'installed' | 'parked';
  orderedWeek: number;
  arrivalWeek: number;
  installationStartedWeek: number | null;
  completedInstallStaff: number;
  readyWeek: number | null;
  installedWeek: number | null;
  purchaseCents: number;
  lastBottleneck: string;
  /** Capacity and installation work fixed at purchase. A later change to the rack or hardware
   * tables applies only to racks bought after it. Custom production still occupies one full
   * rack footprint; its yield limits useful CU. */
  usableCU: number;
  memoryMU: number;
  requiredInstallStaff: number;
  chipDesignId?: string;
  chipBatchId?: string;
}

export interface FacilityStageProgress {
  /** Price, elapsed weeks and staff work fixed when the site was reserved. */
  costCents: number;
  requiredWeeks: number;
  requiredStaff: number;
  paidCents: number;
  paymentId: string | null;
  startedWeek: number | null;
  elapsedWeeks: number;
  completedStaff: number;
  completedWeek: number | null;
}

export interface FacilityProject {
  autoBuild?:SiteBuild;
  id: string;
  companyId: string;
  name: string;
  region?: FacilityRegionId;
  siteClass?: 'campus';
  /** `purchase` is the market shortfall the order allowed to be bought with it, at no more than `unitCents` a kit. */
  materials?: { region: WorldRegionId; kits: number; grantedWeek: number | null; purchase: { units: number; unitCents: number } | null };
  status: 'building' | 'commissioning' | 'active';
  paused: boolean;
  stageIndex: number;
  stages: FacilityStageProgress[];
  /** Rack space bought with the site, in CU of rack footprint. */
  slotsCU: number;
  startedWeek: number;
  readyWeek: number | null;
  lastBottleneck: string;
}

export interface InfrastructureSliceFields {
  racks: Record<string, HardwareRack>;
  facilities: Record<string, FacilityProject>;
}

export interface ComputeInfrastructureFields {
  /** Fractional cents from actual owned work, denominator 1e9. */
  variableCostCarry: number;
}

export interface FacilityStageDefinition {
  id: string;
  name: string;
  costCents: number;
  elapsedWeeks: number;
  staffWeeks: number;
}

export interface InfrastructureContent {
  rackCU: number;
  deliveryWeeks: number;
  installationStaffWeeks: number;
  maxRacksPerCompany: number;
  maxFacilitiesPerCompany: number;
  colocationCentsPerRackWeek: number;
  colocationStaffPerRack: number;
  ownedMaintenanceCentsPerCUWeek: number;
  siteFixedCentsPerWeek: number;
  siteBaseStaff: number;
  siteStaffPer16CU: number;
  siteSlotsCU: number;
  sitePowerUnits: number;
  siteCoolingUnits: number;
  crossRackTrainingBps: number;
  stages: FacilityStageDefinition[];
}

export interface ComputePool {
  id: string;
  companyId: string;
  name: string;
  ownership: 'cloud' | 'owned';
  location: string;
  hardwareId: string;
  nominalCU: number;
  capacityCU: number;
  memoryMU: number;
  rackCount: number;
  singleRackCU: number;
  singleRackMemoryMU: number;
  trainingBps: number;
  servingBps: number;
  variableCentsPerCUw: number;
  staffCoverageBps: number;
  powerCoverageBps: number;
  coolingCoverageBps: number;
  bottleneck: string;
  /** Optional fields keep standard historical pools compatible with old snapshots. */
  fastFabric?: boolean;
  /** Cross-rack efficiency added to fast fabric by era research, in bps. */
  fabricBonusBps?: number;
  /** Memory the company's other linked fast-fabric pools hold, which training, evaluation and research work hosted here may borrow. */
  linkedMemoryMU?: number;
  architectures?: readonly ('dense' | 'sparse')[];
  workloads?: readonly ('inference' | 'training' | 'general')[];
  chipPrecision?: 'bf16' | 'fp8' | 'int4';
  chipExperts?: 0 | 8 | 16;
  chipMemoryMUPerCU?: number;
  conditionPerformanceBps?: number;
  specialization?: FacilityPoolSpecialization;
}
