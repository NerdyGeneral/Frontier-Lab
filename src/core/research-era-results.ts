import { CONTENT } from '../content/catalog';
import { FRONTIER_DIMENSIONS } from '../content/frontier-evaluation';
import { ERA_GATE_IDS, RESEARCH_ERAS } from '../content/research-eras';
import { STUDIO_TRIAL_METHODS } from '../content/training-studio-experiments';
import type { EraId } from '../contracts/research-eras';
import type { GameState } from '../contracts/types';
import { patentLicenceEndedWeek } from '../modules/patents';
import { formatWorkPoints } from '../modules/workforce-points';
import { formatMoney, formatUnits } from './math';
import type { StudioResult, StudioResultKind } from './studio-results';
import type { StudioIntent } from './studio-tasks';

const trialTitles = { accepted: 'Trial accepted', inconclusive: 'Trial inconclusive', negative: 'Trial negative' };
const licenceTitles = { complete: 'Patent licence completed', defaulted: 'Patent licence defaulted', 'patent-expired': 'Patent licence ended at expiry' };

export function selectResearchEraResults(game: GameState, resultKey: (kind: StudioResultKind, source: string, week: number, identity: string) => string): StudioResult[] {
  const owner = game.playerCompanyId;
  const { research, models, company } = game.slices;
  const names = new Map(CONTENT.research.map(definition => [definition.id, definition.name]));
  const results: StudioResult[] = [];
  const add = (kind: StudioResultKind, sourceId: string, week: number, identity: string, title: string, summary: string,
    details: StudioResult['details'], label: string, intent: StudioIntent) => {
    results.push({ key: resultKey(kind, sourceId, week, identity), kind, week, sourceId, title, summary, details,
      action: { label, target: { kind: 'intent', intent } } });
  };
  const modelName = (modelId: string) => models.versions[modelId]?.name ?? modelId;
  for (const trial of Object.values(research.technologyTrials)) {
    if (trial.companyId !== owner || !trial.result || trial.completedWeek === null) continue;
    add('research', trial.id, trial.completedWeek, trial.result.outcome, trialTitles[trial.result.outcome],
      `${names.get(trial.researchId) ?? trial.researchId} · ${modelName(trial.modelId)}`, [
        { label: 'Method', value: STUDIO_TRIAL_METHODS[trial.method].name },
        { label: 'Threshold', value: (trial.thresholdBps / 100).toString() },
        { label: 'Observed score', value: `${trial.result.observedBps / 100} ± ${trial.uncertaintyBps / 100}` },
        { label: 'Work delivered', value: `${formatUnits(trial.completedWork)} CUw · ${formatWorkPoints(trial.completedStaff)} staff points` },
        { label: 'Paid entry fee', value: formatMoney(trial.feeCents) },
      ], 'Review trial', { kind: 'technology-trial', trialId: trial.id });
  }
  for (const project of Object.values(research.projects)) {
    if (project.companyId !== owner || project.status !== 'complete' || project.availableWeek === undefined || !project.eraGate) continue;
    const gateIndex = ERA_GATE_IDS.findIndex(id => id === project.researchId);
    if (gateIndex < 0) continue;
    const era = (gateIndex + 3) as EraId;
    const gate = project.eraGate;
    add('research', project.id, project.availableWeek, 'era-' + era, `Era ${era} open · ${RESEARCH_ERAS[era].name}`,
      names.get(project.researchId) ?? project.researchId, [
        { label: 'Frontier report average', value: (gate.averageBps / 100).toString() },
        { label: 'Model sized for', value: 'Era ' + gate.eraSized },
        ...(gate.tier ? [{ label: 'Hardware at admission', value: `${gate.tier} · ${formatUnits(gate.tierCU)} CU · ${gate.tierLocation ?? 'Recorded site'}` }] : []),
      ], 'Explore Era ' + era, { kind: 'research-era', era });
  }
  for (const patent of Object.values(research.patents)) {
    if (patent.companyId !== owner) continue;
    add('research', patent.id, patent.filedWeek, 'filed', 'Patent filed', names.get(patent.researchId) ?? patent.researchId, [
      { label: 'Filing fee', value: formatMoney(patent.feeCents) }, { label: 'Expiry', value: 'Week ' + patent.expiresWeek },
    ], 'Open patent', { kind: 'patent', patentId: patent.id });
  }
  for (const licence of Object.values(research.patentLicences)) {
    if (licence.status === 'active' || (licence.licensorId !== owner && licence.licenseeId !== owner)) continue;
    const patent = research.patents[licence.patentId];
    if (!patent) continue;
    const ended = patentLicenceEndedWeek(licence, patent);
    if (ended === null) continue;
    const received = licence.licensorId === owner;
    const counterparty = company.companies[received ? licence.licenseeId : licence.licensorId];
    add('research', licence.id, ended, licence.status, licenceTitles[licence.status],
      names.get(licence.researchId) ?? licence.researchId, [
        { label: 'Counterparty', value: counterparty.name }, { label: 'Weeks paid', value: String(licence.weeksPaid) },
        { label: received ? 'Royalties earned' : 'Royalties paid', value: formatMoney(licence.earnedCents) },
      ], 'Open patent', { kind: 'patent', patentId: patent.id });
  }
  for (const report of Object.values(models.reports)) {
    if (report.companyId !== owner || !report.frontier || report.suiteId !== 'frontier-capability-1') continue;
    const { frontier } = report;
    add('evaluation', report.id, report.week, report.modelId, 'Frontier report', modelName(report.modelId), [
      { label: 'Average', value: (frontier.averageBps / 100).toString() },
      { label: 'Status', value: frontier.qualified ? 'Qualified' : 'Measured' },
      { label: 'Model sized for', value: frontier.eraSized ? 'Era ' + frontier.eraSized : 'Foundation' },
      ...FRONTIER_DIMENSIONS.map((dimension, index) => ({ label: dimension.name, value: (frontier.dimensions[index] / 100).toString() })),
    ], 'Open report', { kind: 'report', reportId: report.id });
  }
  return results;
}
