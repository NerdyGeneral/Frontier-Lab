import type { WorldRegionId } from '../content/industry/world-regions';

export const PLANS = ['Starter', 'Pro', 'Business', 'API'] as const;
export const MODES = ['Metered', 'Committed', 'Reserved', 'Batch', 'Enterprise'] as const;
export const ROUTES = ['Remote', 'Local', 'Overflow', 'Lowest cost'] as const;
export const ENDINGS = ['Access for all', 'Trusted partner', 'Compute backbone', 'Scientific frontier'] as const;
export type Region = WorldRegionId;
export interface Deployment {
  offer: string;
  model: string;
  fallback: string | null;
  plan: (typeof PLANS)[number];
  price: number;
  route: (typeof ROUTES)[number];
  units: number;
  reserve: number;
  resident: boolean;
  api: (typeof MODES)[number];
  support: boolean;
}
export const PROMISES = ['Standard', 'Continuity', 'Residency', 'Throughput'] as const;
export type PromiseKind = (typeof PROMISES)[number];
export interface Customer {
  promise?: PromiseKind;
  level: number;
  through: number;
  loyalty: number;
  breaches: number;
  rate: number;
  volume: number;
  model: string;
  owner: string;
  exclusive: boolean;
  outcome: string;
  renewals: number;
}
export interface Desk {
  company: string;
  config: Deployment;
  active: boolean;
  joined: number;
  accounts: number;
  brand: number;
  lossWeeks: number;
  served: number;
  requested: number;
  sales: number;
  costs: number;
  net: number;
  customerRevenue: number;
  servedBy: string;
  suspended?: boolean;
  switched: number;
  reason: string;
  quote: number;
}
export interface Market {
  desks: Record<string, Desk>;
  buyer: Customer;
  equity: string | null;
  licence: string | null;
  supplierUntil: number;
  supplierSize: number;
  supplierLog: string;
  lease: number;
}
export const PROJECTS = {
  campus: [
    'Inference campus',
    76000,
    6,
    'Industry',
    '16 local CU with 64 MU. Lease idle units or reserve them for customers.',
  ],
  grid: ['Distribution network', 32000, 4, 'Industry', 'Halve remote latency in this region and improve reach.'],
  plant: ['Cooling & power retrofit', 24000, 4, 'Industry', 'Cut the operating cost of campus capacity by 40%.'],
  joint: [
    'Joint infrastructure venture',
    52000,
    6,
    'Industry',
    'Partners operate 9 local CU. They keep 8% of regional billings.',
  ],
  refinery: [
    'Extraction & refining',
    36000,
    5,
    'Industry',
    'Extract 12 ore weekly. Process 8 into 4 refined stock per week.',
  ],
  factory: [
    'Manufacturing partnership',
    42000,
    5,
    'Industry',
    'Use refined stock to assemble dedicated inference hardware.',
  ],
  supplier: [
    'Distressed supplier acquisition',
    60000,
    4,
    'Industry',
    'Restore disrupted supplies and reduce contract prices by 20%.',
  ],
  startup: ['Acquire a model studio', 85000, 6, 'Industry', 'Optimized inference lowers regional work per request by 14%.'],
  tools: ['Developer tools', 32000, 4, 'Platform', 'Client libraries increase API adoption and retention across markets.'],
  cluster: ['Specialized training cluster', 130000, 8, 'Industry', 'Accelerate training on cloud pools by 25%.'],
  exchange: [
    'International research exchange',
    94000,
    8,
    'World',
    'Share discoveries to lower inference work by 10% worldwide.',
  ],
  standard: ['International AI standard', 68000, 5, 'World', 'Lower compliance costs and raise trust for reliable service.'],
  network: [
    'Planetary compute network',
    260000,
    13,
    'World',
    'Connect three live regions. Share spare campus CU with eligible overflow routes.',
  ],
  backbone: ['Transoceanic backbone', 360000, 13, 'World', 'Reduce global latency and open new demand in every region.'],
  orbital: ['Orbital data center', 520000, 16, 'Space', '32 off-world CU for overflow and research. No power shocks.'],
  mission: [
    'Autonomous research mission',
    360000,
    13,
    'Space',
    'Dedicate 8 orbital CU to discover new materials and inference techniques.',
  ],
  moon: ['Lunar manufacturing', 780000, 20, 'Space', 'Convert off-world ore into 48 more CU for the orbital network.'],
  discovery: [
    'Autonomous science institute',
    980000,
    26,
    'Space',
    'Run a scientific discovery program. Double the efficiency of the regional network.',
  ],
} as const;
export type Project = keyof typeof PROJECTS;
export type Phase = (typeof PROJECTS)[Project][3];
export interface Asset {
  region: Region;
  project: Project;
  ready: number;
  paid: number;
  sold: boolean;
}
export interface Expansion {
  history?: RegionalWeek[];
  opened: number;
  trust: number;
  markets: Partial<Record<Region, Market>>;
  assets: Asset[];
  ore: number;
  refined: number;
  hardware: number;
  lunarOre: number;
  discoveries: number;
  log: { week: number; text: string }[];
  ending: (typeof ENDINGS)[number] | null;
  won: number;
}
export interface RegionalWeek {
  week: number;
  accounts: number;
  affordable: number;
  regions: number;
  buyers: number;
  revenue: number;
  costs: number;
  served: number;
  requested: number;
  trust: number;
}
export type ExpansionAction =
  | { op: 'suspend'; region: Region; paused: boolean }
  | { op: 'deploy'; region: Region; config: Deployment }
  | { op: 'withdraw'; region: Region }
  | { op: 'bid'; region: Region; discount: number; exclusive: boolean; promise?: PromiseKind; quotedRate?: number }
  | { op: 'build' | 'spin'; region: Region; project: Project }
  | { op: 'equity' | 'licence'; region: Region; rival: string; premium: boolean }
  | { op: 'supply' | 'lease'; region: Region; units: number }
  | { op: 'finish'; region: Region; ending: (typeof ENDINGS)[number] };
