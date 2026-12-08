'use client';

import { Fragment, useEffect, useMemo, useState } from 'react';
import { ChevronDown, ChevronRight } from 'lucide-react';
import { CONTENT } from '../content/catalog';
import { CHIP_GENERATION_RULES, CHIP_SUCCESSOR_IMPROVEMENTS } from '../content/wave28-silicon';
import type { ChipSuccessorImprovement } from '../contracts/wave4-hardware';
import { formatMoney, formatUnits } from '../core/math';
import { getChipView } from '../modules/chips';
import { ActionControl, Metric, Metrics } from './components';
import { ChipDesignWorkspace, DesignForm, FabricForm, FabricRow, UPGRADE_NAMES, type ChipView, type DesignView } from './chip-design-parts';
import { ChipFitMatrix } from './chip-fit-matrix';
import { ChipLicensingPanel } from './chip-licensing-panel';
import { FabsWorkspace } from './fab-workspace';
import { getGameSectionVisibility } from './guide-links';
import { HardwareSalesPanel } from './hardware-sales-panel';
import { ModelSlotCard } from './model-slot-card';
import type { PanelProps } from './panels';
import { MaterialsPart } from './silicon-materials';
import {
  DEFAULT_MATERIALS_FOCUS, SILICON_PARTS, SILICON_TARGET_ANCHOR, chipLadderSteps, materialsFocusFor, siliconRequestTarget, successorName,
  type LadderStep, type MaterialsFocus, type SiliconTarget,
} from './silicon-model';
import type { StudioSectionScreenProps } from './studio-section-screens';
import { useStudioEntryTask } from './studio-interaction-context';
import { WorkspacePager } from './workspace-views';

type ActionProps = Pick<PanelProps, 'game' | 'canAct' | 'onQueue'>;
type ParentView = ChipView['successor']['parents'][number];
export interface UpgradeDraft { name: string; improvement: ChipSuccessorImprovement }

const percent = (bps: number) => (bps / 100).toLocaleString('en-US', { maximumFractionDigits: 1 }) + '%';
const generationOf = (design: Pick<DesignView, 'successor'>) => design.successor?.generation ?? 1;

export function designStatus(design: DesignView): string {
  if (design.paused) return 'Paused';
  return design.status === 'validated' ? 'Ready to produce' : design.status === 'design-ready' ? 'Prototype needed'
    : design.status === 'designing' ? 'Designing' : 'Testing prototype';
}

function keyNumbers(design: DesignView): string {
  const efficiency = (design.spec.target === 'inference' ? design.values.servingBps : design.values.trainingBps) / 10_000;
  return (design.spec.target === 'inference' ? 'Inference ' : 'Training ') + efficiency + '× · ' + formatUnits(design.values.memoryMUPerCU) + ' MU per CU'
    + (design.qualifiedYieldBps !== null ? ' · ' + percent(design.qualifiedYieldBps) + ' yield' : '');
}

export interface ChipDesignRow { id: string; name: string; generation: number; parentName: string | null; numbers: string; status: string; installed: number; ordered: number }

/** Table rows for every live chip design, with where its racks are. */
export function chipDesignRows(game: PanelProps['game'], chips: ChipView): ChipDesignRow[] {
  const racks = Object.values(game.slices.compute.racks).filter(rack => rack.companyId === game.playerCompanyId && rack.chipDesignId);
  return chips.designs.map(design => ({
    id: design.id, name: design.name, generation: generationOf(design),
    parentName: design.successor ? chips.designs.find(row => row.id === design.successor!.parentDesignId)?.name ?? 'An earlier design' : null,
    numbers: keyNumbers(design), status: designStatus(design),
    installed: racks.filter(rack => rack.chipDesignId === design.id && rack.status === 'installed').length,
    ordered: racks.filter(rack => rack.chipDesignId === design.id && rack.status !== 'installed').length,
  }));
}

