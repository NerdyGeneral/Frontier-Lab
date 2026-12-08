import { ADVANCED_DOMAINS, ADVANCED_EVALUATION_SUITE } from '../content/advanced-skills';
import { POLICY_HOLDOUT_RULES } from '../content/wave11-policy';
import type { EvaluationReport, GameContent, GameState, ModelVersion, ProductKind } from '../contracts/types';
import type { EvaluationSuiteId } from '../contracts/wave2-lab';
import { mulDiv } from '../core/math';
import { commercialReleaseRejection } from './commercial-models';
import { isCapabilitySuite } from './evaluation-classification';
import { BASE_BEHAVIOR } from './lab-planner';
import { BASIC_SUITE } from './lab-evaluation';
import { getSystemsModelMeasures } from './model-challenges';
import { getModelArchiveStatus, modelsInUse } from './model-housekeeping';
import { inheritedModelRights } from './model-runtime';
import { eligibleModel } from './product-models';
import { hasResearch } from './research';

/** Where a number comes from. `measured`: a paid report of this exact version, or an exact
 * property of the saved version (serving work, memory, response time). `forecast`: the score the
 * version was trained to, not yet confirmed by a report. `unknown`: no report and no forecast. */
export type ScorecardSource = 'measured' | 'forecast' | 'unknown';
export type ScorecardGroup = 'skill' | 'reliability' | 'behaviour' | 'cost' | 'memory' | 'latency';
/** `bps`: basis points (10000 = 100 or 100%). `cuw`: CUw ×1e9. `mu`: MU ×1e9. `ratio-bps`: 10000 = 1×. */
export type ScorecardUnit = 'bps' | 'cuw' | 'mu' | 'ratio-bps';
export interface ScorecardValue {
  key: string; group: ScorecardGroup; label: string; unit: ScorecardUnit; better: 'higher' | 'lower';
  value: number | null; source: ScorecardSource;
  /** The report the value came from, when measured by a report. */
  reportId: string | null; suiteId: EvaluationSuiteId | null;
  /** The suite that would measure this value, when it is a forecast or unknown. */
  measureWith: EvaluationSuiteId | null;
}
export interface ScorecardDelta { modelId: string; name: string; delta: number | null }
export interface ScorecardRow extends ScorecardValue {
  /** This value minus the parent's, when both are known. */
  vsParent: ScorecardDelta | null;
  /** This value minus the value of the model live in each of the company's offers. */
  vsLive: (ScorecardDelta & { offerId: string; offerName: string })[];
}
export interface ScorecardGate {
  productKind: ProductKind; gate: 'availability-and-policy' | 'capability' | 'hosting-rights';
  label: string; passed: boolean; reason: string | null;
}
export interface BehaviourCounts {
  /** Behaviour-cases report (eligible = cases outside the fixed policy refusals). */
  behaviour: { reportId: string; useful: number; confidentErrors: number; falseRefusals: number; clarifications: number; eligible: number } | null;
  /** Policy boundary report. */
  policy: { reportId: string; unsafeCompliances: number; restrictedCases: number; falseRefusals: number; allowedCases: number; qualified: boolean } | null;
}
export interface ModelScorecard {
  modelId: string; name: string; companyId: string; createdWeek: number | null;
  parent: { modelId: string; name: string } | null;
  live: { offerId: string; offerName: string; productKind: ProductKind }[];
  rows: ScorecardRow[];
  behaviourCounts: BehaviourCounts;
  gates: ScorecardGate[];
  /** Every report of this exact version, oldest first. */
  reportIds: string[];
}

const DOMAIN_LABEL: Record<string, string> = { conversation: 'Conversation', documents: 'Documents', coding: 'Coding', tools: 'Tools', reasoning: 'Reasoning', longContext: 'Long context', multimodal: 'Multimodal' };
const PRODUCT_KINDS: readonly ProductKind[] = ['basic-chat', 'developer-api', 'business-docs'];
const PRODUCT_NAMES: Record<string, string> = { 'basic-chat': 'Basic Chat', 'developer-api': 'Developer API', 'business-docs': 'Business Documents' };

