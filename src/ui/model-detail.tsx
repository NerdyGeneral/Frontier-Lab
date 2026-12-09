'use client';

import { useState } from 'react';
import type { ReactNode } from 'react';
import { CONTENT } from '../content/catalog';
import { ADVANCED_EVALUATION_SUITE } from '../content/advanced-skills';
import { VARIANT_RULES } from '../content/wave4-research';
import { WORKLOAD_EVALUATION_SUITE } from '../content/workload-evaluation';
import { MAX_MODEL_DISPLAY_NAME_LENGTH } from '../contracts/model-library';
import type { SlotId } from '../contracts/fleet';
import type { CommandPayload, EvaluationSuiteId, GameState, ModelVersion } from '../contracts/types';
import { SCORE_SCALE } from '../contracts/types';
import { formatUnits } from '../core/math';
import { getStandardEvaluation } from '../core/standard-evaluation';
import { trainingBaseUnavailableReason } from '../core/studio-tasks';
import { modelAdapterReceipt } from '../modules/adapter-bank';
import { unprovenModelExperiments } from '../modules/experimental-models';
import { effectiveGovernance, governanceCorruptionBps, isGovernanceProtected } from '../modules/governance-profile';
import { getModelArchiveStatus } from '../modules/model-housekeeping';
import { MODEL_PIN_LIMIT } from '../contracts/model-housekeeping';
import { getModelScorecard } from '../modules/model-scorecard';
import { hasResearch } from '../modules/research';
import { getModelCharacterView } from '../modules/studio-character-test';
import { studioModelExperimentForOutput } from '../modules/studio-model-experiments';
import { manualModelOffline } from '../modules/world-model-availability';
import { AdvancedSkillsPanel } from './advanced-skills-panel';
import { ActionControl, Metric, Metrics } from './components';
import { DeploymentVariantsPart } from './deployment-variants-panel';
import { ModelWorkDetail } from './model-assignments';
import { DESIGN_SKILL_NAMES } from './model-design-insights';
import { ModelVersionHistoryChart } from './model-development-charts';
import { ModelProfile } from './model-profile';
import { BehaviourCounts, ModelReports, ModelScorecardTable, MoreTests, ReleaseGates, StandardEvaluationBlock, moreTestsFor, suiteName } from './model-scorecard-view';
import { ModelIntegrityControl, ModelPowerControl, ModelServingCostDetails } from './model-serving-controls';
import { MODELS_TARGET_ANCHOR, type ModelsTarget } from './models-screen-model';
import type { PanelProps } from './panels';
import { ModelPolicyDetails } from './policy-details';
import { ReplayReceiptDetails } from './replay-training-controls';
import { ModelTechnologyEvidence } from './research-era-view';
import { CharacterScores } from './studio-character-views';
import { StudioExperimentsPanel } from './studio-experiments-panel';
import { useContinueTraining, useStudioEntryTask } from './studio-interaction-context';
import { StudioModelOperations } from './studio-model-operations';
import { TrainingCurriculumDetails } from './training-curriculum-controls';
import { TrainingRecordSummary } from './training-insight-views';
import { WorkloadEvaluationWorkspace } from './workload-evaluation-panel';

const score = (value: number) => String(value / SCORE_SCALE);

/** One expandable row of the selected model. It opens when a link asks for it (`request` changes). */
function Part({ id, title, hint, defaultOpen = false, request, children }: { id: string; title: string; hint?: string; defaultOpen?: boolean; request: number | null; children: () => ReactNode }) {
  const [open, setOpen] = useState(defaultOpen || request !== null);
  const [seen, setSeen] = useState(request);
  if (request !== seen) { setSeen(request); if (request !== null) setOpen(true); }
  return <details id={id} className="models-part-disclosure" open={open} onToggle={event => setOpen(event.currentTarget.open)}>
    <summary title={hint}><span>{title}</span>{hint && <small>{hint}</small>}</summary>
    {open && <div className="models-part-body">{children()}</div>}
  </details>;
}