/** Every chip design in one table; a row opens its workspace below it. Hook-free. */
export function ChipDesignTable({ rows, expanded, onToggle, renderDetail }: {
  rows: readonly ChipDesignRow[]; expanded: string | null; onToggle: (id: string) => void; renderDetail: (id: string) => React.ReactNode;
}) {
  return <div className="table-scroll silicon-table-wrap"><table className="compact-table silicon-design-table">
    <caption>Your chip designs</caption>
    <thead><tr><th scope="col">Design</th><th scope="col">Gen</th><th scope="col">Built on</th><th scope="col">Key numbers</th><th scope="col">Status</th><th scope="col">Racks installed</th></tr></thead>
    <tbody>{rows.map(row => <Fragment key={row.id}>
      <tr id={'silicon-design-' + row.id} className={expanded === row.id ? 'is-selected' : undefined}>
        <th scope="row"><button type="button" className="silicon-row-button" aria-expanded={expanded === row.id} aria-controls={'silicon-design-detail-' + row.id} onClick={() => onToggle(row.id)}>
          {expanded === row.id ? <ChevronDown size={15} aria-hidden="true" /> : <ChevronRight size={15} aria-hidden="true" />}{row.name}</button></th>
        <td data-label="Generation">{row.generation} of {CHIP_GENERATION_RULES.maximumGeneration}</td>
        <td data-label="Built on">{row.parentName ?? 'Original'}</td>
        <td data-label="Key numbers">{row.numbers}</td>
        <td data-label="Status">{row.status}</td>
        <td data-label="Racks installed">{row.installed}{row.ordered ? ' · ' + row.ordered + ' more on the way' : ''}</td>
      </tr>
      {expanded === row.id && <tr className="silicon-design-detail-row"><td colSpan={6} id={'silicon-design-detail-' + row.id}>{renderDetail(row.id)}</td></tr>}
    </Fragment>)}</tbody>
  </table></div>;
}

const LADDER_LABEL: Record<LadderStep['state'], string> = { reached: 'Earlier generation', current: 'This design', next: 'Next step', later: 'Later step', research: 'Needs more research' };

/** Generations 1 to 5 with each step's cost and gain, and the form for the next one. Hook-free. */
export function ChipUpgradeLadder({ game, canAct, onQueue, generation, unlockedGeneration, parent, draft, onDraft }: ActionProps & {
  generation: number; unlockedGeneration: number; parent: ParentView | undefined; draft: UpgradeDraft; onDraft: (draft: UpgradeDraft) => void;
}) {
  const steps = chipLadderSteps(generation, unlockedGeneration);
  const atMax = generation >= CHIP_GENERATION_RULES.maximumGeneration;
  const next = generation + 1;
  const payload = parent?.eligible ? { kind: 'start_chip_successor' as const, parentDesignId: parent.id, name: draft.name, improvement: draft.improvement } : null;
  const reasons = parent ? parent.reasons : ['This design is no longer available.'];
  return <section className="silicon-ladder-block" aria-label="Upgrade ladder">
    <h4>Upgrade ladder</h4>
    <ol className="silicon-ladder">{steps.map(step => <li key={step.generation} data-generation={step.generation} data-state={step.state} aria-current={step.state === 'current' ? 'step' : undefined}>
      <strong>Gen {step.generation}</strong><span className="silicon-ladder-state">{step.generation === 1 && step.state !== 'current' ? 'Original design' : LADDER_LABEL[step.state]}</span>
      {step.designFeeCents === null ? <small>The first design of this chip.</small> : <small>
        Design {formatMoney(step.designFeeCents)} + prototype {formatMoney(step.prototypeFeeCents!)} · production +{step.productionIncreasePercent}%
        <span className="silicon-ladder-gains">Choose one: {CHIP_SUCCESSOR_IMPROVEMENTS.map(item => step.gains![item]).join(' · ')}</span>
      </small>}
    </li>)}</ol>
    {atMax ? <p className="bottleneck" role="status">{reasons.join(' ')}</p>
      : payload ? <div className="silicon-upgrade-form">
        <label className="line-control wide-input">Name for Gen {next}<input value={draft.name} maxLength={48} disabled={!canAct} onChange={event => onDraft({ ...draft, name: event.target.value })} /></label>
        <fieldset className="chip-successor-choices"><legend>One improvement</legend>
          {CHIP_SUCCESSOR_IMPROVEMENTS.map(item => {
            const taken = parent!.takenImprovements.includes(item);
            return <label key={item}><input type="radio" name={'silicon-upgrade-' + parent!.id} value={item} checked={draft.improvement === item} disabled={!canAct || taken} onChange={() => onDraft({ ...draft, improvement: item })} />
              <span><strong>{UPGRADE_NAMES[item]}</strong><small>{steps[next - 1].gains![item]}{taken ? ' · already used from this design' : ''}</small></span></label>;
          })}
        </fieldset>
        <ActionControl game={game} payload={payload} label={'Fund Gen ' + next + ' design'} taskAction="chip-decision" canAct={canAct} onQueue={onQueue} />
        <p className="small-note">Each design can be upgraded up to {CHIP_GENERATION_RULES.maxSuccessorsPerParent} times, once per improvement. A tested upgrade can be upgraded again, up to generation {CHIP_GENERATION_RULES.maximumGeneration}.</p>
      </div>
      : <p className="bottleneck" role="status">Can’t fund Gen {next} yet: {reasons.join(' ')}</p>}
  </section>;
}

