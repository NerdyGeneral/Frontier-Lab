'use client';

import { Fragment, useEffect, useMemo, useState } from 'react';
import type { CSSProperties, KeyboardEvent, ReactNode } from 'react';
import { Building2, ChevronDown, ChevronRight, Factory, MapPin } from 'lucide-react';
import { CONTENT } from '../content/catalog';
import { getRegionalSiteTerms, siteClassDefinition } from '../content/facility-regions';
import { ENERGY_RULES, ENERGY_TERMS, type EnergyTermWeeks } from '../content/industry/energy-market';
import { SITE_CLASSES, WORLD_REGIONS, WORLD_REGION_JURISDICTIONS, type SiteClassId, type WorldRegionId } from '../content/industry/world-regions';
import { MATERIAL_DISCOUNTS } from '../content/supply/commodities';
import type { CommandPayload, GameState } from '../contracts/types';
import { RESOURCE_SCALE } from '../contracts/types';
import { formatMoney } from '../core/math';
import { getIndustryEnergyView } from '../modules/industry-energy';
import { getSupplyView } from '../modules/industry-supply';
import { getInfrastructureView, getRegionalFacilityForecast } from '../modules/infrastructure';
import { activeRackRelocation } from '../modules/rack-relocation';
import { hasResearch } from '../modules/research';
import { formatWorkPoints } from '../modules/workforce-points';
import { ActionControl, Metric, Metrics } from './components';
import { FacilityRetrofitsPanel, FacilityRetrofitsStatus } from './facility-retrofits-panel';
import { getGameSectionVisibility } from './guide-links';
import { HardwarePurchasePreview } from './hardware-purchase-preview';
import { ModelSlotCard } from './model-slot-card';
import { IncludeMaterialsChoice } from './order-materials';
import type { PanelProps } from './panels';
import { RackRelocationControls } from './rack-relocation-controls';
import { ReliabilityPanel } from './reliability-panel';
import { researchPercent as percent } from './research-era-view';
import { RivalRackSaleControl, RivalRackSaleHistory } from './rival-deal-controls';
import { BuildEstimate, defaultReserve, ReserveField, reserveCents, SiteAutoBuild } from './site-auto-build';
import { SiteMemory } from './site-memory';
import { SiteProfileWorkspace } from './site-profile-workspace';
import { DEFAULT_BUY_DRAFT, MaterialsBuyForm, type MaterialsBuyDraft } from './silicon-materials';
import { afterNavigation } from './scroll-after-navigation';
import { ScreenTabs, screenPanel, useScreenTab } from './screen-tabs';
import {
  COLOCATION_ROW, HOME_REGION, SITES_OVERLAYS, SITES_TABS, initialSitesScreenState, regionSummaries, siteRows, sitesRequestState, sitesTabForFocus, sitesTabPanel, sortSiteRows,
  withOverlay, withRegion, withSort, type RegionSummary, type SiteRow, type SitesOverlay, type SitesScreenState, type SitesSortKey, type SitesTab,
} from './sites-power-model';
import type { StudioPanelId } from '../core/studio-tasks';
import type { StudioSectionScreenProps } from './studio-section-screens';
import { useStudioEntryTask } from './studio-interaction-context';
import { StudioLockNote } from './studio-lock-note';
import { SupplyMaterialReading } from './supply-material-reading';
import { WorkspacePager } from './workspace-views';

type Infrastructure = ReturnType<typeof getInfrastructureView>;
type RackView = Infrastructure['racks'][number];
type ActionProps = Pick<PanelProps, 'game' | 'canAct' | 'onQueue'>;

/** Capacity, power and cooling to at most one decimal place. */
const units = (value: number) => (value / RESOURCE_SCALE).toLocaleString('en-US', { maximumFractionDigits: 1 });
const regionName = (id: WorldRegionId) => WORLD_REGIONS.find(region => region.id === id)!.name;
const discountShare = Math.round((MATERIAL_DISCOUNTS.valueBps - 10_000) / 100);

/* ---------------------------------------------------------------------------
 * The map: eight regions, shown once, with a visible overlay switch.
 * ------------------------------------------------------------------------- */

/** What one region's marker says under each overlay. */
export function regionMarkerLine(summary: RegionSummary, overlay: SitesOverlay, lawOpen: boolean): string {
  switch (overlay) {
    case 'sites': return summary.activeSites + summary.buildingSites
      ? (summary.activeSites + summary.buildingSites) + (summary.activeSites + summary.buildingSites === 1 ? ' site' : ' sites') + ' · ' + units(summary.usableCU) + ' CU'
      : 'No sites';
    case 'energy': return 'Energy ' + percent(summary.energyBasisBps) + (summary.lastChargeCents !== null ? ' · ' + formatMoney(summary.lastChargeCents) : '');
    case 'law': return !lawOpen || !summary.law ? 'Laws from Act IV' : 'Tier ' + summary.law.tier + (summary.law.accessBps !== null ? ' · ' + percent(summary.law.accessBps) + ' access' : '');
    case 'materials': return summary.materials ? 'Kits ' + formatMoney(summary.materials.kitsCents) + ' · ' + summary.materials.kitsStock.toLocaleString('en-US') + ' held' : 'Prices after supply research';
  }
}

function moveRegion(event: KeyboardEvent<HTMLButtonElement>, index: number, onRegion: (region: WorldRegionId) => void) {
  const delta = event.key === 'ArrowRight' || event.key === 'ArrowDown' ? 1 : event.key === 'ArrowLeft' || event.key === 'ArrowUp' ? -1 : 0;
  if (!delta && event.key !== 'Home' && event.key !== 'End') return;
  const next = event.key === 'Home' ? 0 : event.key === 'End' ? WORLD_REGIONS.length - 1 : (index + delta + WORLD_REGIONS.length) % WORLD_REGIONS.length;
  event.preventDefault();
  onRegion(WORLD_REGIONS[next].id);
  event.currentTarget.parentElement?.querySelectorAll<HTMLButtonElement>('[data-region]')[next]?.focus();
}

