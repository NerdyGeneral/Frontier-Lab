import { OVERHAUL_BATCH_LIMIT, type IndustryCommand } from '../contracts/industry';
import type { SandboxCommand } from '../contracts/sandbox-runs';
import { WORLD_REGIONS } from '../content/industry/world-regions';
import { SUPPLY_RULES, SUPPLY_TYPES } from '../content/supply/commodities';

export const INDUSTRY_COMMAND_KINDS: readonly IndustryCommand['kind'][] = [
  'build_fab', 'set_fab_paused', 'order_fab_batch', 'cancel_fab_batch', 'sign_energy_contract',
  'start_overhaul', 'start_overhaul_batch', 'set_overhaul_threshold', 'accept_cloud_tender', 'set_cloud_spot_offer',
  'start_robot_program', 'cancel_robot_program', 'license_chip_design',
  'buy_materials', 'dispatch_freight',
];

export function assertIndustryCommandShape(payload: IndustryCommand | SandboxCommand): void {
  const id = (value: unknown) => {
    if (typeof value !== 'string' || !value.trim() || value.length > 160
      || ['__proto__', 'constructor', 'prototype'].includes(value)) throw new Error('Industry order identifier is invalid.');
  };
  const integer = (value: unknown, minimum: number, maximum: number) => {
    if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < minimum || value > maximum) {
      throw new Error('Industry order quantity is outside the supported range.');
    }
  };
  const exact = (...keys: string[]) => {
    if (Object.keys(payload).sort().join(',') !== ['kind', ...keys].sort().join(',')) {
      throw new Error('Industry order has missing or unknown choices.');
    }
  };
  /** Older orders were saved without the materials choice; it is optional and boolean when present. */
  const withMaterials = (...keys: string[]) => {
    const p = payload as { includeMaterials?: unknown };
    if (p.includeMaterials !== undefined && typeof p.includeMaterials !== 'boolean') throw new Error('Choose whether to include materials.');
    exact(...keys, ...(p.includeMaterials === undefined ? [] : ['includeMaterials']));
  };
  const paused = (value: unknown) => {
    if (typeof value !== 'boolean') throw new Error('Choose whether to pause the project.');
  };
  const region = (value: unknown) => {
    if (!WORLD_REGIONS.some(item => item.id === value)) throw new Error('Choose a world region.');
  };
  const asset = (key: string) => {
    id(key);
    if (!/^(rack|fab):.+/.test(key)) throw new Error('Choose a rack or fabrication line to overhaul.');
  };
  switch (payload.kind) {
    case 'buy_materials': case 'dispatch_freight':
      if (payload.kind === 'buy_materials') {
        exact('region', 'commodity', 'quantity', 'useContract');
        region(payload.region);
        if (payload.useContract !== false) throw new Error('Choose a spot purchase for these materials.');
      } else {
        exact('from', 'to', 'commodity', 'quantity');
        region(payload.from); region(payload.to);
        if (payload.from === payload.to) throw new Error('Choose a different destination region.');
      }
      if (!SUPPLY_TYPES.some(item => item.id === payload.commodity)) throw new Error('Choose a supported material.');
      integer(payload.quantity, 1, SUPPLY_RULES.maxPurchaseUnits);
      break;
    case 'start_sandbox_run':
      exact('modelId', 'environmentId', 'reviewLevel');
      id(payload.modelId); id(payload.environmentId);
      if (![1, 2, 4].includes(payload.reviewLevel)) throw new Error('Choose a supported sandbox review level.');
      break;
    case 'set_sandbox_run_paused':
      exact('runId', 'paused'); id(payload.runId); paused(payload.paused);
      break;
    case 'export_sandbox_dataset':
      exact('runId'); id(payload.runId);
      break;
    case 'build_fab':
      withMaterials('type', 'siteId', 'name'); id(payload.siteId);
      if (!['pilot', 'advanced'].includes(payload.type) || typeof payload.name !== 'string'
        || !payload.name.trim() || payload.name.length > 48 || /[\u0000-\u001f\u007f]/.test(payload.name)) throw new Error('Choose a fab type and enter a fabrication line name of 1–48 characters.');
      break;
    case 'set_fab_paused':
      exact('fabId', 'paused'); id(payload.fabId); paused(payload.paused);
      break;
    case 'order_fab_batch':
      withMaterials('fabId', 'designId', 'racks', 'location'); id(payload.fabId); id(payload.designId); id(payload.location);
      integer(payload.racks, 1, 16);
      break;
    case 'cancel_fab_batch':
      exact('batchId'); id(payload.batchId);
      break;
    case 'sign_energy_contract':
      exact('termWeeks');
      if (![13, 26, 52].includes(payload.termWeeks)) throw new Error('Choose a supported energy contract term.');
      break;
    case 'start_overhaul':
      exact('assetKey'); asset(payload.assetKey);
      break;
    case 'start_overhaul_batch':
      exact('assetKeys');
      if (!Array.isArray(payload.assetKeys) || payload.assetKeys.length < 1 || payload.assetKeys.length > OVERHAUL_BATCH_LIMIT
        || new Set(payload.assetKeys).size !== payload.assetKeys.length) throw new Error(`Choose 1–${OVERHAUL_BATCH_LIMIT} different assets to overhaul.`);
      for (const key of payload.assetKeys) asset(key);
      break;
    case 'set_overhaul_threshold':
      exact('thresholdBps', ...('crew' in payload ? ['crew'] : []));
      if (payload.thresholdBps !== null) integer(payload.thresholdBps, 2000, 9000);
      if ('crew' in payload && (payload.crew !== true || payload.thresholdBps === null)) throw new Error('Choose a threshold for automatic maintenance.');
      break;
    case 'accept_cloud_tender':
      exact('tenderId', 'poolId'); id(payload.tenderId); id(payload.poolId);
      break;
    case 'set_cloud_spot_offer':
      exact('priceCents', 'maxCU', 'poolId', ...('usePlanner' in payload ? ['usePlanner'] : []));
      if ('usePlanner' in payload && (payload.usePlanner !== true || payload.maxCU === 0)) throw new Error('Choose capacity for the pricing planner.');
      id(payload.poolId); integer(payload.priceCents, 4000, 40000);
      integer(payload.maxCU, 0, 256_000_000_000);
      if (payload.maxCU % 250_000_000 !== 0) throw new Error('Choose compute in quarter-CU increments.');
      break;
    case 'start_robot_program':
      exact('fabId', 'sandboxRunId', 'termWeeks'); id(payload.fabId); id(payload.sandboxRunId);
      if (![4, 8, 12, 26].includes(payload.termWeeks)) throw new Error('Choose a supported automation term.');
      break;
    case 'cancel_robot_program':
      exact('programId'); id(payload.programId);
      break;
    case 'license_chip_design':
      exact('designId', 'rivalId'); id(payload.designId); id(payload.rivalId);
      break;
  }
}
