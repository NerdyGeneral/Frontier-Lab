'use client';

import { RivalRackSaleControl, RivalRackSaleHistory } from './rival-deal-controls';
import { formatWorkPoints } from '../modules/workforce-points';
import { useState } from 'react';
import { CONTENT } from '../content/catalog';
import { formatMoney, formatUnits } from '../core/index';
import { canBuildRegionalFacility, getInfrastructureView } from '../modules/infrastructure';
import { ActionControl, Metric, Metrics, Section } from './components';
import type { PanelProps } from './panels';
import { FacilityRetrofitsPanel, FacilityRetrofitsStatus } from './facility-retrofits-panel';
import type { FacilityRetrofitKind } from '../contracts/wave8-retrofits';
import { WorkspaceTabs } from './workspace-views';
import { RackRelocationControls } from './rack-relocation-controls';
import { activeRackRelocation } from '../modules/rack-relocation';
import { RegionalExpansionMap } from './regional-expansion-map';
import { HardwarePurchasePreview } from './hardware-purchase-preview';
import { SiteMemory } from './site-memory';
import { SupplyMaterialReading } from './supply-material-reading';

type RackView = ReturnType<typeof getInfrastructureView>['racks'][number];
type InfrastructureWorkspace = 'racks' | 'purchase' | 'facilities';
const RACK_PAGE_SIZE = 6;
const rackTitle = (rack: RackView, index: number) => `${rack.name} rack ${index + 1}`;
const rackStatus = (rack: RackView, relocating: boolean) => relocating ? 'Relocating'
  : rack.status === 'ordered' ? 'Delivery Week ' + rack.arrivalWeek
    : rack.status === 'inventory' ? 'Ready to install' : rack.status === 'installing' ? 'Installing'
      : rack.status === 'parked' ? 'Parked' : 'Installed';

/** Inventory browsing never changes the selected rack or submits an action. */
export function RackInventoryPage({ racks, selectedId, page, relocatingIds, onSelect, onPageChange }: {
  racks: RackView[]; selectedId: string; page: number; relocatingIds: ReadonlySet<string>;
  onSelect: (id: string) => void; onPageChange: (page: number) => void;
}) {
  const lastPage = Math.max(0, Math.ceil(racks.length / RACK_PAGE_SIZE) - 1), currentPage = Math.max(0, Math.min(page, lastPage));
  const start = currentPage * RACK_PAGE_SIZE;
  return <div className="infrastructure-inventory">
    <h3>Your GPU racks</h3>
    <div className="infrastructure-rack-list" role="group" aria-label="GPU rack inventory">{racks.slice(start, start + RACK_PAGE_SIZE).map((rack, index) => <button key={rack.id} type="button" aria-pressed={rack.id === selectedId} aria-controls="selected-rack-controls" data-rack-id={rack.id} onClick={() => onSelect(rack.id)}><strong>{rackTitle(rack, start + index)}</strong><span>{rackStatus(rack, relocatingIds.has(rack.id))}</span><small>{rack.locationName} · {formatUnits(rack.cu)} CU</small></button>)}</div>
    {racks.length > RACK_PAGE_SIZE && <nav className="operations-pagination" aria-label="Rack inventory pages"><span>{start + 1}–{Math.min(racks.length, start + RACK_PAGE_SIZE)} of {racks.length} racks</span><div><button type="button" disabled={currentPage === 0} onClick={() => onPageChange(currentPage - 1)}>Previous racks</button><button type="button" disabled={currentPage === lastPage} onClick={() => onPageChange(currentPage + 1)}>Next racks</button></div></nav>}
  </div>;
}

