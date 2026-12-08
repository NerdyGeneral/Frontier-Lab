import type { GameState } from '../contracts/types';
import { AUTO_EVALUATION_QUEUE_LIMIT, MODEL_PIN_LIMIT } from '../contracts/model-housekeeping';
import { EVALUATION_SUITES } from '../content/wave2-lab';

const check = (value: unknown, message: string): void => { if (!value) throw new Error(message); };
const count = (value: unknown, max = Number.MAX_SAFE_INTEGER): boolean => Number.isSafeInteger(value) && (value as number) >= 0 && (value as number) <= max;
const plain = (value: unknown): value is Record<string, unknown> => !!value && typeof value === 'object' && !Array.isArray(value);
const SETTINGS_KEYS = 'autoArchive,autoEvaluate,autoEvaluationWeeklyCapCUw,lastAutoArchive,pinnedModelIds';
const RECORD_KEYS = 'companyId,lastCheckedWeek,lastSkipReason,modelId,queued,startedWeek,status';
/** Structural bound only; the player's chosen cap is checked against today's range when it is set. */
const MAX_SAVED_CAP_CUW = 1_000_000 * 1_000_000_000;

/** Model housekeeping settings and automatic evaluation records: shape, generous bounds and
 * references. Saved caps are not compared with today's content range. */
export function assertModelHousekeepingState(state: GameState): void {
  const { models, company } = state.slices;
  check(plain(models.housekeeping) && plain(models.autoEvaluations), 'Model housekeeping records are missing.');
  for (const [companyId, settings] of Object.entries(models.housekeeping)) {
    check(Object.hasOwn(company.companies, companyId) && plain(settings) && Object.keys(settings).sort().join() === SETTINGS_KEYS
      && typeof settings.autoArchive === 'boolean' && typeof settings.autoEvaluate === 'boolean'
      && count(settings.autoEvaluationWeeklyCapCUw, MAX_SAVED_CAP_CUW), 'Model housekeeping settings are malformed.');
    check(Array.isArray(settings.pinnedModelIds) && settings.pinnedModelIds.length <= MODEL_PIN_LIMIT
      && new Set(settings.pinnedModelIds).size === settings.pinnedModelIds.length
      && settings.pinnedModelIds.every(id => typeof id === 'string' && models.versions[id]?.companyId === companyId), 'A pinned model is unknown or belongs to another company.');
    const last = settings.lastAutoArchive;
    check(last === null || (plain(last) && Object.keys(last).sort().join() === 'modelIds,week' && count(last.week, state.week)
      && Array.isArray(last.modelIds) && last.modelIds.length > 0 && last.modelIds.length <= 200
      && last.modelIds.every(id => typeof id === 'string' && models.versions[id]?.companyId === companyId)), 'The automatic archive record is malformed.');
  }
  for (const [modelId, record] of Object.entries(models.autoEvaluations)) {
    check(plain(record) && Object.keys(record).sort().join() === RECORD_KEYS && record.modelId === modelId
      && models.versions[modelId]?.companyId === record.companyId && ['active', 'complete', 'stopped'].includes(record.status)
      && count(record.startedWeek, state.week) && count(record.lastCheckedWeek, state.week) && record.lastCheckedWeek >= record.startedWeek
      && (record.lastSkipReason === null || (typeof record.lastSkipReason === 'string' && record.lastSkipReason.length <= 400)),
    'An automatic evaluation record is malformed.');
    check(Array.isArray(record.queued) && record.queued.length <= AUTO_EVALUATION_QUEUE_LIMIT && record.queued.every(entry => plain(entry)
      && Object.keys(entry).sort().join() === 'commandId,suiteId,week,workCUw' && EVALUATION_SUITES.some(suite => suite.id === entry.suiteId)
      && typeof entry.commandId === 'string' && entry.commandId.length > 0 && entry.commandId.length <= 200
      && count(entry.week, state.week) && entry.week >= record.startedWeek && count(entry.workCUw))
      && new Set(record.queued.map(entry => entry.suiteId)).size === record.queued.length, 'An automatic evaluation record lists an invalid queued suite.');
  }
}
