import type { CompanyAmbitionId, CompanyAmbitionWeek, CompanyChapterProof, ResearchExperimentTerms } from '../contracts/company-progression';
import { isKnownOrRetired } from '../content/retired-ids';
import type { ChapterId } from '../contracts/strategic-variety';
import type { CommandPayload, GameContent, GameState } from '../contracts/types';
import { COMPANY_AMBITION_HISTORY_LIMIT, COMPANY_AMBITION_IDS, COMPANY_WORLDS, RESEARCH_PROGRAM_IDS } from '../content/company-progression';
import { CHAPTERS } from '../content/strategic-variety';
import { companyChapterEarnedWeek } from '../modules/progression-state';
import { experimentFeeId, getResearchProgramLevel } from '../modules/research-programs';
import { hasCompletedModelTraining } from '../modules/campaign-progress';
import { isCapabilitySuite } from '../modules/evaluation-classification';
import { isPaidChallengeReport } from '../modules/model-challenges';
import { canonicalEqual } from './canonical';
import { CHAPTER_WEEK_LIMIT } from './strategic-variety-validation';

function check(condition: unknown, message: string): asserts condition { if (!condition) throw new Error(message); }
function record(value: unknown, label: string): asserts value is Record<string, unknown> {
  check(!!value && typeof value === 'object' && !Array.isArray(value), label + ' must be a record.');
}
function keys(value: object, expected: readonly string[], label: string): void {
  check(Object.keys(value).sort().join() === [...expected].sort().join(), label + ' has unknown or missing fields.');
}
function integer(value: unknown, label: string, minimum = 0, maximum = Number.MAX_SAFE_INTEGER): asserts value is number {
  check(typeof value === 'number' && Number.isSafeInteger(value) && value >= minimum && value <= maximum, label + ' is outside its allowed range.');
}
function identifier(value: unknown, label: string): asserts value is string {
  check(typeof value === 'string' && value.length > 0 && value.length <= 160 && !/[\u0000-\u001f\u007f]/.test(value)
    && !['constructor', 'prototype', '__proto__'].includes(value), label + ' is invalid.');
}

export function assertCompanyProgressionCommand(payload: CommandPayload): void {
  if (payload.kind === 'cancel_research_experiment') {
    keys(payload, ['kind', 'experimentId'], 'Cancel systems experiment command');
    identifier(payload.experimentId, 'Experiment identity');
    return;
  }
  if (payload.kind !== 'start_research_experiment') return;
  keys(payload, ['kind', 'programId', 'modelId'], 'Systems experiment command');
  check(RESEARCH_PROGRAM_IDS.includes(payload.programId), 'Choose an authored systems research program.');
  identifier(payload.modelId, 'Experiment model');
}

