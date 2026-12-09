'use client';

import { formatWorkPoints, WORK_POINT_LABELS } from '../modules/workforce-points';
import type { TrainingWorkspace } from '../contracts/wave2-lab';
import { DESIGN_RECIPES, TRAINING_WORKSPACES } from '../content/model-designs';
import { useDeferredValue, useEffect, useId, useMemo, useState } from 'react';
import type { CapabilityDomain, CommandPayload, DataPacket, GameState, ModelVersion, TrainingProfile } from '../contracts/types';
import { SCORE_SCALE } from '../contracts/types';
import { CONTENT } from '../content/catalog';
import { TRAINING_PROFILES, TRAINING_RECIPES } from '../content/wave2-lab';
import { formatMoney, formatUnits } from '../core/index';
import { getTrainingPreview, packetSources } from '../modules/lab-planner';
import type { TrainingOptions, TrainingPreview } from '../modules/lab-planner';
import type { DevelopmentProjectDraft, ManualTrainingDraft, ModelBlueprint } from '../persistence/model-workspace';
import { useModelWorkspace } from './model-workspace-context';
import { recommendedDesignEvaluation } from '../core/model-evaluation-goal';
import { SavedPlansMenu } from './model-blueprint-tools';
import { getResearchView, hasResearch } from '../modules/research';
import { getAppliedResearchView } from '../modules/applied-research';
import { archivedModelReason, modelAvailableForNewWork } from '../modules/model-library';
import { ActionControl, Metric, Metrics, Section } from './components';
import type { PanelProps } from './panels';
import { getGameSectionVisibility, researchApplicationLink } from './guide-links';
import { capacityForecastAvailability } from '../modules/capacity-forecast';
import { trainingBaseUnavailableReason } from '../core/studio-tasks';
import { REPLAY_FOCUS_DOMAINS } from '../content/wave15-replay';
import type { ReplayTrainingChoice } from '../contracts/wave15-replay';
import type { TrainingCurriculumChoice } from '../contracts/wave17-curriculum';
import { ReplayTrainingControls } from './replay-training-controls';
import { TrainingCurriculumControls } from './training-curriculum-controls';
import { TrainingExperimentsPanel } from './training-experiments-panel';
import { TrainingDatasetChoices } from './training-dataset-choices';
import { TrainingWorkQueue } from './training-work-queue';
import { GuidedTrainingForecast } from './guided-training-forecast';
import { TrainingReadinessSummary, type TrainingMemoryDraftOption } from './training-readiness-summary';
import { TrainingCloudMemoryAction } from './training-cloud-memory-action';
import { TrainingMemoryRack } from './training-memory-rack';
import { getTrainingReadiness, type TrainingPlacement } from '../modules/training-readiness';
import { inheritedModelRights } from '../modules/model-runtime';
import { useOpenTrainingDataLibrary, useStudioTaskActions, useStudioTrainingSelection } from './studio-interaction-context';
import { latestTrainingBase, suggestedTrainingPacket, trainingGoal, TRAINING_GOALS } from './training-setup';
import { getTrainingDevelopment } from '../modules/model-development';
import type { ModelDesignSpec } from '../contracts/model-design';
import { CUSTOM_MODEL_RECIPES } from '../contracts/model-design';
import { MODEL_DESIGN_FAMILIES, getModelDesignForBase, getModelDesignForecast } from '../modules/model-design';
import { withCurrentStudioTrainingDesign } from '../modules/studio-architecture';
import { ModelDesigner, ModelDesignForecast, type RecipeSections } from './model-designer';
import { DevelopLayout, DevelopTabs, designResearchSection, type DevelopFocus } from './develop-page';
import { getTrainingTime } from '../modules/training-insights';
import { applyModelDesignResearch, foundationTrainingReference, inheritModelDesignDraft, newFoundationDraft } from './model-design-draft';
import { DevelopmentObjectiveChoice } from './development-workspace';
import type { AdvancedDomain } from '../contracts/advanced-skills';
import { ERA_MODEL_SIZING } from '../content/research-era-rules';

const SCORE_LABELS = { conversation: 'Conversation', documents: 'Documents', coding: 'Coding', tools: 'Tool use' };
const score = (value: number) => String(value / SCORE_SCALE);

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

type DevelopPageTab = 'design' | 'compare' | 'runs';

