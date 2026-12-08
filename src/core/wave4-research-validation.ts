import { findResearchProject } from '../modules/research-jobs';
import { FAMILY_SERVING_MULTIPLIER } from '../modules/model-design';
import { isCapabilitySuite } from '../modules/evaluation-classification';
import type { GameContent, GameState, ModelVersion } from '../contracts/types';
import type { ModelApplicationRun } from '../contracts/wave4-research';
import { EFFICIENCY_RULES, SYSTEM_RULES, VARIANT_RULES } from '../content/wave4-research';
import { canonicalEqual } from './canonical';
import { checkedInteger } from './math';
import { hasCapabilityEvaluation, inheritedModelRights, modelWorkBps } from '../modules/model-runtime';
import { systemApplied, variantModel } from '../modules/applied-research';

const U = 1_000_000_000;
const check = (condition: unknown, message: string): void => { if (!condition) throw new Error(message); };
const same = (left: unknown, right: unknown) => canonicalEqual(left, right);
function record(value: unknown, label: string): void { check(!!value && typeof value === 'object' && !Array.isArray(value), label + ' must be a record.'); }
function id(value: unknown): void { check(typeof value === 'string' && value.length > 0 && value.length <= 160 && !['__proto__', 'prototype', 'constructor'].includes(value), 'Application identifier is invalid.'); }
function note(value: unknown): void { check(typeof value === 'string' && value.length <= 2000 && !/[\u0000-\u001f\u007f]/.test(value), 'Application explanation is invalid.'); }
function meter(done: number, required: number): void { checkedInteger(done); checkedInteger(required); check(required > 0 && done <= required, 'Application progress exceeds its fixed requirement.'); }
function fixedModel(model: ModelVersion) {
  return { id: model.id, companyId: model.companyId, family: model.family, architecture: model.architecture,
    capabilityBps: model.capabilityBps, reliabilityBps: model.reliabilityBps, residentMU: model.residentMU,
    parentModelId: model.parentModelId, createdWeek: model.createdWeek,
    ...(model.behavior ? { behavior: model.behavior } : {}), ...(model.foundationAnchor ? { foundationAnchor: model.foundationAnchor } : {}),
    ...(model.planner ? { planner: model.planner } : {}),
    ...(model.policy ? { policy: model.policy } : {}),
    runtimeVariant: model.runtimeVariant };
}
/** A variant application's effects are the terms stored at admission, not today's VARIANT_RULES. */
function savedVariantTerms(run: ModelApplicationRun): boolean {
  const terms = run.terms as ModelApplicationRun['terms'] | undefined;
  return !!terms && typeof terms === 'object' && Object.keys(terms).sort().join() === 'memoryBps,scorePenaltyBps,servingWorkBps'
    && [terms.servingWorkBps, terms.memoryBps].every(value => Number.isSafeInteger(value) && value >= 1 && value <= 10000)
    && Number.isSafeInteger(terms.scorePenaltyBps) && terms.scorePenaltyBps >= 0 && terms.scorePenaltyBps <= 10000;
}
/** Saved applications reconcile to authored costs, immutable sources, paid rollout work and finite effects. */
export function assertWave4ResearchState(state: GameState, content: GameContent): void {
  const { models, products, research, company } = state.slices;
  record(models.applicationRuns, 'Model applications'); record(products.efficiencyInstalls, 'Product efficiency installations'); record(research.systemRollouts, 'System rollouts');
  const past = (week: number) => { checkedInteger(week); check(week <= state.week, 'Application activity comes from a future week.'); };
  const owns = (owner: string) => check(Object.hasOwn(company.companies, owner), 'Application has an unknown company.');
  const researched = (owner: string, method: string, startedWeek: number) => {
    check((research.completedByCompany[owner] ?? []).includes(method), 'Application used an unavailable research method.');
    const proof = findResearchProject(research, owner, method);
    if (proof) check(proof.status === 'complete' && proof.availableWeek! <= startedWeek, 'Application preceded availability of its researched method.');
  };
  // A rollout keeps the work and staff it was admitted with; they are not compared with today's rules.
  const implementation = (run: { startedWeek: number; requiredWork: number; completedWork: number; requiredStaff: number; completedStaff: number; status: string; readyWeek: number | null; lastBottleneck: string }) => {
    past(run.startedWeek); note(run.lastBottleneck); meter(run.completedWork, run.requiredWork); meter(run.completedStaff, run.requiredStaff);
    const { requiredWork, requiredStaff } = run;
    check(requiredWork > 0 && requiredStaff > 0, 'Rollout changed its authored work or staff costs.');
    check(['building', 'ready', 'active'].includes(run.status), 'Rollout has an unknown state.');
    if (run.status === 'building') check(run.readyWeek === null && (run.completedWork < requiredWork || run.completedStaff < requiredStaff), 'Unfinished rollout is already fully implemented.');
    else {
      checkedInteger(run.readyWeek!);
      check(run.completedWork === requiredWork && run.completedStaff === requiredStaff && run.readyWeek! >= run.startedWeek + Math.ceil(requiredStaff / U), 'Rollout activated without enough implementation weeks.');
      check(run.status === 'ready' ? run.readyWeek === state.week + 1 : run.readyWeek! <= state.week, 'Rollout activated at an invalid boundary.');
    }
  };
  const variants = new Set<string>(), pairs = new Set<string>(), perCompany: Record<string, number> = {};
  for (const [key, run] of Object.entries(models.applicationRuns)) {
    record(run, 'Model application'); id(run.id); id(run.sourceModelId); id(run.outputModelId); check(run.id === key && run.id.startsWith('application:'), 'Model application identity changed.'); owns(run.companyId); past(run.startedWeek); note(run.lastBottleneck);
    const rule = VARIANT_RULES[run.variant], source = models.versions[run.sourceModelId];
    check(rule && source && source.companyId === run.companyId && !source.runtimeVariant && hasCapabilityEvaluation(state, source.id), 'Deployment variant stacked methods or lost its evaluated source.');
    researched(run.companyId, rule.research, run.startedWeek);
    check(Object.values(models.reports).some(report => report.modelId === source.id && report.companyId === run.companyId && isCapabilitySuite(report.suiteId) && report.week <= run.startedWeek), 'Variant source was evaluated only after admission.');
    meter(run.completedWork, run.requiredWork); meter(run.completedStaff, run.requiredStaff); checkedInteger(run.physicalWork); checkedInteger(run.lastProgress);
    check(run.requiredWork > 0 && run.requiredStaff > 0 && run.lastProgress <= run.completedWork, 'Model application changed its metered costs.');
    check(savedVariantTerms(run), 'Model application has no saved variant effects.');
    check((run.completedWork === 0) === (run.physicalWork === 0), 'Model application has useful work without physical work, or physical work without useful work.');
    check(['running', 'paused', 'complete'].includes(run.status), 'Model application status is invalid.');
    const pair = run.companyId + ':' + source.id + ':' + run.variant; check(!pairs.has(pair), 'The same deployment variant was applied repeatedly.'); pairs.add(pair);
    perCompany[run.companyId] = (perCompany[run.companyId] ?? 0) + 1; check(perCompany[run.companyId] <= 128, 'Deployment variants exceed the company limit.');
    if (run.status === 'complete') {
      past(run.completedWeek!); check(run.completedWeek! >= run.startedWeek && run.completedWork === run.requiredWork && run.completedStaff === run.requiredStaff, 'Finished model application skipped its requirements.');
      const model = models.versions[run.outputModelId], expected = variantModel(state, run, run.completedWeek!);
      check(model && same(fixedModel(model), fixedModel(expected)) && model.trainingRunId === undefined && model.trainingEvidenceId === undefined, 'Deployment variant differs from its immutable source, paid application or saved penalties.');
      variants.add(model.id);
    } else check(run.completedWeek === undefined && !models.versions[run.outputModelId], 'An unfinished model application created its output.');
  }
  for (const model of Object.values(models.versions)) if (model.runtimeVariant) check(variants.has(model.id), 'Deployment variant has no completed application.');

  check(Object.keys(products.efficiencyInstalls).length <= Object.keys(products.offers).length * Object.keys(EFFICIENCY_RULES).length, 'Efficiency installations outnumber their product slots.');
  for (const [key, install] of Object.entries(products.efficiencyInstalls)) {
    record(install, 'Product efficiency installation'); id(install.id); id(install.productId); id(install.modelId); owns(install.companyId);
    const rule = EFFICIENCY_RULES[install.kind], product = products.offers[install.productId], primary = models.versions[install.modelId];
    check(rule && key === install.productId + ':' + install.kind && install.id.startsWith('efficiency:') && product?.companyId === install.companyId && primary?.companyId === install.companyId && hasCapabilityEvaluation(state, primary.id), 'Efficiency installation has missing or foreign inputs.');
    researched(install.companyId, rule.research, install.startedWeek); implementation(install); check(typeof install.enabled === 'boolean', 'Efficiency enabled flag is invalid.');
    if (install.kind !== 'routing') check(install.presetShareBps === undefined, 'Only a routing installation stores a preset request share.');
    if (install.kind !== 'evidence-links') check(install.retrievalId === undefined && install.evidencePacketId === undefined, 'An unrelated efficiency method captured an evidence checker.');
    if (install.kind === 'routing') {
      id(install.secondaryModelId); const secondary = models.versions[install.secondaryModelId!];
      check(secondary && secondary.companyId === install.companyId && secondary.id !== primary.id && secondary.architecture === primary.architecture && hasCapabilityEvaluation(state, secondary.id) && inheritedModelRights(state, secondary.id, content).hosted, 'Routing lost its separately evaluated compatible easy-request model.');
      const scale = (model: ModelVersion) => FAMILY_SERVING_MULTIPLIER[model.family] * modelWorkBps(model);
      check(scale(secondary) < scale(primary), 'Routing easy requests does not reduce model work.');
      check(product.kind === 'developer-api' ? secondary.capabilityBps.coding >= 5000 && secondary.reliabilityBps >= 8000 : product.kind === 'business-docs' ? secondary.capabilityBps.documents >= 5500 && secondary.reliabilityBps >= 9000 : secondary.capabilityBps.conversation >= 4500 && secondary.reliabilityBps >= 6500, 'Routing admitted a model below its product quality floor.');
      check(install.cacheKey === undefined && install.warmedWeek === undefined && install.lastServedWeek === undefined, 'Routing created cache storage without a cache installation.');
      check(Number.isSafeInteger(install.presetShareBps) && install.presetShareBps! >= 0 && install.presetShareBps! <= 10000, 'Routing has no stored preset request share.');
    } else if (install.kind === 'evidence-links') {
      id(install.retrievalId); id(install.evidencePacketId);
      const packet = state.slices.data.packets[install.evidencePacketId!], retrieval = products.retrievalInstalls[install.productId];
      check(product.kind === 'business-docs' && install.retrievalId === 'retrieval:' + install.productId
        && packet && (packet.companyId ?? state.playerCompanyId) === install.companyId && packet.prepared && packet.rights.hosted,
      'Evidence checks lack their owned prepared document source and product index.');
      check(retrieval && retrieval.companyId === install.companyId && retrieval.id === install.retrievalId && retrieval.startedWeek <= install.startedWeek,
        'Evidence checks were installed before their document index.');
      if (retrieval.evidence.packetId === install.evidencePacketId) check(retrieval.status === 'active' && retrieval.readyWeek! <= install.startedWeek,
        'Evidence checks were installed before the captured index became active.');
      check(install.secondaryModelId === undefined && install.cacheKey === undefined && install.warmedWeek === undefined && install.lastServedWeek === undefined,
        'Evidence checks acquired an unrelated model or cache state.');
    } else {
      check(install.secondaryModelId === undefined, 'Prefix cache selects an unrelated second model.');
      if (install.cacheKey !== undefined) {
        id(install.cacheKey); past(install.warmedWeek!); past(install.lastServedWeek!);
        check(install.cacheKey.startsWith('prefix:') && install.status === 'active' && install.enabled && install.warmedWeek! >= install.readyWeek! && install.warmedWeek! <= install.lastServedWeek!, 'Cache warmed before paid rollout or outside an enabled service window.');
      } else check(install.warmedWeek === undefined && install.lastServedWeek === undefined, 'Cache has warmth without a scoped identity.');
    }
  }
  const systems = new Set<string>();
  check(Object.keys(research.systemRollouts).length <= Object.keys(company.companies).length * Object.keys(SYSTEM_RULES).length, 'System rollouts exceed finite company methods.');
  for (const [key, rollout] of Object.entries(research.systemRollouts)) {
    record(rollout, 'System rollout'); id(rollout.id); owns(rollout.companyId); check(key === rollout.id && rollout.id.startsWith('system-rollout:'), 'System rollout identity changed.');
    const rule = SYSTEM_RULES[rollout.method]; check(rule, 'System rollout method is unknown.'); researched(rollout.companyId, rule.research, rollout.startedWeek); implementation(rollout);
    const pair = rollout.companyId + ':' + rollout.method; check(!systems.has(pair), 'System rollout was duplicated.'); systems.add(pair);
  }
  record(research.legacyAssistants, 'Legacy research assistant history');
  record(research.legacyAssistantCommands, 'Legacy research assistant queue proofs');
  check(!Object.hasOwn(research, 'assistantsByCompany'), 'Legacy research assistance was not migrated.');
  for (const [owner, { assistant, migratedWeek, reportId }] of Object.entries(research.legacyAssistants)) {
    record(assistant, 'Legacy research assistant'); owns(owner); past(migratedWeek);
    check(owner === assistant.companyId && systemApplied(state, owner, 'research-assistant'), 'Legacy research assistant has no owned active rollout.');
    const model = models.versions[assistant.modelId];
    const report = models.reports[reportId];
    check(model?.companyId === owner && report?.modelId === model.id && report.companyId === owner
      && report.heldOut && report.week <= migratedWeek && isCapabilitySuite(report.suiteId),
    'Legacy research assistant lacks its exact evaluated model.');
    past(assistant.lastWeek); note(assistant.lastBottleneck); check(typeof assistant.enabled === 'boolean', 'Research assistant enabled flag is invalid.');
    for (const value of [assistant.maxAssistedFte, assistant.requestedWork, assistant.executedWork, assistant.physicalWork, assistant.reviewStaff, assistant.assistedStaff, assistant.bonusStaff]) checkedInteger(value);
    check(assistant.lastWeek <= migratedWeek && assistant.maxAssistedFte >= U / 4 && assistant.maxAssistedFte <= 4 * U
      && assistant.maxAssistedFte % (U / 4) === 0, 'Legacy research assistance exceeds its time or staffing bounds.');
    check(assistant.executedWork <= assistant.requestedWork && assistant.reviewStaff <= assistant.maxAssistedFte / 10,
      'Research assistant exceeded its paid inference or review demand.');
    check((assistant.executedWork === 0) === (assistant.physicalWork === 0), 'Research assistant used free or phantom physical work.');
    check(assistant.assistedStaff <= Math.min(assistant.maxAssistedFte, assistant.reviewStaff * 10)
      && assistant.bonusStaff <= Math.floor(assistant.assistedStaff / 5), 'Research staff bonus exceeds reviewed assistance.');
    if (!assistant.enabled) check(assistant.assistedStaff === 0 && assistant.bonusStaff === 0 && assistant.executedWork === 0 && assistant.reviewStaff === 0, 'Disabled assistance created progress.');
  }
  check(Object.keys(research.legacyAssistantCommands).length <= 128, 'Legacy research assistant queue proofs exceed the old queue limit.');
  for (const [commandId, proof] of Object.entries(research.legacyAssistantCommands)) {
    id(commandId); owns(proof.companyId); checkedInteger(proof.issuedForWeek);
    check(proof.issuedForWeek > 0 && proof.payload.kind === 'configure_research_assistant'
      && models.versions[proof.payload.modelId]?.companyId === proof.companyId, 'Legacy research assistant queue proof is invalid.');
    const receipt = state.commandReceipts[commandId];
    if (receipt) check(receipt.week === proof.issuedForWeek, 'Legacy research assistant command resolved at the wrong week.');
  }
  for (const command of state.queuedCommands) {
    if (command.payload.kind !== 'configure_research_assistant') continue;
    const proof = research.legacyAssistantCommands[command.id];
    check(proof?.companyId === command.companyId && proof.issuedForWeek === command.issuedForWeek
      && same(proof.payload, command.payload), 'New research assistant configurations must use the model slot.');
  }
  for (const project of Object.values(research.projects)) if ((project.assistanceStaff ?? 0) > 0) {
    check(systemApplied(state, project.companyId, 'research-assistant'), 'Assisted research has no implemented rollout.');
  }
}
