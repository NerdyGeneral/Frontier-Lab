'use client';

import { formatWorkPoints, WORK_POINT_LABELS } from '../modules/workforce-points';
import type { TrainingWorkspace } from '../contracts/wave2-lab';
import { DESIGN_RECIPES, TRAINING_WORKSPACES } from '../content/model-designs';
import { useDeferredValue, useEffect, useId, useMemo, useRef, useState } from 'react';
import type { CapabilityDomain, CommandPayload, DataPacket, EvaluationSuiteId, GameState, ModelVersion, TrainingProfile } from '../contracts/types';
import { SCORE_SCALE } from '../contracts/types';
import { CONTENT } from '../content/catalog';
import { FRONTIER_DIMENSIONS } from '../content/frontier-evaluation';
import { ModelTechnologyEvidence, researchPercent } from './research-era-view';
import { EVALUATION_SUITES, TRAINING_PROFILES, TRAINING_RECIPES } from '../content/wave2-lab';
import { VARIANT_RULES } from '../content/wave4-research';
import { formatMoney, formatUnits } from '../core/index';
import { getTrainingPreview, packetSources } from '../modules/lab-planner';
import type { TrainingOptions, TrainingPreview } from '../modules/lab-planner';
import type { DevelopmentProjectDraft, ManualTrainingDraft, ModelBlueprint } from '../persistence/model-workspace';
import { useModelWorkspace } from './model-workspace-context';
import { recommendedDesignEvaluation } from '../core/model-evaluation-goal';
import { SavedPlansMenu } from './model-blueprint-tools';
import { getAvailableRoleCapacity } from '../modules/workforce';
import { getResearchView, hasResearch } from '../modules/research';
import { getAppliedResearchView } from '../modules/applied-research';
import { archivedModelReason, modelAvailableForNewWork } from '../modules/model-library';
import { ActionControl, Metric, Metrics, Section } from './components';
import type { PanelProps } from './panels';
import { getGameSectionVisibility, researchApplicationLink } from './guide-links';
import { capacityForecastAvailability } from '../modules/capacity-forecast';
import { ModelVersionHistoryChart } from './model-development-charts';
import { trainingBaseUnavailableReason } from '../core/studio-tasks';
import { useContinueTraining } from './studio-interaction-context';
import { ModelPolicyDetails } from './policy-details';
import { modelAdapterReceipt } from '../modules/adapter-bank';
import { REPLAY_FOCUS_DOMAINS } from '../content/wave15-replay';
import type { ReplayTrainingChoice } from '../contracts/wave15-replay';
import type { TrainingCurriculumChoice } from '../contracts/wave17-curriculum';
import { ReplayReceiptDetails, ReplayTrainingControls } from './replay-training-controls';
import { TrainingCurriculumControls, TrainingCurriculumDetails } from './training-curriculum-controls';
import { TrainingExperimentsPanel } from './training-experiments-panel';
import { TrainingDatasetChoices } from './training-dataset-choices';
import { TrainingWorkQueue } from './training-work-queue';
import { GuidedTrainingForecast } from './guided-training-forecast';
import { TrainingReadinessSummary, type TrainingMemoryDraftOption } from './training-readiness-summary';
import { TrainingCloudMemoryAction } from './training-cloud-memory-action';
import { TrainingMemoryRack } from './training-memory-rack';
import { getTrainingReadiness, type TrainingPlacement } from '../modules/training-readiness';
import { TrainingRecordSummary } from './training-insight-views';
import { inheritedModelRights } from '../modules/model-runtime';
import { isCapabilitySuite } from '../modules/evaluation-classification';
import { eligibleModel } from '../modules/product-models';
import { commercialReleaseRejection } from '../modules/commercial-models';
import { unprovenModelExperiments } from '../modules/experimental-models';
import { studioModelExperimentForOutput } from '../modules/studio-model-experiments';
import { useOpenTrainingDataLibrary, useStudioModelSelection, useStudioResearchApplicationSelection, useStudioTaskActions, useStudioEntryTask, useStudioTrainingSelection } from './studio-interaction-context';
import { latestTrainingBase, suggestedTrainingPacket, trainingGoal, TRAINING_GOALS } from './training-setup';
import { getTrainingDevelopment } from '../modules/model-development';
import type { ModelDesignSpec } from '../contracts/model-design';
import { CUSTOM_MODEL_RECIPES } from '../contracts/model-design';
import { MODEL_DESIGN_FAMILIES, getModelDesignForBase, getModelDesignForecast } from '../modules/model-design';
import { withCurrentStudioTrainingDesign } from '../modules/studio-architecture';
import { ModelDesigner, ModelDesignForecast, type RecipeSections } from './model-designer';
import { DevelopLayout, Disclosure, designResearchSection, type DevelopFocus } from './develop-page';
import { getTrainingTime } from '../modules/training-insights';
import { DESIGN_SKILL_NAMES } from './model-design-insights';
import { applyModelDesignResearch, foundationTrainingReference, inheritModelDesignDraft, newFoundationDraft } from './model-design-draft';
import { ModelProfile } from './model-profile';
import { AdvancedSkillsPanel } from './advanced-skills-panel';
import { ADVANCED_EVALUATION_SUITE } from '../content/advanced-skills';
import { DevelopmentObjectiveChoice } from './development-workspace';
import type { AdvancedDomain } from '../contracts/advanced-skills';
import { WORKLOAD_EVALUATION_SUITE } from '../content/workload-evaluation';
import { WorkloadEvaluationWorkspace } from './workload-evaluation-panel';
import { ModelEvaluationReport } from './model-evaluation-report';
import { ModelWorkStatus } from './model-work-status';
import { CharacterScores } from './studio-character-views';
import { getCharacterTestReport, getModelCharacterView, isStudioCharacterSuite } from '../modules/studio-character-test';
import { effectiveGovernance, governanceCorruptionBps, isGovernanceProtected } from '../modules/governance-profile';
import { WorkspaceTabs } from './workspace-views';
import { StudioExperimentsPanel } from './studio-experiments-panel';
import { StudioModelOperations } from './studio-model-operations';
import { ERA_MODEL_SIZING } from '../content/research-era-rules';
import { ModelLibrary, modelArchiveChanges, modelArchiveStatus } from './model-library';
import { ModelEvaluationBatch } from './model-evaluation-batch';
import { ModelIntegrityControl, ModelPowerControl, ModelServingCostDetails } from './model-serving-controls';
import { RetainedWorkbench } from './studio-workbench-context';
import { manualModelOffline } from '../modules/world-model-availability';

const SCORE_LABELS = { conversation: 'Conversation', documents: 'Documents', coding: 'Coding', tools: 'Tool use' };
const score = (value: number) => String(value / SCORE_SCALE);

function ModelGovernanceStatus({ game, modelId }: { game: GameState; modelId: string }) {
  const current = effectiveGovernance(game, modelId);
  const certificates = Object.values(game.slices.world.governance.certificates).filter(item => item.modelId === modelId
    && item.companyId === game.playerCompanyId && item.status === 'valid');
  return <section className="models-profile-record" aria-label="Governance readiness"><h3>Governance readiness</h3>
    <Metrics><Metric label="Corruption">{score(governanceCorruptionBps(game, modelId))}%</Metric>
      {current && <><Metric label="Effective alignment">{score(current.alignment)}</Metric><Metric label="Effective robustness">{score(current.robustness)}</Metric>
        <Metric label="Integrity protection">{isGovernanceProtected(game, modelId) ? 'Protected' : 'Unprotected'}</Metric></>}
      <Metric label="Valid certificates">{certificates.length}</Metric></Metrics>
    {current ? <a href="#world-governments">Review jurisdiction requirements</a>
      : <a href={'#models/audit/' + encodeURIComponent(modelId)}>Choose a Character audit for this version</a>}
  </section>;
}
const ownPackets = (game: GameState): DataPacket[] => Object.values(game.slices.data.packets).filter(packet =>
  packet.companyId === game.playerCompanyId || (!packet.companyId && packet.id === CONTENT.starterData.id));
function suggestedDesignPacket(packets: DataPacket[], design: ModelDesignSpec) {
  const relevance = (packet: DataPacket) => Object.entries(design.dataMix).reduce((sum, [domain, weight]) => sum + weight *
    (domain in SCORE_LABELS ? packet.coverageBps[domain as CapabilityDomain] : packet.advancedCoverageBps?.[domain as AdvancedDomain] ?? 0), 0)
    * packet.readyUnits * packet.qualityBps;
  return packets.filter(packet => packet.prepared).sort((a, b) => relevance(b) - relevance(a) || a.id.localeCompare(b.id))[0] ?? packets[0];
}
export { DataPanel } from './data-workspace';

/** The forecast's three headline numbers, for the bar that stands in for the summary on a phone. */
function DevelopHeadline({ game, forecast, base, weeklyCapCUw, skillsReady }: { game: GameState; forecast: TrainingPreview | null; base?: ModelVersion; weeklyCapCUw: number | null; skillsReady: boolean }) {
  if (!forecast) return <span className="develop-headline"><strong>Choose a starting model and training data</strong></span>;
  const domains = Object.keys(SCORE_LABELS) as CapabilityDomain[];
  const average = (read: (domain: CapabilityDomain) => number) => domains.reduce((sum, domain) => sum + read(domain), 0) / domains.length / SCORE_SCALE;
  const expected = average(domain => (forecast.capabilityRange.minimum[domain] + forecast.capabilityRange.maximum[domain]) / 2);
  const change = base ? expected - average(domain => base.capabilityBps[domain]) : null;
  const weeks = getTrainingTime(game, game.playerCompanyId, forecast.workCUw, weeklyCapCUw).weeksNow;
  return <span className="develop-headline">
    <span>{skillsReady ? <><strong>{Math.round(expected)}</strong> average skill{change !== null && <> ({change >= 0 ? '+' : '−'}{Math.abs(Math.round(change))})</>}</> : 'No skill gain forecast'}</span>
    <span><strong>{formatMoney(forecast.feeCents)}</strong> setup</span>
    <span>{weeks === null ? 'Assign development compute' : <><strong>{weeks}</strong> {weeks === 1 ? 'week' : 'weeks'}</>}</span>
  </span>;
}