/** Retire an unused upgraded design, or say why it can't be. Hook-free. */
export function RetireDesign({ game, canAct, onQueue, design, parent }: ActionProps & { design: DesignView; parent: ParentView | undefined }) {
  if (!design.successor) return <p className="small-note">Original designs stay on the books; only upgraded designs can be retired.</p>;
  if (!parent?.retirable) return <p className="small-note">To retire {design.name}, it must be unused: no production, racks, orders, licences or upgrades built on it.</p>;
  return <ActionControl game={game} payload={{ kind: 'retire_chip_design', designId: design.id }} label={'Retire ' + design.name} canAct={canAct} onQueue={onQueue} />;
}

function defaultDraft(parent: ParentView | undefined): UpgradeDraft {
  return { name: parent ? successorName(parent.name, parent.successorGeneration) : 'FL-2',
    improvement: CHIP_SUCCESSOR_IMPROVEMENTS.find(item => !parent?.takenImprovements.includes(item)) ?? 'memory' };
}

function DesignDetail({ game, canAct, onQueue, design, chips }: ActionProps & { design: DesignView; chips: ChipView }) {
  const parent = chips.successor.parents.find(row => row.id === design.id);
  const [draft, setDraft] = useState<UpgradeDraft | null>(null);
  return <div className="silicon-design-detail">
    <ChipDesignWorkspace game={game} canAct={canAct} onQueue={onQueue} design={design} chips={chips} idPrefix="silicon-" />
    <ChipUpgradeLadder game={game} canAct={canAct} onQueue={onQueue} generation={generationOf(design)} unlockedGeneration={chips.successor.unlockedGeneration}
      parent={parent} draft={draft ?? defaultDraft(parent)} onDraft={setDraft} />
    <div className="silicon-retire"><RetireDesign game={game} canAct={canAct} onQueue={onQueue} design={design} parent={parent} /></div>
  </div>;
}

const BATCH_PAGE = 4;

function ProductionHistory({ chips }: { chips: ChipView }) {
  const [page, setPage] = useState(0);
  const batches = chips.batches.slice().reverse();
  if (!batches.length) return <p className="small-note">No production ordered yet. Open a ready design above to order racks from a foundry.</p>;
  const current = Math.min(page, Math.max(0, Math.ceil(batches.length / BATCH_PAGE) - 1));
  return <><div className="table-scroll silicon-table-wrap"><table className="compact-table"><caption>Foundry production</caption>
    <thead><tr><th scope="col">Design</th><th scope="col">Racks</th><th scope="col">Delivery</th><th scope="col">Paid</th></tr></thead>
    <tbody>{batches.slice(current * BATCH_PAGE, (current + 1) * BATCH_PAGE).map(batch => <tr key={batch.id}>
      <th scope="row">{chips.designs.find(design => design.id === batch.designId)?.name ?? 'Retired design'}</th>
      <td data-label="Racks">{batch.racks}</td><td data-label="Delivery">{batch.status === 'delivered' ? 'Delivered Week ' + (batch.deliveredWeek ?? batch.arrivalWeek) : 'Due Week ' + batch.arrivalWeek}</td>
      <td data-label="Paid">{formatMoney(batch.purchaseCents)}</td></tr>)}</tbody></table></div>
    <WorkspacePager label="Foundry production" page={current} count={batches.length} size={BATCH_PAGE} onChange={setPage} /></>;
}

