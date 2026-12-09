'use client';

import { modelAvailableForNewWork } from '../modules/model-library';
import { useId, useMemo, useState } from 'react';
import { CheckCircle2, Circle } from 'lucide-react';
import { CONTENT } from '../content/catalog';
import { EVALUATION_SUITES } from '../content/wave2-lab';
import { AUTOMATIONS, DIMENSION_RULES, REVIEW_RULES, SLOT_DEFINITIONS, type SlotDimension } from '../content/slots';
import type { CommandPayload, GameState } from '../contracts/types';
import { isRetiredSlot, RETIRED_MAINTENANCE_SLOT_REASON, slotAssignmentId, type AutomationId, type SlotAssignment, type SlotId, type SlotOversightBps } from '../contracts/fleet';
import { formatUnits } from '../core/math';
import { CORRUPTION_RULES } from '../content/governance/containment';
import { TENDER_RULES } from '../content/governance/tenders-consortiums';
import { getComputePools } from '../modules/compute-pools';
import { isCapabilitySuite } from '../modules/evaluation-classification';
import { effectiveGovernance } from '../modules/governance-profile';
import { slotDimensions, slotFitBps, slotForecast, slotUnlockReason } from '../modules/slot-math';
import { getModelContainmentRisk } from '../modules/world-containment';
import { findResearchProject } from '../modules/research-jobs';
import { SYSTEM_RULES } from '../content/wave4-research';
import { formatWorkPoints, WORK_POINT_LABELS } from '../modules/workforce-points';
import { ActionControl, Metric, Metrics, parseFixed, parseWhole } from './components';
import { getSlotCandidates } from './fleet-view';
import { humanizeDesignRequirement } from './model-design-insights';
import { ScoreBars } from './model-development-charts';
import { FabQualificationTest } from './fab-qualification-test';

export const slotScore = (bps: number) => (bps / 100).toLocaleString('en-US', { maximumFractionDigits: 1 });
export const annualRisk = (riskMicro: number) => (riskMicro * 52 / 1e6).toLocaleString('en-US', { maximumFractionDigits: 2 });

function slotOutput(value: number, slotId: SlotId): string {
  const slot = SLOT_DEFINITIONS[slotId];
  if (slot.unit === 'data-staff' || slot.unit === 'research-staff') return `${formatWorkPoints(value)} ${WORK_POINT_LABELS[slot.baselineRole]} points`;
  return `${value.toLocaleString('en-US')} ${slot.unit}`;
}

interface SlotControls {
  game: GameState;
  canAct: boolean;
  onQueue: (payload: CommandPayload) => void;
}

