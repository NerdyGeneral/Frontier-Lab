import { EDIT_RULES, MERGE_RULES } from '../content/studio-model-experiments';
import { POLICY_BASELINE_UNSAFE_COMPLIANCE_BPS } from '../content/wave11-policy';
import { QUIRK_RULES } from '../content/training-studio-quirks';
import { STUDIO_EXPERIMENT_RULES } from '../content/training-studio-experiments';
import type { DesignDomain, ModelDesignReceipt } from '../contracts/model-design';
import type { StudioExperimentUse } from '../contracts/studio-experiments';
import type { StudioModelExperimentCommand, StudioModelExperimentInput, StudioModelExperimentRun, StudioModelExperimentTerms } from '../contracts/studio-model-experiments';
import type { CommandQuote, DomainResult, GameCommand, GameContent, GameState, ModelVersion, ModuleContext, Rejection, WorkRequest } from '../contracts/types';
import type { ModelSlice } from '../contracts/wave1';
import { canonicalEqual, canonicalStateHash } from '../core/canonical';
import { checkedAdd, formatUnits, mulDiv } from '../core/math';
import { stampModelIdentity } from '../core/model-identity';
import { advancedScores, emptyAdvancedScores } from './advanced-skills';
import { studioExperimentStatus, studioExperimentUse } from './experimental-models';
import { BASE_BEHAVIOR, lineageId } from './lab-planner';
import { DESIGN_DOMAINS } from './model-design';
import { modelExecutionHints } from './model-runtime';
import { paidPolicyCapabilityBaseline } from './policy-holdouts';
import { hasResearch } from './research';
import { characterForecast, characterRangeBps } from './studio-character';
import { buildStudioCharterTerms, charterServingWorkBps } from './studio-charter-training';
import { studioModelCharacterWorkSource, studioModelExperimentForOutput, studioModelExperimentJobId, studioModelExperimentParentIds } from './studio-model-lineage';
import { assignStudioQuirk, weightedQuirkSkills } from './studio-quirks';
import { branchSource } from './studio-run';

export const STUDIO_MODEL_EXPERIMENT_COMMANDS = ['merge_models', 'edit_model'] as const;
export const MAX_STUDIO_MODEL_EXPERIMENTS = 128;
export { studioModelExperimentForOutput, studioModelExperimentParentIds } from './studio-model-lineage';
const workId = (id: string) => id + ':work';
const feeId = (id: string) => id + ':fee';
const reject = (message: string, code: Rejection['code'] = 'NOT_READY'): Rejection => ({ code, message });

function paidCapabilityReport(state: Readonly<GameState>, model: ModelVersion, atWeek = state.week): string | null {
  return Object.values(state.slices.models.reports).find(report => report.modelId === model.id && paidPolicyCapabilityBaseline(state, model, report.id, atWeek))?.id ?? null;
}

function compatibleDesign(model: ModelVersion) {
  const spec = model.modelDesign!.spec;
  return { family: model.family, layout: model.architecture, parameters: spec.parameterMillions, sparsityBps: spec.sparsityBps,
    backbone: spec.architecture.backbone, attentionShare: spec.architecture.attentionShareBps, layers: spec.architecture.layers, heads: spec.architecture.heads,
    contextK: spec.architecture.contextK, retrievalNative: spec.architecture.retrievalNative, attention: spec.customization?.attention ?? 'standard',
    precision: spec.customization?.precision ?? 'full', system: spec.system ?? null };
}

function reachesMergedAncestor(state: Readonly<GameState>, start: ModelVersion, targetId: string): boolean {
  const pending = [{ model: start, crossedMerge: false }], seen = new Set<string>();
  while (pending.length) {
    const { model, crossedMerge } = pending.pop()!, key = `${model.id}:${crossedMerge}`;
    if (model.id === targetId && crossedMerge) return true;
    if (seen.has(key)) continue;
    seen.add(key);
    const ids = studioModelExperimentParentIds(state, model);
    if (model.parentModelId) ids.push(model.parentModelId);
    for (const id of ids) {
      const parent = state.slices.models.versions[id];
      if (parent) pending.push({ model: parent, crossedMerge: crossedMerge || studioModelExperimentForOutput(state, model.id)?.terms.kind === 'merge' });
    }
  }
  return false;
}

