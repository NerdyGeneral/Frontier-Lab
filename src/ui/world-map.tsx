'use client';

import { useId, useState } from 'react';
import type { CSSProperties, KeyboardEvent } from 'react';
import { Building2, CircleAlert, MapPin } from 'lucide-react';
import { regionalEnergyTerms } from '../content/facility-regions';
import { AI_FACTIONS, FACTION_IDS } from '../content/governance/factions-defense';
import { AI_LAWS, JURISDICTION_IDS, JURISDICTIONS } from '../content/governance/jurisdictions';
import { WORLD_REGIONS, WORLD_REGION_JURISDICTIONS, type WorldRegionId } from '../content/industry/world-regions';
import type { GameState } from '../contracts/types';
import { governmentJurisdictionAccessBps } from '../modules/world-certificates';
import { Metric, Metrics, Section } from './components';
import type { PanelProps } from './panels';
import { researchPercent as percent } from './research-era-view';
import { useStudioWorldSelection } from './studio-interaction-context';
import { SystemWorkspace } from './system-workspace';
import { StudioLockNote } from './studio-lock-note';

export const WORLD_LOCK = 'Act IV opens when Act III is complete.';

export function WorldViewSwitch({ value, onChange }: { value: 'list' | 'map'; onChange: (value: 'list' | 'map') => void }) {
  return <div className="operations-workspace-tabs world-view-switch" role="group" aria-label="World presentation">
    <button type="button" aria-pressed={value === 'list'} onClick={() => onChange('list')}>List</button><button type="button" aria-pressed={value === 'map'} onClick={() => onChange('map')}>Map</button>
  </div>;
}

function moveRegion(event: KeyboardEvent<HTMLButtonElement>, index: number) {
  const delta = event.key === 'ArrowRight' || event.key === 'ArrowDown' ? 1 : event.key === 'ArrowLeft' || event.key === 'ArrowUp' ? -1 : 0;
  const next = event.key === 'Home' ? 0 : event.key === 'End' ? WORLD_REGIONS.length - 1 : (index + delta + WORLD_REGIONS.length) % WORLD_REGIONS.length;
  if (!delta && event.key !== 'Home' && event.key !== 'End') return;
  event.preventDefault();
  event.currentTarget.parentElement?.querySelectorAll<HTMLButtonElement>('[data-world-region]')[next]?.focus();
}

export function WorldRegionMap({ game, region, onSelect, access, compact = false }: {
  game: GameState; region?: string; onSelect: (region: WorldRegionId) => void; access?: Readonly<Record<string, number | null>>; compact?: boolean;
}) {
  const world = game.slices.world, owner = game.playerCompanyId;
  const sites = Object.values(game.slices.compute.facilities).filter(site => site.status === 'active');
  const offers = Object.values(game.slices.products.offers).filter(offer => offer.companyId === owner && offer.status === 'active');
  const regionsAccess = access ?? Object.fromEntries(JURISDICTION_IDS.map(id => [id, offers.length ? Math.max(...offers.map(offer => governmentJurisdictionAccessBps(game, offer, id))) : null]));
  return <div className="governance-map-wrap">
    <div className="governance-region-map" role="group" aria-label="World regions map">
      {WORLD_REGIONS.map((row, index) => {
        const jurisdictionId = WORLD_REGION_JURISDICTIONS[row.id], law = world.governance.jurisdictions[jurisdictionId];
        const regionalSites = sites.filter(site => regionalEnergyTerms(site.region).worldRegion === row.id);
        const ownSites = regionalSites.filter(site => site.companyId === owner).length;
        const visibleAccess = regionsAccess[jurisdictionId];
        const detail = 'Tier ' + law.level + ' · ' + ownSites + ' owned / ' + (regionalSites.length - ownSites) + ' other sites';
        return <button key={row.id} type="button" data-world-region={row.id} data-law-level={law.level} aria-pressed={region === row.id}
          className="governance-region" style={{ left: row.x / 10 + '%', top: row.y / 5 + '%', '--world-access': (visibleAccess ?? 0) / 100 + '%' } as CSSProperties}
          aria-label={row.name + ' · ' + JURISDICTIONS[jurisdictionId].name + ' · ' + detail + (visibleAccess != null ? ' · ' + percent(visibleAccess) + ' access' : '')}
          onKeyDown={event => moveRegion(event, index)} onClick={() => onSelect(row.id)}>
          {!compact && <span className="governance-region-ring" aria-hidden="true">{regionalSites.length ? <Building2 size={13} /> : <MapPin size={13} />}</span>}
          <span><strong>{row.name}</strong><small>{compact ? 'Tier ' + law.level + ' · ' + ownSites + ' owned' : detail}{!compact && visibleAccess != null && ' · ' + percent(visibleAccess) + ' access'}</small></span>
        </button>;
      })}
    </div>
    <div className="governance-faction-strip" aria-label="Factions on the map">{FACTION_IDS.map(factionId => {
      const threat = world.containment.threat?.factionId === factionId;
      const standing = world.factions.rows[factionId].standing[owner] ?? AI_FACTIONS[factionId].standing;
      return <a key={factionId} href={'#world-containment/faction/' + factionId} data-threat={threat || undefined}>
        <span aria-hidden="true" className="governance-region-ring" style={{ '--world-access': standing + '%' } as CSSProperties}>{threat && <CircleAlert size={14} />}</span>
        <strong>{AI_FACTIONS[factionId].name}</strong><small>{standing} standing</small>
      </a>;
    })}</div>
  </div>;
}

