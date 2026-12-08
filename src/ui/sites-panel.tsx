'use client';

import { useId, useState } from 'react';
import { CONTENT } from '../content/catalog';
import { FACILITY_REGIONS, regionalEnergyTerms, siteClassDefinition } from '../content/facility-regions';
import { SITE_CLASSES, type SiteClassId } from '../content/industry/world-regions';
import type { FacilityRegionId } from '../contracts/wave2-infrastructure';
import { formatMoney, formatUnits } from '../core/math';
import { getInfrastructureView, getRegionalFacilityForecast } from '../modules/infrastructure';
import { hasResearch } from '../modules/research';
import { committedRackSlotsCU } from '../modules/rack-relocation';
import { formatWorkPoints } from '../modules/workforce-points';
import { ActionControl, Metric, Metrics, Section } from './components';
import { ModelSlotCard } from './model-slot-card';
import { IncludeMaterialsChoice } from './order-materials';
import type { PanelProps } from './panels';
import { WorldRegionsMap } from './regional-expansion-map';
import { researchPercent as percent } from './research-era-view';
import { SiteMemory } from './site-memory';
import { SupplyMaterialReading } from './supply-material-reading';
import { useStudioIndustrySelection, useStudioEntryTask } from './studio-interaction-context';
import { SystemWorkspace } from './system-workspace';