function validateChapterProof(state: GameState, id: ChapterId, proof: CompanyChapterProof): void {
  record(proof, 'Background chapter proof');
  keys(proof, ['week', 'sourceKind', 'sourceId', 'modelId', 'reportIds', 'billedCents', 'fulfillmentBps', 'revenueCents', 'operatingExpenseCents',
    'efficient', 'efficiencyReason', 'efficiencyInstallationId', 'secondaryModelId'], 'Background chapter proof');
  integer(proof.week, 'Background chapter week', state.slices.campaign.progression!.activatedWeek + 1, state.week);
  identifier(proof.sourceId, 'Chapter service'); identifier(proof.modelId, 'Chapter model');
  const model = state.slices.models.versions[proof.modelId];
  check(model?.companyId === state.playerCompanyId && hasCompletedModelTraining(state, model), 'Background chapters require an owned, trained model.');
  check(['product', 'contract', 'commission'].includes(proof.sourceKind), 'Background chapter service type is invalid.');
  const source = proof.sourceKind === 'product' ? state.slices.products.offers[proof.sourceId]
    : proof.sourceKind === 'contract' ? state.slices.products.commercialContracts[proof.sourceId] : state.slices.campaign.systemsBriefs?.[proof.sourceId];
  check(source && (proof.sourceKind === 'commission' || 'companyId' in source && source.companyId === state.playerCompanyId), 'Background chapter service is missing or belongs to another company.');
  integer(proof.billedCents, 'Chapter paid work', 1); integer(proof.fulfillmentBps, 'Chapter delivery', 0, 10000);
  integer(proof.revenueCents, 'Chapter revenue'); integer(proof.operatingExpenseCents, 'Chapter expenses');
  check(typeof proof.efficient === 'boolean' && typeof proof.efficiencyReason === 'string' && proof.efficiencyReason.length <= 200
    && (!proof.efficient || proof.efficiencyReason.length > 0), 'Chapter efficiency evidence is malformed.');
  check(Array.isArray(proof.reportIds) && proof.reportIds.length >= 1 && proof.reportIds.length <= 2 && new Set(proof.reportIds).size === proof.reportIds.length, 'Chapter evaluation evidence is invalid.');
  const reports = proof.reportIds.map(reportId => {
    identifier(reportId, 'Chapter report'); const report = state.slices.models.reports[reportId];
    check(report?.modelId === model.id && report.companyId === state.playerCompanyId && isPaidChallengeReport(state, report, proof.week), 'Chapter evidence must be paid, completed work on the exact model.');
    return report;
  });
  check(reports.some(report => isCapabilitySuite(report.suiteId)), 'Chapter proof is missing a paid capability evaluation.');
  if (proof.efficiencyInstallationId !== null) {
    identifier(proof.efficiencyInstallationId, 'Efficiency installation');
    check(proof.sourceKind === 'product' && proof.efficiencyInstallationId.startsWith('efficiency:'), 'Only a product may use a paid efficiency installation.');
    const receipt = state.commandReceipts[proof.efficiencyInstallationId.slice('efficiency:'.length)];
    check(receipt?.status === 'accepted' && receipt.week < proof.week, 'Efficiency evidence has no accepted installation before service.');
    if (proof.secondaryModelId !== null) {
      identifier(proof.secondaryModelId, 'Efficiency secondary model');
      const secondary = state.slices.models.versions[proof.secondaryModelId];
      check(secondary?.companyId === state.playerCompanyId && secondary.id !== model.id, 'The efficiency route needs two distinct owned models.');
    }
  } else {
    check(proof.secondaryModelId === null, 'A secondary efficiency model has no paid route.');
  }
  // The chapter's thresholds judged this week when it settled; a saved row keeps the stored
  // efficiency flag and is not re-judged. Only the evidence each chapter names is checked.
  if (id === 'efficient-portfolio') check(proof.efficient, 'Background chapter proof contains an unmet requirement.');
  if (id === 'advanced-specialist' || id === 'frontier-lab') check(reports.some(report => report.suiteId === 'advanced-capabilities-1'), 'Background chapter proof contains an unmet requirement.');
  if (id === 'frontier-lab') check(model.family === 'frontier' && !!model.modelDesign, 'Background chapter proof contains an unmet requirement.');
}
function chapterSequence(state: GameState, id: ChapterId, rows: CompanyChapterProof[], requiredWeeks: number, complete: boolean): void {
  check(Array.isArray(rows) && rows.length <= requiredWeeks && (!complete || rows.length === requiredWeeks), 'Background chapter has the wrong number of qualifying weeks.');
  rows.forEach((row, index) => { validateChapterProof(state, id, row); if (index) check(row.week === rows[index - 1].week + 1, 'Background chapter weeks must be consecutive.'); });
}
/** A hard bound on the systems experiment archive; not a balance number. */
const EXPERIMENT_ARCHIVE_HARD_LIMIT = 1024;
const TERM_KEYS = ['version', 'stage', 'worldId', 'origin', 'chapterIds', 'feeCents', 'requiredWork', 'requiredStaff', 'concurrentSessions', 'minimumQualityBps',
  'minimumReliabilityBps', 'maximumServingMicroCUw', 'maximumMemoryMU', 'maximumLatencyBps', 'minimumRetentionBps', 'minimumVerifiedBps'] as const;
/** The protocol frozen when the experiment was funded: its shape, bounds and the saved
 * records it names. Today's fee and workload formula never re-prices it. */