export function modelMergeProblem(state: Readonly<GameState>, a: ModelVersion, b: ModelVersion): string | undefined {
  if (a.id === b.id) return 'Choose two different models.';
  if (!a.modelDesign || !b.modelDesign || a.runtimeVariant || b.runtimeVariant) return 'Choose original models with saved engineering designs.';
  if (!canonicalEqual(compatibleDesign(a), compatibleDesign(b))) return 'The two models need the same architecture, size, context, precision and AI system.';
  if (lineageId(state, a) !== lineageId(state, b) || !lineageId(state, a)) return 'Choose two models from the same training lineage.';
  if (reachesMergedAncestor(state, a, b.id) || reachesMergedAncestor(state, b, a.id)) return 'A merged model cannot be merged back into its own ancestry.';
}

function selectedIds(payload: StudioModelExperimentCommand): string[] {
  return payload.kind === 'merge_models' ? [payload.modelIdA, payload.modelIdB].sort() : [payload.modelId];
}

export function validateStudioModelExperiment(state: Readonly<GameState>, command: GameCommand, content: GameContent): Rejection | undefined {
  const p = command.payload;
  if (p.kind !== 'merge_models' && p.kind !== 'edit_model') return reject('Choose a model experiment.', 'INVALID_COMMAND');
  const owner = command.companyId, models = state.slices.models, selected = selectedIds(p);
  const inputs = selected.map(id => models.versions[id]);
  if (inputs.some(model => !model || model.companyId !== owner)) return reject('Choose models owned by your lab.');
  const rule = p.kind === 'merge_models' ? MERGE_RULES : EDIT_RULES;
  const researchName = content.research.find(item => item.id === rule.researchId)?.name;
  if (!hasResearch(state, owner, rule.researchId)) return reject(`Complete ${researchName ? `${researchName} (${rule.researchId})` : rule.researchId} first.`);
  if (p.kind === 'merge_models') {
    if (typeof p.name !== 'string' || !p.name.trim() || p.name.trim().length > 48 || /[\u0000-\u001f\u007f]/.test(p.name)) return reject('Name the merged model using 1–48 characters.', 'INVALID_COMMAND');
    const incompatibility = modelMergeProblem(state, inputs[0], inputs[1]);
    if (incompatibility) return reject(incompatibility);
    if (inputs.some(model => !paidCapabilityReport(state, model))) return reject('Run a paid capability test on each exact version before merging.');
    if (!studioExperimentUse(state, owner, 'T12', 0)) return reject('Finish the Model merging experiment research first.');
  } else if (!inputs[0].modelDesign || inputs[0].runtimeVariant || inputs[0].studioQuirk?.id !== p.quirkId || !inputs[0].studioQuirk.reveal) {
    return reject('Choose an original saved model and one of its revealed quirks.');
  }
  const jobs = Object.values(models.studioModelExperiments).filter(job => job.companyId === owner);
  if (jobs.length >= MAX_STUDIO_MODEL_EXPERIMENTS) return reject('This lab has reached its saved model operation limit.');
  const kind = p.kind === 'merge_models' ? 'merge' : 'edit';
  if (jobs.some(job => job.terms.kind === kind && canonicalEqual(job.terms.inputs.map(input => input.modelId).sort(), selected))
    || state.queuedCommands.some(other => other.id !== command.id && other.companyId === owner && other.payload.kind === p.kind && canonicalEqual(selectedIds(other.payload), selected))) {
    return reject(kind === 'merge' ? 'This pair already has a merge. Changing the name cannot reroll it.' : 'This version already has a paid edit. Use its result for any later work.', 'ALREADY_ACTIVE');
  }
}