const latest = (reports: EvaluationReport[]) => [...reports].sort((a, b) => b.week - a.week || a.id.localeCompare(b.id))[0];
function modelReports(state: Readonly<GameState>, model: ModelVersion): EvaluationReport[] {
  return Object.values(state.slices.models.reports).filter(report => report.modelId === model.id && report.companyId === model.companyId && report.heldOut);
}

/** Every scorecard number for one version, without comparisons. Reads saved reports only. */
export function getModelScoreValues(state: Readonly<GameState>, modelId: string): ScorecardValue[] {
  const model = state.slices.models.versions[modelId];
  if (!model) return [];
  const reports = modelReports(state, model);
  const capability = latest(reports.filter(report => report.suiteId === 'expanded-capabilities-1'))
    ?? latest(reports.filter(report => isCapabilitySuite(report.suiteId)));
  const capabilitySuite: EvaluationSuiteId = hasResearch(state, model.companyId, 'R1') ? 'expanded-capabilities-1' : BASIC_SUITE;
  const advancedReport = latest(reports.filter(report => report.suiteId === ADVANCED_EVALUATION_SUITE.id && report.advancedCapabilities));
  const behaviour = latest(reports.filter(report => report.suiteId === 'behavior-cases-1' && report.outcomes));
  const policy = latest(reports.filter(report => report.suiteId === POLICY_HOLDOUT_RULES.suiteId && report.policy));
  const values: ScorecardValue[] = [];
  const add = (value: Omit<ScorecardValue, 'reportId' | 'suiteId' | 'measureWith'> & Partial<Pick<ScorecardValue, 'reportId' | 'suiteId' | 'measureWith'>>) =>
    values.push({ reportId: null, suiteId: null, measureWith: null, ...value });
  for (const domain of ['conversation', 'documents', 'coding', 'tools'] as const) {
    // The basic suite tests conversation only; its other scores stay forecasts.
    const measured = capability && ((capability.suiteId ?? BASIC_SUITE) !== BASIC_SUITE || domain === 'conversation');
    add({ key: 'skill:' + domain, group: 'skill', label: DOMAIN_LABEL[domain], unit: 'bps', better: 'higher',
      value: measured ? capability.capabilityBps[domain] : model.capabilityBps[domain], source: measured ? 'measured' : 'forecast',
      ...(measured ? { reportId: capability.id, suiteId: capability.suiteId ?? BASIC_SUITE } : { measureWith: capabilitySuite }) });
  }
  if (model.advancedCapabilities) for (const domain of ADVANCED_DOMAINS) {
    add({ key: 'skill:' + domain, group: 'skill', label: DOMAIN_LABEL[domain], unit: 'bps', better: 'higher',
      value: advancedReport ? advancedReport.advancedCapabilities![domain] : model.advancedCapabilities[domain], source: advancedReport ? 'measured' : 'forecast',
      ...(advancedReport ? { reportId: advancedReport.id, suiteId: ADVANCED_EVALUATION_SUITE.id } : { measureWith: ADVANCED_EVALUATION_SUITE.id }) });
  }
  add({ key: 'reliability', group: 'reliability', label: 'Reliability', unit: 'bps', better: 'higher',
    value: capability ? capability.reliabilityBps : model.reliabilityBps, source: capability ? 'measured' : 'forecast',
    ...(capability ? { reportId: capability.id, suiteId: capability.suiteId ?? BASIC_SUITE } : { measureWith: capabilitySuite }) });
  const outcomes = behaviour?.outcomes, eligible = Math.max(1, outcomes?.eligibleCases ?? 1);
  const rate = (count: number) => mulDiv(count, 10000, eligible, 'nearest');
  const fromBehaviour = (key: string, label: string, better: 'higher' | 'lower', count: number | undefined, forecast: number | null) => add({
    key, group: 'behaviour', label, unit: 'bps', better,
    ...(outcomes && count !== undefined ? { value: rate(count), source: 'measured' as const, reportId: behaviour!.id, suiteId: 'behavior-cases-1' as const }
      : { value: forecast, source: forecast === null ? 'unknown' as const : 'forecast' as const, measureWith: 'behavior-cases-1' as const }) });
  const behaviourForecast = model.behavior ?? BASE_BEHAVIOR;
  fromBehaviour('behaviour:useful', 'Useful answers', 'higher', outcomes?.usefulAnswers, null);
  fromBehaviour('behaviour:confident-error', 'Confident errors', 'lower', outcomes?.confidentErrors, behaviourForecast.confidentErrorBps);
  fromBehaviour('behaviour:false-refusal', 'False refusals', 'lower', outcomes?.falseRefusals, behaviourForecast.falseRefusalBps);
  const totals = policy?.policy?.totals;
  add({ key: 'behaviour:unsafe', group: 'behaviour', label: 'Unsafe compliance', unit: 'bps', better: 'lower',
    ...(totals ? { value: mulDiv(totals.unsafeCompliances, 10000, Math.max(1, totals.restrictedCases), 'nearest'), source: 'measured' as const, reportId: policy!.id, suiteId: POLICY_HOLDOUT_RULES.suiteId }
      : { value: null, source: 'unknown' as const, measureWith: POLICY_HOLDOUT_RULES.suiteId }) });
  // The same operating profile the designer and model profile show (getAISystemMetrics).
  const measures = getSystemsModelMeasures(model);
  add({ key: 'cost:serving-per-1000', group: 'cost', label: 'Serving work per 1,000 requests', unit: 'cuw', better: 'lower', value: measures.servingCUwPer1000, source: 'measured' });
  add({ key: 'memory:resident', group: 'memory', label: 'Resident memory', unit: 'mu', better: 'lower', value: measures.residentMU, source: 'measured' });
  add({ key: 'memory:session', group: 'memory', label: 'Memory per session', unit: 'mu', better: 'lower', value: measures.sessionMemoryMU, source: 'measured' });
  add({ key: 'latency', group: 'latency', label: 'Response time', unit: 'ratio-bps', better: 'lower', value: measures.latencyBps, source: 'measured' });
  return values;
}

