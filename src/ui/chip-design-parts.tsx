'use client';

import { formatWorkPoints } from '../modules/workforce-points';
import { memo, useId, useMemo, useState } from 'react';
import { ArrowUpRight } from 'lucide-react';
import type { ChipFoundry, ChipSpecification, ChipSuccessorImprovement, FastFabricProject } from '../contracts/wave4-hardware';
import { CONTENT } from '../content/catalog';
import { CHIP_FOUNDRIES, chipProductionTerms } from '../content/silicon-market';
import { availableFoundrySlots } from '../modules/hardware-sales';
import { HardwareSalesPanel } from './hardware-sales-panel';
import { CHIP_PRECISION_OPTIONS, CHIP_EXPERT_OPTIONS } from '../content/industry/chip-fit';
import { CHIP_RULES, chipNativeExperts, chipNativePrecision, chipPrototypeValues, chipSpecificationValues } from '../content/wave4-hardware';
import { CHIP_GENERATION_RULES, CHIP_SUCCESSOR_IMPROVEMENTS, chipGenerationStep } from '../content/wave28-silicon';
import { getWorkforce } from '../modules/workforce';
import { formatMoney, formatUnits } from '../core/index';
import { chipImprovementText, chipPaybackForecast, getChipView } from '../modules/chips';
import { ActionControl, Metric, Metrics, parseFixed, Section } from './components';
import type { PanelProps } from './panels';
import { WorkspaceTabs } from './workspace-views';
import { ChipFitMatrix } from './chip-fit-matrix';
import { HardwarePurchasePreview } from './hardware-purchase-preview';
import { ChipLicensingPanel } from './chip-licensing-panel';
import { FabsWorkspace } from './fabs-panel';
import { ModelSlotCard } from './model-slot-card';
import { useStudioIndustrySelection } from './studio-interaction-context';

type ChipView = ReturnType<typeof getChipView>;
type ChipControlProps = Pick<PanelProps, 'game' | 'canAct' | 'onQueue'> & { idPrefix?: string };
type DesignView = ChipView['designs'][number];
const percent = (bps: number) => (bps / 100).toLocaleString('en-US', { maximumFractionDigits: 2 }) + '%';
const specificationName = (spec: ChipSpecification) => (spec.architecture === 'sparse' ? 'Sparse' : 'Dense')
  + ' · ' + (spec.target === 'inference' ? 'Inference' : 'Training') + ' · ' + (spec.memory === 'wide' ? 'Wide memory' : 'Balanced memory')
  + ' · ' + chipNativePrecision(spec).toUpperCase() + (chipNativeExperts(spec) ? ' · ' + chipNativeExperts(spec) + ' experts' : '');

const researchName = (id: string | null | undefined) => id && (CONTENT.research.find(item => item.id === id)?.name ?? id);
const precisionLabel = (value: 'fp8' | 'int4', unlocked: boolean) => value.toUpperCase() + (unlocked ? '' : ' · requires ' + researchName(CHIP_PRECISION_OPTIONS[value].requiredResearch));

function DesignForm({ game, canAct, onQueue, chips }: ChipControlProps & { chips: ChipView }) {
  const [name, setName] = useState('FL-1');
  const [spec, setSpec] = useState<ChipSpecification>({ architecture: 'dense', target: 'inference', memory: 'balanced' });
  const values = chipSpecificationValues(spec);
  function changeArchitecture(architecture: ChipSpecification['architecture']) {
    setSpec(current => {
      if (architecture === 'sparse') return { ...current, architecture };
      const next = { ...current, architecture };
      delete next.experts;
      return next;
    });
  }
  function changePrecision(precision: string) {
    setSpec(current => {
      const next = { ...current };
      if (precision === 'fp8' || precision === 'int4') next.precision = precision;
      else delete next.precision;
      return next;
    });
  }
  function changeExperts(experts: string) {
    setSpec(current => {
      const next = { ...current };
      if (experts === '16' && current.architecture === 'sparse') next.experts = 16;
      else delete next.experts;
      return next;
    });
  }
  return <div className="chip-action-layout"><div>
    <label className="line-control wide-input" htmlFor="chip-name">Design name<input id="chip-name" value={name} maxLength={48} onChange={event => setName(event.target.value)} disabled={!canAct} /></label>
    <label className="line-control wide-select" htmlFor="chip-architecture">Model architecture<select id="chip-architecture" value={spec.architecture} onChange={event => changeArchitecture(event.target.value as ChipSpecification['architecture'])} disabled={!canAct}><option value="dense">Dense</option><option value="sparse" disabled={!chips.canInstallFabric}>Sparse{chips.canInstallFabric ? '' : ' · research required'}</option></select></label>
    <label className="line-control wide-select" htmlFor="chip-workload">Supported workload<select id="chip-workload" value={spec.target} onChange={event => setSpec(current => ({ ...current, target: event.target.value as ChipSpecification['target'] }))} disabled={!canAct}><option value="inference">Inference</option><option value="training">Training</option></select></label>
    <label className="line-control wide-select" htmlFor="chip-memory">Memory design<select id="chip-memory" value={spec.memory} onChange={event => setSpec(current => ({ ...current, memory: event.target.value as ChipSpecification['memory'] }))} disabled={!canAct}><option value="balanced">Balanced memory</option><option value="wide">Wide memory</option></select></label>
    <label className="line-control wide-select" htmlFor="chip-precision">Native precision<select id="chip-precision" value={chipNativePrecision(spec)} onChange={event => changePrecision(event.target.value)} disabled={!canAct}>
      <option value="bf16">BF16</option><option value="fp8" disabled={!chips.canDesignFP8}>{precisionLabel('fp8', chips.canDesignFP8)}</option><option value="int4" disabled={!chips.canDesignINT4}>{precisionLabel('int4', chips.canDesignINT4)}</option>
    </select></label>
    <label className="line-control wide-select" htmlFor="chip-experts">Expert routing<select id="chip-experts" value={chipNativeExperts(spec)} onChange={event => changeExperts(event.target.value)} disabled={!canAct || spec.architecture !== 'sparse'}>
      {spec.architecture === 'dense' ? <option value={0}>0 experts · Dense architecture</option> : <><option value={8}>8 experts</option><option value={16} disabled={!chips.canDesignExperts16}>16 experts{!chips.canDesignExperts16 && ' · requires ' + researchName(CHIP_EXPERT_OPTIONS[16].requiredResearch)}</option></>}
    </select></label>
  </div><aside className="chip-action-rail"><Metrics><Metric label="Memory per useful CU">{formatUnits(values.memoryMUPerCU)} MU</Metric><Metric label={spec.target === 'inference' ? 'Compatible inference efficiency' : 'Compatible training efficiency'}>{(spec.target === 'inference' ? values.servingBps : values.trainingBps) / 10000}×</Metric><Metric label="Power per useful CU">{values.powerPerCU}</Metric><Metric label="GPU use cost / CUw">{formatMoney(values.variableCentsPerCUw)}</Metric><Metric label="Design effort">{formatWorkPoints(values.designHardwareStaff)} Hardware points</Metric><Metric label="Design simulation">{formatUnits(values.designWorkCUw)} research CUw</Metric></Metrics>
    <ActionControl game={game} payload={{ kind: 'start_chip_design', name, spec }} label="Fund chip design" canAct={canAct} onQueue={onQueue} />
    <p className="small-note">Choose which models and jobs the chip supports. Specialized precision or routing changes useful work according to the model’s fit. Test a prototype to learn its yield before ordering production.</p>
  </aside></div>;
}

