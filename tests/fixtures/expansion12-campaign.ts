import assert from 'node:assert/strict';
import { CONTENT } from '../../src/content/catalog';
import { RESOURCE_SCALE as U } from '../../src/contracts/types';
import { previewCommand } from '../../src/core/engine';
import { isPaidChallengeReport } from '../../src/modules/model-challenges';
import { DEFAULT_MODEL_DESIGN, getModelDesignForecast } from '../../src/modules/model-design';
import { getPaidFrontierReports } from '../../src/modules/frontier-evaluation';
import { getModelResearchLevel } from '../../src/modules/model-research';
import { openResearchEra, qualifyResearchGate, researchHardwareTier } from '../../src/modules/research-gates';
import { findTechnologyTrialProof, getTechnologyTrialCandidates, previewTechnologyTrial } from '../../src/modules/technology-trials';
import { startExpansionCampaign, type ExpansionCampaign } from './expansion11-campaign';

export type EraCampaignStage = 'Operating company' | 'H2 installed' | 'Exact long-context evidence' | 'Model planned' | 'Frontier measured' | 'Era 3 opened' | 'Trial ready' | 'Proof used'
  | 'Era 3 research' | 'H3 installed' | 'Frontier architecture' | 'Era 3 model planned' | 'Era 3 frontier measured' | 'Era 4 opened';
type Observe = (stage: EraCampaignStage, lab: ExpansionCampaign, detail?: unknown) => void;

