import { regionalEnergyTerms } from '../content/facility-regions';
import { AI_LAWS, JURISDICTION_IDS, JURISDICTIONS } from '../content/governance/jurisdictions';
import { WORLD_REGIONS, WORLD_REGION_JURISDICTIONS, type WorldRegionId } from '../content/industry/world-regions';
import type { GameState } from '../contracts/types';
import type { StudioIntent, StudioPanelId } from '../core/studio-tasks';
import { getIndustryEnergyView } from '../modules/industry-energy';
import { getSupplyView } from '../modules/industry-supply';
import { getInfrastructureView } from '../modules/infrastructure';
import { getGovernmentView } from '../modules/world-certificates';

/**
 * Sites & power: one map of the eight regions with four overlays, the selected
 * region's detail, and one table of every site. This module holds the screen's
 * pure parts: what each region shows, how an old panel id or deep link lands,
 * and how the table sorts. The screen component only renders them.
 */

export const SITES_OVERLAYS = [
  { id: 'sites', label: 'Sites' }, { id: 'energy', label: 'Energy' }, { id: 'law', label: 'Law' }, { id: 'materials', label: 'Materials' },
] as const;
export type SitesOverlay = (typeof SITES_OVERLAYS)[number]['id'];

/** Rented colocation space is not in any region; it is one row of the site table. */
export const COLOCATION_ROW = 'colocation';
export const HOME_REGION: WorldRegionId = 'north-america';

export type SitesFocus = 'map' | 'region' | 'energy' | 'build' | 'table' | 'reliability' | null;

/** The tabs of the screen, in reading order. `panel` is the id of the part each one opens. */
export const SITES_TABS = [
  { id: 'map', label: 'Map & regions', panel: 'sites-map-section' },
  { id: 'table', label: 'Your sites and racks', panel: 'sites-table-section' },
  { id: 'reliability', label: 'Capacity & upkeep', panel: 'sites-reliability' },
  { id: 'electricity', label: 'Electricity', panel: 'sites-electricity' },
  { id: 'help', label: 'Model help', panel: 'sites-model-help' },
] as const;
export type SitesTab = (typeof SITES_TABS)[number]['id'];
export const sitesTabPanel = (tab: SitesTab) => SITES_TABS.find(item => item.id === tab)!.panel;

/** The tab that holds what a link or task points at. The map, the region's detail, its energy contract and the
 * build form are all under Map & regions; a site, rack or fab row is under Your sites and racks. */
export function sitesTabForFocus(focus: SitesFocus): SitesTab {
  return focus === 'table' || focus === 'reliability' ? focus : 'map';
}
export type SitesSortKey = 'name' | 'region' | 'capacity' | 'power' | 'cooling' | 'energy' | 'reliability';

export interface SitesScreenState {
  overlay: SitesOverlay;
  region: WorldRegionId;
  /** The site row (a site id or `colocation`) expanded in the table. */
  expanded: string | null;
  /** A rack or fab a deep link points at, highlighted inside its expanded row. */
  highlight: string | null;
  focus: SitesFocus;
  /** Why a deep link could not land on its record. */
  problem: string | null;
  sort: { key: SitesSortKey; descending: boolean };
}

export const initialSitesScreenState = (game: GameState): SitesScreenState => ({
  overlay: 'sites', region: siteRegion(game, Object.values(game.slices.compute.facilities).find(site => site.companyId === game.playerCompanyId)?.id) ?? HOME_REGION,
  expanded: null, highlight: null, focus: null, problem: null, sort: { key: 'region', descending: false },
});

/** Switching the overlay keeps the selected region and everything else on the screen. */
export function withOverlay(state: SitesScreenState, overlay: SitesOverlay): SitesScreenState {
  return { ...state, overlay };
}

export function withRegion(state: SitesScreenState, region: WorldRegionId): SitesScreenState {
  return { ...state, region, problem: null };
}

export function isWorldRegionId(value: string): value is WorldRegionId {
  return WORLD_REGIONS.some(region => region.id === value);
}

/** The world region a site stands in; the first unregioned site is in North America. */
export function siteRegion(game: GameState, siteId: string | undefined): WorldRegionId | null {
  if (!siteId || siteId === COLOCATION_ROW) return null;
  const site = game.slices.compute.facilities[siteId];
  return site ? regionalEnergyTerms(site.region).worldRegion : null;
}

/**
 * Where an old panel id or deep link lands. `requestedPanel` is the old member
 * panel the player asked for; `intent` carries the region, site, rack or fab.
 */