function PrototypeForm({ game, canAct, onQueue, design, idPrefix = '' }: ChipControlProps & { design: DesignView }) {
  const models = design.compatibleModels;
  const [modelId, setModelId] = useState(models[models.length - 1]?.id ?? '');
  const model = models.find(item => item.id === modelId);
  const prototype = chipPrototypeValues(design);
  return <div className="chip-action-layout"><div>
    <label className="line-control wide-select" htmlFor={idPrefix + design.id + '-prototype-model'}>Model for testing<select id={idPrefix + design.id + '-prototype-model'} value={modelId} onChange={event => setModelId(event.target.value)} disabled={!canAct || !models.length}><option value="">{models.length ? 'Choose an evaluated model' : 'Evaluate a compatible model first'}</option>{modelId && !model && <option value={modelId}>Saved model is no longer eligible</option>}{models.map(item => <option key={item.id} value={item.id}>{item.name} · {item.family}, {item.architecture}</option>)}</select></label>
    {design.successor && <Metrics><Metric label="Separate prototype fee">{formatMoney(prototype.feeCents)}</Metric><Metric label="Hardware testing work">{formatWorkPoints(prototype.hardwareStaff)} points</Metric><Metric label="Design testing work">{formatWorkPoints(prototype.mlStaff)} points</Metric><Metric label="Compute for testing">{formatUnits(prototype.workCUw)} CUw</Metric></Metrics>}
  </div><aside className="chip-action-rail"><ActionControl game={game} payload={model ? { kind: 'start_chip_prototype', designId: design.id, modelId: model.id } : null} label={'Validate prototype · ' + design.name} canAct={canAct} onQueue={onQueue} emptyReason={'Evaluate an owned ' + design.spec.architecture + ' model before validating this prototype.'} />
    <p className="small-note">The prototype uses your chosen model and its test report. Once it passes, you can order production and install the finished racks.</p>
  </aside></div>;
}