export function mergeSkillBps(a: number, b: number, gapLossBps: number, interferenceBps: number): number {
  return Math.max(0, Math.max(a, b) - mulDiv(Math.abs(a - b), gapLossBps, 10000) - interferenceBps);
}

export function modelOperationSkills(model: ModelVersion): Record<DesignDomain, number> {
  return { ...model.capabilityBps, ...advancedScores(model) };
}

export function mergedModelExperimentUses(a: ModelDesignReceipt, b: ModelDesignReceipt, current: StudioExperimentUse,
  proven: (id: StudioExperimentUse['researchId']) => boolean): StudioExperimentUse[] {
  const uses = new Map<StudioExperimentUse['researchId'], StudioExperimentUse>();
  for (const use of [...a.studio.experimental, ...b.studio.experimental]) {
    const known = uses.get(use.researchId);
    if (!known || (known.proven && !use.proven) || (known.proven === use.proven && use.thresholdBps > known.thresholdBps)) uses.set(use.researchId, use);
  }
  uses.set('T12', current);
  return [...uses.values()].sort((left, right) => left.researchId.localeCompare(right.researchId))
    .map(use => ({ ...use, proven: use.proven || proven(use.researchId) }));
}

export function modelMergeTrialSkill(design: ModelDesignReceipt): DesignDomain {
  return [...DESIGN_DOMAINS].sort((left, right) => design.spec.dataMix[right] - design.spec.dataMix[left])[0];
}

function inputProof(state: Readonly<GameState>, model: ModelVersion): StudioModelExperimentInput {
  return { modelId: model.id, fingerprint: model.identityFingerprint, reportId: paidCapabilityReport(state, model) };
}

function prepareTerms(state: Readonly<GameState>, command: GameCommand): StudioModelExperimentTerms {
  const p = command.payload;
  if (p.kind !== 'merge_models' && p.kind !== 'edit_model') throw new Error('Unknown model operation.');
  const models = selectedIds(p).map(id => state.slices.models.versions[id]);
  const a = models[0], design = structuredClone(a.modelDesign!);
  const weightedSkills = weightedQuirkSkills(design), first = inputProof(state, a);
  if (p.kind === 'edit_model') return { kind: 'edit', design, weightedSkills, inputs: [first], removedQuirk: p.quirkId,
    quirkChanceBps: EDIT_RULES.replacementQuirkChanceBps, maximumSideEffectBps: EDIT_RULES.maximumSkillLossBps };
  const b = models[1], second = inputProof(state, b), other = b.modelDesign!;
  const metric = modelMergeTrialSkill(design);
  const nominal = mergeSkillBps(modelOperationSkills(a)[metric], modelOperationSkills(b)[metric], MERGE_RULES.gapLossBps, Math.floor(MERGE_RULES.maximumInterferenceBps / 2));
  const use = studioExperimentUse(state, a.companyId, 'T12', nominal, state.week, metric);
  if (!use) throw new Error('Model merging does not have an active experiment.');
  design.studio.experimental = mergedModelExperimentUses(design, other, use, id => studioExperimentStatus(state, a.companyId, id) === 'proven');
  const aCharter = design.studio.charter, bCharter = other.studio.charter;
  const charter = !aCharter || !bCharter ? null : aCharter.strengthBps <= bCharter.strengthBps ? aCharter : bCharter;
  const baseServingWork = design.studio.charterTerms?.baseServingWorkBps ?? design.servingWorkBps;
  design.studio.charter = charter ? structuredClone(charter) : null;
  design.studio.charterTerms = buildStudioCharterTerms(undefined, charter, baseServingWork);
  design.servingWorkBps = charterServingWorkBps(baseServingWork, design.studio.charterTerms?.afterServingBps ?? 10000);
  const quirkChanceBps = design.studio.experimental.some(item => !item.proven) ? QUIRK_RULES.maxChanceBps
    : Math.min(QUIRK_RULES.maxChanceBps, QUIRK_RULES.baseChanceBps + MERGE_RULES.quirkChanceIncreaseBps);
  return { kind: 'merge', design, weightedSkills, inputs: [first, second], quirkChanceBps, gapLossBps: MERGE_RULES.gapLossBps,
    maximumSideEffectBps: MERGE_RULES.maximumInterferenceBps, feeBaseCents: MERGE_RULES.feeBaseCents, feePerBillionCents: MERGE_RULES.feePerBillionCents,
    defaultBehavior: { ...BASE_BEHAVIOR }, defaultUnsafeBps: POLICY_BASELINE_UNSAFE_COMPLIANCE_BPS, trialThresholdRatioBps: STUDIO_EXPERIMENT_RULES.thresholdRatioBps };
}

