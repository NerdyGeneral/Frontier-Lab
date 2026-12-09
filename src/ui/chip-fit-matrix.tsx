'use client';

import { useState } from 'react';
import { CHIP_FIT_RULES } from '../content/industry/chip-fit';
import { chipNativeExperts, chipNativePrecision } from '../content/wave4-hardware';
import type { GameState } from '../contracts/types';
import type { ChipDesign } from '../contracts/wave4-hardware';
import { chipFitDetails, chipFitProfile } from '../modules/compute-pools';
import { hasCapabilityEvaluation, modelExecutionHints } from '../modules/model-runtime';
import { useFitRows } from './fit-rows';
import { WorkspacePager } from './workspace-views';

const MODELS_PER_PAGE = 6;
const DESIGNS_PER_PAGE = 4;
const percent = (bps: number) => (bps / 100).toLocaleString('en-US', { maximumFractionDigits: 2 }) + '%';
const factorNames = { precision: 'Native precision', context: 'Memory per CU for this context window', experts: 'Expert routing' };

export function chipFitExplanation(details: Pick<ReturnType<typeof chipFitDetails>, 'weakest'>) {
  return details.weakest ? factorNames[details.weakest] + ' is the weakest factor' : 'All fit factors match';
}

export function ChipFitMatrix({ game, designs }: { game: GameState; designs: readonly ChipDesign[] }) {
  const [modelPage, setModelPage] = useState(0), [designPage, setDesignPage] = useState(0);
  // On a desktop screen the table holds the models that fit; the heading, column names, pager and note take the rest.
  const [sectionRef, perPage] = useFitRows<HTMLElement>({ rowPx: 33, reservePx: 210, fallback: MODELS_PER_PAGE, min: MODELS_PER_PAGE, max: 16 });
  const models = Object.values(game.slices.models.versions)
    .filter(model => model.companyId === game.playerCompanyId && hasCapabilityEvaluation(game, model.id))
    .sort((a, b) => (b.createdWeek ?? 0) - (a.createdWeek ?? 0) || a.id.localeCompare(b.id));
  const row = Math.min(modelPage, Math.max(0, Math.ceil(models.length / perPage) - 1));
  const column = Math.min(designPage, Math.max(0, Math.ceil(designs.length / DESIGNS_PER_PAGE) - 1));
  const shown = designs.slice(column * DESIGNS_PER_PAGE, (column + 1) * DESIGNS_PER_PAGE).map(design => ({ design, profile: chipFitProfile(design) }));
  return <section className="chip-fit-matrix" aria-label="Chip and model fit" ref={sectionRef}>
    <h3>Chip and model fit</h3>
    {shown.length > 0 && models.length > 0 ? <>
      <div className="table-scroll"><table className="compact-table">
        <caption>Fit for evaluated models on saved chip designs</caption>
        <thead><tr><th scope="col">Exact model version</th>{shown.map(({ design }) => <th key={design.id} scope="col">{design.name}<span className="table-subline">{chipNativePrecision(design.spec).toUpperCase()} · {chipNativeExperts(design.spec)} experts</span></th>)}</tr></thead>
        <tbody>{models.slice(row * perPage, (row + 1) * perPage).map(model => {
          const hints = modelExecutionHints(model);
          return <tr key={model.id}><th scope="row">{model.name}</th>{shown.map(({ design, profile }) => {
            const details = chipFitDetails(profile, hints);
            const refused = details.fitBps < CHIP_FIT_RULES.minimumFitBps;
            const note = chipFitExplanation(details);
            return <td key={design.id} data-chip-fit={refused ? 'refused' : details.fitBps < CHIP_FIT_RULES.warningFitBps ? 'reduced' : 'full'} title={note}>
              <span tabIndex={0} aria-label={percent(details.fitBps) + (refused ? ' · Refused · ' : ' · ') + note}>{percent(details.fitBps)}{refused && ' · Refused'}</span>
            </td>;
          })}</tr>;
        })}</tbody>
      </table></div>
      <div className="chip-fit-pages"><WorkspacePager label="Evaluated models" page={row} count={models.length} size={perPage} onChange={setModelPage} />
        <WorkspacePager label="Saved chip designs" page={column} count={designs.length} size={DESIGNS_PER_PAGE} onChange={setDesignPage} /></div>
      <p className="small-note">Precision, context memory, and expert routing determine fit. Placement also checks the workload, model architecture, and available compute.</p>
    </> : <p className="small-note">Save a custom chip design and evaluate a model to compare their fit.</p>}
  </section>;
}