/** Continue the same garage playbook with ordinary paid research, hardware and model work. */
export function playResearchEraCampaign(observe: Observe = () => {}) {
  const lab = startExpansionCampaign(), owner = lab.state.playerCompanyId;
  observe('Operating company', lab);
  const discover = (id: string) => {
    if (lab.research.includes(id)) return;
    const definition = CONTENT.research.find(item => item.id === id);
    assert.ok(definition?.implemented, 'Missing playable discovery ' + id);
    for (const prerequisite of definition.requires) discover(prerequisite);
    lab.discover(id);
  };
  lab.budgets(12, 12, 16);
  lab.hire('infrastructure', 4);
  lab.hire('research', 3);
  lab.useOwnedCapacity = true;

  const racks = () => Object.values(lab.state.slices.compute.racks).filter(rack => rack.companyId === owner && rack.location === 'colocation');
  // One owned location supplies the full physical tier. Use the installed memory-rich pool
  // for paid development and the lower-cost general pool for running services.
  lab.funded(23_000_000);
  for (const hardwareId of ['general', 'general', 'general', 'general', 'memory-rich', 'memory-rich', 'memory-rich', 'memory-rich']) {
    lab.queue({ kind: 'order_rack', hardwareId, location: 'colocation' });
  }
  lab.until(() => racks().length >= 8 && racks().every(rack => rack.status !== 'ordered'), 16, 'eight ordered H2 racks');
  for (const rack of racks().filter(rack => rack.status === 'inventory')) lab.queue({ kind: 'install_rack', rackId: rack.id });
  lab.until(() => racks().filter(rack => rack.status === 'installed').length >= 8, 24, 'eight installed H2 racks');
  discover('hardware2');
  lab.queue({ kind: 'install_fast_fabric', location: 'colocation' });
  lab.until(state => !!researchHardwareTier(state, owner), 24, 'paid H2 fabric');
  observe('H2 installed', lab, researchHardwareTier(lab.state, owner));

  const frontier = CONTENT.research.find(item => item.id === 'frontier2')!;
  for (const id of frontier.requires.filter(id => id !== 'T2')) discover(id);
  const packetIds = [
    lab.prepare('advanced-broad-1', 9500),
    lab.prepare('broad-corpus-2', 9500),
    lab.prepare('frontier-industrial-multimodal-1', 9500),
  ];
  const baseModelId = CONTENT.seedModel.id;
  const longContextReady = () => Object.values(lab.state.slices.models.reports).some(report => report.companyId === owner
    && report.suiteId === 'advanced-capabilities-1' && (report.advancedCapabilities?.longContext ?? 0) >= 4000
    && isPaidChallengeReport(lab.state, report, lab.week));
  if (!longContextReady()) {
    const specialist = lab.prepare('advanced-longContext-1', 9500);
    lab.budgets(20, 10, 24);
    const model = lab.train({ baseModelId, packetId: packetIds[0], packetIds: [...packetIds, specialist],
      recipeId: 'custom-model-foundation', modelDesign: { ...structuredClone(DEFAULT_MODEL_DESIGN), name: 'Long-context research model',
        mode: 'foundation', parameterMillions: 4000, computeBudgetCUw: 192 * U,
        dataMix: { conversation: 5, documents: 20, coding: 0, tools: 0, reasoning: 15, longContext: 60, multimodal: 0 } } });
    lab.evaluate(model, 'advanced-capabilities-1');
    assert.ok(longContextReady(), 'Earn a paid long-context baseline before opening the state-space backbone.');
  }
  observe('Exact long-context evidence', lab);
  discover('T2');
  const design = { ...structuredClone(DEFAULT_MODEL_DESIGN), name: 'Industrial sequence model', mode: 'foundation' as const,
    family: 'compact' as const, parameterMillions: 8000, computeBudgetCUw: 320 * U,
    architecture: { ...DEFAULT_MODEL_DESIGN.architecture, backbone: 'state-space' as const, attentionShareBps: 0 },
    dataMix: { conversation: 15, documents: 15, coding: 15, tools: 15, reasoning: 15, longContext: 15, multimodal: 10 },
  };
  const forecast = getModelDesignForecast(lab.state, owner, baseModelId, packetIds, design);
  observe('Model planned', lab, forecast);
  lab.budgets(24, 10, Math.max(16, Math.ceil(forecast.requiredMemory / U)));
  const modelId = lab.train({ baseModelId, packetId: packetIds[0], packetIds, recipeId: 'custom-model-foundation', modelDesign: design });
  lab.evaluate(modelId, 'expanded-capabilities-1');
  lab.evaluate(modelId, 'frontier-capability-1');
  const report = getPaidFrontierReports(lab.state, owner).find(row => row.modelId === modelId);
  assert.ok(report?.frontier && report.frontier.eraSized >= 2 && report.frontier.averageBps >= 4000,
    `The paid exact report must meet the Frontier gate. ${JSON.stringify(report?.frontier)}`);
  observe('Frontier measured', lab, report.frontier);
  discover('frontier2');
  const eraOpenedWeek = lab.week;
  assert.equal(openResearchEra(lab.state, owner), 3);
  observe('Era 3 opened', lab);

  const researchId = 'trial-verify2';
  for (const prerequisite of CONTENT.research.find(item => item.id === researchId)!.requires) discover(prerequisite);
  const candidate = getTechnologyTrialCandidates(lab.state, researchId).find(row => row.baselineReportId !== null
    && previewTechnologyTrial(lab.state, { kind: 'start_technology_trial', researchId, modelId: row.modelId, method: 'replication' }).probabilityBps === 10_000);
  assert.ok(candidate, 'An exact paid model can guarantee Replication proof.');
  const trial = { kind: 'start_technology_trial' as const, modelId: candidate.modelId, researchId, method: 'replication' as const };
  assert.ok(previewCommand(lab.state, trial).accepted);
  observe('Trial ready', lab, trial);
  const trialId = 'trial:' + lab.queue(trial);
  lab.until(state => findTechnologyTrialProof(state, owner, researchId)?.id === trialId, 12, 'paid Replication proof');
  discover(researchId);
  lab.queue({ kind: 'file_patent', researchId: 'verify2' });
  lab.step();
  const patentId = `patent:${owner}:verify2`;
  // Rule change (alpha.16): rivals licence only technology they could research themselves, so a
  // rival without the Era 3 prerequisites declines; any rival that accepts must pay a royalty.
  const quotes = Object.keys(lab.state.slices.markets.rivals).map(rivalId => ({ kind: 'license_patent_to_rival' as const, patentId, rivalId }))
    .map(payload => ({ payload, quote: previewCommand(lab.state, payload) }));
  for (const { quote } of quotes.filter(row => !row.quote.accepted)) {
    assert.match(quote.reason?.message ?? '', /prerequisites|still operating|not researching|outside|declines|afford|missed a royalty|weekly costs/);
  }
  const licenceIds = quotes.filter(row => row.quote.accepted).map(row => 'patent-licence:' + lab.queue(row.payload));
  const paidLicence = () => licenceIds.find(id => lab.state.slices.research.patentLicences[id]?.weeksPaid > 0);
  if (licenceIds.length) lab.until(() => !!paidLicence(), 8, 'first verification royalty');
  const licenceId = paidLicence() ?? null;
  observe('Proof used', lab, { trialId, modelId, licenceId });
  lab.budgets(0, 0, 0);
  return { lab, eraOpenedWeek, modelId, reportId: report.id, trialId, licenceId };
}

