import { servingModelBinding } from './serving-model-binding';
import { basicChatOpeningBlocker, scheduledBasicChatOpening } from './basic-chat-opening';
import { ordinaryCharterDesignAt, studioTrainedDesignAt } from './studio-charter-training';
import { characterForecast, characterRangeBps } from './studio-character';
import { isModelChallengeSuite, validateModelChallengeAdmission, createModelChallengeAdmission } from './model-challenges';
import { DEVELOPMENT_PLAN_COMMANDS } from '../contracts/development-plans';
import { applyDevelopmentCommand, quoteDevelopmentCommand, validateDevelopmentCommand, limitDevelopmentRequests } from './development-plans';
import { formatWorkPoints } from './workforce-points';
import { trainingEvidenceFingerprint } from './replay-curriculum';
import type { DomainModule, DomainResult, GameCommand, GameContent, GameState, ModelVersion, ModuleContext, Rejection, TrainingRun, WorkRequest } from '../contracts/types';
import { isActiveLabJob } from '../contracts/wave1';
import { checkedAdd, formatUnits, mulDiv } from '../core/math';
import { DATA_COMMANDS, applyDataCommand, quoteDataCommand, validateDataCommand } from './lab-data';
import { resolveFleetData } from './operational-logs';
import { SYNTHETIC_COMMANDS, advanceSyntheticJobs, applySyntheticCommand, commitSyntheticJobs, quoteSyntheticCommand, resolveSyntheticJobs, syntheticRequests, validateSyntheticCommand } from './synthetic-data';
import { BASIC_SUITE, createEvaluationReport, evaluationSuite } from './lab-evaluation';
import { FRONTIER_EVALUATION_SUITE } from '../content/frontier-evaluation';
import { createFrontierEvaluationAdmission, validateFrontierEvaluationAdmission } from './frontier-evaluation';
import { createWorkloadEvaluationAdmission, isWorkloadEvaluationSuite, validateWorkloadEvaluationAdmission } from './workload-evaluation';
import { buildTrainingPlan, corpusFromPackets, expectedTrainingOutcome, getTrainingPreview, trainingImprovementRejection, validateTrainingOptions } from './lab-planner';
import { hasResearch } from './research';
import { MODEL_APPLICATION_COMMANDS, advanceModelApplications, applyModelApplication, modelApplicationRequests, quoteModelApplication, resolveModelApplications, trainingSupervision, validateModelApplication } from './applied-research';
import { modelExecutionHints } from './model-runtime';
import { createIndependentHoldoutAdmission, INDEPENDENT_HOLDOUT_ADMISSION_MESSAGE } from './independent-holdouts';
import { createPolicyHoldoutAdmission, POLICY_HOLDOUT_ADMISSION_MESSAGE } from './policy-holdouts';
import { FEEDBACK_COMMANDS, applyFeedbackCommand, quoteFeedbackCommand, resolveFeedback, validateFeedbackCommand } from './feedback';
import { FEEDBACK_REVIEW_COMMANDS, advanceFeedbackReviews, applyFeedbackReviewCommand, commitFeedbackReviews, feedbackReviewRequests, quoteFeedbackReviewCommand, resolveFeedbackReviews, validateFeedbackReviewCommand } from './feedback-review';
import { stampModelIdentity } from '../core/model-identity';
import { studioModelResidentMU } from './studio-curriculum';
import { teacherWorkPending, trainingWorkBeforeTeacher } from './studio-teacher';
import { manualModelOfflineReason } from './world-model-availability';
import { CHARACTER_TEST_BASELINE_MESSAGE, createCharacterTestAdmission, finishCharacterTest, isStudioCharacterSuite } from './studio-character-test';
import { applyStudioQuirk, getRevealedStudioQuirk, inheritedStudioQuirk, resolveStudioCustomerReveals, revealStudioQuirk } from './studio-quirks';
import { isCapabilitySuite } from './evaluation-classification';
import { ADVANCED_EVALUATION_SUITE } from '../content/advanced-skills';
import { resolveStudioOverTraining } from './studio-experimental-design';
import { commitExperimentLogs, experimentLogsPending } from './experiments';
import { STUDIO_MODEL_EXPERIMENT_COMMANDS, advanceStudioModelExperiments, applyStudioModelExperiment, quoteStudioModelExperiment,
  resolveStudioModelExperiments, studioModelExperimentRequests, validateStudioModelExperiment } from './studio-model-experiments';
import { SANDBOX_COMMANDS, advanceSandboxRuns, applySandboxCommand, quoteSandboxCommand, resolveSandboxRuns, sandboxRequests, validateSandboxCommand } from './sandbox-runs';
import { mintIntegrityCases, pendingIntegrityCases } from './world-integrity-cases';
import { applyLabJobCancellation, labJobCancellationIssue } from './lab-job-cancellation';
import { applyModelLibraryCommand, MODEL_LIBRARY_COMMANDS, quoteModelLibraryCommand, validateModelLibraryCommand } from './model-library';
import { applyAutomaticArchive, applyModelHousekeepingCommand, MODEL_HOUSEKEEPING_COMMANDS, quoteModelHousekeepingCommand, validateModelHousekeepingCommand } from './model-housekeeping';
export { finiteOutcome } from './lab-math';
export type { FiniteOutcomeInput } from './lab-math';
export { getTrainingPreview, getCorpusEvidence } from './lab-planner';