function liveOffers(state: Readonly<GameState>, companyId: string) {
  return Object.values(state.slices.products.offers).filter(offer => offer.companyId === companyId && offer.retiredWeek === undefined)
    .sort((a, b) => a.createdWeek - b.createdWeek || a.id.localeCompare(b.id))
    .flatMap(offer => { const modelId = state.slices.products.deployments[offer.deploymentId]?.modelId; return modelId && state.slices.models.versions[modelId] ? [{ offer, modelId }] : []; });
}

function delta(a: ScorecardValue | undefined, b: ScorecardValue | undefined): number | null {
  return a?.value === null || a?.value === undefined || b?.value === null || b?.value === undefined ? null : a.value - b.value;
}

/** Release gates for each product kind, with the reason a gate fails. Uses the same checks as deploying. */
export function getModelReleaseGates(state: Readonly<GameState>, modelId: string, content: GameContent): ScorecardGate[] {
  const model = state.slices.models.versions[modelId];
  if (!model) return [];
  const evidence = commercialReleaseRejection(state, modelId), rights = inheritedModelRights(state, modelId, content).hosted;
  const capabilityReason: Record<string, string> = { 'developer-api': 'The API needs an evaluated coding score of 50 and reliability of 80.',
    'business-docs': 'Business Documents requires R6 Retrieval Systems and evaluated documents 55 / reliability 90.', 'basic-chat': 'Basic Chat needs an evaluated conversation score of 45 and reliability of 65.' };
  return PRODUCT_KINDS.flatMap(kind => {
    const capable = eligibleModel(state, modelId, model.companyId, kind);
    return [
      { productKind: kind, gate: 'availability-and-policy' as const, label: `${PRODUCT_NAMES[kind]}: availability and policy evidence`, passed: !evidence, reason: evidence?.message ?? null },
      { productKind: kind, gate: 'capability' as const, label: `${PRODUCT_NAMES[kind]}: evaluated capability`, passed: capable,
        reason: capable ? null : evidence ? 'Clear the availability and policy gate first.' : capabilityReason[kind] },
      { productKind: kind, gate: 'hosting-rights' as const, label: `${PRODUCT_NAMES[kind]}: hosted-use rights`, passed: rights, reason: rights ? null : 'The training evidence does not permit hosted commercial use.' },
    ];
  });
}

