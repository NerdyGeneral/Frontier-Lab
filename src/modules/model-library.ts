import { TRAINING_RECIPES } from '../content/wave2-lab';
import type { CommandPayload, CommandQuote, DomainResult, GameCommand, GameState, Rejection } from '../contracts/types';
import { MAX_MODEL_DISPLAY_NAME_LENGTH, MODEL_ARCHIVE_SELECTION_LIMIT, validModelDisplayName } from '../contracts/model-library';
import type { ModelLibraryCommand } from '../contracts/model-library';
import { containmentSnapshotKey, modelIntegrityUnavailableReason } from './world-model-availability';

export const MODEL_LIBRARY_COMMANDS = ['rename_model', 'set_model_archived', 'set_models_archived', 'set_model_offline'] as const;

type Training = Extract<CommandPayload, { kind: 'start_training' }>;
type Archive = Extract<ModelLibraryCommand, { kind: 'set_model_archived' | 'set_models_archived' }>;
const ARCHIVED_MODEL_REASON = 'Restore the archived model or withdraw its scheduled archive before starting new work with it.';
const reject = (code: Rejection['code'], message: string): Rejection => ({ code, message });

function isModelId(value: unknown): value is string {
  return typeof value === 'string' && !!value.trim() && value.length <= 160 && !['__proto__', 'constructor', 'prototype'].includes(value);
}

function archiveTargets(payload: CommandPayload): Archive | null {
  return payload.kind === 'set_model_archived' || payload.kind === 'set_models_archived' ? payload : null;
}

function archiveIds(payload: Archive): string[] {
  return payload.kind === 'set_model_archived' ? [payload.modelId] : Array.isArray(payload.modelIds) ? [...payload.modelIds] : [];
}

function trainingModelIds(options: Training): string[] {
  const design = options.modelDesign;
  const independent = design ? design.mode === 'foundation' : TRAINING_RECIPES.some(recipe => recipe.id === options.recipeId && recipe.kind === 'foundation');
  const teachers = design?.curriculum?.stages;
  return [independent ? null : options.baseModelId, options.teacherModelId, design?.architecture?.transferFromModelId,
    ...(Array.isArray(teachers) ? teachers.map(stage => stage?.teacherModelId) : [])].filter(isModelId);
}

function productModelId(state: Readonly<GameState>, productId: string): string | undefined {
  const product = state.slices.products.offers[productId];
  return product && state.slices.products.deployments[product.deploymentId]?.modelId;
}

/** Exact versions selected for new work. Historical evidence and current deployments can still be read. */
export function modelIdsForNewWork(state: Readonly<GameState>, payload: CommandPayload): string[] {
  switch (payload.kind) {
    case 'set_offer_access': return [payload.tierPolicy?.compactModelId].filter(isModelId);
    case 'start_training': return trainingModelIds(payload);
    case 'start_development_plan': return payload.training ? trainingModelIds(payload.training) : [];
    case 'evaluate_model': case 'deploy_product': case 'upgrade_product': case 'sign_business_contract': case 'start_agent_job':
    case 'start_research_experiment': case 'start_technology_trial': case 'start_sandbox_run': case 'start_chip_prototype':
    case 'assign_model_slot': case 'create_model_variant': case 'edit_model': case 'accept_systems_brief': case 'accept_batch_job':
    case 'accept_private_appliance_order': case 'certify_model': case 'bid_tender': case 'join_consortium':
      return [payload.modelId].filter(isModelId);
    case 'merge_models': return [payload.modelIdA, payload.modelIdB].filter(isModelId);
    case 'start_prepared_release': case 'start_release_rehearsal': return [payload.candidateModelId].filter(isModelId);
    case 'start_synthetic_generation': return [payload.teacherModelId].filter(isModelId);
    case 'install_product_efficiency': return [payload.secondaryModelId].filter(isModelId);
    case 'start_release_canary': return [state.slices.products.preparedReleases?.[payload.releaseId]?.candidateModelId].filter(isModelId);
    case 'sign_assurance_contract': return [productModelId(state, payload.productId)].filter(isModelId);
    case 'start_robot_program': return [state.slices.models.sandboxRuns?.[payload.sandboxRunId]?.modelId].filter(isModelId);
    case 'queue_model_evaluations': return (Array.isArray(payload.evaluations) ? payload.evaluations : []).map(entry => entry?.modelId).filter(isModelId);
    default: return [];
  }
}