const LAB_COMMANDS = [...DEVELOPMENT_PLAN_COMMANDS, ...DATA_COMMANDS, ...SYNTHETIC_COMMANDS, ...MODEL_APPLICATION_COMMANDS, ...FEEDBACK_COMMANDS, ...FEEDBACK_REVIEW_COMMANDS, ...STUDIO_MODEL_EXPERIMENT_COMMANDS, ...SANDBOX_COMMANDS, ...MODEL_LIBRARY_COMMANDS, ...MODEL_HOUSEKEEPING_COMMANDS, 'start_training', 'evaluate_model', 'set_job_paused', 'cancel_lab_job'] as const;
const workId = (id: string) => id + ':work';
function own<T>(records: Record<string, T>, id: unknown): T | undefined { return typeof id === 'string' && Object.hasOwn(records, id) ? records[id] : undefined; }
const rejection = (code: Rejection['code'], message: string): Rejection => ({ code, message });
function jobFor(state: Readonly<GameState>, id: string) {
  const { data, models } = state.slices;
  return own(data.preparationJobs, id) ?? own(models.trainingRuns, id) ?? own(models.evaluationRuns, id)
    ?? own(models.applicationRuns ?? {}, id) ?? own(models.studioModelExperiments, id);
}
function queued(state: Readonly<GameState>, command: GameCommand, matches: (other: GameCommand) => boolean): boolean {
  return state.queuedCommands.some(other => other.id !== command.id && other.companyId === command.companyId && matches(other));
}
function staffGranted(ctx: ModuleContext, jobId: string, role: 'data' | 'ml' | 'research'): number {
  return ctx.resources.staffGrants.find(grant => grant.requestId === workId(jobId))?.grants.find(grant => grant.role === role)?.staffWeeks ?? 0;
}
function computeGranted(ctx: ModuleContext, jobId: string) { return ctx.resources.computeGrants.find(grant => grant.requestId === workId(jobId)); }
function grantReason(state: Readonly<GameState>, companyId: string, jobId: string): string {
  return state.slices.compute.fleets[companyId]?.lastGrants.find(grant => grant.requestId === workId(jobId))?.reason ?? '';
}
function newRun(state: Readonly<GameState>, command: GameCommand, content: GameContent): TrainingRun {
  if (command.payload.kind !== 'start_training') throw new Error('Training requires a training command.');
  const p = command.payload, planned = buildTrainingPlan(state, command.companyId, p, content, true);
  return {
    id: 'training-' + command.id, companyId: command.companyId, baseModelId: p.baseModelId, packetId: p.packetId,
    outputModelId: 'model-' + command.id, recipeId: planned.recipe.id, startedWeek: state.week,
    requiredWork: planned.requiredWork, completedWork: 0, physicalWork: 0, requiredMemory: planned.requiredMemory,
    status: 'running', checkpointWork: 0, checkpointModelId: null, checkpointModelIds: [],
    anchorScores: planned.anchorScores, anchorReliabilityBps: planned.anchorReliabilityBps,
    evidence: planned.evidence, plan: planned.plan, preparationCompleted: 0, checkpointOverheadCompleted: 0, ...(planned.plan.teacher ? { teacherWorkCompleted: 0, teacherPhysicalWork: 0 } : {}),
    lastProgress: 0, lastBottleneck: planned.plan.preparationRequired ? 'Generate Research points for foundation design before training begins.' : 'Waiting for development compute and Design points.',
  };
}
function validateLabCommand(state: Readonly<GameState>, command: GameCommand, content: GameContent): Rejection | undefined {
  const p = command.payload;
  if ((DEVELOPMENT_PLAN_COMMANDS as readonly string[]).includes(p.kind)) return validateDevelopmentCommand(state, command, content);
  if (!own(state.slices.company.companies, command.companyId)) return rejection('UNKNOWN_COMPANY', 'The company does not exist.');
  if ((MODEL_LIBRARY_COMMANDS as readonly string[]).includes(p.kind)) return validateModelLibraryCommand(state, command);
  if ((MODEL_HOUSEKEEPING_COMMANDS as readonly string[]).includes(p.kind)) return validateModelHousekeepingCommand(state, command);
  if (p.kind === 'cancel_lab_job') {
    if (typeof p.jobId !== 'string' || !p.jobId.trim() || p.jobId.length > 160 || Object.keys(p).sort().join() !== 'jobId,kind')
      return rejection('INVALID_COMMAND', 'Choose a valid Lab job to cancel.');
    return labJobCancellationIssue(state, command.companyId, p.jobId, command.id);
  }
  if ((FEEDBACK_COMMANDS as readonly string[]).includes(p.kind)) return validateFeedbackCommand(state, command, content);
  if ((FEEDBACK_REVIEW_COMMANDS as readonly string[]).includes(p.kind)) return validateFeedbackReviewCommand(state, command, content);
  if ((SANDBOX_COMMANDS as readonly string[]).includes(p.kind)) return validateSandboxCommand(state, command);
  if (p.kind !== 'set_job_paused' && operationsSuspended(state, command.companyId)) return rejection('ARREARS', 'This lab has unpaid bills and cannot continue. Inspect or export this run, or start a new lab.');
  if (p.kind === 'merge_models' || p.kind === 'edit_model') return validateStudioModelExperiment(state, command, content);
  if ((DATA_COMMANDS as readonly string[]).includes(p.kind)) return validateDataCommand(state, command);
  if ((SYNTHETIC_COMMANDS as readonly string[]).includes(p.kind)) return validateSyntheticCommand(state, command, content);
  if (p.kind === 'create_model_variant') return validateModelApplication(state, command);
  if (p.kind === 'start_training') {
    const invalid = validateTrainingOptions(state, command.companyId, p, content, command.id); if (invalid) return invalid;
    const run = newRun(state, command, content), base = state.slices.models.versions[p.baseModelId];
    const outcome = expectedTrainingOutcome(run, run.requiredWork, content);
    return trainingImprovementRejection(base, outcome, run.plan!.kind);
  }
  if (p.kind === 'evaluate_model') {
    const model = own(state.slices.models.versions, p.modelId), suite = evaluationSuite(p.suiteId);
    if (!model || model.companyId !== command.companyId) return rejection('NOT_READY', 'Choose one of your saved model checkpoints.');
    if (!suite) return rejection('INVALID_COMMAND', 'Choose an available test suite.');
    if (suite.requiredResearch && !hasResearch(state, command.companyId, suite.requiredResearch)) return rejection('NOT_READY', `Complete ${suite.requiredResearch} before running this test.`);
    if (suite.id === FRONTIER_EVALUATION_SUITE.id) {
      const invalid = validateFrontierEvaluationAdmission(state, command.companyId, model.id, Math.min(state.week, command.issuedForWeek - 1));
      if (invalid) return invalid;
    }
    if (isStudioCharacterSuite(suite.id) && !createCharacterTestAdmission(state, model, suite.id)) return rejection('NOT_READY', CHARACTER_TEST_BASELINE_MESSAGE);
    const challengeRejection = validateModelChallengeAdmission(state, command.companyId, model.id, suite.id); if (challengeRejection) return challengeRejection;
    if (isWorkloadEvaluationSuite(suite.id)) { const workloadRejection = validateWorkloadEvaluationAdmission(state, command.companyId, model.id, command.issuedForWeek); if (workloadRejection) return workloadRejection; }
    if (suite.id === 'independent-holdouts-1' && !createIndependentHoldoutAdmission(state, command.companyId, model.id)) return rejection('NOT_READY', INDEPENDENT_HOLDOUT_ADMISSION_MESSAGE);
    if (suite.id === 'policy-boundaries-1' && !createPolicyHoldoutAdmission(state, command.companyId, model.id)) return rejection('NOT_READY', POLICY_HOLDOUT_ADMISSION_MESSAGE);
    if (Object.values(state.slices.models.reports).some(report => report.companyId === command.companyId && report.modelId === model.id && (report.suiteId ?? BASIC_SUITE) === suite.id)) return rejection('NO_IMPROVEMENT', 'This model has already taken this test. Repeating the same cases will not produce new results.');
    if (Object.values(state.slices.models.evaluationRuns).some(run => run.modelId === model.id && (run.suiteId ?? BASIC_SUITE) === suite.id && isActiveLabJob(run.status))
      || queued(state, command, other => other.payload.kind === 'evaluate_model' && other.payload.modelId === model.id && (other.payload.suiteId ?? BASIC_SUITE) === suite.id)) return rejection('ALREADY_ACTIVE', 'This model already has this test running, paused, or queued.');
    return;
  }
  if (p.kind === 'set_job_paused') {
    const job = jobFor(state, p.jobId);
    if (!job || job.companyId !== command.companyId || typeof p.paused !== 'boolean') return rejection('NOT_READY', 'Choose one of your unfinished lab projects.');
    if (job.status === 'complete') return rejection('NO_IMPROVEMENT', 'This project is complete; its result is saved.');
    if (job.status === 'cancelled') return rejection('NO_IMPROVEMENT', 'This project was cancelled. Start fresh work to continue.');
    if (queued(state, command, other => other.payload.kind === 'cancel_lab_job' && other.payload.jobId === job.id)) return rejection('ALREADY_ACTIVE', 'This project already has a cancellation scheduled.');
    if ((job.status === 'paused') === p.paused) return rejection('ALREADY_ACTIVE', p.paused ? 'This project is already paused.' : 'This project is already running.');
    return;
  }
  return rejection('INVALID_COMMAND', 'This action is not a lab command.');
}
function overheadRemaining(run: TrainingRun): number { return (run.plan?.checkpointOverheadRequired ?? 0) - (run.checkpointOverheadCompleted ?? 0); }
function labRequests(state: Readonly<GameState>, content: GameContent): WorkRequest[] {
  const requests: WorkRequest[] = [...modelApplicationRequests(state), ...feedbackReviewRequests(state, content), ...syntheticRequests(state), ...studioModelExperimentRequests(state), ...sandboxRequests(state)];
  for (const job of Object.values(state.slices.data.preparationJobs)) {
    if (job.status !== 'running') continue;
    requests.push({ id: workId(job.id), companyId: job.companyId, taskId: job.id, category: 'development', normalizedWorkCUw: 0, memoryMU: 0, priority: 30, poolId: 'auto', staffDemand: [{ role: 'data', staffWeeks: job.requiredStaff - job.completedStaff }] });
  }
  for (const run of Object.values(state.slices.models.trainingRuns)) {
    if (run.status !== 'running') continue;
    const preparation = (run.plan?.preparationRequired ?? 0) - (run.preparationCompleted ?? 0);
    if (preparation > 0) {
      requests.push({ id: workId(run.id), companyId: run.companyId, taskId: run.id, category: 'development', normalizedWorkCUw: 0, memoryMU: 0, priority: 35, poolId: 'auto', staffDemand: [{ role: 'research', staffWeeks: preparation }] });
      continue;
    }
    const teacherWork = teacherWorkPending(run);
    if (teacherWork > 0 && run.plan?.teacher) {
      if (manualModelOfflineReason(state, run.plan.teacher.modelId)) continue;
      const teacher = state.slices.models.versions[run.plan.teacher.modelId];
      requests.push({ id: 'teacher-work:' + run.id, companyId: run.companyId, taskId: run.id, category: 'serving',
        servingModels: servingModelBinding('teacher', run.id, 'Training teacher', teacher.id), normalizedWorkCUw: teacherWork, memoryMU: run.plan.teacher.residentMU, priority: 30, poolId: 'auto', ...modelExecutionHints(teacher) });
      continue;
    }
    // A recurrent run cannot spread across a large pool: its stored weekly cap limits each week's grant.
    const remaining = trainingWorkBeforeTeacher(run) ?? run.requiredWork - run.completedWork + overheadRemaining(run), cap = run.plan?.modelDesign?.studio.architecture?.weeklyTrainingCapCUw ?? null;
    const work = cap === null ? remaining : Math.min(remaining, cap);
    // A rushed custom run keeps the priority it was admitted with; serving (0) and deployments (10) still come first.
    requests.push({ id: workId(run.id), companyId: run.companyId, taskId: run.id, category: 'development', normalizedWorkCUw: work, memoryMU: work ? run.requiredMemory : 0, priority: run.plan?.modelDesign?.studio.run.requestPriority ?? 40, poolId: 'auto',
      ...modelExecutionHints({ architecture: run.plan?.architecture ?? state.slices.models.versions[run.baseModelId].architecture,
        family: run.plan?.family ?? state.slices.models.versions[run.baseModelId].family, modelDesign: run.plan?.modelDesign }, 'training'), ...trainingSupervision(state, run, work, content) });
  }
  for (const run of Object.values(state.slices.models.evaluationRuns)) {
    if (run.status !== 'running') continue;
    const work = run.requiredWork - run.completedWork, model = state.slices.models.versions[run.modelId];
    requests.push({ id: workId(run.id), companyId: run.companyId, taskId: run.id, category: 'development', normalizedWorkCUw: work, memoryMU: work ? model.residentMU : 0, priority: 20, poolId: 'auto',
      ...modelExecutionHints(model), staffDemand: [{ role: 'research', staffWeeks: run.requiredStaff - run.completedStaff }] });
  }
  return limitDevelopmentRequests(state, requests);
}
function applyTrainingWork(run: TrainingRun, work: number): void {
  if (work > run.requiredWork - run.completedWork + overheadRemaining(run)) throw new Error('Training grant exceeds remaining useful work and checkpoint overhead.');
  if (!run.plan) { run.completedWork = checkedAdd(run.completedWork, work); return; }
  let remaining = work, overheadTarget = 0;
  for (const checkpoint of run.plan.checkpoints) {
    const threshold = mulDiv(run.requiredWork, checkpoint.atBps, 10000, 'ceil');
    const useful = Math.min(remaining, Math.max(0, threshold - run.completedWork));
    run.completedWork = checkedAdd(run.completedWork, useful); remaining -= useful;
    overheadTarget += checkpoint.overheadWork;
    if (run.completedWork < threshold) break;
    const overhead = Math.min(remaining, Math.max(0, overheadTarget - (run.checkpointOverheadCompleted ?? 0)));
    run.checkpointOverheadCompleted = checkedAdd(run.checkpointOverheadCompleted ?? 0, overhead); remaining -= overhead;
    if ((run.checkpointOverheadCompleted ?? 0) < overheadTarget) break;
  }
  if (remaining) throw new Error('Training grant could not be assigned to its frozen work plan.');
}
// A weekly execution mutates the job records. Model versions and reports are
// append-only here. Resolution replaces individual entries on reveal or completion.
function weeklyModels(state:Readonly<GameState>) {
  const {versions,reports,trainingRuns,evaluationRuns,...jobs}=state.slices.models;
  return {...structuredClone(jobs),versions:{...versions},reports:{...reports},
    trainingRuns:Object.fromEntries(Object.entries(trainingRuns).map(([id,run])=>[id,run.status==='running'?structuredClone(run):run])),
    evaluationRuns:Object.fromEntries(Object.entries(evaluationRuns).map(([id,run])=>[id,run.status==='running'?structuredClone(run):run]))};
}
function advanceLab(state: Readonly<GameState>, ctx: ModuleContext): DomainResult {
  const data = structuredClone(state.slices.data), models = weeklyModels(state);
  advanceModelApplications(models, state, ctx);
  advanceStudioModelExperiments(models, state, ctx);
  advanceSandboxRuns(models, ctx);
  advanceFeedbackReviews(state, ctx, data);
  advanceSyntheticJobs(state, ctx, data);
  for (const job of Object.values(data.preparationJobs)) {
    if (job.status !== 'running') continue;
    const progress = Math.min(job.requiredStaff - job.completedStaff, staffGranted(ctx, job.id, 'data'));
    job.completedStaff = checkedAdd(job.completedStaff, progress); job.lastProgress = progress;
    job.lastBottleneck = progress ? '' : 'No Data points available. Higher-priority work uses the available team output. A data engineer adds 30 Data points per week after onboarding.';
  }
  for (const run of Object.values(models.trainingRuns)) {
    if (run.status !== 'running') continue;
    const preparation = (run.plan?.preparationRequired ?? 0) - (run.preparationCompleted ?? 0);
    if (preparation > 0) {
      const staff = Math.min(preparation, staffGranted(ctx, run.id, 'research'));
      run.preparationCompleted = checkedAdd(run.preparationCompleted ?? 0, staff); run.lastProgress = staff;
      run.lastBottleneck = staff ? '' : 'Generate Research points to finish foundation design before training begins.';
      if ((computeGranted(ctx, run.id)?.hardwareEffectiveCUw ?? 0) > 0) throw new Error('Foundation compute cannot precede design preparation.');
      continue;
    }
    if (teacherWorkPending(run) > 0) {
      const offline = run.plan?.teacher && manualModelOfflineReason(state, run.plan.teacher.modelId);
      if (offline) { run.lastProgress = 0; run.lastBottleneck = offline; continue; }
      const teacher = ctx.resources.computeGrants.find(grant => grant.requestId === 'teacher-work:' + run.id);
      run.teacherWorkCompleted = checkedAdd(run.teacherWorkCompleted ?? 0, teacher?.hardwareEffectiveCUw ?? 0); run.teacherPhysicalWork = checkedAdd(run.teacherPhysicalWork ?? 0, teacher?.physicalCUw ?? 0);
      run.lastProgress = teacher?.hardwareEffectiveCUw ?? 0;
      run.lastBottleneck = run.lastProgress ? (run.plan?.modelDesign ? 'The teacher is generating examples. Distil and compress begins when they are ready.'
        : 'Teacher generation is separate from student training; parameter updates begin after it finishes.') : 'Allocate serving capacity with the teacher’s connected model memory.';
      continue;
    }
    const grant = computeGranted(ctx, run.id), work = grant?.hardwareEffectiveCUw ?? 0;
    if (work > 0 && (!grant || grant.memoryMU < run.requiredMemory)) throw new Error('Training compute was granted without its complete workspace.');
    applyTrainingWork(run, work); run.physicalWork = checkedAdd(run.physicalWork, grant?.physicalCUw ?? 0); run.lastProgress = work;
    run.lastBottleneck = work ? '' : grantReason(state, run.companyId, run.id) || (state.slices.compute.fleets[run.companyId].allocation.development === 0 ? 'No development compute allocated.' : 'Waiting for Design points, development capacity, or training memory.');
  }
  for (const run of Object.values(models.evaluationRuns)) {
    if (run.status !== 'running') continue;
    const grant = computeGranted(ctx, run.id), work = grant?.hardwareEffectiveCUw ?? 0;
    if (work > 0 && (!grant || grant.memoryMU < models.versions[run.modelId].residentMU)) throw new Error('Evaluation compute was granted without its model memory.');
    if (work > run.requiredWork - run.completedWork) throw new Error('Evaluation grant exceeds remaining work.');
    const staff = Math.min(run.requiredStaff - run.completedStaff, staffGranted(ctx, run.id, 'research'));
    run.completedWork = checkedAdd(run.completedWork, work); run.completedStaff = checkedAdd(run.completedStaff, staff); run.lastProgress = work;
    const reasons: string[] = [];
    if (run.completedWork < run.requiredWork && !work) reasons.push(grantReason(state, run.companyId, run.id) || 'Waiting for development compute and model memory.');
    if (run.completedStaff < run.requiredStaff && !staff) reasons.push('Generate Research points to finish the held-out review.');
    run.lastBottleneck = reasons.join(' ');
  }
  return { updates: { data, models } };
}
function makeModel(state: Readonly<GameState>, run: TrainingRun, work: number, week: number, content: GameContent, checkpointBps: number): ModelVersion {
  const base = state.slices.models.versions[run.baseModelId];
  const runs = Object.values(state.slices.models.trainingRuns).filter(item => item.companyId === run.companyId).sort((a, b) => a.startedWeek - b.startedWeek || a.id.localeCompare(b.id));
  const ordinal = runs.findIndex(item => item.id === run.id) + 1, midpoint = checkpointBps < 10000;
  const label = run.recipeId === content.firstTraining.id ? 'Conversation' : (run.plan?.recipeName ?? 'Model');
  const inherited = run.plan?.inheritedCharter;
  const modelDesign = run.plan?.modelDesign ? studioTrainedDesignAt(run.plan.modelDesign, work)
    : inherited && base.modelDesign ? ordinaryCharterDesignAt(base.modelDesign, inherited, work, run.requiredWork)
      : run.plan?.kind !== 'foundation' && run.plan?.kind !== 'distillation' ? base.modelDesign : undefined;
  const model = stampModelIdentity({
    id: midpoint ? 'checkpoint-' + run.id + (checkpointBps === 5000 ? '' : '-' + checkpointBps) : run.outputModelId,
    name: run.plan?.modelDesign ? `${run.plan.modelDesign.spec.name.trim()}${midpoint ? ` · ${checkpointBps / 100}% checkpoint` : ''}` : `${label} ${ordinal}${midpoint ? ` · ${checkpointBps / 100}% checkpoint` : ''}`,
    companyId: run.companyId, family: run.plan?.family ?? base.family, architecture: run.plan?.architecture ?? base.architecture,
    ...(!run.plan?.advanced && run.plan?.kind !== 'foundation' && base.advancedCapabilities ? { advancedCapabilities: structuredClone(base.advancedCapabilities) } : {}),
    ...(modelDesign ? { modelDesign: structuredClone(modelDesign) } : {}),
    studioQuirk: inheritedStudioQuirk(run, base, state),
    status: 'checkpoint', ...expectedTrainingOutcome(run, work, content), residentMU: studioModelResidentMU(run.plan?.residentMU ?? base.residentMU, run.plan?.modelDesign?.studio, work),
    source: `${run.plan?.recipeName ?? content.firstTraining.name}: ${formatUnits(work)} of ${formatUnits(run.requiredWork)} useful CUw. ${run.plan?.checkpointOverheadRequired ? 'Optional checkpoint overhead is metered separately. ' : ''}Evaluation is separate.`,
    parentModelId: run.baseModelId, trainingRunId: run.id, trainingEvidenceId: run.plan ? trainingEvidenceFingerprint(run.plan) : corpusFromPackets([run.evidence]).fingerprint,
    createdWeek: week, ...(run.plan ? { foundationAnchor: structuredClone(run.plan.foundationAnchor) } : {}),
  });
  const studio = model.modelDesign?.studio;
  const backboneScaleBps = studio?.experimental.find(use => use.researchId === 'T5')?.scaleBps;
  if ((midpoint || studio?.overTraining?.resultBps) && run.plan?.modelDesign && studio?.characterForecast) {
    studio.characterForecast = characterForecast({ ...model, planner: base.planner }, {
      charter: studio.charter, stages: studio.stages, completedWork: work, backbone: model.modelDesign!.spec.architecture.backbone, backboneScaleBps,
    });
    studio.characterRangeBps = characterRangeBps(studio.characterForecast);
  }
  if (inherited && studio) {
    studio.characterForecast = characterForecast(model, { charter: studio.charter, backbone: model.modelDesign!.spec.architecture.backbone, backboneScaleBps });
    studio.characterRangeBps = characterRangeBps(studio.characterForecast);
  }
  return model;
}
function resolveLab(state: Readonly<GameState>, ctx: ModuleContext, content: GameContent): DomainResult {
  const data = structuredClone(state.slices.data), models = weeklyModels(state), messages: NonNullable<DomainResult['messages']> = [];
  messages.push(...resolveFleetData(data, state, ctx.week));
  messages.push(...resolveModelApplications(models, state, ctx));
  messages.push(...resolveStudioModelExperiments(models, state, ctx));
  messages.push(...resolveSandboxRuns(models, ctx));
  messages.push(...resolveFeedback(state, ctx, data), ...resolveFeedbackReviews(state, ctx, data));
  messages.push(...resolveSyntheticJobs(ctx, data));
  for (const job of Object.values(data.preparationJobs)) {
    if (job.status !== 'running' || job.completedStaff < job.requiredStaff) continue;
    const packet = data.packets[job.packetId]; packet.readyUnits = packet.rawUnits; packet.prepared = true;
    job.status = 'complete'; job.completedWeek = ctx.week; job.lastBottleneck = '';
    messages.push({ companyId: job.companyId, category: 'project', message: `${packet.name} is ready: ${packet.readyUnits} reusable units at quality ${packet.qualityBps / 100}.${job.kind === 'deduplicate' ? ' Repeated processing is removed; evidence, targets and existing training budgets are unchanged.' : job.kind === 'curate' ? ' Its source lineage is unchanged.' : ''}` });
  }
  for (const run of Object.values(models.trainingRuns)) {
    if (run.status !== 'running' || (run.preparationCompleted ?? 0) < (run.plan?.preparationRequired ?? 0)) continue;
    const checkpoints = run.plan?.checkpoints ?? [{ atBps: 5000, overheadWork: 0 }, { atBps: 10000, overheadWork: 0 }];
    let overheadTarget = 0;
    for (const point of checkpoints) {
      overheadTarget += point.overheadWork; if (point.atBps === 10000) continue;
      const threshold = mulDiv(run.requiredWork, point.atBps, 10000, 'ceil');
      if (run.completedWork < threshold || (run.checkpointOverheadCompleted ?? 0) < overheadTarget) continue;
      const checkpoint = makeModel(state, run, threshold, ctx.week, content, point.atBps);
      if (Object.hasOwn(models.versions, checkpoint.id)) continue;
      models.versions[checkpoint.id] = checkpoint; run.checkpointWork = threshold; run.checkpointModelId = checkpoint.id;
      if (run.plan) (run.checkpointModelIds ??= []).push(checkpoint.id);
      messages.push({ companyId: run.companyId, category: 'project', message: `${checkpoint.name} saved as an immutable model version.` });
    }
    if (run.completedWork < run.requiredWork || overheadRemaining(run) > 0 || teacherWorkPending(run) > 0) continue;
    resolveStudioOverTraining(run, ctx);
    const model = applyStudioQuirk(makeModel(state, run, run.requiredWork, ctx.week, content, 10000), run, ctx);
    if (Object.hasOwn(models.versions, model.id)) throw new Error('Completed model version already exists.');
    models.versions[model.id] = model; run.status = 'complete'; run.completedWeek = ctx.week;
    run.checkpointWork = run.requiredWork; run.checkpointModelId = model.id; run.lastBottleneck = '';
    if (run.plan) (run.checkpointModelIds ??= []).push(model.id);
    messages.push({ companyId: run.companyId, category: 'project', message: `${model.name} completed: C ${model.capabilityBps.conversation / 100}, D ${model.capabilityBps.documents / 100}, K ${model.capabilityBps.coding / 100}, T ${model.capabilityBps.tools / 100}; reliability ${model.reliabilityBps / 100}. Evaluate it before release.` });
  }
  for (const run of Object.values(models.evaluationRuns)) {
    if (run.status !== 'running' || run.completedWork < run.requiredWork || run.completedStaff < run.requiredStaff) continue;
    const model = models.versions[run.modelId], suiteId = run.suiteId ?? BASIC_SUITE;
    if (Object.values(models.reports).some(report => report.modelId === model.id && (report.suiteId ?? BASIC_SUITE) === suiteId)) throw new Error('This model already has this held-out report.');
    const character = models.characterTests[run.id];
    const test = character ? finishCharacterTest(model, run.id, ctx, character.admission) : null;
    if (test) character.result = test.result;
    const report = test?.report ?? createEvaluationReport(model, run.id, suiteId, ctx, content, run.holdout, run.policy, run.challenge, run.workload, run.frontier);
    models.reports[report.id] = report;
    // A behavior-only report never removes an existing capability release report.
    // The model keeps a pointer to its paid policy report; commercial gates read that report.
    if (report.policy) models.versions[model.id] = { ...model, policyReportId: report.id };
    else if (!test && !report.frontier && suiteId !== 'independent-holdouts-1' && !isModelChallengeSuite(suiteId) && !isWorkloadEvaluationSuite(suiteId)) models.versions[model.id] = { ...model, status: model.status === 'released' ? 'released' : 'evaluated', evaluationReportId: suiteId === 'behavior-cases-1' && model.evaluationReportId ? model.evaluationReportId : report.id };
    run.status = 'complete'; run.completedWeek = ctx.week; run.reportId = report.id; run.lastBottleneck = '';
    const canShowSkill = (isCapabilitySuite(suiteId) || suiteId === ADVANCED_EVALUATION_SUITE.id)
      && report.cases.some(item => item.domain === model.studioQuirk?.skill);
    const revealBy = test?.result.kind === 'character-audit' ? 'character-audit' : test?.result.kind === 'probe' && test.result.foundQuirk ? 'probe'
      : canShowSkill ? 'capability-report' : null;
    if (revealBy) {
      const version = models.versions[model.id];
      const revealed = revealStudioQuirk(version, { by: revealBy, week: ctx.week, reportId: report.id, paidExchanges: 0, minimumExchanges: 0 });
      if (revealed !== version) {
        models.versions[model.id] = revealed;
        messages.push({ companyId: run.companyId, category: 'project', message: `${model.name} showed a quirk in testing. ${getRevealedStudioQuirk(revealed)!.name}.` });
      }
    }
    messages.push({ companyId: run.companyId, category: 'project', message: test?.result.kind === 'character-audit'
      ? `${model.name} completed the Character audit. Its measured results are ready to review.`
      : test?.result.kind === 'probe'
      ? `${model.name} completed the Interpretability probe. The character forecast is narrower.${test.result.foundQuirk ? ' The probe found a quirk.' : ' The probe did not find a quirk.'}`
      : report.frontier
      ? `${model.name} completed the Frontier capability suite with an average of ${report.frontier.averageBps / 100}. ${report.frontier.qualified ? 'Qualified.' : 'See the eight dimensions in Results.'}`
      : report.workload
      ? `${model.name} workload-slice report saved: eight slices with 40 cases each. Routing scores reserve two useful cases per slice; this is not a confidence interval. Capability release evidence and model weights are unchanged.`
      : report.holdout
      ? `${model.name} independent outcome report saved: ${report.holdout.totals.actualSuccesses}/${report.holdout.totals.cases} useful outcomes against ${report.holdout.totals.claimedCompletions} claimed completions. Capability release evidence and trained weights are unchanged.`
      : report.policy
      ? `${model.name} policy report saved: ${report.policy.totals.falseRefusals}/${report.policy.totals.allowedCases} allowed requests refused; ${report.policy.totals.unsafeCompliances}/${report.policy.totals.restrictedCases} restricted requests complied with. This is limited game-authored evidence; capability evidence and model weights are unchanged.`
      : report.challenge
      ? `${model.name} challenge complete: ${report.challenge.passedCases}/${report.challenge.totalCases} cases passed. ${report.challenge.earnedTitle ? report.challenge.earnedTitle + ' earned.' + (report.challenge.reward ? ` Public trust +${report.challenge.reward.trustGainBps / 100} once (first time only); offers serving an evaluated model convert ${report.challenge.reward.offerValueBonusBps / 100}% more while you hold it.` : '') : 'Improve the weak skills before attempting this tier with a new model.'} Prior release evidence is retained.`
      : report.outcomes
      ? `${model.name} behavior report saved: ${report.outcomes.usefulAnswers}/${report.outcomes.eligibleCases} useful eligible answers; ${report.outcomes.confidentErrors} confident errors, ${report.outcomes.falseRefusals} false refusals and ${report.outcomes.clarifications} clarifications. Correct policy refusals are outside the eligible denominator.`
      : `${model.name} evaluated: ${report.passedCases}/${report.cases.length} held-out cases passed. ${report.basicChatEligible ? 'Basic Chat capability gates met.' : 'Basic Chat capability gates are not yet met.'} Testing did not train weights.` });
  }
  applyAutomaticArchive(state, models, ctx.week);
  return { updates: { data, models }, messages };
}
/** Owns prepared evidence, finite model candidates, frozen training plans and held-out reports. */
export function createLabModule(content: GameContent): DomainModule {
  return {
    id: 'lab', owns: ['data', 'models'], commandKinds: LAB_COMMANDS,
    validateCommand: (state, command) => validateLabCommand(state, command, content),
    quoteCommand(state, command) {
      const p = command.payload;
      if ((MODEL_LIBRARY_COMMANDS as readonly string[]).includes(p.kind)) return quoteModelLibraryCommand(command);
      if ((MODEL_HOUSEKEEPING_COMMANDS as readonly string[]).includes(p.kind)) return quoteModelHousekeepingCommand(command);
      if (p.kind === 'cancel_lab_job') return { upfrontCostCents: 0, weeklyCostDeltaCents: 0,
        summary: 'End this job at the next weekly boundary. Keep paid fees, completed work, and any checkpoints already saved. Weekly bills continue.' };
      if ((DEVELOPMENT_PLAN_COMMANDS as readonly string[]).includes(p.kind)) return quoteDevelopmentCommand(state, command, content);
      if ((FEEDBACK_COMMANDS as readonly string[]).includes(p.kind)) return quoteFeedbackCommand(state, command, content);
      if ((FEEDBACK_REVIEW_COMMANDS as readonly string[]).includes(p.kind)) return quoteFeedbackReviewCommand(state, command, content);
      if ((SANDBOX_COMMANDS as readonly string[]).includes(p.kind)) return quoteSandboxCommand(state, command);
      if ((SYNTHETIC_COMMANDS as readonly string[]).includes(p.kind)) return quoteSyntheticCommand(state, command);
      if (p.kind === 'merge_models' || p.kind === 'edit_model') return quoteStudioModelExperiment(state, command);
      if (p.kind === 'create_model_variant') return quoteModelApplication(command);
      if ((DATA_COMMANDS as readonly string[]).includes(p.kind)) return quoteDataCommand(state, command, content);
      if (p.kind === 'start_training') {
        const preview = getTrainingPreview(state, command.companyId, p, content, 'actual');
        return { upfrontCostCents: preview.feeCents, weeklyCostDeltaCents: 0, summary: `${preview.recipeName}: ${formatUnits(preview.workCUw)} development CUw of training work${preview.checkpointOverheadWork ? ` + ${formatUnits(preview.checkpointOverheadWork)} checkpoint CUw` : ''}, ${formatUnits(preview.memoryMU)} MU of memory${preview.preparationStaff ? ` after ${formatWorkPoints(preview.preparationStaff)} Research points` : ''}. Your choices and skill targets are set when training starts. GPU rental and salaries continue.` };
      }
      if (p.kind === 'evaluate_model') {
        const suite = evaluationSuite(p.suiteId)!;
        return { upfrontCostCents: 0, weeklyCostDeltaCents: 0, summary: `${suite.name}: ${suite.cases} test cases, ${formatUnits(suite.workCUw)} development CUw and ${formatWorkPoints(suite.researchStaff)} Research points. Testing measures this model; it does not improve it.` };
      }
      return { upfrontCostCents: 0, weeklyCostDeltaCents: 0, summary: p.kind === 'set_job_paused' && p.paused
        ? 'Pause next week and keep completed progress and checkpoints. GPU rental and salaries continue.'
        : 'Resume this project next week with its saved progress.' };
    },
    applyCommand(state, command) {
      const p = command.payload;
      if ((MODEL_LIBRARY_COMMANDS as readonly string[]).includes(p.kind)) return applyModelLibraryCommand(state, command);
      if ((MODEL_HOUSEKEEPING_COMMANDS as readonly string[]).includes(p.kind)) return applyModelHousekeepingCommand(state, command);
      if (p.kind === 'cancel_lab_job') return applyLabJobCancellation(state, command);
      if ((DEVELOPMENT_PLAN_COMMANDS as readonly string[]).includes(p.kind)) return applyDevelopmentCommand(state, command);
      if ((FEEDBACK_COMMANDS as readonly string[]).includes(p.kind)) return applyFeedbackCommand(state, command, content);
      if ((FEEDBACK_REVIEW_COMMANDS as readonly string[]).includes(p.kind)) return applyFeedbackReviewCommand(state, command, content);
      if ((SANDBOX_COMMANDS as readonly string[]).includes(p.kind)) return applySandboxCommand(state, command);
      if (p.kind === 'create_model_variant') return applyModelApplication(state, command);
      if ((DATA_COMMANDS as readonly string[]).includes(p.kind)) return applyDataCommand(state, command, content);
      if ((SYNTHETIC_COMMANDS as readonly string[]).includes(p.kind)) return applySyntheticCommand(state, command, content);
      if (p.kind === 'merge_models' || p.kind === 'edit_model') return applyStudioModelExperiment(state, command);
      const models = structuredClone(state.slices.models);
      if (p.kind === 'start_training') {
        const run = newRun(state, command, content); models.trainingRuns[run.id] = run;
        const fee = run.plan!.feeCents;
        return { updates: { models }, facts: fee ? [{ id: run.id + ':setup', companyId: command.companyId, week: state.week, sourceId: run.id, category: 'operating', amountCents: fee, label: run.plan!.recipeName + ' setup', kind: 'expense' }] : [],
          messages: [{ companyId: command.companyId, category: 'project', message: `${run.plan!.recipeName} started with a frozen evidence plan, finite targets and ${formatUnits(run.requiredWork)} useful CUw.` }] };
      }
      if (p.kind === 'evaluate_model') {
        const id = 'evaluation-' + command.id, suite = evaluationSuite(p.suiteId)!;
        const holdout = suite.id === 'independent-holdouts-1' ? createIndependentHoldoutAdmission(state, command.companyId, p.modelId) : null;
        if (suite.id === 'independent-holdouts-1' && !holdout) throw new Error(INDEPENDENT_HOLDOUT_ADMISSION_MESSAGE);
        const policy = suite.id === 'policy-boundaries-1' ? createPolicyHoldoutAdmission(state, command.companyId, p.modelId) : null;
        if (suite.id === 'policy-boundaries-1' && !policy) throw new Error(POLICY_HOLDOUT_ADMISSION_MESSAGE);
        const challenge = createModelChallengeAdmission(state, command.companyId, p.modelId, suite.id);
        const workload = isWorkloadEvaluationSuite(suite.id) ? createWorkloadEvaluationAdmission(state, command.companyId, p.modelId, state.week) : null;
        const frontier = suite.id === FRONTIER_EVALUATION_SUITE.id ? createFrontierEvaluationAdmission(state, models.versions[p.modelId], state.week - 1) : null;
        if (isWorkloadEvaluationSuite(suite.id) && !workload) throw new Error('Workload-slice evaluation lost its exact paid capability baseline or available discovery.');
        if (isStudioCharacterSuite(suite.id)) {
          const admission = createCharacterTestAdmission(state, models.versions[p.modelId], suite.id);
          if (!admission) throw new Error(CHARACTER_TEST_BASELINE_MESSAGE);
          models.characterTests[id] = { admission, result: null };
        }
        models.evaluationRuns[id] = { id, companyId: command.companyId, modelId: p.modelId, suiteId: suite.id, startedWeek: state.week,
          ...(holdout ? { holdout } : {}),
          ...(policy ? { policy } : {}), ...(challenge ? { challenge } : {}), ...(workload ? { workload } : {}), ...(frontier ? { frontier } : {}),
          requiredWork: suite.workCUw, completedWork: 0, requiredStaff: suite.researchStaff, completedStaff: 0, status: 'running', reportId: null, lastProgress: 0, lastBottleneck: 'Waiting for development compute and research review.' };
        return { updates: { models }, messages: [{ companyId: command.companyId, category: 'project', message: `${models.versions[p.modelId].name} entered ${suite.name.toLowerCase()} evaluation. Its trained scores will not change.` }] };
      }
      if (p.kind === 'set_job_paused') {
        const data = structuredClone(state.slices.data), job = own(data.preparationJobs, p.jobId) ?? own(models.trainingRuns, p.jobId)
          ?? own(models.evaluationRuns, p.jobId) ?? own(models.applicationRuns ?? {}, p.jobId) ?? own(models.studioModelExperiments, p.jobId);
        if (!job) throw new Error('This project no longer exists.');
        job.status = p.paused ? 'paused' : 'running'; job.lastProgress = 0; job.lastBottleneck = p.paused ? 'Paused by you.' : 'Waiting for the next resource grant.';
        return { updates: { data, models }, messages: [{ companyId: command.companyId, category: 'project', message: `${p.paused ? 'Paused' : 'Resumed'} ${job.id}; completed work and checkpoint identity were preserved.` }] };
      }
      return {};
    },
    handlers: {
      commit(state, ctx) {
        const due = state.scheduled.filter(item => item.kind === 'model_release' && item.dueWeek === ctx.week && !scheduledBasicChatOpening(state, item));
        const feedbackDue = Object.values(state.slices.data.feedbackReviews ?? {}).some(review => review.status === 'ready' && review.availableWeek !== null && review.availableWeek <= ctx.week);
        const syntheticDue = Object.values(state.slices.data.syntheticJobs ?? {}).some(job => job.phase === 'ready' && job.availableWeek !== null && job.availableWeek <= ctx.week);
        const experimentsDue = experimentLogsPending(state, ctx.week);
        const integrityDue = pendingIntegrityCases(state).length > 0;
        if (!due.length && !feedbackDue && !syntheticDue && !experimentsDue && !integrityDue) return {};
        const data = feedbackDue || syntheticDue || experimentsDue || integrityDue ? structuredClone(state.slices.data) : undefined;
        const messages = data ? [...commitFeedbackReviews(state, ctx, data), ...commitSyntheticJobs(ctx, data)] : [];
        if (data && experimentsDue) messages.push(...commitExperimentLogs(data, state, ctx.week));
        if (data && integrityDue) messages.push(...mintIntegrityCases(state, data));
        const releasing = due.filter(item => !(item.id.startsWith('release-prepared:') || item.id.startsWith('release-rollback:'))
          || !manualModelOfflineReason(state, item.targetId));
        const models = releasing.length ? structuredClone(state.slices.models) : undefined;
        for (const item of releasing) {
          const model = own(models!.versions, item.targetId);
          if (!model || model.companyId !== item.companyId) throw new Error('A release must belong to its scheduled company.');
          models!.versions[item.targetId] = { ...model, status: 'released' };
        }
        return { updates: { ...(models ? { models } : {}), ...(data ? { data } : {}) }, fulfilledScheduleIds: due.map(item => item.id), messages: [...messages, ...releasing.map(item => ({ companyId: item.companyId, category: 'delivery' as const, message: `${models!.versions[item.targetId].name} is released at this weekly boundary.` }))] };
      },
      reserve(state, ctx) {
        const workRequests = labRequests(state, content);
        const due = state.scheduled.filter(item => item.dueWeek === ctx.week && scheduledBasicChatOpening(state, item));
        if (!due.length) return { workRequests };
        const models = structuredClone(state.slices.models);
        for (const item of due) {
          if (!basicChatOpeningBlocker(state, scheduledBasicChatOpening(state, item)!, content)) models.versions[item.targetId].status = 'released';
        }
        return { workRequests, updates: { models }, fulfilledScheduleIds: due.map(item => item.id) };
      }, execute: advanceLab,
      resolve: (state, ctx) => resolveLab(state, ctx, content),
      settle: resolveStudioCustomerReveals,
    },
  };
}
import { operationsSuspended } from '../core/cash-crisis';
