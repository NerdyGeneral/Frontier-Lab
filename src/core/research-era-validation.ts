import { ERA_MIN_RESEARCH_FACTOR_BPS, HARDWARE_TIER_RULES } from '../content/research-era-rules';
import { SLOT_DEFINITIONS } from '../content/slots';
import type { TechnologyDefinition } from '../contracts/research-eras';
import type { GameState } from '../contracts/types';
import type { ResearchProject } from '../contracts/wave2-lab';
import { researchKnownAt } from '../modules/era-technology-effects';
import { getPaidFrontierReports } from '../modules/frontier-evaluation';
import { mulDiv } from './math';

function check(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

export function assertEraResearchProject(state: GameState, project: ResearchProject, definition: TechnologyDefinition | undefined): void {
  const gate = project.eraGate;
  check(Boolean(gate) === Boolean(definition?.evidence?.report), 'Research project lost its frontier report admission.');
  if (gate) {
    const report = getPaidFrontierReports(state, project.companyId, project.startedWeek - 1).find(candidate => candidate.id === gate.reportId);
    check(report && gate.averageBps === report.frontier.averageBps && gate.eraSized === report.frontier.eraSized
      && Number.isSafeInteger(gate.thresholdBps) && gate.thresholdBps >= 0 && gate.averageBps >= gate.thresholdBps,
    'Research project changed its exact frontier evidence.');
    if (gate.tier !== null) {
      const tierRule = HARDWARE_TIER_RULES.find(rule => rule.tier === gate.tier);
      check(tierRule && gate.eraSized >= 2 && typeof gate.tierLocation === 'string' && gate.tierLocation.length > 0
        && Number.isSafeInteger(gate.tierCU) && gate.tierCU > 0
        && researchKnownAt(state, project.companyId, tierRule.requiredResearch, project.startedWeek), 'Research project has invalid installed tier evidence.');
    } else check(!definition?.evidence?.hardwareTier && gate.tierLocation === null && gate.tierCU === 0, 'Research project lost its required hardware tier evidence.');
  }
  check(Boolean(project.technologyTrialId) === Boolean(definition?.trial), 'Experimental research lost its trial admission.');
  if (project.technologyTrialId) {
    const trial = state.slices.research.technologyTrials[project.technologyTrialId];
    check(trial?.companyId === project.companyId && trial.researchId === project.researchId && trial.result?.accepted
      && trial.availableWeek !== null && trial.availableWeek <= project.startedWeek, 'Experimental research changed its accepted trial evidence.');
  }
  if (project.staffFactorBps !== undefined) {
    const factor = project.staffFactorBps, base = project.staffBeforeFactor;
    check(Number.isSafeInteger(factor) && factor >= ERA_MIN_RESEARCH_FACTOR_BPS && factor < 10_000 && base !== undefined
      && Number.isSafeInteger(base) && base > 0 && (researchKnownAt(state, project.companyId, 'auto2', project.startedWeek)
        || researchKnownAt(state, project.companyId, 'auto3', project.startedWeek)), 'Research staff multiplier has no previously earned program.');
    const discount = Object.values(state.slices.research.experiments).find(experiment => experiment.discount?.projectId === project.id)?.discount;
    const afterFactor = mulDiv(base, factor, 10_000, 'ceil');
    check(discount ? discount.requiredStaffBeforeDiscount === afterFactor : project.requiredStaff === afterFactor, 'Research staff multiplier changed the frozen work requirement.');
  } else check(project.staffBeforeFactor === undefined, 'Research staff baseline has no frozen multiplier.');

  if (project.assistanceStaff === undefined) {
    check(project.assistantUpgrade === undefined, 'Unassisted research carries an assistant upgrade.');
    return;
  }
  const upgrade = project.assistantUpgrade, baselineCap = SLOT_DEFINITIONS['research-assistant'].demandCapBps;
  if (upgrade) {
    const report = getPaidFrontierReports(state, project.companyId, upgrade.week - 1).find(candidate => candidate.id === upgrade.reportId);
    check(project.assistanceStaff > 0 && Number.isSafeInteger(upgrade.week) && upgrade.week >= project.startedWeek
      && upgrade.week <= (project.completedWeek ?? state.week) && Number.isSafeInteger(upgrade.capBps) && upgrade.capBps > baselineCap && upgrade.capBps <= 10_000
      && report && researchKnownAt(state, project.companyId, 'auto3', upgrade.week)
      && Number.isSafeInteger(upgrade.minScienceBps) && upgrade.minScienceBps >= 0 && report.frontier.dimensions[5] >= upgrade.minScienceBps
      && Number.isSafeInteger(upgrade.minControlBps) && upgrade.minControlBps >= 0 && report.frontier.dimensions[6] >= upgrade.minControlBps,
    'Research assistant upgrade has no qualifying paid report or mature research.');
  }
  check(Number.isSafeInteger(project.assistanceStaff) && project.assistanceStaff >= 0 && project.assistanceStaff <= project.completedStaff
    && project.assistanceStaff <= mulDiv(project.completedStaff - project.assistanceStaff, upgrade?.capBps ?? baselineCap, 10_000)
    && project.role === 'research' && project.researchId !== 'R15', 'Research assistance exceeds actual researcher effort or assisted itself.');
}