function RackControls({ rack, number, destinationDraft, onDestinationChange, ...props }: PanelProps & {
  rack: RackView; number: number; destinationDraft: string; onDestinationChange: (destination: string) => void;
}) {
  const { game, canAct, onQueue } = props, relocation = activeRackRelocation(game, rack.id);
  return <section className="infrastructure-rack-controls operations-card" id="selected-rack-controls" aria-label="Selected rack controls">
    <header className="operations-list-heading"><h3>{rackTitle(rack, number - 1)}</h3><span>{rackStatus(rack, !!relocation)}</span></header>
    <p className="small-note">{rack.locationName}</p>
    <Metrics><Metric label="Total capacity">{formatUnits(rack.cu)} CU / {formatUnits(rack.memoryMU)} MU</Metric><Metric label="Purchase cost">{formatMoney(rack.purchaseCents)}</Metric><Metric label="Fixed upkeep">{formatMoney(rack.fixedCostCents)} / week</Metric></Metrics>
    {rack.status === 'ordered' && <p className="small-note">Arrival is scheduled for Week {rack.arrivalWeek}. Installation uses infrastructure staff after delivery.</p>}
    {rack.status === 'inventory' && <ActionControl game={game} payload={{ kind: 'install_rack', rackId: rack.id }} label="Install rack" canAct={canAct} onQueue={onQueue} />}
    {rack.status === 'inventory' && <RivalRackSaleControl {...props} rackId={rack.id} />}
    {rack.status === 'installing' && <><progress value={rack.installationProgressBps} max={10000} aria-label={'GPU rack ' + number + ' installation'} /><p className="small-note">{formatWorkPoints(rack.completedInstallStaff)} / {formatWorkPoints(CONTENT.infrastructure.installationStaffWeeks)} Operations points{rack.readyWeek !== null ? ' · usable Week ' + rack.readyWeek : ''}</p></>}
    {rack.lastBottleneck && <p className="bottleneck">{rack.lastBottleneck}</p>}
    {(rack.status === 'installed' || rack.status === 'parked') && !relocation && <><ActionControl game={game} payload={{ kind: 'set_rack_parked', rackId: rack.id, parked: rack.status !== 'parked' }} label={rack.status === 'parked' ? 'Activate rack' : 'Park rack'} canAct={canAct} onQueue={onQueue} /><p className="small-note">Parking a rack stops its power and cooling use. You still pay upkeep and need staff to maintain it.</p></>}
    {(rack.status === 'installed' || rack.status === 'parked') && <RackRelocationControls {...props} rackId={rack.id} destinationDraft={destinationDraft} onDestinationChange={onDestinationChange} />}
  </section>;
}