function GovernanceStatus({ game, modelId }: { game: GameState; modelId: string }) {
  const current = effectiveGovernance(game, modelId);
  const certificates = Object.values(game.slices.world.governance.certificates).filter(item => item.modelId === modelId && item.companyId === game.playerCompanyId && item.status === 'valid');
  return <section className="models-profile-record" aria-label="Governance readiness"><h5>Governance readiness</h5>
    <Metrics><Metric label="Corruption">{score(governanceCorruptionBps(game, modelId))}%</Metric>
      {current && <><Metric label="Effective alignment">{score(current.alignment)}</Metric><Metric label="Effective robustness">{score(current.robustness)}</Metric>
        <Metric label="Integrity protection">{isGovernanceProtected(game, modelId) ? 'Protected' : 'Unprotected'}</Metric></>}
      <Metric label="Valid certificates">{certificates.length}</Metric></Metrics>
    {current ? <a href="#world-governments">Review jurisdiction requirements</a> : <a href={'#models/audit/' + encodeURIComponent(modelId)}>Choose a Character audit for this version</a>}
  </section>;
}

const KEPT_BECAUSE = {
  pinned: 'Pinned: automatic archiving leaves it alone.',
  'in-use': 'Kept: it is live, assigned, the parent of a model in use, or named by scheduled work.',
  'setting-off': 'Automatic archiving is off, so it stays until you archive it.',
  'not-eligible': 'Kept: it is not a superseded checkpoint and has not gone untested for long.',
} as const;
const ARCHIVE_REASON = { 'superseded-checkpoint': 'it is a checkpoint its training run has superseded', untested: 'it has gone untested for 26 weeks or more' } as const;

/** Pin, archive or restore, and rename; with the reason automatic archiving keeps or would archive it. */
function KeepOrArchive({ game, canAct, onQueue, model }: Pick<PanelProps, 'game' | 'canAct' | 'onQueue'> & { model: ModelVersion }) {
  const status = getModelArchiveStatus(game, model.id)!;
  const [draftName, setDraftName] = useState<string>();
  const name = draftName ?? model.name;
  const rename: CommandPayload | null = name.trim() && model.name !== name.trim() ? { kind: 'rename_model', modelId: model.id, name: name.trim() } : null;
  const line = status.archived ? (status.autoArchived ? 'Archived automatically. Restore it to train, test or deploy it again.' : 'Archived. Restore it to train, test or deploy it again.')
    : status.wouldArchive ? `Automatic archiving will archive it next week: ${status.reason ? ARCHIVE_REASON[status.reason] : 'it is unused'}. Pin it to keep it.`
      : status.keptBecause ? KEPT_BECAUSE[status.keptBecause] + (status.keptBecause === 'setting-off' && status.reason ? ` If it were on, this version would be archived: ${ARCHIVE_REASON[status.reason]}.` : '') : '';
  return <div className="models-keep">
    <p className="small-note" role="status">{line}</p>
    <div className="models-keep-actions">
      <ActionControl game={game} payload={{ kind: 'set_model_pinned', modelId: model.id, pinned: !status.pinned }} label={status.pinned ? 'Unpin' : 'Pin'} canAct={canAct} onQueue={onQueue} compact />
      <ActionControl game={game} payload={{ kind: 'set_model_archived', modelId: model.id, archived: !status.archived }} label={status.archived ? 'Restore' : 'Archive'} canAct={canAct} onQueue={onQueue} taskAction="manage-model-library" compact />
    </div>
    <p className="small-note">Pinned models are never archived automatically. A lab can pin up to {MODEL_PIN_LIMIT}.</p>
    <label className="line-control">Model name<input type="text" value={name} maxLength={MAX_MODEL_DISPLAY_NAME_LENGTH} onChange={event => setDraftName(event.target.value)} disabled={!canAct} /></label>
    <ActionControl game={game} payload={rename} label="Rename model" canAct={canAct} onQueue={onQueue} emptyReason="Enter a different name." compact />
  </div>;
}