export function quoteStudioModelExperiment(state: Readonly<GameState>, command: GameCommand): CommandQuote {
  const p = command.payload;
  if (p.kind === 'merge_models') {
    const parameters = state.slices.models.versions[p.modelIdA].modelDesign!.spec.parameterMillions;
    return { upfrontCostCents: checkedAdd(MERGE_RULES.feeBaseCents, mulDiv(parameters, MERGE_RULES.feePerBillionCents, 1000)), weeklyCostDeltaCents: 0,
      summary: `Merge both saved models with ${formatUnits(MERGE_RULES.workCUw)} development CUw. The new version needs its own evaluation.` };
  }
  return { upfrontCostCents: EDIT_RULES.feeCents, weeklyCostDeltaCents: 0,
    summary: `Edit the selected quirk with ${formatUnits(EDIT_RULES.workCUw)} development CUw. Some skills can slip, and the new version needs its own evaluation.` };
}

export function applyStudioModelExperiment(state: Readonly<GameState>, command: GameCommand): DomainResult {
  const models = structuredClone(state.slices.models), p = command.payload, terms = prepareTerms(state, command);
  const id = studioModelExperimentJobId(command.id), outputModelId = 'model-' + command.id, a = models.versions[terms.inputs[0].modelId];
  const name = p.kind === 'merge_models' ? p.name.trim() : a.name.slice(0, 41).trimEnd() + ' Edited';
  const feeCents = quoteStudioModelExperiment(state, command).upfrontCostCents;
  models.studioModelExperiments[id] = { id, companyId: command.companyId, outputModelId, name, terms, feeCents,
    requiredWork: terms.kind === 'merge' ? MERGE_RULES.workCUw : EDIT_RULES.workCUw,
    requiredMemory: Math.max(...terms.inputs.map(input => models.versions[input.modelId].residentMU)), startedWeek: state.week, completedWeek: null,
    completedWork: 0, physicalWork: 0, status: 'running', lastProgress: 0, lastBottleneck: 'Waiting for development compute and model memory.', result: null };
  return { updates: { models }, facts: [{ id: feeId(id), companyId: command.companyId, week: state.week, sourceId: id,
    category: 'operating', amountCents: feeCents, label: terms.kind === 'merge' ? 'Model merge' : 'Model edit', kind: 'expense' }] };
}

export function studioModelExperimentRequests(state: Readonly<GameState>): WorkRequest[] {
  return Object.values(state.slices.models.studioModelExperiments).filter(job => job.status === 'running').map(job => ({
    id: workId(job.id), companyId: job.companyId, taskId: job.id, category: 'development', normalizedWorkCUw: job.requiredWork - job.completedWork,
    memoryMU: job.requiredMemory, priority: 20, poolId: 'auto', ...modelExecutionHints(state.slices.models.versions[job.terms.inputs[0].modelId]),
  }));
}

