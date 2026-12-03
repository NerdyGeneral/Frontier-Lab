'use client';

import { useId, useState } from 'react';
import { Minus, Plus } from 'lucide-react';
import { CONTENT } from '../content/catalog';
import { CHARTER_RULES, CHARTER_TEMPLATES, PRINCIPLES, PRINCIPLE_IDS } from '../content/training-studio-character';
import type { ModelDesignSpec } from '../contracts/model-design';
import type { CharterReceipt, CharterWeights, Principle } from '../contracts/studio-character';
import type { GameState } from '../contracts/types';
import { hasResearch } from '../modules/research';
import { charterName } from '../modules/studio-character';

function CharterWeightsEditor({ weights, onChange }: { weights: CharterWeights; onChange: (weights: CharterWeights) => void }) {
  const id = useId();
  const [partner, setPartner] = useState<Principle>(PRINCIPLE_IDS[0]);
  const { weightStep, minimumWeight, maximumWeight } = CHARTER_RULES;
  const change = (id: Principle, delta: number) => onChange({ ...weights, [id]: weights[id] + delta, [partner]: weights[partner] - delta });
  const permits = (id: Principle, delta: number) => id !== partner && weights[id] + delta >= minimumWeight && weights[id] + delta <= maximumWeight
    && weights[partner] - delta >= minimumWeight && weights[partner] - delta <= maximumWeight;

  return <fieldset className="plain-fieldset studio-charter-weights" aria-describedby={`${id}-help`}>
    <legend>Charter weights</legend>
    <label className="model-design-detail-choice" htmlFor={`${id}-partner`}>Move points to or from<select id={`${id}-partner`} value={partner} onChange={event => setPartner(event.target.value as Principle)}>
      {PRINCIPLES.map(principle => <option key={principle.id} value={principle.id}>{principle.name}</option>)}
    </select></label>
    <p id={`${id}-help`} className="model-design-help">Each change moves {weightStep} points between the selected principle and another. The total stays {CHARTER_RULES.weightTotal}.</p>
    <ul className="studio-stage-rows">{PRINCIPLES.map(principle => <li key={principle.id}>
      <div className="studio-stage-row-head"><strong>{principle.name}</strong><span className="studio-stepper">
        <button type="button" aria-label={`Decrease ${principle.name} by ${weightStep}`} disabled={!permits(principle.id, -weightStep)} onClick={() => change(principle.id, -weightStep)}><Minus size={14} aria-hidden="true" /></button>
        <output aria-label={`${principle.name} weight`} aria-live="polite">{weights[principle.id]}%</output>
        <button type="button" aria-label={`Increase ${principle.name} by ${weightStep}`} disabled={!permits(principle.id, weightStep)} onClick={() => change(principle.id, weightStep)}><Plus size={14} aria-hidden="true" /></button>
      </span></div>
      <p className="model-design-help">{principle.description}</p>
    </li>)}</ul>
  </fieldset>;
}

export function CharterChoices({ game, value, charter, advanced, onChange, onOpenStages }: {
  game: GameState; value: ModelDesignSpec; charter: CharterReceipt | null; advanced: boolean;
  onChange: (next: ModelDesignSpec) => void; onOpenStages: () => void;
}) {
  const id = useId();
  const weights = value.character.charter;
  const preset = weights && CHARTER_TEMPLATES.find(template => PRINCIPLE_IDS.every(id => template.weights[id] === weights[id]));
  const selection = !weights ? 'none' : preset ? preset.id : 'custom';
  const researched = hasResearch(game, game.playerCompanyId, CHARTER_RULES.researchId);
  const research = CONTENT.research.find(item => item.id === CHARTER_RULES.researchId)?.name ?? CHARTER_RULES.researchId;
  const align = value.curriculum.stages.find(stage => stage.kind === 'align');
  const setCharter = (charter: CharterWeights | null) => onChange({ ...value, character: { ...value.character, version: 2, charter } });

  return <section className="studio-charter-choices" aria-labelledby={`${id}-title`}>
    <label id={`${id}-title`} className="model-design-detail-choice" htmlFor={`${id}-select`}>Charter<select id={`${id}-select`} value={selection}
      aria-describedby={`${id}-help`} onChange={event => setCharter(CHARTER_TEMPLATES.find(template => template.id === event.target.value)?.weights ?? null)}>
      <option value="none">No new charter</option>
      {CHARTER_TEMPLATES.map(template => <option key={template.id} value={template.id}>{template.name}{researched ? '' : ` · Complete ${research}`}</option>)}
      <option value="custom" disabled>{selection === 'custom' ? `Custom weights · ${charterName(weights)}` : 'Custom weights'}</option>
    </select></label>
    <p id={`${id}-help`} className="model-design-help">Choose what this model should value when goals conflict. Train a charter during Align using reviewed behavior examples.</p>
    {!researched && <p className="model-customization-unlock">Complete {research} to train a new charter.</p>}
    {(weights || charter) && <>
      {weights && !align && <p className="model-customization-unlock">Add an Align stage to train this charter.</p>}
      {charter && (!weights || align) && <p className="model-design-help">{weights ? 'Projected charter strength' : `Inherited charter · ${charterName(charter.weights)}`} <strong>{charter.strengthBps / 100}%</strong>
        {weights && align && <> from Align {align.shareBps / 100}% and {charter.evidence.behaviorUnits.toLocaleString('en-US')} reviewed behavior cases at {charter.evidence.behaviorQualityBps / 100}% quality.</>}</p>}
      {weights && <div className="model-design-draft-tools"><button type="button" onClick={onOpenStages}>{align ? 'Adjust Align share' : 'Choose an Align stage'}</button></div>}
    </>}
    {advanced && weights && <>
      <CharterWeightsEditor weights={weights} onChange={setCharter} />
      <p className="model-design-help">For full charter strength, spend at least {CHARTER_RULES.alignShareForFullBps / 100}% of the run on Align and prepare at least {CHARTER_RULES.requiredBehaviorUnits} reviewed behavior cases at full quality.</p>
    </>}
    {!advanced && weights && <p className="model-design-help">Switch to Advanced to edit the six principle weights.</p>}
  </section>;
}
