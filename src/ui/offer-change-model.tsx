'use client';

import { useMemo, useState, type ReactElement } from 'react';
import { CircleCheck, CircleX, LoaderCircle } from 'lucide-react';
import type { GameState, ProductOffer } from '../contracts/types';
import { serviceFit } from '../modules/service-fit';
import { CONTENT } from '../content/catalog';
import { SAFE_ROLLOUT_RULES } from '../content/safe-rollout';
import { SEGMENT_BY_ID } from '../content/wave2-market';
import { formatMoney, formatUnits } from '../core/math';
import { activeSafeRollout, getSafeRolloutStatus, liveTestSkipReason, type SafeRolloutStatus } from '../core/safe-rollout';
import { getModelReleaseGates, getModelTable, type ScorecardUnit } from '../modules/model-scorecard';
import { previewModelReplacement, type ReplacementPath } from '../modules/offer-insights';
import { getPreparedReleaseView } from '../modules/prepared-releases';
import { OfferComparison } from './offer-comparison';
import { ActionControl, nameResearchIds } from './components';
import { useFitRows } from './fit-rows';
import { WorkspacePager } from './workspace-views';
import type { PanelProps } from './panels';

/** A scorecard number in plain units. */
export function formatScore(unit: ScorecardUnit, key: string, value: number | null): string {
  if (value === null) return 'Not measured';
  if (unit === 'cuw') return formatUnits(value) + ' CUw';
  if (unit === 'mu') return formatUnits(value) + ' MU';
  if (unit === 'ratio-bps') return (value / 10000).toFixed(2) + '×';
  return key.startsWith('behaviour:') ? (value / 100).toFixed(1) + '%' : (value / 100).toLocaleString('en-US', { maximumFractionDigits: 1 });
}

const KIND_SKILL: Record<string, string> = { 'basic-chat': 'skill:conversation', 'developer-api': 'skill:coding', 'business-docs': 'skill:documents' };
const segmentName = (id: string) => SEGMENT_BY_ID[id as keyof typeof SEGMENT_BY_ID]?.name.replace(' consumers', '') ?? id;
/** One model's row in the replacement list on a desktop window. */
const MODEL_ROW_PX = 34;
const ROLLOUT_STEPS = [{ id: 'rehearsal', label: 'Rehearsal' }, { id: 'live-test', label: 'Live test' }, { id: 'switch', label: 'Switch' }] as const;

/** Rehearsal → live test → switch, as the rollout stands. */
export function SafeRolloutProgress({ game, canAct, onQueue, status }: Pick<PanelProps, 'game' | 'canAct' | 'onQueue'> & { status: SafeRolloutStatus }) {
  const candidate = game.slices.models.versions[status.candidateModelId]?.name ?? 'the new model';
  const current = game.slices.models.versions[status.sourceModelId]?.name ?? 'the current model';
  const reached = status.stage === 'rehearsal' ? 0 : status.stage === 'preparing' || status.stage === 'live-test' ? 1 : 2;
  const finished = status.stage === 'switched', stopped = status.stage === 'stopped';
  const rehearsal = game.slices.products.releaseRehearsals?.[status.rehearsalId];
  const stopPayload = status.canary && (status.canary.status === 'scheduled' || status.canary.status === 'collecting') ? { kind: 'stop_release_canary' as const, canaryId: status.canary.id }
    : status.release && (status.release.status === 'preparing' || status.release.status === 'ready') ? { kind: 'discard_prepared_release' as const, releaseId: status.release.id } : null;
  return <section className="offer-rollout" aria-label="Safe rollout" data-rollout-stage={status.stage}>
    <h5>{finished ? 'Safe rollout complete' : stopped ? 'Safe rollout stopped' : 'Safe rollout in progress'}: {current} to {candidate}</h5>
    <ol className="offer-rollout-steps">{ROLLOUT_STEPS.map((step, index) => {
      const skipped = step.id === 'live-test' && !status.liveTest;
      const state = finished || index < reached ? 'done' : index === reached ? (stopped ? 'failed' : 'current') : 'waiting';
      return <li key={step.id} data-step-state={skipped ? 'skipped' : state} aria-current={state === 'current' ? 'step' : undefined}>
        {state === 'done' ? <CircleCheck size={15} aria-hidden="true" /> : state === 'failed' ? <CircleX size={15} aria-hidden="true" /> : state === 'current' ? <LoaderCircle size={15} aria-hidden="true" /> : <span className="offer-step-dot" aria-hidden="true" />}
        <span>{step.label}{skipped ? ' · skipped' : ''}</span></li>;
    })}</ol>
    <p className={stopped ? 'bottleneck' : 'small-note'} role="status">{status.note}</p>
    {!status.automatic && !finished && !stopped && <p className="small-note">Automatic steps are off for this rollout. Finish or discard it below.</p>}
    {!finished && !stopped && <div className="offer-inline-actions">
      {rehearsal?.status === 'running' && <ActionControl game={game} payload={{ kind: 'set_release_rehearsal_paused', rehearsalId: rehearsal.id, paused: !rehearsal.paused }} label={rehearsal.paused ? 'Resume rehearsal' : 'Pause rehearsal'} canAct={canAct} onQueue={onQueue} compact />}
      {stopPayload && <ActionControl game={game} payload={stopPayload} label={stopPayload.kind === 'stop_release_canary' ? 'Stop the live test' : 'Stop this rollout'} canAct={canAct} onQueue={onQueue} compact />}
    </div>}
  </section>;
}