export type ExpansionCommand = { kind: 'expand_lab'; action: ExpansionAction };

const int = (n: number, hi: number, lo = 0) => Number.isSafeInteger(n) && n >= lo && n <= hi;
const id = (s: string) =>
  typeof s === 'string' && s.length > 0 && s.length <= 140 && !['constructor', 'prototype', '__proto__'].includes(s);
export function validDeployment(d: Deployment) {
  return (
    !!d &&
    id(d.offer) &&
    id(d.model) &&
    (d.fallback === null || (id(d.fallback) && d.model !== d.fallback)) &&
    PLANS.includes(d.plan) &&
    MODES.includes(d.api) &&
    ROUTES.includes(d.route) &&
    int(d.price, 20000, 100) &&
    int(d.units, 128) &&
    int(d.reserve, 128) &&
    typeof d.resident === 'boolean' &&
    typeof d.support === 'boolean' &&
    (!d.resident || d.route === 'Local') &&
    (d.route !== 'Remote' || (!d.units && !d.reserve))
  );
}
export function validExpansionAction(a: ExpansionAction, regions: readonly Region[]) {
  if (!a || !regions.includes(a.region)) return false;
  switch (a.op) {
    case 'deploy':
      return validDeployment(a.config);
    case 'suspend':
      return typeof a.paused === 'boolean';
    case 'withdraw':
      return true;
    case 'bid':
      return (
        (a.quotedRate === undefined || int(a.quotedRate, 600000, 1)) &&
        (a.promise === undefined || PROMISES.includes(a.promise)) &&
        [0, 10, 20].includes(a.discount) &&
        typeof a.exclusive === 'boolean'
      );
    case 'build':
    case 'spin':
      return typeof a.project === 'string' && Object.hasOwn(PROJECTS, a.project);
    case 'equity':
    case 'licence':
      return id(a.rival) && typeof a.premium === 'boolean';
    case 'supply':
      return [0, 4, 12].includes(a.units);
    case 'lease':
      return int(a.units, 16);
    case 'finish':
      return ENDINGS.includes(a.ending);
    default:
      return false;
  }
}