export function sitesRequestState(game: GameState, current: SitesScreenState, requestedPanel: StudioPanelId | null, intent: StudioIntent | null): SitesScreenState {
  const base: SitesScreenState = { ...current, highlight: null, problem: null };
  if (intent?.kind === 'world-region') {
    return isWorldRegionId(intent.regionId) ? { ...base, overlay: 'law', region: intent.regionId, focus: 'region' }
      : { ...base, overlay: 'law', focus: 'map', problem: 'That region is not on the map. Choose one of the eight regions.' };
  }
  if (intent?.kind === 'industry-site') {
    const region = siteRegion(game, intent.siteId);
    const owned = game.slices.compute.facilities[intent.siteId]?.companyId === game.playerCompanyId;
    return region && owned ? { ...base, overlay: 'sites', region, expanded: intent.siteId, focus: 'table' }
      : { ...base, overlay: 'sites', focus: 'table', problem: 'That site is not one of yours any more. Choose a site from the table.' };
  }
  if (intent?.kind === 'industry-asset') {
    const [kind, id] = [intent.assetKey.slice(0, intent.assetKey.indexOf(':')), intent.assetKey.slice(intent.assetKey.indexOf(':') + 1)];
    const owner = game.playerCompanyId;
    const rack = kind === 'rack' ? game.slices.compute.racks[id] : undefined;
    const fab = kind === 'fab' ? game.slices.industry.fabs[id] : undefined;
    const location = rack?.companyId === owner ? rack.location : fab?.companyId === owner ? fab.siteId : null;
    if (!location) return { ...base, overlay: 'sites', focus: 'table', problem: 'That hardware is no longer yours. Its history stays in the company journal.' };
    return { ...base, overlay: 'sites', region: siteRegion(game, location) ?? current.region, expanded: location, highlight: intent.assetKey, focus: 'table' };
  }
  switch (requestedPanel) {
    case 'world-map': return { ...base, overlay: 'law', focus: 'map' };
    case 'energy': return { ...base, overlay: 'energy', focus: 'energy' };
    case 'sites': return { ...base, overlay: 'sites', focus: 'map' };
    // `infrastructure` is the section's home: the tab row and plain navigation ask for it, so it opens at the top, on the map.
    case 'infrastructure': return { ...base, overlay: 'sites', focus: null };
    case 'reliability': return { ...base, focus: 'reliability' };
    case 'campus': {
      const owner = game.playerCompanyId;
      const site = Object.values(game.slices.compute.facilities).find(row => row.companyId === owner && row.status === 'active');
      return { ...base, overlay: 'sites', focus: 'table', ...(site ? { expanded: site.id, region: siteRegion(game, site.id) ?? current.region } : {}) };
    }
    default: return { ...base, focus: null };
  }
}

export interface RegionSummary {
  id: WorldRegionId; name: string; jurisdiction: string;
  siteIds: string[]; activeSites: number; buildingSites: number; fabs: number; racks: number;
  installedCU: number; usableCU: number;
  powerDemand: number; powerLimit: number; coolingDemand: number; coolingLimit: number;
  energyBasisBps: number; lastChargeCents: number | null;
  law: { tier: number; name: string; requestedTier: number; accessBps: number | null; validCertificates: number; proposal: { tier: number; week: number } | null } | null;
  materials: { kitsCents: number; substrateCents: number; kitsStock: number; substrateStock: number; inbound: number } | null;
}

/** One line per region for every overlay, from the same selectors the old panels read. */
export function regionSummaries(game: GameState, infrastructure = getInfrastructureView(game)): RegionSummary[] {
  const owner = game.playerCompanyId, world = game.slices.world;
  const energy = getIndustryEnergyView(game);
  const supply = getSupplyView(game, owner);
  const lawOpen = world?.unlockedWeek != null;
  const governments = lawOpen ? new Map(JURISDICTION_IDS.map(id => [id as string, getGovernmentView(game, id)])) : null;
  const fabs = Object.values(game.slices.industry.fabs).filter(fab => fab.companyId === owner);
  return WORLD_REGIONS.map(region => {
    const sites = infrastructure.facilities.filter(site => regionalEnergyTerms(site.region).worldRegion === region.id);
    const ids = new Set(sites.map(site => site.id));
    const racks = infrastructure.racks.filter(rack => ids.has(rack.location) && (rack.status === 'installed' || rack.status === 'parked'));
    const jurisdictionId = WORLD_REGION_JURISDICTIONS[region.id];
    const government = governments?.get(jurisdictionId);
    const market = (commodity: 'kits' | 'substrate') => supply.markets.find(row => row.region === region.id && row.commodity === commodity)!;
    const kits = market('kits'), substrate = market('substrate');
    const charged = energy.regions.find(row => row.id === region.id);
    const sum = (key: 'installedCU' | 'activeCU' | 'powerDemand' | 'powerLimit' | 'coolingDemand' | 'coolingLimit') =>
      sites.filter(site => site.status === 'active').reduce((total, site) => total + site[key], 0);
    return {
      id: region.id, name: region.name, jurisdiction: JURISDICTIONS[jurisdictionId].name,
      siteIds: sites.map(site => site.id), activeSites: sites.filter(site => site.status === 'active').length,
      buildingSites: sites.filter(site => site.status !== 'active').length,
      fabs: fabs.filter(fab => ids.has(fab.siteId)).length, racks: racks.length,
      installedCU: sum('installedCU'), usableCU: sum('activeCU'),
      powerDemand: sum('powerDemand'), powerLimit: sum('powerLimit'), coolingDemand: sum('coolingDemand'), coolingLimit: sum('coolingLimit'),
      energyBasisBps: charged?.energyBasisBps ?? region.energyBasisBps, lastChargeCents: charged?.chargedCents ?? null,
      law: government ? {
        tier: government.jurisdiction.level, name: AI_LAWS[government.jurisdiction.level].name, requestedTier: government.requestedLevel,
        accessBps: government.jurisdictionAccessBps, validCertificates: government.certificates.filter(row => row.status === 'valid').length,
        proposal: government.jurisdiction.proposal ? { tier: government.jurisdiction.proposal.level, week: government.jurisdiction.proposal.effectiveWeek } : null,
      } : null,
      materials: supply.purchaseReady ? { kitsCents: kits.unitCents, substrateCents: substrate.unitCents, kitsStock: kits.ownedUnits,
        substrateStock: substrate.ownedUnits, inbound: kits.inboundUnits + substrate.inboundUnits } : null,
    };
  });
}