export function ProductionPlan({ game, canAct, onQueue, design, chips, idPrefix = '', view = 'production', previewActive = view === 'production' }: ChipControlProps & { design: DesignView; chips: ChipView; view?: 'production' | 'payback'; previewActive?: boolean }) {
  const [racks, setRacks] = useState<1 | 2 | 4>(1), [location, setLocation] = useState(() => chips.locations.find(item => item.id === 'colocation')?.id ?? chips.locations[0]?.id ?? ''), [foundry, setFoundry] = useState<ChipFoundry>('standard');
  const [utilization, setUtilization] = useState('75'), [orderView, setOrderView] = useState<'order' | 'compare'>('order'), [paybackView, setPaybackView] = useState<'estimate' | 'assumptions'>('estimate');
  const terms = design.qualifiedYieldBps === null ? null : chipProductionTerms(design, racks, CONTENT.infrastructure.rackCU, foundry), destination = chips.locations.find(item => item.id === location);
  const purchase = destination ? { kind: 'order_chip_batch' as const, designId: design.id, racks, location: destination.id, ...(foundry === 'standard' ? {} : { foundry }) } : null;
  const utilizationBps = parseFixed(utilization, 2), forecast = destination && utilizationBps !== null && utilizationBps <= 10000 ? chipPaybackForecast(game, design, racks, destination.id, utilizationBps, CONTENT, foundry) : null;
  const orderTabs = [{ id: 'order' as const, label: 'Order' }, { id: 'compare' as const, label: 'Compare foundries' }], estimateTabs = [{ id: 'estimate' as const, label: 'Estimate' }, { id: 'assumptions' as const, label: 'Assumptions' }];
  const key = idPrefix + design.id;
  return <div className="chip-production-workspace">
    <section hidden={view !== 'production'} aria-label="Production order">
      <WorkspaceTabs id={key + '-order'} label="Production planning view" items={orderTabs} value={orderView} onChange={setOrderView} />
      <div className="chip-action-layout"><div>{orderTabs.map(tab => <div key={tab.id} id={key + '-order-panel-' + tab.id} role="tabpanel" aria-labelledby={key + '-order-tab-' + tab.id} hidden={orderView !== tab.id}>
        {tab.id === 'order' ? <>
          <label className="line-control" htmlFor={key + '-batch-size'}>Production batch<select id={key + '-batch-size'} value={racks} onChange={event => setRacks(Number(event.target.value) as 1 | 2 | 4)} disabled={!canAct}>{([1, 2, 4] as const).map(value => <option key={value} value={value}>{value} rack{value === 1 ? '' : 's'}</option>)}</select></label>
          <label className="line-control wide-select" htmlFor={key + '-batch-location'}>Destination<select id={key + '-batch-location'} value={location} onChange={event => setLocation(event.target.value)} disabled={!canAct}><option value="">Choose a destination</option>{location && !destination && <option value={location}>Saved destination is no longer available</option>}{chips.locations.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label>
          <label className="line-control wide-select" htmlFor={key + '-foundry'}>Foundry<select id={key + '-foundry'} value={foundry} onChange={event => setFoundry(event.target.value as ChipFoundry)} disabled={!canAct}>{(Object.keys(CHIP_FOUNDRIES) as ChipFoundry[]).map(route => <option key={route} value={route}>{CHIP_FOUNDRIES[route].name}</option>)}</select></label>
        </> : <section className="chip-foundry-comparison" aria-label="Foundry comparison">{terms ? <><div className="table-scroll"><table className="compact-table"><caption>Production for {racks} rack{racks === 1 ? '' : 's'}</caption><thead><tr><th scope="col">Foundry</th><th scope="col">Price</th><th scope="col">Weeks</th><th scope="col">Useful CU</th></tr></thead><tbody>{(Object.keys(CHIP_FOUNDRIES) as ChipFoundry[]).map(route => {
          const option = chipProductionTerms(design, racks, CONTENT.infrastructure.rackCU, route), slots = availableFoundrySlots(game, route);
          return <tr key={route}><th scope="row"><button type="button" className="chip-foundry-choice" aria-pressed={foundry === route} onClick={() => setFoundry(route)}>{CHIP_FOUNDRIES[route].name}</button>{slots !== null && <span className="table-subline">{slots} rack slots open</span>}</th><td>{formatMoney(option.costCents)}</td><td>{option.leadWeeks}</td><td>{formatUnits(option.usableCU)}</td></tr>;
        })}</tbody></table></div><p className="small-note">Your racks and customer orders share specialty foundry slots. Select a foundry to update this order.</p></> : <p className="small-note">Qualify the prototype to compare production prices and yield.</p>}</section>}
      </div>)}<Metrics><Metric label="Batch yield">{terms ? percent(terms.yieldBps) : 'Awaiting prototype'}</Metric><Metric label="Manufacturing lead time">{terms?.leadWeeks ?? design.values.deliveryWeeks} weeks</Metric><Metric label="Installation per rack">{formatWorkPoints(CONTENT.infrastructure.installationStaffWeeks)} Operations points</Metric></Metrics></div><aside className="chip-action-rail"><h4>{CHIP_FOUNDRIES[foundry].name} · {racks} rack{racks === 1 ? '' : 's'}</h4>
        <ActionControl game={game} payload={purchase} label={'Order production · ' + design.name} canAct={canAct} onQueue={onQueue} emptyReason="Choose an available destination; the saved location has not been replaced." />

        <p className="small-note">The full batch is paid. Yield changes useful compute, not rack space. Install delivered inventory in <a href="#infrastructure">Infrastructure</a>.</p>
      </aside></div>
      <HardwarePurchasePreview game={game} payload={purchase} active={previewActive} />
    </section>
    <section hidden={view !== 'payback'} aria-label="Production payback estimate">
      <WorkspaceTabs id={key + '-payback'} label="Payback estimate view" items={estimateTabs} value={paybackView} onChange={setPaybackView} />
      <div className="chip-action-layout"><div><label className="line-control" htmlFor={key + '-utilization'}>Average use<span className="unit-input"><input id={key + '-utilization'} type="number" min="0" max="100" step="5" value={utilization} onChange={event => setUtilization(event.target.value)} /><span>%</span></span></label><p className="small-note">Uses the {racks}-rack batch, {destination?.name ?? 'unavailable destination'}, and {CHIP_FOUNDRIES[foundry].name} selected in Production.</p></div><div>
        {estimateTabs.map(tab => <div key={tab.id} id={key + '-payback-panel-' + tab.id} role="tabpanel" aria-labelledby={key + '-payback-tab-' + tab.id} hidden={paybackView !== tab.id}>{forecast ? tab.id === 'estimate' ? <Metrics><Metric label="Useful capacity">{formatUnits(forecast.usefulCU)} CU</Metric><Metric label="Work at this use">{formatUnits(forecast.weeklyEffectiveWorkCUw)} CUw / week</Metric><Metric label="Design and production estimate">{formatMoney(forecast.entryAndProductionCents)}</Metric><Metric label="Equivalent reserved cloud">{formatMoney(forecast.equivalentCloudCentsPerWeek)} / week</Metric><Metric label="Owned variable work cost">{formatMoney(forecast.ownedVariableCentsPerWeek)} / week</Metric><Metric label="Fixed costs and operations staff">{formatMoney(forecast.ownedFixedAndStaffCentsPerWeek)} / week</Metric><Metric label="Estimated weekly savings">{formatMoney(forecast.weeklySavingsCents)}</Metric><Metric label="Simple payback">{forecast.simplePaybackWeeks !== null ? forecast.simplePaybackWeeks + ' operating weeks' : 'No payback at this use'}</Metric></Metrics> : <ul className="forecast-assumptions">{forecast.assumptions.map((assumption, index) => <li key={index}>{assumption}</li>)}</ul> : <p className="small-note">Choose an available destination and enter expected use from 0 to 100%.</p>}</div>)}
      </div></div>
    </section>
  </div>;
}

export function ChipDesignWorkspace(props: ChipControlProps & { design: DesignView; chips: ChipView; previewActive?: boolean }) {
  const { game, design, canAct, onQueue, previewActive = true } = props;
  const [report, setReport] = useState<'progress' | 'evidence' | 'production' | 'payback' | 'specifications'>(() => design.status === 'validated' ? 'production' : 'progress');
  const meter = design.currentMeters;
  const proof = meter.grantProof, latest = proof?.latest;
  const pending = meter.readyWeek !== null && meter.readyWeek > game.week;
  const status = design.paused ? 'Paused' : pending ? 'Available Week ' + meter.readyWeek : design.status === 'designing' ? 'Designing' : design.status === 'design-ready' ? 'Ready for prototype' : design.status === 'prototyping' ? 'Validating prototype' : 'Qualified';
  const active = design.status === 'designing' || design.status === 'prototyping';
  return <article className="chip-design operations-card" aria-label={design.name + ' chip design'}>
    <div className="project-heading"><strong>{design.successor && <span className="chip-generation-label">Gen {design.successor.generation}</span>}{design.name}</strong><span>{status}</span></div>
    <p className="small-note">{specificationName(design.spec)}{design.successor ? ' · ' + UPGRADE_NAMES[design.successor.improvement] : ' · First generation'}</p>
    {active && meter.lastBottleneck && <p className="bottleneck">{meter.lastBottleneck}</p>}
    <div className="chip-report-tabs" role="group" aria-label={design.name + ' views'}>{([{ id: 'progress', label: 'Progress' }, { id: 'evidence', label: 'Resource evidence' }, { id: 'production', label: 'Production' }, { id: 'payback', label: 'Payback' }, { id: 'specifications', label: 'Specifications' }] as const).map(item => <button key={item.id} type="button" aria-pressed={report === item.id} onClick={() => setReport(item.id)}>{item.label}</button>)}</div>
    <section hidden={report !== 'progress'} aria-label="Chip progress and prototype">
    {active && <><progress value={design.progressBps} max={10000} aria-label={design.name + ' current stage'} /><Metrics><Metric label="Hardware effort">{formatWorkPoints(meter.completedHardwareStaff)} / {formatWorkPoints(meter.requiredHardwareStaff)} points</Metric>{meter.requiredMlStaff > 0 && <Metric label="Design testing effort">{formatWorkPoints(meter.completedMlStaff)} / {formatWorkPoints(meter.requiredMlStaff)} points</Metric>}<Metric label={design.status === 'designing' ? 'Compute for design' : 'Compute for testing'}>{formatUnits(meter.completedWorkCUw)} / {formatUnits(meter.requiredWorkCUw)} CUw</Metric></Metrics><ActionControl game={game} payload={{ kind: 'set_chip_project_paused', designId: design.id, paused: !design.paused }} label={(design.paused ? 'Resume ' : 'Pause ') + design.name} canAct={canAct} onQueue={onQueue} compact /></>}
    {design.status === 'design-ready' && <PrototypeForm {...props} />}
    {design.status === 'validated' && <Metrics><Metric label="Production yield">{percent(design.qualifiedYieldBps!)}</Metric><Metric label="Supported work">{design.spec.architecture} {design.spec.target}</Metric></Metrics>}
    {design.status === 'validated' && <button type="button" onClick={() => setReport('production')}>Plan production</button>}
    </section>
    <section hidden={report !== 'evidence'} aria-label="Chip resource evidence">{proof ? <section className="chip-work-evidence" aria-label="Chip work completed"><h4>Work completed: {design.status === 'designing' || design.status === 'design-ready' ? 'design' : 'prototype'}{latest ? ' · Week ' + latest.week : ''}</h4><Metrics><Metric label="GPU work completed">{formatUnits(proof.physicalWorkCUw)} CUw</Metric><Metric label="Weeks with GPU work">{proof.grantWeeks}</Metric><Metric label="Weeks with Hardware / ML work">{proof.hardwareGrantWeeks} / {proof.mlGrantWeeks}</Metric>{latest && <><Metric label="Latest Hardware work">{formatWorkPoints(latest.hardwareStaff)} points</Metric><Metric label="Latest ML work">{formatWorkPoints(latest.mlStaff)} points</Metric><Metric label="Latest useful / GPU work">{formatUnits(latest.effectiveCUw)} / {formatUnits(latest.physicalCUw)} CUw</Metric><Metric label="Latest memory supplied">{formatUnits(latest.memoryMU)} MU</Metric><Metric label="Latest connected pool">{props.chips.pools.find(pool => pool.id === latest.poolId)?.name ?? 'No current hardware pool'}</Metric><Metric label="Work left before that week">{formatUnits(latest.remainingWorkCUw)} CUw</Metric></>}</Metrics><p className="small-note">This is work completed on the new chip. The original design’s work does not count toward it.</p></section> : <p className="small-note">No work grants have been recorded for this stage yet.</p>}</section>
    <section hidden={report !== 'specifications'} aria-label="Specifications and test results"><h4>Specifications and test results</h4><Metrics><Metric label="Memory / useful CU">{formatUnits(design.values.memoryMUPerCU)} MU</Metric><Metric label="Compatible work efficiency">{(design.spec.target === 'inference' ? design.values.servingBps : design.values.trainingBps) / 10000}×</Metric><Metric label="GPU use cost / CUw">{formatMoney(design.values.variableCentsPerCUw)}</Metric><Metric label="Design fee paid">{formatMoney(design.designFeeCents)}</Metric>{design.prototypeRun && <><Metric label="Prototype model">{game.slices.models.versions[design.prototypeRun.modelId]?.name ?? 'Original test model'}</Metric><Metric label="Prototype model family">{design.prototypeRun.modelFamily}</Metric><Metric label="Prototype fee paid">{formatMoney(design.prototypeRun.feeCents)}</Metric></>}</Metrics><p className="small-note">Specifications and tested yield are fixed for this design. Renaming it or ordering another batch will not improve its yield.</p></section>
    <div hidden={report !== 'production' && report !== 'payback'}><ProductionPlan {...props} view={report === 'payback' ? 'payback' : 'production'} previewActive={previewActive && report === 'production'} /></div>
  </article>;
}

function FabricRow({ game, canAct, onQueue, fabric, chips }: ChipControlProps & { fabric: FastFabricProject; chips: ChipView }) {
  const name = chips.locations.find(item => item.id === fabric.location)?.name ?? 'Original location';
  return <article className="project-row" aria-label={'Fast fabric at ' + name}>
    <div className="project-heading"><strong>{name} fast fabric</strong><span>{fabric.paused ? 'Paused' : fabric.status === 'active' ? 'Operational' : fabric.status === 'ready' ? 'Available Week ' + fabric.readyWeek : 'Installing'}</span></div>
    {fabric.status !== 'active' ? <><Metrics><Metric label="Installation time">{fabric.elapsedWeeks} / {fabric.requiredWeeks} weeks</Metric><Metric label="Infrastructure effort">{formatWorkPoints(fabric.completedStaff)} / {formatWorkPoints(fabric.requiredStaff)} points</Metric><Metric label="Compute for testing">{formatUnits(fabric.completedWorkCUw)} / {formatUnits(fabric.requiredWorkCUw)} CUw</Metric></Metrics>{fabric.lastBottleneck && <p className="bottleneck">{fabric.lastBottleneck}</p>}{fabric.status === 'installing' && <ActionControl game={game} payload={{ kind: 'set_fabric_paused', fabricId: fabric.id, paused: !fabric.paused }} label={(fabric.paused ? 'Resume fabric · ' : 'Pause fabric · ') + name} canAct={canAct} onQueue={onQueue} compact />}</> : <Metrics><Metric label="Network upkeep">{formatMoney(CHIP_RULES.fabricFixedCentsPerWeek)} / week</Metric><Metric label="Operations staff">{formatWorkPoints(CHIP_RULES.fabricOperatingStaff)} points / week</Metric></Metrics>}
  </article>;
}

function FabricForm({ game, canAct, onQueue, chips }: ChipControlProps & { chips: ChipView }) {
  const [location, setLocation] = useState(chips.locations.find(item => !chips.fabricProjects.some(project => project.location === item.id))?.id ?? 'colocation');
  const chosen = chips.locations.find(item => item.id === location) ?? chips.locations[0];
  return <div>
    <label className="line-control wide-select" htmlFor="fast-fabric-location">Network location<select id="fast-fabric-location" value={chosen.id} disabled={!canAct} onChange={event => setLocation(event.target.value)}>{chips.locations.map(item => <option key={item.id} value={item.id}>{item.name}{chips.fabricProjects.some(project => project.location === item.id) ? ' · already planned or installed' : ''}</option>)}</select></label>
    <ActionControl game={game} payload={{ kind: 'install_fast_fabric', location: chosen.id }} label="Install fast fabric" canAct={canAct} onQueue={onQueue} />
    <p className="small-note">Fast fabric connects compatible racks at one location, improving training across racks and enabling sparse models. Separate sites, hardware types, and cloud memory stay separate.</p>
  </div>;
}


interface SuccessorWorkbenchProps extends ChipControlProps {
  chips?: ChipView;
  onOpenPanel?: (panel: string) => void;
  active?: boolean;
}

function SiliconLink({ panel, children, onOpenPanel }: { panel: string; children: string; onOpenPanel?: (panel: string) => void }) {
  return <a className="campus-link" href={'#' + panel} onClick={event => { if (onOpenPanel) { event.preventDefault(); onOpenPanel(panel); } }}>{children}<ArrowUpRight size={14} aria-hidden="true" /></a>;
}

const UPGRADE_NAMES: Record<ChipSuccessorImprovement, string> = { memory: 'More connected memory', throughput: 'More speed', efficiency: 'Lower running cost' };

export function SuccessorWorkbenchContent({ game, canAct, onQueue, chips: supplied, idPrefix = 'chips', onOpenPanel }: SuccessorWorkbenchProps) {
  const chips = useMemo(() => supplied ?? getChipView(game, game.playerCompanyId, CONTENT), [supplied, game]), successor = chips.successor;
  const [parentId, setParentId] = useState(() => successor.parents.find(parent => parent.eligible)?.id ?? successor.parents[0]?.id ?? '');
  const [drafts, setDrafts] = useState<Record<string, { name: string; improvement: ChipSuccessorImprovement }>>({});
  const [projectId, setProjectId] = useState<string | null>(null), [workView, setWorkView] = useState<'new' | 'project' | 'costs'>(() => chips.designs.some(design => !!design.successor) ? 'project' : 'new');
  const [designView, setDesignView] = useState<'options' | 'comparison'>('options');
  const parent = successor.parents.find(item => item.id === parentId), draft = drafts[parentId] ?? { name: parent ? (parent.name.replace(/ Gen \d+$/, '') + ' Gen ' + parent.successorGeneration).slice(0, 48) : 'FL-2', improvement: (CHIP_SUCCESSOR_IMPROVEMENTS.find(item => !parent?.takenImprovements.includes(item)) ?? 'memory') as ChipSuccessorImprovement };
  const stepGeneration = parent && parent.successorGeneration <= CHIP_GENERATION_RULES.maximumGeneration ? parent.successorGeneration : 2, step = chipGenerationStep(stepGeneration);
  const selectedParent = (id: string | undefined) => successor.parents.find(item => item.id === id);
  const updateDraft = (patch: Partial<typeof draft>) => setDrafts(previous => ({ ...previous, [parentId]: { ...draft, ...patch } }));
  const proposal = parent?.choices[draft.improvement], completed = game.slices.research.completedByCompany[game.playerCompanyId] ?? [], designs = chips.designs.filter(design => !!design.successor);
  const selected = projectId === null ? designs.at(-1) : designs.find(design => design.id === projectId), workforce = getWorkforce(game, game.playerCompanyId), allocation = game.slices.compute.fleets[game.playerCompanyId].allocation;
  const payload = parent ? { kind: 'start_chip_successor' as const, parentDesignId: parent.id, name: draft.name, improvement: draft.improvement } : null;
  const views = [{ id: 'new' as const, label: 'New design' }, { id: 'project' as const, label: 'Saved project (' + designs.length + ')' }, { id: 'costs' as const, label: 'Costs & capacity' }], draftViews = [{ id: 'options' as const, label: 'Options' }, { id: 'comparison' as const, label: 'Compare target' }];
  return <div className="chip-successor-workbench chip-successor-bounded" id={idPrefix + '-successor-workbench'}>
    <div className="chip-successor-status"><span>{completed.includes('S6') ? 'S6 researched' : 'S6 required'}</span><span>Up to generation {successor.unlockedGeneration} of {successor.maximumGeneration}</span><span>{successor.remaining} of {CHIP_GENERATION_RULES.maxSuccessorsPerCompany} upgrade places remain</span></div>
    {!successor.unlocked && <p className="bottleneck">New design requirements: {successor.reason} <SiliconLink panel="research" onOpenPanel={onOpenPanel}>Open research</SiliconLink></p>}
    <WorkspaceTabs id={idPrefix + '-successor-views'} label="Upgrade work area" items={views} value={workView} onChange={setWorkView} />
    <section id={idPrefix + '-successor-views-panel-new'} role="tabpanel" aria-labelledby={idPrefix + '-successor-views-tab-new'} hidden={workView !== 'new'}>
      <WorkspaceTabs id={idPrefix + '-successor-draft'} label="Successor design details" items={draftViews} value={designView} onChange={setDesignView} />
      <div className="chip-action-layout"><div>
        <div id={idPrefix + '-successor-draft-panel-options'} role="tabpanel" aria-labelledby={idPrefix + '-successor-draft-tab-options'} hidden={designView !== 'options'}>
          <label className="line-control wide-select" htmlFor={idPrefix + '-successor-parent'}>Qualified parent design<select id={idPrefix + '-successor-parent'} value={parentId} onChange={event => setParentId(event.target.value)} disabled={!canAct || !successor.parents.length}><option value="">{successor.parents.length ? 'Choose a parent design' : 'Qualify a chip prototype'}</option>{parentId && !parent && <option value={parentId}>Saved parent is no longer present</option>}{successor.parents.map(item => <option key={item.id} value={item.id}>{item.name} · Gen {item.generation}{item.eligible ? ' → Gen ' + item.successorGeneration : ' · check requirements'}</option>)}</select></label>
          <label className="line-control wide-input" htmlFor={idPrefix + '-successor-name'}>Successor name<input id={idPrefix + '-successor-name'} value={draft.name} maxLength={48} disabled={!canAct} onChange={event => updateDraft({ name: event.target.value })} /></label>
          <fieldset className="chip-successor-choices"><legend>One improvement</legend>
            {CHIP_SUCCESSOR_IMPROVEMENTS.map(item => <label key={item}><input type="radio" name={idPrefix + '-successor-improvement'} checked={draft.improvement === item} onChange={() => updateDraft({ improvement: item })} disabled={!canAct} /><span><strong>{UPGRADE_NAMES[item]}</strong><small>{chipImprovementText(step, item)}{parent?.takenImprovements.includes(item) ? ' · already used for this design' : ''}</small></span></label>)}
          </fieldset>
        </div>
        <div id={idPrefix + '-successor-draft-panel-comparison'} role="tabpanel" aria-labelledby={idPrefix + '-successor-draft-tab-comparison'} hidden={designView !== 'comparison'}>{parent && proposal ? <div className="table-scroll"><table className="compact-table"><caption>{parent.name}: parent and Gen {parent.successorGeneration} target</caption><thead><tr><th scope="col">Specification</th><th scope="col">Parent</th><th scope="col">Gen {parent.successorGeneration} target</th></tr></thead><tbody>
          <tr><th scope="row">Memory / useful CU</th><td>{formatUnits(parent.values.memoryMUPerCU)} MU</td><td>{formatUnits(proposal.memoryMUPerCU)} MU</td></tr>
          <tr><th scope="row">Inference efficiency</th><td>{parent.values.servingBps ? parent.values.servingBps / 10000 + '×' : 'Unsupported'}</td><td>{proposal.servingBps ? proposal.servingBps / 10000 + '×' : 'Unsupported'}</td></tr>
          <tr><th scope="row">Training efficiency</th><td>{parent.values.trainingBps ? parent.values.trainingBps / 10000 + '×' : 'Unsupported'}</td><td>{proposal.trainingBps ? proposal.trainingBps / 10000 + '×' : 'Unsupported'}</td></tr>
          <tr><th scope="row">Fabrication / attempted CU</th><td>{formatMoney(parent.values.purchaseCentsPerCU)}</td><td>{formatMoney(proposal.purchaseCentsPerCU)}</td></tr>
          <tr><th scope="row">Power / useful CU</th><td>{parent.values.powerPerCU}</td><td>{proposal.powerPerCU}</td></tr>
          <tr><th scope="row">GPU use cost / CUw</th><td>{formatMoney(parent.values.variableCentsPerCUw)}</td><td>{formatMoney(proposal.variableCentsPerCUw)}</td></tr>
        </tbody></table></div> : <p className="small-note">Choose an available tested parent to compare its target.</p>}</div>
      </div><aside className="chip-action-rail">
        <ActionControl game={game} payload={payload} label={'Fund Gen ' + (parent?.successorGeneration ?? 2) + ' design'} canAct={canAct} onQueue={onQueue} emptyReason="Choose a tested chip and an upgrade to see the requirements." />
        {parentId && !parent && <p className="bottleneck">The original chip design is no longer available. Choose another design to continue.</p>}
        {parent && parent.reasons.length > 1 && <p className="small-note">Other parent requirements: {parent.reasons.slice(1).join(' ')}</p>}
        <p className="small-note">Generation {stepGeneration} costs {(step.productionPriceBps - 10000) / 100}% more to fabricate than its parent; foundry fees are separate. Rack footprint stays the same.</p>
        <p className="small-note">Funding locks this parent and improvement. Each design can have {CHIP_GENERATION_RULES.maxSuccessorsPerParent} successors with different improvements. A tested successor can be upgraded again, up to generation {CHIP_GENERATION_RULES.maximumGeneration}.</p>
        <button type="button" className="chip-text-action" onClick={() => setWorkView('costs')}>Review prototype costs & capacity</button>
      </aside></div>
    </section>
    <section id={idPrefix + '-successor-views-panel-project'} role="tabpanel" aria-labelledby={idPrefix + '-successor-views-tab-project'} hidden={workView !== 'project'}>
      <label className="line-control wide-select" htmlFor={idPrefix + '-successor-project'}>Successor project<select id={idPrefix + '-successor-project'} value={selected?.id ?? projectId ?? ''} onChange={event => setProjectId(event.target.value)}><option value="">Choose a saved project</option>{projectId && !selected && <option value={projectId}>Saved project is no longer present</option>}{designs.map(design => <option key={design.id} value={design.id}>{design.name} · {design.status === 'validated' ? 'Qualified' : design.status === 'design-ready' ? 'Prototype needed' : design.paused ? 'Paused' : design.status === 'designing' ? 'Designing' : 'Prototype work'}</option>)}</select></label>
      {designs.map(design => <div key={design.id} hidden={selected?.id !== design.id}><ChipDesignWorkspace game={game} canAct={canAct} onQueue={onQueue} design={design} chips={chips} idPrefix={idPrefix + '-successor-'} previewActive={workView === 'project' && selected?.id === design.id} /></div>)}
      {selected && selectedParent(selected.id)?.retirable && workView === 'project' && <ActionControl game={game} payload={{ kind: 'retire_chip_design', designId: selected.id }} label="Retire unused design" canAct={canAct} onQueue={onQueue} />}
      {!selected && <p className="small-note" role="status">{projectId ? 'This saved project is unavailable. Choose another.' : 'No successor funded yet. Start with a tested parent design.'}</p>}
    </section>
    <section id={idPrefix + '-successor-views-panel-costs'} role="tabpanel" aria-labelledby={idPrefix + '-successor-views-tab-costs'} hidden={workView !== 'costs'}>
      <div className="chip-action-layout"><div><h4>Generation {stepGeneration} engineering budget</h4><Metrics><Metric label="Successor design fee">{formatMoney(step.designFeeCents)}</Metric><Metric label="Later prototype fee">{formatMoney(step.prototypeFeeCents)}</Metric><Metric label="Design effort">{formatWorkPoints(step.designHardwareStaff)} Hardware points</Metric><Metric label="Design simulation">{formatUnits(step.designWorkCUw)} research CUw</Metric><Metric label="Prototype review">{formatWorkPoints(step.prototypeHardwareStaff)} Hardware + {formatWorkPoints(step.prototypeMlStaff)} Design points</Metric><Metric label="Prototype validation">{formatUnits(step.prototypeWorkCUw)} development CUw</Metric></Metrics><p className="small-note">Staff, compute, production, installation and site operations each have their own costs. The prototype must fit one compatible pool’s memory.</p></div>
        <aside className="chip-action-rail"><h4>Current team & compute</h4><Metrics><Metric label="Hardware output">{formatWorkPoints(workforce.capacity.hardware)} points / week</Metric><Metric label="Design output">{formatWorkPoints(workforce.capacity.ml)} points / week</Metric><Metric label="Research limit">{formatUnits(allocation.research)} CUw / week</Metric><Metric label="Development limit">{formatUnits(allocation.development)} CUw / week</Metric></Metrics><div className="chip-workspace-links"><SiliconLink panel="people" onOpenPanel={onOpenPanel}>View team output</SiliconLink><SiliconLink panel="compute" onOpenPanel={onOpenPanel}>Allocate research & development</SiliconLink></div></aside>
      </div>
      <div className="chip-workspace-links"><SiliconLink panel="chips" onOpenPanel={onOpenPanel}>Chips & buyer orders</SiliconLink><SiliconLink panel="infrastructure" onOpenPanel={onOpenPanel}>Install delivered racks</SiliconLink></div>
      <p className="small-note">Sold hardware goes directly to the buyer. Sales earn cash; ambitions requiring a live frontier model still need that model.</p>
    </section>
  </div>;
}

export const ChipSuccessorWorkbench = memo(function ChipSuccessorWorkbench(props: SuccessorWorkbenchProps) {
  return props.active === false ? null : <SuccessorWorkbenchContent {...props} />;
}, (previous, next) => next.active === false || previous.active !== false && previous.game === next.game
  && previous.canAct === next.canAct && previous.onQueue === next.onQueue && previous.onOpenPanel === next.onOpenPanel
  && previous.idPrefix === next.idPrefix && previous.chips === next.chips);

const CHIP_PAGE_SIZE = 3;
type ChipWorkspaceView = 'designs' | 'new' | 'successor' | 'orders' | 'networking' | 'slot';
const CHIP_SECTIONS = [{ id: 'design', label: 'Design' }, { id: 'fabs', label: 'Fabs' }, { id: 'licensing', label: 'Licensing' }] as const;

export function ChipDesignList({ designs, selectedId, page, onSelect, onPageChange }: {
  designs: DesignView[]; selectedId: string; page: number; onSelect: (id: string) => void; onPageChange: (page: number) => void;
}) {
  const last = Math.max(0, Math.ceil(designs.length / CHIP_PAGE_SIZE) - 1), current = Math.max(0, Math.min(page, last)), start = current * CHIP_PAGE_SIZE;
  return <div className="chip-design-inventory"><h3>Your chip designs</h3><div className="chip-design-list" role="group" aria-label="Chip designs">{designs.slice(start, start + CHIP_PAGE_SIZE).map(design => <button type="button" key={design.id} aria-pressed={selectedId === design.id} aria-controls={'chip-design-' + design.id} onClick={() => onSelect(design.id)}><strong>{design.name}</strong><span>{design.paused ? 'Paused' : design.status === 'validated' ? 'Qualified for production' : design.status === 'design-ready' ? 'Prototype needed' : design.status === 'designing' ? 'Designing' : 'Prototype validation'}</span><small>{specificationName(design.spec)}{design.successor ? ' · Gen ' + design.successor.generation : ''}</small></button>)}</div>
    {designs.length > CHIP_PAGE_SIZE && <nav className="operations-pagination" aria-label="Chip design pages"><span>{start + 1}–{Math.min(designs.length, start + CHIP_PAGE_SIZE)} of {designs.length} designs</span><div><button type="button" disabled={!current} onClick={() => onPageChange(current - 1)}>Previous designs</button><button type="button" disabled={current === last} onClick={() => onPageChange(current + 1)}>Next designs</button></div></nav>}
  </div>;
}

export function ChipsPanel(props: PanelProps) {
  const { game } = props;
  const chips = getChipView(game, game.playerCompanyId, CONTENT);
  const industryIntent = useStudioIndustrySelection(), prefix = useId();
  const [section, setSection] = useState<(typeof CHIP_SECTIONS)[number]['id']>('design');
  const [visitedSections, setVisitedSections] = useState<Set<string>>(() => new Set(['design']));
  const [seenIndustryIntent, setSeenIndustryIntent] = useState<number | null>(null);
  function chooseSection(next: (typeof CHIP_SECTIONS)[number]['id']) {
    setSection(next); setVisitedSections(current => current.has(next) ? current : new Set(current).add(next));
  }
  if (industryIntent?.kind === 'industry-chip-view' && seenIndustryIntent !== industryIntent.intentId) {
    setSeenIndustryIntent(industryIntent.intentId); chooseSection(industryIntent.view);
  }
  const [workspace, setWorkspace] = useState<ChipWorkspaceView>(() => chips.designs.length ? 'designs' : 'new');
  const [selectedId, setSelectedId] = useState(() => chips.designs[0]?.id ?? '');
  const [designPage, setDesignPage] = useState(0), [shipmentPage, setShipmentPage] = useState(0);
  const [ordersView, setOrdersView] = useState<'shipments' | 'sales'>('shipments');
  const selected = chips.designs.find(design => design.id === selectedId) ?? chips.designs[0];
  const qualified = chips.designs.filter(design => design.status === 'validated');
  const shipments = chips.batches.slice().reverse(), lastShipmentPage = Math.max(0, Math.ceil(shipments.length / CHIP_PAGE_SIZE) - 1), currentShipmentPage = Math.min(shipmentPage, lastShipmentPage);
  const known = game.slices.research.completedByCompany[game.playerCompanyId] ?? [];
  const entered = Object.values(game.slices.research.projects).some(project => project.companyId === game.playerCompanyId && project.researchId === 'R16');
  if (!chips.canDesign && !chips.canInstallFabric && !chips.designs.length && !chips.fabricProjects.length && !entered && !(known.includes('R7') && known.includes('R12'))) return null;
  return <Section title="Chips & fabs" id="chips" className="chips-workspace">
    <WorkspaceTabs id={prefix} label="Chips and fabs views" value={section} onChange={chooseSection} items={CHIP_SECTIONS} />
    <div id={prefix + '-panel-design'} role="tabpanel" aria-labelledby={prefix + '-tab-design'} hidden={section !== 'design'}>
    <div className="operations-workspace-tabs" role="group" aria-label="Chip workspaces">{([{ id: 'designs', label: 'Designs' }, { id: 'new', label: 'New chip' }, { id: 'successor', label: 'Upgrade' }, { id: 'orders', label: 'Orders' }, { id: 'networking', label: 'Networking' }, { id: 'slot', label: 'Model slot' }] as const).map(item => <button key={item.id} type="button" aria-pressed={workspace === item.id} aria-controls={'chip-view-' + item.id} onClick={() => setWorkspace(item.id)}>{item.label}</button>)}</div>
    <section id="chip-view-designs" hidden={workspace !== 'designs'} aria-label="Selected chip workspace">
      {selected ? <div className="chip-selected-layout"><ChipDesignList designs={chips.designs} selectedId={selected.id} page={designPage} onSelect={setSelectedId} onPageChange={setDesignPage} /><div className="chip-design-stack">{chips.designs.map(design => <div id={'chip-design-' + design.id} key={design.id} hidden={selected.id !== design.id}><ChipDesignWorkspace {...props} design={design} chips={chips} previewActive={section === 'design' && workspace === 'designs' && selected.id === design.id} /></div>)}</div></div>
        : <div className="operations-empty"><h3>No chip design yet</h3><p className="small-note">Specify a chip, finish its design work, then test its prototype before ordering production.</p><button type="button" onClick={() => setWorkspace('new')}>Design a chip</button></div>}
      {workspace === 'designs' && <ChipFitMatrix game={game} designs={chips.designs} />}
    </section>
    <section id="chip-view-new" hidden={workspace !== 'new'} aria-label="New chip design"><h3>Specify a custom chip</h3><Metrics><Metric label="Recorded customer-serving weeks">{chips.servingHistoryWeeks} / {chips.requiredServingWeeks}</Metric><Metric label="Qualified chip designs">{qualified.length}</Metric></Metrics>{chips.canDesign ? <DesignForm {...props} chips={chips} /> : <p className="small-note">Complete Chip feasibility to fund a design. Starting that research opens hardware-specialist hiring under People.</p>}</section>
    <section id="chip-view-successor" hidden={workspace !== 'successor'} aria-label="Chip upgrades"><ChipSuccessorWorkbench {...props} chips={chips} idPrefix="chips" active={section === 'design' && workspace === 'successor'} /></section>
    <section id="chip-view-orders" hidden={workspace !== 'orders'} aria-label="Chip production and sales">
      <div className="chip-report-tabs" role="group" aria-label="Chip order views"><button type="button" aria-pressed={ordersView === 'shipments'} onClick={() => setOrdersView('shipments')}>Production history</button><button type="button" aria-pressed={ordersView === 'sales'} onClick={() => setOrdersView('sales')}>Customer orders</button></div>
      <section hidden={ordersView !== 'shipments'} aria-label="Production shipments"><h3>Production and deliveries</h3>{shipments.length ? <><div className="table-scroll"><table className="compact-table"><caption>Production batches</caption><thead><tr><th scope="col">Design</th><th scope="col">Delivery</th><th scope="col">Capacity</th><th scope="col">Payment</th></tr></thead><tbody>{shipments.slice(currentShipmentPage * CHIP_PAGE_SIZE, (currentShipmentPage + 1) * CHIP_PAGE_SIZE).map(batch => <tr key={batch.id}><th scope="row">{chips.designs.find(design => design.id === batch.designId)?.name ?? 'Custom chip'}<span className="table-subline">{CHIP_FOUNDRIES[batch.foundry ?? 'standard'].name}</span></th><td>{batch.status === 'fabricating' ? 'Arrival Week ' + batch.arrivalWeek : 'Delivered Week ' + batch.deliveredWeek}<span className="table-subline">{chips.locations.find(location => location.id === batch.location)?.name ?? 'Original location'}</span></td><td>{batch.racks} racks · {formatUnits(batch.usableCU)} CU<span className="table-subline">{percent(batch.yieldBps)} yield · {formatUnits(batch.attemptedCU)} attempted CU</span></td><td>{formatMoney(batch.purchaseCents)}</td></tr>)}</tbody></table></div>{shipments.length > CHIP_PAGE_SIZE && <nav className="operations-pagination" aria-label="Production history pages"><span>{currentShipmentPage * CHIP_PAGE_SIZE + 1}–{Math.min(shipments.length, (currentShipmentPage + 1) * CHIP_PAGE_SIZE)} of {shipments.length} batches</span><div><button type="button" disabled={!currentShipmentPage} onClick={() => setShipmentPage(currentShipmentPage - 1)}>Previous batches</button><button type="button" disabled={currentShipmentPage === lastShipmentPage} onClick={() => setShipmentPage(currentShipmentPage + 1)}>Next batches</button></div></nav>}</> : <p className="small-note">No production batches yet. Open a qualified design to order racks.</p>}<p className="small-note">Install delivered racks under <a href="#infrastructure">Infrastructure</a> before allocating their compute.</p></section>
      <section hidden={ordersView !== 'sales'} aria-label="Accelerator customer orders">{qualified.length ? <HardwareSalesPanel {...props} designs={qualified} flat /> : <p className="small-note">Qualify a chip prototype to review customer production orders.</p>}</section>
    </section>
    <section id="chip-view-networking" hidden={workspace !== 'networking'} aria-label="Fast fabric networking"><h3>Fast fabric networking</h3>{chips.canInstallFabric ? <FabricForm {...props} chips={chips} /> : <p className="small-note">Sparse architecture research opens fast-fabric installation.</p>}{chips.fabricProjects.map(fabric => <FabricRow key={fabric.id} {...props} fabric={fabric} chips={chips} />)}</section>
    <section id="chip-view-slot" hidden={workspace !== 'slot'} aria-label="Chip design model slot">{workspace === 'slot' && <ModelSlotCard {...props} slotId="chips.design-copilot" />}</section>
    </div>
    <div id={prefix + '-panel-fabs'} role="tabpanel" aria-labelledby={prefix + '-tab-fabs'} hidden={section !== 'fabs'}>
      {visitedSections.has('fabs') && (known.includes('IND2') ? <FabsWorkspace {...props} previewActive={section === 'fabs'} /> : <p>Complete <a href="#technology/IND2">Owned fabrication</a> to build your first fab.</p>)}
    </div>
    <div id={prefix + '-panel-licensing'} role="tabpanel" aria-labelledby={prefix + '-tab-licensing'} hidden={section !== 'licensing'}>
      {visitedSections.has('licensing') && <ChipLicensingPanel {...props} />}
    </div>
  </Section>;
}