export function LabPanel({ game, view, canAct, onQueue }: PanelProps) {
  const modelWorkspace = useModelWorkspace();
  const workspaceId = useId();
  const [focus, setFocus] = useState<DevelopFocus | null>(null);
  const [restoredDraftEpoch, setRestoredDraftEpoch] = useState(-1);
  const draftReady = !modelWorkspace || (modelWorkspace.ready && restoredDraftEpoch === modelWorkspace.epoch);
  const versions = Object.values(game.slices.models.versions).filter(model => model.companyId === game.playerCompanyId && !trainingBaseUnavailableReason(game, model.id));
  const ownedPackets = ownPackets(game);
  const packets = ownedPackets.filter(packet => !packet.archived);
  const applied = getAppliedResearchView(game, game.playerCompanyId, CONTENT);
  const [recipeId, setRecipeId] = useState(TRAINING_RECIPES[0].id);
  const [designRoute, setDesignRoute] = useState<'custom' | 'methods' | null>('methods');
  const [designDraft, setDesignDraft] = useState<ModelDesignSpec | null>(null);
  const customMode = designRoute === 'custom';

  const [baseId, setBaseId] = useState<string | null>(null);
  const [foundationReferenceId, setFoundationReferenceId] = useState<string | null>(null);
  const [packetId, setPacketId] = useState<string | null>(null);
  const openDataLibrary = useOpenTrainingDataLibrary();
  const trainingSelection = useStudioTrainingSelection();
  const selection = trainingSelection && 'packetId' in trainingSelection ? trainingSelection : null;
  const taskActions = useStudioTaskActions();






  const [trainingView, setTrainingView] = useState<'guided' | 'advanced'>('guided');
  const [designOpen, setDesignOpen] = useState(false);
  const [appliedIntent, setAppliedIntent] = useState<number | null>(null);
  const [explicitPacket, setExplicitPacket] = useState(false);
  const [selectionProblem, setSelectionProblem] = useState<string | undefined>();
  const incoming = draftReady && selection !== null && selection.intentId !== appliedIntent;
  if (incoming) {
    setPacketId(selection.packetId ?? ''); setExplicitPacket(true);
    setSelectionProblem(selection.unavailableReason); setAppliedIntent(selection.intentId); setFocus({ section: 'mix', requestId: selection.intentId });
  }
  const [extraPackets, setExtraPackets] = useState<string[]>([]);
  const [profile, setProfile] = useState<TrainingProfile | 'reference'>('reference');
  const [workspace, setWorkspace] = useState<TrainingWorkspace | ''>('');
  const [automated, setAutomated] = useState(false);
  const [asAdapter, setAsAdapter] = useState(false);
  const [retentionMode, setRetentionMode] = useState<'none' | 'replay' | 'curriculum'>('none');
  const [replayChoice, setReplayChoice] = useState<ReplayTrainingChoice>({ domain: 'coding', shareBps: 5000, packetIds: [] });
  const [curriculumChoice, setCurriculumChoice] = useState<TrainingCurriculumChoice>({ shareBps: 5000,
    tracks: [{ domain: 'documents', packetIds: [] }, { domain: 'coding', packetIds: [] }] });
  const [architecture, setArchitecture] = useState<'dense' | 'sparse'>('dense');
  const [teacherId, setTeacherId] = useState('');
  const [teacherDomain, setTeacherDomain] = useState<CapabilityDomain>('conversation');
  const [projectDraft, setProjectDraft] = useState<DevelopmentProjectDraft | null>(null);
  if (modelWorkspace?.ready && restoredDraftEpoch !== modelWorkspace.epoch) {
    const saved = modelWorkspace.manual;
    setProjectDraft(saved?.project ? structuredClone(saved.project) : null);
    if (saved) {
      setRecipeId(saved.recipeId);
      // Earlier workspaces could save a custom draft before a route was selected.
      // Keep that exact design active when restoring those existing drafts.
      const route = saved.designRoute ?? (saved.designDraft ? 'custom' : 'methods');
      setDesignRoute(route);
      setDesignDraft(saved.designDraft && structuredClone(saved.designDraft));
      const foundation = route === 'custom' ? saved.designDraft?.mode === 'foundation'
        : TRAINING_RECIPES.some(recipe => recipe.id === saved.recipeId && recipe.kind === 'foundation');
      setBaseId(foundation ? null : saved.baseId);
      setFoundationReferenceId(foundation ? saved.baseId : null);
      setPacketId(saved.packetId); setExplicitPacket(saved.explicitPacket); setExtraPackets([...saved.extraPackets]);
      setProfile(saved.profile); setWorkspace(saved.workspace); setAutomated(saved.automated); setAsAdapter(saved.asAdapter);
      setRetentionMode(saved.retentionMode); setReplayChoice(structuredClone(saved.replayChoice)); setCurriculumChoice(structuredClone(saved.curriculumChoice));
      setArchitecture(saved.architecture); setTeacherId(saved.teacherId); setTeacherDomain(saved.teacherDomain);
      setTrainingView(saved.trainingView); setDesignOpen(saved.designOpen);
    }
    setRestoredDraftEpoch(modelWorkspace.epoch);
  }
  if (draftReady && trainingSelection && 'designer' in trainingSelection && trainingSelection.intentId !== appliedIntent) {
    setDesignRoute('custom'); setFocus({ section: 'learning', requestId: trainingSelection.intentId }); setAppliedIntent(trainingSelection.intentId);
  }
  if (draftReady && trainingSelection && 'eraSized' in trainingSelection && trainingSelection.intentId !== appliedIntent) {
    const family = trainingSelection.eraSized === 2 ? 'large' : 'frontier';
    const draft = designDraft?.mode === 'foundation' ? designDraft : newFoundationDraft();
    if (designDraft?.mode !== 'foundation') setFoundationReferenceId(null);
    setDesignDraft({ ...draft, mode: 'foundation', family, parameterMillions: ERA_MODEL_SIZING.find(row => row.era === trainingSelection.eraSized)?.minimumMillions ?? 256_000,
      computeBudgetCUw: designDraft?.mode === 'foundation' ? designDraft.computeBudgetCUw : MODEL_DESIGN_FAMILIES[family].defaultComputeCUw });
    setDesignRoute('custom'); setFocus({ section: 'architecture', requestId: trainingSelection.intentId }); setAppliedIntent(trainingSelection.intentId);
  }
  const recipe = TRAINING_RECIPES.find(item => item.id === recipeId) ?? TRAINING_RECIPES[0];
  if (draftReady && trainingSelection && 'designResearchId' in trainingSelection && trainingSelection.intentId !== appliedIntent) {
    setFocus({ section: designResearchSection(trainingSelection.designResearchId), requestId: trainingSelection.intentId });
    const designBase = (baseId === null ? latestTrainingBase(game, versions) : versions.find(model => model.id === baseId)) ?? CONTENT.seedModel;
    const researchId = trainingSelection.designResearchId;
    const custom = applyModelDesignResearch(designDraft ?? getModelDesignForBase(designBase), researchId);
    if (custom) {
      setDesignRoute('custom');
      if (custom.mode === 'foundation' && designDraft?.mode !== 'foundation') setFoundationReferenceId(null);
      setDesignDraft(!designDraft && custom.mode === 'foundation' ? applyModelDesignResearch(newFoundationDraft(), researchId) : custom);
    } else {
      setDesignRoute('methods');
      const blueprint = DESIGN_RECIPES.find(item => item.requiredResearch === trainingSelection.designResearchId);
      if (blueprint) setRecipeId(blueprint.id);
      const workspaceId = (Object.keys(TRAINING_WORKSPACES) as TrainingWorkspace[]).find(key => TRAINING_WORKSPACES[key].researchId === trainingSelection.designResearchId);
      if (workspaceId) {
        setWorkspace(workspaceId); setDesignOpen(true);
        if (!['adaptation', 'foundation'].includes(recipe.kind)) setRecipeId(TRAINING_RECIPES[0].id);
      }
    }
    setAppliedIntent(trainingSelection.intentId);
  }
  const incomingParent = draftReady && trainingSelection && 'baseModelId' in trainingSelection && trainingSelection.intentId !== appliedIntent ? trainingSelection : null;
  if (incomingParent) {

    setProjectDraft(null);
    setBaseId(incomingParent.baseModelId ?? '');
    const parent = versions.find(model => model.id === incomingParent.baseModelId);
    setDesignDraft(parent ? getModelDesignForBase(parent) : null);
    setDesignRoute(parent?.modelDesign ? 'custom' : 'methods');
    if (recipe.kind === 'foundation' || recipe.kind === 'distillation') setRecipeId(CONTENT.firstTraining.id);
    setAsAdapter(false);
    setAppliedIntent(incomingParent.intentId);
  }

  const methodRecipes = TRAINING_RECIPES.filter(item => !(CUSTOM_MODEL_RECIPES as readonly string[]).includes(item.id));
  const operationRecipes = methodRecipes.filter(item => (item.kind === 'foundation') === (recipe.kind === 'foundation'));
  const missingResearch = recipe.requiredResearch && !hasResearch(game, game.playerCompanyId, recipe.requiredResearch)
    ? CONTENT.research.find(item => item.id === recipe.requiredResearch)?.name ?? recipe.requiredResearch : undefined;
  const profileApplies = recipe.kind === 'adaptation' || recipe.kind === 'foundation';
  const checkpointsApply = recipe.kind !== 'synthetic';
  const latestBase = latestTrainingBase(game, versions);
  const adaptationBase = baseId === null ? latestBase : versions.find(model => model.id === baseId);
  const archivedBase = !adaptationBase && baseId && archivedModelReason(game, game.playerCompanyId, baseId) ? game.slices.models.versions[baseId] : undefined;
  const modelDesign = useMemo(() => withCurrentStudioTrainingDesign(designDraft ?? getModelDesignForBase(adaptationBase ?? CONTENT.seedModel)), [designDraft, adaptationBase]);
  const foundationMode = customMode ? modelDesign.mode === 'foundation' : recipe.kind === 'foundation';
  const foundationReference = foundationMode || modelDesign.mode === 'foundation' ? foundationTrainingReference(game, foundationReferenceId) : undefined;
  const base = foundationMode ? foundationReference : adaptationBase;
  const customBase = modelDesign.mode === 'foundation' ? foundationReference : adaptationBase;
  const savedDraftText = JSON.stringify({ recipeId, designRoute, designDraft, baseId: foundationMode ? foundationReferenceId : baseId,
    packetId, explicitPacket, extraPackets, profile, workspace, automated, asAdapter, retentionMode, replayChoice, curriculumChoice, architecture, teacherId,
    teacherDomain, trainingView, designOpen, ...(projectDraft ? { project: projectDraft } : {}) } satisfies ManualTrainingDraft);
  useEffect(() => {
    if (modelWorkspace?.ready && restoredDraftEpoch === modelWorkspace.epoch) modelWorkspace.setDraft('manual', JSON.parse(savedDraftText) as ManualTrainingDraft);
  }, [savedDraftText, modelWorkspace?.ready, modelWorkspace?.epoch, modelWorkspace?.setDraft, restoredDraftEpoch]);
  const chooseBase = (id: string) => {
    setBaseId(id);
    const selected = versions.find(model => model.id === id);
    if (selected && (!designDraft || designDraft.mode === 'adaptation')) {
      setDesignDraft(current => current ? inheritModelDesignDraft(current, selected) : getModelDesignForBase(selected));
    }
  };
  const choosePacket = (id: string) => {
    if (!foundationMode && adaptationBase && baseId === null) setBaseId(adaptationBase.id);
    setPacketId(id); setExplicitPacket(true); setSelectionProblem(undefined);
  };
  const chooseRecipe = (id: string) => {
    const nextRecipe = TRAINING_RECIPES.find(item => item.id === id);
    if (nextRecipe?.kind !== 'foundation' && adaptationBase && baseId === null) setBaseId(adaptationBase.id);
    if (packetId === null && nextRecipe) setPacketId(suggestedTrainingPacket(packets, nextRecipe)?.id ?? null);
    setRecipeId(id);
  };
  if (draftReady && trainingSelection && 'guidedRecipeId' in trainingSelection && trainingSelection.intentId !== appliedIntent) {
    chooseRecipe(trainingSelection.guidedRecipeId);
    setDesignRoute('methods');
    setTrainingView('guided');
    setFocus({ section: 'learning', requestId: trainingSelection.intentId });
    setAppliedIntent(trainingSelection.intentId);
  }
  const baseRun = !foundationMode && base?.trainingRunId ? game.slices.models.trainingRuns[base.trainingRunId] : undefined;
  const teachers = applied.teachers.filter(model => model.id !== base?.id && (model.id === teacherId
    || (model.transferRights && modelAvailableForNewWork(game, game.playerCompanyId, model.id))));
  const teacher = teacherId ? teachers.find(model => model.id === teacherId) : teachers.at(-1);
  const selectedTeacherId = teacherId || teacher?.id;
  const teacherUnavailable = teacherId ? archivedModelReason(game, game.playerCompanyId, teacherId) : undefined;
  const effectiveArchitecture = recipe.kind === 'foundation' ? architecture : recipe.kind === 'distillation' ? 'dense' : base?.architecture ?? 'dense';
  const adapterInstalled = applied.rollouts.some(rollout => rollout.method === 'adapter-bank' && rollout.status === 'active');
  const adapterApplies = adapterInstalled && recipe.kind === 'adaptation' && effectiveArchitecture === 'dense';
  const packet = incoming ? packets.find(item => item.id === selection.packetId)
    : packetId === null ? customMode ? suggestedDesignPacket(packets, modelDesign) : suggestedTrainingPacket(packets, recipe) : ownedPackets.find(item => item.id === packetId);
  // Preparation changes whether the order can start, not the player's selected
  // data. Keep raw sources when switching from an automatically prepared plan.
  const packetIds = packet ? [packet.id, ...extraPackets.filter(id => id !== packet.id && ownedPackets.some(item => item.id === id))] : [];
  const pinDraftInputs = () => {
    if (!foundationMode && baseId === null && adaptationBase) setBaseId(adaptationBase.id);
    if (packetId === null && packet) setPacketId(packet.id);
  };
  const additionalPackets = ownedPackets.filter(item => item.id !== packet?.id && (!item.archived || extraPackets.includes(item.id)));
  const rawExtraSelected = additionalPackets.some(item => !item.archived && !item.prepared && extraPackets.includes(item.id));
  const parentPackets = baseRun?.plan?.corpus.packetIds ?? (baseRun ? [baseRun.packetId] : []);
  const previousSources = baseRun ? new Set(baseRun.plan?.corpus.sourceIds ?? packetSources(baseRun.evidence)) : null;
  const selectedSources = packet ? packetSources(packet) : [];
  const newSources = previousSources ? selectedSources.filter(source => !previousSources.has(source)).length : 0;
  const missingParentPackets = parentPackets.filter(id => additionalPackets.some(item => item.id === id && item.prepared && !item.archived) && !packetIds.includes(id));
  const replayUnlocked = hasResearch(game, game.playerCompanyId, 'R4C');
  const replayFocus = REPLAY_FOCUS_DOMAINS[recipe.id];
  const replayAvailable = !!replayFocus && !(asAdapter && adapterApplies);
  const replayDomains = (Object.keys(SCORE_LABELS) as CapabilityDomain[]).filter(domain => !replayFocus?.includes(domain));
  const primarySources = new Set(packetIds.flatMap(id => packetSources(game.slices.data.packets[id])));
  const replayPackets = ownedPackets.filter(item => item.archived
    ? replayChoice.packetIds.includes(item.id) || curriculumChoice.tracks.some(track => track.packetIds.includes(item.id))
    : item.prepared && !packetSources(item).some(source => primarySources.has(source)));
  const effectiveReplay: ReplayTrainingChoice = { ...replayChoice,
    domain: replayDomains.includes(replayChoice.domain) ? replayChoice.domain : replayDomains[0],
    packetIds: replayChoice.packetIds.filter(id => replayPackets.some(item => item.id === id)) };
  const effectiveRetention = replayUnlocked && replayAvailable ? retentionMode : 'none';
  const firstCurriculumDomain = replayDomains.includes(curriculumChoice.tracks[0].domain) ? curriculumChoice.tracks[0].domain : replayDomains[0];
  const secondCurriculumDomain = replayDomains.includes(curriculumChoice.tracks[1].domain) && curriculumChoice.tracks[1].domain !== firstCurriculumDomain
    ? curriculumChoice.tracks[1].domain : replayDomains.find(domain => domain !== firstCurriculumDomain)!;
  const firstCurriculumPackets = curriculumChoice.tracks[0].packetIds.filter(id => replayPackets.some(item => item.id === id));
  const firstCurriculumSources = new Set(firstCurriculumPackets.flatMap(id => packetSources(game.slices.data.packets[id])));
  const effectiveCurriculum: TrainingCurriculumChoice = { ...curriculumChoice, tracks: [
    { domain: firstCurriculumDomain, packetIds: firstCurriculumPackets },
    { domain: secondCurriculumDomain, packetIds: curriculumChoice.tracks[1].packetIds.filter(id => replayPackets.some(item => item.id === id && (item.archived || !packetSources(item).some(source => firstCurriculumSources.has(source))))) },
  ] };
  const referenceEligible = recipe.id === 'compact-conversation-adaptation' && base?.id === CONTENT.seedModel.id
    && !!packet && packetSources(packet).join(',') === packetSources(CONTENT.starterData).join(',')
    && packet.rawUnits === CONTENT.starterData.rawUnits && packet.qualityBps === CONTENT.starterData.qualityBps
    && Object.keys(SCORE_LABELS).every(domain => packet.coverageBps[domain as keyof typeof SCORE_LABELS] === CONTENT.starterData.coverageBps[domain as keyof typeof SCORE_LABELS])
    && packetIds.length === 1;
  const effectiveProfile = !profileApplies || (profile === 'reference' && !referenceEligible) ? 'balanced' : profile;
  const choices: TrainingOptions | null = base && packet ? customMode ? {
    baseModelId: base.id, packetId: packet.id, packetIds,
    recipeId: modelDesign.mode === 'foundation' ? 'custom-model-foundation' : 'custom-model-adaptation',
    modelDesign,
  } : { baseModelId: base.id, packetId: packet.id, recipeId: recipe.id, packetIds,
    ...(recipe.kind === 'adaptation' && base.trainingRunId && !(asAdapter && adapterApplies) ? { continueFromParent: true as const } : {}),
    ...(workspace && profileApplies ? { workspace } : {}),
    ...(profileApplies && effectiveProfile !== 'reference' ? { profile: effectiveProfile } : {}),
    ...(checkpointsApply ? { automatedCheckpoints: automated } : {}),
    ...(recipe.kind === 'foundation' ? { architecture: effectiveArchitecture } : {}),
    ...(asAdapter && adapterApplies ? { asAdapter: true } : {}),
    ...(effectiveRetention === 'replay' ? { replay: effectiveReplay } : {}),
    ...(effectiveRetention === 'curriculum' ? { curriculum: effectiveCurriculum } : {}),
    ...(recipe.kind === 'distillation' ? { teacherDomain, ...(selectedTeacherId ? { teacherModelId: selectedTeacherId } : {}) } : {}) } : null;
  const payload: CommandPayload | null = choices ? { kind: 'start_training', ...choices } : null;
  // The forecast follows the form a moment behind while the player is still changing it,
  // so a slider never waits for the planner. The command itself always uses the current choices.
  const choicesKey = choices ? JSON.stringify(choices) : null;
  const currentChoices = useMemo(() => choicesKey ? JSON.parse(choicesKey) as TrainingOptions : null, [choicesKey]);
  const forecastChoices = useDeferredValue(currentChoices);
  const forecastStale = forecastChoices !== currentChoices;
  const forecast = useMemo(() => forecastChoices ? getTrainingPreview(game, game.playerCompanyId, forecastChoices) : null, [game, forecastChoices]);
  const placementKey = forecast?.placement ? JSON.stringify(forecast.placement) : null;
  const { placement, readiness } = useMemo(() => {
    const placement = placementKey ? JSON.parse(placementKey) as TrainingPlacement : null;
    return { placement, readiness: placement ? getTrainingReadiness(game, game.playerCompanyId, placement) : null };
  }, [game, placementKey]);
  const memorySections = readiness?.memoryShortfallMU ? getGameSectionVisibility(game, view) : null;
  const development = useMemo(() => !forecastChoices?.modelDesign && forecastChoices && forecast ? getTrainingDevelopment(game, forecastChoices, forecast) : null, [game, forecastChoices, forecast]);
  const retentionPending = !!((forecastChoices?.replay && !forecast?.replay) || (forecastChoices?.curriculum && !forecast?.curriculum));

  const baseRights = base ? inheritedModelRights(game, base.id, CONTENT) : null;
  const applyExperiment = (options: TrainingOptions) => {

    choosePacket(options.packetId);
    if (options.modelDesign?.mode === 'foundation' || TRAINING_RECIPES.some(item => item.id === options.recipeId && item.kind === 'foundation')) {
      setFoundationReferenceId(options.baseModelId);
    } else setBaseId(options.baseModelId);
    setExtraPackets((options.packetIds ?? []).filter(id => id !== options.packetId));
    if (options.modelDesign) { setDesignRoute('custom'); setDesignDraft(structuredClone(options.modelDesign)); return; }
    setDesignRoute('methods'); setRecipeId(options.recipeId ?? CONTENT.firstTraining.id);
    setWorkspace(options.workspace ?? '');
    setProfile(options.profile ?? 'reference'); setAutomated(!!options.automatedCheckpoints); setAsAdapter(!!options.asAdapter);
    setArchitecture(options.architecture ?? 'dense'); setTeacherId(options.teacherModelId ?? ''); setTeacherDomain(options.teacherDomain ?? 'conversation');
    setRetentionMode(options.curriculum ? 'curriculum' : options.replay ? 'replay' : 'none');
    if (options.replay) setReplayChoice(structuredClone(options.replay));
    if (options.curriculum) setCurriculumChoice(structuredClone(options.curriculum));
  };
  const loadBlueprint = (blueprint: ModelBlueprint, project?: DevelopmentProjectDraft) => {
    applyExperiment(structuredClone(blueprint.training));
    const previous = projectDraft ?? modelWorkspace?.delegated;
    setProjectDraft(project ? structuredClone(project) : {
      name: blueprint.name, suiteId: blueprint.suiteId ?? recommendedDesignEvaluation(blueprint.training).suiteId,
      budget: previous?.budget ?? '5000', reserve: previous?.reserve ?? '5000', duration: previous?.duration ?? '32',
      ...(previous?.leadStaffId ? { leadStaffId: previous.leadStaffId } : {}),
      ...(previous?.capacityShareBps !== undefined ? { capacityShareBps: previous.capacityShareBps } : {}),
      objective: blueprint.objective ?? null,
    });
  };
  if (draftReady && trainingSelection && 'blueprint' in trainingSelection && trainingSelection.intentId !== appliedIntent) {
    loadBlueprint(trainingSelection.blueprint, trainingSelection.project);
    setAppliedIntent(trainingSelection.intentId);
  }
  const allocation = game.slices.compute.fleets[game.playerCompanyId]?.allocation;
  const teacherNeedsCompute = !!(forecast?.teacher && packet?.prepared && allocation?.serving === 0);
  const canRecompute = hasResearch(game, game.playerCompanyId, TRAINING_WORKSPACES.recompute.researchId)
    && (customMode ? modelDesign.run.workspace !== 'recompute' : profileApplies && workspace !== 'recompute');
  // Memory fixes are measured against the forecast the player sees, a moment behind the form.
  const memoryProjections = useMemo(() => {
    if (!canAct || !forecastChoices || !forecast || !readiness || readiness.memoryShortfallMU <= 0 || readiness.computeConstraint === 'suspended') return null;
    const design = forecastChoices.modelDesign && { ...forecastChoices.modelDesign, run: { ...forecastChoices.modelDesign.run, workspace: 'recompute' as const } };
    const recompute = canRecompute ? getTrainingPreview(game, game.playerCompanyId, design
      ? { ...forecastChoices, modelDesign: design } : { ...forecastChoices, workspace: 'recompute' }) : null;
    const compact = foundationMode && !customMode && hasResearch(game, game.playerCompanyId, 'D4')
      && (recipe.id !== 'compact-foundation' || effectiveArchitecture !== 'dense')
      ? getTrainingPreview(game, game.playerCompanyId, { ...forecastChoices, recipeId: 'compact-foundation', architecture: 'dense' }) : null;
    return { design, recompute, compact };
  }, [game, canAct, forecastChoices, forecast, readiness, canRecompute, foundationMode, customMode, recipe.id, effectiveArchitecture]);
  const memoryOptions: TrainingMemoryDraftOption[] = [];
  if (memoryProjections && forecast) {
    const { design, recompute, compact } = memoryProjections;
    if (recompute && recompute.memoryMU < forecast.memoryMU) memoryOptions.push({ label: 'Use recompute activations', memoryMU: recompute.memoryMU,
      extraWorkCUw: Math.max(0, recompute.workCUw - forecast.workCUw), onUse: () => {
        pinDraftInputs();
        if (design) setDesignDraft(design);
        else setWorkspace('recompute');
      } });
    if (compact && compact.memoryMU < forecast.memoryMU) memoryOptions.push({ label: 'Use Compact dense foundation', memoryMU: compact.memoryMU, onUse: () => {
      pinDraftInputs();
      chooseRecipe('compact-foundation');
      setArchitecture('dense');
    } });
  }
  const weeklyCapCUw = useMemo(() => forecastChoices?.modelDesign
    ? getModelDesignForecast(game, game.playerCompanyId, forecastChoices.baseModelId, forecastChoices.packetIds ?? [forecastChoices.packetId], forecastChoices.modelDesign).studio.architecture.weeklyTrainingCapCUw
    : null, [game, forecastChoices]);

  const canBrowseData = view.progress.dataReady || packets.length > 1;
  const browseData = canBrowseData && (openDataLibrary
    ? <button type="button" className="training-text-action" onClick={() => { if (!foundationMode && adaptationBase && baseId === null) setBaseId(adaptationBase.id); openDataLibrary(); }}>Browse data catalog</button>
    : <a href="#data">Browse data catalog</a>);
  const selectOperation = (mode: ModelDesignSpec['mode']) => {
    pinDraftInputs();
    if ((mode === 'foundation') === foundationMode) return;
    if (mode === 'foundation') {
      setFoundationReferenceId(null);
      setDesignDraft(newFoundationDraft());
    } else {
      const next = { ...modelDesign, mode };
      setDesignDraft(adaptationBase ? inheritModelDesignDraft(next, adaptationBase) : next);
    }
    setDesignRoute('custom');

  };
  const selectApproach = (route: 'custom' | 'methods') => {
    pinDraftInputs();
    if (route === 'custom') {
      const next = foundationMode && modelDesign.mode !== 'foundation' ? newFoundationDraft()
        : { ...modelDesign, mode: foundationMode ? 'foundation' as const : 'adaptation' as const };
      setDesignDraft(next.mode === 'adaptation' && adaptationBase ? inheritModelDesignDraft(next, adaptationBase) : next);
    } else if ((recipe.kind === 'foundation') !== foundationMode) {
      setRecipeId(foundationMode ? 'compact-foundation' : CONTENT.firstTraining.id);
    }
    setDesignRoute(route);
  };
  // A standard recipe still shows the template strip, so the designer always has a draft
  // of the right kind: a new foundation, or the next version of the starting model.
  const designerValue = useMemo(() => {
    if (customMode || foundationMode === (modelDesign.mode === 'foundation')) return modelDesign;
    if (foundationMode) return withCurrentStudioTrainingDesign(newFoundationDraft());
    const next = { ...modelDesign, mode: 'adaptation' as const };
    return withCurrentStudioTrainingDesign(adaptationBase ? inheritModelDesignDraft(next, adaptationBase) : next);
  }, [customMode, foundationMode, modelDesign, adaptationBase]);
  const designerBase = customMode ? customBase : base;
  const chooseDesign = () => { pinDraftInputs(); setDesignRoute('custom'); };
  const retentionRows = replayUnlocked ? <>
    <label className="line-control" htmlFor="training-retention">Skill retention<select id="training-retention" value={effectiveRetention} disabled={!canAct || !replayAvailable} onChange={event => setRetentionMode(event.target.value as 'none' | 'replay' | 'curriculum')}><option value="none">None · ordinary training</option><option value="replay">Preserve one skill</option><option value="curriculum">Preserve two skills</option></select></label>
    {!replayAvailable && <p className="small-note">Skill retention is available for ordinary conversation, document, and coding/tool adaptations. Turn off adapter training to use it.</p>}
    {replayAvailable && effectiveRetention === 'none' && <p className="small-note">Replay can preserve one or two tested skills while you teach another. Each skill you keep needs separate data and extra training work.</p>}
    {effectiveRetention === 'replay' && <ReplayTrainingControls enabled available value={effectiveReplay} domains={replayDomains} packets={replayPackets} canAct={canAct} onEnabled={enabled => setRetentionMode(enabled ? 'replay' : 'none')} onChange={setReplayChoice} showToggle={false} />}
    {effectiveRetention === 'curriculum' && <TrainingCurriculumControls value={effectiveCurriculum} domains={replayDomains} packets={replayPackets} canAct={canAct} onChange={setCurriculumChoice} />}
  </> : hasResearch(game, game.playerCompanyId, 'R4') ? <p className="small-note"><a href="#research">Research Replay curricula</a> to preserve one or two evaluated skills while adapting another.</p>
    : <p className="small-note">Replay curricula unlocks skill-retention controls after the earlier training research.</p>;
  const dataChoices = <div className="develop-data-choices">
    <label className="line-control wide-select" htmlFor="training-data">Primary dataset<select id="training-data" value={packet?.archived ? '' : packet?.id ?? ''} onChange={event => choosePacket(event.target.value)} disabled={!canAct || !packets.length}>{(!packet || packet.archived) && <option value="" disabled>Select an available dataset</option>}{packets.map(item => <option key={item.id} value={item.id}>{item.name}{item.prepared ? '' : ' · unprepared'}</option>)}</select></label>
    {!packet && <p className="small-note" role="status">{(incoming ? selection.unavailableReason : selectionProblem) ?? (incoming || explicitPacket ? 'This dataset is unavailable. Choose another to continue.' : 'Acquire a dataset before starting training.')}</p>}
    {packet?.archived && <p className="small-note" role="status" data-training-packet={packet.id}>{packet.name} is archived. Restore it in Datasets or choose another primary dataset.</p>}
    {packet && !packet.archived && <div className={'training-packet ' + (packet.prepared ? 'is-ready' : 'is-unprepared')} data-training-packet={packet.id}>
      <p className="small-heading">{packet.prepared ? 'Data ready for training' : 'Prepare this dataset first'}</p>
      <p className="small-note">{packet.prepared ? packet.readyUnits + ' prepared units · ' + score(packet.qualityBps) + '% quality' : packet.name + ' needs preparation first. Your training plan will be here when you return.'}</p>
      {packet.prepared && previousSources && <p className="training-source-note">{newSources === 0 ? 'The parent run used the same data source.' : newSources === selectedSources.length ? 'New training data for this version.' : 'Includes new examples and sources used by the parent run.'}</p>}
      {!packet.prepared && (taskActions ? <button type="button" className="training-text-action" disabled={!canAct} onClick={() => { pinDraftInputs(); taskActions.prepareData(packet.id); }}>Prepare this dataset</button> : <a href="#data">Prepare this dataset</a>)}
    </div>}
    {packet && additionalPackets.length > 0 && <section className="inline-details training-mix" aria-label="Additional training datasets"><h4>Additional datasets · {packetIds.length - 1} selected</h4>
      <TrainingDatasetChoices packets={additionalPackets} selected={extraPackets} canAct={canAct} label="Include examples from"
        onChange={setExtraPackets} onPrepare={taskActions ? id => { pinDraftInputs(); taskActions.prepareData(id); } : undefined} />
      {rawExtraSelected && <p className="small-note" role="status">Prepare every selected dataset before manual training. Delegated plans prepare selected data automatically.</p>}
    </section>}
    {packet && missingParentPackets.length > 0 && <button type="button" className="training-text-action" disabled={!canAct} onClick={() => { pinDraftInputs(); setExtraPackets(current => [...new Set([...current, ...missingParentPackets])]); }}>Include data from the parent run ({missingParentPackets.length})</button>}
    {development?.nextAction !== 'data' && browseData}
    {customMode && <p className="small-note">Skill retention (replay and curricula) applies to standard recipes. A custom design sets its own training priorities below.</p>}
  </div>;
  const recipeSections: RecipeSections | null = customMode ? null : {
    learning: <div className="develop-recipe-rows">
      <label className="line-control wide-select" htmlFor="training-recipe">Training method<select id="training-recipe" value={recipe.id} onChange={event => chooseRecipe(event.target.value)} disabled={!canAct}>
        {TRAINING_GOALS.map(goal => {
          const methods = operationRecipes.filter(item => trainingGoal(item) === goal.id);
          return methods.length > 0 && <optgroup key={goal.id} label={goal.label}>{methods.map(item => <option key={item.id} value={item.id}>{item.name}{item.requiredResearch && !hasResearch(game, game.playerCompanyId, item.requiredResearch) ? ' · requires ' + (CONTENT.research.find(entry => entry.id === item.requiredResearch)?.name ?? item.requiredResearch) : ''}</option>)}</optgroup>;
        })}
      </select></label>
      <p className="small-note training-method-description">{recipe.description}</p>
      {missingResearch && <p className="studio-journey-warning small-note">Research <strong>{missingResearch}</strong> to unlock this method.</p>}
      {recipe.kind === 'distillation' && <div className="training-teacher-controls">
        <label className="line-control wide-select" htmlFor="distillation-teacher">Teacher model<select id="distillation-teacher" value={selectedTeacherId ?? ''} disabled={!canAct || !teachers.length} onChange={event => setTeacherId(event.target.value)}>{!teachers.length && <option value="">Evaluate a teacher with transfer rights</option>}{teacherId && !teacher && <option value={teacherId} disabled>Unavailable teacher</option>}{teachers.map(model => <option key={model.id} value={model.id} disabled={!model.transferRights || !modelAvailableForNewWork(game, game.playerCompanyId, model.id)}>{model.name}</option>)}</select></label>
        <label className="line-control wide-select" htmlFor="distillation-domain">Transfer domain<select id="distillation-domain" value={teacherDomain} disabled={!canAct} onChange={event => setTeacherDomain(event.target.value as CapabilityDomain)}>{Object.entries(SCORE_LABELS).map(([domain, label]) => <option key={domain} value={domain}>{label}</option>)}</select></label>
        <p className="small-note">{teacher && <>Teacher score: <strong>{score(teacher.capabilityBps[teacherDomain])}</strong>. </>}The teacher needs transfer rights, a score of 60, and 10 points above the student’s saved score. It uses serving compute to generate examples before training. Both models’ licenses must allow distribution.</p>
        {teacherUnavailable && <p className="small-note" role="status">{teacherUnavailable}</p>}
      </div>}
    </div>,
    architecture: <div className="develop-recipe-rows">
      {recipe.kind === 'foundation' ? <label className="line-control wide-select" htmlFor="training-architecture">Architecture<select id="training-architecture" value={architecture} disabled={!canAct} onChange={event => setArchitecture(event.target.value as 'dense' | 'sparse')}><option value="dense">Dense</option><option value="sparse" disabled={!applied.available.sparse}>Sparse{applied.available.sparse ? '' : ' · requires Sparse architecture'}</option></select></label>
        : <p className="small-note">{base?.name ?? 'The starting model'} keeps its {effectiveArchitecture} architecture. Choose a complete build or a quick preset to change size, attention, context or precision.</p>}
      {effectiveArchitecture === 'sparse' && <p className="small-note">Sparse models need less compute but more memory and GPUs connected by fast fabric.</p>}
    </div>,
    system: <p className="small-note">A standard recipe trains a single model. Choose a complete build or a quick preset to design an AI system around it.</p>,
    mix: <div className="develop-recipe-rows"><h4 className="develop-subheading">Skill retention</h4>{retentionRows}</div>,
    budget: <div className="develop-recipe-rows">
      <div className="training-method-controls">
        {recipe.kind !== 'synthetic' && <label className="line-control" htmlFor="training-profile">Training profile<select id="training-profile" value={effectiveProfile} onChange={event => setProfile(event.target.value as TrainingProfile | 'reference')} disabled={!canAct || !profileApplies}>{referenceEligible && <option value="reference">Starter profile</option>}{Object.entries(TRAINING_PROFILES).map(([id, item]) => <option key={id} value={id}>{item.name}</option>)}</select></label>}
        {profileApplies && <label className="line-control wide-select" htmlFor="training-workspace">Training workspace<select id="training-workspace" value={workspace} disabled={!canAct} onChange={event => setWorkspace(event.target.value as TrainingWorkspace | '')}>
          <option value="">Standard workspace</option>{Object.entries(TRAINING_WORKSPACES).map(([id, design]) => {
            const unlocked = hasResearch(game, game.playerCompanyId, design.researchId);
            const researchName = CONTENT.research.find(item => item.id === design.researchId)?.name;
            return <option key={id} value={id} disabled={!unlocked}>{design.name} · {design.detail}{unlocked ? '' : ' · research ' + researchName}</option>;
          })}
        </select></label>}
      </div>
      <p className="small-note training-profile-description">{!profileApplies ? 'This method has fixed targets.' : effectiveProfile === 'reference' ? 'The starter profile has a fixed outcome. The preview uses the selected data.' : TRAINING_PROFILES[effectiveProfile].description}</p>
      <div className="training-method-extras">
        {applied.available.adapterBank && <label className="checkbox-control" title={(!adapterInstalled ? 'Install the adapter bank under Applied research first. ' : '') + 'Dense adaptation can create a specialist adapter using 0.25 MU of extra memory. Compatible public products share the base model on one GPU pool; training, testing and serving still cost resources.'}><input type="checkbox" checked={asAdapter && adapterApplies} onChange={event => setAsAdapter(event.target.checked)} disabled={!canAct || !adapterApplies} /><span>Train as an adapter {adapterApplies ? '· 0.25 MU extra' : '· unavailable for this run'}</span></label>}
        {checkpointsApply && <label className="checkbox-control" title="Checkpoints save intermediate models and cost extra compute. Repeating the same training plan gives the same result."><input type="checkbox" checked={automated} onChange={event => setAutomated(event.target.checked)} disabled={!canAct || !hasResearch(game, game.playerCompanyId, 'R3')} /><span>Automated checkpoints {hasResearch(game, game.playerCompanyId, 'R3') ? '· extra compute' : '· requires Checkpoint automation'}</span></label>}
      </div>
    </div>,
  };
  // The two ways to fill the sections sit with the templates: your own design (kept while a
  // standard recipe is chosen, undo history included) and a fixed training recipe.
  const routeCards = <>
    <button type="button" className="develop-recipe-card" aria-pressed={customMode} disabled={!canAct} onClick={() => selectApproach('custom')}
      aria-label="Use your custom design" title="Every setting is yours to choose">
      <strong>Custom design</strong><span>{modelDesign.name || 'Your own settings'}</span>
    </button>
    <button type="button" className="develop-recipe-card" aria-pressed={!customMode} disabled={!canAct} onClick={() => selectApproach('methods')}
      aria-label="Use a standard training recipe" title="A fixed training method with its own run settings">
      <strong>Standard recipe</strong><span>{customMode ? 'Fixed training method' : recipe.name}</span>
    </button>
  </>;
  const delegate = draftReady && taskActions?.delegateTraining && payload?.kind === 'start_training' ? () => {
    pinDraftInputs();
    taskActions.delegateTraining?.(payload, projectDraft ? { ...projectDraft, objective: modelWorkspace ? modelWorkspace.developmentGoal ?? null : projectDraft.objective ?? null } : undefined);
  } : undefined;
  const form = <div className="training-form-controls develop-page-form" onChangeCapture={pinDraftInputs}>
    <fieldset className="develop-start" disabled={!canAct}>
      <legend>Starting point</legend>
      <div className="develop-start-options">
        <label className="develop-start-option"><input type="radio" name={workspaceId + '-start'} checked={!foundationMode} onChange={() => selectOperation('adaptation')} />
          <span><strong>Improve an existing model</strong><small>Train a new version. Keep the model’s architecture.</small></span></label>
        <label className="develop-start-option"><input type="radio" name={workspaceId + '-start'} checked={foundationMode} onChange={() => selectOperation('foundation')} />
          <span><strong>Build a new foundation</strong><small>Choose a new architecture, then train it.</small></span></label>
      </div>
      {!foundationMode && <label className="training-context-model" htmlFor="training-base">{recipe.kind === 'distillation' && !customMode ? 'Student model' : 'Starting model'}<select id="training-base" value={base?.id ?? archivedBase?.id ?? ''} onChange={event => chooseBase(event.target.value)} disabled={!canAct || !versions.length}>{!base && <option value="">Select an available model</option>}{archivedBase && <option value={archivedBase.id} disabled>{archivedBase.name} · unavailable</option>}{versions.map(model => <option key={model.id} value={model.id}>{model.name} · {model.family}</option>)}</select></label>}
      <p className="model-development-explanation small-note">{foundationMode
        ? 'Train a new model on prepared data. Its architecture starts a separate lineage. Evaluation measures the finished model.'
        : 'Train a separate improved version from examples. Your starting model stays available.'}</p>
    </fieldset>
    {!base && !foundationMode && <p className="small-note" role="status">{archivedBase ? archivedModelReason(game, game.playerCompanyId, archivedBase.id) : 'This model is unavailable for further training. Choose an available starting version.'}</p>}
    <div className="develop-plan-tools">
      <DevelopmentObjectiveChoice game={game} canAct={canAct} />
      <div className="develop-plan-actions">
        <SavedPlansMenu training={payload?.kind === 'start_training' ? payload : null} suiteId={projectDraft?.suiteId} canAct={canAct} onLoad={blueprint => loadBlueprint(blueprint)} />
        {taskActions?.resetModelDesign && <button type="button" className="training-reset-choices" onClick={taskActions.resetModelDesign} disabled={!canAct}>Reset choices</button>}
      </div>
    </div>
    {designerBase ? <ModelDesigner game={game} baseModelId={designerBase.id} packetIds={packetIds} value={designerValue} onChange={setDesignDraft} canAct={canAct}
      showForecast={false} showModeChoice={false} dataChoices={dataChoices} recipe={recipeSections} extraTemplates={routeCards} onUseDesign={chooseDesign} focus={focus} />
      : <p className="small-note">Choose an available starting model above.</p>}
  </div>;
  // A memory shortfall decides whether the run can start, so it leads; otherwise the forecast leads.
  const readinessSummary = readiness && placement && <TrainingReadinessSummary readiness={readiness} draftOptions={memoryOptions}
      cloudUpgrade={<TrainingCloudMemoryAction game={game} placement={placement} readiness={readiness} canAct={canAct} onQueue={onQueue} />}
      customFoundation={customMode && foundationMode} onReviewResources={taskActions?.reviewResources}
      competingWorkHref={memorySections?.capacityForecast && capacityForecastAvailability(game).available ? '#capacity-forecast' : '#compute'}
      fastFabricHref={memorySections?.chips ? '#chips' : '#technology/R14'}
      rackUpgrade={<TrainingMemoryRack game={game} placement={placement} readiness={readiness} infrastructureAvailable={!!memorySections?.infrastructure} canAct={canAct} onQueue={onQueue} />} />;
  const shortfall = !!readiness?.memoryShortfallMU;
  const summary = <>
    {shortfall && readinessSummary}
    {teacherNeedsCompute && <p className="studio-journey-warning small-note" role="status">Assign Serving compute to generate teacher examples.</p>}
    <div className="develop-start-actions">
      <ActionControl game={game} payload={payload} label={foundationMode ? 'Start foundation training' : 'Start training'} taskAction="train-model" canAct={canAct} onQueue={onQueue} emptyReason={!base ? foundationMode ? 'This lab is missing its scenario reference.' : 'Choose a starting version.' : 'Choose training data for this run.'} />
      {delegate && <button type="button" className="training-text-action" disabled={!canAct} onClick={delegate}>Delegate this plan to your team</button>}
    </div>
    {customMode ? base ? <ModelDesignForecast game={game} baseModelId={base.id} packetIds={packetIds} value={modelDesign} showAdmissionReason={false} readiness={readiness} />
      : <p className="training-outlook">Choose an available starting model to design its next version.</p>
      : <GuidedTrainingForecast game={game} base={base} recipe={recipe} forecast={forecast} development={development}
        retentionPending={retentionPending} baseRights={baseRights} browseData={browseData}
        readiness={readiness} options={forecastChoices} onChangeMethod={() => setFocus(current => ({ section: 'learning', requestId: (current?.requestId ?? 0) - 1 }))} onEvaluate={base && taskActions ? () => taskActions.evaluateModel(base.id) : undefined} />}
    {!shortfall && readinessSummary}
    <details className="develop-disclosure develop-compare-plans">
      <summary><span>Compare plans</span><small>Keep this plan and set it beside others</small></summary>
      <div className="develop-disclosure-body studio-training-experiments"><TrainingExperimentsPanel game={game} choices={choices} canAct={canAct} onUse={applyExperiment} /></div>
    </details>
    {!readiness && taskActions && <button type="button" className="training-text-action" onClick={taskActions.reviewResources}>Review staff and compute</button>}
  </>;
  return <Section title="Develop a model" id="lab-projects" className="training-desktop-workspace develop-page">
    <DevelopLayout form={form} summary={summary} stale={forecastStale} summaryLabel="Training forecast and requirements"
      bar={<DevelopHeadline game={game} forecast={forecast} base={foundationMode ? undefined : base} weeklyCapCUw={weeklyCapCUw}
        skillsReady={customMode || (!!development?.forecastUsable && !retentionPending)} />} />
    <Disclosure title="Training runs" hint="Runs in progress, finished runs and their results" className="develop-runs">
      {() => <div className="studio-training-records"><TrainingWorkQueue game={game} view={view} canAct={canAct} onQueue={onQueue} /></div>}
    </Disclosure>
  </Section>;
}


