import { SLOT_DEFINITIONS } from '../content/slots';
import { BUSINESS_BY_ID } from '../content/wave3-commerce';
import { ASSURANCE_BY_ID } from '../content/wave13-assurance';
import { isRetiredSlot } from '../contracts/fleet';
import type { CommandPayload, EvaluationSuiteId, GameState, ModelVersion } from '../contracts/types';
import { operationsSuspended } from '../core/cash-crisis';
import { assuranceQualificationMatches, currentAssuranceQualification } from '../modules/assured-api';
import { activeRoutingInstallation, resolveProductRouting } from '../modules/calibrated-routing';
import { productRuntimeActive } from '../modules/product-runtime-availability';
import { manualModelOffline, modelUnavailableReason } from '../modules/world-model-availability';
import { Metric, Metrics } from './components';

type EvaluationReport = GameState['slices']['models']['reports'][string];
const suiteOf = (suiteId?: EvaluationSuiteId): EvaluationSuiteId => suiteId ?? 'basic-conversation-1';

function includesEvaluation(payload: CommandPayload, modelId: string, suiteId: EvaluationSuiteId): boolean {
  const matches = (item: { modelId: string; suiteId?: EvaluationSuiteId }) => item.modelId === modelId && suiteOf(item.suiteId) === suiteId;
  if (payload.kind === 'evaluate_model') return matches(payload);
  if (payload.kind === 'queue_model_evaluations') return payload.evaluations.some(matches);
  return payload.kind === 'apply_studio_plan' && payload.commands.some(command => includesEvaluation(command, modelId, suiteId));
}

function evaluationStatus(game: GameState, model: ModelVersion, suiteId: EvaluationSuiteId, report: EvaluationReport | undefined) {
  if (report) return `${report.scenarioStart ? 'Tutorial report' : 'Report ready'} · Week ${report.week}`;
  const run = Object.values(game.slices.models.evaluationRuns).find(item => item.companyId === model.companyId && item.modelId === model.id
    && suiteOf(item.suiteId) === suiteId && (item.status === 'running' || item.status === 'paused'));
  if (run) return run.status === 'paused' ? 'Evaluation paused'
    : run.lastBottleneck && !run.lastProgress ? `Evaluation waiting. ${run.lastBottleneck}` : 'Evaluation in progress';
  const command = game.queuedCommands.find(item => item.companyId === model.companyId && includesEvaluation(item.payload, model.id, suiteId));
  return command ? `Evaluation queued for Week ${command.issuedForWeek}` : 'No report for this suite';
}

function liveAssignments(game: GameState, model: ModelVersion): string[] {
  const { products, fleet, agents } = game.slices, owner = model.companyId;
  const offline = manualModelOffline(game, model.id), suspended = operationsSuspended(game, owner);
  const uses: string[] = [];
  for (const offer of Object.values(products.offers)) {
    if (offer.companyId !== owner || offer.retiredWeek !== undefined || suspended || !productRuntimeActive(game, offer)) continue;
    if (products.deployments[offer.deploymentId]?.modelId === model.id) uses.push(offer.name);
    else if (activeRoutingInstallation(game, offer)?.secondaryModelId === model.id && resolveProductRouting(game, offer).secondaryShareBps > 0)
      uses.push(offer.name + ' · secondary route');
  }
  for (const contract of Object.values(products.commercialContracts)) {
    if (contract.companyId !== owner || contract.status !== 'active' || contract.modelId !== model.id) continue;
    const name = BUSINESS_BY_ID[contract.customerId]?.name ?? 'Commercial contract';
    if (contract.contractKind === 'customer-hosted') uses.push(name + ' · customer-operated copy');
    else if (!offline && !suspended) uses.push(name + ' · private hosting');
  }
  if (!offline && !suspended) {
    for (const contract of Object.values(products.assuranceContracts ?? {})) {
      const offer = products.offers[contract.productId];
      if (contract.companyId !== owner || contract.status !== 'active' || !offer || !productRuntimeActive(game, offer)) continue;
      const binding = currentAssuranceQualification(contract).binding;
      if ((binding.primary.modelId === model.id || binding.secondary?.modelId === model.id) && assuranceQualificationMatches(game, contract))
        uses.push(ASSURANCE_BY_ID[contract.buyerId].name + ' · Assured API');
    }
    for (const job of Object.values(agents.jobs)) {
      if (job.companyId === owner && job.model.id === model.id && (job.status === 'running' || job.status === 'awaiting-approval'))
        uses.push(job.terms.name);
    }
    for (const canary of Object.values(products.canaryReleases ?? {})) {
      const offer = products.offers[canary.productId];
      if (canary.companyId === owner && canary.candidateModelId === model.id && canary.status === 'collecting'
        && !manualModelOffline(game, canary.sourceModelId) && offer && productRuntimeActive(game, offer))
        uses.push(offer.name + ' · canary candidate');
    }
    if (!modelUnavailableReason(game, model.id)) {
      for (const slot of Object.values(fleet.assignments)) {
        if (slot.companyId === owner && slot.modelId === model.id && slot.status === 'active' && !isRetiredSlot(slot.slotId))
          uses.push(SLOT_DEFINITIONS[slot.slotId]?.name ?? 'Fleet slot');
      }
    }
  }
  return uses;
}

export function ModelWorkStatus({ game, model, suiteId, suiteName, report, viewingEvaluation }: {
  game: GameState; model: ModelVersion; suiteId: EvaluationSuiteId; suiteName: string; report?: EvaluationReport; viewingEvaluation: boolean;
}) {
  const assignments = liveAssignments(game, model);
  return <section className="models-profile-record model-work-status" aria-label="Evaluation and live assignments">
    <Metrics>
      <Metric label="Evaluation">{suiteName} · {evaluationStatus(game, model, suiteId, report)}
        {report && !viewingEvaluation && <> <a href={'#models/report/' + encodeURIComponent(report.id)}>Open report</a></>}
      </Metric>
      <Metric label="Live assignments">{assignments.length === 0 ? 'None' : assignments.length}</Metric>
    </Metrics>
    {assignments.length > 0 && <p className="small-note">
      {assignments.slice(0, 3).join(' · ')}{assignments.length > 3 ? ` · ${assignments.length - 3} more. ` : '. '}
      <a href={'#fleet/model/' + encodeURIComponent(model.id)}>Inspect this model in Fleet</a>
    </p>}
  </section>;
}