function experimentTerms(state: GameState, terms: ResearchExperimentTerms, startedWeek: number): void {
  record(terms, 'Experiment terms'); keys(terms, TERM_KEYS, 'Experiment terms');
  check(terms.version === 1, 'Experiment cost or workload differs from its frozen protocol and earned benefits.');
  integer(terms.stage, 'Experiment stage', 1, 4);
  check(terms.worldId === state.slices.campaign.progression!.worldId && terms.origin === (state.slices.campaign.origin ?? 'garage'),
    'Experiment cost or workload differs from its frozen protocol and earned benefits.');
  check(Array.isArray(terms.chapterIds) && new Set(terms.chapterIds).size === terms.chapterIds.length
    && terms.chapterIds.every(id => isKnownOrRetired('chapters', id, Object.keys(CHAPTERS)) && (companyChapterEarnedWeek(state, id) ?? Number.MAX_SAFE_INTEGER) < startedWeek),
  'Experiment cost or workload differs from its frozen protocol and earned benefits.');
  for (const key of ['feeCents', 'requiredWork', 'requiredStaff', 'concurrentSessions', 'maximumServingMicroCUw', 'maximumMemoryMU', 'maximumLatencyBps'] as const)
    integer(terms[key], 'Experiment ' + key, 1);
  for (const key of ['minimumQualityBps', 'minimumReliabilityBps', 'minimumRetentionBps', 'minimumVerifiedBps'] as const) integer(terms[key], 'Experiment ' + key, 0, 10000);
}
function ambitionRow(state: GameState, row: CompanyAmbitionWeek): void {
  record(row, 'Company ambition evidence');
  keys(row, ['week', 'revenueCents', 'operatingExpenseCents', 'cashCents', 'baseCostCents', 'arrearsCents', 'serviceBps', 'efficientBilledCents',
    'privateBilledCents', 'verifiedBilledCents', 'hardwareDeliveries', 'hardwareRevenueCents', 'hardwareCostCents', 'programLevels', 'qualifiedAmbitions'], 'Company ambition evidence');
  for (const [key, value] of Object.entries(row)) if (key !== 'programLevels' && key !== 'qualifiedAmbitions') integer(value, 'Company ambition ' + key);
  integer(row.week, 'Company ambition week', state.slices.campaign.progression!.activatedWeek + 1, state.week);
  integer(row.serviceBps, 'Company ambition delivery', 0, 10000);
  // Each delivery is a saved hardware sale or appliance order of this company.
  const owned = (records: Record<string, { companyId: string }> | undefined) => Object.values(records ?? {}).filter(item => item.companyId === state.playerCompanyId).length;
  integer(row.hardwareDeliveries, 'Hardware deliveries', 0, owned(state.slices.compute.hardwareSales) + owned(state.slices.products.privateApplianceOrders));
  // Judged once, under the rules of the week it settled; saved in ambition order.
  check(Array.isArray(row.qualifiedAmbitions) && row.qualifiedAmbitions.every((id, index) => COMPANY_AMBITION_IDS.includes(id)
    && (!index || COMPANY_AMBITION_IDS.indexOf(id) > COMPANY_AMBITION_IDS.indexOf(row.qualifiedAmbitions[index - 1]))), 'Company ambition qualification is invalid.');
  record(row.programLevels, 'Company research evidence'); keys(row.programLevels, RESEARCH_PROGRAM_IDS, 'Company research evidence');
  for (const id of RESEARCH_PROGRAM_IDS) {
    integer(row.programLevels[id], 'Company research stage', 0, 4);
    check(row.programLevels[id] === getResearchProgramLevel(state, id, row.week), 'Company research credit is not backed by completed paid experiments.');
  }
  const legacy = state.slices.campaign.history.find(week => week.week === row.week);
  if (legacy) for (const field of ['revenueCents', 'operatingExpenseCents', 'cashCents', 'baseCostCents', 'arrearsCents'] as const)
    check(row[field] === legacy[field], 'Company ambition finances differ from the settled company ledger.');
}

