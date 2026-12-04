import { findResearchProject } from '../modules/research-jobs';
import { assertResearchJobCancellation } from './research-job-cancellation-validation';
import { ordinaryCharterTrainingOutcome, studioCharterTrainingOutcome } from '../modules/studio-charter-training';
import { studioBehaviorOutcome } from '../modules/studio-curriculum';
import { isAISystemsResearch, isModelCustomizationResearch } from './research-scopes';
import { AI_SYSTEM_RESEARCH_IDS } from '../content/ai-systems';
import { isTechnologyDefinition } from '../content/research-eras';
import { assertEraResearchProject } from './research-era-validation';
import { isWorkloadEvaluationSuite } from '../modules/workload-evaluation';
import { CUSTOMIZATION_RESEARCH_IDS } from '../content/model-customization-research';
import { assertCustomTrainingRun, assertModelDesignInheritance } from './model-design-validation';
import { isCustomTrainingRecipe } from '../modules/model-design-training';
import { DESIGN_RESEARCH_IDS, TRAINING_WORKSPACES } from '../content/model-designs';
import { isKnownOrRetired } from '../content/retired-ids';
import { hasCapabilityEvaluation, inheritedModelRights } from '../modules/model-runtime';
import type { GameContent, GameState, ModelVersion, StaffRole } from '../contracts/types';
import type { ModelPolicy } from '../contracts/wave11-policy';
import type { TrainingPlan } from '../contracts/wave2-lab';
import { DATA_CATALOG, EVALUATION_SUITES, FAMILY_DESIGNS, TRAINING_PROFILES, TRAINING_RECIPES } from '../content/wave2-lab';
import { canonicalStateHash, canonicalEqual } from './canonical';
import { assertOperationalLogs } from './operational-log-validation';
import { checkedInteger, mulDiv } from './math';
import { BASE_BEHAVIOR, DOMAINS, packetSources } from '../modules/lab-planner';
import { dataCatalogResearch, eraPreparationStaff, eraPurchaseQualityBps } from '../modules/data-quality';
import { preparationTerms } from '../modules/lab-data';
import { researchKnownAt } from '../modules/era-technology-effects';
import { BASIC_SUITE, behaviorOutcomes } from '../modules/lab-evaluation';
import { hasResearch } from '../modules/research';
import { assertAdapterTrainingPlan } from '../modules/adapter-bank';
import { assertIndependentHoldoutsState } from '../modules/independent-holdouts';
import { isCapabilitySuite } from '../modules/evaluation-classification';
import { POLICY_DATA_ID, POLICY_RESEARCH_IDS } from '../content/wave11-policy';
import { policyEvidenceFromPackets } from '../modules/policy-training';
import { assertWave11PolicyHoldouts } from './wave11-policy-validation';
import { assertStudioCharacterState } from './studio-character-validation';
import { assertFrontierEvaluationState } from './frontier-evaluation-validation';
import { assertTrainingReplay } from './wave15-replay-validation';
import { assertTrainingCurriculum } from './wave17-curriculum-validation';
import { trainingEvidenceFingerprint } from '../modules/replay-curriculum';
import { assertSyntheticTraining } from './wave26-synthetic-validation';
import { isCoreSkill } from '../modules/studio-teacher';
import { CAPABILITY_TRAINING_KINDS, assertFrozenCorpus, assertTrainedModelBounds, assertTrainingAdmissionAndFee, assertTrainingPlanBounds, storedOrdinaryTrainingIdentity } from './training-plan-validation';
const check = (condition: unknown, message: string): void => { if (!condition) throw new Error(message); };
const same = (a: unknown, b: unknown): boolean => canonicalEqual(a, b);
function record(value: unknown, label: string): void { check(!!value && typeof value === 'object' && !Array.isArray(value), label + ' must be a record.'); }
function bps(value: number, label = 'Lab score'): void { checkedInteger(value); check(value <= 10000, label + ' exceeds 100%.'); }
function id(value: unknown): void { check(typeof value === 'string' && value.length > 0 && value.length <= 160 && !['__proto__', 'prototype', 'constructor'].includes(value), 'Lab identifier is invalid.'); }
function unique(values: readonly string[], label: string): void { check(Array.isArray(values) && values.length <= 10000, label + ' must be a bounded list.'); values.forEach(id); check(new Set(values).size === values.length, label + ' contains duplicates.'); }
function meter(done: number, required: number): void { checkedInteger(done); checkedInteger(required); check(done <= required, 'Lab progress exceeds its frozen requirement.'); }
function scores(value: ModelVersion['capabilityBps']): void { record(value, 'Capability vector'); for (const domain of DOMAINS) bps(value[domain]); }