/** Release work that is not a running safe rollout: an older hand-run release, or returning to
 * the previous model after a switch. Each control is the release command it names. */
export function ReleaseWork({ game, canAct, onQueue, offer }: Pick<PanelProps, 'game' | 'canAct' | 'onQueue'> & { offer: ProductOffer }) {
  const view = getPreparedReleaseView(game, offer.id, CONTENT);
  const name = (id: string) => game.slices.models.versions[id]?.name ?? 'the model';
  const rows: ReactElement[] = [];
  const pending = view.current, work = view.work;
  const auto = pending ? game.slices.products.releaseRehearsals?.[pending.rehearsalId]?.autoAdvance : false;
  if (pending && work && !auto) {
    const rollback = work !== pending, target = rollback ? pending.sourceModelId : pending.candidateModelId;
    const canary = Object.values(game.slices.products.canaryReleases ?? {}).find(item => item.releaseId === pending.id);
    const open = canary && (canary.status === 'scheduled' || canary.status === 'collecting');
    rows.push(<div key="pending" className="offer-release-row">
      <p><strong>{rollback ? 'Returning to ' : 'Switching to '}{name(target)}</strong> · {work.status === 'scheduled' ? `switches in week ${work.cutoverWeek}` : work.status === 'ready' ? (open ? 'live test running' : 'ready to switch') : work.paused ? 'preparation paused' : 'preparing'}</p>
      {work.lastBottleneck && <p className="small-note">{work.lastBottleneck}</p>}
      {canary && <p className="small-note">Live test: {canary.lastMessage}</p>}
      <div className="offer-inline-actions">
        {work.status === 'ready' && !open && <ActionControl game={game} payload={{ kind: 'promote_prepared_release', releaseId: pending.id }} label={rollback ? 'Switch back now' : 'Switch now'} canAct={canAct} onQueue={onQueue} compact />}
        {open && <ActionControl game={game} payload={{ kind: 'stop_release_canary', canaryId: canary.id }} label="Stop the live test" canAct={canAct} onQueue={onQueue} compact />}
        {work.status === 'preparing' && <ActionControl game={game} payload={{ kind: 'set_prepared_release_paused', releaseId: pending.id, paused: !work.paused }} label={work.paused ? 'Resume preparation' : 'Pause preparation'} canAct={canAct} onQueue={onQueue} compact />}
        {(work.status === 'preparing' || work.status === 'ready') && !open && <ActionControl game={game} payload={{ kind: 'discard_prepared_release', releaseId: pending.id }} label="Discard" canAct={canAct} onQueue={onQueue} compact />}
      </div>
    </div>);
  }
  if (!pending && view.retained) rows.push(<div key="rollback" className="offer-release-row">
    <p><strong>{name(view.retained.sourceModelId)}</strong> can be restored until week {view.retained.rollbackExpiresWeek}.</p>
    <ActionControl game={game} payload={{ kind: 'start_release_rollback', releaseId: view.retained.id }} label={'Prepare return to ' + name(view.retained.sourceModelId)} canAct={canAct} onQueue={onQueue} compact />
  </div>);
  return rows.length ? <section className="offer-release-work" aria-label="Release work">{rows}</section> : null;
}