/** The overlay switch and the map. Selection and overlay are owned by the screen. */
export function SitesRegionMap({ summaries, overlay, region, lawOpen, onOverlay, onRegion }: {
  summaries: readonly RegionSummary[]; overlay: SitesOverlay; region: WorldRegionId; lawOpen: boolean;
  onOverlay: (overlay: SitesOverlay) => void; onRegion: (region: WorldRegionId) => void;
}) {
  return <div className="sites-map-card" id="sites-power-map">
    <div className="sites-overlay-switch" role="group" aria-label="Map overlay">{SITES_OVERLAYS.map(item =>
      <button type="button" key={item.id} aria-pressed={overlay === item.id} onClick={() => onOverlay(item.id)}>{item.label}</button>)}</div>
    <div className="sites-map" role="group" aria-label={'Regions · ' + SITES_OVERLAYS.find(item => item.id === overlay)!.label + ' overlay'} data-overlay={overlay}>
      {WORLD_REGIONS.map((definition, index) => {
        const summary = summaries.find(row => row.id === definition.id)!;
        const owned = summary.activeSites + summary.buildingSites > 0;
        const line = regionMarkerLine(summary, overlay, lawOpen);
        return <button type="button" key={definition.id} data-region={definition.id} className={'sites-map-region' + (owned ? ' is-owned' : '')}
          data-law-tier={overlay === 'law' && summary.law ? summary.law.tier : undefined}
          style={{ '--region-x': definition.x / 10 + '%', '--region-y': definition.y / 5 + '%' } as CSSProperties}
          aria-pressed={region === definition.id} aria-label={definition.name + ' · ' + line}
          onClick={() => onRegion(definition.id)} onKeyDown={event => moveRegion(event, index, onRegion)}>
          {summary.fabs ? <Factory size={15} aria-hidden="true" /> : owned ? <Building2 size={15} aria-hidden="true" /> : <MapPin size={15} aria-hidden="true" />}
          <span><strong>{definition.name}</strong><small>{line}</small></span>
        </button>;
      })}
    </div>
  </div>;
}

/* ---------------------------------------------------------------------------
 * Orders configured in place.
 * ------------------------------------------------------------------------- */

export interface SiteDraft { siteClass: SiteClassId; hardwareId: string; racks: number; includeMaterials: boolean; autoBuild?: boolean; reserve?: string; targetCU?: string }
export const DEFAULT_SITE_DRAFT: SiteDraft = { siteClass: 'standard', hardwareId: 'general', racks: 1, includeMaterials: true };

/** The order a site draft makes in a region. The first data center has no region (it opens at home). */
export function siteOrderPayload(region: WorldRegionId, draft: SiteDraft, firstSite: boolean): CommandPayload | null {
  const cash = reserveCents(draft.reserve ?? defaultReserve);
  if (draft.autoBuild && cash < 0) return null;
  const auto = draft.autoBuild ? { autoBuild: { hardwareId: draft.hardwareId, target: draft.racks, reserveCents: cash } } : {};
  if (firstSite) return region === HOME_REGION ? { kind: 'start_facility', ...auto, includeMaterials: draft.includeMaterials } : null;
  return { kind: 'start_facility', ...auto, region, ...(draft.siteClass === 'campus' ? { siteClass: 'campus' as const } : {}), includeMaterials: draft.includeMaterials };
}