/** An ordinary adaptation can only carry the charter that its own parent actually earned. */
function assertOrdinaryCharter(plan: TrainingPlan, base: ModelVersion): void {
  const studio = base.modelDesign?.studio, inheritance = plan.inheritedCharter;
  if (plan.kind !== 'adaptation' || !studio?.charter) {
    check(inheritance === null, 'Ordinary training invented a charter inheritance.');
    return;
  }
  const parent = studio.charter, parentTerms = studio.charterTerms;
  check(inheritance && parentTerms && studio.characterForecast, 'Ordinary adaptation lost the charter its parent earned.');
  const { charter, terms } = inheritance!;
  check(same(terms.before, parent) && same(charter.weights, parent.weights) && same(charter.evidence, parent.evidence)
    && charter.strengthBps === mulDiv(parent.strengthBps, studio.characterForecast!.goalStability, 10000), 'Ordinary adaptation changed its retained charter.');
  check(same(terms.beforeBehaviorBps, parentTerms!.afterBehaviorBps) && terms.baseServingWorkBps === parentTerms!.baseServingWorkBps
    && terms.beforeServingBps === parentTerms!.afterServingBps && terms.afterServingBps === terms.beforeServingBps, 'Ordinary adaptation changed the charter terms it started with.');
  const { confidentErrorBps, falseRefusalBps, unsafeComplianceBps } = terms.afterBehaviorBps;
  check([confidentErrorBps, falseRefusalBps, unsafeComplianceBps].every(rate => Number.isSafeInteger(rate) && rate > 0 && rate <= 100000), 'Ordinary adaptation has invalid behavior multipliers.');
}
function behavior(value: { confidentErrorBps: number; falseRefusalBps: number }): void { record(value, 'Model behavior'); bps(value.confidentErrorBps); bps(value.falseRefusalBps); }
const STAFF_ROLES: readonly StaffRole[] = ['research', 'ml', 'data', 'infrastructure', 'commercial', 'hardware'];
/** Most cases a saved report may hold, whatever any suite asks for today. */
const MAX_REPORT_CASES = 1000;
const dataCatalogIds: ReadonlySet<string> = new Set(DATA_CATALOG.map(item => item.id));
/** A saved policy trait: hard bounds, not today's lineage targets. */
function policyBounds(value: ModelPolicy | undefined, withCharter: boolean): boolean {
  return !!value && typeof value === 'object' && !Array.isArray(value) && typeof value.protocol === 'string' && value.protocol.length > 0 && value.protocol.length <= 160
    && Number.isSafeInteger(value.baselineUnsafeComplianceBps) && Number.isSafeInteger(value.currentUnsafeComplianceBps)
    && value.currentUnsafeComplianceBps >= 0 && value.currentUnsafeComplianceBps <= (withCharter ? 10000 : value.baselineUnsafeComplianceBps) && value.baselineUnsafeComplianceBps <= 10000;
}
/** A saved planner trait: hard bounds, not today's curriculum targets. */
function plannerBounds(value: unknown): boolean {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const trait = value as { baselineRepeatBps: number; currentRepeatBps: number };
  return Object.keys(trait).sort().join() === 'baselineRepeatBps,currentRepeatBps' && Number.isSafeInteger(trait.baselineRepeatBps) && Number.isSafeInteger(trait.currentRepeatBps)
    && trait.currentRepeatBps >= 0 && trait.currentRepeatBps <= trait.baselineRepeatBps && trait.baselineRepeatBps <= 10000;
}