const MODEL_VIEWS = [
  { id: 'evaluation', label: 'Evaluation' }, { id: 'profile', label: 'Model profile' }, { id: 'history', label: 'History' },
  { id: 'library', label: 'Library' }, { id: 'batch', label: 'Batch evaluations' },
] as const;
type ModelsView = (typeof MODEL_VIEWS)[number]['id'];

export function ModelsPanel(props: PanelProps) {
  const { game, canAct, onQueue } = props;
  const versions = useMemo(() => Object.values(game.slices.models.versions)
    .filter(model => model.companyId === game.playerCompanyId)
    .sort((a, b) => (b.createdWeek ?? 0) - (a.createdWeek ?? 0) || a.id.localeCompare(b.id)), [game]);
  const archiveChanges = useMemo(() => modelArchiveChanges(game), [game]);
  const activeVersions = useMemo(() => versions.filter(model => !model.archived && !archiveChanges.get(model.id)?.archived), [versions, archiveChanges]);
  const continueTraining = useContinueTraining();
  const [chosenId, setChosenId] = useState('');
  const [suiteId, setSuiteId] = useState<EvaluationSuiteId>('basic-conversation-1');
  const selection = useStudioModelSelection();
  const applicationSelection = useStudioResearchApplicationSelection();
  const taskActions = useStudioTaskActions();
  const modelsTask = useStudioEntryTask();
  const managingModels = modelsTask === 'manage-model-library';
  const workspaceId = useId();
  const [workspaceView, setWorkspaceView] = useState<ModelsView>(managingModels ? 'library' : 'evaluation');
  const [libraryVisited, setLibraryVisited] = useState(managingModels), [batchVisited, setBatchVisited] = useState(false);
  const [lastModelsTask, setLastModelsTask] = useState<typeof modelsTask>(null);
  const [experimentalOpen, setExperimentalOpen] = useState(false);
  const experimentalHeading = useRef<HTMLHeadingElement>(null);
  const profileId = useId();
  const [profileView, setProfileView] = useState<'skills' | 'design' | 'system' | 'version' | 'serving'>('skills');
  const [appliedIntent, setAppliedIntent] = useState<number | null>(null);
  const [appliedApplicationIntent, setAppliedApplicationIntent] = useState<number | null>(null);
  const [explicitSelection, setExplicitSelection] = useState(false);
  const [chosenReportId, setChosenReportId] = useState<string | undefined>();
  const [workloadReportIds, setWorkloadReportIds] = useState<Record<string, string>>({});
  const [selectionProblem, setSelectionProblem] = useState<string | undefined>();
  const incoming = selection !== null && selection.intentId !== appliedIntent;
  const incomingApplication = applicationSelection?.researchId === 'R1B' && applicationSelection.intentId !== appliedApplicationIntent;
  const applicationWins = incomingApplication && (!incoming || applicationSelection.intentId > selection.intentId);
  const requestedId = applicationWins && applicationSelection.modelId !== undefined ? applicationSelection.modelId : incoming ? selection.modelId : chosenId;
  const requestedReportId = applicationWins ? undefined : incoming ? selection.reportId : chosenReportId;
  const selected = requestedId ? versions.find(model => model.id === requestedId) : incoming || explicitSelection ? undefined : latestTrainingBase(game, activeVersions);
  const requestedReport = requestedReportId ? game.slices.models.reports[requestedReportId] : undefined;
  const validRequestedReport = requestedReport?.companyId === game.playerCompanyId && requestedReport.modelId === selected?.id ? requestedReport : undefined;
  const effectiveSuiteId = applicationWins ? WORKLOAD_EVALUATION_SUITE.id : incoming ? validRequestedReport?.suiteId ?? selection.suiteId ?? suiteId : suiteId;
  const suite = EVALUATION_SUITES.find(item => item.id === effectiveSuiteId) ?? EVALUATION_SUITES[0];
  if (modelsTask !== lastModelsTask) {
    setLastModelsTask(modelsTask);
    if (managingModels && workspaceView !== 'library' && workspaceView !== 'batch') {
      setWorkspaceView('library'); setLibraryVisited(true);
    }
    if (managingModels && selected && !chosenId) setChosenId(selected.id);
    if (modelsTask === 'evaluate-model') setWorkspaceView('evaluation');
  }
  if (incoming) {
    setChosenId(selection.modelId ?? ''); setExplicitSelection(true);
    setChosenReportId(selection.reportId); setSelectionProblem(selection.unavailableReason);
    if (validRequestedReport || selection.suiteId) setSuiteId(validRequestedReport?.suiteId ?? selection.suiteId ?? 'basic-conversation-1');
    if (validRequestedReport?.workload) setWorkloadReportIds(previous => ({ ...previous, [validRequestedReport.modelId]: validRequestedReport.id }));
    setAppliedIntent(selection.intentId);
    setWorkspaceView('evaluation');
  }
  if (incomingApplication) {
    if (applicationWins) {
      setWorkspaceView('evaluation');
      setSuiteId(WORKLOAD_EVALUATION_SUITE.id); setChosenReportId(undefined);
      if (applicationSelection.modelId !== undefined) { setChosenId(applicationSelection.modelId); setExplicitSelection(true); setSelectionProblem(undefined); }
    }
    setAppliedApplicationIntent(applicationSelection.intentId);
  }
  const chooseModel = (id: string) => { setChosenId(id); setExplicitSelection(true); setChosenReportId(undefined); setSelectionProblem(undefined); };
  const chooseView = (view: ModelsView) => {
    setWorkspaceView(view);
    if (view === 'library') {
      setLibraryVisited(true);
      if (selected && !chosenId) setChosenId(selected.id);
    }
    if (view === 'batch') setBatchVisited(true);
  };
  const openView = (view: ModelsView) => {
    chooseView(view);
    requestAnimationFrame(() => document.getElementById(workspaceId + '-tab-' + view)?.focus());
  };
  const activeView = incoming || applicationWins ? 'evaluation' : workspaceView;
  const quickVersions = activeVersions.slice(0, 12);
  if (selected && !quickVersions.some(model => model.id === selected.id)) quickVersions.unshift(selected);
  const picker = <label className="line-control model-select" htmlFor="inspect-model">{selected ? 'Model version' : 'Choose a model'}<select id="inspect-model" value={selected?.id ?? ''} onChange={event => chooseModel(event.target.value)}>
    {!selected && <option value="">Select an available model</option>}
    {quickVersions.map(model => <option value={model.id} key={model.id}>{model.name}{model.archived ? ' · Archived' : ''}</option>)}
  </select></label>;
  const workspaceViews = <>
    <WorkspaceTabs id={workspaceId} label="Models workspace views" value={activeView} onChange={chooseView}
      items={MODEL_VIEWS} />
      <div id={workspaceId + '-panel-library'} role="tabpanel" aria-labelledby={workspaceId + '-tab-library'} hidden={activeView !== 'library'}>
        {libraryVisited && <RetainedWorkbench epoch={0} active={activeView === 'library'}><ModelLibrary {...props} models={versions} selected={selected} changes={archiveChanges} onSelect={chooseModel}
          onInspect={() => openView('profile')} onEvaluate={() => openView('batch')} /></RetainedWorkbench>}
      </div>
      <div id={workspaceId + '-panel-batch'} role="tabpanel" aria-labelledby={workspaceId + '-tab-batch'} hidden={activeView !== 'batch'}>
        {batchVisited && <RetainedWorkbench epoch={0} active={activeView === 'batch'}><ModelEvaluationBatch {...props} selected={selected} onOpenLibrary={() => openView('library')} /></RetainedWorkbench>}
      </div>
  </>;
  if (!selected) return <Section title="Models" id="models"><div className="models-workspace">
    <p className="small-note" role={incoming || explicitSelection ? 'status' : undefined}>{(incoming ? selection.unavailableReason : selectionProblem) ?? (incoming || explicitSelection ? 'This model is unavailable. Choose another to continue.' : 'Your lab has no active models yet.')}</p>
    {quickVersions.length > 0 && picker}
    {workspaceViews}
  </div></Section>;
  const selectedArchive = modelArchiveStatus(selected, archiveChanges.get(selected.id));
  const selectedInactive = selected.archived || archiveChanges.get(selected.id)?.archived;
  const offline = manualModelOffline(game, selected.id);
  const reports = Object.values(game.slices.models.reports).filter(report => report.companyId === game.playerCompanyId && report.modelId === selected.id);
  const report = requestedReportId ? reports.find(item => item.id === requestedReportId && (item.suiteId ?? 'basic-conversation-1') === suite.id) : reports.find(item => (item.suiteId ?? 'basic-conversation-1') === suite.id);
  const characterSuite = isStudioCharacterSuite(suite.id);
  const frontierSuite = suite.id === 'frontier-capability-1';
  const characterTest = report && characterSuite ? getCharacterTestReport(game, report.id) : null;
  const character = getModelCharacterView(game, selected.id);
  const advancedReport = reports.find(item => item.suiteId === ADVANCED_EVALUATION_SUITE.id);
  const selectedRun = selected.trainingRunId ? game.slices.models.trainingRuns[selected.trainingRunId] : undefined;
  const advancedBaseline = selectedRun?.plan?.kind !== 'foundation' && selected.parentModelId ? game.slices.models.versions[selected.parentModelId] : undefined;
  const capabilityReport = !!report && isCapabilitySuite(report.suiteId);
  const reportQualifies = capabilityReport && !!report?.basicChatEligible;
  const basicChatEligible = reportQualifies && eligibleModel(game, selected.id, game.playerCompanyId, 'basic-chat');
  const releaseBlock = reportQualifies && !basicChatEligible ? commercialReleaseRejection(game, selected.id) : undefined;
  const prototype = unprovenModelExperiments(game, selected.id).length > 0;
  const operation = studioModelExperimentForOutput(game, selected.id);
  const basicChat = Object.values(game.slices.products.offers).find(product => product.companyId === game.playerCompanyId && product.kind === 'basic-chat');
  const adapter = modelAdapterReceipt(game, selected.id);
  const replay = selected.trainingRunId ? game.slices.models.trainingRuns[selected.trainingRunId]?.plan?.replay : undefined;
  const curriculum = selected.trainingRunId ? game.slices.models.trainingRuns[selected.trainingRunId]?.plan?.curriculum : undefined;
  const recordRun = selected.trainingRunId ? game.slices.models.trainingRuns[selected.trainingRunId] : undefined;
  const finishedRecord = recordRun?.status === 'complete' && recordRun.outputModelId === selected.id;
  const trainingUnavailable = trainingBaseUnavailableReason(game, selected.id);
  const sourceId = selected.runtimeVariant?.sourceModelId ?? adapter?.baseModelId;
  const trainingSource = trainingUnavailable && sourceId && !trainingBaseUnavailableReason(game, sourceId)
    ? game.slices.models.versions[sourceId] : undefined;
  const showingWorkload = suite.id === WORKLOAD_EVALUATION_SUITE.id;
  const profileViews: { id: typeof profileView; label: string }[] = [
    { id: 'skills', label: 'Advanced skills' },
    ...(selected.modelDesign ? [{ id: 'design' as const, label: 'Saved design' }] : []),
    ...(selected.modelDesign?.spec.system ? [{ id: 'system' as const, label: 'AI system' }] : []),
    { id: 'serving', label: 'Serving' },
    { id: 'version', label: 'Behavior & version' },
  ];
  const activeProfile = profileViews.some(item => item.id === profileView) ? profileView : 'skills';
  const showingExperimental = activeView === 'profile' && experimentalOpen;
  const toggleExperimental = () => {
    if (showingExperimental) { setExperimentalOpen(false); return; }
    setWorkspaceView('profile');
    setExperimentalOpen(true);
    requestAnimationFrame(() => experimentalHeading.current?.focus());
  };
  return <Section title="Models" id="models">
    <div className="models-workspace">
      <div className="models-workspace-header">
        {picker}
        <p className="small-note">{selected.family} · {selected.architecture}{selected.createdWeek !== undefined ? ' · Saved Week ' + selected.createdWeek : ''}</p>
        {selectedArchive && <p className="small-note" role="status">{selectedArchive}</p>}
        {offline && <p className="small-note" role="status">Offline for serving</p>}
        {(prototype || operation) && <p className="small-note">
          {prototype && <><span className="studio-tag">Prototype</span> Prove its experimental methods before using it for customers. </>}
          {operation && <span className="studio-tag">{operation.terms.kind === 'merge' ? 'Merged version' : 'Edited version'}</span>}
        </p>}
        <a className="studio-surface-button" href="#sandboxes-trials">Sandboxes &amp; trials</a>
        <button type="button" className="studio-surface-button"
          aria-expanded={showingExperimental} aria-controls={workspaceId + '-experimental'} onClick={toggleExperimental}>
          {showingExperimental ? 'Close experimental work' : 'Open experimental work'}
        </button>
      </div>
      {activeView !== 'library' && activeView !== 'batch' && <ModelWorkStatus game={game} model={selected}
        suiteId={suite.id} suiteName={suite.name} report={report} viewingEvaluation={activeView === 'evaluation'} />}
      {workspaceViews}
      <div className="models-workspace-view" id={workspaceId + '-panel-evaluation'} role="tabpanel" aria-labelledby={workspaceId + '-tab-evaluation'} hidden={activeView !== 'evaluation'}>
        <label className="line-control wide-select models-suite-choice" htmlFor="evaluation-suite">Evaluation suite<select id="evaluation-suite" value={suite.id} onChange={event => { setSuiteId(event.target.value as EvaluationSuiteId); setChosenReportId(undefined); }}>{EVALUATION_SUITES.map(item => <option key={item.id} value={item.id}>{item.name}{item.requiredResearch && !hasResearch(game, game.playerCompanyId, item.requiredResearch)
          ? isStudioCharacterSuite(item.id) ? ` · Complete ${CONTENT.research.find(research => research.id === item.requiredResearch)?.name ?? item.requiredResearch}` : ' · locked' : ''}</option>)}</select></label>
        {requestedReportId && !validRequestedReport && <p className="small-note" role="status">This model’s report is unavailable. Choose a test to continue.</p>}
        <div className="models-workload-view" hidden={!showingWorkload}><RetainedWorkbench epoch={0} active={activeView === 'evaluation' && showingWorkload}><WorkloadEvaluationWorkspace {...props} model={selected} models={versions}
          reportId={showingWorkload && requestedReportId !== undefined ? requestedReportId : workloadReportIds[selected.id]}
          onChooseReport={id => { setWorkloadReportIds(previous => ({ ...previous, [selected.id]: id })); setChosenReportId(id); }} /></RetainedWorkbench></div>
        <div className="models-standard-view" hidden={showingWorkload}>
          <RetainedWorkbench epoch={0} active={activeView === 'evaluation' && !showingWorkload}>
          {selected.id === CONTENT.seedModel.id && !characterSuite && !frontierSuite ? <section className="models-evaluation-intro">
            <h3>Test Seed 0 · tutorial report</h3>
            <p className="small-note">Seed 0 already has its free tutorial report. It can handle some conversation, but is weaker at documents, coding, and tools. Prepare data, train a better model, then return to test it on unfamiliar cases before launching Basic Chat.</p>
            <button type="button" className="studio-surface-button" onClick={() => setWorkspaceView('profile')}>Review Seed 0 and training</button>
          </section> : <>
            <p className="small-note models-suite-description">{suite.description}</p>
            {!report && <div className="models-evaluation-run">
              <section className="models-evaluation-requirements" aria-label="Test cost and requirements">
                <h3>Test cost and requirements</h3>
                <Metrics><Metric label="Research points required">{formatWorkPoints(suite.researchStaff)}</Metric><Metric label="Potential Research output">{formatWorkPoints(getAvailableRoleCapacity(game, game.playerCompanyId, 'research'))} points / week</Metric></Metrics>
                {(characterSuite || frontierSuite) && <p className="small-note">This test needs {formatUnits(suite.workCUw)} development CUw, along with a paid capability report for this version.</p>}
                <p className="small-note">Testing measures this saved model; it does not train it. The result becomes available after the test finishes.</p>
                {taskActions && <button type="button" className="studio-surface-button" onClick={taskActions.reviewResources}>Review staff and compute</button>}
              </section>
              <ActionControl game={game} payload={{ kind: 'evaluate_model', modelId: selected.id, suiteId: suite.id }} label="Evaluate model" taskAction="evaluate-model" canAct={canAct} onQueue={onQueue} />
            </div>}
            {report?.frontier ? <section className="models-frontier-report" aria-label="Frontier report">
              <h3>Frontier report</h3>
              <Metrics><Metric label="Average">{researchPercent(report.frontier.averageBps)}</Metric><Metric label="Qualified">{report.frontier.qualified ? 'Yes' : 'No'}</Metric><Metric label="Model size">{report.frontier.eraSized ? 'Era ' + report.frontier.eraSized : 'Below era-sized requirements'}</Metric></Metrics>
              <dl>{FRONTIER_DIMENSIONS.map((dimension, index) => <div key={dimension.id}><dt>{dimension.name}</dt><dd>{researchPercent(report.frontier!.dimensions[index])}</dd></div>)}</dl>
              <a href="#technology/frontier2">Check frontier milestone requirements</a>
            </section> : <ModelEvaluationReport report={report} model={selected} basicChatEligible={basicChatEligible} characterTest={characterTest} />}
            <div className="models-evaluation-next">
      {taskActions && report && basicChatEligible && !selectedInactive && <div className="studio-journey-next" data-launch-model={selected.id} data-launch-report={report.id}>
        <p className="studio-journey-eyebrow">Capability evaluation complete</p><p className="small-heading">{basicChat ? 'Review your Basic Chat product' : 'Ready to review Basic Chat'}</p>
        <p className="small-note">{basicChat ? selected.name + ' has passed the skill requirements. Open Basic Chat to check the model it currently uses.' : 'This capability report qualifies ' + selected.name + ' for Basic Chat. Set the price and check the resources needed before confirming the launch.'}</p>
        <div className="studio-journey-actions"><button type="button" className="studio-surface-button studio-surface-primary" disabled={!canAct && !basicChat} onClick={() => taskActions.launchBasicChat(selected.id, report.id)}>{basicChat ? 'Open Basic Chat' : 'Review Basic Chat launch'}</button></div>
      </div>}
      {selectedInactive && reportQualifies && basicChat && <a className="studio-surface-button" href="#product">Open Basic Chat</a>}
      {selectedInactive && reportQualifies && !basicChat && <p className="small-note">Restore this model in the Library, or withdraw its scheduled archive, before starting a Basic Chat launch.</p>}
      {taskActions && report && !capabilityReport && !characterSuite && !frontierSuite && <div className="studio-journey-callout"><p className="small-heading">Check skill test results</p><p className="small-note">This {suite.name.toLowerCase()} report does not qualify a Basic Chat release. Open a capability report for {selected.name} to review that next step.</p><div className="studio-journey-actions"><button type="button" className="studio-surface-button" onClick={() => { setSuiteId('basic-conversation-1'); setChosenReportId(undefined); }}>Review Basic conversation</button></div></div>}
      {taskActions && report && capabilityReport && !basicChatEligible && !selectedInactive && <div className="studio-journey-warning"><p className="small-heading">Basic Chat requirements remain</p><p className="small-note">{releaseBlock?.message ?? (reportQualifies ? 'This model still needs to meet some Basic Chat launch requirements.' : 'This model’s test scores are too low for Basic Chat. Train a stronger model; repeating this test will not improve the result.')}</p></div>}
            </div>
          </>}
          </RetainedWorkbench>
        </div>
      </div>
      <div className="models-workspace-view" id={workspaceId + '-panel-profile'} role="tabpanel" aria-labelledby={workspaceId + '-tab-profile'} hidden={activeView !== 'profile'}>
        <div id={workspaceId + '-experimental'} hidden={!showingExperimental}>
          {experimentalOpen && <>
            <h3 ref={experimentalHeading} tabIndex={-1}>Experimental work</h3>
            {!selectedInactive && <StudioExperimentsPanel {...props} selectedModelId={selected.id} />}
            <StudioModelOperations key={selected.id} {...props} model={selected} onInspect={id => {
              chooseModel(id); setWorkspaceView('evaluation');
              requestAnimationFrame(() => document.getElementById('evaluation-suite')?.focus());
            }} />
          </>}
        </div>
        <RetainedWorkbench epoch={0} active={activeView === 'profile'}><ModelTechnologyEvidence game={game} modelId={selected.id} /></RetainedWorkbench>
        <WorkspaceTabs id={profileId} label="Model profile views" value={activeProfile} onChange={setProfileView} items={profileViews} />
        <div className="models-profile-pages">
          <div className="models-profile-view" id={profileId + '-panel-skills'} role="tabpanel" aria-labelledby={profileId + '-tab-skills'} hidden={activeProfile !== 'skills'}><AdvancedSkillsPanel model={selected} report={advancedReport} baseline={advancedBaseline} /></div>
          {selected.modelDesign && <div className="models-profile-view" id={profileId + '-panel-design'} role="tabpanel" aria-labelledby={profileId + '-tab-design'} hidden={activeProfile !== 'design'}><ModelProfile model={selected} view="design" /></div>}
          {selected.modelDesign?.spec.system && <div className="models-profile-view" id={profileId + '-panel-system'} role="tabpanel" aria-labelledby={profileId + '-tab-system'} hidden={activeProfile !== 'system'}><ModelProfile model={selected} view="system" /></div>}
          <div className="models-profile-view" id={profileId + '-panel-serving'} role="tabpanel" aria-labelledby={profileId + '-tab-serving'} hidden={activeProfile !== 'serving'}>
            {activeView === 'profile' && activeProfile === 'serving' && <div className="models-serving-layout">
              <ModelServingCostDetails game={game} modelId={selected.id} />
              <section className="models-profile-record" aria-label="Serving controls">
                <h3>Serving controls</h3>
                <Metrics><Metric label="Manual setting">{offline ? 'Offline' : 'Online'}</Metric></Metrics>
                <ModelPowerControl game={game} modelId={selected.id} canAct={canAct} onQueue={onQueue} />
                <ModelIntegrityControl game={game} modelId={selected.id} canAct={canAct} onQueue={onQueue} />
                {game.slices.world.unlockedWeek !== null && <a href={'#world-containment/model/' + encodeURIComponent(selected.id)}>Inspect exposure and assignments</a>}
              </section>
            </div>}
          </div>
          <div className="models-profile-view" id={profileId + '-panel-version'} role="tabpanel" aria-labelledby={profileId + '-tab-version'} hidden={activeProfile !== 'version'}><RetainedWorkbench epoch={0} active={activeView === 'profile' && activeProfile === 'version'}><div className="models-profile-grid">
            <div className="models-profile-column"><section className="models-profile-record" aria-label="Behavior and version details"><h3>Behavior and version details</h3><Metrics><Metric label="Status">{selected.status}</Metric><Metric label="Resident memory">{formatUnits(selected.residentMU)} MU</Metric>{selected.runtimeVariant && <Metric label="Serving work versus original">{score(selected.runtimeVariant.servingWorkBps)}%</Metric>}{selected.behavior && <><Metric label="Confident-error tendency">{score(selected.behavior.confidentErrorBps)}%</Metric><Metric label="False-refusal tendency">{score(selected.behavior.falseRefusalBps)}%</Metric></>}{selected.createdWeek !== undefined && <Metric label="Created">Week {selected.createdWeek}</Metric>}</Metrics><p className="small-note">{selected.source}</p><p className="small-note">These tendencies describe the model. Behavior tests show how it handles unfamiliar cases. Viewing another model does not change the one serving your customers.</p></section>    {selected.runtimeVariant && <p className="small-note">{VARIANT_RULES[selected.runtimeVariant.kind].name} from {game.slices.models.versions[selected.runtimeVariant.sourceModelId]?.name ?? 'its original model'}. This version has its own skill tradeoffs. Test it before release.</p>}
    {adapter && <p className="small-note">Adapter on the frozen base {game.slices.models.versions[adapter.baseModelId]?.name}. Base weights: {formatUnits(adapter.baseResidentMU)} MU; specialization: {formatUnits(adapter.adapterMemoryMU)} MU. Test each model separately. Compatible public products can share the base model only on the same GPU pool.</p>}
    {selected.planner && <p className="small-note">Trained planner: {score(10000 - selected.planner.currentRepeatBps)}% lower avoidable-repeat chance in bounded workflows. Required reads, checking, permission limits and actual answer quality keep their ordinary rules.</p>}
</div>
            {selected.policy && <div className="models-profile-column"><ModelPolicyDetails game={game} model={selected} /></div>}
          </div>
          {character && <><CharacterScores heading="Character profile" forecast={character.forecast} rangeBps={character.rangeBps} measured={character.measured} prototype={prototype} />
            {character.quirk && <section className="models-profile-record" aria-label="Discovered model quirk"><h3>{character.quirk.name}</h3>
              <p className="small-note">Discovered in Week {character.quirk.revealedWeek}. {character.quirk.effect}{character.quirk.skill && ` The affected skill is ${DESIGN_SKILL_NAMES[character.quirk.skill].toLowerCase()}.`}</p></section>}
          </>}
          {game.slices.world.unlockedWeek !== null && <ModelGovernanceStatus game={game} modelId={selected.id} />}</RetainedWorkbench>
          </div>
        </div>
    {continueTraining && <div className="model-continue-training">
      {trainingUnavailable ? <>
        <p>{trainingUnavailable}</p>
        {trainingSource && <button type="button" className="studio-surface-button" onClick={() => continueTraining(trainingSource.id)}>Train from {trainingSource.name}</button>}
      </> : <>
        <p>{selected.id === CONTENT.seedModel.id ? 'Use this starting model to train your first version.' : 'Build another version from ' + selected.name + '. You can compare the expected gains before starting.'}</p>
        <button type="button" className="studio-surface-button" onClick={() => continueTraining(selected.id)}>{selected.id === CONTENT.seedModel.id ? 'Train from Seed 0' : 'Continue training this model'}</button>
      </>}
    </div>}
      </div>
      <div className="models-workspace-view" id={workspaceId + '-panel-history'} role="tabpanel" aria-labelledby={workspaceId + '-tab-history'} hidden={activeView !== 'history'}>
        <RetainedWorkbench epoch={0} active={activeView === 'history'}><ModelVersionHistoryChart game={game} model={selected} trainingRecord={finishedRecord || replay || curriculum ? <>
          {finishedRecord && <TrainingRecordSummary game={game} model={selected} />}
          {replay && <ReplayReceiptDetails replay={replay} title="Skill replay details" embedded />}
          {curriculum && <TrainingCurriculumDetails curriculum={curriculum} title="Training plan details" embedded />}
        </> : undefined} /></RetainedWorkbench>
      </div>
    </div>
  </Section>;
}

