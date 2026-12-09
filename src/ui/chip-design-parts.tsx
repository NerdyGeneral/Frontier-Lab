'use client';

import { formatWorkPoints } from '../modules/workforce-points';
import { useState, type ReactNode } from 'react';
import type { ChipFoundry, ChipSpecification, ChipSuccessorImprovement, FastFabricProject } from '../contracts/wave4-hardware';
import { CONTENT } from '../content/catalog';
import { CHIP_FOUNDRIES, chipProductionTerms } from '../content/silicon-market';
import { availableFoundrySlots } from '../modules/hardware-sales';
import { CHIP_PRECISION_OPTIONS, CHIP_EXPERT_OPTIONS } from '../content/industry/chip-fit';
import { CHIP_RULES, chipNativeExperts, chipNativePrecision, chipPrototypeValues, chipSpecificationValues } from '../content/wave4-hardware';
import { formatMoney, formatUnits } from '../core/index';
import { chipPaybackForecast, getChipView } from '../modules/chips';
import { poolsLinked } from '../modules/era-technology-effects';
import { ActionControl, Metric, Metrics, parseFixed } from './components';
import type { PanelProps } from './panels';
import { HardwarePurchasePreview } from './hardware-purchase-preview';

export type ChipView = ReturnType<typeof getChipView>;
type ChipControlProps = Pick<PanelProps, 'game' | 'canAct' | 'onQueue'> & { idPrefix?: string };
export type DesignView = ChipView['designs'][number];
const percent = (bps: number) => (bps / 100).toLocaleString('en-US', { maximumFractionDigits: 2 }) + '%';
export const specificationName = (spec: ChipSpecification) => (spec.architecture === 'sparse' ? 'Sparse' : 'Dense')
  + ' · ' + (spec.target === 'inference' ? 'Inference' : 'Training') + ' · ' + (spec.memory === 'wide' ? 'Wide memory' : 'Balanced memory')
  + ' · ' + chipNativePrecision(spec).toUpperCase() + (chipNativeExperts(spec) ? ' · ' + chipNativeExperts(spec) + ' experts' : '');

const researchName = (id: string | null | undefined) => id && (CONTENT.research.find(item => item.id === id)?.name ?? id);
const precisionLabel = (value: 'fp8' | 'int4', unlocked: boolean) => value.toUpperCase() + (unlocked ? '' : ' · requires ' + researchName(CHIP_PRECISION_OPTIONS[value].requiredResearch));

/** One choice among two or three, as a row of buttons. Hook-free. */
function Choice<Value extends string>({ id, label, value, options, disabled, onChange }: {
  id: string; label: string; value: Value; options: readonly { value: Value; label: string; disabled?: boolean }[]; disabled?: boolean; onChange: (value: Value) => void;
}) {
  return <div className="line-control chip-choice"><span id={id + '-label'}>{label}</span>
    <div className="sites-term-switch" role="group" id={id} aria-labelledby={id + '-label'}>{options.map(option =>
      <button type="button" key={option.value} aria-pressed={option.value === value} disabled={disabled || option.disabled} onClick={() => onChange(option.value)}>{option.label}</button>)}</div>
  </div>;
}