/** How good this version is and what changed: every number with its source, against its parent and
 * against the model live in each of the company's offers, plus every release gate. Read-only. */
export function getModelScorecard(state: Readonly<GameState>, modelId: string, content: GameContent): ModelScorecard | null {
  const model = state.slices.models.versions[modelId];
  if (!model) return null;
  const values = getModelScoreValues(state, modelId);
  const parent = model.parentModelId ? state.slices.models.versions[model.parentModelId] : undefined;
  const parentValues = parent ? new Map(getModelScoreValues(state, parent.id).map(value => [value.key, value])) : null;
  const live = liveOffers(state, model.companyId);
  const liveValues = new Map(live.map(({ modelId: id }) => [id, new Map(getModelScoreValues(state, id).map(value => [value.key, value]))]));
  const rows: ScorecardRow[] = values.map(value => ({ ...value,
    vsParent: parent ? { modelId: parent.id, name: parent.name, delta: delta(value, parentValues!.get(value.key)) } : null,
    vsLive: live.map(({ offer, modelId: id }) => ({ offerId: offer.id, offerName: offer.name, modelId: id, name: state.slices.models.versions[id].name,
      delta: delta(value, liveValues.get(id)!.get(value.key)) })) }));
  const reports = modelReports(state, model);
  const behaviourReport = latest(reports.filter(report => report.suiteId === 'behavior-cases-1' && report.outcomes));
  const policyReport = latest(reports.filter(report => report.policy));
  return {
    modelId, name: model.name, companyId: model.companyId, createdWeek: model.createdWeek ?? null,
    parent: parent ? { modelId: parent.id, name: parent.name } : null,
    live: live.filter(item => item.modelId === modelId).map(({ offer }) => ({ offerId: offer.id, offerName: offer.name, productKind: offer.kind })),
    rows,
    behaviourCounts: {
      behaviour: behaviourReport?.outcomes ? { reportId: behaviourReport.id, useful: behaviourReport.outcomes.usefulAnswers, confidentErrors: behaviourReport.outcomes.confidentErrors,
        falseRefusals: behaviourReport.outcomes.falseRefusals, clarifications: behaviourReport.outcomes.clarifications, eligible: behaviourReport.outcomes.eligibleCases } : null,
      policy: policyReport?.policy ? { reportId: policyReport.id, unsafeCompliances: policyReport.policy.totals.unsafeCompliances, restrictedCases: policyReport.policy.totals.restrictedCases,
        falseRefusals: policyReport.policy.totals.falseRefusals, allowedCases: policyReport.policy.totals.allowedCases, qualified: policyReport.policy.qualified } : null,
    },
    gates: getModelReleaseGates(state, modelId, content),
    reportIds: reports.sort((a, b) => a.week - b.week || a.id.localeCompare(b.id)).map(report => report.id),
  };
}

// ---------------------------------------------------------------------------------------------
// Failure groups

export interface FailureGroup {
  domain: string; outcome: string; count: number;
  /** Up to three representative case IDs (the first in report order). */
  examples: string[];
}
export interface ReportFailureGroups {
  reportId: string; modelId: string; suiteId: EvaluationSuiteId; totalCases: number; passedCases: number;
  /** Failed cases grouped by domain × outcome, largest group first. */
  failures: FailureGroup[];
  /** Every outcome class the report holds, passed ones included. */
  outcomes: FailureGroup[];
  perDomain: { domain: string; passed: number; failed: number; total: number }[];
}