export function SitesPanel({ game, canAct, onQueue }: PanelProps) {
  const id = useId(), selection = useStudioIndustrySelection(), task = useStudioEntryTask();
  const infrastructure = getInfrastructureView(game);
  const sites = infrastructure.facilities;
  const [siteId, setSiteId] = useState(sites[0]?.id ?? 'new'), [tab, setTab] = useState('overview');
  const [seen, setSeen] = useState<number | null>(null), [problem, setProblem] = useState<string>();
  const [lastTask, setLastTask] = useState<typeof task>(null);
  const [region, setRegion] = useState<FacilityRegionId>('north-america'), [siteClass, setSiteClass] = useState<SiteClassId>('standard');
  const [hardwareId, setHardware] = useState('general'), [racks, setRacks] = useState(1), [includeMaterials, setIncludeMaterials] = useState(true);
  if (task !== lastTask) {
    setLastTask(task);
    if (task === 'site-decision') { setSiteId('new'); setTab('overview'); setProblem(undefined); }
  }
  if (selection?.kind === 'industry-site' && selection.intentId !== seen) {
    setSiteId(selection.siteId); setTab('overview'); setSeen(selection.intentId); setProblem(selection.unavailableReason);
  }
  const owner = game.playerCompanyId, site = sites.find(row => row.id === siteId), building = siteId === 'new';
  const terms = siteClassDefinition(siteClass), campusReady = hasResearch(game, owner, 'IND9');
  const maxRacks = CONTENT.infrastructure.siteSlotsCU * terms.slotsMultiplier / CONTENT.infrastructure.rackCU;
  const plannedRacks = Math.min(racks, maxRacks);
  const forecast = building ? getRegionalFacilityForecast(game, region, hardwareId, plannedRacks, CONTENT, siteClass, includeMaterials) : null;
  const activeSites = sites.filter(row => row.status === 'active');
  const totalRackSlots = sites.reduce((sum, row) => sum + row.slotsCU, 0);
  const usedSlots = sites.reduce((sum, row) => sum + committedRackSlotsCU(game, owner, row.id, CONTENT), 0);
  const locations = new Set(sites.map(row => regionalEnergyTerms(row.region).worldRegion));
  const power = activeSites.reduce((sum, row) => sum + row.powerDemand, 0), powerLimit = activeSites.reduce((sum, row) => sum + row.powerLimit, 0);
  const cooling = activeSites.reduce((sum, row) => sum + row.coolingDemand, 0), coolingLimit = activeSites.reduce((sum, row) => sum + row.coolingLimit, 0);
  const draftRegion = FACILITY_REGIONS[region];
  const lock = site?.lastBottleneck || null;
  const recordTitle = site?.name ?? 'Build a site';
  return <Section id="sites" title="Sites & regions" className="industry-workspace">
    <SystemWorkspace id={id} label="Sites and regional infrastructure" listLabel="Owned sites and new construction" selectedId={problem ? null : siteId}
      onSelect={value => { setSiteId(value); setTab('overview'); setProblem(undefined); }}
      groups={[{ id: 'owned', label: 'Owned sites', items: sites.map(row => ({ id: row.id, title: row.name, meta: (row.region ? FACILITY_REGIONS[row.region].name : 'North America') + ' · ' + siteClassDefinition(row.siteClass).name, badge: { label: row.stageName } })) },
        { id: 'plan', items: [{ id: 'new', title: 'Build a site', meta: 'Compare regional costs and utilities' }] }]}
      status={{ label: 'Site status', items: [
        { id: 'sites', label: 'Operational sites', value: activeSites.length + ' / ' + sites.length },
        { id: 'slots', label: 'Rack space committed', value: formatUnits(usedSlots) + ' / ' + formatUnits(totalRackSlots) + ' CU' },
        { id: 'utility', label: 'Power / cooling coverage', value: formatUnits(power) + ' / ' + formatUnits(powerLimit) + ' · ' + formatUnits(cooling) + ' / ' + formatUnits(coolingLimit) },
        { id: 'regions', label: 'World regions in use', value: locations.size },
      ] }}
      toolbar={<WorldRegionsMap game={game} region={site?.region ?? region} onSelect={value => { setRegion(value); setSiteId('new'); setTab('overview'); setProblem(undefined); }} />}
      placeholder={<p role="status">{problem ?? 'Select a site or plan a new one.'}</p>}
      detail={!problem && (site || building) ? {
        title: recordTitle, eyebrow: building ? draftRegion.name : (site?.region ? FACILITY_REGIONS[site.region].name : 'North America'),
        tabsLabel: 'Site details', activeTab: tab, onTabChange: setTab,
        tabs: [
          { id: 'overview', label: 'Overview', content: <>
            {forecast && <>
              <div className="industry-form-row">
                <label>Site class<select value={siteClass} onChange={event => setSiteClass(event.target.value as SiteClassId)}>
                  {SITE_CLASSES.map(item => <option key={item.id} value={item.id} disabled={item.id === 'campus' && !campusReady}>{item.name}{item.id === 'campus' && !campusReady ? ' · requires Campus construction' : ''}</option>)}
                </select></label>
                <label>Planned hardware<select value={hardwareId} onChange={event => setHardware(event.target.value)}>{CONTENT.hardware.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label>
                <label>Racks at the new site<select value={plannedRacks} onChange={event => setRacks(Number(event.target.value))}>{Array.from({ length: maxRacks }, (_, i) => <option key={i + 1} value={i + 1}>{i + 1}</option>)}</select></label>
              </div>
              <Metrics><Metric label="Space for racks">{formatUnits(CONTENT.infrastructure.siteSlotsCU * terms.slotsMultiplier)} CU</Metric><Metric label="Projected usable compute">{formatUnits(forecast.usableCU)} CU</Metric><Metric label="Connected memory">{formatUnits(forecast.memoryMU)} MU</Metric>
                <Metric label="Power / cooling limit">{formatUnits(forecast.powerUnits)} / {formatUnits(forecast.coolingUnits)}</Metric><Metric label="Operations points / week">{formatWorkPoints(forecast.requiredStaff)}</Metric><Metric label="Construction">{formatMoney(forecast.constructionCents)} · {forecast.constructionWeeks} weeks minimum</Metric></Metrics>
              {forecast.materials && <SupplyMaterialReading game={game} region={forecast.materials.region} kind="kits" quantity={forecast.materials.kits} />}
              <IncludeMaterialsChoice checked={includeMaterials} onChange={setIncludeMaterials} plan={forecast.materialsPlan} />
            </>}
            {site && <><Metrics><Metric label="Status">{site.stageName}</Metric><Metric label="Installed / usable compute">{formatUnits(site.installedCU)} / {formatUnits(site.activeCU)} CU</Metric><Metric label="Power demand / limit">{formatUnits(site.powerDemand)} / {formatUnits(site.powerLimit)}</Metric><Metric label="Cooling demand / limit">{formatUnits(site.coolingDemand)} / {formatUnits(site.coolingLimit)}</Metric></Metrics>
              {lock && site.status !== 'active' && (site.materials?.grantedWeek !== null || site.paused) && <p className="bottleneck">{lock}</p>}
              {site.materials && <SupplyMaterialReading game={game} region={site.materials.region} kind="kits" quantity={site.materials.kits} consumedWeek={site.materials.grantedWeek} />}
              {tab === 'overview' && <SiteMemory game={game} siteId={site.id} />}
              <div className="industry-record-links"><a href="#infrastructure">Manage racks and utilities</a><a href="#campus">Open Campus</a></div></>}
          </> },
          { id: 'slot', label: 'Model slot', content: <ModelSlotCard {...{ game, canAct, onQueue }} slotId="sites.capacity-planner" /> },
          { id: 'economics', label: 'Economics', content: <Metrics><Metric label="Site overhead">{formatMoney(site?.fixedCostCents ?? forecast?.fixedCentsPerWeek ?? 0)} / week</Metric><Metric label="Regional energy basis">{percent(regionalEnergyTerms(site ? site.region : region).energyBasisBps)}</Metric>
            {site && <><Metric label="Construction paid">{formatMoney(site.paidCents)}</Metric><Metric label="Construction remaining">{formatMoney(site.remainingCostCents)}</Metric></>}</Metrics> },
          { id: 'history', label: 'History', content: site ? <ul className="industry-history"><li><strong>Week {site.startedWeek}</strong><span>Site reserved</span></li>{site.readyWeek !== null && <li><strong>Week {site.readyWeek}</strong><span>{site.status === 'active' ? 'Site commissioned' : 'Commissioning scheduled'}</span></li>}{Object.values(game.slices.industry.fabs).filter(fab => fab.siteId === site.id).map(fab => <li key={fab.id}><strong>Week {fab.startedWeek}</strong><a href={'#fabs/' + encodeURIComponent(fab.id)}>{fab.name}</a></li>)}</ul> : <p>Construction and commissioning dates appear after a site is reserved.</p> },
        ],
        action: tab === 'overview' ? building ? <ActionControl game={game} payload={{ kind: 'start_facility', region, ...(siteClass === 'campus' ? { siteClass } : {}), includeMaterials }} label={siteClass === 'campus' ? 'Reserve campus' : 'Reserve site'} taskAction="site-decision" canAct={canAct} onQueue={onQueue} />
          : site?.canFund ? <ActionControl game={game} payload={{ kind: 'fund_facility_stage', facilityId: site.id }} label={'Fund ' + site.stageName.toLowerCase()} canAct={canAct} onQueue={onQueue} /> : null : null,
      } : null} />
  </Section>;
}
