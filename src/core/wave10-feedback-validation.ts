import { FEEDBACK_CONSENTS, FEEDBACK_RULES as RULES, FEEDBACK_SAMPLING } from '../content/wave10-feedback';
import type { CommandPayload, Deployment, GameContent, GameState } from '../contracts/types';
import type { FeedbackPaidUsage, FeedbackRowReason, FeedbackStudy, FeedbackWeekReceipt } from '../contracts/wave10-feedback';
import { feedbackPaidUsage, feedbackResearchReady, feedbackWeekSourceId } from '../modules/feedback';
import { inheritedModelRights } from '../modules/model-runtime';
import { activeEfficiency } from '../modules/product-efficiency';
import { canonicalEqual } from './canonical';
import { checkedAdd, checkedInteger, mulDiv } from './math';
import { MARKET_HARD_LIMITS } from './wave2-market-validation';

/** Study protocols this build can read. A new protocol is added here; an old one is never removed. */
export const SUPPORTED_FEEDBACK_PROTOCOLS: readonly string[] = [RULES.protocol];
/** Save-size limits, not balance: the live rules (four weeks, 25 cases a week, 100 per study,
 * 8 studies per product, 16 per company) are enforced when a study starts and each week is
 * sampled. Validation refuses only what no version of those rules could have stored. */
export const FEEDBACK_HARD_LIMITS = { studies: 256, studiesPerProduct: 64, casesPerStudy: 10_000, weeksPerStudy: 52 } as const;

const check = (condition: unknown, message: string): void => { if (!condition) throw new Error(message); };
const same = (a: unknown, b: unknown) => canonicalEqual(a, b);
const record = (value: unknown, label: string): void => check(!!value && typeof value === 'object' && !Array.isArray(value), `${label} must be a record.`);
function identifier(value: unknown, label: string): void {
  check(typeof value === 'string' && value.length > 0 && value.length <= 160 && !/[\u0000-\u001f\u007f]/.test(value)
    && !['__proto__', 'prototype', 'constructor'].includes(value), `${label} is invalid.`);
}

export function assertFeedbackCommand(payload: CommandPayload): void {
  if (payload.kind === 'start_feedback_study') {
    identifier(payload.productId, 'Feedback product');
    check(FEEDBACK_SAMPLING.some(item => item.id === payload.sampling), 'Feedback sampling method is invalid.');
    check(FEEDBACK_CONSENTS.some(item => item.id === payload.consent), 'Feedback consent scope is invalid.');
  } else if (payload.kind === 'cancel_feedback_study') identifier(payload.studyId, 'Feedback study');
}

