import { AUTO_ARCHIVE_RULES } from '../content/model-housekeeping';
import type { GameState } from '../contracts/types';
import type { StudioIntent, StudioPanelId } from '../core/studio-tasks';
import { autoArchiveReason, housekeepingSettings, modelsInUse } from '../modules/model-housekeeping';
import type { ModelTableRow, ScorecardUnit } from '../modules/model-scorecard';
import type { SlotId } from '../contracts/fleet';
import { getSlotCandidates } from './fleet-view';

/** The tabs of the Models screen, in order. Each opens one part of the screen. */
export const MODELS_TABS = [
  { id: 'table', label: 'All models', anchor: 'models-table' },
  { id: 'compare', label: 'Compare', anchor: 'models-compare' },
  { id: 'model', label: 'Selected model', anchor: 'models-selected' },
  { id: 'work', label: 'Where models work', anchor: 'models-work' },
  { id: 'exams', label: 'Certification exams', anchor: 'models-exams' },
] as const;
export type ModelsTab = (typeof MODELS_TABS)[number]['id'];
/** Housekeeping sits above the table in All models instead of taking a tab of its own. */
export type ModelsPart = ModelsTab | 'housekeeping';
/** Places inside the parts that a link can open directly. */
export type ModelsTarget = ModelsPart | 'evaluation' | 'reports' | 'variants' | 'model-work' | 'keep' | 'training-data';

export const MODELS_TARGET_ANCHOR: Record<ModelsTarget, string> = {
  table: 'models-table', model: 'models-selected', work: 'models-work', exams: 'models-exams', housekeeping: 'models-housekeeping',
  compare: 'models-compare', evaluation: 'models-evaluation', reports: 'models-reports', variants: 'models-variants', 'model-work': 'models-model-work', keep: 'models-keep',
  'training-data': 'models-training-data',
};

/** The tab that holds each place a link can open. */
const MODELS_TARGET_TAB: Record<ModelsTarget, ModelsTab> = {
  table: 'table', housekeeping: 'table', compare: 'compare', 'training-data': 'compare',
  model: 'model', evaluation: 'model', reports: 'model', variants: 'model', 'model-work': 'model', keep: 'model',
  work: 'work', exams: 'exams',
};
/** The tab to open for a link's target. A plain visit (`null`) opens All models. */
export const modelsTabFor = (target: ModelsTarget | null): ModelsTab => target ? MODELS_TARGET_TAB[target] : 'table';

/** A model's own name when it fits on a tab, otherwise "Selected model". */
export const MODEL_TAB_NAME_LENGTH = 24;
export const selectedModelTabLabel = (name: string | null | undefined) => name && name.length <= MODEL_TAB_NAME_LENGTH ? name : 'Selected model';

/** Where an old panel id, deep link or entry task lands on the Models page. `null` means a plain visit. */
export function modelsRequestTarget(requestedPanel: StudioPanelId | null, intent: StudioIntent | null, entryTask?: string | null): ModelsTarget | null {
  if (intent?.kind === 'report') return 'reports';
  if (intent?.kind === 'world-audit' || intent?.kind === 'frontier-evaluation') return 'evaluation';
  if (intent?.kind === 'fleet-model') return 'model-work';
  if (intent?.kind === 'slot' || intent?.kind === 'industry-sandbox') return 'work';
  if (intent?.kind === 'slot-comparison') return 'compare';
  if (entryTask === 'evaluate-model') return 'evaluation';
  if (entryTask === 'manage-model-library') return 'keep';
  if (entryTask === 'fill-slot' || entryTask === 'sandbox-run') return 'work';
  if (entryTask === 'apply-research') return 'variants';
  switch (requestedPanel) {
    case 'fleet': return 'work';
    case 'model-challenges': return 'exams';
    case 'model-corpus-compare': return 'training-data';
    case 'deployment-variants': return 'variants';
    default: return null;
  }
}

// ---------------------------------------------------------------------------------------------
// Numbers

const number = (value: number, digits: number) => value.toLocaleString('en-US', { maximumFractionDigits: digits });