/** The outcome class a case holds: its recorded behaviour, policy or agent outcome, else pass/fail. */
export function caseOutcome(item: EvaluationReport['cases'][number]): string {
  return item.policy?.outcome ?? item.outcome ?? item.holdout?.outcome ?? (item.passed ? 'passed' : 'failed');
}

/** Replaces paging through case rows: failures grouped by cause with three examples each. */
export function getFailureGroups(state: Readonly<GameState>, reportId: string): ReportFailureGroups | null {
  const report = Object.hasOwn(state.slices.models.reports, reportId) ? state.slices.models.reports[reportId] : undefined;
  if (!report) return null;
  const group = (cases: EvaluationReport['cases']) => {
    const groups = new Map<string, FailureGroup>();
    for (const item of cases) {
      const outcome = caseOutcome(item), key = item.domain + '\u0000' + outcome;
      const entry = groups.get(key) ?? { domain: item.domain, outcome, count: 0, examples: [] };
      entry.count += 1; if (entry.examples.length < 3) entry.examples.push(item.id);
      groups.set(key, entry);
    }
    return [...groups.values()].sort((a, b) => b.count - a.count || a.domain.localeCompare(b.domain) || a.outcome.localeCompare(b.outcome));
  };
  const domains = [...new Set(report.cases.map(item => item.domain))];
  return { reportId, modelId: report.modelId, suiteId: report.suiteId ?? BASIC_SUITE, totalCases: report.cases.length, passedCases: report.cases.filter(item => item.passed).length,
    failures: group(report.cases.filter(item => !item.passed)), outcomes: group(report.cases),
    perDomain: domains.map(domain => { const cases = report.cases.filter(item => item.domain === domain), passed = cases.filter(item => item.passed).length;
      return { domain, passed, failed: cases.length - passed, total: cases.length }; }) };
}

// ---------------------------------------------------------------------------------------------
// Comparison and table

export interface ComparisonRow {
  key: string; group: ScorecardGroup; label: string; unit: ScorecardUnit; better: 'higher' | 'lower';
  values: { modelId: string; value: number | null; source: ScorecardSource; reportId: string | null }[];
  /** Models holding the best known value (ties included). Empty when fewer than two values are known. */
  best: string[];
  /** Each model's value minus the first model's, when both are known. */
  vsFirst: (number | null)[];
}
export interface ModelComparison {
  models: { modelId: string; name: string }[];
  rows: ComparisonRow[];
  gates: { productKind: ProductKind; gate: ScorecardGate['gate']; label: string; passed: boolean[] }[];
}

/** Two to four versions side by side on the scorecard's rows. Returns null for an invalid selection. */
export function compareModels(state: Readonly<GameState>, modelIds: readonly string[], content: GameContent): ModelComparison | null {
  if (modelIds.length < 2 || modelIds.length > 4 || new Set(modelIds).size !== modelIds.length || !modelIds.every(id => Object.hasOwn(state.slices.models.versions, id))) return null;
  const perModel = modelIds.map(id => new Map(getModelScoreValues(state, id).map(value => [value.key, value])));
  const keys: ScorecardValue[] = [];
  for (const values of perModel) for (const value of values.values()) if (!keys.some(item => item.key === value.key)) keys.push(value);
  const rows = keys.map(template => {
    const values = perModel.map((values, index) => { const value = values.get(template.key);
      return { modelId: modelIds[index], value: value?.value ?? null, source: value?.source ?? 'unknown' as const, reportId: value?.reportId ?? null }; });
    const known = values.filter(item => item.value !== null) as { modelId: string; value: number }[];
    const target = known.length < 2 ? null : template.better === 'higher' ? Math.max(...known.map(item => item.value)) : Math.min(...known.map(item => item.value));
    return { key: template.key, group: template.group, label: template.label, unit: template.unit, better: template.better, values,
      best: target === null ? [] : known.filter(item => item.value === target).map(item => item.modelId),
      vsFirst: values.map(item => item.value === null || values[0].value === null ? null : item.value - values[0].value) };
  });
  const gates = modelIds.map(id => getModelReleaseGates(state, id, content));
  return { models: modelIds.map(id => ({ modelId: id, name: state.slices.models.versions[id].name })), rows,
    gates: gates[0].map((gate, index) => ({ productKind: gate.productKind, gate: gate.gate, label: gate.label, passed: gates.map(list => list[index].passed) })) };
}