/** Paid release operations replace live deployment objects; their admitted receipts remain. */
function assertDeployment(deployment: Deployment, study: FeedbackStudy, state: GameState, content: GameContent, capturedWeek: number, serving: boolean): void {
  record(deployment, 'Frozen feedback deployment');
  for (const value of [deployment.id, deployment.companyId, deployment.productId, deployment.modelId]) identifier(value, 'Feedback deployment identity');
  for (const value of [deployment.startedWeek, deployment.requiredStaff, deployment.completedStaff]) checkedInteger(value, 'Feedback deployment work');
  check(deployment.companyId === study.companyId && deployment.productId === study.productId && deployment.startedWeek <= capturedWeek
    && state.slices.models.versions[deployment.modelId]?.companyId === study.companyId && deployment.completedStaff <= deployment.requiredStaff
    && ['building', 'ready', 'active'].includes(deployment.status), 'Frozen feedback deployment ownership, chronology or work is invalid.');
  check(typeof deployment.lastBottleneck === 'string' && deployment.lastBottleneck.length <= 2000
    && !/[\u0000-\u001f\u007f]/.test(deployment.lastBottleneck), 'Frozen feedback deployment explanation is invalid.');
  if (deployment.readyWeek !== null) {
    checkedInteger(deployment.readyWeek, 'Feedback deployment availability');
    check(deployment.readyWeek >= deployment.startedWeek && deployment.completedStaff === deployment.requiredStaff,
      'Feedback deployment became available before paid deployment work finished.');
  }
  check(deployment.status === 'building' ? deployment.readyWeek === null : deployment.readyWeek !== null, 'Feedback deployment status and availability disagree.');
  if (serving) check(deployment.status === 'active' && deployment.readyWeek !== null && deployment.readyWeek <= capturedWeek,
    'Feedback collected paid responses from an unavailable deployment.');
  if (deployment.scenarioStart) {
    check(deployment.companyId !== state.playerCompanyId && !!state.slices.markets.rivals[deployment.companyId]
      && deployment.startedWeek === 0 && deployment.readyWeek === 0 && deployment.requiredStaff === 0,
    'Feedback source invented an unpaid scenario deployment.');
  } else {
    check(deployment.requiredStaff > 0, 'Feedback source changed its paid deployment requirement.');
    if (deployment.id.startsWith('deployment:')) {
      const command = state.commandReceipts[deployment.id.slice('deployment:'.length)];
      check(command?.status === 'accepted' && command.week === deployment.startedWeek, 'Feedback source has no admitted ordinary deployment command.');
    } else {
      const rollback = deployment.id.startsWith('rollback-deployment:'), prefix = rollback ? 'rollback-deployment:' : 'prepared-deployment:';
      check(deployment.id.startsWith(prefix), 'Feedback source deployment identity is unsupported.');
      const release = state.slices.products.preparedReleases?.[deployment.id.slice(prefix.length)];
      const work = rollback ? release?.rollback : release;
      check(release?.companyId === study.companyId && release.productId === study.productId && work
        && deployment.modelId === (rollback ? release.sourceModelId : release.candidateModelId)
        && deployment.startedWeek === work.startedWeek && deployment.readyWeek === work.cutoverWeek
        && (rollback ? release.rollback?.restoredDeploymentId === deployment.id : release.candidateDeploymentId === deployment.id),
      'Feedback source lacks its paid prepared-handover or rollback receipt.');
    }
  }
  const live = state.slices.products.deployments[deployment.id];
  if (live) check(live.companyId === deployment.companyId && live.productId === deployment.productId && live.modelId === deployment.modelId
    && live.startedWeek === deployment.startedWeek && live.requiredStaff === deployment.requiredStaff && live.completedStaff >= deployment.completedStaff
    && (deployment.readyWeek === null || live.readyWeek === deployment.readyWeek), 'Frozen feedback deployment differs from its still-live immutable identity.');
}

