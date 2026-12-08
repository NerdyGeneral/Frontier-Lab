'use client';

import { useEffect, useMemo, useState } from 'react';
import { CONTENT } from '../content/catalog';
import type { SlotId } from '../contracts/fleet';
import type { EvaluationSuiteId } from '../contracts/types';
import { WORKLOAD_EVALUATION_SUITE } from '../content/workload-evaluation';
import { getModelScorecard, getModelTable, type ModelTableRow } from '../modules/model-scorecard';
import { getModelServingCost } from '../modules/model-serving-costs';
import { CertificationExams } from './certification-exams';
import { AllAssignments } from './model-assignments';
import { ModelDetail, type ModelDetailFocus } from './model-detail';
import { ModelsHousekeeping } from './models-housekeeping';
import {
  DEFAULT_MODEL_SORT, MODELS_PARTS, MODELS_TARGET_ANCHOR, MODEL_TABLE_COLUMNS, modelsRequestTarget, nextSort, slotComparisonIds, sortModelRows, toggleCompared,
  type ModelTableSort, type ModelsTarget,
} from './models-screen-model';
import { ModelComparisonView, ModelTable, ModelTableFilterBar, type ModelTableFilters } from './models-table';
import type { StudioSectionScreenProps } from './studio-section-screens';
import { useStudioEntryTask, useStudioFleetSelection, useStudioModelSelection, useStudioResearchApplicationSelection } from './studio-interaction-context';
import { latestTrainingBase } from './training-setup';
import { TrainingDataComparison } from './synthetic-data-panel';

const DEFAULT_FILTERS: ModelTableFilters = { checkpoints: false, archived: false, workingOnly: false, query: '' };

/** Projects → Models: every model in one table, the selected model's scorecard and tests in place,
 * where models work, certification exams and automatic housekeeping, on one scrolling page. */
