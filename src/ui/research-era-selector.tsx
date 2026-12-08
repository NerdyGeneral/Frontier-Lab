'use client';

import { findResearchProject } from '../modules/research-jobs';

import type { EraId, TechnologyDefinition } from '../contracts/research-eras';
import type { GameState } from '../contracts/types';
import { CONTENT } from '../content/catalog';
import { RESEARCH_ERAS, technologyOf } from '../content/research-eras';
import { formatUnits } from '../core/math';
import { designSkillName, researchPercent } from './research-era-view';
import { eraSizingForModel } from '../modules/era-sizing';
import { getPaidFrontierReports } from '../modules/frontier-evaluation';
import { eraGateTechnology, eraRequirementText, hardwareTierText, qualifyResearchGate, researchHardwareTierProgress } from '../modules/research-gates';

export const ERA_IDS = [1, 2, 3, 4, 5, 6, 7] as const;
export function ResearchEraSelector({ era, openEra, rows, firstRequirement, onChange }: {
  era: EraId; openEra: EraId; rows: readonly { era: EraId; status: string }[];
  firstRequirement: string | null; onChange: (era: EraId) => void;
}) {
  return <div className="research-era-selector" role="group" aria-label="Research eras">
    {ERA_IDS.map(number => {
      const entries = rows.filter(row => row.era === number);
      const open = number <= openEra;
      // The next locked era names its own requirement; later ones point at the era before them.
      const requirement = open ? null : number === openEra + 1 ? firstRequirement ?? eraRequirementText(number, CONTENT) : eraRequirementText(number, CONTENT);
      return <button key={number} type="button" aria-pressed={number === era} title={requirement ?? undefined}
        aria-description={requirement ?? undefined} onClick={() => onChange(number)} data-era-open={open ? 'true' : 'false'}>
        <strong>{number} {RESEARCH_ERAS[number].name}</strong>
        <small>{entries.filter(row => row.status === 'complete').length} / {entries.length} researched · {open ? 'Open' : 'Locked'}</small>
        {!open && <small>Needs {eraGateTechnology(number, CONTENT)?.name ?? 'the previous milestone'}</small>}
      </button>;
    })}
  </div>;
}

function reportRule(rule: NonNullable<NonNullable<TechnologyDefinition['evidence']>['report']>) {
  return 'Frontier average ≥ ' + researchPercent(rule.minAverageBps) + (rule.qualified ? ' and qualified' : '');
}

export function ResearchEvidence({ technology }: { technology: TechnologyDefinition }) {
  const { evidence, trial } = technology;
  if (!evidence && !trial) return null;
  return <section className="research-era-evidence" aria-label="Evidence">
    <h4>Evidence</h4>
    {evidence?.report && <p>{reportRule(evidence.report)}{evidence.report.eraSized && ' on a model sized for era ' + evidence.report.eraSized}.</p>}
    {evidence?.hardwareTier && <p>Reach {hardwareTierText(evidence.hardwareTier)}. It must remain available through completion.</p>}
    {trial && <p>Accepted {designSkillName(trial.metric)} trial at {researchPercent(trial.thresholdBps)}. Run it under Prove it below.</p>}
  </section>;
}

/** `milestoneEra` names the milestone directly (its own era); otherwise a locked
 * era shows the milestone that opens it and an open era the one that opens the next. */