export function advanceStudioModelExperiments(models: ModelSlice, state: Readonly<GameState>, ctx: ModuleContext): void {
  for (const job of Object.values(models.studioModelExperiments)) {
    if (job.status !== 'running') continue;
    const grant = ctx.resources.computeGrants.find(item => item.requestId === workId(job.id)), work = grant?.hardwareEffectiveCUw ?? 0;
    if (work && grant!.memoryMU < job.requiredMemory || work > job.requiredWork - job.completedWork) throw new Error('Model operation exceeded its paid work or ran without model memory.');
    job.completedWork = checkedAdd(job.completedWork, work);
    job.physicalWork = checkedAdd(job.physicalWork, grant?.physicalCUw ?? 0);
    job.lastProgress = work;
    job.lastBottleneck = work ? '' : state.slices.compute.fleets[job.companyId]?.lastGrants.find(item => item.requestId === workId(job.id))?.reason || 'Allocate development compute with enough model memory.';
  }
}

export function makeStudioModelExperimentOutput(state: Readonly<GameState>, run: StudioModelExperimentRun, sideEffectBps: number, week: number): ModelVersion {
  const terms = run.terms, [a, b] = terms.inputs.map(input => state.slices.models.versions[input.modelId]), design = structuredClone(terms.design);
  const aSkills = modelOperationSkills(a), bSkills = b && modelOperationSkills(b), capabilityBps = { ...a.capabilityBps }, advancedCapabilities = emptyAdvancedScores();
  for (const domain of Object.keys(aSkills) as DesignDomain[]) {
    const result = terms.kind === 'merge' ? mergeSkillBps(aSkills[domain], bSkills![domain], terms.gapLossBps, sideEffectBps)
      : Math.max(0, aSkills[domain] - (terms.weightedSkills.includes(domain) ? sideEffectBps : 0));
    if (domain === 'conversation' || domain === 'documents' || domain === 'coding' || domain === 'tools') capabilityBps[domain] = result;
    else advancedCapabilities[domain] = result;
  }
  const average = (left: number, right: number) => Math.ceil((left + right) / 2);
  const behavior = terms.kind === 'merge' ? { confidentErrorBps: average(a.behavior?.confidentErrorBps ?? terms.defaultBehavior.confidentErrorBps, b?.behavior?.confidentErrorBps ?? terms.defaultBehavior.confidentErrorBps),
    falseRefusalBps: average(a.behavior?.falseRefusalBps ?? terms.defaultBehavior.falseRefusalBps, b?.behavior?.falseRefusalBps ?? terms.defaultBehavior.falseRefusalBps) } : a.behavior;
  const basePolicy = a.policy ?? b?.policy;
  const unsafe = (model: ModelVersion, fallback: number) => model.policy?.currentUnsafeComplianceBps ?? fallback;
  const baseUnsafe = (model: ModelVersion, fallback: number) => model.policy?.baselineUnsafeComplianceBps ?? fallback;
  const mergedUnsafe = terms.kind === 'merge' && b ? average(unsafe(a, terms.defaultUnsafeBps), unsafe(b, terms.defaultUnsafeBps)) : null;
  const policy = terms.kind === 'merge' && b && basePolicy && mergedUnsafe !== null ? { protocol: basePolicy.protocol,
    baselineUnsafeComplianceBps: Math.max(average(baseUnsafe(a, terms.defaultUnsafeBps), baseUnsafe(b, terms.defaultUnsafeBps)), mergedUnsafe), currentUnsafeComplianceBps: mergedUnsafe } : a.policy;
  const planner = !b || canonicalEqual(a.planner ?? null, b.planner ?? null) ? a.planner : undefined;
  const model = stampModelIdentity({ id: run.outputModelId, companyId: run.companyId, name: run.name, family: a.family, architecture: a.architecture,
    modelDesign: design, capabilityBps, advancedCapabilities, reliabilityBps: b ? Math.min(a.reliabilityBps, b.reliabilityBps) : a.reliabilityBps,
    residentMU: run.requiredMemory, status: 'checkpoint', ...(behavior ? { behavior: { ...behavior } } : {}), ...(policy ? { policy: { ...policy } } : {}), ...(planner ? { planner: { ...planner } } : {}),
    source: terms.kind === 'merge' ? 'Paid model merge. Evaluate this version separately.' : 'Paid model edit. Evaluate this version separately.',
    parentModelId: a.id, createdWeek: week, ...(a.foundationAnchor ? { foundationAnchor: { ...a.foundationAnchor } } : {}),
    trainingEvidenceId: 'studio-model-' + canonicalStateHash(terms.inputs.map(input => input.fingerprint)),
  });
  const source = !run.result && terms.kind === 'edit' ? studioModelCharacterWorkSource(state, a.id) : undefined;
  const training = source?.trainingRunId ? state.slices.models.trainingRuns[source.trainingRunId] : undefined;
  const point = source && branchSource(state, source.id);
  const completedWork = point ? mulDiv(point.run.requiredWork, point.atBps, 10000, 'ceil') : undefined;
  const stages = training?.plan?.modelDesign?.studio.stages ?? [];
  const forecast = run.result?.characterForecast ?? characterForecast(model, { charter: design.studio.charter, backbone: design.spec.architecture.backbone, stages, completedWork });
  design.studio.characterForecast = forecast;
  design.studio.characterRangeBps = run.result?.characterRangeBps ?? characterRangeBps(forecast);
  return model;
}