function assertPaidUsage(usage: FeedbackPaidUsage, row: FeedbackWeekReceipt, study: FeedbackStudy, state: GameState): void {
  record(usage, 'Feedback paid usage');
  for (const value of [usage.paidAccounts, usage.paidRequestedExchanges, usage.paidRequestedWork, usage.paidExecutedWork,
    usage.paidCompletedExchanges, usage.errorBps, usage.confidentErrorBps, usage.falseRefusalBps, usage.billedCents]) checkedInteger(value, 'Feedback paid usage quantity');
  check(usage.errorBps <= 10000 && usage.confidentErrorBps <= usage.errorBps && usage.falseRefusalBps <= 10000,
    'Feedback behavior must use the bounded actual serving meter.');
  if (usage.guardrail !== undefined) {
    const captured = usage.guardrail;
    record(captured, 'Feedback runtime guardrail');
    check(Object.keys(captured).sort().join() === ['installationId', 'profile', 'bindingFingerprint', 'checkingApplied', 'baselineFalseRefusalBps', 'addedFalseRefusalBps'].sort().join(),
      'Feedback runtime attribution contains an unknown or missing field.');
    identifier(captured.installationId, 'Feedback guardrail installation');
    check(['balanced', 'strict'].includes(captured.profile) && typeof captured.checkingApplied === 'boolean', 'Feedback guardrail profile or checking state is invalid.');
    const installation = state.slices.products.runtimeGuardrails?.[captured.installationId];
    check(installation && installation.companyId === study.companyId && installation.productId === study.productId
      && installation.profile === captured.profile && installation.bindingFingerprint === captured.bindingFingerprint
      && installation.availableWeek !== null && installation.availableWeek <= row.week && installation.audit
      && installation.binding.primary.modelId === row.observedModelId
      && (installation.binding.secondary?.modelId ?? null) === row.routingModelId,
    'Feedback runtime attribution lacks its exact available model and routed checker.');
    checkedInteger(captured.baselineFalseRefusalBps); checkedInteger(captured.addedFalseRefusalBps);
    // The captured rates are the model and profile effects in force that week: bounded and summed, not re-derived.
    const baseline = captured.baselineFalseRefusalBps, added = captured.addedFalseRefusalBps;
    check(baseline <= 10000 && (captured.checkingApplied || added === 0) && added <= Math.max(0, 10000 - usage.errorBps - baseline)
      && usage.falseRefusalBps === baseline + added && (usage.paidCompletedExchanges === 0 || captured.checkingApplied),
    'Feedback runtime false refusals do not match the frozen benign checker effect.');
  }
  // Every requested exchange costs work, so requested work bounds the exchanges.
  check(usage.paidAccounts <= 6 * MARKET_HARD_LIMITS.segmentAccounts && usage.paidRequestedExchanges <= usage.paidRequestedWork
    && usage.paidExecutedWork <= usage.paidRequestedWork && usage.paidCompletedExchanges <= usage.paidRequestedExchanges,
  'Feedback paid demand exceeds its finite market, requested work, or completed paid exchanges.');
  check(usage.paidCompletedExchanges === (usage.paidRequestedWork > 0 ? mulDiv(usage.paidExecutedWork, usage.paidRequestedExchanges, usage.paidRequestedWork) : 0),
    'Feedback completed exchanges must come from actual paid execution, not trials or requested demand.');
  if (usage.paidAccounts === 0) {
    check(usage.invoiceId === null && usage.paidRequestedExchanges === 0 && usage.paidRequestedWork === 0 && usage.paidExecutedWork === 0 && usage.billedCents === 0,
      'An unpaid feedback week cannot contain a customer invoice, paid demand, or paid execution.');
  } else {
    check(usage.paidRequestedExchanges > 0 && usage.paidRequestedWork > 0 && usage.invoiceId === `invoice:${study.productId}:${row.week}`
      && state.slices.company.postedFacts[usage.invoiceId] === true, 'Feedback paid service has no settled product invoice provenance.');
    const invoice = state.slices.products.invoices.find(item => item.id === usage.invoiceId);
    if (invoice) check(invoice.companyId === study.companyId && invoice.productId === study.productId && invoice.week === row.week
      && invoice.accounts === usage.paidAccounts && invoice.amountCents === usage.billedCents,
    'Feedback paid usage disagrees with the retained customer invoice.');
    const fact = state.slices.company.ledger.find(item => item.id === usage.invoiceId);
    if (fact) check(fact.companyId === study.companyId && fact.week === row.week && fact.category === 'revenue'
      && fact.kind === 'receipt' && fact.amountCents === usage.billedCents, 'Feedback invoice differs from its settled money fact.');
  }
  const latest = state.slices.products.lastUsage[study.productId];
  if (latest?.week === row.week) check(same(usage, feedbackPaidUsage(latest, study.productId, row.week)),
    'Feedback changed this week’s actual paid usage or imported trial traffic.');
  const cost = state.slices.compute.costReports?.[study.companyId]?.find(item => item.week === row.week);
  if (cost) {
    const requestId = `serve:${study.productId}`, request = cost.resources.requests.find(item => item.id === requestId);
    const grant = cost.resources.computeGrants.find(item => item.requestId === requestId);
    check(usage.paidExecutedWork === Math.min(grant?.hardwareEffectiveCUw ?? 0, usage.paidRequestedWork)
      && (usage.paidExecutedWork === 0 || request?.category === 'serving' && request.companyId === study.companyId
        && request.taskId === study.productId && request.normalizedWorkCUw >= usage.paidRequestedWork),
    'Feedback work differs from the retained ordinary paid serving grant.');
  }
}