export function validateCompanyProgressionState(state: GameState, content: GameContent): void {
  const progression = state.slices.campaign.progression;
  if (progression === undefined) return;
  record(progression, 'Connected company progression');
  keys(progression, ['version', 'activatedWeek', 'worldId', 'chapters', 'experiments', 'ambitionHistory', 'ambitions'], 'Connected company progression');
  check(progression.version === 1, 'Connected company progression does not belong to this campaign.');
  integer(progression.activatedWeek, 'Company progression boundary', 0, state.week);
  // The world is chosen once, when the progression starts, and kept: adding a world never moves a campaign.
  check(typeof progression.worldId === 'string' && Object.hasOwn(COMPANY_WORLDS, progression.worldId), 'Company world is not an authored world.');
  record(progression.chapters, 'Background chapters');
  check(Object.keys(progression.chapters).every(id => isKnownOrRetired('chapters', id, Object.keys(CHAPTERS))), 'Unknown background chapter.');
  for (const [id, track] of Object.entries(progression.chapters)) {
    record(track, 'Background chapter track'); keys(track, ['requiredWeeks', 'progress', 'achievement'], 'Background chapter track');
    integer(track.requiredWeeks, 'Background chapter required weeks', 1, CHAPTER_WEEK_LIMIT);
    chapterSequence(state, id as ChapterId, track.progress, track.requiredWeeks, false);
    if (track.achievement === null) { check(track.progress.length < track.requiredWeeks, 'A completed background chapter lost its achievement.'); continue; }
    record(track.achievement, 'Background chapter achievement'); keys(track.achievement, ['earnedWeek', 'proof'], 'Background chapter achievement');
    chapterSequence(state, id as ChapterId, track.achievement.proof, track.requiredWeeks, true);
    check(track.achievement.earnedWeek === track.achievement.proof.at(-1)?.week && canonicalEqual(track.progress, track.achievement.proof), 'Background chapter achievement differs from its earned proof.');
  }
  record(progression.experiments, 'Systems experiments');
  check(Object.keys(progression.experiments).length <= EXPERIMENT_ARCHIVE_HARD_LIMIT, 'Systems experiment archive is full.');
  check(Object.values(progression.experiments).filter(experiment => experiment.status === 'running').length <= 1, 'Only one systems experiment may run at a time.');
  const attempts = new Set<string>();
  const cancellations = new Set<string>();
  for (const [id, experiment] of Object.entries(progression.experiments)) {
    record(experiment, 'Systems experiment');
    keys(experiment, ['id', 'commandId', 'programId', 'companyId', 'modelId', 'modelFingerprint', 'baselineReportId', 'startedWeek', 'terms',
      'completedWork', 'physicalWork', 'completedStaff', 'grants', 'status', 'completedWeek', 'availableWeek', 'passed', 'lastBottleneck',
      ...(experiment.status === 'cancelled' ? ['cancellation'] : [])], 'Systems experiment');
    identifier(id, 'Experiment identity'); identifier(experiment.commandId, 'Experiment command');
    check(experiment.id === id && id === 'systems-experiment:' + experiment.commandId && experiment.companyId === state.playerCompanyId, 'Experiment identity or owner changed.');
    check(RESEARCH_PROGRAM_IDS.includes(experiment.programId), 'Unknown research program.');
    integer(experiment.startedWeek, 'Experiment funding week', progression.activatedWeek + 1, state.week);
    const receipt = state.commandReceipts[experiment.commandId];
    check(receipt?.status === 'accepted' && receipt.week === experiment.startedWeek, 'Experiment has no accepted funding command.');
    if (experiment.status === 'cancelled') {
      const cancellation = experiment.cancellation;
      record(cancellation, 'Experiment cancellation');
      keys(cancellation, ['commandId', 'week'], 'Experiment cancellation');
      identifier(cancellation.commandId, 'Experiment cancellation command');
      integer(cancellation.week, 'Experiment cancellation week', experiment.startedWeek + 1, state.week);
      const cancelled = state.commandReceipts[cancellation.commandId];
      check(cancelled?.status === 'accepted' && cancelled.week === cancellation.week && !cancellations.has(cancellation.commandId),
        'Experiment has no unique accepted cancellation command.');
      cancellations.add(cancellation.commandId);
    }
    const model = state.slices.models.versions[experiment.modelId], report = state.slices.models.reports[experiment.baselineReportId];
    // The fingerprint was taken when the experiment was funded; the rules compare it again on completion.
    check(model?.companyId === state.playerCompanyId && typeof experiment.modelFingerprint === 'string' && /^[0-9a-f]{8,128}$/.test(experiment.modelFingerprint),
      'Experiment model differs from the funded immutable candidate.');
    check(report?.companyId === state.playerCompanyId && report.modelId === model.id && isCapabilitySuite(report.suiteId) && isPaidChallengeReport(state, report, experiment.startedWeek - 1), 'Experiment baseline is not an earlier completed paid capability evaluation.');
    const terms = experiment.terms;
    experimentTerms(state, terms, experiment.startedWeek);
    const firstChapter = companyChapterEarnedWeek(state, 'first-product');
    check(firstChapter !== null && firstChapter < experiment.startedWeek, 'Experiment lacks earned applied-research access.');
    check(getResearchProgramLevel(state, experiment.programId, experiment.startedWeek) === experiment.terms.stage - 1, 'Experiment skipped a paid research stage.');
    if (experiment.terms.stage === 4) check((companyChapterEarnedWeek(state, 'frontier-lab') ?? Number.MAX_SAFE_INTEGER) < experiment.startedWeek
      || Object.values(progression.ambitions).some(ambition => ambition.earnedWeek < experiment.startedWeek), 'Frontier experiment lacks an earned company testbed.');
    const key = experiment.programId + ':' + experiment.terms.stage + ':' + experiment.modelFingerprint;
    check(!attempts.has(key), 'An exact systems experiment was rerolled.'); attempts.add(key);
    const fee = state.slices.company.ledger.find(entry => entry.id === experimentFeeId(id));
    check(state.slices.company.postedFacts[experimentFeeId(id)], 'Experiment entry cost has not been posted.');
    if (fee) check(fee.sourceId === id && fee.companyId === experiment.companyId && fee.week === experiment.startedWeek && fee.kind === 'expense' && fee.category === 'operating'
      && fee.amountCents === terms.feeCents && fee.paidCents === terms.feeCents && fee.unpaidCents === 0, 'Experiment entry cost has not been paid exactly once.');
    integer(experiment.completedWork, 'Experiment compute', 0, terms.requiredWork); integer(experiment.completedStaff, 'Experiment staff', 0, terms.requiredStaff);
    integer(experiment.physicalWork, 'Experiment physical work');
    check(Array.isArray(experiment.grants) && experiment.grants.length <= 2048, 'Experiment grant evidence is invalid or unbounded.');
    const lastGrantWeek = experiment.cancellation ? experiment.cancellation.week - 1 : experiment.completedWeek ?? state.week;
    let work = 0, physical = 0, staff = 0;
    experiment.grants.forEach((grant, index) => {
      record(grant, 'Experiment resource grant'); keys(grant, ['week', 'work', 'physicalWork', 'staff'], 'Experiment resource grant');
      integer(grant.week, 'Experiment grant week', experiment.startedWeek, lastGrantWeek);
      integer(grant.work, 'Experiment granted work'); integer(grant.physicalWork, 'Experiment physical grant'); integer(grant.staff, 'Experiment staff grant');
      check((grant.work > 0 || grant.staff > 0) && (grant.work > 0 ? grant.physicalWork > 0 : grant.physicalWork === 0), 'Experiment work must have real resource grants.');
      if (index) check(grant.week > experiment.grants[index - 1].week, 'Experiment grant weeks are duplicated or out of order.');
      work += grant.work; physical += grant.physicalWork; staff += grant.staff;
    });
    check(work === experiment.completedWork && physical === experiment.physicalWork && staff === experiment.completedStaff, 'Experiment progress was not earned by resource grants.');
    check(typeof experiment.lastBottleneck === 'string' && experiment.lastBottleneck.length <= 400, 'Experiment status message is invalid.');
    const finished = experiment.completedWork === terms.requiredWork && experiment.completedStaff === terms.requiredStaff;
    if (experiment.status === 'complete') {
      integer(experiment.completedWeek, 'Experiment completion', experiment.startedWeek, state.week);
      check(finished && experiment.availableWeek === experiment.completedWeek + 1 && experiment.grants.at(-1)?.week === experiment.completedWeek,
        'Experiment completion lacks its full paid compute and staff work.');
      // Judged against the frozen constraints when the work completed; the result is history.
      check(typeof experiment.passed === 'boolean', 'Experiment result differs from the model and frozen constraints.');
    } else check((experiment.status === 'running' || experiment.status === 'cancelled') && !finished
      && experiment.completedWeek === null && experiment.availableWeek === null && experiment.passed === null, 'Unfinished experiment contains unearned results.');
  }
  check(Array.isArray(progression.ambitionHistory) && progression.ambitionHistory.length <= COMPANY_AMBITION_HISTORY_LIMIT, 'Company ambition history is unbounded.');
  progression.ambitionHistory.forEach((row, index) => { ambitionRow(state, row); if (index) check(row.week > progression.ambitionHistory[index - 1].week, 'Company ambition weeks are not increasing.'); });
  record(progression.ambitions, 'Company ambitions');
  for (const [id, achievement] of Object.entries(progression.ambitions)) {
    check(COMPANY_AMBITION_IDS.includes(id as CompanyAmbitionId), 'Unknown company ambition.');
    record(achievement, 'Company ambition achievement'); keys(achievement, ['earnedWeek', 'requiredWeeks', 'proof'], 'Company ambition achievement');
    integer(achievement.requiredWeeks, 'Company ambition required weeks', 1, COMPANY_AMBITION_HISTORY_LIMIT);
    check(Array.isArray(achievement.proof) && achievement.proof.length === achievement.requiredWeeks, 'Company ambition has incomplete evidence.');
    achievement.proof.forEach((row, index) => {
      ambitionRow(state, row);
      check(row.qualifiedAmbitions.includes(id as CompanyAmbitionId) && (!index || row.week === achievement.proof[index - 1].week + 1), 'Company ambition proof includes a failed or nonconsecutive week.');
    });
    check(achievement.earnedWeek === achievement.proof.at(-1)?.week, 'Company ambition award date differs from its proof.');
  }
}