function ChipDesignsPart({ game, view, canAct, onQueue, chipsOpen }: PanelProps & { chipsOpen: boolean }) {
  const chips = useMemo(() => getChipView(game, game.playerCompanyId, CONTENT), [game]);
  const rows = useMemo(() => chipDesignRows(game, chips), [game, chips]);
  const [expanded, setExpanded] = useState<string | null>(() => chips.designs.length === 1 ? chips.designs[0].id : null);
  const qualified = chips.designs.filter(design => design.status === 'validated');
  if (!chipsOpen && !chips.designs.length) return <div className="silicon-locked">
    <p><strong>Not open yet.</strong> Research <a href="#technology/R16">Chip feasibility</a> to design your own chips. Sparse architecture, or Compression with Enterprise operations, also opens this part.</p>
    <p className="small-note">Until then your racks use bought hardware. Every chip starts at generation 1 and can be upgraded step by step to generation {CHIP_GENERATION_RULES.maximumGeneration}.</p>
  </div>;
  return <>
    {rows.length ? <ChipDesignTable rows={rows} expanded={expanded} onToggle={id => setExpanded(current => current === id ? null : id)}
      renderDetail={id => { const design = chips.designs.find(row => row.id === id); return design ? <DesignDetail game={game} canAct={canAct} onQueue={onQueue} design={design} chips={chips} /> : null; }} />
      : <p className="small-note">No chip designs yet.</p>}
    {!chips.successor.unlocked && chips.designs.length > 0 && <p className="small-note">Upgrades to generation 2 and beyond: {chips.successor.reason}</p>}
    <details className="silicon-subsection" open={!chips.designs.length}>
      <summary><h4>New design</h4></summary>
      <Metrics><Metric label="Customer-serving weeks recorded">{chips.servingHistoryWeeks} / {chips.requiredServingWeeks}</Metric><Metric label="Designs ready to produce">{qualified.length}</Metric></Metrics>
      {chips.canDesign ? <DesignForm game={game} canAct={canAct} onQueue={onQueue} chips={chips} />
        : <p className="small-note">Needs <a href="#technology/R16">Chip feasibility</a> research. Starting it opens hardware-specialist hiring under People.</p>}
    </details>
    {chips.designs.length > 0 && <ChipFitMatrix game={game} designs={chips.designs} />}
    <h4>Production</h4>
    <ProductionHistory chips={chips} />
    <h4>Customer orders</h4>
    {qualified.length ? <HardwareSalesPanel game={game} view={view} canAct={canAct} onQueue={onQueue} designs={qualified} flat />
      : <p className="small-note">Finish testing a prototype to sell chips to customers.</p>}
    <h4>Fast fabric</h4>
    {chips.canInstallFabric ? <FabricForm game={game} canAct={canAct} onQueue={onQueue} chips={chips} /> : <p className="small-note">Sparse architecture research opens fast-fabric networking.</p>}
    {chips.fabricProjects.map(fabric => <FabricRow key={fabric.id} game={game} canAct={canAct} onQueue={onQueue} fabric={fabric} chips={chips} />)}
    <section className="silicon-subsection" id={SILICON_TARGET_ANCHOR.licensing} aria-labelledby="silicon-licensing-heading">
      <h4 id="silicon-licensing-heading">Licensing</h4>
      <ChipLicensingPanel game={game} canAct={canAct} onQueue={onQueue} />
    </section>
    {chipsOpen && <ModelSlotCard game={game} canAct={canAct} onQueue={onQueue} slotId="chips.design-copilot" />}
  </>;
}