function assertWeek(row: FeedbackWeekReceipt, index: number, study: FeedbackStudy, state: GameState, content: GameContent): void {
  record(row, 'Feedback weekly receipt'); checkedInteger(row.week, 'Feedback receipt week');
  for (const value of [row.sourceId, row.observedDeploymentId, row.observedModelId]) identifier(value, 'Feedback weekly source');
  check(row.week === study.startedWeek + index && row.week <= state.week && row.week <= study.endsWeek
    && row.sourceId === feedbackWeekSourceId(study.companyId, study.productId, row.week),
  'Feedback source identity must describe one prospective company, product and calendar week.');
  const deployment = row.observedDeployment, observedModel = state.slices.models.versions[row.observedModelId];
  assertDeployment(deployment, study, state, content, row.week, (row.paidUsage?.paidExecutedWork ?? 0) > 0);
  check(deployment.id === row.observedDeploymentId && deployment.modelId === row.observedModelId
    && observedModel?.companyId === study.companyId && (observedModel.createdWeek ?? 0) <= row.week,
  'Feedback observed a foreign, missing, or unavailable source model.');
  if (row.routingModelId !== null) {
    identifier(row.routingModelId, 'Feedback routed source'); const routeModel = state.slices.models.versions[row.routingModelId];
    check(routeModel?.companyId === study.companyId && (routeModel.createdWeek ?? 0) <= row.week
      && inheritedModelRights(state, routeModel.id, content).hosted, 'Feedback routing source is foreign, unavailable, or lacks hosted-use rights.');
  }
  if (row.week === state.week) {
    const product = state.slices.products.offers[study.productId];
    check(product.deploymentId === row.observedDeploymentId && row.routingModelId === (activeEfficiency(state, study.productId, 'routing')?.secondaryModelId ?? null),
      'Feedback weekly source differs from the actual current deployment or routing model.');
  }
  assertPaidUsage(row.paidUsage, row, study, state);
  for (const value of [row.servedAccounts, row.consentAccounts, row.negativeCandidates]) checkedInteger(value, 'Feedback consent quantity');
  record(row.outcomes, 'Feedback case outcomes');
  for (const value of [row.outcomes.cases, row.outcomes.useful, row.outcomes.confidentError, row.outcomes.falseRefusal, row.outcomes.clarification]) checkedInteger(value, 'Feedback outcome count');
  const sourceMatches = row.observedDeploymentId === study.sourceDeploymentId && row.observedModelId === study.sourceModelId
    && !study.weeks.slice(0, index).some(previous => previous.reason === 'source-changed');
  // The opt-in and sampling rates of the week are history: the counts are bounded by the paid
  // service they came from, and the reason follows from the stored counts.
  const usage = row.paidUsage, cases = row.outcomes.cases;
  const noService = usage.paidExecutedWork === 0 || usage.paidCompletedExchanges === 0 || usage.paidAccounts === 0;
  const reason: FeedbackRowReason = !sourceMatches ? 'source-changed' : noService ? 'no-paid-service' : row.consentAccounts === 0 ? 'no-consent-cases' : cases === 0 ? 'no-negative-cases' : 'sampled';
  check(row.servedAccounts <= usage.paidAccounts && (usage.paidExecutedWork > 0 || row.servedAccounts === 0) && row.consentAccounts <= row.servedAccounts
    && row.negativeCandidates <= usage.paidCompletedExchanges && row.reason === reason && (sourceMatches || cases === 0)
    && cases <= usage.paidCompletedExchanges && (study.sampling !== 'failure-focused' || cases <= row.negativeCandidates),
  'Feedback cases do not reconcile with the fixed opt-in cohort, sampling choice, or paid service.');
  check(cases <= row.consentAccounts
    && cases === row.outcomes.useful + row.outcomes.confidentError + row.outcomes.falseRefusal + row.outcomes.clarification,
  'Feedback counts exceed their finite weekly cohort or do not sum to the sampled cases.');
}