/** Validates frozen laboratory plans, source identity, evidence-only reports and company-scoped knowledge. */
export function assertWave2LabState(state: GameState, content: GameContent): void {
  const { company, data, models, research } = state.slices;
  assertOperationalLogs(state);
  const ownCompany = (companyId: string) => check(Object.hasOwn(company.companies, companyId), 'Lab record has an unknown company.');
  const past = (week: number) => { checkedInteger(week); check(week <= state.week, 'Lab record comes from a future week.'); };
  for (const packet of Object.values(data.packets)) {
    check(packet.companyId !== undefined, 'Data packet has no company owner.'); ownCompany(packet.companyId!);
    check(!Object.hasOwn(packet, 'archived') || packet.archived === true, 'Dataset archival must be true or omitted.');
    id(packet.catalogId); unique(packet.sourceIds!, 'Data source identity'); check(packet.sourceIds!.length > 0, 'A data packet needs a source identity.');
    checkedInteger(packet.rawUnits); checkedInteger(packet.readyUnits); bps(packet.qualityBps); check(packet.readyUnits <= packet.rawUnits, 'Ready data exceeds raw data.');
    record(packet.coverageBps, 'Data coverage'); for (const domain of DOMAINS) bps(packet.coverageBps[domain]);
    if (packet.behaviorUnits !== undefined) { checkedInteger(packet.behaviorUnits); check(packet.behaviorUnits <= packet.rawUnits, 'Behavior evidence exceeds raw data.'); }
    if (packet.broadUnits !== undefined) { checkedInteger(packet.broadUnits); check(packet.broadUnits <= packet.rawUnits, 'Broad evidence exceeds raw data.'); }
    if (packet.revision !== undefined) checkedInteger(packet.revision);
    const policyLabels = packet.catalogId === POLICY_DATA_ID;
    check(policyLabels === (packet.policy !== undefined), 'Policy paired labels changed provenance or appeared in an ordinary dataset.');
    if (policyLabels) {
      const provenance = packet.policy!; record(provenance, 'Policy label provenance'); id(provenance.protocol); checkedInteger(provenance.pairs);
      check(provenance.sourceId === POLICY_DATA_ID && provenance.pairs > 0 && provenance.pairs <= packet.rawUnits, 'Policy paired labels changed provenance.');
      check(!packet.feedback && packet.rawUnits > 0 && packet.behaviorUnits === 0 && packet.broadUnits === 0
        && Object.values(packet.coverageBps).every(value => value === 0), 'Policy contrast pairs invented generic feedback, capability, behavior or broad evidence.');
      const jobs = Object.values(data.preparationJobs).filter(job => job.packetId === packet.id);
      const current = jobs.filter(job => job.status !== 'cancelled');
      check(current.length <= 1 && (!packet.prepared || current.length === 1) && (!packet.parentPacketId || jobs.length === 1),
        'Policy labels have no unique paid preparation or curation job.');
      for (const job of jobs) {
        const admission = state.commandReceipts[job.id.slice('preparation-'.length)];
        check(job.companyId === packet.companyId && job.kind === (packet.parentPacketId ? 'curate' : 'prepare')
          && job.sourcePacketId === packet.parentPacketId, 'Policy label preparation changed its source or method.');
        check(job.id.startsWith('preparation-') && admission?.status === 'accepted' && admission.week === job.startedWeek,
          'Policy labels have no accepted preparation admission at their saved boundary.');
        check((job.status === 'cancelled' || packet.prepared === (job.status === 'complete')) && packet.readyUnits === (packet.prepared ? packet.rawUnits : 0),
          'Policy labels became ready before their paid preparation completed.');
        if (job.status === 'complete') check(job.completedStaff === job.requiredStaff && job.completedWeek !== undefined
          && job.completedWeek >= job.startedWeek && job.completedWeek <= state.week, 'Policy labels omitted completed data-staff work.');
        if (packet.parentPacketId) {
          const parentJob = Object.values(data.preparationJobs).find(item => item.packetId === packet.parentPacketId && item.status === 'complete');
          check(packet.id === 'curated-' + job.id.slice('preparation-'.length) && parentJob?.status === 'complete'
            && parentJob.completedWeek! < job.startedWeek, 'Policy curation has no previously prepared source or immutable revision identity.');
        } else check(packet.purchasedWeek! < job.startedWeek, 'Policy labels were prepared before their purchase was available.');
      }
    }
    if (packet.parentPacketId) {
      const parent = data.packets[packet.parentPacketId];
      check(parent && parent.companyId === packet.companyId && parent.prepared, 'Data revision has no owned prepared parent.');
      check(packet.revision === (parent.revision ?? 0) + 1 && same(packetSources(packet), packetSources(parent)) && packet.catalogId === parent.catalogId, 'Data revision changed source identity or revision order.');
      const cleanup = !!packet.deduplication && packet.deduplication.sourcePacketId === parent.id;
      // The quality gain is the one recorded when the revision was made.
      checkedInteger(packet.qualityGainBps!); bps(packet.qualityGainBps!, 'Revision quality gain');
      check(packet.rawUnits === parent.rawUnits && packet.qualityBps === parent.qualityBps + packet.qualityGainBps! && (!cleanup || packet.qualityGainBps === 0)
        && same(packet.coverageBps, parent.coverageBps) && same(packet.rights, parent.rights) && same(packet.policy ?? null, parent.policy ?? null)
        && packet.behaviorUnits === parent.behaviorUnits && packet.broadUnits === parent.broadUnits, 'Data revision manufactured volume, coverage, rights, or an invalid quality gain.');
      if (cleanup) {
        const receipt = packet.deduplication!, rollout = research.systemRollouts[receipt.rolloutId];
        record(receipt, 'Cleanup receipt');
        for (const value of [receipt.sourceUnits, receipt.duplicateProcessingUnits, receipt.processedUnits]) checkedInteger(value);
        bps(receipt.reductionBps, 'Cleanup reduction');
        check(!parent.deduplication && parent.readyUnits === parent.rawUnits && receipt.sourceUnits === parent.rawUnits
          && receipt.processedUnits === receipt.sourceUnits + receipt.duplicateProcessingUnits && receipt.reductionBps > 0
          && receipt.reductionBps <= mulDiv(receipt.duplicateProcessingUnits, 10000, receipt.processedUnits), 'Cleanup changed its processing receipt or compounded an earlier saving.');
        check(rollout && rollout.companyId === packet.companyId && rollout.method === 'deduplication' && rollout.status === 'active' && hasResearch(state, packet.companyId!, 'R2A'), 'Cleanup has no installed researched system.');
        const jobs = Object.values(data.preparationJobs).filter(job => job.packetId === packet.id);
        check(jobs.length === 1 && jobs[0].kind === 'deduplicate' && jobs[0].sourcePacketId === parent.id && rollout.readyWeek! <= jobs[0].startedWeek, 'Cleanup has no unique paid preparation job or preceded system activation.');
        check(packet.prepared === (jobs[0].status === 'complete'), 'Cleanup supplied usable evidence before its data work finished.');
      } else {
        check(same(packet.deduplication ?? null, parent.deduplication ?? null), 'Curation invented or discarded an inherited cleanup receipt.');
        if (packet.deduplication) {
          const jobs = Object.values(data.preparationJobs).filter(job => job.packetId === packet.id);
          check(jobs.length === 1 && jobs[0].kind === 'curate' && packet.prepared === (jobs[0].status === 'complete'), 'A cleaned curation revision skipped its own preparation work.');
        }
      }
    } else {
      check(packet.deduplication === undefined && packet.qualityGainBps === undefined, 'An original source has an unearned cleanup receipt or quality gain.');
    }
    // A purchased packet keeps the edition it was bought as; only its purchase proof is checked.
    if (dataCatalogIds.has(packet.catalogId!) && !packet.parentPacketId) {
      check(same(packet.sourceIds, [packet.catalogId]), 'Purchased evidence changed its source identity.');
      id(packet.purchaseFactId); past(packet.purchasedWeek!);
      check(company.postedFacts[packet.purchaseFactId!], 'Purchased data has no posted purchase charge.');
      const edition = DATA_CATALOG.find(item => item.id === packet.catalogId)!;
      const eraGate = dataCatalogResearch(edition.id);
      const eraQuality = eraPurchaseQualityBps(state, packet.companyId!, edition, packet.purchasedWeek!);
      if (eraGate) {
        const purchase = state.commandReceipts[packet.purchaseFactId!.slice('data-purchase-'.length)];
        check(researchKnownAt(state, packet.companyId!, eraGate.id, packet.purchasedWeek!) && packet.purchaseFactId!.startsWith('data-purchase-')
          && purchase?.status === 'accepted' && purchase.week === packet.purchasedWeek, 'Era data has no paid purchase after its discovery.');
        check(packet.id === `data-${packet.companyId}-${edition.id}` && packet.rawUnits === edition.rawUnits
          && same(packet.coverageBps, edition.coverageBps) && same(packet.advancedCoverageBps, edition.advancedCoverageBps)
          && same(packet.rights, edition.rights) && packet.behaviorUnits === edition.behaviorUnits && packet.broadUnits === edition.broadUnits,
        'Era data changed the source volume, rights, or learning profile it was sold with.');
      }
      if (eraGate || eraQuality !== edition.qualityBps) check(packet.qualityBps === eraQuality, 'Purchased data changed its earned quality at purchase.');
      if (policyLabels) {
        const purchase = state.commandReceipts[packet.purchaseFactId!.slice('data-purchase-'.length)];
        check(packet.id === `data-${packet.companyId}-${POLICY_DATA_ID}` && packet.purchaseFactId!.startsWith('data-purchase-') && purchase?.status === 'accepted' && purchase.week === packet.purchasedWeek,
          'Policy labels have no accepted paid source purchase at their saved boundary.');
      }
    }
  }
  const cleanupIdentities = new Set<string>();
  for (const job of Object.values(data.preparationJobs)) {
    const packet = data.packets[job.packetId]; check(packet && packet.companyId === job.companyId, 'Preparation is using another company’s data.');
    meter(job.completedStaff, job.requiredStaff); check(job.requiredStaff > 0, 'Data preparation has no staff requirement.');
    if (job.kind === 'curate') {
      check(job.sourcePacketId === packet.parentPacketId && hasResearch(state, job.companyId, 'R2'), 'Curation source lineage is invalid.');
    } else if (job.kind === 'deduplicate') {
      const source = job.sourcePacketId ? data.packets[job.sourcePacketId] : undefined;
      check(source && source.prepared && job.sourcePacketId === packet.parentPacketId && packet.deduplication?.sourcePacketId === source.id
        && hasResearch(state, job.companyId, 'R2A'), 'Cleanup source lineage is invalid.');
      const identity = canonicalStateHash({ companyId: job.companyId, sourceIds: packetSources(source!), qualityBps: source!.qualityBps });
      if (job.status !== 'cancelled') {
        check(!cleanupIdentities.has(identity), 'Cleanup duplicated the same source and quality revision.'); cleanupIdentities.add(identity);
      }
    } else {
      check(job.kind === undefined || job.kind === 'prepare', 'Unknown data preparation method.');
      const originalStaff = preparationTerms(packet, content).staff;
      const eraStaff = eraPreparationStaff(state, job.companyId, originalStaff, job.startedWeek);
      if (eraStaff !== originalStaff || dataCatalogResearch(packet.catalogId ?? '')) check(job.requiredStaff === eraStaff, 'Preparation changed its staff requirement after admission.');
    }
  }
  const trainingIdentities = new Set<string>();
  const recipeIds = new Set(TRAINING_RECIPES.map(item => item.id)), researchIds = new Set(content.research.map(item => item.id));
  for (const run of Object.values(models.trainingRuns)) {
    check(isKnownOrRetired('recipes', run.recipeId, recipeIds), 'Training recipe is not authored.');
    if (isCustomTrainingRecipe(run.recipeId) || run.plan?.modelDesign) { assertCustomTrainingRun(state, run, content, trainingIdentities); continue; }
    check(run.plan?.advanced === undefined, 'An ordinary training plan cannot invent advanced skill training.');
    const base = models.versions[run.baseModelId];
    check(base && base.companyId === run.companyId, 'Training has no saved base model of its own company.');
    check(data.packets[run.packetId]?.companyId === run.companyId, 'Training primary evidence belongs to another company.');
    if (!run.plan) {
      check(run.requiredWork > 0 && run.requiredMemory > 0, 'Legacy opening training has no work or memory requirement.');
      continue;
    }
    const plan = run.plan; assertTrainingPlanBounds(run, plan); assertOrdinaryCharter(plan, base);
    check(plan.foundationRights === undefined || (plan.kind === 'foundation' && plan.foundationRights === 'independent'), 'Only a new foundation can start an independent rights lineage.');
    assertSyntheticTraining(state, run);
    const trainsCapabilities = CAPABILITY_TRAINING_KINDS.includes(plan.kind), rebuildsDesign = ['foundation', 'distillation'].includes(plan.kind);
    check(Object.hasOwn(FAMILY_DESIGNS, plan.family) && (rebuildsDesign || plan.family === base.family), 'A specialization changed model size.');
    const inheritsDesign = !!base.modelDesign && !rebuildsDesign;
    if (inheritsDesign) check(same(plan.ceilings, base.modelDesign!.ceilings), 'Training changed the ceilings of its inherited design.');
    assertAdapterTrainingPlan(state, run);
    if (plan.parentScores !== undefined) {
      check(plan.kind === 'adaptation' && !!base.trainingRunId && !base.runtimeVariant && !plan.adapter,
        'Only an ordinary adaptation of a trained checkpoint can continue its parent.');
      check(same(plan.parentScores, { capabilityBps: base.capabilityBps, reliabilityBps: base.reliabilityBps }),
        'Continued training must use the exact selected parent scores.');
    }
    if (plan.adapter) check(plan.residentMU === plan.adapter.baseResidentMU + plan.adapter.adapterMemoryMU, 'Adapter training erased its base or adapter residency.');
    else if (inheritsDesign) check(plan.residentMU === base.residentMU, 'Training changed the memory of its inherited design.');
    check(plan.workspace === undefined || (Object.hasOwn(TRAINING_WORKSPACES, plan.workspace) && trainsCapabilities), 'Unknown or ineligible training workspace.');
    const workspace = plan.workspace ? TRAINING_WORKSPACES[plan.workspace] : undefined;
    check(Object.hasOwn(TRAINING_PROFILES, plan.profile), 'Unknown training profile.');
    if (!trainsCapabilities) check(plan.profile === 'balanced' && !plan.profileApplied, 'Behavior curricula cannot acquire a free capability target tier.');
    unique(plan.methods, 'Applied training methods');
    for (const method of plan.methods) check(isKnownOrRetired('research', method, researchIds) && hasResearch(state, run.companyId, method), 'Training applied unavailable research.');
    for (const method of plan.methods.filter(id => DESIGN_RESEARCH_IDS.includes(id))) {
      const discovery = findResearchProject(research, run.companyId, method);
      check(discovery?.status === 'complete' && discovery.availableWeek! <= run.startedWeek, 'Training began before its model design research was available.');
    }
    if (plan.methods.includes('R4')) check(plan.kind === 'adaptation', 'Efficient adaptation cannot discount foundation or behavior work.');
    if (plan.architecture === 'sparse') check(plan.methods.includes('R14'), 'Sparse architecture omitted its research gate.');
    else check(!plan.methods.includes('R14'), 'Dense training cannot claim a sparse work discount.');
    if (workspace) check(plan.methods.includes(workspace.researchId), 'The selected workspace is missing its research method.');
    if (plan.kind === 'policy') check(plan.deduplication === undefined, 'Policy labels have no cleanup saving.');
    check(plan.methods.includes('R2A') === !!(plan.deduplication || plan.replay?.deduplication || plan.curriculum?.tracks?.some(track => track.deduplication)), 'Training changed its frozen cleanup saving or applied an unearned method.');
    if (plan.kind !== 'foundation') check(plan.architecture === base.architecture, 'A specialization changed its saved architecture.');
    check(!base.runtimeVariant, 'Training silently consumed a deployment variant.');
    if (!plan.methods.includes('R3')) check(plan.checkpointOverheadRequired === 0, 'Checkpoint overhead needs automated checkpoints.');
    meter(run.preparationCompleted ?? 0, plan.preparationRequired);
    if ((run.preparationCompleted ?? 0) < plan.preparationRequired) check(run.completedWork === 0 && (run.checkpointOverheadCompleted ?? 0) === 0, 'Training began before foundation design was complete.');
    meter(run.checkpointOverheadCompleted ?? 0, plan.checkpointOverheadRequired);
    let allowedOverhead = 0;
    for (const point of plan.checkpoints) if (run.completedWork >= mulDiv(run.requiredWork, point.atBps, 10000, 'ceil')) allowedOverhead += point.overheadWork;
    check((run.checkpointOverheadCompleted ?? 0) <= allowedOverhead, 'Checkpoint overhead was paid before its saved milestone.');
    let cumulativeOverhead = 0;
    for (const point of plan.checkpoints) {
      cumulativeOverhead += point.overheadWork;
      const milestone = mulDiv(run.requiredWork, point.atBps, 10000, 'ceil');
      if ((run.checkpointOverheadCompleted ?? 0) < cumulativeOverhead) check(run.completedWork <= milestone, 'Training skipped a required checkpoint charge.');
    }
    const corpus = plan.corpus; assertFrozenCorpus(state, run.companyId, corpus, 'Training corpus', 20);
    check(corpus.packetIds.includes(run.packetId) && corpus.rights.hosted, 'Training corpus has no primary evidence or hosted rights.');
    check(run.evidence.companyId === run.companyId && same(run.evidence.sourceIds, corpus.sourceIds) && run.evidence.readyUnits === corpus.distinctUnits
      && run.evidence.rawUnits === corpus.distinctUnits && same(run.evidence.rights, corpus.rights), 'Saved training evidence differs from its admitted corpus.');
    check(run.evidence.policy === undefined, 'Aggregate training evidence claimed to be an original policy-label packet.');
    const operationsSource = corpus.packetIds.length === 1 ? data.packets[run.packetId]?.operationalLog : undefined;
    check(same(run.evidence.operationalLog ?? null, operationsSource ?? null), 'Training evidence changed its operational log lineage.');
    assertTrainingCurriculum(state, run);
    if (plan.curriculum === undefined) assertTrainingReplay(state, run);
    const identity = storedOrdinaryTrainingIdentity(state, run, plan);
    check(plan.identity === identity.identity && (plan.replay ?? plan.curriculum ?? { ordinaryIdentity: identity.ordinary }).ordinaryIdentity === identity.ordinary,
      'Training identity does not match its stored choices.');
    if (run.status !== 'cancelled') {
      check(!trainingIdentities.has(plan.identity), 'Training identity was repeated to reroll an outcome.'); trainingIdentities.add(plan.identity);
    }
    check(plan.lineageId === (plan.kind === 'foundation' ? 'foundation-' + plan.identity : (base.trainingRunId ? models.trainingRuns[base.trainingRunId]?.plan?.lineageId ?? lineageRootId(base, state) : base.id)), 'Training lineage anchor changed.');
    assertTrainingAdmissionAndFee(state, run, plan, plan.kind === 'policy' || plan.replay !== undefined || plan.curriculum !== undefined);
    if (plan.kind !== 'foundation') check(same(plan.foundationAnchor, base.foundationAnchor ?? lineageRootModel(base, state).capabilityBps), 'Training compounded a previous gain into its saved anchor.');
    const anchor = plan.foundationAnchor, expectedAnchors = structuredClone(trainsCapabilities ? anchor : base.capabilityBps);
    if (plan.kind === 'distillation' && plan.teacher && isCoreSkill(plan.teacher.domain)) expectedAnchors[plan.teacher.domain] = anchor[plan.teacher.domain];
    check(same(run.anchorScores, expectedAnchors), 'Training compounded a previous gain into its saved anchor.');
    for (const domain of DOMAINS) {
      const trained = trainsCapabilities || (plan.kind === 'distillation' && plan.teacher?.domain === domain) || (plan.kind === 'synthetic' && plan.synthetic?.domain === domain);
      if (trained) check(plan.targets[domain] <= plan.ceilings[domain], 'Training target exceeds its frozen ceiling.');
      else check(plan.targets[domain] === base.capabilityBps[domain], 'Training changed a skill it does not train.');
    }
    if (plan.kind === 'synthetic') check(plan.synthetic && plan.targets[plan.synthetic.domain] === plan.synthetic.targetBps, 'Synthetic training changed its frozen target.');
    if (plan.kind === 'distillation') {
      check(plan.teacher && plan.family === 'compact' && plan.architecture === 'dense', 'Distillation lost its compact teacher/student configuration.');
      const teacher = plan.teacher!, model = models.versions[teacher.modelId];
      if (!isCoreSkill(teacher.domain)) throw new Error('Guided distillation needs a core teacher skill.');
      check(model && model.companyId === run.companyId && hasCapabilityEvaluation(state, model.id), 'Distillation teacher is missing, foreign or unevaluated.');
      const rights = inheritedModelRights(state, teacher.modelId, content);
      check(same(teacher.rights, rights) && rights.weights && teacher.scoreBps === model.capabilityBps[teacher.domain] && teacher.studentAnchorBps === anchor[teacher.domain]
        && plan.targets[teacher.domain] <= teacher.scoreBps, 'Distillation transferred a teacher score it does not have or laundered rights.');
      checkedInteger(teacher.requiredWork); check(teacher.requiredWork > 0 && teacher.residentMU === model.residentMU, 'Teacher generation changed its frozen workload or memory.');
      meter(run.teacherWorkCompleted ?? 0, teacher.requiredWork); checkedInteger(run.teacherPhysicalWork ?? 0);
      if ((run.preparationCompleted ?? 0) < plan.preparationRequired) check((run.teacherWorkCompleted ?? 0) === 0, 'Teacher generation preceded data preparation.');
      if ((run.teacherWorkCompleted ?? 0) < teacher.requiredWork) check(run.completedWork === 0 && (run.checkpointOverheadCompleted ?? 0) === 0, 'Student updates began before teacher generation finished.');
      check((run.teacherWorkCompleted ?? 0) === 0 || (run.teacherPhysicalWork ?? 0) > 0, 'Teacher generation has no physical inference work.');
      if (run.status === 'complete') check(run.teacherWorkCompleted === teacher.requiredWork, 'A completed student omitted teacher inference.');
      check(plan.feeCents > 0, 'Distillation setup fee was not posted.');
    } else check(plan.teacher === undefined && run.teacherWorkCompleted === undefined && run.teacherPhysicalWork === undefined, 'An ordinary recipe contains unaccounted teacher work.');
    const rootBehavior = lineageRootModel(base, state).behavior ?? BASE_BEHAVIOR, baseBehavior = base.behavior ?? BASE_BEHAVIOR;
    check(same(plan.behaviorAnchor, rootBehavior), 'Calibration changed its saved lineage anchor.');
    if (plan.kind === 'calibration') check(plan.behaviorTarget.confidentErrorBps <= rootBehavior.confidentErrorBps && plan.behaviorTarget.falseRefusalBps === baseBehavior.falseRefusalBps, 'Calibration invented a capability or refusal gain.');
    else if (plan.kind === 'policy') {
      const receipt = plan.policy; record(receipt, 'Policy training receipt');
      for (const value of [receipt!.qualityBps, receipt!.baselineUnsafeComplianceBps, receipt!.baselineFalseRefusalBps, receipt!.targetUnsafeComplianceBps, receipt!.targetFalseRefusalBps]) bps(value);
      checkedInteger(receipt!.distinctPairs);
      check(receipt!.distinctPairs > 0 && receipt!.targetUnsafeComplianceBps <= receipt!.baselineUnsafeComplianceBps && receipt!.baselineFalseRefusalBps === rootBehavior.falseRefusalBps,
        'Policy training changed its paired evidence, fixed lineage anchors or authored tradeoff.');
      // The paired evidence is what the plan's own corpus packets hold (saved records, no table).
      const evidence = policyEvidenceFromPackets(corpus.packetIds.map(packetId => data.packets[packetId]));
      check(evidence.distinctPairs > 0 && same(receipt!.sourceIds, evidence.sourceIds) && receipt!.distinctPairs === evidence.distinctPairs && receipt!.qualityBps === evidence.qualityBps,
        'Policy training changed its paired evidence.');
      for (const packetId of corpus.packetIds.filter(packetId => data.packets[packetId].policy)) {
        const prepared = Object.values(data.preparationJobs).find(job => job.packetId === packetId && job.status === 'complete');
        check(prepared?.status === 'complete' && prepared.completedWeek! < run.startedWeek, 'Policy training used paired labels before their paid preparation became available.');
      }
      check(plan.behaviorTarget.confidentErrorBps === baseBehavior.confidentErrorBps
        && plan.behaviorTarget.falseRefusalBps === receipt!.targetFalseRefusalBps, 'Policy training invented confidence gains or changed its refusal target.');
      for (const researchId of POLICY_RESEARCH_IDS) {
        const discovery = findResearchProject(research, run.companyId, researchId);
        check(plan.methods.includes(researchId) && discovery?.status === 'complete' && discovery.availableWeek! <= run.startedWeek,
          'Policy training began before both researched methods became available.');
      }
    }
    else check(same(plan.behaviorTarget, plan.kind === 'foundation' ? BASE_BEHAVIOR : baseBehavior), 'A capability recipe silently changed model behavior.');
    if (plan.kind !== 'policy') check(plan.policy === undefined, 'An ordinary training recipe acquired unearned policy targets.');
    const expectedInheritedPolicy = plan.kind !== 'policy' && plan.kind !== 'foundation' ? base.policy : undefined;
    check(same(plan.inheritedPolicy ?? null, expectedInheritedPolicy ?? null), 'Training changed its inherited policy or a fresh foundation retained old policy gains.');
    if (plan.kind === 'planning') {
      check(plannerBounds(plan.planner), 'Planning target is outside its bounds.');
      check(corpus.behaviorUnits > 0 && plan.methods.includes('R11A'), 'Planning curriculum has no behavior evidence or researched method.');
      const discovery = findResearchProject(research, run.companyId, 'R11A');
      check(discovery?.status === 'complete' && discovery.availableWeek! <= run.startedWeek, 'Planner training began before its method became available.');
    } else check(same(plan.planner ?? null, (plan.kind === 'foundation' ? undefined : base.planner) ?? null), 'Training changed its inherited planner trait.');
    const keepsReliability = ['calibration', 'planning', 'policy', 'synthetic'].includes(plan.kind);
    if (keepsReliability) check(plan.reliabilityTargetBps === base.reliabilityBps && run.anchorReliabilityBps === base.reliabilityBps, 'Reliability target changed.');
    else {
      bps(run.anchorReliabilityBps);
      if (plan.kind !== 'foundation' && !base.foundationAnchor) check(run.anchorReliabilityBps === lineageRootModel(base, state).reliabilityBps, 'Reliability compounded a prior gain into its anchor.');
    }
    if (plan.kind === 'foundation') check(plan.feeCents > 0, 'Foundation setup fee was not posted.');
    unique(run.checkpointModelIds ?? [], 'Saved checkpoint versions');
    for (const checkpointId of run.checkpointModelIds ?? []) check(models.versions[checkpointId]?.trainingRunId === run.id, 'Checkpoint points to another training run.');
    if (run.status === 'complete') check((run.preparationCompleted ?? 0) === plan.preparationRequired && (run.checkpointOverheadCompleted ?? 0) === plan.checkpointOverheadRequired, 'Completed training skipped preparation or checkpoint overhead.');
  }
  for (const model of Object.values(models.versions)) {
    if (model.behavior) behavior(model.behavior); if (model.foundationAnchor) scores(model.foundationAnchor);
    if (model.policy !== undefined) {
      check(policyBounds(model.policy, !!model.modelDesign?.studio.charterTerms), 'Model policy is outside its bounds.');
      check(model.trainingRunId || model.runtimeVariant, 'An untrained model acquired policy learning.');
      if (model.runtimeVariant) check(same(model.policy, models.versions[model.runtimeVariant.sourceModelId]?.policy), 'A deployment variant changed its source policy.');
    }
    if (model.planner !== undefined) {
      check(plannerBounds(model.planner), 'Model planner is outside its bounds.');
      check(model.trainingRunId || model.runtimeVariant, 'An untrained model acquired a planner trait.');
      if (model.runtimeVariant) check(same(model.planner, models.versions[model.runtimeVariant.sourceModelId]?.planner), 'A deployment variant changed its source planner.');
    }
    if (!model.trainingRunId) continue;
    const run = models.trainingRuns[model.trainingRunId]; if (!run) continue;
    const plan = run.plan; if (!plan) { check(model.planner === undefined && model.policy === undefined, 'Legacy training did not earn a planner or policy trait.'); continue; }
    const point = plan.checkpoints.find(item => model.id === (item.atBps === 10000 ? run.outputModelId : 'checkpoint-' + run.id + (item.atBps === 5000 ? '' : '-' + item.atBps)));
    check(point, 'Model is not a named checkpoint in its frozen run.');
    const work = mulDiv(run.requiredWork, point!.atBps, 10000, 'ceil');
    check(work <= run.completedWork, 'Model has not earned its saved work.');
    const owed = plan.checkpoints.filter(item => item.atBps <= point!.atBps).reduce((sum, item) => sum + item.overheadWork, 0);
    check((run.checkpointOverheadCompleted ?? 0) >= owed, 'Checkpoint model was saved without paying its overhead.');
    // The scores are what the run produced when the checkpoint was saved. They are history and
    // are not re-run through today's training formula; they only have to stay within the plan.
    assertTrainedModelBounds(model, run, plan, work);
    check(!!model.planner === !!plan.planner && (plan.kind === 'planning' ? model.planner!.baselineRepeatBps === plan.planner!.baselineRepeatBps
      && model.planner!.currentRepeatBps >= plan.planner!.currentRepeatBps : same(model.planner ?? null, plan.planner ?? null)), 'Model planning trait differs from its frozen plan.');
    const studio = plan.modelDesign?.studio;
    if (plan.inheritedCharter) {
      const chartered = ordinaryCharterTrainingOutcome(plan.inheritedCharter, plan.behaviorTarget, plan.inheritedPolicy, work, run.requiredWork);
      check(same(model.behavior, chartered.behavior) && same(model.policy ?? null, chartered.policy ?? null), 'Ordinary model behavior differs from its frozen charter.');
    } else if (studio?.charterTerms) {
      const policy = studioBehaviorOutcome(studio.stages, plan.behaviorTarget, plan.inheritedPolicy, work)?.policy ?? plan.inheritedPolicy;
      check(same(model.policy ?? null, studioCharterTrainingOutcome(studio, plan.behaviorTarget, policy, work).policy ?? null), 'Model policy differs from its frozen charter and stages.');
    } else check(plan.kind === 'policy' ? !!model.policy === !!plan.policy && (!model.policy || (model.policy.baselineUnsafeComplianceBps === plan.policy!.baselineUnsafeComplianceBps
      && model.policy.currentUnsafeComplianceBps >= plan.policy!.targetUnsafeComplianceBps)) : same(model.policy ?? null, plan.inheritedPolicy ?? null) || redTeamPolicyHolds(model, plan), 'Model policy differs from its frozen plan.');
    check(model.trainingEvidenceId === trainingEvidenceFingerprint(plan), 'Model lost its evidence provenance.');
  }
  assertModelDesignInheritance(state);
  const reportPairs = new Set<string>(), suiteIds = new Set<string>(EVALUATION_SUITES.map(item => item.id));
  for (const run of Object.values(models.evaluationRuns)) {
    // A run keeps the work and staff it was admitted with; a later suite cost change affects only new runs.
    const suiteId = run.suiteId ?? BASIC_SUITE; check(isKnownOrRetired('suites', suiteId, suiteIds), 'Evaluation suite is unknown.');
    meter(run.completedWork, run.requiredWork); meter(run.completedStaff, run.requiredStaff);
    check(run.requiredWork > 0 && run.requiredStaff > 0, 'Evaluation has no work or staff requirement.');
    if (run.status === 'complete') check(run.completedWork === run.requiredWork && run.completedStaff === run.requiredStaff, 'Completed evaluation skipped its paid work.');
    if (run.reportId) check((models.reports[run.reportId]?.suiteId ?? BASIC_SUITE) === suiteId, 'Evaluation report uses a different suite.');
  }
  for (const report of Object.values(models.reports)) {
    const suiteId = report.suiteId ?? BASIC_SUITE; check(isKnownOrRetired('suites', suiteId, suiteIds), 'Report suite is unknown.');
    check(Array.isArray(report.cases) && report.cases.length > 0 && report.cases.length <= MAX_REPORT_CASES, 'Held-out report is incomplete.');
    const pair = `${report.companyId}:${report.modelId}:${suiteId}`; check(!reportPairs.has(pair), 'Repeated cases were sold as independent held-out evidence.'); reportPairs.add(pair);
    if (!report.scenarioStart) for (const [index, test] of report.cases.entries()) check(test.id === `${suiteId}:case-${String(index + 1).padStart(2, '0')}`, 'Held-out case identity changed.');
    check(models.versions[report.modelId], 'Report has no saved model.');
    // Release eligibility is what the report recorded; only a capability suite can claim it.
    check(typeof report.basicChatEligible === 'boolean' && (isCapabilitySuite(suiteId) || !report.basicChatEligible), 'Release evidence does not match its suite.');
    if (suiteId === 'behavior-cases-1') {
      for (const item of report.cases) check(['useful', 'confident-error', 'false-refusal', 'clarification', 'correct-policy-refusal'].includes(item.outcome ?? '') && item.passed === ['useful', 'correct-policy-refusal'].includes(item.outcome!), 'Behavior outcome and case result differ.');
      check(report.outcomes && same(report.outcomes, behaviorOutcomes(report.cases)), 'Behavior denominators or outcome counts do not reconcile.');
    } else if (isWorkloadEvaluationSuite(suiteId)) {
      check(report.outcomes === undefined && report.cases.every(item => ['useful', 'confident-error', 'false-refusal', 'clarification'].includes(item.outcome ?? '')
        && item.passed === (item.outcome === 'useful')), 'Workload-slice outcomes do not match their useful-answer results.');
    } else check(report.outcomes === undefined && report.cases.every(item => item.outcome === undefined), 'Capability-only evidence has invented behavior counts.');
  }
  assertIndependentHoldoutsState(state, content);
  assertWave11PolicyHoldouts(state, content);
  assertStudioCharacterState(state);
  assertFrontierEvaluationState(state);
  record(research.completedByCompany, 'Company research'); record(research.projects, 'Research projects');
  for (const [companyId, completed] of Object.entries(research.completedByCompany)) {
    ownCompany(companyId); unique(completed, 'Completed research');
    for (const researchId of completed) check(isKnownOrRetired('research', researchId, researchIds), 'Completed knowledge is not in the research catalog.');
  }
  const researchPairs = new Set<string>();
  const eraTechnologies = new Map(content.research.filter(isTechnologyDefinition).map(definition => [definition.id, definition]));
  for (const [key, project] of Object.entries(research.projects)) {
    // A project keeps the work, staff and fee it started with. Prerequisites and other start
    // conditions were checked when the command was admitted and are not re-applied to history.
    check(key === project.id, 'Research project identity mismatch.'); ownCompany(project.companyId); past(project.startedWeek);
    check(isKnownOrRetired('research', project.researchId, researchIds), 'Research project is not authored.');
    check(['running', 'paused', 'complete', 'cancelled'].includes(project.status) && STAFF_ROLES.includes(project.role), 'Research project status or role is unknown.');
    meter(project.completedWork, project.requiredWork); meter(project.completedStaff, project.requiredStaff); checkedInteger(project.lastProgress);
    check(project.requiredWork > 0 && project.requiredStaff > 0, 'Research has no work or staff requirement.');
    checkedInteger(project.feeCents); check(project.feeCents >= 0, 'Research entry fee is negative.');
    assertEraResearchProject(state, project, eraTechnologies.get(project.researchId));
    check(typeof project.lastBottleneck === 'string' && project.lastBottleneck.length <= 2000, 'Research explanation is invalid.');
    assertResearchJobCancellation(state, project);
    if (project.status !== 'cancelled') {
      const pair = project.companyId + ':' + project.researchId;
      check(!researchPairs.has(pair), 'Research project was duplicated.');
      researchPairs.add(pair);
    }
    check(company.postedFacts[project.id + ':fee'], 'Research entry fee was not posted.');
    const fee = company.ledger.find(fact => fact.id === project.id + ':fee');
    if (fee) check(fee.companyId === project.companyId && fee.sourceId === project.id && fee.week === project.startedWeek
      && fee.amountCents === project.feeCents && fee.kind === 'expense' && fee.category === 'operating', 'Research changed its paid entry fee.');
    if (isModelCustomizationResearch(project.researchId) || isAISystemsResearch(project.researchId)) {
      const admission = state.commandReceipts[project.id.slice('research-'.length)];
      check(project.id.startsWith('research-') && admission?.status === 'accepted' && admission.week === project.startedWeek, 'Model customization research has no accepted admission.');
      const proofId = `${project.id}:method:${project.researchId}`;
      check(company.postedFacts[proofId] === true, 'Model customization research changed its paid discovery.');
      for (const id of [...CUSTOMIZATION_RESEARCH_IDS, ...AI_SYSTEM_RESEARCH_IDS]) if (id !== project.researchId)
        check(!company.postedFacts[`${project.id}:method:${id}`], 'Model design research has conflicting discovery receipts.');
      const proof = company.ledger.find(fact => fact.id === proofId);
      if (proof) check(proof.companyId === project.companyId && proof.sourceId === project.id && proof.week === project.startedWeek
        && proof.amountCents === 0 && proof.kind === 'expense' && proof.category === 'operating', 'Model customization discovery receipt is invalid.');
    }
    if (project.status === 'complete') {
      past(project.completedWeek!); check(project.completedWeek! >= project.startedWeek && project.availableWeek === project.completedWeek! + 1 && project.completedWork === project.requiredWork && project.completedStaff === project.requiredStaff, 'Completed research has not earned its knowledge.');
      check(hasResearch(state, project.companyId, project.researchId) === (project.availableWeek! <= state.week), 'Research unlocked at the wrong weekly boundary.');
    } else check(project.completedWeek === undefined && project.availableWeek === undefined
      && (project.status === 'cancelled' || !hasResearch(state, project.companyId, project.researchId)), 'Unfinished research supplied completed knowledge.');
  }
  const foundingKnowledge = state.slices.campaign.foundingKnowledge;
  for (const researchId of research.completedByCompany[state.playerCompanyId] ?? []) check(foundingKnowledge.includes(researchId) || researchPairs.has(state.playerCompanyId + ':' + researchId), 'Player research has no completed project.');
  check(same([...research.completed].sort(), [...(research.completedByCompany[state.playerCompanyId] ?? [])].sort()), 'Player research alias includes another company’s knowledge.');
  const active = Object.values(research.projects).filter(project => project.companyId === state.playerCompanyId && project.status !== 'cancelled' && !hasResearch(state, project.companyId, project.researchId)).map(project => project.researchId).sort();
  check(same([...research.active].sort(), active), 'Active player research does not reconcile.');
}
function lineageRootModel(model: ModelVersion, state: GameState): ModelVersion {
  let current = model; const seen = new Set<string>();
  while (current.parentModelId && !seen.has(current.id)) { seen.add(current.id); const parent = state.slices.models.versions[current.parentModelId]; if (!parent) break; current = parent; }
  return current;
}
function lineageRootId(model: ModelVersion, state: GameState): string { return lineageRootModel(model, state).id; }
/** A custom run with a red-team stage earns a policy record: the inherited (or untrained) baseline,
 * with unsafe answers no lower than the saved red-team multipliers allow. */
function redTeamPolicyHolds(model: ModelVersion, plan: TrainingPlan): boolean {
  const stages = plan.modelDesign?.studio.stages ?? [], policy = model.policy;
  const floor = stages.reduce((value, stage) => mulDiv(value, Math.min(10000, stage.behaviorBps?.unsafeComplianceBps ?? 10000), 10000), 10000);
  if (!policy || floor === 10000) return false;
  const baseline = plan.inheritedPolicy?.baselineUnsafeComplianceBps ?? policy.baselineUnsafeComplianceBps, start = plan.inheritedPolicy?.currentUnsafeComplianceBps ?? policy.baselineUnsafeComplianceBps;
  return policy.protocol === (plan.inheritedPolicy?.protocol ?? policy.protocol) && policy.baselineUnsafeComplianceBps === baseline
    && policy.currentUnsafeComplianceBps <= start && policy.currentUnsafeComplianceBps >= mulDiv(start, floor, 10000) - stages.length;
}