const ENTRY_TARGET: Partial<Record<string, SiliconTarget>> = { 'chip-decision': 'designs', 'fab-decision': 'fabs', 'supply-chain': 'materials' };

/** Silicon: chip designs, fabs and materials on one scrolling page. */
export function SiliconScreen(props: StudioSectionScreenProps) {
  const { game, view, canAct, onQueue, requestedPanel, intent, requestId } = props;
  const entryTask = useStudioEntryTask();
  const [target, setTarget] = useState<SiliconTarget | null>(() => siliconRequestTarget(requestedPanel, intent));
  const [materials, setMaterials] = useState<MaterialsFocus>(() => materialsFocusFor(intent, DEFAULT_MATERIALS_FOCUS));
  const [seenRequest, setSeenRequest] = useState(requestId);
  const [seenTask, setSeenTask] = useState(entryTask);
  const [jump, setJump] = useState(0);
  if (requestId !== seenRequest) {
    setSeenRequest(requestId); setTarget(siliconRequestTarget(requestedPanel, intent)); setMaterials(current => materialsFocusFor(intent, current)); setJump(value => value + 1);
  }
  if (entryTask !== seenTask) { setSeenTask(entryTask); if (entryTask && ENTRY_TARGET[entryTask]) { setTarget(ENTRY_TARGET[entryTask]!); setJump(value => value + 1); } }
  useEffect(() => {
    if (!target || typeof document === 'undefined') return;
    const exact = target === 'materials' && materials.shipmentId ? 'silicon-shipment-' + materials.shipmentId : null;
    (exact && document.getElementById(exact) || document.getElementById(SILICON_TARGET_ANCHOR[target]))?.scrollIntoView?.({ block: 'start', behavior: 'smooth' });
  }, [target, jump, materials.shipmentId]);

  const sections = getGameSectionVisibility(game, view);
  const fabsOpen = !!sections.industryFabs;
  return <section className="silicon-screen" aria-labelledby="silicon-title">
    <header className="sites-screen-heading">
      <div><h2 id="silicon-title">Silicon</h2><p>Design chips and upgrade them, make them in your own fabs, and buy the materials ahead if you want a discount.</p></div>
      <nav className="silicon-jump" aria-label="Silicon parts">{SILICON_PARTS.map(part =>
        <a key={part.id} href={'#' + part.anchor} aria-current={target === part.id || (part.id === 'designs' && target === 'licensing') ? 'location' : undefined}
          onClick={event => { event.preventDefault(); setTarget(part.id); setJump(value => value + 1); }}>{part.label}</a>)}</nav>
    </header>
    <section className="sites-section silicon-part" id={SILICON_TARGET_ANCHOR.designs} aria-labelledby="silicon-designs-heading">
      <h3 id="silicon-designs-heading">Chip designs</h3>
      <ChipDesignsPart game={game} view={view} canAct={canAct} onQueue={onQueue} chipsOpen={!!sections.chips} />
    </section>
    <section className="sites-section silicon-part" id={SILICON_TARGET_ANCHOR.fabs} aria-labelledby="silicon-fabs-heading">
      <h3 id="silicon-fabs-heading">Fabs</h3>
      {fabsOpen ? <FabsWorkspace game={game} canAct={canAct} onQueue={onQueue} />
        : <div className="silicon-locked"><p><strong>Not open yet.</strong> Research <a href="#technology/IND2">Owned fabrication</a> to build a fab on one of your sites.</p>
          <p className="small-note">A fab makes racks of your own chip designs instead of paying a foundry, and has a model slot for automation.</p></div>}
    </section>
    <section className="sites-section silicon-part" id={SILICON_TARGET_ANCHOR.materials} aria-labelledby="silicon-materials-heading">
      <h3 id="silicon-materials-heading">Materials</h3>
      <MaterialsPart game={game} canAct={canAct} onQueue={onQueue} focus={materials} onFocus={setMaterials} />
    </section>
  </section>;
}