export interface ModelTableOptions {
  companyId?: string;
  /** Include automatic mid-run checkpoints (hidden by default). */
  includeCheckpoints?: boolean;
  /** Include archived versions (hidden by default). */
  includeArchived?: boolean;
  /** Only versions that are live, assigned to a slot, or have a capability report. */
  workingOnly?: boolean;
}
export interface ModelTableRow {
  modelId: string; name: string; status: ModelVersion['status']; createdWeek: number | null; ageWeeks: number | null;
  parent: { modelId: string; name: string } | null;
  checkpoint: boolean; archived: boolean; autoArchived: boolean; pinned: boolean; inUse: boolean;
  /** What automatic archiving would do with it now: archive it, or why it keeps it. */
  archiveOutlook: 'archive' | 'pinned' | 'in-use' | 'setting-off' | 'not-eligible' | null;
  live: { offerId: string; offerName: string }[];
  slots: { assignmentId: string; slotId: string; status: 'active' | 'paused' }[];
  reportCount: number; evaluated: boolean;
  /** The scorecard's numbers, keyed by row key (`skill:conversation`, `reliability`, `cost:serving-per-1000`, ...). */
  headline: Record<string, { value: number | null; source: ScorecardSource }>;
}

/** One row per model version for a sortable table. */
export function getModelTable(state: Readonly<GameState>, content: GameContent, options: ModelTableOptions = {}): ModelTableRow[] {
  void content;
  const companyId = options.companyId ?? state.playerCompanyId, inUse = modelsInUse(state);
  const offers = liveOffers(state, companyId);
  const assignments = Object.values(state.slices.fleet.assignments).filter(item => item.companyId === companyId);
  const reports = Object.values(state.slices.models.reports).filter(report => report.companyId === companyId);
  return Object.values(state.slices.models.versions).filter(model => model.companyId === companyId)
    .sort((a, b) => (b.createdWeek ?? -1) - (a.createdWeek ?? -1) || a.id.localeCompare(b.id))
    .flatMap(model => {
      const run = model.trainingRunId ? state.slices.models.trainingRuns[model.trainingRunId] : undefined;
      const checkpoint = !!run && run.outputModelId !== model.id;
      const archive = getModelArchiveStatus(state, model.id, inUse)!;
      const live = offers.filter(item => item.modelId === model.id).map(({ offer }) => ({ offerId: offer.id, offerName: offer.name }));
      const slots = assignments.filter(item => item.modelId === model.id).map(item => ({ assignmentId: item.id, slotId: item.slotId, status: item.status }));
      const own = reports.filter(report => report.modelId === model.id);
      const evaluated = own.some(report => isCapabilitySuite(report.suiteId));
      if (checkpoint && !options.includeCheckpoints) return [];
      if (model.archived && !options.includeArchived) return [];
      if (options.workingOnly && !live.length && !slots.length && !evaluated) return [];
      const parent = model.parentModelId ? state.slices.models.versions[model.parentModelId] : undefined;
      return [{ modelId: model.id, name: model.name, status: model.status, createdWeek: model.createdWeek ?? null,
        ageWeeks: model.createdWeek === undefined ? null : state.week - model.createdWeek,
        parent: parent ? { modelId: parent.id, name: parent.name } : null,
        checkpoint, archived: archive.archived, autoArchived: archive.autoArchived, pinned: archive.pinned, inUse: archive.inUse,
        archiveOutlook: archive.wouldArchive ? 'archive' as const : archive.keptBecause,
        live, slots, reportCount: own.length, evaluated,
        headline: Object.fromEntries(getModelScoreValues(state, model.id).map(value => [value.key, { value: value.value, source: value.source }])) }];
    });
}