/** Profile and design: advanced skills, saved design and system, behaviour, policy, character and governance. */
export function ModelProfilePart({ game, model }: { game: GameState; model: ModelVersion }) {
  const reports = Object.values(game.slices.models.reports).filter(report => report.companyId === game.playerCompanyId && report.modelId === model.id);
  const advancedReport = reports.find(item => item.suiteId === ADVANCED_EVALUATION_SUITE.id);
  const run = model.trainingRunId ? game.slices.models.trainingRuns[model.trainingRunId] : undefined;
  const baseline = run?.plan?.kind !== 'foundation' && model.parentModelId ? game.slices.models.versions[model.parentModelId] : undefined;
  const adapter = modelAdapterReceipt(game, model.id);
  const character = getModelCharacterView(game, model.id);
  const prototype = unprovenModelExperiments(game, model.id).length > 0;
  return <div className="models-profile">
    <ModelTechnologyEvidence game={game} modelId={model.id} />
    <AdvancedSkillsPanel model={model} report={advancedReport} baseline={baseline} />
    {model.modelDesign && <ModelProfile model={model} view="design" />}
    {model.modelDesign?.spec.system && <ModelProfile model={model} view="system" />}
    <section className="models-profile-record" aria-label="Behavior and version details"><h5>Behaviour and version</h5>
      <Metrics><Metric label="Status">{model.status}</Metric><Metric label="Resident memory">{formatUnits(model.residentMU)} MU</Metric>
        {model.runtimeVariant && <Metric label="Serving work versus original">{score(model.runtimeVariant.servingWorkBps)}%</Metric>}
        {model.behavior && <><Metric label="Confident-error tendency">{score(model.behavior.confidentErrorBps)}%</Metric><Metric label="False-refusal tendency">{score(model.behavior.falseRefusalBps)}%</Metric></>}
        {model.createdWeek !== undefined && <Metric label="Created">Week {model.createdWeek}</Metric>}</Metrics>
      <p className="small-note">{model.source}</p>
      {model.runtimeVariant && <p className="small-note">{VARIANT_RULES[model.runtimeVariant.kind].name} from {game.slices.models.versions[model.runtimeVariant.sourceModelId]?.name ?? 'its original model'}. This version has its own skill tradeoffs. Test it before release.</p>}
      {adapter && <p className="small-note">Adapter on the frozen base {game.slices.models.versions[adapter.baseModelId]?.name}. Base weights: {formatUnits(adapter.baseResidentMU)} MU; specialization: {formatUnits(adapter.adapterMemoryMU)} MU. Test each model separately. Compatible public products can share the base model only on the same GPU pool.</p>}
      {model.planner && <p className="small-note">Trained planner: {score(10000 - model.planner.currentRepeatBps)}% lower avoidable-repeat chance in bounded workflows.</p>}
    </section>
    {model.policy && <ModelPolicyDetails game={game} model={model} />}
    {character && <><CharacterScores heading="Character profile" forecast={character.forecast} rangeBps={character.rangeBps} measured={character.measured} prototype={prototype} />
      {character.quirk && <section className="models-profile-record" aria-label="Discovered model quirk"><h5>{character.quirk.name}</h5>
        <p className="small-note">Discovered in Week {character.quirk.revealedWeek}. {character.quirk.effect}{character.quirk.skill && ` The affected skill is ${DESIGN_SKILL_NAMES[character.quirk.skill].toLowerCase()}.`}</p></section>}</>}
    {game.slices.world.unlockedWeek !== null && <GovernanceStatus game={game} modelId={model.id} />}
  </div>;
}

/** Serving controls for exactly this version: cost, power and integrity repair. */
export function ModelServingPart({ game, canAct, onQueue, model }: Pick<PanelProps, 'game' | 'canAct' | 'onQueue'> & { model: ModelVersion }) {
  return <div className="models-serving-layout">
    <ModelServingCostDetails game={game} modelId={model.id} />
    <section className="models-profile-record" aria-label="Serving controls"><Metrics><Metric label="Manual setting">{manualModelOffline(game, model.id) ? 'Offline' : 'Online'}</Metric></Metrics>
      <ModelPowerControl game={game} modelId={model.id} canAct={canAct} onQueue={onQueue} />
      <ModelIntegrityControl game={game} modelId={model.id} canAct={canAct} onQueue={onQueue} />
      {game.slices.world.unlockedWeek !== null && <a href={'#world-containment/model/' + encodeURIComponent(model.id)}>Inspect exposure and assignments</a>}</section>
  </div>;
}

function History({ game, model }: { game: GameState; model: ModelVersion }) {
  const run = model.trainingRunId ? game.slices.models.trainingRuns[model.trainingRunId] : undefined;
  const finished = run?.status === 'complete' && run.outputModelId === model.id;
  const replay = run?.plan?.replay, curriculum = run?.plan?.curriculum;
  return <ModelVersionHistoryChart game={game} model={model} trainingRecord={finished || replay || curriculum ? <>
    {finished && <TrainingRecordSummary game={game} model={model} />}
    {replay && <ReplayReceiptDetails replay={replay} title="Skill replay details" embedded />}
    {curriculum && <TrainingCurriculumDetails curriculum={curriculum} title="Training plan details" embedded />}
  </> : undefined} />;
}

