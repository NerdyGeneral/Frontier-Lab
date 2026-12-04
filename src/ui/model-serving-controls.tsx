'use client';

import { RESTORE_RULES } from '../content/governance/containment';
import type { GameState } from '../contracts/types';
import { formatMoney, formatUnits } from '../core/math';
import { researchKnownAt } from '../modules/era-technology-effects';
import { governanceAudit } from '../modules/governance-profile';
import { getModelServingCost } from '../modules/model-serving-costs';
import { getModelContainmentRisk } from '../modules/world-containment';
import { restorationFeeCents } from '../modules/world-containment-math';
import { getIntegrityExposureView } from '../modules/world-exposure';
import { containmentSnapshotKey, manualModelOffline, modelCorruptionBps, modelRestorationUntilWeek } from '../modules/world-model-availability';
import { ActionControl, Metric, Metrics } from './components';
import { getUiCommandPreview } from './command-preview';
import type { PanelProps } from './panels';
import { researchPercent } from './research-era-view';
import { modelExposureSourceLink } from './world-model-exposures';

export function ModelPowerControl({ game, modelId, canAct, onQueue, taskAction }: Pick<PanelProps, 'game' | 'canAct' | 'onQueue'> & {
  modelId: string; taskAction?: string;
}) {
  const offline = manualModelOffline(game, modelId);
  return <ActionControl game={game} canAct={canAct} onQueue={onQueue} taskAction={taskAction}
    payload={{ kind: 'set_model_offline', modelId, offline: !offline }} label={offline ? 'Bring model online' : 'Take model offline'} />;
}

export function ModelIntegrityControl({ game, modelId, canAct, onQueue, taskAction, showCorruption = true }: Pick<PanelProps, 'game' | 'canAct' | 'onQueue'> & {
  modelId: string; taskAction?: string; showCorruption?: boolean;
}) {
  const model = game.slices.models.versions[modelId];
  if (game.slices.world.unlockedWeek === null || model?.companyId !== game.playerCompanyId) return null;
  const corruption = modelCorruptionBps(game, modelId);
  const offline = manualModelOffline(game, modelId);
  const risk = getModelContainmentRisk(game, modelId, offline);
  const driver = risk?.driver;
  const driverLink = driver ? modelExposureSourceLink(game, driver.source) : null;
  const ends = modelRestorationUntilWeek(game, modelId);
  const key = containmentSnapshotKey(model);
  const scheduled = game.queuedCommands.find(command => {
    if (command.companyId !== model.companyId || command.payload.kind !== 'restore_model_integrity') return false;
    const queuedModel = game.slices.models.versions[command.payload.modelId];
    return !!queuedModel && containmentSnapshotKey(queuedModel) === key;
  });
  const payload = { kind: 'restore_model_integrity', modelId } as const;
  const preview = corruption > 0 && ends === null && !scheduled ? getUiCommandPreview(game, payload) : null;
  const coverageLink = '#world-containment/model/' + encodeURIComponent(modelId) + '/assignments';
  let nextStep = null;
  if (preview?.reason?.code === 'ARREARS') {
    nextStep = <p className="small-note">Clear the unpaid bills before scheduling a repair. <a href="#business/loans">Open cash recovery</a></p>;
  } else if (preview?.reason?.code === 'INSUFFICIENT_FUNDS') {
    nextStep = <p className="small-note">Free enough uncommitted cash to pay the repair fee. <a href="#business/loans">Review financing</a></p>;
  } else if (preview?.reason?.code === 'ALREADY_ACTIVE') {
    nextStep = <p className="small-note"><a href="#studio-project-board">Review the work queue</a></p>;
  } else if (preview?.reason?.code === 'NOT_READY') {
    if (!researchKnownAt(game, model.companyId, RESTORE_RULES.researchId)) {
      nextStep = <p className="small-note"><a href={'#technology/' + RESTORE_RULES.researchId}>Open Autonomy containment research</a></p>;
    } else {
      const exposure = getIntegrityExposureView(game, modelId);
      if (exposure.live.length || exposure.pending.length) {
        nextStep = <p className="small-note"><a href={coverageLink}>Review exposure assignments</a></p>;
      } else if (!governanceAudit(game, modelId)) {
        nextStep = <p className="small-note"><a href={'#models/audit/' + encodeURIComponent(modelId)}>Open Character evaluation</a></p>;
      }
    }
  }
  const quotedFee = preview?.accepted || preview?.reason?.code === 'INSUFFICIENT_FUNDS' ? preview.upfrontCostCents : restorationFeeCents(corruption);
  const repairFee = scheduled?.reservedCents ?? game.slices.world.containment.restoring[key]?.feePaidCents ?? quotedFee;
  return <section className="model-integrity-controls" aria-label="Integrity repair">
    <h4>Integrity repair</h4>
    {(showCorruption || corruption > 0) && <Metrics>
      {showCorruption && <Metric label="Current corruption">{researchPercent(corruption)}</Metric>}
      {corruption > 0 && <><Metric label="Repair fee">{formatMoney(repairFee)}</Metric><Metric label="Repair time">{RESTORE_RULES.offlineWeeks} weeks offline</Metric></>}
    </Metrics>}
    {ends !== null ? <p className="small-note" role="status">Repair in progress. Integrity is restored in Week {ends}.</p>
      : scheduled ? <p className="small-note" role="status">Repair scheduled for Week {scheduled.issuedForWeek}. Integrity is restored in Week {scheduled.issuedForWeek + RESTORE_RULES.offlineWeeks}.</p>
      : <ActionControl game={game} canAct={canAct} onQueue={onQueue} taskAction={taskAction} payload={corruption > 0 ? payload : null}
        label="Repair model integrity" emptyReason="This model’s integrity is clean." />}
    {nextStep}
    {driver && driverLink && <p className="small-note">{risk.afterReturn ? 'If brought online' : 'With current assignments'}, forecast corruption rises by {(risk.forecastGainBps / 100).toLocaleString('en-US', { maximumFractionDigits: 2 })} percentage points per week. Largest source <a href={driverLink.href}>{driverLink.label}</a>{driver.source.kind === 'slot' && ' at ' + researchPercent(driver.oversightBps) + ' oversight'}.</p>}
    {offline && <p className="small-note">{ends !== null || scheduled ? 'After repair, bringing this version online' : 'Bringing this version online'} can resume its retained assignments and expose it to drift again.
      {!nextStep && <> <a href={coverageLink}>Review exposure assignments</a></>}</p>}
  </section>;
}