export function modelAvailableForNewWork(state: Readonly<GameState>, companyId: string, modelId: string): boolean {
  const model = state.slices.models.versions[modelId];
  return !!model && model.companyId === companyId && model.archived !== true && !state.queuedCommands.some(command => {
    const target = archiveTargets(command.payload);
    return command.companyId === companyId && target?.archived === true && archiveIds(target).includes(modelId);
  });
}

export function archivedModelReason(state: Readonly<GameState>, companyId: string, modelId: string): string | undefined {
  const model = state.slices.models.versions[modelId];
  return model?.companyId === companyId && !modelAvailableForNewWork(state, companyId, modelId) ? ARCHIVED_MODEL_REASON : undefined;
}

export function archivedTrainingModelReason(state: Readonly<GameState>, companyId: string, options: Omit<Training, 'kind'>): string | undefined {
  return trainingModelIds({ kind: 'start_training', ...options }).some(id => archivedModelReason(state, companyId, id)) ? ARCHIVED_MODEL_REASON : undefined;
}

export function isIntermediateModelCheckpoint(state: Readonly<GameState>, modelId: string): boolean {
  const model = state.slices.models.versions[modelId];
  const run = model?.trainingRunId ? state.slices.models.trainingRuns[model.trainingRunId] : undefined;
  return !!run && run.outputModelId !== modelId && (run.checkpointModelId === modelId || !!run.checkpointModelIds?.includes(modelId));
}

function archiveHasReservedWork(state: Readonly<GameState>, companyId: string, ids: ReadonlySet<string>, commands: readonly GameCommand[]): boolean {
  return commands.some(command => command.companyId === companyId && modelIdsForNewWork(state, command.payload).some(id => ids.has(id)));
}

export function archivedModelAdmission(state: Readonly<GameState>, command: GameCommand, pendingDue: readonly GameCommand[] = []): Rejection | undefined {
  const archive = archiveTargets(command.payload);
  if (archive?.archived && pendingDue.length && archiveHasReservedWork(state, command.companyId, new Set(archiveIds(archive)), pendingDue))
    return reject('ALREADY_ACTIVE', 'Finish or withdraw the scheduled work that uses this model before archiving it.');
  if (modelIdsForNewWork(state, command.payload).some(id => archivedModelReason(state, command.companyId, id)))
    return reject('NOT_READY', ARCHIVED_MODEL_REASON);
}

function validateModelPowerCommand(state: Readonly<GameState>, command: GameCommand, payload: Extract<ModelLibraryCommand, { kind: 'set_model_offline' }>): Rejection | undefined {
  if (!isModelId(payload.modelId) || typeof payload.offline !== 'boolean' || Object.keys(payload).sort().join() !== 'kind,modelId,offline') {
    return reject('INVALID_COMMAND', 'Choose a model and whether to take it offline.');
  }
  const model = state.slices.models.versions[payload.modelId];
  if (model?.companyId !== command.companyId) return reject('NOT_READY', 'Choose a model version owned by this company.');
  if (state.queuedCommands.some(other => other.id !== command.id && other.companyId === command.companyId
    && other.payload.kind === 'set_model_offline' && other.payload.modelId === model.id)) {
    return reject('ALREADY_ACTIVE', 'A change to this model’s operating state is already scheduled.');
  }
  if ((model.offline === true) === payload.offline) return reject('NO_IMPROVEMENT', payload.offline ? 'This model is already offline.' : 'This model is already available for live work.');
  if (!payload.offline) {
    const issue = modelIntegrityUnavailableReason(state, model.id, command.issuedForWeek);
    if (issue) return reject('NOT_READY', issue);
    if (state.queuedCommands.some(other => {
      if (other.companyId !== command.companyId || other.payload.kind !== 'restore_model_integrity') return false;
      const restoring = state.slices.models.versions[other.payload.modelId];
      return restoring && containmentSnapshotKey(restoring) === containmentSnapshotKey(model);
    })) return reject('ALREADY_ACTIVE', 'Finish or withdraw the scheduled integrity restoration before bringing this model online.');
  }
}

