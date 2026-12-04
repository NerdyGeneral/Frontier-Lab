import { slotAssignmentId } from '../contracts/fleet';
import type { CommandPayload, GameCommand, GameState, Rejection } from '../contracts/types';
import { preparedReleaseWorkModelId } from './prepared-releases';
import { manualModelOfflineReason } from './world-model-availability';

function productModelId(state: Readonly<GameState>, productId: string | undefined): string | undefined {
  const product = productId ? state.slices.products.offers[productId] : undefined;
  return product && state.slices.products.deployments[product.deploymentId]?.modelId;
}

type TrainingTeacherOptions = Pick<Extract<CommandPayload, { kind: 'start_training' }>, 'teacherModelId' | 'modelDesign'>;

function trainingTeacherIds(training: TrainingTeacherOptions | undefined): readonly (string | undefined)[] {
  if (!training) return [];
  const compressors = training.modelDesign?.curriculum?.stages.filter(stage => stage.kind === 'compress') ?? [];
  return [training.teacherModelId, ...compressors.map(stage => stage.teacherModelId ?? undefined)];
}

/** Only live bindings are affected. Local evaluation and development can still use offline evidence. */
function operationalModelIds(state: Readonly<GameState>, companyId: string, payload: CommandPayload): readonly (string | undefined)[] {
  const { products, agents, fleet, world } = state.slices;
  switch (payload.kind) {
    case 'deploy_product': case 'upgrade_product': case 'sign_business_contract': case 'start_agent_job':
    case 'assign_model_slot': case 'accept_systems_brief': case 'accept_batch_job': case 'accept_private_appliance_order':
    case 'bid_tender': case 'join_consortium':
      return [payload.modelId];
    case 'start_synthetic_generation': return [payload.teacherModelId];
    case 'start_training': return trainingTeacherIds(payload);
    case 'start_development_plan': return trainingTeacherIds(payload.training);
    case 'configure_research_assistant': return payload.enabled ? [payload.modelId] : [];
    case 'set_slot_paused': return payload.paused ? [] : [fleet.assignments[slotAssignmentId(companyId, payload.slotId, payload.scopeId)]?.modelId];
    case 'set_product_paused': return payload.paused ? [] : [productModelId(state, payload.productId)];
    case 'sign_assurance_contract': return [productModelId(state, payload.productId)];
    case 'requalify_assurance_contract': return [productModelId(state, products.assuranceContracts?.[payload.contractId]?.productId)];
    case 'install_product_efficiency': return payload.method === 'routing' ? [productModelId(state, payload.productId), payload.secondaryModelId] : [];
    case 'set_product_efficiency_enabled': return payload.enabled && payload.method === 'routing'
      ? [productModelId(state, payload.productId), products.efficiencyInstalls?.[payload.productId + ':routing']?.secondaryModelId ?? undefined] : [];
    case 'start_prepared_release': return [payload.candidateModelId];
    case 'start_release_rehearsal': return [productModelId(state, payload.productId), payload.candidateModelId];
    case 'set_release_rehearsal_paused': {
      const rehearsal = products.releaseRehearsals?.[payload.rehearsalId];
      return payload.paused ? [] : [rehearsal?.sourceModelId, rehearsal?.candidateModelId];
    }
    case 'start_release_canary': {
      const release = products.preparedReleases?.[payload.releaseId];
      return [release?.sourceModelId, release?.candidateModelId];
    }
    case 'promote_prepared_release': case 'set_prepared_release_paused': {
      if (payload.kind === 'set_prepared_release_paused' && payload.paused) return [];
      const release = products.preparedReleases?.[payload.releaseId];
      return release ? [preparedReleaseWorkModelId(release)] : [];
    }
    case 'start_release_rollback': return [products.preparedReleases?.[payload.releaseId]?.sourceModelId];
    case 'set_tender_programme_paused': return payload.paused ? [] : [world.governance.tenders[payload.tenderId]?.award?.modelId];
    case 'set_batch_job_paused': return payload.paused ? [] : [products.batchJobs?.[payload.jobId]?.model.modelId];
    case 'set_agent_job_paused': return payload.paused ? [] : [agents.jobs[payload.jobId]?.model.id];
    case 'review_agent_job': return payload.decision === 'approve' ? [agents.jobs[payload.jobId]?.model.id] : [];
    case 'recover_agent_job': return [agents.jobs[payload.jobId]?.model.id];
    default: return [];
  }
}

export function modelOperationAdmission(state: Readonly<GameState>, command: GameCommand): Rejection | undefined {
  for (const modelId of operationalModelIds(state, command.companyId, command.payload)) {
    if (!modelId) continue;
    const offline = manualModelOfflineReason(state, modelId);
    if (offline) return { code: 'NOT_READY', message: offline };
    if (state.queuedCommands.some(other => other.payload.kind === 'set_model_offline' && other.payload.offline && other.payload.modelId === modelId)) {
      return { code: 'NOT_READY', message: 'This model is scheduled to go offline. Withdraw that change or choose a different model for live work.' };
    }
  }
}