function ContinueTraining({ game, model }: { game: GameState; model: ModelVersion }) {
  const continueTraining = useContinueTraining();
  if (!continueTraining) return null;
  const unavailable = trainingBaseUnavailableReason(game, model.id);
  const adapter = modelAdapterReceipt(game, model.id);
  const sourceId = model.runtimeVariant?.sourceModelId ?? adapter?.baseModelId;
  const source = unavailable && sourceId && !trainingBaseUnavailableReason(game, sourceId) ? game.slices.models.versions[sourceId] : undefined;
  return <div className="model-continue-training">{unavailable ? <>
    <p>{unavailable}</p>{source && <button type="button" className="studio-surface-button" onClick={() => continueTraining(source.id)}>Train from {source.name}</button>}
  </> : <>
    <p>{model.id === CONTENT.seedModel.id ? 'Use this starting model to train your first version.' : 'Build another version from ' + model.name + '. You can compare the expected gains before starting.'}</p>
    <button type="button" className="studio-surface-button" onClick={() => continueTraining(model.id)}>{model.id === CONTENT.seedModel.id ? 'Train from Seed 0' : 'Continue training this model'}</button>
  </>}</div>;
}

export interface ModelDetailFocus {
  /** Which place a link asked for, and a number that changes with every request. */
  target: ModelsTarget | null; request: number;
  reportId: string | null; suiteId: EvaluationSuiteId | null;
}

/** What the closed Tests row says: how far the standard evaluation is, and how many other tests are open. */
function testsHint(game: GameState, model: ModelVersion): string {
  const suites = getStandardEvaluation(game, model.id)?.suites ?? [], more = moreTestsFor(game, model.id).length;
  const ready = suites.filter(suite => suite.status === 'ready').length, done = suites.filter(suite => suite.status === 'done').length;
  const standard = !suites.length ? 'No tests are open to this lab yet' : ready ? `${ready} standard ${ready === 1 ? 'test' : 'tests'} ready to run`
    : done === suites.length ? 'Standard evaluation done' : `Standard evaluation: ${done} of ${suites.length} done`;
  return standard + (more ? ` · ${more} more ${more === 1 ? 'test' : 'tests'}` : '');
}

/** What the closed Test reports row says: how many are saved, and the newest one's result. */
function reportsHint(game: GameState, model: ModelVersion): string | undefined {
  const reports = Object.values(game.slices.models.reports).filter(report => report.companyId === model.companyId && report.modelId === model.id)
    .sort((a, b) => b.week - a.week || b.id.localeCompare(a.id));
  if (!reports.length) return undefined;
  const newest = reports[0];
  return `${reports.length} saved · newest: ${suiteName(newest.suiteId)}, Week ${newest.week}, ${newest.passedCases} of ${newest.cases.length} passed`;
}

/** Everything about one model in one tab: how good it is and what changed stays open; its tests, reports,
 * where it works, its variants, profile and history are rows that open in place or when a link asks. */