export function validateModelLibraryCommand(state: Readonly<GameState>, command: GameCommand): Rejection | undefined {
  const p = command.payload, archive = archiveTargets(p);
  if (p.kind === 'set_model_offline') return validateModelPowerCommand(state, command, p);
  if (p.kind !== 'rename_model' && !archive) return reject('INVALID_COMMAND', 'Choose a model library action.');
  const ids = archive ? archiveIds(archive) : p.kind === 'rename_model' ? [p.modelId] : [];
  const shape = archive?.kind === 'set_models_archived' ? 'archived,kind,modelIds' : archive ? 'archived,kind,modelId' : 'kind,modelId,name';
  if (!ids.length || ids.length > MODEL_ARCHIVE_SELECTION_LIMIT || !ids.every(isModelId) || new Set(ids).size !== ids.length
    || Object.keys(p).sort().join() !== shape || (archive && typeof archive.archived !== 'boolean'))
    return reject('INVALID_COMMAND', 'Choose a valid set of owned model versions.');
  const models = state.slices.models.versions;
  if (ids.some(id => models[id]?.companyId !== command.companyId)) return reject('NOT_READY', 'Choose model versions owned by this company.');
  const queued = state.queuedCommands.filter(other => other.id !== command.id && other.companyId === command.companyId);
  if (p.kind === 'rename_model') {
    if (!validModelDisplayName(p.name)) return reject('INVALID_NAME', `Use a model name of 1–${MAX_MODEL_DISPLAY_NAME_LENGTH} characters.`);
    if (models[p.modelId].name === p.name.trim()) return reject('NO_IMPROVEMENT', 'This model already uses that name.');
    if (queued.some(other => other.payload.kind === p.kind && other.payload.modelId === p.modelId))
      return reject('ALREADY_ACTIVE', 'A rename for this model is already scheduled.');
    return;
  }
  if (!archive) return;
  const selected = new Set(ids);
  if (queued.some(other => {
    const change = archiveTargets(other.payload);
    return change && archiveIds(change).some(id => selected.has(id));
  })) return reject('ALREADY_ACTIVE', 'A change to one of these models is already scheduled.');
  if (ids.every(id => (models[id].archived === true) === archive.archived))
    return reject('NO_IMPROVEMENT', archive.archived ? 'These models are already archived.' : 'These models are already available.');
  if (!archive.archived) return;
  if (archiveHasReservedWork(state, command.companyId, selected, queued))
    return reject('ALREADY_ACTIVE', 'Finish or withdraw the scheduled work that uses this model before archiving it.');
  if (Object.values(state.slices.models.developmentPlans ?? {}).some(plan => plan.companyId === command.companyId
    && plan.status !== 'review' && plan.status !== 'cancelled' && (trainingModelIds(plan.training).some(id => selected.has(id))
      || (plan.modelId && selected.has(plan.modelId)) || plan.steps.some(step => step.payload.kind === 'start_training'
        && selected.has('model-' + step.commandId)))))
    return reject('ALREADY_ACTIVE', 'Finish or stop the development plan that uses this model before archiving it.');
}

export function quoteModelLibraryCommand(command: GameCommand): CommandQuote {
  if (command.payload.kind === 'rename_model') return { upfrontCostCents: 0, weeklyCostDeltaCents: 0,
    summary: 'Change the display name next week. The model ID and paid evidence are retained.' };
  if (command.payload.kind === 'set_model_offline') return { upfrontCostCents: 0, weeklyCostDeltaCents: 0, summary: command.payload.offline
    ? 'Stop live work on this exact model next week. Its assignments, paid evidence and history are kept.'
    : 'Bring this exact model online next week. Its existing active assignments can operate again.' };
  const archive = archiveTargets(command.payload)!;
  return { upfrontCostCents: 0, weeklyCostDeltaCents: 0, summary: archive.archived
    ? 'Hide the selected models from new work. Saved results, paid work and live deployments remain available.'
    : 'Return the selected models to new-work choices.' };
}

export function applyModelLibraryCommand(state: Readonly<GameState>, command: GameCommand): DomainResult {
  const p = command.payload, models = structuredClone(state.slices.models);
  const archive = archiveTargets(p);
  if (p.kind === 'rename_model') {
    models.versions[p.modelId].name = p.name.trim();
    return { updates: { models }, messages: [{ companyId: command.companyId, category: 'project', message: `Model renamed to ${p.name.trim()}.` }] };
  }
  if (p.kind === 'set_model_offline') {
    const model = models.versions[p.modelId];
    if (p.offline) model.offline = true;
    else delete model.offline;
    return { updates: { models }, messages: [{ companyId: command.companyId, category: 'project',
      message: `${model.name} ${p.offline ? 'taken offline' : 'brought online'}.` }] };
  }
  if (!archive) throw new Error('Expected a model library action.');
  const ids = archiveIds(archive);
  for (const id of ids) {
    if (archive.archived) models.versions[id].archived = true;
    else delete models.versions[id].archived;
  }
  return { updates: { models }, messages: [{ companyId: command.companyId, category: 'project',
    message: `${archive.archived ? 'Archived' : 'Restored'} ${ids.length === 1 ? models.versions[ids[0]].name : `${ids.length} model versions`}.` }] };
}
