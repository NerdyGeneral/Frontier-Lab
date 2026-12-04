'use client';

import { useId } from 'react';
import { CONTENT } from '../content/catalog';
import { OVER_TRAINING, RETRIEVAL_NATIVE, TRANSFER_RULES } from '../content/training-studio-experimental-design';
import type { ModelDesignSpec } from '../contracts/model-design';
import type { GameState } from '../contracts/types';
import { formatUnits } from '../core/math';
import { hasResearch } from '../modules/research';
import { studioExperimentStatus } from '../modules/experimental-models';
import { archivedModelReason, modelAvailableForNewWork } from '../modules/model-library';
import { studioTransferRejection } from '../modules/studio-experimental-design';
import { topWeightedSkill } from '../modules/studio-curriculum';
import { formatWorkPoints } from '../modules/workforce-points';
import { DESIGN_SKILL_NAMES, humanizeDesignRequirement } from './model-design-insights';

const researchName = (id: string) => CONTENT.research.find(item => item.id === id)?.name ?? id;

export function ExperimentalArchitectureChoices({ game, value, advanced, onChange }: {
  game: GameState; value: ModelDesignSpec; advanced: boolean; onChange: (next: ModelDesignSpec) => void;
}) {
  const id = useId(), owner = game.playerCompanyId;
  const retrieval = studioExperimentStatus(game, owner, RETRIEVAL_NATIVE.researchId);
  const recurrent = value.architecture.backbone === 'recurrent';
  const transfer = (transferFromModelId: string | null) => ({ ...value, architecture: { ...value.architecture, transferFromModelId } });
  const choices = advanced ? Object.values(game.slices.models.versions).filter(model => model.companyId === owner
    && (model.id === value.architecture.transferFromModelId || modelAvailableForNewWork(game, owner, model.id))).map(model => ({
    id: model.id, name: model.name, reason: archivedModelReason(game, owner, model.id) ?? studioTransferRejection(game, owner, transfer(model.id), CONTENT)?.message,
  })) : [];
  const selected = choices.find(model => model.id === value.architecture.transferFromModelId);
  const transferResearch = hasResearch(game, owner, TRANSFER_RULES.researchId);
  return <section className="studio-experimental-design" aria-label="Experimental architecture options">
    <label className="checkbox-control"><input type="checkbox" checked={value.architecture.retrievalNative} aria-describedby={`${id}-retrieval-help`}
      disabled={recurrent && !value.architecture.retrievalNative} onChange={event => onChange({ ...value, architecture: { ...value.architecture, retrievalNative: event.target.checked } })} />
      <span>Retrieval-native design {retrieval === 'proven' ? <span className="studio-tag">Proven</span> : retrieval !== 'locked' ? <span className="studio-tag">Prototype</span> : null}</span></label>
    <p id={`${id}-retrieval-help`} className="model-design-help">{recurrent ? 'Choose a different backbone to use a retrieval store. Recurrent designs cannot use it.'
      : retrieval === 'locked' ? `Complete ${researchName(RETRIEVAL_NATIVE.researchId)} to use this option.`
        : retrieval === 'proven' ? 'This method is proven for paid service.' : 'Prove this design in a trial before customers use it.'}
      {' '}Save compute and memory at the cost of weaker reasoning and coding. Each deployment needs a {formatUnits(RETRIEVAL_NATIVE.storeMemoryMU)} MU store and {formatWorkPoints(RETRIEVAL_NATIVE.upkeepStaff)} Data points of upkeep each week.</p>
    {advanced && <>
      <label className="model-design-detail-choice" htmlFor={`${id}-transfer`}>Transfer from a model<select id={`${id}-transfer`} value={value.architecture.transferFromModelId ?? ''}
        aria-describedby={`${id}-transfer-help`} onChange={event => onChange(transfer(event.target.value || null))}>
        <option value="">Start without transfer</option>
        {value.architecture.transferFromModelId && !selected && <option value={value.architecture.transferFromModelId} disabled>Unavailable model</option>}
        {choices.map(model => <option key={model.id} value={model.id} disabled={!transferResearch || !!model.reason}>{model.name}{model.reason ? ` · ${humanizeDesignRequirement(model.reason)}` : ''}</option>)}
      </select></label>
      <p id={`${id}-transfer-help`} className="model-design-help">{!transferResearch ? `Complete ${researchName(TRANSFER_RULES.researchId)} to use transfer. ` : selected?.reason ? humanizeDesignRequirement(selected.reason) + ' ' : ''}
        Start from some of a model’s skills when changing backbone. The source needs weight-transfer rights. Conversion adds {TRANSFER_RULES.workBps / 100 - 100}% work and {TRANSFER_RULES.feeBps / 100 - 100}% to the setup fee, and carries over its quirk and part of its charter.</p>
    </>}
  </section>;
}

export function OverTrainingChoice({ game, value, onChange }: { game: GameState; value: ModelDesignSpec; onChange: (next: ModelDesignSpec) => void }) {
  const id = useId(), researched = hasResearch(game, game.playerCompanyId, OVER_TRAINING.researchId);
  const { extraWorkBps, jumpChanceBps, jumpBps } = OVER_TRAINING;
  return <section className="studio-experimental-design" aria-label="Over-training option">
    <label className="checkbox-control"><input type="checkbox" checked={value.run.overTraining} aria-describedby={`${id}-help`}
      onChange={event => onChange({ ...value, run: { ...value.run, overTraining: event.target.checked } })} /><span>Over-training gamble</span></label>
    <p id={`${id}-help`} className="model-design-help">{!researched && `Complete ${researchName(OVER_TRAINING.researchId)} to use this option. `}
      Spend {extraWorkBps / 100}% more compute. There is a {jumpChanceBps / 100}% chance of up to {jumpBps / 100} extra points in {DESIGN_SKILL_NAMES[topWeightedSkill(value.dataMix)].toLowerCase()} and a {100 - jumpChanceBps / 100}% chance of no jump.</p>
  </section>;
}