export function ModelDetail(props: PanelProps & { model: ModelVersion; models: ModelVersion[]; focus: ModelDetailFocus; onSelect: (modelId: string) => void; onOpenSlot: (slotId: SlotId) => void }) {
  const { game, canAct, onQueue, model, models, focus, onSelect, onOpenSlot } = props;
  const scorecard = getModelScorecard(game, model.id, CONTENT);
  const [workloadReports, setWorkloadReports] = useState<Record<string, string>>({});
  const requested = (target: ModelsTarget) => focus.target === target ? focus.request : null;
  // A link to a test, or the "test a model" task, opens Tests so its action is there to press.
  const testing = useStudioEntryTask() === 'evaluate-model';
  const testsRequested = testing || focus.target === 'evaluation' || focus.suiteId !== null ? focus.request : null;
  const workloadOpen = hasResearch(game, game.playerCompanyId, WORKLOAD_EVALUATION_SUITE.requiredResearch ?? 'R1B') || Object.values(game.slices.models.reports).some(report => report.modelId === model.id && report.suiteId === WORKLOAD_EVALUATION_SUITE.id);
  const prototype = unprovenModelExperiments(game, model.id).length > 0;
  const operation = studioModelExperimentForOutput(game, model.id);
  const offline = manualModelOffline(game, model.id);
  if (!scorecard) return null;
  // With no report saved the row holds one line (what to do next), so it starts open.
  const savedReports = reportsHint(game, model);
  return <article className="models-detail" data-selected-model={model.id} aria-labelledby="models-detail-title">
    <header className="models-detail-header">
      <h3 id="models-detail-title">{model.name}</h3>
      <p className="small-note">{model.family} · {model.architecture}{model.createdWeek !== undefined ? ' · Saved Week ' + model.createdWeek : ''}
        {scorecard.parent && <> · Built on <button type="button" className="models-link-button" onClick={() => onSelect(scorecard.parent!.modelId)}>{scorecard.parent.name}</button></>}
        {scorecard.live.length > 0 && ' · Live in ' + scorecard.live.map(item => item.offerName).join(', ')}</p>
      <p className="models-row-tags">{model.archived && <span className="studio-tag">Archived</span>}{offline && <span className="studio-tag">Offline for serving</span>}
        {prototype && <span className="studio-tag">Prototype: prove its experimental methods before customers use it</span>}
        {operation && <span className="studio-tag">{operation.terms.kind === 'merge' ? 'Merged version' : 'Edited version'}</span>}</p>
    </header>
    <section className="models-block" aria-labelledby="models-scorecard-heading">
      <h4 id="models-scorecard-heading">How good it is, and what changed</h4>
      <div className="models-scorecard-layout">
        <ModelScorecardTable scorecard={scorecard} />
        <div className="models-scorecard-side">
          <h5>Behaviour counts</h5><BehaviourCounts scorecard={scorecard} />
          <h5>Release gates</h5><ReleaseGates scorecard={scorecard} />
          <ContinueTraining game={game} model={model} />
        </div>
      </div>
    </section>
    <div className="models-part-list">
      <Part id={MODELS_TARGET_ANCHOR.evaluation} title="Tests" hint={testsHint(game, model)} request={testsRequested}>{() => <>
        <StandardEvaluationBlock game={game} canAct={canAct} onQueue={onQueue} model={model} />
        <MoreTests key={model.id + ':' + focus.request} game={game} canAct={canAct} onQueue={onQueue} model={model} focusSuite={focus.suiteId} />
        {workloadOpen && <Part id="models-workload" title="Workload slices" hint="Measure the model on your own offer's workload" request={focus.suiteId === WORKLOAD_EVALUATION_SUITE.id ? focus.request : null}>
          {() => <WorkloadEvaluationWorkspace {...props} model={model} models={models} reportId={workloadReports[model.id] ?? (focus.suiteId === WORKLOAD_EVALUATION_SUITE.id && focus.reportId ? focus.reportId : undefined)} onChooseReport={id => setWorkloadReports(previous => ({ ...previous, [model.id]: id }))} />}</Part>}
      </>}</Part>
      <Part key={'reports:' + model.id} id={MODELS_TARGET_ANCHOR.reports} title="Test reports" hint={savedReports} defaultOpen={!savedReports} request={requested('reports')}>{() =>
        <ModelReports key={model.id + ':' + (focus.reportId ?? '')} game={game} canAct={canAct} model={model} focusReportId={focus.reportId} />}</Part>
      <Part id={MODELS_TARGET_ANCHOR.keep} title="Keep or archive" hint="Pin, archive, restore, rename" request={requested('keep')}>{() => <KeepOrArchive game={game} canAct={canAct} onQueue={onQueue} model={model} />}</Part>
      <Part id={MODELS_TARGET_ANCHOR['model-work']} title="Where it works" hint="Offers, slots, earnings and history" request={requested('model-work')}>{() => <ModelWorkDetail game={game} canAct={canAct} onQueue={onQueue} model={model} onOpenSlot={onOpenSlot} />}</Part>
      <Part id={MODELS_TARGET_ANCHOR.variants} title="Deployment variants" hint="Compression, memory format, adapter bank" request={requested('variants')}>{() => <DeploymentVariantsPart game={game} canAct={canAct} onQueue={onQueue} model={model} onSelect={onSelect} />}</Part>
      <Part id="models-profile" title="Profile and design" hint="Advanced skills, saved design, behaviour, policy, character" request={null}>{() => <ModelProfilePart game={game} model={model} />}</Part>
      <Part id="models-serving" title="Serving controls" hint="Cost, power and integrity" request={null}>{() => <ModelServingPart game={game} canAct={canAct} onQueue={onQueue} model={model} />}</Part>
      <Part id="models-history" title="Version history" hint="Skills across the version branch and the training record" request={null}>{() => <History game={game} model={model} />}</Part>
      <Part id="models-experimental" title="Experimental work" hint="Studio experiments, merges and edits" request={null}>{() => <>
        {!model.archived && <StudioExperimentsPanel {...props} selectedModelId={model.id} />}
        <StudioModelOperations key={model.id} {...props} model={model} onInspect={onSelect} />
      </>}</Part>
    </div>
  </article>;
}