/** One scorecard value in the unit it is stored in, as the player reads it. */
export function formatScore(value: number | null, unit: ScorecardUnit): string {
  if (value === null) return '—';
  switch (unit) {
    case 'bps': return number(value / 100, 1);
    case 'cuw': return number(value / 1e9, 3) + ' CUw';
    case 'mu': return number(value / 1e9, 2) + ' MU';
    case 'ratio-bps': return number(value / 10000, 2) + '×';
  }
}

/** A change between two values, signed, in the same unit. `better` says which direction is good. */
export function formatDelta(delta: number | null, unit: ScorecardUnit): string {
  if (delta === null) return '—';
  if (delta === 0) return 'same';
  const sign = delta > 0 ? '+' : '−';
  return sign + formatScore(Math.abs(delta), unit);
}

/** Whether a change is an improvement, a regression, or neither. */
export function deltaTone(delta: number | null, better: 'higher' | 'lower'): 'better' | 'worse' | 'same' {
  if (delta === null || delta === 0) return 'same';
  return (delta > 0) === (better === 'higher') ? 'better' : 'worse';
}

// ---------------------------------------------------------------------------------------------
// Model table

export interface ModelTableColumn {
  key: string; label: string; short: string; unit: ScorecardUnit | 'text'; better: 'higher' | 'lower' | null;
}

/** The sortable columns of the model table. Skill and behaviour keys are the scorecard's keys. */
export const MODEL_TABLE_COLUMNS: readonly ModelTableColumn[] = [
  { key: 'name', label: 'Model', short: 'Model', unit: 'text', better: null },
  { key: 'skill:conversation', label: 'Conversation', short: 'Conv.', unit: 'bps', better: 'higher' },
  { key: 'skill:documents', label: 'Documents', short: 'Docs', unit: 'bps', better: 'higher' },
  { key: 'skill:coding', label: 'Coding', short: 'Code', unit: 'bps', better: 'higher' },
  { key: 'skill:tools', label: 'Tools', short: 'Tools', unit: 'bps', better: 'higher' },
  { key: 'reliability', label: 'Reliability', short: 'Rel.', unit: 'bps', better: 'higher' },
  { key: 'behaviour:confident-error', label: 'Behaviour', short: 'Behaviour', unit: 'bps', better: 'lower' },
  { key: 'cost:serving-per-1000', label: 'Serving work per 1,000 requests', short: 'Per 1,000 requests', unit: 'cuw', better: 'lower' },
  { key: 'serving-last-week', label: 'Serving work last week', short: 'CUw last week', unit: 'cuw', better: 'lower' },
  { key: 'memory:resident', label: 'Resident memory', short: 'Memory', unit: 'mu', better: 'lower' },
  { key: 'latency', label: 'Response time', short: 'Latency', unit: 'ratio-bps', better: 'lower' },
  { key: 'live', label: 'Where it is live', short: 'Live in', unit: 'text', better: null },
  { key: 'parent', label: 'Parent', short: 'Parent', unit: 'text', better: null },
];

export type SortDirection = 'ascending' | 'descending';
export interface ModelTableSort { key: string; direction: SortDirection }
export const DEFAULT_MODEL_SORT: ModelTableSort = { key: 'created', direction: 'descending' };

export function liveLabel(row: Pick<ModelTableRow, 'live' | 'slots'>, slotName: (slotId: string) => string): string {
  return [...row.live.map(item => item.offerName), ...row.slots.map(item => slotName(item.slotId) + (item.status === 'paused' ? ' (paused)' : ''))].join(', ');
}

/** Sorts table rows by one column. Unknown values sort last in either direction; ties keep newest first. */
export function sortModelRows<T extends ModelTableRow>(rows: readonly T[], sort: ModelTableSort, extra: (row: T, key: string) => number | string | null = () => null): T[] {
  const value = (row: T): number | string | null => {
    if (sort.key === 'created') return row.createdWeek;
    if (sort.key === 'name') return row.name.toLocaleLowerCase('en-US');
    if (sort.key === 'parent') return row.parent?.name.toLocaleLowerCase('en-US') ?? null;
    if (Object.hasOwn(row.headline, sort.key)) return row.headline[sort.key].value;
    return extra(row, sort.key);
  };
  const sign = sort.direction === 'ascending' ? 1 : -1;
  return rows.map((row, index) => ({ row, index, key: value(row) })).sort((a, b) => {
    if (a.key === null || a.key === '') return b.key === null || b.key === '' ? a.index - b.index : 1;
    if (b.key === null || b.key === '') return -1;
    const order = typeof a.key === 'number' && typeof b.key === 'number' ? a.key - b.key : String(a.key).localeCompare(String(b.key));
    return order === 0 ? a.index - b.index : sign * order;
  }).map(item => item.row);
}