export interface SiteRow {
  id: string; name: string; region: WorldRegionId | null; regionName: string; status: string;
  installedCU: number; usableCU: number;
  powerHeadroom: number | null; coolingHeadroom: number | null;
  energyBasisBps: number | null;
  /** Usable share of installed compute, in basis points; null without installed racks. */
  reliabilityBps: number | null;
  racks: number;
}

/** Every owned site, plus rented colocation when it holds racks. */
export function siteRows(game: GameState, infrastructure = getInfrastructureView(game)): SiteRow[] {
  const regionName = (id: WorldRegionId) => WORLD_REGIONS.find(region => region.id === id)!.name;
  const rows: SiteRow[] = infrastructure.facilities.map(site => {
    const { worldRegion, energyBasisBps } = regionalEnergyTerms(site.region);
    const build = game.slices.compute.facilities[site.id]?.autoBuild;
    const active = site.status === 'active';
    return {
      id: site.id, name: site.name, region: worldRegion, regionName: regionName(worldRegion),
      status: (site.paused ? 'Construction paused' : active ? 'Operational' : site.status === 'commissioning' ? 'Commissioning' : site.stageName)
        + (build?.blocked ? ' · Auto-build held' : build ? ' · Auto-build' : ''),
      installedCU: site.installedCU, usableCU: site.activeCU,
      powerHeadroom: active ? site.powerLimit - site.powerDemand : null, coolingHeadroom: active ? site.coolingLimit - site.coolingDemand : null,
      energyBasisBps, reliabilityBps: site.installedCU ? Math.floor(site.activeCU * 10_000 / site.installedCU) : null,
      racks: infrastructure.racks.filter(rack => rack.location === site.id).length,
    };
  });
  const colocated = infrastructure.racks.filter(rack => rack.location === COLOCATION_ROW);
  if (colocated.length) {
    const installedCU = colocated.filter(rack => rack.status === 'installed').reduce((sum, rack) => sum + rack.cu, 0);
    const usableCU = infrastructure.pools.filter(pool => pool.ownership === 'owned' && pool.location === COLOCATION_ROW).reduce((sum, pool) => sum + pool.capacityCU, 0);
    rows.push({ id: COLOCATION_ROW, name: 'Rented colocation', region: null, regionName: 'Any region', status: 'Rented space',
      installedCU, usableCU, powerHeadroom: null, coolingHeadroom: null, energyBasisBps: null,
      reliabilityBps: installedCU ? Math.floor(usableCU * 10_000 / installedCU) : null, racks: colocated.length });
  }
  return rows;
}

const SORT_VALUE: Record<SitesSortKey, (row: SiteRow) => number | string> = {
  name: row => row.name, region: row => row.regionName, capacity: row => row.usableCU,
  power: row => row.powerHeadroom ?? Number.NEGATIVE_INFINITY, cooling: row => row.coolingHeadroom ?? Number.NEGATIVE_INFINITY,
  energy: row => row.energyBasisBps ?? Number.POSITIVE_INFINITY, reliability: row => row.reliabilityBps ?? -1,
};

/** Stable sort: equal values keep the order the engine lists them in. */
export function sortSiteRows(rows: readonly SiteRow[], key: SitesSortKey, descending: boolean): SiteRow[] {
  const value = SORT_VALUE[key];
  return rows.map((row, index) => ({ row, index })).sort((a, b) => {
    const left = value(a.row), right = value(b.row);
    const order = typeof left === 'string' && typeof right === 'string' ? left.localeCompare(right, 'en-US') : Number(left) - Number(right);
    return (descending ? -order : order) || a.index - b.index;
  }).map(item => item.row);
}

/** Clicking a sorted column flips its direction; another column starts ascending. */
export function withSort(state: SitesScreenState, key: SitesSortKey): SitesScreenState {
  return { ...state, sort: { key, descending: state.sort.key === key ? !state.sort.descending : false } };
}