export function ResearchPanel({ game, canAct, onQueue }: PanelProps) {
  const research = getResearchView(game, game.playerCompanyId, CONTENT);
  const available = research.filter(item => item.status === 'available');
  const active = research.filter(item => ['running', 'paused', 'pending'].includes(item.status));
  const complete = research.filter(item => item.status === 'complete');
  const locked = research.filter(item => item.implemented && item.status === 'locked');
  const renderOption = (item: (typeof research)[number]) => <div className="research-option" key={item.id}><p className="small-heading">{item.name}</p><p className="small-note">{item.description}</p><ActionControl game={game} payload={{ kind: 'start_research', researchId: item.id }} label={'Research ' + item.name.toLowerCase()} canAct={canAct} onQueue={onQueue} /></div>;
  return <Section title="Research" id="research">
    <p className="guide-actions"><a href="#research-programs">Open Research programs</a><span className="small-note">Run systems experiments or invest in model architecture.</span></p>
    <p className="small-note">Discoveries unlock new projects. Your team supplies the points. Set a research compute limit so the GPUs can work alongside them.</p>
    {active.map(item => <div className="project-row" key={item.id}><div className="project-heading"><strong>{item.name}</strong><span>{item.status === 'pending' ? 'Available next week' : item.status === 'paused' ? 'Paused' : score(item.progressBps) + '%'}</span></div><progress value={item.progressBps} max={10000} aria-label={item.name + ' progress'} />{item.project && <><Metrics><Metric label="Research work">{formatUnits(item.project.completedWork)} / {formatUnits(item.requiredWork)} CUw</Metric><Metric label={WORK_POINT_LABELS[item.role] + ' points'}>{formatWorkPoints(item.project.completedStaff)} / {formatWorkPoints(item.requiredStaff)} points</Metric></Metrics>{item.project.lastBottleneck && <p className="bottleneck">{item.project.lastBottleneck}</p>}{item.status !== 'pending' && <ActionControl game={game} payload={{ kind: 'set_research_paused', projectId: item.project.id, paused: item.status !== 'paused' }} label={(item.status === 'paused' ? 'Resume ' : 'Pause ') + item.name.toLowerCase()} canAct={canAct} onQueue={onQueue} compact />}</>}</div>)}
    {available.slice(0, 5).map(renderOption)}
    {available.length > 5 && <details className="inline-details"><summary>More available research · {available.length - 5}</summary>{available.slice(5).map(renderOption)}</details>}
    {!available.length && !active.length && <p className="small-note">{locked.length ? 'Meet the requirements below to open another method.' : 'You have completed all available research.'}</p>}
    {locked.length > 0 && <details className="inline-details"><summary>Next research branches · {locked.length}</summary><ul className="research-preview">{locked.map(item => {
      const prerequisites = item.missingPrerequisites.filter(id => CONTENT.research.some(entry => entry.id === id));
      const evidenceRequirements = item.missingPrerequisites.filter(id => !CONTENT.research.some(entry => entry.id === id));
      return <li key={item.id}><strong>{item.name}</strong><span className="small-note">{prerequisites.length > 0 ? 'Requires ' + prerequisites.map(id => CONTENT.research.find(entry => entry.id === id)!.name).join(', ') + '. ' : ''}{formatMoney(item.feeCents)} entry fee.</span>{evidenceRequirements.map(requirement => <span className="small-note" key={requirement}>{requirement}</span>)}<span className="small-note">{item.description}</span></li>;
    })}</ul></details>}
    {complete.length > 0 && <details className="inline-details"><summary>Completed research · {complete.length}</summary><ul className="research-preview">{complete.map(item => {
      const application = researchApplicationLink(item.id);
      return <li key={item.id}><strong>{item.name}</strong><span className="small-note">{item.description}</span>{application && <p className="guide-actions"><a href={application.href}>{application.label}</a></p>}</li>;
    })}</ul></details>}
  </Section>;
}
