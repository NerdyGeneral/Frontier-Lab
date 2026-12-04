import { CONTENT } from '../content/catalog';
import type { DesignDomain } from '../contracts/model-design';
import type { GameState } from '../contracts/types';

const DESIGN_SKILL_NAMES: Record<DesignDomain, string> = {
  conversation: 'Conversation', documents: 'Documents', coding: 'Coding', tools: 'Tools',
  reasoning: 'Reasoning', longContext: 'Long context', multimodal: 'Multimodal',
};

export const designSkillName = (metric: DesignDomain) => DESIGN_SKILL_NAMES[metric];
export const researchPercent = (bps: number) => (bps / 100).toLocaleString('en-US', { maximumFractionDigits: 2 }) + '%';

export function ModelTechnologyEvidence({ game, modelId }: { game: GameState; modelId: string }) {
  const trials = Object.values(game.slices.research.technologyTrials).filter(trial => trial.companyId === game.playerCompanyId && trial.modelId === modelId
    && trial.result?.accepted && trial.availableWeek !== null && trial.availableWeek <= game.week);
  if (!trials.length) return null;
  return <section aria-label="Accepted technology trial evidence">
    <h4>Accepted technology trials</h4>
    <ul className="fleet-evidence">{trials.map(trial => <li key={trial.id}>
      <a href={'#trial/' + encodeURIComponent(trial.id)}>{CONTENT.research.find(item => item.id === trial.researchId)?.name ?? trial.researchId} · Week {trial.availableWeek}</a>
    </li>)}</ul>
  </section>;
}