/** Continue the garage run into era 4: the general-intelligence research, hardware tier H3 at the
 * same colocation site, a Frontier-family era-3-sized model on owned memory-rich racks, its paid
 * Frontier report and the General intelligence milestone. */
export function playEraFourCampaign(observe: Observe = () => {}) {
  const played = playResearchEraCampaign(observe);
  const { lab } = played, owner = lab.state.playerCompanyId;
  const discover = (id: string) => {
    if (lab.research.includes(id)) return;
    const definition = CONTENT.research.find(item => item.id === id);
    assert.ok(definition?.implemented, 'Missing playable discovery ' + id);
    for (const prerequisite of definition.requires) discover(prerequisite);
    lab.discover(id);
  };
  const gate = CONTENT.research.find(item => item.id === 'frontier3')!;
  lab.hire('research', 4);
  lab.budgets(12, 16, 16);
  for (const id of gate.requires) discover(id);
  observe('Era 3 research', lab);

  // Hardware tier H3: 192 CU behind fast fabric at the colocation site, mostly memory-rich so one pool holds the model.
  const racks = () => Object.values(lab.state.slices.compute.racks).filter(rack => rack.companyId === owner && rack.location === 'colocation');
  const orderedCU = () => racks().reduce((sum, rack) => sum + rack.usableCU, 0);
  lab.hire('infrastructure', 12);
  while (orderedCU() < 192 * U) {
    lab.funded(1_000_000);
    lab.queue({ kind: 'order_rack', hardwareId: 'memory-rich', location: 'colocation' });
    lab.step();
  }
  lab.until(() => racks().every(rack => rack.status !== 'ordered'), 24, 'H3 racks delivered');
  for (const rack of racks().filter(rack => rack.status === 'inventory')) lab.queue({ kind: 'install_rack', rackId: rack.id });
  lab.until(state => !!researchHardwareTier(state, owner, CONTENT, 'H3'), 40, 'hardware tier H3');
  observe('H3 installed', lab, researchHardwareTier(lab.state, owner, CONTENT, 'H3'));

  // The Frontier family needs Architecture research level 3.
  while (getModelResearchLevel(lab.state, owner) < 3) {
    const level = getModelResearchLevel(lab.state, owner) + 1;
    lab.queue({ kind: 'start_model_research', focus: 'balanced' });
    lab.until(state => getModelResearchLevel(state, owner) >= level, 80, 'Architecture level ' + level);
  }
  observe('Frontier architecture', lab);

  const packetIds = [lab.prepare('frontier-world-experience-1', 9500), lab.prepare('advanced-broad-1', 9500),
    lab.prepare('broad-corpus-2', 9500), lab.prepare('frontier-industrial-multimodal-1', 9500)];
  const baseModelId = CONTENT.seedModel.id;
  const design = { ...structuredClone(DEFAULT_MODEL_DESIGN), name: 'General intelligence model', mode: 'foundation' as const,
    family: 'frontier' as const, parameterMillions: 256_000, computeBudgetCUw: 6_000 * U,
    dataMix: { conversation: 15, documents: 15, coding: 15, tools: 15, reasoning: 15, longContext: 15, multimodal: 10 } };
  const forecast = getModelDesignForecast(lab.state, owner, baseModelId, packetIds, design);
  observe('Era 3 model planned', lab, forecast);
  lab.useOwnedCapacity = true;
  lab.budgets(170, 8, 0);
  const modelId = lab.train({ baseModelId, packetId: packetIds[0], packetIds, recipeId: 'custom-model-foundation', modelDesign: design });
  lab.budgets(12, 8, 0);
  lab.evaluate(modelId, 'expanded-capabilities-1');
  lab.evaluate(modelId, 'frontier-capability-1');
  const report = getPaidFrontierReports(lab.state, owner).find(row => row.modelId === modelId);
  observe('Era 3 frontier measured', lab, report?.frontier);
  assert.equal(qualifyResearchGate(lab.state, owner, gate.id).reason, null, 'The paid era-3-sized report and H3 meet the milestone.');
  discover(gate.id);
  assert.equal(openResearchEra(lab.state, owner), 4);
  observe('Era 4 opened', lab);
  lab.budgets(0, 0, 0);
  return { ...played, era4Week: lab.week, era3ModelId: modelId, era3ReportId: report!.id };
}