const HOME_STATIONS = [
  { name: 'Data', detail: 'Integrity datasets and rights', href: '#data' },
  { name: 'Training', detail: 'Model design and capacity', href: '#lab-projects' },
  { name: 'Evaluation', detail: 'Certification and paid audits', href: '#world-governments' },
  { name: 'Team', detail: 'Policy analyst and envoy slots', href: '#fleet' },
  { name: 'Compute', detail: 'Defender and its compute budget', href: '#world-containment/defender' },
  { name: 'Release', detail: 'Public products and regional access', href: '#product' },
];

export function WorldHomeScene({ game, onOpenRegion, showMap }: { game: GameState; onOpenRegion: (regionId: WorldRegionId) => void; showMap: boolean }) {
  const sites = Object.values(game.slices.compute.facilities).filter(site => site.companyId === game.playerCompanyId);
  const limit = sites.find(site => site.lastBottleneck)?.lastBottleneck;
  return <div className="world-workspace world-home-scene" aria-label="Region map scene">
    {showMap && <WorldRegionMap game={game} onSelect={onOpenRegion} compact />}
    <div className="world-home-stations" aria-label="World workstations">{HOME_STATIONS.map(station => <a key={station.name} href={station.href}><strong>{station.name}</strong><small>{station.detail}</small></a>)}</div>
    <p className="small-note"><a href="#campus">Campus</a> · {sites.filter(site => site.status === 'active').length} operational sites{limit && ' · ' + limit}</p>
  </div>;
}

export function WorldMapPanel({ game }: PanelProps) {
  const id = useId(), intent = useStudioWorldSelection();
  const [view, setView] = useState<'list' | 'map'>('map'), [selectedId, setSelectedId] = useState<string>(WORLD_REGIONS[0].id);
  const [seen, setSeen] = useState<number | null>(null);
  if (intent?.kind === 'world-region' && intent.intentId !== seen) {
    setSeen(intent.intentId); setSelectedId(intent.regionId);
  }
  const region = WORLD_REGIONS.find(row => row.id === selectedId), world = game.slices.world;
  if (world.unlockedWeek === null) return <Section id="world-map" title="Map" className="world-workspace"><StudioLockNote status>{WORLD_LOCK}</StudioLockNote></Section>;
  const jurisdictionId = region ? WORLD_REGION_JURISDICTIONS[region.id] : null;
  const jurisdiction = jurisdictionId ? world.governance.jurisdictions[jurisdictionId] : null;
  const sites = region ? Object.values(game.slices.compute.facilities).filter(site => regionalEnergyTerms(site.region).worldRegion === region.id) : [];
  return <Section id="world-map" title="Map" className="world-workspace">
    <SystemWorkspace id={id} view={view} label="Governance region map" listLabel="World regions" selectedId={region?.id ?? null} onSelect={setSelectedId}
      toolbar={<><WorldViewSwitch value={view} onChange={setView} />{view === 'map' && <WorldRegionMap game={game} region={selectedId} onSelect={setSelectedId} />}</>}
      groups={[{ id: 'regions', items: WORLD_REGIONS.map(row => ({ id: row.id, title: row.name, meta: JURISDICTIONS[WORLD_REGION_JURISDICTIONS[row.id]].name,
        badge: { label: 'Tier ' + world.governance.jurisdictions[WORLD_REGION_JURISDICTIONS[row.id]].level } })) }]}
      status={{ label: 'World status', items: [{ id: 'pressure', label: 'World pressure', value: percent(world.pressureBps) },
        { id: 'jurisdictions', label: 'Jurisdictions', value: Object.keys(world.governance.jurisdictions).length },
        { id: 'threat', label: 'Active threat', value: world.containment.threat ? <a href="#world-crisis">{world.containment.threat.strength} points · Crisis response</a> : 'None' },
        { id: 'progress', label: 'Act IV progress', value: world.actIV.streak + ' of 4 weeks' }] }}
      placeholder={<p role="status">This region is unavailable. Choose a region from the map or list.</p>}
      detail={region && jurisdictionId && jurisdiction ? { title: region.name, eyebrow: JURISDICTIONS[jurisdictionId].name,
        tabsLabel: 'Region details', activeTab: 'overview', onTabChange: () => undefined,
        tabs: [{ id: 'overview', label: 'Overview', content: <>
          <Metrics><Metric label="Law tier">{jurisdiction.level} · {AI_LAWS[jurisdiction.level].name}</Metric><Metric label="Owned facilities">{sites.filter(site => site.companyId === game.playerCompanyId).length}</Metric></Metrics>
          {!!sites.length && <ul className="world-record-list">{sites.map(site => <li key={site.id}>{site.companyId === game.playerCompanyId ? <a href={'#sites/' + encodeURIComponent(site.id)}>{site.name}</a> : site.name}<span>{game.slices.company.companies[site.companyId]?.name}</span></li>)}</ul>}
        </> }], action: <a href={'#world-governments/' + jurisdictionId}>Review laws and certificates</a>,
      } : null} />
  </Section>;
}