/** The one place an offer's model is changed: pick a replacement from a scored list, compare it
 * with the current model, then swap now or roll out safely. */
export function ChangeModel({ game, canAct, onQueue, offer, candidateId, onCandidate, belowPx = 0 }: Pick<PanelProps, 'game' | 'canAct' | 'onQueue'> & {
  offer: ProductOffer; candidateId: string | null; onCandidate: (id: string | null) => void;
  /** The height of what the page shows under this list, so one page of models ends above it. */
  belowPx?: number;
}) {
  const [showAll, setShowAll] = useState(false);
  const [page, setPage] = useState(0);
  // On a desktop window the list shows as many models as fit and pages the rest; elsewhere it lists them all.
  const [listRef, size] = useFitRows<HTMLDivElement>({ rowPx: MODEL_ROW_PX, reservePx: MODEL_ROW_PX + 78 + belowPx, fallback: 1000, min: 3, max: 30 });
  const currentModelId = game.slices.products.deployments[offer.deploymentId]?.modelId;
  const skillKey = KIND_SKILL[offer.kind];
  const rows = useMemo(() => getModelTable(game, CONTENT, { includeCheckpoints: showAll, includeArchived: showAll }).filter(row => row.modelId !== currentModelId)
    .map(row => ({ row, gatesPassed: getModelReleaseGates(game, row.modelId, CONTENT).filter(gate => gate.productKind === offer.kind).every(gate => gate.passed) }))
    .sort((a, b) => Number(b.gatesPassed) - Number(a.gatesPassed) || (b.row.headline[skillKey]?.value ?? 0) - (a.row.headline[skillKey]?.value ?? 0)),
  [game, showAll, currentModelId, skillKey, offer.kind]);
  const preview = candidateId ? previewModelReplacement(game, offer.id, candidateId, CONTENT) : null;
  const rollout = activeSafeRollout(game, offer.id);
  const blocked = rollout ? 'A safe rollout is already under way for this offer.' : null;
  const skill = rows[0]?.row.headline[skillKey] ? skillKey : 'skill:conversation';
  const skillLabel = skill === 'skill:coding' ? 'Coding' : skill === 'skill:documents' ? 'Documents' : 'Conversation';
  // A model chosen elsewhere (a link, a handoff) opens the page that lists it.
  const chosenIndex = candidateId ? rows.findIndex(item => item.row.modelId === candidateId) : -1;
  const follow = candidateId + ':' + size;
  const [followed, setFollowed] = useState('');
  if (follow !== followed) { setFollowed(follow); if (chosenIndex >= 0 && Math.floor(chosenIndex / size) !== page) setPage(Math.floor(chosenIndex / size)); }
  const current = Math.min(page, Math.max(0, Math.ceil(rows.length / size) - 1));
  return <section className="offer-change-model" aria-labelledby={offer.id + '-change-model'} data-offer-part="change-model">
    <div className="offer-change-pick">
    <div className="offer-picker-head">
      <h4 id={offer.id + '-change-model'}>Change model</h4>
      <p className="small-note">Choose a replacement. Models that can serve this offer are listed first.</p>
      <label className="checkbox-control"><input type="checkbox" checked={showAll} onChange={event => { setShowAll(event.target.checked); setPage(0); }} /><span>Show checkpoints and archived models</span></label>
    </div>
    {blocked && <p className="small-note" role="status">{blocked}</p>}
    {rows.length ? <div className="table-scroll" ref={listRef}><table className="compact-table offer-model-picker">
      <caption className="visually-hidden">Replacement models with their scores</caption>
      <thead><tr><th scope="col">Model</th><th scope="col">{skillLabel}</th><th scope="col">Reliability</th><th scope="col">Serving work / 1,000</th><th scope="col">Memory</th><th scope="col">Can serve</th></tr></thead>
      <tbody>{rows.slice(current * size, (current + 1) * size).map(({ row, gatesPassed }) => <tr key={row.modelId} data-selected={row.modelId === candidateId || undefined}>
        <th scope="row"><button type="button" className="offer-row-button" aria-pressed={row.modelId === candidateId} onClick={() => onCandidate(row.modelId === candidateId ? null : row.modelId)}>{row.name}</button>
          {(row.checkpoint || row.archived) && <small>{row.checkpoint ? ' checkpoint' : ' archived'}</small>}</th>
        <td>{formatScore('bps', skill, row.headline[skill]?.value ?? null)}{row.headline[skill]?.source === 'forecast' && <small> forecast</small>}</td>
        <td>{formatScore('bps', 'reliability', row.headline.reliability?.value ?? null)}</td>
        <td>{formatScore('cuw', '', row.headline['cost:serving-per-1000']?.value ?? null)}</td>
        <td>{formatScore('mu', '', row.headline['memory:resident']?.value ?? null)}</td>
        <td>{gatesPassed ? 'Yes' : 'No'}</td>
      </tr>)}</tbody>
    </table></div> : <p className="small-note">No other model is saved. Develop or evaluate a model in Projects.</p>}
    <WorkspacePager label="Replacement models" page={current} count={rows.length} size={size} onChange={setPage} />
    </div>
    {preview && <ReplacementComparison game={game} canAct={canAct && !blocked} onQueue={onQueue} offer={offer} preview={preview} />}
  </section>;
}