function SlotAutomationControl({ game, canAct, onQueue, assignment, automationId, planning }: SlotControls & {
  assignment: SlotAssignment; automationId: AutomationId; planning: number;
}) {
  const id = useId(), option = AUTOMATIONS[automationId], saved = assignment.automation[automationId];
  const scope = assignment.siteId ? { scopeId: assignment.siteId } : {};
  const [targetResearchId, setTarget] = useState(saved?.targetResearchId ?? '');
  const [fee, setFee] = useState(saved?.maxFeeCents === undefined ? '' : String(saved.maxFeeCents / 100));
  const [price, setPrice] = useState(String((saved?.priceBps ?? TENDER_RULES.maxPriceBps) / 100));
  const needsTarget = option.params.includes('targetResearchId'), needsFee = option.params.includes('maxFeeCents'), needsPrice = option.params.includes('priceBps');
  const maxFeeCents = parseFixed(fee, 2);
  const requestedPrice = parseWhole(price), priceBps = requestedPrice === null ? null : requestedPrice * 100;
  const enable: CommandPayload | null = (needsTarget && !targetResearchId) || (needsFee && maxFeeCents === null) || (needsPrice && priceBps === null) ? null
    : { kind: 'set_slot_automation', slotId: assignment.slotId, ...scope, automationId, enabled: true,
      ...(needsTarget ? { targetResearchId } : {}), ...(needsFee && maxFeeCents !== null ? { maxFeeCents } : {}), ...(needsPrice && priceBps !== null ? { priceBps } : {}) };
  const fullyQualified = planning >= option.minPlanningBps;
  return <div className="fleet-slot-automation"><p className="small-heading">{option.name} <small>{saved ? 'Enabled' : fullyQualified ? 'Available' : 'Needs higher Planning'}</small></p>
    <p className="small-note">Planning {slotScore(planning)} / {slotScore(option.minPlanningBps)} required. Enabled actions appear in the ordinary queue.</p>
    {!saved && needsTarget && <label className="line-control" htmlFor={id + '-target'}>Target discovery<select id={id + '-target'} value={targetResearchId} disabled={!canAct} onChange={event => setTarget(event.target.value)}>
      <option value="">Choose a discovery</option>{CONTENT.research.filter(item => item.implemented).map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
    </select></label>}
    {!saved && needsFee && <label className="line-control" htmlFor={id + '-fee'}>Maximum fee ($)<input id={id + '-fee'} value={fee} inputMode="decimal" disabled={!canAct} onChange={event => setFee(event.target.value)} /></label>}
    {!saved && needsPrice && <label className="line-control" htmlFor={id + '-price'}>Bid price (% of ceiling)<input id={id + '-price'} type="number" min={TENDER_RULES.minPriceBps / 100} max={TENDER_RULES.maxPriceBps / 100} step={1} value={price} disabled={!canAct} onChange={event => setPrice(event.target.value)} /></label>}
    {saved?.priceBps != null && <p className="small-note">Bid price {slotScore(saved.priceBps)}% of ceiling</p>}
    <ActionControl game={game} payload={saved ? { kind: 'set_slot_automation', slotId: assignment.slotId, ...scope, automationId, enabled: false } : enable}
      label={(saved ? 'Disable ' : 'Enable ') + option.name.toLowerCase()} canAct={canAct} onQueue={onQueue} compact emptyReason="Enter the required automation settings." />
  </div>;
}

export interface SlotRequirementItem { key: string; label: string; href: string; met: boolean }

/** An empty slot's requirements as a checklist. A discovery and an evaluation
 * suite can share a display name (Service monitor needs both the Behavior cases
 * discovery and the Behavior cases evaluation), so each entry names its kind;
 * entries that are still identical are listed once. `modelIds` are the
 * company's models that could fill the slot. */
export function getSlotRequirementChecklist(game: GameState, slotId: SlotId, modelIds: readonly string[]): SlotRequirementItem[] {
  const owner = game.playerCompanyId, requires = SLOT_DEFINITIONS[slotId].requires, research = game.slices.research;
  const models = new Set(modelIds);
  const reports = Object.values(game.slices.models.reports).filter(report => report.companyId === owner && models.has(report.modelId) && report.week <= game.week);
  const completed = research.completedByCompany[owner] ?? research.completed;
  const items: SlotRequirementItem[] = [];
  for (const researchId of requires.research) {
    const project = findResearchProject(research, owner, researchId);
    const met = completed.includes(researchId) && (!project || (project.status === 'complete' && project.availableWeek !== undefined && project.availableWeek <= game.week));
    items.push({ key: 'research:' + researchId, label: `Complete the ${CONTENT.research.find(item => item.id === researchId)?.name ?? researchId} discovery`, href: '#research', met });
  }
  if (requires.installStep) {
    const install = requires.installStep;
    const met = Object.values(research.systemRollouts ?? {}).some(rollout => rollout.companyId === owner && rollout.method === install && rollout.status === 'active');
    items.push({ key: 'install:' + install, label: `Activate the ${SYSTEM_RULES[install]?.name ?? install} application`,
      href: slotId === 'research-assistant' ? '#applied-research/research-assistant' : '#people', met });
  }
  items.push({ key: 'held-out', label: 'Run a held-out capability test on the exact version', href: '#models',
    met: reports.some(report => report.heldOut === true && isCapabilitySuite(report.suiteId)) });
  for (const gate of requires.evidence) {
    if (gate.kind === 'suite') {
      items.push({ key: 'suite:' + gate.suiteId, label: `Run the ${EVALUATION_SUITES.find(suite => suite.id === gate.suiteId)?.name ?? gate.suiteId} evaluation on the exact version`, href: '#models',
        met: reports.some(report => report.suiteId === gate.suiteId) });
    } else if (gate.kind === 'sandbox') {
      items.push({ key: 'sandbox:' + gate.environmentId, label: 'Pass a fab qualification test with the exact model', href: '#fleet/fabs.automation',
        met: Object.values(game.slices.models.sandboxRuns ?? {}).some(run => run.companyId === owner && models.has(run.modelId) && run.environmentId === gate.environmentId
          && run.status === 'complete' && run.completedWeek !== null && run.completedWeek <= game.week && !!run.result?.qualified) });
    }
  }
  return dedupeSlotRequirements(items);
}

/** Keeps the first entry of each label so one requirement is never listed twice. */
export function dedupeSlotRequirements(items: readonly SlotRequirementItem[]): SlotRequirementItem[] {
  const seen = new Set<string>();
  return items.filter(item => !seen.has(item.label) && !!seen.add(item.label));
}

/** Hook-free so tests can render it directly. */
export function SlotRequirementChecklist({ items, slotName }: { items: readonly SlotRequirementItem[]; slotName: string }) {
  const met = items.filter(item => item.met).length;
  return <div className="fleet-slot-requirements">
    <p className="small-heading">Requirements <small>{met} of {items.length} met</small></p>
    <ul aria-label={slotName + ' requirements'}>
      {items.map(item => <li key={item.key} data-met={item.met}>
        {item.met ? <CheckCircle2 size={16} aria-hidden="true" /> : <Circle size={16} aria-hidden="true" />}
        <span className="visually-hidden">{item.met ? 'Met: ' : 'Not met: '}</span><a href={item.href}>{item.label}</a>
      </li>)}
    </ul>
  </div>;
}

type ModelSlotCardProps = SlotControls & { slotId: SlotId; scopeId?: string; candidateId?: string; primary?: boolean;
  /** Leave the fab qualification test out of the card, for a screen that shows the test as its own view beside it. */
  withoutFabTest?: boolean };

/** The same exact-model assignment and quote are used from Fleet and the owner's workspace. */
export function ModelSlotCard(props: ModelSlotCardProps) {
  if (!isRetiredSlot(props.slotId)) return <ActiveModelSlotCard {...props} />;
  const { game, canAct, onQueue, slotId } = props;
  const assignmentId = slotAssignmentId(game.playerCompanyId, slotId);
  const assignment = game.slices.fleet.assignments[assignmentId];
  const receipt = game.slices.fleet.receipts[assignmentId];
  const modelName = assignment && game.slices.models.versions[assignment.modelId]?.name;
  return <section className="fleet-slot-card"><h3>{SLOT_DEFINITIONS[slotId].name}</h3>
    <p className="small-note">{RETIRED_MAINTENANCE_SLOT_REASON}</p>
    {assignment && <><p>Assigned {modelName ?? 'model'} in Week {assignment.assignedWeek}.</p>
      {receipt && <Metrics><Metric label="Last recorded output">Week {receipt.week} · {slotOutput(receipt.outputUnits, slotId)}</Metric>
        <Metric label="Recorded serving work">{formatUnits(receipt.physicalCUw)} CUw</Metric></Metrics>}
      <ActionControl game={game} canAct={canAct} onQueue={onQueue} payload={{ kind: 'clear_model_slot', slotId }} label="Archive retired assignment" compact />
    </>}
  </section>;
}

function ActiveModelSlotCard({ game, canAct, onQueue, slotId, scopeId, candidateId, primary = false, withoutFabTest = false }: ModelSlotCardProps) {
  const id = useId(), owner = game.playerCompanyId, slot = SLOT_DEFINITIONS[slotId];
  const scope = scopeId ? { scopeId } : {};
  const assignment = game.slices.fleet.assignments[slotAssignmentId(owner, slotId, scopeId)];
  const missingScope = slot.scope !== 'company' && !scopeId;
  const savedReport = assignment && game.slices.models.reports[assignment.reportId];
  const receipt = assignment && game.slices.fleet.receipts[assignment.id];
  const model = assignment && game.slices.models.versions[assignment.modelId];
  const placement = receipt?.computePlacement;
  const pool = placement && getComputePools(game, owner).find(row => row.id === placement.poolId);
  const siteName = pool?.location === 'colocation' ? 'Colocation' : pool?.location ? game.slices.compute.facilities[pool.location]?.name : undefined;
  const assignedModelId = assignment?.modelId;
  const candidates = useMemo(() => getSlotCandidates(game, slotId).filter(choice =>
    choice.model.id === assignedModelId || modelAvailableForNewWork(game, owner, choice.model.id)), [game, slotId, owner, assignedModelId]);
  const [draft, setDraft] = useState<{ modelId: string; scaleCU: number; oversightBps: SlotOversightBps }>();
  const current = draft ?? { modelId: candidateId ?? assignment?.modelId ?? '', scaleCU: assignment?.scaleCU ?? slot.scale.defaultCU, oversightBps: assignment?.oversightBps ?? 5000 };
  const selected = candidates.find(choice => choice.model.id === current.modelId);
  const reportId = current.modelId === assignment?.modelId ? assignment.reportId : selected?.report?.id;
  const lock = missingScope ? 'Choose an owned fabrication line for this slot.' : slotUnlockReason(game, owner, slotId);
  const fit = current.modelId && reportId ? slotForecast(game, owner, slotId, current.modelId, reportId, current.scaleCU, current.oversightBps) : null;
  const report = reportId ? game.slices.models.reports[reportId] : undefined;
  const reportRows = Object.values(game.slices.models.reports).filter(item => item.companyId === owner && item.modelId === current.modelId && item.heldOut === true && item.week <= game.week);
  const dimensions = selected ? slotDimensions(game, selected.model) : null;
  const previous = assignment?.previous && game.slices.models.versions[assignment.previous.modelId];
  const previousFit = previous ? slotFitBps(slot, slotDimensions(game, previous)) : null;
  const delta = previousFit === null || !receipt ? null : receipt.fitBps - previousFit;
  const values = (Object.entries(slot.weights) as [SlotDimension, number][]).sort((a, b) => b[1] - a[1]);
  const status = assignment ? assignment.status === 'paused' ? 'Paused' : 'Active' : lock ? 'Research needed' : 'Empty slot';
  const payload: CommandPayload | null = missingScope ? null : current.modelId === assignment?.modelId ? { kind: 'configure_model_slot', slotId, ...scope, scaleCU: current.scaleCU, oversightBps: current.oversightBps }
    : selected && reportId && !selected.reason ? { kind: 'assign_model_slot', slotId, ...scope, modelId: current.modelId, reportId, scaleCU: current.scaleCU, oversightBps: current.oversightBps } : null;
  const action = current.modelId === assignment?.modelId ? 'Save slot settings' : assignment ? 'Replace model' : 'Assign model';
  const savedPlanning = receipt?.planningBps ?? (model ? slotDimensions(game, model).planning : 0);
  const waitingLogs = game.slices.data.operationalLogs?.[owner]?.[slot.logs.domain]?.units ?? 0;
  const governed = selected?.model ?? model;
  const governance = game.slices.world?.unlockedWeek != null && governed ? effectiveGovernance(game, governed.id) : null;
  const corruption = governed ? getModelContainmentRisk(game, governed.id) : null;
  const weeksToRogue = corruption && corruption.forecastGainBps > 0 && corruption.corruptionBps < CORRUPTION_RULES.rogueBps
    ? Math.ceil((CORRUPTION_RULES.rogueBps - corruption.corruptionBps) / corruption.forecastGainBps) : null;

  return <section className="fleet-slot-card" aria-labelledby={id + '-title'}>
    <header className="fleet-slot-title"><h3 id={id + '-title'}>{slot.name}</h3><span className="studio-tag">{status}</span></header>
    <p className="small-note">{slot.description}</p>
    {!assignment && <><p className="small-note">This job produces no extra work until a model is assigned.</p>
      <SlotRequirementChecklist slotName={slot.name} items={getSlotRequirementChecklist(game, slotId, candidates.map(choice => choice.model.id))} /></>}
    {model && <p className="small-note">Assigned <strong>{model.name}</strong>{savedReport && <> · <a href={'#models/report/' + encodeURIComponent(savedReport.id)}>Tested Week {savedReport.week}</a></>}{delta !== null && delta !== 0 && ` · Fit ${delta > 0 ? '+' : '−'}${slotScore(Math.abs(delta))} points`}</p>}
    {receipt && receipt.modelId === assignment?.modelId && <>
      <Metrics><Metric label="Last output">{slotOutput(receipt.outputUnits, slotId)} of {slotOutput(receipt.demandUnits, slotId)}</Metric>
        <Metric label={siteName ? 'Running cost on ' + siteName : 'Running cost'}>{formatUnits(receipt.physicalCUw)} serving CUw · {formatUnits(receipt.memoryMU)} MU · {formatWorkPoints(receipt.oversightStaff)} {WORK_POINT_LABELS[slot.oversightRole]} points
          {placement && <span className="table-subline">Hardware fit {slotScore(placement.fitBps)}%{pool && ' · ' + pool.name}</span>}</Metric>
        <Metric label={slot.riskOutcome === 'incident' ? 'Expected incidents / year' : 'Expected faults / year'}>{annualRisk(receipt.riskMicro)}</Metric>
        <Metric label="Logs collected">{receipt.logUnits.toLocaleString('en-US')} units · {slotScore(receipt.logQualityBps)} quality · {waitingLogs.toLocaleString('en-US')} waiting</Metric></Metrics>
      {receipt.bottleneck && <p className="bottleneck">{receipt.bottleneck}</p>}
      {receipt.effects.filter(effect => effect.kind === 'support-coverage' || effect.kind === 'monitor-coverage').map(effect => <p className="small-note" key={effect.productId}>
        {game.slices.products.offers[effect.productId]?.name ?? 'Product'} · {effect.kind === 'support-coverage' ? `${slotScore(effect.reliefBps)}% less ordinary churn` : `${slotScore(effect.coverageBps)}% monitored · ${slotScore(effect.reductionBps)}% lower expected incident rate`}
      </p>)}
    </>}
    <div className="fleet-slot-choices">
      <label className="line-control" htmlFor={id + '-candidate'}>Model version<select id={id + '-candidate'} value={current.modelId} disabled={!canAct} onChange={event => setDraft({ ...current, modelId: event.target.value })}>
        <option value="">Choose an evaluated model</option>{current.modelId && !selected && <option value={current.modelId} disabled>Selected model unavailable</option>}
        {candidates.map(choice => <option key={choice.model.id} value={choice.model.id} disabled={!!choice.reason}>{choice.model.name} · {choice.reason ? humanizeDesignRequirement(choice.reason) : `fit ${slotScore(choice.fitBps)}`}</option>)}
      </select></label>
      <label className="line-control" htmlFor={id + '-scale'}>Serving compute limit (CU)<select id={id + '-scale'} value={current.scaleCU} disabled={!canAct} onChange={event => setDraft({ ...current, scaleCU: Number(event.target.value) })}>
        {Array.from({ length: 1 + (slot.scale.maxCU - slot.scale.minCU) / slot.scale.stepCU }, (_, index) => slot.scale.minCU + index * slot.scale.stepCU).map(value => <option key={value} value={value}>{formatUnits(value)}</option>)}
      </select></label>
      <label className="line-control" htmlFor={id + '-oversight'}>Human oversight<select id={id + '-oversight'} value={current.oversightBps} disabled={!canAct} onChange={event => setDraft({ ...current, oversightBps: Number(event.target.value) as SlotOversightBps })}>
        {REVIEW_RULES.oversightChoicesBps.map(value => <option key={value} value={value}>{slotScore(value)}%</option>)}
      </select></label>
    </div>
    {lock && <p className="small-note">{humanizeDesignRequirement(lock)}</p>}
    {selected?.reason && <p className="small-note">{humanizeDesignRequirement(selected.reason)}</p>}
    {corruption && governed && <div className="fleet-governance-summary"><strong>Governance{corruption.protected && ' · Protected'}</strong><p>
      {governance && `Effective alignment ${slotScore(governance.alignment)}% · Corrigibility ${slotScore(governance.corrigibility)}% · Autonomy ${slotScore(governance.autonomy)}% · `}
      <a href={'#world-containment/model/' + encodeURIComponent(governed.id)}>{slotScore(corruption.corruptionBps)}% corruption</a>
      {' · '}+{slotScore(corruption.forecastGainBps)} points next week{weeksToRogue !== null && ` · Rogue threshold in ${weeksToRogue} weeks at this rate`}
    </p></div>}
    {fit && <><Metrics><Metric label="Projected fit">{slotScore(fit.fitBps)} / 100</Metric><Metric label="Projected output">{slotOutput(fit.outputUnits, slotId)}</Metric>
      <Metric label="Resources requested">{formatUnits(fit.needCUw)} serving CUw · {formatUnits(fit.memoryMU)} MU</Metric>
      <Metric label="Review needed">{formatWorkPoints(fit.oversightStaff)} {WORK_POINT_LABELS[slot.oversightRole]} points</Metric>
      <Metric label={slot.riskOutcome === 'incident' ? 'Projected incidents / year' : 'Projected faults / year'}>{annualRisk(fit.riskMicro)}</Metric></Metrics>
      {report && <p className="small-note">Evidence <a href={'#models/report/' + encodeURIComponent(report.id)}>{EVALUATION_SUITES.find(suite => suite.id === report.suiteId)?.name ?? 'Capability test'} · Week {report.week}</a></p>}</>}
    {dimensions && <ScoreBars label={`${slot.name} fit dimensions`} rows={values.map(([dimension, weight]) => {
      const rule = DIMENSION_RULES[dimension], suite = rule.evidenceSuite;
      const proven = !suite || reportRows.some(item => suite === 'capability' ? isCapabilitySuite(item.suiteId) : item.suiteId === suite);
      return { id: dimension, label: rule.label, note: `${weight}% weight`, title: rule.label + ' · ' + slotScore(dimensions[dimension]), valueBps: dimensions[dimension],
        values: proven ? <strong>{slotScore(dimensions[dimension])}</strong> : <a href="#models">Unproven · run {EVALUATION_SUITES.find(item => item.id === suite)?.name ?? 'a capability test'}</a> };
    })} />}
    <ActionControl game={game} payload={payload} label={action} canAct={canAct} onQueue={onQueue} taskAction={primary ? 'fill-slot' : undefined}
      emptyReason={humanizeDesignRequirement(selected?.reason ?? lock ?? 'Choose a model with held-out evidence.')} />
    <div className="fleet-slot-links"><a className="studio-link-button" href={'#model-corpus-compare/slot/' + slotId}>Compare candidates</a><a className="studio-link-button" href={'#lab-projects/slot/' + slotId}>Train a specialist</a></div>
    {slotId === 'fabs.automation' && !withoutFabTest && <FabQualificationTest game={game} canAct={canAct} onQueue={onQueue} />}
    {assignment && <div className="fleet-slot-secondary"><ActionControl game={game} payload={{ kind: 'set_slot_paused', slotId, ...scope, paused: assignment.status !== 'paused' }}
      label={assignment.status === 'paused' ? 'Resume slot' : 'Pause slot'} canAct={canAct} onQueue={onQueue} compact />
      {assignment.previous && assignment.previous.untilWeek >= game.week && <ActionControl game={game} payload={{ kind: 'assign_model_slot', slotId, ...scope, modelId: assignment.previous.modelId,
        reportId: assignment.previous.reportId, scaleCU: assignment.scaleCU, oversightBps: assignment.oversightBps }} label="Roll back slot model" canAct={canAct} onQueue={onQueue} compact />}
      <ActionControl game={game} payload={{ kind: 'clear_model_slot', slotId, ...scope }} label="Remove model from slot" canAct={canAct} onQueue={onQueue} compact />
    </div>}
    {assignment && slot.automates.map(automationId => <SlotAutomationControl key={automationId} game={game} canAct={canAct} onQueue={onQueue} assignment={assignment} automationId={automationId} planning={savedPlanning} />)}
  </section>;
}