export function LabPanel({ game, view, canAct, onQueue }: PanelProps) {
  const modelWorkspace = useModelWorkspace();
  const workspaceId = useId();
  const [focus, setFocus] = useState<DevelopFocus | null>(null);
  const [pageTab, setPageTab] = useState<DevelopPageTab>('design');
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
    {customMode && <p className="small-note">Skill retention (replay and curricula) applies to standard recipes. A custom design sets its own shares under Training priorities.</p>}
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
    {designerBase ? <ModelDesigner game={game} baseModelId={designerBase.id} packetIds={packetIds} value={designerValue} onChange={setDesignDraft} canAct={canAct}
      showForecast={false} showModeChoice={false} dataChoices={dataChoices} recipe={recipeSections} extraTemplates={routeCards} onUseDesign={chooseDesign} focus={focus}
      planLead={<DevelopmentObjectiveChoice game={game} canAct={canAct} />} />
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
    {customMode ? base ? <ModelDesignForecast game={game} baseModelId={base.id} packetIds={packetIds} value={modelDesign} showAdmissionReason={false} readiness={readiness} costLead={!shortfall && readinessSummary} />
      : <p className="training-outlook">Choose an available starting model to design its next version.</p>
      : <GuidedTrainingForecast game={game} base={base} recipe={recipe} forecast={forecast} development={development}
        retentionPending={retentionPending} baseRights={baseRights} browseData={browseData}
        readiness={readiness} costLead={!shortfall && readinessSummary} options={forecastChoices} onChangeMethod={() => setFocus(current => ({ section: 'learning', requestId: (current?.requestId ?? 0) - 1 }))} onEvaluate={base && taskActions ? () => taskActions.evaluateModel(base.id) : undefined} />}
    {!readiness && taskActions && <button type="button" className="training-text-action" onClick={taskActions.reviewResources}>Review staff and compute</button>}
  </>;
  const activeRuns = Object.values(game.slices.models.trainingRuns).filter(run => run.companyId === game.playerCompanyId && (run.status === 'running' || run.status === 'paused')).length;
  const pageTabId = (tab: DevelopPageTab) => `${workspaceId}-page-${tab}`, pagePanelId = (tab: DevelopPageTab) => `${workspaceId}-page-panel-${tab}`;
  return <Section title="Develop a model" id="lab-projects" className="training-desktop-workspace develop-page">
    <DevelopTabs label="Develop a model" className="develop-page-tabs" value={pageTab} onChange={setPageTab} tabId={pageTabId} panelId={pagePanelId}
      tabs={[{ id: 'design', label: 'Design' }, { id: 'compare', label: 'Compare plans' }, { id: 'runs', label: activeRuns ? `Training runs · ${activeRuns} active` : 'Training runs' }]}>
      <div className="develop-plan-actions">
        <SavedPlansMenu training={payload?.kind === 'start_training' ? payload : null} suiteId={projectDraft?.suiteId} canAct={canAct} onLoad={blueprint => { loadBlueprint(blueprint); setPageTab('design'); }} />
        {taskActions?.resetModelDesign && <button type="button" className="training-reset-choices" onClick={taskActions.resetModelDesign} disabled={!canAct}>Reset choices</button>}
      </div>
    </DevelopTabs>
    {/* The design stays mounted behind the other tabs, so the draft and its undo steps survive a look at a run. */}
    <div className="develop-page-panel" role="tabpanel" id={pagePanelId('design')} aria-labelledby={pageTabId('design')} hidden={pageTab !== 'design'}>
      <DevelopLayout form={form} summary={summary} stale={forecastStale} summaryLabel="Training forecast and requirements"
        bar={<DevelopHeadline game={game} forecast={forecast} base={foundationMode ? undefined : base} weeklyCapCUw={weeklyCapCUw}
          skillsReady={customMode || (!!development?.forecastUsable && !retentionPending)} />} />
    </div>
    <div className="develop-page-panel develop-compare-plans" role="tabpanel" id={pagePanelId('compare')} aria-labelledby={pageTabId('compare')} hidden={pageTab !== 'compare'}>
      <p className="small-note">Keep the plan you are designing, change it, and set the versions side by side. Use one to load it back into the design.</p>
      <div className="studio-training-experiments"><TrainingExperimentsPanel game={game} choices={choices} canAct={canAct} onUse={experiment => { applyExperiment(experiment); setPageTab('design'); }} /></div>
    </div>
    <div className="develop-page-panel develop-runs" role="tabpanel" id={pagePanelId('runs')} aria-labelledby={pageTabId('runs')} hidden={pageTab !== 'runs'}>
      {pageTab === 'runs' && <div className="studio-training-records"><TrainingWorkQueue game={game} view={view} canAct={canAct} onQueue={onQueue} /></div>}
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
    <p className="guide-actions"><a href="#research-programs">Open the architecture program</a><span className="small-note">Invest in model architecture, level by level.</span></p>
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
