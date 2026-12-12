import { AUTO_ARCHIVE_RULES, AUTO_EVALUATION_RULES } from '../content/model-housekeeping';
import type { ModelHousekeepingCommand, ModelHousekeepingSettings } from '../contracts/model-housekeeping';
import { MODEL_PIN_LIMIT } from '../contracts/model-housekeeping';
import type { CommandQuote, DomainResult, GameCommand, GameState, ModelSlice, ModelVersion, Rejection } from '../contracts/types';

export const MODEL_HOUSEKEEPING_COMMANDS = ['set_model_pinned', 'set_model_housekeeping'] as const;

const reject = (code: Rejection['code'], message: string): Rejection => ({ code, message });

export function defaultHousekeepingSettings(): ModelHousekeepingSettings {
  return { autoEvaluate: AUTO_EVALUATION_RULES.defaultEnabled, autoEvaluationWeeklyCapCUw: AUTO_EVALUATION_RULES.defaultWeeklyCapCUw,
    autoArchive: AUTO_ARCHIVE_RULES.defaultEnabled, pinnedModelIds: [], lastAutoArchive: null };
}

/** A company's saved settings, or the defaults when it has none yet (a rival seeded later, a new lab). */
export function housekeepingSettings(state: Readonly<GameState>, companyId: string): ModelHousekeepingSettings {
  const saved = state.slices.models.housekeeping;
  return saved && Object.hasOwn(saved, companyId) ? saved[companyId] : defaultHousekeepingSettings();
}

export function isModelPinned(state: Readonly<GameState>, modelId: string): boolean {
  const model = state.slices.models.versions[modelId];
  return !!model && housekeepingSettings(state, model.companyId).pinnedModelIds.includes(modelId);
}

function settingsFor(models: ModelSlice, companyId: string): ModelHousekeepingSettings {
  if (!Object.hasOwn(models.housekeeping, companyId)) models.housekeeping[companyId] = defaultHousekeepingSettings();
  return models.housekeeping[companyId];
}

// ---------------------------------------------------------------------------------------------
// Commands

export function validateModelHousekeepingCommand(state: Readonly<GameState>, command: GameCommand): Rejection | undefined {
  const p = command.payload as ModelHousekeepingCommand;
  const queued = state.queuedCommands.some(other => other.id !== command.id && other.companyId === command.companyId && other.payload.kind === p.kind
    && (p.kind !== 'set_model_pinned' || (other.payload as typeof p).modelId === p.modelId));
  const settings = housekeepingSettings(state, command.companyId);
  if (p.kind === 'set_model_pinned') {
    const model = state.slices.models.versions[p.modelId];
    if (!model || model.companyId !== command.companyId) return reject('NOT_READY', 'Choose a model version owned by this company.');
    if (queued) return reject('ALREADY_ACTIVE', 'A pin change for this model is already scheduled.');
    if (settings.pinnedModelIds.includes(p.modelId) === p.pinned) return reject('NO_IMPROVEMENT', p.pinned ? 'This model is already pinned.' : 'This model is not pinned.');
    if (p.pinned && settings.pinnedModelIds.length >= MODEL_PIN_LIMIT) return reject('CAPACITY_EXCEEDED', `A lab can pin at most ${MODEL_PIN_LIMIT} model versions. Unpin one first.`);
    return;
  }
  if (p.kind === 'set_model_housekeeping') {
    if (queued) return reject('ALREADY_ACTIVE', 'A change to these settings is already scheduled.');
    if (settings.autoEvaluate === p.autoEvaluate && settings.autoArchive === p.autoArchive && settings.autoEvaluationWeeklyCapCUw === p.autoEvaluationWeeklyCapCUw)
      return reject('NO_IMPROVEMENT', 'These settings are already in use.');
    return;
  }
  return reject('INVALID_COMMAND', 'Choose a model housekeeping action.');
}

export function quoteModelHousekeepingCommand(command: GameCommand): CommandQuote {
  const p = command.payload as ModelHousekeepingCommand;
  if (p.kind === 'set_model_pinned') return { upfrontCostCents: 0, weeklyCostDeltaCents: 0, summary: p.pinned
    ? 'Pin this version next week. Automatic archiving will leave it alone.'
    : 'Unpin this version next week. Automatic archiving may archive it if it is unused.' };
  return { upfrontCostCents: 0, weeklyCostDeltaCents: 0, summary: `From next week: automatic evaluation ${p.autoEvaluate ? 'on' : 'off'}`
    + `${p.autoEvaluate ? ` (at most ${Math.round(p.autoEvaluationWeeklyCapCUw / 1e9 * 100) / 100} development CUw a week)` : ''}; automatic archiving ${p.autoArchive ? 'on' : 'off'}.` };
}

export function applyModelHousekeepingCommand(state: Readonly<GameState>, command: GameCommand): DomainResult {
  const p = command.payload as ModelHousekeepingCommand, models = structuredClone(state.slices.models);
  const settings = settingsFor(models, command.companyId);
  if (p.kind === 'set_model_pinned') {
    settings.pinnedModelIds = p.pinned ? [...settings.pinnedModelIds, p.modelId].sort() : settings.pinnedModelIds.filter(id => id !== p.modelId);
    return { updates: { models }, messages: [{ companyId: command.companyId, category: 'project',
      message: `${models.versions[p.modelId].name} ${p.pinned ? 'pinned' : 'unpinned'}.` }] };
  }
  settings.autoEvaluate = p.autoEvaluate; settings.autoArchive = p.autoArchive; settings.autoEvaluationWeeklyCapCUw = p.autoEvaluationWeeklyCapCUw;
  return { updates: { models }, messages: [{ companyId: command.companyId, category: 'project', message: 'Model housekeeping settings updated.' }] };
}