export function ModelsScreen(props: StudioSectionScreenProps) {
  const { game, canAct, onQueue, requestedPanel, intent, requestId } = props;
  const owner = game.playerCompanyId;
  const entryTask = useStudioEntryTask();
  const modelSelection = useStudioModelSelection();
  const fleetSelection = useStudioFleetSelection();
  const application = useStudioResearchApplicationSelection();

  const versions = useMemo(() => Object.values(game.slices.models.versions).filter(model => model.companyId === owner)
    .sort((a, b) => (b.createdWeek ?? 0) - (a.createdWeek ?? 0) || a.id.localeCompare(b.id)), [game, owner]);
  const [filters, setFilters] = useState<ModelTableFilters>(DEFAULT_FILTERS);
  const [sort, setSort] = useState<ModelTableSort>(DEFAULT_MODEL_SORT);
  const [chosenId, setChosenId] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [compared, setCompared] = useState<string[]>([]);
  const [compareSlot, setCompareSlot] = useState<SlotId | null>(null);
  const [openSlot, setOpenSlot] = useState<SlotId | null>(null);
  const [focus, setFocus] = useState<ModelDetailFocus>(() => ({ target: modelsRequestTarget(requestedPanel, intent, entryTask), request: 0, reportId: null, suiteId: null }));
  const [seen, setSeen] = useState({ requestId, model: null as number | null, fleet: null as number | null, application: null as number | null, task: entryTask });

  // One-shot navigation: each request, selection or entry task moves the page once.
  const go = (target: ModelsTarget | null, extra: Partial<Pick<ModelDetailFocus, 'reportId' | 'suiteId'>> = {}) =>
    setFocus(current => ({ target, request: current.request + 1, reportId: extra.reportId ?? null, suiteId: extra.suiteId ?? null }));
  const reveal = (modelId: string) => {
    const model = game.slices.models.versions[modelId];
    if (!model) return;
    const run = model.trainingRunId ? game.slices.models.trainingRuns[model.trainingRunId] : undefined;
    setFilters(current => ({ ...current, workingOnly: false, query: '', archived: current.archived || !!model.archived, checkpoints: current.checkpoints || (!!run && run.outputModelId !== model.id) }));
  };
  const choose = (modelId: string) => { setChosenId(modelId); setProblem(null); reveal(modelId); };
  if (requestId !== seen.requestId || entryTask !== seen.task) {
    setSeen(current => ({ ...current, requestId, task: entryTask }));
    go(modelsRequestTarget(requestedPanel, intent, entryTask));
  }
  if (modelSelection && modelSelection.intentId !== seen.model) {
    setSeen(current => ({ ...current, model: modelSelection.intentId }));
    if (modelSelection.modelId && game.slices.models.versions[modelSelection.modelId]?.companyId === owner) choose(modelSelection.modelId);
    else { setChosenId(null); setProblem(modelSelection.unavailableReason ?? 'This model is unavailable. Choose another in the table.'); }
    const linked = modelSelection.reportId ? game.slices.models.reports[modelSelection.reportId] : undefined;
    const report = linked && linked.modelId === modelSelection.modelId && linked.companyId === owner ? linked : undefined;
    if (modelSelection.reportId && !report && modelSelection.modelId && game.slices.models.versions[modelSelection.modelId]?.companyId === owner)
      setProblem('This model’s report is unavailable. Its saved reports are listed under Tests.');
    // A plain model link keeps the part its panel or task asked for (variants, keep or archive, ...).
    go(modelSelection.reportId ? 'reports' : modelSelection.suiteId ? 'evaluation' : modelsRequestTarget(requestedPanel, intent, entryTask) ?? 'model',
      { reportId: report?.id ?? null, suiteId: report?.suiteId ?? modelSelection.suiteId ?? null });
  }
  if (fleetSelection && fleetSelection.intentId !== seen.fleet) {
    setSeen(current => ({ ...current, fleet: fleetSelection.intentId }));
    if (fleetSelection.unavailableReason) setProblem(fleetSelection.unavailableReason);
    if (fleetSelection.kind === 'slot') {
      setOpenSlot(fleetSelection.slotId);
      const assigned = Object.values(game.slices.fleet.assignments).find(item => item.companyId === owner && item.slotId === fleetSelection.slotId);
      if (assigned && game.slices.models.versions[assigned.modelId]) choose(assigned.modelId);
      go('work');
    } else if (fleetSelection.kind === 'fleet-model') {
      if (game.slices.models.versions[fleetSelection.modelId]?.companyId === owner) choose(fleetSelection.modelId);
      go('model-work');
    } else if (fleetSelection.kind === 'slot-comparison') {
      const ids = slotComparisonIds(game, fleetSelection.slotId);
      setCompared(ids); setCompareSlot(fleetSelection.slotId); ids.forEach(reveal);
      go('compare');
    }
  }
  if (application?.researchId === 'R1B' && application.intentId !== seen.application) {
    setSeen(current => ({ ...current, application: application.intentId }));
    if (application.modelId && game.slices.models.versions[application.modelId]) choose(application.modelId);
    go('evaluation', { suiteId: WORKLOAD_EVALUATION_SUITE.id as EvaluationSuiteId });
  }

  useEffect(() => {
    if (!focus.target || typeof document === 'undefined') return;
    const target = focus.target;
    // After the shell has moved focus into the screen, so its own scroll does not cancel this one.
    const frame = window.requestAnimationFrame(() => {
      const exact = target === 'reports' && focus.reportId ? document.getElementById('models-report-' + focus.reportId) : null;
      const slot = target === 'work' && openSlot ? document.querySelector('[data-slot="' + openSlot + '"]') : null;
      (exact ?? slot ?? document.getElementById(MODELS_TARGET_ANCHOR[target]))?.scrollIntoView?.({ block: 'start', behavior: 'auto' });
    });
    return () => window.cancelAnimationFrame(frame);
  }, [focus, openSlot]);

  const allRows = useMemo(() => getModelTable(game, CONTENT, { includeCheckpoints: true, includeArchived: true }), [game]);
  const counts = useMemo(() => ({ checkpoints: allRows.filter(row => row.checkpoint).length, archived: allRows.filter(row => row.archived).length }), [allRows]);
  const working = useMemo(() => new Set(getModelTable(game, CONTENT, { includeCheckpoints: true, includeArchived: true, workingOnly: true }).map(row => row.modelId)), [game]);
  const serving = (modelId: string) => getModelServingCost(game, modelId)?.physicalCUw ?? null;
  const rows = useMemo(() => {
    const query = filters.query.trim().toLocaleLowerCase('en-US');
    const visible = allRows.filter(row => (filters.checkpoints || !row.checkpoint) && (filters.archived || !row.archived) && (!filters.workingOnly || working.has(row.modelId))
      && (!query || row.name.toLocaleLowerCase('en-US').includes(query)));
    return sortModelRows<ModelTableRow>(visible, sort, (row, key) => key === 'serving-last-week' ? getModelServingCost(game, row.modelId)?.physicalCUw ?? null
      : key === 'live' ? [...row.live.map(item => item.offerName), ...row.slots.map(item => item.slotId)].join(', ') : null);
  }, [allRows, filters, sort, working, game]);

  const active = versions.filter(model => !model.archived);
  const fallback = problem ? undefined : latestTrainingBase(game, active);
  const selected = (chosenId ? versions.find(model => model.id === chosenId) : undefined) ?? (chosenId ? undefined : fallback);
  const onSort = (key: string) => { const column = MODEL_TABLE_COLUMNS.find(item => item.key === key); if (column) setSort(current => nextSort(current, column)); };
  const select = (modelId: string) => { choose(modelId); go('model'); };
  const scorecard = selected ? getModelScorecard(game, selected.id, CONTENT) : null;

  return <section className="models-screen" aria-labelledby="models-title" data-models-target={focus.target ?? undefined}>
    <header className="sites-screen-heading models-screen-heading">
      <div><h2 id="models-title">Models</h2><p>Every version you have made in one table. Pick one to see how good it is and what changed against its parent, test it, and put it to work.</p></div>
      <nav className="silicon-jump" aria-label="Models parts">{MODELS_PARTS.map(part =>
        <a key={part.id} href={'#' + part.anchor} aria-current={focus.target === part.id ? 'location' : undefined}
          onClick={event => { event.preventDefault(); go(part.id); }}>{part.label}</a>)}</nav>
    </header>

    <section className="sites-section models-part" id={MODELS_TARGET_ANCHOR.housekeeping} aria-labelledby="models-housekeeping-heading">
      <h3 id="models-housekeeping-heading" className="visually-hidden">Housekeeping</h3>
      <ModelsHousekeeping game={game} canAct={canAct} onQueue={onQueue} />
    </section>

    <section className="sites-section models-part" id={MODELS_TARGET_ANCHOR.table} aria-labelledby="models-table-heading">
      <h3 id="models-table-heading">All models <small>{rows.length} shown</small></h3>
      <ModelTableFilterBar filters={filters} counts={counts} onChange={setFilters} />
      {rows.length ? <ModelTable rows={rows} sort={sort} onSort={onSort} selectedId={selected?.id ?? null} onSelect={select}
        compared={compared} onToggleCompared={id => { setCompared(current => toggleCompared(current, id)); setCompareSlot(null); }} servingLastWeek={serving} />
        : <p className="small-note">No models match. Show checkpoints or archived versions, or clear the search.</p>}
      <p className="small-note">Tick two to four models to compare them. Grey numbers are forecasts no test has confirmed yet.</p>
      <section className="models-compare" id={MODELS_TARGET_ANCHOR.compare} aria-labelledby="models-compare-heading">
        <h4 id="models-compare-heading">Compare{compared.length ? ` · ${compared.length} ticked` : ''}</h4>
        {compared.length >= 2 ? <ModelComparisonView game={game} canAct={canAct} onQueue={onQueue} modelIds={compared} slotId={compareSlot}
          onClear={() => { setCompared([]); setCompareSlot(null); }} onSelect={select} />
          : <p className="small-note">{compared.length === 1 ? 'Tick at least one more model.' : 'Tick two to four models in the table to see them side by side, with differences highlighted.'}</p>}
        <details id="models-training-data" key={'training-' + (focus.target === 'training-data' ? focus.request : 0)} className="models-disclosure" open={focus.target === 'training-data' || undefined}><summary>Compare training data</summary><TrainingDataComparison game={game} /></details>
      </section>
    </section>

    <section className="sites-section models-part" id={MODELS_TARGET_ANCHOR.model} aria-label="Selected model">
      {problem && <p className="bottleneck" role="status">{problem}</p>}
      {selected && scorecard ? <ModelDetail {...props} model={selected} models={versions} focus={focus} onSelect={select}
        onOpenSlot={slotId => { setOpenSlot(slotId); go('work'); }} />
        : <p className="small-note">{versions.length ? 'Choose a model in the table to see its scorecard.' : 'Your lab has no models yet.'}</p>}
    </section>

    <section className="sites-section models-part" id={MODELS_TARGET_ANCHOR.work} aria-labelledby="models-work-heading">
      <h3 id="models-work-heading">Where models work</h3>
      <AllAssignments game={game} canAct={canAct} onQueue={onQueue} openSlot={openSlot} onOpenSlot={setOpenSlot} selectedModelId={selected?.id ?? null}
        onSelectModel={select} primarySlot={entryTask === 'fill-slot' || entryTask === 'sandbox-run'} />
    </section>

    <section className="sites-section models-part" id={MODELS_TARGET_ANCHOR.exams} aria-labelledby="models-exams-heading">
      <h3 id="models-exams-heading">Certification exams{selected ? <small> for {selected.name}</small> : null}</h3>
      <CertificationExams game={game} canAct={canAct} onQueue={onQueue} model={selected ?? null} />
    </section>
  </section>;
}