export function InfrastructurePanel(props: PanelProps) {
  const { game, canAct, onQueue } = props;
  const infrastructure = getInfrastructureView(game, game.playerCompanyId, CONTENT);
  const [workspace, setWorkspace] = useState<InfrastructureWorkspace>(() => infrastructure.racks.length ? 'racks' : 'purchase');
  const [hardwareId, setHardwareId] = useState('general');
  const [location, setLocation] = useState('colocation');
  const [rackId, setRackId] = useState(() => infrastructure.racks[0]?.id ?? '');
  const [rackPage, setRackPage] = useState(0);
  const [relocationDrafts, setRelocationDrafts] = useState<Record<string, string>>({});
  const [siteId, setSiteId] = useState(() => infrastructure.facilities[0]?.id ?? 'new');
  const [facilityViews, setFacilityViews] = useState<Record<string, 'overview' | FacilityRetrofitKind>>({});
  const regionalExpansionAvailable = canBuildRegionalFacility(game);
  const facilityView = facilityViews[siteId] ?? 'overview';
  const hardware = CONTENT.hardware.find(item => item.id === hardwareId) ?? CONTENT.hardware[0];
  const locationAvailable = location === 'colocation' || infrastructure.facilities.some(site => site.id === location);
  const purchase = locationAvailable ? { kind: 'order_rack' as const, hardwareId: hardware.id, location } : null;
  const rack = infrastructure.racks.find(item => item.id === rackId) ?? infrastructure.racks[0];
  const site = infrastructure.facilities.find(item => item.id === siteId);
  const relocatingIds = new Set(infrastructure.racks.filter(item => activeRackRelocation(game, item.id)).map(item => item.id));
  const facilityCost = CONTENT.infrastructure.stages.reduce((sum, stage) => sum + stage.costCents, 0);
  const facilityWeeks = CONTENT.infrastructure.stages.reduce((sum, stage) => sum + stage.elapsedWeeks, 0);
  const facilityStaff = CONTENT.infrastructure.stages.reduce((sum, stage) => sum + stage.staffWeeks, 0);
  return <Section title="Infrastructure" id="infrastructure" className="infrastructure-workspace">
    <div className="operations-workspace-tabs" role="group" aria-label="Infrastructure views">{([{ id: 'racks', label: 'Racks' }, { id: 'purchase', label: 'Purchase rack' }, { id: 'facilities', label: 'Facilities' }] as const).map(item => <button key={item.id} type="button" aria-pressed={workspace === item.id} aria-controls={'infrastructure-' + item.id} onClick={() => setWorkspace(item.id)}>{item.label}</button>)}</div>
    <div className="infrastructure-overview" hidden={workspace === 'facilities'}><Metrics><Metric label="Owned / usable capacity">{formatUnits(infrastructure.nominalOwnedCU)} / {formatUnits(infrastructure.usableOwnedCU)} CU</Metric><Metric label="Operations staff / required">{formatWorkPoints(infrastructure.operatingStaffAvailable)} / {formatWorkPoints(infrastructure.operatingStaffRequired)} points / week</Metric><Metric label="Owned fixed costs">{formatMoney(infrastructure.weeklyFixedCents)} / week</Metric><Metric label="Owned GPU work / last week">{formatMoney(infrastructure.lastVariableCents)}</Metric></Metrics></div>
    <section id="infrastructure-racks" hidden={workspace !== 'racks'} aria-label="Rack inventory and controls">
      <RivalRackSaleHistory game={game} />
      {rack ? <div className="infrastructure-racks-layout"><RackInventoryPage racks={infrastructure.racks} selectedId={rack.id} page={rackPage} relocatingIds={relocatingIds} onSelect={setRackId} onPageChange={setRackPage} /><RackControls key={rack.id} {...props} rack={rack} number={infrastructure.racks.findIndex(item => item.id === rack.id) + 1} destinationDraft={relocationDrafts[rack.id] ?? 'colocation'} onDestinationChange={value => setRelocationDrafts(current => ({ ...current, [rack.id]: value }))} /></div>
        : <div className="operations-empty"><h3>No owned racks yet</h3><p className="small-note">Order a GPU rack, wait for delivery, then install it before allocating its compute.</p><button type="button" onClick={() => setWorkspace('purchase')}>Choose a GPU rack</button></div>}
    </section>
    <section id="infrastructure-purchase" hidden={workspace !== 'purchase'} aria-label="Purchase a GPU rack">
      <div className="infrastructure-purchase-layout"><div className="operations-card"><h3>Purchase a GPU rack</h3><p className="small-note">Choose hardware and a destination. Racks need space, power, cooling and Operations points.</p>
        <label className="line-control wide-select" htmlFor="rack-hardware">Hardware<select id="rack-hardware" value={hardware.id} onChange={event => setHardwareId(event.target.value)} disabled={!canAct}>{CONTENT.hardware.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label>
        <label className="line-control wide-select" htmlFor="rack-location">Destination<select id="rack-location" value={location} onChange={event => setLocation(event.target.value)} disabled={!canAct}><option value="colocation">Rented colocation space</option>{!locationAvailable && <option value={location}>Selected destination unavailable</option>}{infrastructure.facilities.map(item => <option key={item.id} value={item.id}>{item.name}{item.status !== 'active' ? ' · under construction' : ''}</option>)}</select></label>
        <Metrics><Metric label="Rack capacity">{formatUnits(CONTENT.infrastructure.rackCU)} CU</Metric><Metric label="Memory per CU">{formatUnits(hardware.memoryMUPerCU)} MU</Metric><Metric label="Training / serving efficiency">{hardware.trainingMultiplier}× / {hardware.servingMultiplier}×</Metric><Metric label="GPU use cost / CUw">{formatMoney(hardware.variableCentsPerCUw)}</Metric></Metrics>
      </div><aside className="operations-card" aria-label="Rack purchase cost and timing"><h3>Cost and delivery</h3><Metrics><Metric label="Delivery">{CONTENT.infrastructure.deliveryWeeks} weeks</Metric><Metric label="Installation effort">{formatWorkPoints(CONTENT.infrastructure.installationStaffWeeks)} Operations points</Metric></Metrics><ActionControl game={game} payload={purchase} label="Order GPU rack" canAct={canAct} onQueue={onQueue} emptyReason="Choose a listed destination for this rack." /><p className="small-note">Delivered racks must be installed before they can work. Owned GPU use has an additional cost. After researching Enterprise operations, you can pay to move installed racks.</p></aside></div>
      <HardwarePurchasePreview game={game} payload={purchase} active={workspace === 'purchase'} />
    </section>
    <section id="infrastructure-facilities" className="facility-desktop-workspace" hidden={workspace !== 'facilities'} aria-label="Data centers">
      <label className="line-control wide-select" htmlFor="infrastructure-site">Site<select id="infrastructure-site" value={siteId} onChange={event => setSiteId(event.target.value)}><option value="new">{regionalExpansionAvailable ? 'Compare regions for a new data center' : 'Build a new data center'}</option>{siteId !== 'new' && !site && <option value={siteId}>Selected site unavailable</option>}{infrastructure.facilities.map(item => <option key={item.id} value={item.id}>{item.name} · {item.status === 'active' ? 'Operational' : item.paused ? 'Paused' : item.stageName}</option>)}</select></label>
      {siteId !== 'new' && !site ? <p className="bottleneck" role="status">The selected site is unavailable. Choose another site or select the new data center option.</p> : !site && regionalExpansionAvailable ? <RegionalExpansionMap {...props} /> : !site ? <div className="infrastructure-purchase-layout"><div className="operations-card"><h3>Build a standard data center</h3><Metrics><Metric label="Total construction cost">{formatMoney(facilityCost)}</Metric><Metric label="Construction time">{facilityWeeks} weeks minimum</Metric><Metric label="Construction effort">{formatWorkPoints(facilityStaff)} Operations points</Metric><Metric label="Space for racks">{formatUnits(CONTENT.infrastructure.siteSlotsCU)} CU</Metric><Metric label="Site upkeep">{formatMoney(CONTENT.infrastructure.siteFixedCentsPerWeek)} / week</Metric></Metrics><p className="small-note">Fund and finish each stage in order. Construction needs staff work and time. The finished site provides space, power and cooling; buy GPUs separately.</p></div><aside className="operations-card" aria-label="Data center construction payments"><h3>Fund construction in stages</h3><ActionControl game={game} payload={{ kind: 'start_facility' }} label="Reserve a site" canAct={canAct} onQueue={onQueue} /><div className="table-scroll"><table className="compact-table"><caption>Construction stages</caption><thead><tr><th>Stage</th><th>Payment</th><th>Weeks</th></tr></thead><tbody>{CONTENT.infrastructure.stages.map(stage => <tr key={stage.id}><td>{stage.name}</td><td>{formatMoney(stage.costCents)}</td><td>{stage.elapsedWeeks}</td></tr>)}</tbody></table></div></aside></div>
        : <div className="operations-card"><header className="operations-list-heading"><h3>{site.name}</h3><span>{site.paused ? 'Paused' : site.status === 'active' ? 'Operational' : site.status === 'commissioning' ? 'Commissioning' : site.stageName}</span></header>
          {site.status !== 'active' ? <><Metrics><Metric label="Construction time">{site.elapsedWeeks} / {site.requiredWeeks} weeks</Metric><Metric label="Construction effort">{formatWorkPoints(site.completedStaff)} / {formatWorkPoints(site.requiredStaff)} points</Metric><Metric label="Payments made">{formatMoney(site.paidCents)}</Metric><Metric label="Remaining construction cost">{formatMoney(site.remainingCostCents)}</Metric>{site.readyWeek !== null && <Metric label="Operational from">Week {site.readyWeek}</Metric>}</Metrics>{site.canFund && <ActionControl game={game} payload={{ kind: 'fund_facility_stage', facilityId: site.id }} label={'Fund ' + site.stageName.toLowerCase()} canAct={canAct} onQueue={onQueue} />}{site.lastBottleneck && <p className="bottleneck">{site.lastBottleneck}</p>}{site.status === 'building' && <ActionControl game={game} payload={{ kind: 'set_facility_paused', facilityId: site.id, paused: !site.paused }} label={site.paused ? 'Resume construction' : 'Pause construction'} canAct={canAct} onQueue={onQueue} compact />}</> : <><FacilityRetrofitsStatus game={game} facilityId={site.id} /><WorkspaceTabs id={'facility-' + site.id} label="Selected facility views" items={[{ id: 'overview', label: 'Overview' }, { id: 'power-feed', label: 'Power extension' }, { id: 'cooling-loop', label: 'Cooling expansion' }]} value={facilityView} onChange={next => setFacilityViews(previous => ({ ...previous, [site.id]: next }))} /><div id={'facility-' + site.id + '-panel-overview'} role="tabpanel" aria-labelledby={'facility-' + site.id + '-tab-overview'} hidden={facilityView !== 'overview'} tabIndex={0}><Metrics><Metric label="Installed / usable compute">{formatUnits(site.installedCU)} / {formatUnits(site.activeCU)} CU</Metric><Metric label="Power demand / limit">{formatUnits(site.powerDemand)} / {formatUnits(site.powerLimit)}</Metric><Metric label="Cooling demand / limit">{formatUnits(site.coolingDemand)} / {formatUnits(site.coolingLimit)}</Metric><Metric label="Site and rack upkeep">{formatMoney(site.fixedCostCents)} / week</Metric></Metrics><p className="small-note">Power and cooling are separately funded extensions. Review either view to compare its limits, upkeep and work.</p></div><div id={'facility-retrofits-' + site.id}>{(['power-feed', 'cooling-loop'] as const).map(kind => <div key={kind} id={'facility-' + site.id + '-panel-' + kind} role="tabpanel" aria-labelledby={'facility-' + site.id + '-tab-' + kind} hidden={facilityView !== kind} tabIndex={0}><FacilityRetrofitsPanel {...props} facilityId={site.id} retrofitKind={kind} showStatus={false} idSuffix={'-' + kind} /></div>)}</div></>}
          {workspace === 'facilities' && (site.status !== 'active' || facilityView === 'overview') && <>
            {site.materials && <SupplyMaterialReading game={game} region={site.materials.region} kind="kits" quantity={site.materials.kits} consumedWeek={site.materials.grantedWeek} />}
            <SiteMemory game={game} siteId={site.id} />
          </>}
        </div>}
    </section>
  </Section>;
}