function ReplacementComparison({ game, canAct, onQueue, offer, preview }: Pick<PanelProps, 'game' | 'canAct' | 'onQueue'> & {
  offer: ProductOffer; preview: NonNullable<ReturnType<typeof previewModelReplacement>>;
}) {
  const current = game.slices.models.versions[preview.currentModelId], candidate = game.slices.models.versions[preview.candidateModelId];
  const fit=serviceFit(game,offer,preview.candidateModelId);
  const rows = preview.rows.filter(row => row.group !== 'latency' || row.values.some(item => item.value !== null));
  const swap = preview.paths.find(path => path.kind === 'swap')!, rollout = preview.paths.find(path => path.kind === 'rollout')!;
  const rawSkip = liveTestSkipReason(game, offer.companyId, offer.id, preview.candidateModelId), skip = rawSkip ? nameResearchIds(rawSkip) : rawSkip;
  return <div className="offer-comparison" data-offer-comparison={preview.candidateModelId}>
    <div className="table-scroll"><table className="compact-table offer-compare-table">
      <caption>{current?.name} now versus {candidate?.name}</caption>
      <thead><tr><th scope="col">Measure</th><th scope="col">Now · {current?.name}</th><th scope="col">{candidate?.name}</th></tr></thead>
      <tbody>{rows.map(row => {
        const [now, next] = row.values, better = now.value !== null && next.value !== null && next.value !== now.value ? (next.value > now.value) === (row.better === 'higher') : null;
        return <tr key={row.key}><th scope="row">{row.label}</th><td>{formatScore(row.unit, row.key, now.value)}</td>
          <td data-better={better === null ? undefined : String(better)}>{formatScore(row.unit, row.key, next.value)}{better !== null && <span className="visually-hidden">{better ? ' (better)' : ' (worse)'}</span>}</td></tr>;
      })}
      {preview.demand.map(row => <tr key={'demand:' + row.segmentId} className="offer-compare-demand"><th scope="row">Initial interest · {segmentName(row.segmentId)}</th>
        <td>{row.current.eligible ? row.current.expectedTrials : 'Not served'}</td><td>{row.candidate.eligible ? row.candidate.expectedTrials : 'Not served'}</td></tr>)}
      </tbody>
    </table></div>
    {preview.demand.filter(row => row.segmentId === 'professional').map(row =>
      <p className="small-note" key={row.segmentId}><strong>Professional customers · </strong>{row.candidate.eligible
        ? row.current.eligible ? 'Both models qualify.' : 'The replacement opens this segment. Weekly trial places are shared across eligible audiences.'
        : row.candidate.ineligibleReason}</p>)}
    <ul className="offer-gates" aria-label="Release gates">{preview.gates.map(gate => <li key={gate.gate} data-passed={gate.passed}>{gate.passed ? <CircleCheck size={14} aria-hidden="true" /> : <CircleX size={14} aria-hidden="true" />}{gate.label}{gate.reason ? ': ' + gate.reason : ''}</li>)}</ul>
    <div className={fit.fits?'service-fit':'service-fit bottleneck'}>
      <strong>{fit.fits?'Current workload fits':'Capacity warning'} · about {fit.capacity.toLocaleString()} paid accounts</strong>
      <p>At the current request mix, {fit.accounts} accounts and queued trials need {formatUnits(fit.requiredMU)} MU in one pool and {formatUnits(fit.work)} CUw with headroom. The best compatible pool has {formatUnits(fit.memory)} MU available.</p>
      <p>Direct deployment puts about {formatMoney(fit.revenue)} in current weekly sales at risk for each week offline. Run the swap forecast for credits, lost customers and payback.</p>
    </div>
    {swap.permitted && <OfferComparison key={preview.candidateModelId} game={game} canAct={canAct} offer={offer} onQueue={onQueue}
      draft={swap.command} title={'Forecast swapping to ' + candidate.name + ' · includes deployment downtime'} />}
    <div className="offer-paths">
      <PathCard game={game} canAct={canAct} onQueue={onQueue} path={swap} title="Swap now" label={'Swap to ' + (candidate?.name ?? 'this model')}
        detail="Replaces the model next week. Service pauses while it deploys; subscriptions get credits for the gap." />
      <PathCard game={game} canAct={canAct} onQueue={onQueue} path={rollout} title="Safe rollout" label={'Roll out ' + (candidate?.name ?? 'this model') + ' safely'}
        payloadOverride={rollout.command.kind === 'start_release_rehearsal' ? { ...rollout.command, autoAdvance: true } : rollout.command}
        detail={`Runs on its own: a rehearsal on the same reserved cases, ${skip ? 'then (live test skipped: ' + skip.replace(/\.$/, '') + ')' : `then a live test on ${SAFE_ROLLOUT_RULES.liveTestShareBps / 100}% of paid requests (${formatMoney(100_000)} telemetry setup)`}, then the switch. If a step fails it stops, keeps ${current?.name ?? 'the current model'} serving and reports why in Results.`} />
    </div>
  </div>;
}

function PathCard({ game, canAct, onQueue, path, title, label, detail, payloadOverride }: Pick<PanelProps, 'game' | 'canAct' | 'onQueue'> & {
  path: ReplacementPath; title: string; label: string; detail: string; payloadOverride?: ReplacementPath['command'];
}) {
  return <section className="offer-path" data-path={path.kind} data-permitted={path.permitted} aria-label={title}>
    <h5>{title}</h5>
    <p className="small-note">{detail}</p>
    <ActionControl game={game} payload={path.permitted ? payloadOverride ?? path.command : null} label={label} canAct={canAct} onQueue={onQueue} emptyReason={path.reason ?? undefined} />
  </section>;
}

/** The latest safe rollout of an offer, running or finished, for the Model part. */
export function latestSafeRollout(game: GameState, offerId: string): SafeRolloutStatus | null {
  const rehearsal = Object.values(game.slices.products.releaseRehearsals ?? {}).filter(item => item.productId === offerId && item.autoAdvance)
    .sort((a, b) => b.startedWeek - a.startedWeek || b.id.localeCompare(a.id))[0];
  return rehearsal ? getSafeRolloutStatus(game, rehearsal) : null;
}