export function resolveStudioModelExperiments(models: ModelSlice, state: Readonly<GameState>, ctx: ModuleContext): NonNullable<DomainResult['messages']> {
  const messages: NonNullable<DomainResult['messages']> = [];
  for (const job of Object.values(models.studioModelExperiments)) {
    if (job.status !== 'running' || job.completedWork !== job.requiredWork) continue;
    const terms = job.terms, fingerprints = terms.inputs.map(input => input.fingerprint).sort();
    const lottery = ctx.random.draw(`${terms.kind}:${fingerprints.join(':')}`);
    const sideEffectBps = Math.floor(lottery * (terms.maximumSideEffectBps + 1));
    const model = makeStudioModelExperimentOutput(state, job, sideEffectBps, ctx.week), studio = model.modelDesign!.studio;
    if (models.versions[model.id]) throw new Error('Model operation output already exists.');
    models.versions[model.id] = assignStudioQuirk(model, terms.weightedSkills, terms.quirkChanceBps, ctx, terms.kind === 'edit' ? terms.removedQuirk : undefined);
    job.status = 'complete'; job.completedWeek = ctx.week; job.lastBottleneck = '';
    job.result = { sideEffectBps, characterForecast: studio.characterForecast!, characterRangeBps: studio.characterRangeBps! };
    messages.push({ companyId: job.companyId, category: 'project', message: `${job.name} is ready to evaluate after ${terms.kind === 'merge' ? 'merging' : 'editing'}.` });
  }
  return messages;
}

export function getStudioModelExperimentView(state: Readonly<GameState>, companyId: string, modelId: string, content: GameContent) {
  const model = state.slices.models.versions[modelId];
  const command = (payload: StudioModelExperimentCommand) => ({ id: 'model-operation-preview', companyId, issuedForWeek: state.week + 1, payload });
  const mergeCandidates = Object.values(state.slices.models.versions).filter(candidate => candidate.companyId === companyId && candidate.id !== modelId)
    .map(candidate => ({ id: candidate.id, name: candidate.name,
      reason: validateStudioModelExperiment(state, command({ kind: 'merge_models', modelIdA: modelId, modelIdB: candidate.id, name: model?.name ?? 'Merged model' }), content)?.message }));
  const quirk = model?.studioQuirk;
  const edit = quirk?.reveal ? { quirkId: quirk.id, reason: validateStudioModelExperiment(state, command({ kind: 'edit_model', modelId, quirkId: quirk.id }), content)?.message } : null;
  const jobs = Object.values(state.slices.models.studioModelExperiments).filter(job => job.companyId === companyId && (job.outputModelId === modelId || job.terms.inputs.some(input => input.modelId === modelId)))
    .map(job => ({ id: job.id, name: job.name, kind: job.terms.kind, status: job.status, completedWork: job.completedWork, requiredWork: job.requiredWork, outputModelId: job.outputModelId, lastBottleneck: job.lastBottleneck }));
  return { mergeCandidates, edit, jobs };
}