export function DesignForm({ game, canAct, onQueue, chips }: ChipControlProps & { chips: ChipView }) {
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
    <Choice id="chip-architecture" label="Model architecture" value={spec.architecture} disabled={!canAct} onChange={changeArchitecture}
      options={[{ value: 'dense', label: 'Dense' }, { value: 'sparse', label: 'Sparse' + (chips.canInstallFabric ? '' : ' · research required'), disabled: !chips.canInstallFabric }]} />
    <Choice id="chip-workload" label="Supported workload" value={spec.target} disabled={!canAct} onChange={target => setSpec(current => ({ ...current, target }))}
      options={[{ value: 'inference', label: 'Inference' }, { value: 'training', label: 'Training' }]} />
    <Choice id="chip-memory" label="Memory design" value={spec.memory} disabled={!canAct} onChange={memory => setSpec(current => ({ ...current, memory }))}
      options={[{ value: 'balanced', label: 'Balanced memory' }, { value: 'wide', label: 'Wide memory' }]} />
    <Choice id="chip-precision" label="Native precision" value={chipNativePrecision(spec)} disabled={!canAct} onChange={changePrecision}
      options={[{ value: 'bf16', label: 'BF16' }, { value: 'fp8', label: precisionLabel('fp8', chips.canDesignFP8), disabled: !chips.canDesignFP8 }, { value: 'int4', label: precisionLabel('int4', chips.canDesignINT4), disabled: !chips.canDesignINT4 }]} />
    <Choice id="chip-experts" label="Expert routing" value={String(chipNativeExperts(spec))} disabled={!canAct || spec.architecture !== 'sparse'} onChange={changeExperts}
      options={spec.architecture === 'dense' ? [{ value: '0', label: '0 experts · Dense architecture' }]
        : [{ value: '8', label: '8 experts' }, { value: '16', label: '16 experts' + (chips.canDesignExperts16 ? '' : ' · requires ' + researchName(CHIP_EXPERT_OPTIONS[16].requiredResearch)), disabled: !chips.canDesignExperts16 }]} />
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

const BATCH_SIZES = [1, 2, 4] as const;
const FOUNDRIES = Object.keys(CHIP_FOUNDRIES) as ChipFoundry[];

/** One production order: batch, destination and foundry on the left with the price and the button, the purchase
 * preview beside them. Payback reads the same order. Nothing here is behind a second row of tabs. */
export function ProductionPlan({ game, canAct, onQueue, design, chips, idPrefix = '', view = 'production', previewActive = view === 'production' }: ChipControlProps & { design: DesignView; chips: ChipView; view?: 'production' | 'payback'; previewActive?: boolean }) {
  const [racks, setRacks] = useState<1 | 2 | 4>(1), [location, setLocation] = useState(() => chips.locations.find(item => item.id === 'colocation')?.id ?? chips.locations[0]?.id ?? ''), [foundry, setFoundry] = useState<ChipFoundry>('standard');
  const [utilization, setUtilization] = useState('75');
  const terms = design.qualifiedYieldBps === null ? null : chipProductionTerms(design, racks, CONTENT.infrastructure.rackCU, foundry), destination = chips.locations.find(item => item.id === location);
  const purchase = destination ? { kind: 'order_chip_batch' as const, designId: design.id, racks, location: destination.id, ...(foundry === 'standard' ? {} : { foundry }) } : null;
  const utilizationBps = parseFixed(utilization, 2), forecast = destination && utilizationBps !== null && utilizationBps <= 10000 ? chipPaybackForecast(game, design, racks, destination.id, utilizationBps, CONTENT, foundry) : null;
  const key = idPrefix + design.id, batchLabel = racks + ' rack' + (racks === 1 ? '' : 's');
  return <div className="chip-production-workspace">
    <section className="chip-production-order" hidden={view !== 'production'} aria-label="Production order">
      <div className="chip-order-form">
        <div className="chip-order-controls">
          <div className="line-control"><span id={key + '-batch-label'}>Production batch</span>
            <div className="sites-term-switch" role="group" id={key + '-batch-size'} aria-labelledby={key + '-batch-label'}>{BATCH_SIZES.map(value =>
              <button type="button" key={value} aria-pressed={racks === value} disabled={!canAct} onClick={() => setRacks(value)}>{value} rack{value === 1 ? '' : 's'}</button>)}</div></div>
          <label className="line-control wide-select" htmlFor={key + '-batch-location'}>Destination<select id={key + '-batch-location'} value={location} onChange={event => setLocation(event.target.value)} disabled={!canAct}><option value="">Choose a destination</option>{location && !destination && <option value={location}>Saved destination is no longer available</option>}{chips.locations.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label>
        </div>
        <section className="chip-foundry-comparison" id={key + '-foundry'} aria-label="Foundry">
          <div className="table-scroll"><table className="compact-table"><caption>Foundry for {batchLabel}</caption>
            <thead><tr><th scope="col">Foundry</th><th scope="col">Price</th><th scope="col">Weeks</th><th scope="col">Useful CU</th></tr></thead>
            <tbody>{FOUNDRIES.map(route => {
              const option = terms ? chipProductionTerms(design, racks, CONTENT.infrastructure.rackCU, route) : null, slots = availableFoundrySlots(game, route);
              return <tr key={route} className={foundry === route ? 'is-selected' : undefined}>
                <th scope="row"><button type="button" className="chip-foundry-choice" aria-pressed={foundry === route} disabled={!canAct} onClick={() => setFoundry(route)}>{CHIP_FOUNDRIES[route].name}</button>{slots !== null && <span className="table-subline">{slots} rack slots open</span>}</th>
                <td>{option ? formatMoney(option.costCents) : '—'}</td><td>{option ? option.leadWeeks : '—'}</td><td>{option ? formatUnits(option.usableCU) : '—'}</td></tr>;
            })}</tbody></table></div>
          <p className="small-note">{terms ? 'Your racks and customer orders share specialty foundry slots.' : 'Qualify the prototype to compare production prices and yield.'}</p>
        </section>
        <Metrics><Metric label="Batch yield">{terms ? percent(terms.yieldBps) : 'Awaiting prototype'}</Metric><Metric label="Manufacturing lead time">{terms?.leadWeeks ?? design.values.deliveryWeeks} weeks</Metric><Metric label="Installation per rack">{formatWorkPoints(CONTENT.infrastructure.installationStaffWeeks)} Operations points</Metric></Metrics>
        <aside className="chip-action-rail"><h4>{CHIP_FOUNDRIES[foundry].name} · {batchLabel}</h4>
          <ActionControl game={game} payload={purchase} label={'Order production · ' + design.name} canAct={canAct} onQueue={onQueue} emptyReason="Choose an available destination; the saved location has not been replaced." />
          <p className="small-note">The full batch is paid. Yield changes useful compute, not rack space. Install delivered racks from Operations → Sites &amp; power.</p>
        </aside>
      </div>
      <HardwarePurchasePreview game={game} payload={purchase} active={previewActive} fit />
    </section>
    <section className="chip-payback" hidden={view !== 'payback'} aria-label="Production payback estimate">
      <div className="chip-payback-inputs"><label className="line-control" htmlFor={key + '-utilization'}>Average use<span className="unit-input"><input id={key + '-utilization'} type="number" min="0" max="100" step="5" value={utilization} onChange={event => setUtilization(event.target.value)} /><span>%</span></span></label><p className="small-note">Uses the {racks}-rack batch, {destination?.name ?? 'unavailable destination'}, and {CHIP_FOUNDRIES[foundry].name} selected in Production.</p></div>
      {forecast ? <>
        <section className="chip-payback-estimate" aria-label="Estimate"><h4>Estimate</h4><Metrics><Metric label="Useful capacity">{formatUnits(forecast.usefulCU)} CU</Metric><Metric label="Work at this use">{formatUnits(forecast.weeklyEffectiveWorkCUw)} CUw / week</Metric><Metric label="Design and production estimate">{formatMoney(forecast.entryAndProductionCents)}</Metric><Metric label="Equivalent reserved cloud">{formatMoney(forecast.equivalentCloudCentsPerWeek)} / week</Metric><Metric label="Owned variable work cost">{formatMoney(forecast.ownedVariableCentsPerWeek)} / week</Metric><Metric label="Fixed costs and operations staff">{formatMoney(forecast.ownedFixedAndStaffCentsPerWeek)} / week</Metric><Metric label="Estimated weekly savings">{formatMoney(forecast.weeklySavingsCents)}</Metric><Metric label="Simple payback">{forecast.simplePaybackWeeks !== null ? forecast.simplePaybackWeeks + ' operating weeks' : 'No payback at this use'}</Metric></Metrics></section>
        <section className="chip-payback-assumptions" aria-label="Assumptions"><h4>Assumptions</h4><ul className="forecast-assumptions">{forecast.assumptions.map((assumption, index) => <li key={index}>{assumption}</li>)}</ul></section>
      </> : <p className="small-note">Choose an available destination and enter expected use from 0 to 100%.</p>}
    </section>
  </div>;
}

/** A further view in a design's own row of views, such as its upgrades. */
export interface ChipDesignExtraView { id: string; label: string; content: ReactNode }
const DESIGN_VIEWS = [{ id: 'progress', label: 'Progress' }, { id: 'evidence', label: 'Resource evidence' }, { id: 'production', label: 'Production' }, { id: 'payback', label: 'Payback' }, { id: 'specifications', label: 'Specifications' }] as const;

export function ChipDesignWorkspace({ extraViews = [], ...props }: ChipControlProps & { design: DesignView; chips: ChipView; previewActive?: boolean; extraViews?: readonly ChipDesignExtraView[] }) {
  const { game, design, canAct, onQueue, previewActive = true } = props;
  const [report, setReport] = useState<string>(() => design.status === 'validated' ? 'production' : 'progress');
  const meter = design.currentMeters;
  const proof = meter.grantProof, latest = proof?.latest;
  const pending = meter.readyWeek !== null && meter.readyWeek > game.week;
  const status = design.paused ? 'Paused' : pending ? 'Available Week ' + meter.readyWeek : design.status === 'designing' ? 'Designing' : design.status === 'design-ready' ? 'Ready for prototype' : design.status === 'prototyping' ? 'Validating prototype' : 'Qualified';
  const active = design.status === 'designing' || design.status === 'prototyping';
  return <article className="chip-design operations-card" aria-label={design.name + ' chip design'}>
    <div className="project-heading"><strong>{design.successor && <span className="chip-generation-label">Gen {design.successor.generation}</span>}{design.name}</strong><span>{status}</span></div>
    <p className="small-note">{specificationName(design.spec)}{design.successor ? ' · ' + UPGRADE_NAMES[design.successor.improvement] : ' · First generation'}</p>
    {active && meter.lastBottleneck && <p className="bottleneck">{meter.lastBottleneck}</p>}
    <div className="chip-report-tabs" role="group" aria-label={design.name + ' views'}>{[...DESIGN_VIEWS, ...extraViews].map(item => <button key={item.id} type="button" aria-pressed={report === item.id} onClick={() => setReport(item.id)}>{item.label}</button>)}</div>
    <section hidden={report !== 'progress'} aria-label="Chip progress and prototype">
    {active && <><progress value={design.progressBps} max={10000} aria-label={design.name + ' current stage'} /><Metrics><Metric label="Hardware effort">{formatWorkPoints(meter.completedHardwareStaff)} / {formatWorkPoints(meter.requiredHardwareStaff)} points</Metric>{meter.requiredMlStaff > 0 && <Metric label="Design testing effort">{formatWorkPoints(meter.completedMlStaff)} / {formatWorkPoints(meter.requiredMlStaff)} points</Metric>}<Metric label={design.status === 'designing' ? 'Compute for design' : 'Compute for testing'}>{formatUnits(meter.completedWorkCUw)} / {formatUnits(meter.requiredWorkCUw)} CUw</Metric></Metrics><ActionControl game={game} payload={{ kind: 'set_chip_project_paused', designId: design.id, paused: !design.paused }} label={(design.paused ? 'Resume ' : 'Pause ') + design.name} canAct={canAct} onQueue={onQueue} compact /></>}
    {design.status === 'design-ready' && <PrototypeForm {...props} />}
    {design.status === 'validated' && <Metrics><Metric label="Production yield">{percent(design.qualifiedYieldBps!)}</Metric><Metric label="Supported work">{design.spec.architecture} {design.spec.target}</Metric></Metrics>}
    {design.status === 'validated' && <button type="button" onClick={() => setReport('production')}>Plan production</button>}
    </section>
    <section hidden={report !== 'evidence'} aria-label="Chip resource evidence">{proof ? <section className="chip-work-evidence" aria-label="Chip work completed"><h4>Work completed: {design.status === 'designing' || design.status === 'design-ready' ? 'design' : 'prototype'}{latest ? ' · Week ' + latest.week : ''}</h4><Metrics><Metric label="GPU work completed">{formatUnits(proof.physicalWorkCUw)} CUw</Metric><Metric label="Weeks with GPU work">{proof.grantWeeks}</Metric><Metric label="Weeks with Hardware / ML work">{proof.hardwareGrantWeeks} / {proof.mlGrantWeeks}</Metric>{latest && <><Metric label="Latest Hardware work">{formatWorkPoints(latest.hardwareStaff)} points</Metric><Metric label="Latest ML work">{formatWorkPoints(latest.mlStaff)} points</Metric><Metric label="Latest useful / GPU work">{formatUnits(latest.effectiveCUw)} / {formatUnits(latest.physicalCUw)} CUw</Metric><Metric label="Latest memory supplied">{formatUnits(latest.memoryMU)} MU</Metric><Metric label="Latest connected pool">{props.chips.pools.find(pool => pool.id === latest.poolId)?.name ?? 'No current hardware pool'}</Metric><Metric label="Work left before that week">{formatUnits(latest.remainingWorkCUw)} CUw</Metric></>}</Metrics><p className="small-note">This is work completed on the new chip. The original design’s work does not count toward it.</p></section> : <p className="small-note">No work grants have been recorded for this stage yet.</p>}</section>
    <section hidden={report !== 'specifications'} aria-label="Specifications and test results"><h4>Specifications and test results</h4><Metrics><Metric label="Memory / useful CU">{formatUnits(design.values.memoryMUPerCU)} MU</Metric><Metric label="Compatible work efficiency">{(design.spec.target === 'inference' ? design.values.servingBps : design.values.trainingBps) / 10000}×</Metric><Metric label="GPU use cost / CUw">{formatMoney(design.values.variableCentsPerCUw)}</Metric><Metric label="Design fee paid">{formatMoney(design.designFeeCents)}</Metric>{design.prototypeRun && <><Metric label="Prototype model">{game.slices.models.versions[design.prototypeRun.modelId]?.name ?? 'Original test model'}</Metric><Metric label="Prototype model family">{design.prototypeRun.modelFamily}</Metric><Metric label="Prototype fee paid">{formatMoney(design.prototypeRun.feeCents)}</Metric></>}</Metrics><p className="small-note">Specifications and tested yield are fixed for this design. Renaming it or ordering another batch will not improve its yield.</p></section>
    <div hidden={report !== 'production' && report !== 'payback'}><ProductionPlan {...props} view={report === 'payback' ? 'payback' : 'production'} previewActive={previewActive && report === 'production'} /></div>
    {extraViews.map(item => <section key={item.id} hidden={report !== item.id} aria-label={item.label}>{item.content}</section>)}
  </article>;
}

export function FabricRow({ game, canAct, onQueue, fabric, chips }: ChipControlProps & { fabric: FastFabricProject; chips: ChipView }) {
  const name = chips.locations.find(item => item.id === fabric.location)?.name ?? 'Original location';
  return <article className="project-row" aria-label={'Fast fabric at ' + name}>
    <div className="project-heading"><strong>{name} fast fabric</strong><span>{fabric.paused ? 'Paused' : fabric.status === 'active' ? 'Operational' : fabric.status === 'ready' ? 'Available Week ' + fabric.readyWeek : 'Installing'}</span></div>
    {fabric.status !== 'active' ? <><Metrics><Metric label="Installation time">{fabric.elapsedWeeks} / {fabric.requiredWeeks} weeks</Metric><Metric label="Infrastructure effort">{formatWorkPoints(fabric.completedStaff)} / {formatWorkPoints(fabric.requiredStaff)} points</Metric><Metric label="Compute for testing">{formatUnits(fabric.completedWorkCUw)} / {formatUnits(fabric.requiredWorkCUw)} CUw</Metric></Metrics>{fabric.lastBottleneck && <p className="bottleneck">{fabric.lastBottleneck}</p>}{fabric.status === 'installing' && <ActionControl game={game} payload={{ kind: 'set_fabric_paused', fabricId: fabric.id, paused: !fabric.paused }} label={(fabric.paused ? 'Resume fabric · ' : 'Pause fabric · ') + name} canAct={canAct} onQueue={onQueue} compact />}</> : <Metrics><Metric label="Network upkeep">{formatMoney(CHIP_RULES.fabricFixedCentsPerWeek)} / week</Metric><Metric label="Operations staff">{formatWorkPoints(CHIP_RULES.fabricOperatingStaff)} points / week</Metric></Metrics>}
  </article>;
}

export function FabricForm({ game, canAct, onQueue, chips }: ChipControlProps & { chips: ChipView }) {
  const [location, setLocation] = useState(chips.locations.find(item => !chips.fabricProjects.some(project => project.location === item.id))?.id ?? 'colocation');
  const chosen = chips.locations.find(item => item.id === location) ?? chips.locations[0];
  return <div>
    <label className="line-control wide-select" htmlFor="fast-fabric-location">Network location<select id="fast-fabric-location" value={chosen.id} disabled={!canAct} onChange={event => setLocation(event.target.value)}>{chips.locations.map(item => <option key={item.id} value={item.id}>{item.name}{chips.fabricProjects.some(project => project.location === item.id) ? ' · already planned or installed' : ''}</option>)}</select></label>
    <ActionControl game={game} payload={{ kind: 'install_fast_fabric', location: chosen.id }} label="Install fast fabric" canAct={canAct} onQueue={onQueue} />
    <p className="small-note">Fast fabric connects compatible racks at one location, improving training across racks and enabling sparse models. {poolsLinked(game, game.playerCompanyId)
      ? 'Your pools behind fast fabric share memory for training, evaluation and research, at any site. Cloud memory stays separate.'
      : 'Separate sites, hardware types, and cloud memory stay separate until you research Linked memory pools.'}</p>
  </div>;
}


export const UPGRADE_NAMES: Record<ChipSuccessorImprovement, string> = { memory: 'More connected memory', throughput: 'More speed', efficiency: 'Lower running cost' };