/** Validate immutable paid evidence; collection itself creates no packet or model improvement. */
export function assertWave10Feedback(state: GameState, content: GameContent): void {
  const collection = state.slices.data.feedbackStudies; if (collection === undefined) return;
  record(collection, 'Customer feedback studies'); const entries = Object.entries(collection);
  check(entries.length <= FEEDBACK_HARD_LIMITS.studies, 'Feedback history exceeds its supported bound.');
  const byProduct = new Map<string, number>(), collecting = new Set<string>(), sources = new Set<string>();
  for (const [key, study] of entries) {
    record(study, 'Feedback study');
    for (const value of [key, study.id, study.companyId, study.productId, study.sourceDeploymentId, study.sourceModelId]) identifier(value, 'Feedback identity');
    check(key === study.id && key.startsWith('feedback-study:') && SUPPORTED_FEEDBACK_PROTOCOLS.includes(study.protocol), 'Feedback study identity or protocol is invalid.');
    const receipt = state.commandReceipts[key.slice('feedback-study:'.length)], product = state.slices.products.offers[study.productId];
    checkedInteger(study.startedWeek, 'Feedback start'); checkedInteger(study.endsWeek, 'Feedback calendar end');
    check(receipt?.status === 'accepted' && receipt.week === study.startedWeek && product?.companyId === study.companyId
      && ['basic-chat', 'developer-api'].includes(study.productKind) && product.kind === study.productKind
      && study.startedWeek >= product.createdWeek && study.startedWeek <= state.week
      && study.endsWeek >= study.startedWeek && study.endsWeek - study.startedWeek < FEEDBACK_HARD_LIMITS.weeksPerStudy
      && feedbackResearchReady(state, study.companyId, study.startedWeek), 'Feedback lacks an admitted command, available R5 research, owned public product, or fixed prospective window.');
    const source = state.slices.models.versions[study.sourceModelId], deployment = study.sourceDeployment;
    assertDeployment(deployment, study, state, content, study.startedWeek, true);
    check(source?.companyId === study.companyId && deployment.id === study.sourceDeploymentId && deployment.modelId === study.sourceModelId
      // Frozen when the study opened; the model's own stored identity guards the model itself.
      && typeof study.sourceModelFingerprint === 'string' && /^[a-f0-9]{8}$/.test(study.sourceModelFingerprint)
      && inheritedModelRights(state, study.sourceModelId, content).hosted, 'Feedback source deployment, frozen model identity or hosted rights changed.');
    check(FEEDBACK_SAMPLING.some(item => item.id === study.sampling) && FEEDBACK_CONSENTS.some(item => item.id === study.consent)
      && ['collecting', 'closed'].includes(study.status) && typeof study.endedEarly === 'boolean', 'Feedback sampling, consent or status is invalid.');
    check(typeof study.lastBottleneck === 'string' && study.lastBottleneck.length <= 2000 && !/[\u0000-\u001f\u007f]/.test(study.lastBottleneck), 'Feedback explanation is invalid.');
    const windowWeeks = study.endsWeek - study.startedWeek + 1;
    check(Array.isArray(study.weeks) && study.weeks.length <= windowWeeks, 'Feedback weekly history is invalid or excessive.');
    byProduct.set(study.productId, (byProduct.get(study.productId) ?? 0) + 1);
    check(byProduct.get(study.productId)! <= FEEDBACK_HARD_LIMITS.studiesPerProduct, 'This product has excessive feedback study history.');
    if (study.status === 'collecting') {
      check(!collecting.has(study.productId), 'A product has multiple open feedback studies.'); collecting.add(study.productId);
      check(!study.endedEarly && study.closedWeek === null && study.reviewableWeek === null && study.endCommandId === null
        && state.week < study.endsWeek && study.weeks.length === state.week - study.startedWeek + 1, 'An open feedback study changed its finite window or acquired early review availability.');
    } else {
      checkedInteger(study.closedWeek!, 'Feedback close'); checkedInteger(study.reviewableWeek!, 'Feedback availability');
      check(study.closedWeek! >= study.startedWeek && study.closedWeek! <= study.endsWeek && study.closedWeek! <= state.week
        && study.reviewableWeek === study.closedWeek! + 1, 'Feedback report violates its next-boundary review availability.');
      if (study.endedEarly) {
        identifier(study.endCommandId, 'Feedback early-end command'); const end = state.commandReceipts[study.endCommandId!];
        check(study.endCommandId !== key.slice('feedback-study:'.length) && end?.status === 'accepted' && end.week === study.closedWeek
          && study.weeks.length === study.closedWeek! - study.startedWeek, 'Early-ended feedback lacks its command or collected cases after closure.');
      } else check(study.endCommandId === null && study.closedWeek === study.endsWeek && study.weeks.length === windowWeeks,
        'Completed feedback must preserve all four calendar receipts.');
    }
    let cases = 0, negatives = 0;
    for (const [index, row] of study.weeks.entries()) {
      assertWeek(row, index, study, state, content);
      check(!sources.has(row.sourceId), 'The same product-week feedback was collected twice.'); sources.add(row.sourceId);
      cases = checkedAdd(cases, row.outcomes.cases); negatives = checkedAdd(negatives, row.outcomes.cases - row.outcomes.useful);
    }
    checkedInteger(study.totalCases, 'Feedback total cases'); checkedInteger(study.totalNegativeCases, 'Feedback negative cases');
    check(study.totalCases === cases && study.totalNegativeCases === negatives && cases <= FEEDBACK_HARD_LIMITS.casesPerStudy,
      'Feedback totals changed from their finite paid weekly receipts.');
  }
}