/** The next sort after a click on a column header: a new column starts with its best values first. */
export function nextSort(current: ModelTableSort, column: ModelTableColumn): ModelTableSort {
  if (current.key === column.key) return { key: column.key, direction: current.direction === 'ascending' ? 'descending' : 'ascending' };
  return { key: column.key, direction: column.better === 'lower' || column.unit === 'text' ? 'ascending' : 'descending' };
}

export const MAX_COMPARED = 4;

/** Ticks a row for comparison, keeping at most four in the order ticked. */
export function toggleCompared(current: readonly string[], modelId: string): string[] {
  if (current.includes(modelId)) return current.filter(id => id !== modelId);
  return current.length >= MAX_COMPARED ? [...current] : [...current, modelId];
}

/** The best candidates for one model slot, eligible first: what "Compare candidates" ticks. */
export function slotComparisonIds(game: GameState, slotId: SlotId): string[] {
  return getSlotCandidates(game, slotId).filter(choice => !choice.model.archived).slice(0, 3).map(choice => choice.model.id);
}

// ---------------------------------------------------------------------------------------------
// Housekeeping

export interface HousekeepingOutlook {
  autoEvaluate: boolean; autoArchive: boolean; weeklyCapCUw: number; pinned: number;
  /** Versions automatic archiving would archive now if it were on (or will archive next week if it is). */
  wouldArchive: number; supersededCheckpoints: number; untested: number;
}

/** What the player's housekeeping settings do, and what turning automatic archiving on would do now. */
export function getHousekeepingOutlook(game: GameState): HousekeepingOutlook {
  const companyId = game.playerCompanyId, settings = housekeepingSettings(game, companyId), inUse = modelsInUse(game);
  let superseded = 0, untested = 0;
  for (const model of Object.values(game.slices.models.versions)) {
    if (model.companyId !== companyId || settings.pinnedModelIds.includes(model.id) || inUse.has(model.id)) continue;
    const reason = autoArchiveReason(game, model, game.week);
    if (reason === 'superseded-checkpoint') superseded += 1;
    else if (reason === 'untested') untested += 1;
  }
  return { autoEvaluate: settings.autoEvaluate, autoArchive: settings.autoArchive, weeklyCapCUw: settings.autoEvaluationWeeklyCapCUw,
    pinned: settings.pinnedModelIds.length, wouldArchive: superseded + untested, supersededCheckpoints: superseded, untested };
}

/** The one line shown when both automatic settings are off: what turning them on would do right now. */
export function housekeepingOffLine(outlook: HousekeepingOutlook): string | null {
  if (outlook.autoEvaluate || outlook.autoArchive) return null;
  const parts: string[] = [];
  if (outlook.wouldArchive) {
    const kinds = [outlook.supersededCheckpoints ? `${outlook.supersededCheckpoints} superseded checkpoint${outlook.supersededCheckpoints === 1 ? '' : 's'}` : '',
      outlook.untested ? `${outlook.untested} version${outlook.untested === 1 ? '' : 's'} untested for ${AUTO_ARCHIVE_RULES.untestedAfterWeeks} weeks or more` : ''].filter(Boolean);
    parts.push(`${outlook.wouldArchive} unused version${outlook.wouldArchive === 1 ? '' : 's'} would be archived (${kinds.join(' and ')})`);
  } else parts.push('nothing would be archived today');
  parts.push(`new models would be evaluated automatically, up to ${number(outlook.weeklyCapCUw / 1e9, 2)} CUw of development compute a week`);
  return 'Automatic housekeeping is off. Turning it on: ' + parts.join('; ') + '.';
}