export function ModelServingCostDetails({ game, modelId }: { game: GameState; modelId: string }) {
  const cost = getModelServingCost(game, modelId);
  return <section className="model-serving-costs" aria-label="Model serving cost">
    <h3>Serving cost</h3>
    {cost ? <>
      <Metrics>
        <Metric label={'Attributed total · Week ' + cost.week}>{formatMoney(cost.totalCents)}</Metric>
        <Metric label="Serving compute">{formatUnits(cost.physicalCUw)} CUw</Metric>
        <Metric label="Cloud allocation used">{formatMoney(cost.cloudCents)}</Metric>
        <Metric label="Owned compute work">{formatMoney(cost.ownedWorkCents)}</Metric>
        <Metric label="Electricity for serving">{formatMoney(cost.electricityCents)}</Metric>
      </Metrics>
      <p className="small-note">These are the charges attributed to this version’s serving work. Company-wide expenses are listed in the ledger.</p>
      {cost.workloads.length > 0 && <details>
        <summary>Serving workloads</summary>
        <ul className="model-serving-cost-lines">{cost.workloads.map(row => <li key={`${row.kind}:${row.sourceId}`}>
          <span>{row.label}</span><span>{formatUnits(row.physicalCUw)} CUw · {formatMoney(row.totalCents)}</span>
        </li>)}</ul>
      </details>}
      {cost.sharedWorkloads.length > 0 && <details>
        <summary>Shared serving charges · {formatMoney(cost.sharedWorkloads.reduce((total, row) => total + row.totalCents, 0))}</summary>
        <p className="small-note">Each shared run has one measured charge for all its models.</p>
        <ul className="model-serving-cost-lines">{cost.sharedWorkloads.map(row => <li key={`${row.kind}:${row.sourceId}`}>
          <span>{row.label}</span><span>{formatMoney(row.totalCents)} across {row.modelIds.length} models</span>
        </li>)}</ul>
      </details>}
    </> : <p className="small-note">Advance one week to record this model’s serving cost.</p>}
  </section>;
}