// ---------------------------------------------------------------------------------------------
// Automatic archive

const activeStatus = (status: string): boolean => status !== 'complete' && status !== 'cancelled';

/** Every model ID mentioned by live work: anything outside the model and data history that names a
 * version (offers, deployments, slots, contracts, certificates, releases, queued and scheduled
 * work), plus unfinished lab jobs and plans. Deliberately broad: a mention anywhere keeps a model. */
export function modelsInUse(state: Readonly<GameState>, models: Readonly<ModelSlice> = state.slices.models): Set<string> {
  const versions = models.versions, found = new Set<string>();
  const walk = (value: unknown, depth: number): void => {
    if (depth > 40 || value === null || value === undefined) return;
    if (typeof value === 'string') { if (Object.hasOwn(versions, value)) found.add(value); return; }
    if (typeof value !== 'object') return;
    if (Array.isArray(value)) { for (const item of value) walk(item, depth + 1); return; }
    for (const [key, item] of Object.entries(value as Record<string, unknown>)) {
      if (Object.hasOwn(versions, key)) found.add(key);
      walk(item, depth + 1);
    }
  };
  const slices = state.slices as unknown as Record<string, unknown>;
  for (const key of Object.keys(slices)) if (key !== 'models') walk(slices[key], 0);
  walk(state.queuedCommands, 0); walk(state.scheduled, 0);
  for (const run of Object.values(models.trainingRuns)) if (activeStatus(run.status)) walk(run, 0);
  for (const run of Object.values(models.evaluationRuns)) if (activeStatus(run.status)) found.add(run.modelId);
  for (const run of Object.values(models.applicationRuns ?? {})) if (activeStatus(run.status)) walk(run, 0);
  for (const run of Object.values(models.studioModelExperiments ?? {})) if (activeStatus(run.status)) walk(run, 0);
  for (const run of Object.values(models.sandboxRuns ?? {})) if (activeStatus(run.status)) walk(run, 0);
  for (const plan of Object.values(models.developmentPlans ?? {})) if (plan.status !== 'review' && plan.status !== 'cancelled') walk(plan, 0);
  for (const record of Object.values(models.autoEvaluations ?? {})) if (record.status === 'active') found.add(record.modelId);
  // The parent of anything in use stays available, so a live model can be continued or compared.
  for (const id of [...found]) { const parent = versions[id]?.parentModelId; if (parent && Object.hasOwn(versions, parent)) found.add(parent); }
  return found;
}

export type AutoArchiveReason = 'superseded-checkpoint' | 'untested';

/** Why automatic archiving would archive this version now, or null. Pure; ignores the company setting. */
export function autoArchiveReason(state: Readonly<GameState>, model: Readonly<ModelVersion>, week: number, models: Readonly<ModelSlice> = state.slices.models): AutoArchiveReason | null {
  if (model.archived === true || model.scenarioStart || model.createdWeek === undefined) return null;
  const run = model.trainingRunId ? models.trainingRuns[model.trainingRunId] : undefined;
  if (run && run.status === 'complete' && run.outputModelId !== model.id && Object.hasOwn(models.versions, run.outputModelId)) return 'superseded-checkpoint';
  const tested = Object.values(models.reports).some(report => report.modelId === model.id);
  if (!tested && week - model.createdWeek >= AUTO_ARCHIVE_RULES.untestedAfterWeeks) return 'untested';
  return null;
}

/** Archive eligible versions for every company with automatic archiving on. Changes only
 * `archived` flags and each company's `lastAutoArchive`; no message, fee or other record. */
export function applyAutomaticArchive(state: Readonly<GameState>, models: ModelSlice, week: number): void {
  const settingsOf = (companyId: string) => Object.hasOwn(models.housekeeping, companyId) ? models.housekeeping[companyId] : defaultHousekeepingSettings();
  const candidates = Object.values(models.versions).filter(model => settingsOf(model.companyId).autoArchive
    && !settingsOf(model.companyId).pinnedModelIds.includes(model.id) && autoArchiveReason(state, model, week, models) !== null);
  if (!candidates.length) return;
  const inUse = modelsInUse(state, models);
  const archived = new Map<string, string[]>();
  for (const model of candidates.sort((a, b) => a.id.localeCompare(b.id))) {
    if (inUse.has(model.id)) continue;
    models.versions[model.id] = { ...model, archived: true };
    archived.set(model.companyId, [...(archived.get(model.companyId) ?? []), model.id]);
  }
  for (const [companyId, ids] of archived) settingsFor(models, companyId).lastAutoArchive = { week, modelIds: ids.slice(0, 200) };
}

/** What automatic archiving would do with one version, for the model table and scorecard. */
export function getModelArchiveStatus(state: Readonly<GameState>, modelId: string, inUse: ReadonlySet<string> = modelsInUse(state)) {
  const model = state.slices.models.versions[modelId];
  if (!model) return null;
  const settings = housekeepingSettings(state, model.companyId), pinned = settings.pinnedModelIds.includes(modelId);
  const reason = autoArchiveReason(state, model, state.week);
  const keptBecause: 'pinned' | 'in-use' | 'setting-off' | 'not-eligible' | null = model.archived ? null : pinned ? 'pinned' : inUse.has(modelId) ? 'in-use' : !settings.autoArchive ? 'setting-off' : reason === null ? 'not-eligible' : null;
  const autoArchived = !!model.archived && settings.lastAutoArchive?.modelIds.includes(modelId) === true;
  return { archived: model.archived === true, autoArchived, pinned, inUse: inUse.has(modelId), wouldArchive: !model.archived && keptBecause === null, reason, keptBecause };
}