export function ResearchEraGate({ game, era, openEra, onTechnology, milestoneEra }: { game: GameState; era: EraId; openEra: EraId; onTechnology: (id: string) => void; milestoneEra?: EraId }) {
  if (era === 1 && !milestoneEra) return null;
  const owner = game.playerCompanyId;
  // Each era from 2 ends in its milestone: frontier2 opens era 3, ..., frontier7 completes the tree.
  const gateEra = milestoneEra ?? (era > openEra ? era - 1 : era) as EraId;
  const gate = technologyOf('frontier' + gateEra, CONTENT);
  const rule = gate?.evidence?.report;
  if (!gate || !rule) return null;
  const result = qualifyResearchGate(game, owner, gate.id, CONTENT);
  const project = findResearchProject(game.slices.research, owner, gate.id);
  const earned = project?.eraGate;
  const missing = gate.requires.find(id => !game.slices.research.completedByCompany[owner]?.includes(id));
  const reports = getPaidFrontierReports(game, owner);
  const ordered = [...reports].sort((a, b) => b.frontier.averageBps - a.frontier.averageBps);
  const meetsReport = (report: typeof ordered[number]) => report.frontier.averageBps >= rule.minAverageBps && (!rule.qualified || report.frontier.qualified);
  const qualifies = ordered.find(report => meetsReport(report) && (!rule.eraSized || report.frontier.eraSized >= rule.eraSized));
  const proofReport = earned || result.proof ? reports.find(report => report.id === (earned ?? result.proof)?.reportId) : null;
  const closestReport = proofReport ?? qualifies ?? ordered[0];
  const models = Object.values(game.slices.models.versions).filter(model => model.companyId === owner && !model.scenarioStart);
  const nearest = models.filter(model => model.modelDesign).sort((a, b) => eraSizingForModel(b) - eraSizingForModel(a)
    || (b.modelDesign?.spec.parameterMillions ?? 0) - (a.modelDesign?.spec.parameterMillions ?? 0))[0];
  const tierId = gate.evidence?.hardwareTier ?? 'H2';
  const tier = researchHardwareTierProgress(game, owner, CONTENT, tierId);
  const opens = gateEra < 7 ? (gateEra + 1) as EraId : null;
  const complete = opens ? openEra >= opens : game.slices.research.completedByCompany[owner]?.includes(gate.id) === true;
  const location = tier.location === 'colocation' ? 'Colocation' : tier.location ? game.slices.compute.facilities[tier.location]?.name ?? tier.location : 'No site';
  const status = complete ? (opens ? 'Frontier milestone completed.' : 'Research tree completed.') : missing ? 'Finish ' + (CONTENT.research.find(technology => technology.id === missing)?.name ?? missing) + '.' : result.reason ?? 'Report and hardware evidence are ready.';
  return <section className="research-era-gate" aria-label="Frontier milestone" data-era-gate={gate.id}>
    <div className="research-era-gate-heading"><button type="button" onClick={() => onTechnology(gate.id)}>{gate.name}</button><span>{opens ? (complete ? `Era ${opens} open` : `Opens era ${opens}: ${RESEARCH_ERAS[opens].name}`) : complete ? 'Research complete' : 'Completes the research tree'}</span></div>
    <p>{status}</p>
    <dl>
      <div><dt>{reportRule(rule)}</dt><dd>{closestReport ? <a href={'#models/report/' + encodeURIComponent(closestReport.id)}>{game.slices.models.versions[closestReport.modelId]?.name ?? 'Paid frontier report'} · {researchPercent(closestReport.frontier.averageBps)}</a> : 'No paid frontier report'}</dd></div>
      <div><dt>Model sized for era {rule.eraSized}</dt><dd>{nearest ? nearest.name + ' · ' + (nearest.modelDesign!.spec.parameterMillions / 1000) + 'B · ' + (eraSizingForModel(nearest) >= (rule.eraSized ?? 0) ? 'meets size rule' : 'below size rule') : 'No designed model yet'}</dd></div>
      <div><dt>{tierId} fabric site</dt><dd>{location} · {formatUnits(tier.capacityCU)} / {formatUnits(tier.minimumCU)} CU · {tier.fastFabric ? 'fast fabric' : 'needs fast fabric'}{!tier.researched && ' · Hardware discovery needed'}</dd></div>
      {tier.minimumTotalCU > tier.minimumCU && <div><dt>All fabric sites</dt><dd>{formatUnits(tier.fabricCU)} / {formatUnits(tier.minimumTotalCU)} CU</dd></div>}
      {tier.minimumOwnChipCU > 0 && <div><dt>Own chip designs installed</dt><dd>{formatUnits(tier.ownChipCU)} / {formatUnits(tier.minimumOwnChipCU)} CU</dd></div>}
    </dl>
    <div className="research-era-actions"><a className="studio-link-button" href="#models/frontier-evaluation">Open frontier evaluation</a><a className="studio-link-button" href={'#lab-projects/era-sized/' + (rule.eraSized ?? gateEra)}>Develop an era-sized model</a><a className="studio-link-button" href="#infrastructure">Open infrastructure</a></div>
  </section>;
}