/** Build a site here: class, planned racks, the materials choice and its three prices, then Reserve. Hook-free. */
export function SiteOrderForm({ game, canAct, onQueue, region, draft, onDraft, firstSite }: ActionProps & {
  region: WorldRegionId; draft: SiteDraft; onDraft: (draft: SiteDraft) => void; firstSite: boolean;
}) {
  const requested=draft.targetCU??'';
  const campusReady = !firstSite && hasResearch(game, game.playerCompanyId, 'IND9');
  const siteClass = campusReady ? draft.siteClass : 'standard';
  const terms = siteClassDefinition(siteClass);
  const maxRacks = Math.max(1, CONTENT.infrastructure.siteSlotsCU * terms.slotsMultiplier / CONTENT.infrastructure.rackCU);
  const racks = Math.max(draft.autoBuild ? 0 : 1, Math.min(draft.racks, maxRacks));
  const payload = siteOrderPayload(region, { ...draft, siteClass, racks }, firstSite);
  if (firstSite && region !== HOME_REGION) return <div className="sites-order" id="sites-build-form">
    <h4>Build a site here</h4>
    <p className="small-note">Your first data center opens in {regionName(HOME_REGION)}. Once it is operational you can build in any region.</p>
  </div>;
  const forecast = getRegionalFacilityForecast(game, firstSite ? undefined : region, draft.hardwareId, racks, CONTENT, siteClass, draft.includeMaterials);
  const requestedCU=Number(requested);
  const targetRacks=Number.isFinite(requestedCU)&&requestedCU>0?Array.from({length:maxRacks},(_,i)=>i+1).find(n=>
    getRegionalFacilityForecast(game,firstSite?undefined:region,draft.hardwareId,n,CONTENT,siteClass,draft.includeMaterials).usableCU>=requestedCU*RESOURCE_SCALE):undefined;
  const set = (patch: Partial<SiteDraft>) => onDraft({ ...draft, ...patch });
  return <div className="sites-order" id="sites-build-form">
    <h4>{firstSite ? 'Build your first data center' : 'Build a site here'}</h4>
    {/* The choices and what they give, then the price and the button: side by side where the form is wide. */}
    <div className="sites-order-choices"><div className="industry-form-row">
      {!firstSite && <label>Site class<select value={siteClass} disabled={!canAct} onChange={event => set({ siteClass: event.target.value as SiteClassId })}>
        {SITE_CLASSES.map(item => <option key={item.id} value={item.id} disabled={item.id === 'campus' && !campusReady}>{item.name}{item.id === 'campus' && !campusReady ? ' · needs Campus engineering' : ''}</option>)}
      </select></label>}
      <label>Planned hardware<select value={draft.hardwareId} disabled={!canAct || !racks} onChange={event => set({ hardwareId: event.target.value })}>{CONTENT.hardware.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label>
      <label>Planned racks<select value={racks} disabled={!canAct} onChange={event => set({ racks: Number(event.target.value) })}>{draft.autoBuild && <option value={0}>Construction only</option>}{Array.from({ length: maxRacks }, (_, index) => <option key={index + 1} value={index + 1}>{index + 1}</option>)}</select></label>
    </div>
    <Metrics><Metric label="Space for racks">{units(CONTENT.infrastructure.siteSlotsCU * terms.slotsMultiplier)} CU</Metric><Metric label="Usable compute with this plan">{units(forecast.usableCU)} CU</Metric>
      <Metric label="Power / cooling limit">{units(forecast.powerUnits)} / {units(forecast.coolingUnits)}</Metric><Metric label="Site upkeep">{formatMoney(forecast.fixedCentsPerWeek)} / week</Metric>
      <Metric label="Operations points / week">{formatWorkPoints(forecast.requiredStaff)}</Metric><Metric label="Construction">{formatMoney(forecast.constructionCents)} · {forecast.constructionWeeks} weeks minimum</Metric></Metrics></div>
    <div className="sites-order-commit">{forecast.materials && <SupplyMaterialReading game={game} region={forecast.materials.region} kind="kits" quantity={forecast.materials.kits} />}
      <IncludeMaterialsChoice checked={draft.includeMaterials} onChange={includeMaterials => set({ includeMaterials })} plan={forecast.materialsPlan} />
      <div className="site-auto">
        <label className="site-auto-check"><input type="checkbox" checked={!!draft.autoBuild} disabled={!canAct} onChange={event=>set({ autoBuild:event.target.checked, racks:event.target.checked?racks:Math.max(racks,1) })}/>Auto-complete site and install racks</label>
        {draft.autoBuild && <div className="site-auto-form">
          <div className="industry-form-row"><label>Target usable CU<input type="number" min="1" placeholder="Optional" value={requested} disabled={!canAct} onChange={e=>set({targetCU:e.target.value})}/></label>
            <button type="button" disabled={!canAct||!targetRacks||targetRacks===racks} onClick={()=>targetRacks&&set({racks:targetRacks})}>{targetRacks?'Use '+targetRacks+' rack'+(targetRacks===1?'':'s'):'Size this site'}</button>
          </div>
          {requested && !targetRacks && <p className="bottleneck">Target unavailable. Check power, cooling and site limits. The planned rack count is unchanged.</p>}
          <div className="industry-form-row"><ReserveField value={draft.reserve ?? defaultReserve} disabled={!canAct} onChange={reserve=>set({reserve})}/></div>
          <BuildEstimate hardwareId={draft.hardwareId} count={racks} remaining={forecast.materialsPlan?.netCents ?? forecast.constructionCents}/>
          <p className="small-note">Uses available Operations staff. Choose Construction only under Planned racks to skip hardware.</p>
        </div>}
      </div>
      {!draft.autoBuild && <p className="small-note">Reserve the land, then fund construction in stages from the site’s row under Your sites and racks. Racks are bought separately.</p>}
      <ActionControl game={game} payload={payload} emptyReason="Enter a cash reserve in whole dollars." label={draft.autoBuild ? 'Reserve & auto-build' : siteClass === 'campus' ? 'Reserve campus' : 'Reserve site'} taskAction="site-decision" canAct={canAct} onQueue={onQueue} /></div>
  </div>;
}

/** Buy GPU racks for a site in this region or for rented colocation space. */
function RackOrderForm({ game, canAct, onQueue, destinations }: ActionProps & { destinations: readonly { id: string; name: string }[] }) {
  const [hardwareId, setHardwareId] = useState('general');
  const [location, setLocation] = useState(destinations[0]?.id ?? COLOCATION_ROW);
  const [previewOpen, setPreviewOpen] = useState(false);
  const hardware = CONTENT.hardware.find(item => item.id === hardwareId) ?? CONTENT.hardware[0];
  const destination = destinations.find(item => item.id === location) ?? destinations[0];
  const payload = destination ? { kind: 'order_rack' as const, hardwareId: hardware.id, location: destination.id } : null;
  return <div className="sites-order">
    <h4>Buy a GPU rack</h4>
    <div className="sites-order-choices"><div className="industry-form-row">
      <label>Hardware<select value={hardware.id} disabled={!canAct} onChange={event => setHardwareId(event.target.value)}>{CONTENT.hardware.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label>
      <label>Destination<select value={destination?.id ?? ''} disabled={!canAct} onChange={event => setLocation(event.target.value)}>{destinations.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label>
    </div>
    <Metrics><Metric label="Rack capacity">{units(CONTENT.infrastructure.rackCU)} CU · {units(hardware.memoryMUPerCU)} MU per CU</Metric><Metric label="Training / serving speed">{hardware.trainingMultiplier}× / {hardware.servingMultiplier}×</Metric>
      <Metric label="GPU use cost">{formatMoney(hardware.variableCentsPerCUw)} / CUw</Metric><Metric label="Delivery and install">{CONTENT.infrastructure.deliveryWeeks} weeks · {formatWorkPoints(CONTENT.infrastructure.installationStaffWeeks)} Operations points</Metric></Metrics></div>
    <div className="sites-order-commit"><details className="sites-preview" onToggle={event => setPreviewOpen(event.currentTarget.open)}>
      <summary>What this rack changes for your workloads</summary>
      <HardwarePurchasePreview game={game} payload={payload} active={previewOpen} />
    </details>
      <ActionControl game={game} payload={payload} label="Order GPU rack" canAct={canAct} onQueue={onQueue} emptyReason="Choose where the rack goes." /></div>
  </div>;
}

function EnergyContractControl({ game, canAct, onQueue, unlocked }: ActionProps & { unlocked: boolean }) {
  const [term, setTerm] = useState<EnergyTermWeeks>(13);
  const energy = getIndustryEnergyView(game);
  if (!unlocked) return <p className="small-note">Electricity is bundled into your compute bill. Complete <a href="#technology/IND1">Industrial operations</a> to buy it on the spot market or sign a fixed contract.</p>;
  const offer = energy.offers.find(item => item.termWeeks === term)!;
  const fixed = energy.contract && energy.contract.endWeek > game.week ? energy.contract : null;
  return <div className="sites-order" id="sites-energy-contract">
    <p className="small-note">One contract covers every site you own. {fixed ? 'Current fixed rate ' + percent(fixed.rateBps) + ' until Week ' + fixed.endWeek + '.' : 'You pay the spot index now.'}</p>
    <div className="sites-term-switch" role="group" aria-label="Contract length">{ENERGY_TERMS.map(value =>
      <button type="button" key={value} aria-pressed={term === value} disabled={!canAct} onClick={() => setTerm(value)}>{value} weeks</button>)}</div>
    <p className="small-note">Fixed rate {percent(offer.rateBps)} · Weeks {offer.startWeek}–{offer.endWeek - 1} · seasonal mean {percent(offer.seasonalMeanBps)}</p>
    <ActionControl game={game} canAct={canAct} onQueue={onQueue} payload={{ kind: 'sign_energy_contract', termWeeks: term }} label="Sign energy contract" taskAction="energy-decision" />
  </div>;
}

function MaterialsPurchase({ game, canAct, onQueue, region }: ActionProps & { region: WorldRegionId }) {
  const [draft, setDraft] = useState<MaterialsBuyDraft>(DEFAULT_BUY_DRAFT);
  return <MaterialsBuyForm game={game} canAct={canAct} onQueue={onQueue} region={region} draft={draft} onDraft={setDraft} />;
}

/* ---------------------------------------------------------------------------
 * The selected region's detail beside the map, and what you can build or buy there under it.
 * ------------------------------------------------------------------------- */

/** `lead` marks the block that matches the map overlay: a stacked layout shows it first, a wide one highlights it. */
function Block({ id, title, lead, children }: { id?: string; title: string; lead?: boolean; children: ReactNode }) {
  return <section className="sites-block" id={id} aria-label={title} data-lead={lead || undefined}><h4>{title}</h4>{children}</section>;
}

function RegionDetail(props: ActionProps & {
  summary: RegionSummary; infrastructure: Infrastructure; overlay: SitesOverlay; locked: string | null; energyUnlocked: boolean;
  firstSite: boolean; draft: SiteDraft; onDraft: (draft: SiteDraft) => void; onOpenRow: (rowId: string) => void;
}) {
  const { game, summary, infrastructure, overlay, locked, energyUnlocked, firstSite, draft, onDraft, onOpenRow } = props;
  const sites = infrastructure.facilities.filter(site => summary.siteIds.includes(site.id));
  const active = sites.filter(site => site.status === 'active');
  const fabs = Object.values(game.slices.industry.fabs).filter(fab => fab.companyId === game.playerCompanyId && summary.siteIds.includes(fab.siteId));
  const newSite = getRegionalSiteTerms(CONTENT.infrastructure, firstSite && summary.id===HOME_REGION ? undefined : summary.id);
  const pools = infrastructure.pools.filter(pool => pool.ownership === 'owned' && summary.siteIds.includes(pool.location) && pool.bottleneck);
  const energy = getIndustryEnergyView(game);
  const jurisdiction = WORLD_REGION_JURISDICTIONS[summary.id];
  const destinations = [...active.map(site => ({ id: site.id, name: site.name })), { id: COLOCATION_ROW, name: 'Rented colocation space' }];
  const blocks: Record<SitesOverlay, ReactNode> = {
    sites: <Block key="sites" title="What you own here" lead={overlay === 'sites'}>
      {sites.length || fabs.length ? <ul className="sites-owned-list">{sites.map(site => <li key={site.id}>
        <button type="button" className="sites-link-button" onClick={() => onOpenRow(site.id)}>{site.name}</button>
        <span>{site.paused ? 'Construction paused' : site.status === 'active' ? units(site.activeCU) + ' / ' + units(site.installedCU) + ' CU usable' : site.stageName}</span>
      </li>)}{fabs.map(fab => <li key={fab.id}><a href={'#fabs/' + encodeURIComponent(fab.id)}>{fab.name}</a><span>Fab · {fab.paused ? 'Paused' : fab.status === 'active' ? 'Operating' : 'Under construction'}</span></li>)}</ul>
        : <p className="small-note">Nothing yet. A new standard site here gets {units(newSite.powerUnits)} power and {units(newSite.coolingUnits)} cooling units and costs {formatMoney(newSite.fixedCentsPerWeek)} a week to run.</p>}
    </Block>,
    energy: <Block key="energy" id="sites-energy" title="Energy" lead={overlay === 'energy'}>
      <Metrics><Metric label="Regional price">{percent(summary.energyBasisBps)} of the index</Metric><Metric label="Next spot index">{percent(energy.nextSpotBps)}</Metric>
        <Metric label="Charged here last week">{summary.lastChargeCents !== null ? formatMoney(summary.lastChargeCents) : 'Nothing'}</Metric></Metrics>
      {!locked && <EnergyContractControl {...props} unlocked={energyUnlocked} />}
    </Block>,
    law: <Block key="law" title="Law" lead={overlay === 'law'}>
      {summary.law ? <>
        <Metrics><Metric label="Jurisdiction">{summary.jurisdiction}</Metric><Metric label="Law">Tier {summary.law.tier} · {summary.law.name}</Metric>
          <Metric label="Certification asked">Tier {summary.law.requestedTier}</Metric><Metric label="Your models’ access">{summary.law.accessBps !== null ? percent(summary.law.accessBps) : 'No live product'}</Metric>
          <Metric label="Valid certificates">{summary.law.validCertificates}</Metric></Metrics>
        {summary.law.proposal && <p className="bottleneck">Tier {summary.law.proposal.tier} takes effect in Week {summary.law.proposal.week}.</p>}
        <p className="small-note">You may build and run sites here under any law tier. The law decides which of your models may serve customers in {summary.jurisdiction}.</p>
        <a href={'#world-governments/' + jurisdiction}>Laws, certification and grants in World → Jurisdictions</a>
      </> : <p className="small-note">Jurisdictions set their AI laws from Act IV, once Act III is complete. Until then you may build and serve anywhere.</p>}
    </Block>,
    materials: <Block key="materials" title="Materials" lead={overlay === 'materials'}>
      {summary.materials ? <>
        <Metrics><Metric label="Construction kits">{formatMoney(summary.materials.kitsCents)} each · {summary.materials.kitsStock.toLocaleString('en-US')} held</Metric>
          <Metric label="Fabrication substrate">{formatMoney(summary.materials.substrateCents)} each · {summary.materials.substrateStock.toLocaleString('en-US')} held</Metric>
          <Metric label="Arriving by freight">{summary.materials.inbound.toLocaleString('en-US')} units</Metric></Metrics>
        <p className="small-note">Optional. Orders here use stock held in {summary.name} first and get a discount worth about {discountShare}% more than the materials’ base price.</p>
        {!locked && <MaterialsPurchase {...props} region={summary.id} />}
        <a href="#supply-chain/freight">Ship stock between regions in Silicon → Materials</a>
      </> : <p className="small-note">Materials are never required. Research <a href="#technology/SUP1">Regional supply markets</a> to see prices and buy kits or substrate for a discount.</p>}
    </Block>,
  };
  // The blocks keep one order in the page; the style sheet lifts the overlay's block to the top where they are stacked.
  return <><section className="sites-region-detail" id="sites-region-detail" aria-label={summary.name + ' details'}>
    <header><span className="studio-eyebrow">{summary.jurisdiction}</span><h3>{summary.name}</h3></header>
    {blocks.sites}
    <Block title="Power and cooling">
      {active.length ? <ul className="sites-owned-list">{active.map(site => {
        const limit = site.powerDemand > site.powerLimit ? 'Power limits this site' : site.coolingDemand > site.coolingLimit ? 'Cooling limits this site' : 'Within its limits';
        return <li key={site.id}><strong>{site.name}</strong><span>Power {units(site.powerDemand)} / {units(site.powerLimit)} · Cooling {units(site.coolingDemand)} / {units(site.coolingLimit)}</span><span>{limit}</span></li>;
      })}</ul> : <p className="small-note">A standard site here: {units(newSite.powerUnits)} power and {units(newSite.coolingUnits)} cooling units.</p>}
      <p className="small-note">Reliability: {summary.installedCU ? units(summary.usableCU) + ' of ' + units(summary.installedCU) + ' installed CU usable next week.' : 'no installed racks here.'}</p>
      {pools.map(pool => <p key={pool.id} className="bottleneck">{pool.name}: {pool.bottleneck}</p>)}
    </Block>
    {blocks.energy}{blocks.law}{blocks.materials}
    {locked && <p className="small-note">Building a site or buying racks here opens after your first sale.</p>}
  </section>
  {!locked && <section className="sites-region-actions" aria-labelledby="sites-region-actions-heading">
    <h3 id="sites-region-actions-heading">Build and buy in {summary.name}</h3>
    <SiteOrderForm {...props} region={summary.id} draft={draft} onDraft={onDraft} firstSite={firstSite} />
    <RackOrderForm key={summary.id} {...props} destinations={destinations} />
  </section>}</>;
}

/* ---------------------------------------------------------------------------
 * All sites and racks, sortable, with per-site management in expandable rows.
 * ------------------------------------------------------------------------- */

const rackStatus = (rack: RackView, relocating: boolean) => relocating ? 'Relocating'
  : rack.status === 'ordered' ? 'Arrives Week ' + rack.arrivalWeek : rack.status === 'inventory' ? 'Ready to install'
    : rack.status === 'installing' ? 'Installing' : rack.status === 'parked' ? 'Parked' : 'Installed';

function RackControls(props: PanelProps & { rack: RackView }) {
  const { game, canAct, onQueue, rack } = props, relocation = activeRackRelocation(game, rack.id);
  return <div className="sites-rack-controls">
    <Metrics><Metric label="Capacity">{units(rack.cu)} CU / {units(rack.memoryMU)} MU</Metric><Metric label="Paid">{formatMoney(rack.purchaseCents)}</Metric><Metric label="Upkeep">{formatMoney(rack.fixedCostCents)} / week</Metric></Metrics>
    {rack.status === 'inventory' && <><ActionControl game={game} payload={{ kind: 'install_rack', rackId: rack.id }} label="Install rack" canAct={canAct} onQueue={onQueue} /><RivalRackSaleControl {...props} rackId={rack.id} /></>}
    {rack.status === 'installing' && <><progress value={rack.installationProgressBps} max={10000} aria-label={rack.name + ' installation'} /><p className="small-note">{formatWorkPoints(rack.completedInstallStaff)} / {formatWorkPoints(CONTENT.infrastructure.installationStaffWeeks)} Operations points{rack.readyWeek !== null ? ' · usable Week ' + rack.readyWeek : ''}</p></>}
    {rack.lastBottleneck && <p className="bottleneck">{rack.lastBottleneck}</p>}
    {(rack.status === 'installed' || rack.status === 'parked') && !relocation && <ActionControl game={game} payload={{ kind: 'set_rack_parked', rackId: rack.id, parked: rack.status !== 'parked' }} label={rack.status === 'parked' ? 'Activate rack' : 'Park rack'} canAct={canAct} onQueue={onQueue} compact />}
    {(rack.status === 'installed' || rack.status === 'parked') && <RackRelocationControls {...props} rackId={rack.id} />}
  </div>;
}

const RACKS_PER_PAGE = 8;
function SiteRacks(props: PanelProps & { automatic?: boolean; racks: RackView[]; highlight: string | null }) {
  const { game, racks, highlight } = props;
  const highlighted = highlight?.startsWith('rack:') ? highlight.slice(5) : null;
  const [open, setOpen] = useState<string | null>(highlighted);
  const [page, setPage] = useState(() => Math.max(0, Math.floor(racks.findIndex(rack => rack.id === highlighted) / RACKS_PER_PAGE)));
  if (!racks.length && props.automatic) return <p className="small-note">Auto-build will order racks as commissioning approaches.</p>;
  if (!racks.length) return <p className="small-note">No racks here yet. Buy one for this region under Map &amp; regions.</p>;
  const current = Math.min(page, Math.ceil(racks.length / RACKS_PER_PAGE) - 1);
  return <>
    <ul className="sites-rack-list" aria-label="Racks">{racks.slice(current * RACKS_PER_PAGE, (current + 1) * RACKS_PER_PAGE).map(rack => <li key={rack.id} data-highlight={rack.id === highlighted || undefined}>
      <button type="button" aria-expanded={open === rack.id} onClick={() => setOpen(open === rack.id ? null : rack.id)}>
        {open === rack.id ? <ChevronDown size={14} aria-hidden="true" /> : <ChevronRight size={14} aria-hidden="true" />}<strong>{rack.name} rack</strong><span>{rackStatus(rack, !!activeRackRelocation(game, rack.id))} · {units(rack.cu)} CU</span>
      </button>
      {open === rack.id && <RackControls {...props} rack={rack} />}
    </li>)}</ul>
    <WorkspacePager label="Racks" page={current} count={racks.length} size={RACKS_PER_PAGE} onChange={setPage} />
  </>;
}

function SiteRowDetail(props: PanelProps & { rowId: string; infrastructure: Infrastructure; highlight: string | null; onOpenPanel: (panel: string) => void }) {
  const { game, canAct, onQueue, rowId, infrastructure, highlight, onOpenPanel } = props;
  const racks = infrastructure.racks.filter(rack => rack.location === rowId);
  if (rowId === COLOCATION_ROW) return <div className="sites-row-detail"><RivalRackSaleHistory game={game} /><SiteRacks {...props} racks={racks} /></div>;
  const site = infrastructure.facilities.find(row => row.id === rowId);
  if (!site) return <p className="small-note" role="status">This site is no longer yours.</p>;
  const fabs = Object.values(game.slices.industry.fabs).filter(fab => fab.companyId === game.playerCompanyId && fab.siteId === site.id);
  const highlightedFab = highlight?.startsWith('fab:') ? highlight.slice(4) : null;
  const power = <section className="sites-block sites-site-power" aria-label="Power and cooling upgrades">
    <h4>Power and cooling</h4>
    <Metrics><Metric label="Power demand / limit">{units(site.powerDemand)} / {units(site.powerLimit)}</Metric><Metric label="Cooling demand / limit">{units(site.coolingDemand)} / {units(site.coolingLimit)}</Metric><Metric label="Site and rack upkeep">{formatMoney(site.fixedCostCents)} / week</Metric></Metrics>
    <FacilityRetrofitsStatus game={game} facilityId={site.id} />
    <div className="sites-retrofits">{(['power-feed', 'cooling-loop'] as const).map(kind => <FacilityRetrofitsPanel key={kind} {...props} facilityId={site.id} retrofitKind={kind} showStatus={false} idSuffix={'-' + kind} />)}</div>
  </section>;
  const hardware = <div className="sites-site-hardware">
    <section className="sites-block" aria-label="Racks at this site"><h4>Racks</h4><SiteRacks {...props} automatic={!!site.autoBuild?.target} racks={racks} /></section>
    {!!fabs.length && <section className="sites-block" aria-label="Fabs at this site"><h4>Fabs</h4><ul className="sites-owned-list">{fabs.map(fab => <li key={fab.id} data-highlight={fab.id === highlightedFab || undefined}>
      <a href={'#fabs/' + encodeURIComponent(fab.id)}>{fab.name}</a><span>{fab.paused ? 'Paused' : fab.status === 'active' ? 'Operating' : 'Under construction'}</span></li>)}</ul></section>}
    {site.materials && <SupplyMaterialReading game={game} region={site.materials.region} kind="kits" quantity={site.materials.kits} consumedWeek={site.materials.grantedWeek} />}
    <SiteMemory game={game} siteId={site.id} />
  </div>;
  const hardwareLabel = 'Racks · ' + racks.length + (fabs.length ? ' · Fabs · ' + fabs.length : '');
  return <div className={'sites-row-detail' + (site.status === 'active' ? ' campus-desktop-workspace' : '')}>
    <SiteAutoBuild key={site.id} game={game} canAct={canAct} onQueue={onQueue} siteId={site.id} />
    {site.status !== 'active' ? <><section className="sites-block" aria-label="Construction">
      <h4>Construction</h4>
      <Metrics><Metric label="Stage">{site.stageName}</Metric><Metric label="Time">{site.elapsedWeeks} / {site.requiredWeeks} weeks</Metric><Metric label="Work">{formatWorkPoints(site.completedStaff)} / {formatWorkPoints(site.requiredStaff)} Operations points</Metric>
        <Metric label="Paid / remaining">{formatMoney(site.paidCents)} / {formatMoney(site.remainingCostCents)}</Metric>{site.readyWeek !== null && <Metric label="Operational from">Week {site.readyWeek}</Metric>}</Metrics>
      {site.lastBottleneck && !(site.autoBuild && site.canFund) && <p className={site.autoBuild ? "small-note" : "bottleneck"}>{site.lastBottleneck}</p>}
      <div className="sites-inline-actions">
        {site.canFund && !site.autoBuild && <ActionControl game={game} payload={{ kind: 'fund_facility_stage', facilityId: site.id }} label={'Fund ' + site.stageName.toLowerCase()} canAct={canAct} onQueue={onQueue} />}
        {site.status === 'building' && <ActionControl game={game} payload={{ kind: 'set_facility_paused', facilityId: site.id, paused: !site.paused }} label={site.paused ? 'Resume construction' : 'Pause construction'} canAct={canAct} onQueue={onQueue} compact />}
      </div>
    </section>{hardware}</>
      /* An open site: power, hardware and the four profile views share one row of tabs. A link to a rack or fab opens on the hardware. */
      : <SiteProfileWorkspace key={highlight ?? 'site'} game={game} canAct={canAct} onQueue={onQueue} onOpenPanel={onOpenPanel} siteId={site.id} label="Site views"
        initialView={highlight?.startsWith('rack:') || highlightedFab ? 'hardware' : undefined}
        before={[{ id: 'power', label: 'Power and cooling', content: power }, { id: 'hardware', label: hardwareLabel, content: hardware }]} />}
  </div>;
}

const COLUMNS: readonly { key: SitesSortKey; label: string }[] = [
  { key: 'name', label: 'Site' }, { key: 'region', label: 'Region' }, { key: 'capacity', label: 'Usable compute' },
  { key: 'power', label: 'Power headroom' }, { key: 'cooling', label: 'Cooling headroom' }, { key: 'energy', label: 'Energy price' }, { key: 'reliability', label: 'Reliability' },
];

/** The sortable table. Hook-free; sort and expansion are owned by the screen. */
export function SitesTable({ rows, sort, expanded, onSort, onToggle, renderDetail }: {
  rows: readonly SiteRow[]; sort: SitesScreenState['sort']; expanded: string | null;
  onSort: (key: SitesSortKey) => void; onToggle: (rowId: string) => void; renderDetail: (rowId: string) => ReactNode;
}) {
  const sorted = sortSiteRows(rows, sort.key, sort.descending);
  const cell = (key: SitesSortKey, row: SiteRow) => key === 'name' ? null : key === 'region' ? row.regionName
    : key === 'capacity' ? units(row.usableCU) + ' / ' + units(row.installedCU) + ' CU'
      : key === 'power' ? row.powerHeadroom === null ? '—' : units(row.powerHeadroom)
        : key === 'cooling' ? row.coolingHeadroom === null ? '—' : units(row.coolingHeadroom)
          : key === 'energy' ? row.energyBasisBps === null ? 'In rent' : percent(row.energyBasisBps)
            : row.reliabilityBps === null ? '—' : percent(row.reliabilityBps);
  return <div className="table-scroll sites-table-scroll"><table className="compact-table sites-table">
    <caption>Your sites and racks · {rows.length} {rows.length === 1 ? 'row' : 'rows'}</caption>
    <thead><tr>{COLUMNS.map(column => <th scope="col" key={column.key} data-column={column.key}
      aria-sort={sort.key === column.key ? sort.descending ? 'descending' : 'ascending' : 'none'}>
      <button type="button" onClick={() => onSort(column.key)}>{column.label}{sort.key === column.key ? sort.descending ? ' ↓' : ' ↑' : ''}</button></th>)}</tr></thead>
    <tbody>{sorted.map(row => <Fragment key={row.id}>
      <tr data-row={row.id} data-expanded={expanded === row.id || undefined}>
        <th scope="row" data-column="name"><button type="button" className="sites-row-toggle" aria-expanded={expanded === row.id} aria-controls={'sites-row-' + row.id} onClick={() => onToggle(row.id)}>
          {expanded === row.id ? <ChevronDown size={14} aria-hidden="true" /> : <ChevronRight size={14} aria-hidden="true" />}<span><strong>{row.name}</strong><small>{row.status} · {row.racks} {row.racks === 1 ? 'rack' : 'racks'}</small></span></button></th>
        {COLUMNS.slice(1).map(column => <td key={column.key} data-column={column.key} data-label={column.label}>{cell(column.key, row)}</td>)}
      </tr>
      {expanded === row.id && <tr className="sites-row-expansion" id={'sites-row-' + row.id}><td colSpan={COLUMNS.length}>{renderDetail(row.id)}</td></tr>}
    </Fragment>)}</tbody>
  </table></div>;
}

function ElectricityHistory({ game, active }: { game: GameState; active: boolean }) {
  const energy = getIndustryEnergyView(game);
  const [page, setPage] = useState(0);
  const current = Math.min(page, Math.max(0, Math.ceil(energy.bills.length / 6) - 1));
  return <section className="sites-section" {...screenPanel(sitesTabPanel('electricity'), active)}>
    <h3 id="sites-electricity-heading" className="visually-hidden">Electricity</h3>
    <figure className="industry-energy-forecast">
      <figcaption>Seasonal forecast · Weeks {energy.forecast[0]?.week}–{energy.forecast.at(-1)?.week}</figcaption>
      <ol>{energy.forecast.map(point => <li key={point.week} title={'Week ' + point.week + ' · ' + percent(point.indexBps)}>
        <span className="energy-forecast-bar" style={{ height: point.indexBps / ENERGY_RULES.ceilingBps * 100 + '%' }} aria-hidden="true" />
        <span className="energy-forecast-value">W{point.week}<small>{percent(point.indexBps)}</small></span>
      </li>)}</ol>
    </figure>
    {energy.bills.length ? <><div className="table-scroll"><table className="compact-table"><caption>Electricity bills</caption>
      <thead><tr><th scope="col">Week</th><th scope="col">Tariff</th><th scope="col">Charged</th><th scope="col">At spot</th><th scope="col">Dispatcher saved</th></tr></thead>
      <tbody>{energy.bills.slice(current * 6, current * 6 + 6).map(bill => <tr key={bill.week}><th scope="row">{bill.week}</th>
        <td>{bill.mode === 'fixed' ? 'Fixed' : bill.mode === 'spot' ? 'Spot' : 'Bundled'} · {percent(bill.indexBps)}</td><td>{formatMoney(bill.chargedCents)}</td><td>{formatMoney(bill.spotEquivalentCents)}</td><td>{formatMoney(bill.dispatcherSavingCents)}</td></tr>)}</tbody></table></div>
      <WorkspacePager label="Electricity bills" page={current} count={energy.bills.length} size={6} onChange={setPage} /></>
      : <p className="small-note">Bills appear here once owned GPU work or a fab uses electricity.</p>}
  </section>;
}

/* ---------------------------------------------------------------------------
 * The screen.
 * ------------------------------------------------------------------------- */

const ENTRY_FOCUS: Record<string, SitesScreenState['focus']> = { 'site-decision': 'build', 'infrastructure-decision': 'build', 'energy-decision': 'energy', 'campus-decision': 'table', 'reliability-decision': 'reliability' };
/** What a link scrolls to once its tab is open. The map and the table start their tabs, so opening the tab is enough for them. */
const FOCUS_TARGET: Partial<Record<Exclude<SitesScreenState['focus'], null>, string>> = { region: 'sites-region-detail', energy: 'sites-energy', build: 'sites-build-form' };

export function SitesPowerScreen(props: StudioSectionScreenProps) {
  const { game, view, canAct, onQueue, requestedPanel, intent, requestId, onOpenPanel } = props;
  const entryTask = useStudioEntryTask();
  const [state, setState] = useState<SitesScreenState>(() => sitesRequestState(game, initialSitesScreenState(game), requestedPanel, intent));
  const [seenRequest, setSeenRequest] = useState(requestId);
  const [seenTask, setSeenTask] = useState(entryTask);
  const [drafts, setDrafts] = useState<Partial<Record<WorldRegionId, SiteDraft>>>({});
  // Every link, task or "open this site" is a new `jump`: it opens the tab that holds its target, then scrolls to the target.
  const [jump, setJump] = useState(0);
  if (requestId !== seenRequest) { setSeenRequest(requestId); setState(current => sitesRequestState(game, current, requestedPanel, intent)); setJump(value => value + 1); }
  if (entryTask !== seenTask) { setSeenTask(entryTask); if (entryTask && ENTRY_FOCUS[entryTask]) { setState(current => ({ ...current, focus: ENTRY_FOCUS[entryTask] })); setJump(value => value + 1); } }
  const [chosen, setTab] = useScreenTab<SitesTab>(sitesTabForFocus(state.focus), jump);
  useEffect(() => {
    if (!state.focus) return;
    const target = state.focus === 'table' ? state.expanded && 'sites-row-' + state.expanded : FOCUS_TARGET[state.focus];
    if (!target) return;
    return afterNavigation(() => document.getElementById(target)?.scrollIntoView?.({ block: 'start', behavior: 'auto' }));
  }, [state.focus, state.expanded, seenRequest, seenTask, jump]);

  const infrastructure = useMemo(() => getInfrastructureView(game), [game]);
  const summaries = useMemo(() => regionSummaries(game, infrastructure), [game, infrastructure]);
  const rows = useMemo(() => siteRows(game, infrastructure), [game, infrastructure]);
  const sections = getGameSectionVisibility(game, view);
  const locked = sections.infrastructure ? null : 'Make your first sale to buy racks and build data centers. Until then your models run on rented cloud compute.';
  const summary = summaries.find(row => row.id === state.region)!;
  const firstSite = !infrastructure.facilities.some(site => site.status === 'active');
  const lawOpen = game.slices.world?.unlockedWeek != null;
  const supplyOpen = getSupplyView(game, game.playerCompanyId).purchaseReady;
  const toggle = (rowId: string) => setState(current => ({ ...current, expanded: current.expanded === rowId ? null : rowId, highlight: null, focus: null }));
  const openRow = (rowId: string) => { setState(current => ({ ...current, expanded: rowId, highlight: null, focus: 'table' })); setJump(value => value + 1); };
  const showReliability = !!sections.hardwareReliability || requestedPanel === 'reliability';
  const tabs = SITES_TABS.filter(item => item.id === 'electricity' ? !!sections.industryEnergy
    : item.id === 'reliability' ? showReliability : item.id === 'help' ? !locked : true)
    .map(item => ({ id: item.id, label: item.id === 'table' && rows.length ? item.label + ' · ' + rows.length : item.label }));
  const tab = tabs.some(item => item.id === chosen) ? chosen : 'map';

  return <section className="sites-power-screen" aria-labelledby="sites-power-title">
    {/* On a desktop window the section tab already names the screen, so the title shows only where there is no such row. */}
    <header className="sites-screen-heading"><h2 id="sites-power-title">Sites &amp; power</h2><p>Where your hardware runs: every region on one map, with power, energy, law and materials.</p></header>
    {locked && <StudioLockNote status>{locked}</StudioLockNote>}
    {state.problem && <p className="bottleneck" role="status">{state.problem}</p>}
    <ScreenTabs label="Sites & power" tabs={tabs} value={tab} onChange={setTab} panelId={sitesTabPanel}>
      <div className="sites-summary"><Metrics><Metric label="Owned compute usable">{units(infrastructure.usableOwnedCU)} / {units(infrastructure.nominalOwnedCU)} CU</Metric>
        <Metric label="Operations staff">{formatWorkPoints(infrastructure.operatingStaffAvailable)} / {formatWorkPoints(infrastructure.operatingStaffRequired)} points</Metric>
        <Metric label="Owned fixed costs">{formatMoney(infrastructure.weeklyFixedCents)} / week</Metric>
        <Metric label="Sites">{infrastructure.facilities.filter(site => site.status === 'active').length} open · {infrastructure.facilities.filter(site => site.status !== 'active').length} building</Metric></Metrics></div>
    </ScreenTabs>
    <section className="sites-section" {...screenPanel(sitesTabPanel('map'), tab === 'map')}>
      <h3 id="sites-map-heading" className="visually-hidden">Map &amp; regions</h3>
      {props.onMarkets&&<button className="offer-link-button" type="button" onClick={()=>props.onMarkets?.(state.region)}>Global markets · {summary.name} ↗</button>}
      <div className="sites-map-layout">
        <SitesRegionMap summaries={summaries} overlay={state.overlay} region={state.region} lawOpen={lawOpen}
          onOverlay={overlay => setState(current => withOverlay(current, overlay))} onRegion={region => setState(current => withRegion(current, region))} />
        <RegionDetail game={game} canAct={canAct} onQueue={onQueue} summary={summary} infrastructure={infrastructure} overlay={state.overlay} locked={locked}
          energyUnlocked={!!sections.industryEnergy} firstSite={firstSite} draft={drafts[state.region] ?? DEFAULT_SITE_DRAFT}
          onDraft={draft => setDrafts(current => ({ ...current, [state.region]: draft }))} onOpenRow={openRow} />
      </div>
      {state.overlay === 'law' && !lawOpen && <p className="small-note">The Law overlay fills in when Act IV opens.</p>}
      {state.overlay === 'materials' && !supplyOpen && <p className="small-note">Material prices appear after Regional supply markets research. Orders never need materials.</p>}
    </section>
    <section className="sites-section" {...screenPanel(sitesTabPanel('table'), tab === 'table')}>
      <h3 id="sites-table-heading" className="visually-hidden">Your sites and racks</h3>
      {rows.length ? <SitesTable rows={rows} sort={state.sort} expanded={state.expanded} onSort={key => setState(current => withSort(current, key))} onToggle={toggle}
        renderDetail={rowId => <SiteRowDetail game={game} view={view} canAct={canAct} onQueue={onQueue} rowId={rowId} infrastructure={infrastructure} highlight={state.highlight} onOpenPanel={panel => onOpenPanel(panel as StudioPanelId)} />} />
        : <p className="small-note">{locked ? 'Nothing here yet. Your compute is rented in the cloud; plan it under Operations → Capacity.' : 'No racks or sites yet. Choose a region under Map & regions to buy a rack or build your first data center.'}</p>}
    </section>
    {showReliability && <section className="sites-section" {...screenPanel(sitesTabPanel('reliability'), tab === 'reliability')}>
      <h3 id="sites-reliability-heading" className="visually-hidden">Capacity &amp; upkeep</h3>
      {sections.hardwareReliability ? <ReliabilityPanel game={game} requestId={requestId} />
        : <StudioLockNote status>Install a rack or complete Industrial operations to review hardware upkeep.</StudioLockNote>}
    </section>}
    {sections.industryEnergy && <ElectricityHistory game={game} active={tab === 'electricity'} />}
    {!locked && <section className="sites-section" {...screenPanel(sitesTabPanel('help'), tab === 'help')}>
      <h3 id="sites-slots-heading" className="visually-hidden">Model help</h3>
      <div className="sites-slots"><ModelSlotCard game={game} canAct={canAct} onQueue={onQueue} slotId="sites.capacity-planner" />
        {sections.industryEnergy && <ModelSlotCard game={game} canAct={canAct} onQueue={onQueue} slotId="energy.grid-dispatcher" />}</div>
    </section>}
  </section>;
}
