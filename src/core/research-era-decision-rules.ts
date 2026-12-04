import { technologyOf } from '../content/research-eras';
import { openResearchEra } from '../modules/research-gates';
import { patentLicenceEndedWeek } from '../modules/patents';
import type { DecisionStopRule } from './decision-clock';

export const RESEARCH_ERA_DECISION_RULES: readonly DecisionStopRule[] = [
  { id: 'technology-trial-completed', order: 810, policy: 'research', check: (state, content) => {
    const trial = Object.values(state.slices.research.technologyTrials).find(item =>
      item.companyId === state.playerCompanyId && item.completedWeek === state.week && item.result !== null);
    return trial?.result ? { reason: `Trial ${trial.result.outcome} for ${technologyOf(trial.researchId, content)?.name ?? trial.researchId}. Review the evidence.`,
      target: '#trial/' + encodeURIComponent(trial.id) } : null;
  } },
  { id: 'research-era-opened', order: 820, policy: 'research', check: (state, _content, _policy, { before }) => {
    const era = openResearchEra(state, state.playerCompanyId);
    return era > openResearchEra(before, before.playerCompanyId)
      ? { reason: `Era ${era} is open. New discoveries are available.`, target: '#research-era/' + era } : null;
  } },
  { id: 'research-era-tier-lost', order: 830, policy: 'research', check: (state, _content, _policy, { before }) => {
    const blocked = Object.values(state.slices.research.projects).find(project => project.companyId === state.playerCompanyId && project.eraGate?.tier
      && project.lastBottleneck.startsWith('Hardware tier') && !before.slices.research.projects[project.id]?.lastBottleneck.startsWith('Hardware tier'));
    return blocked ? { reason: blocked.lastBottleneck, target: '#technology/' + encodeURIComponent(blocked.researchId) } : null;
  } },
  { id: 'patent-licence-ended', order: 840, policy: 'research', check: state => {
    const licence = Object.values(state.slices.research.patentLicences).find(item =>
      (item.licenseeId === state.playerCompanyId || item.licensorId === state.playerCompanyId)
      && (item.status === 'defaulted' || item.status === 'patent-expired')
      && patentLicenceEndedWeek(item, state.slices.research.patents[item.patentId]) === state.week);
    return licence ? { reason: licence.status === 'defaulted' ? 'A patent licence ended after a missed royalty payment.' : 'A patent expired and ended its licence.',
      target: '#patent/' + encodeURIComponent(licence.patentId) } : null;
  } },
  { id: 'rival-patent-filed', order: 1750, policy: 'opportunities', check: (state, content) => {
    const research = state.slices.research;
    const pending = new Set(Object.values(research.projects).filter(project => project.companyId === state.playerCompanyId && project.status === 'running')
      .map(project => project.researchId));
    const patent = Object.values(research.patents).find(item => item.companyId !== state.playerCompanyId && item.filedWeek === state.week && pending.has(item.researchId));
    return patent ? { reason: `${state.slices.company.companies[patent.companyId].name} filed a patent on ${content.research.find(item => item.id === patent.researchId)?.name ?? patent.researchId}.`,
      target: '#patent/' + encodeURIComponent(patent.id) } : null;
  } },
];
