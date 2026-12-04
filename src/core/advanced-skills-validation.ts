import type { AdvancedScores } from '../contracts/advanced-skills';
import type { GameState, ModelVersion } from '../contracts/types';
import { ADVANCED_DATA_CATALOG, ADVANCED_DOMAINS, ADVANCED_EVALUATION_SUITE } from '../content/advanced-skills';
import { ERA_DATA_CATALOG } from '../content/era-data';
import { advancedScores, emptyAdvancedScores } from '../modules/advanced-skills';
import { studioOverTrainingJump } from '../modules/studio-experimental-design';
import { packetSources } from '../modules/lab-planner';
import { studioModelExperimentForOutput } from '../modules/studio-model-lineage';
import { canonicalEqual } from './canonical';
import { checkedInteger } from './math';

const check = (value: unknown, message: string): void => { if (!value) throw new Error(message); };
const same = (a: unknown, b: unknown): boolean => canonicalEqual(a, b);
const record = (value: unknown): value is Record<string, unknown> => !!value && typeof value === 'object' && !Array.isArray(value);
/** Most cases a saved advanced report may hold, whatever the suite asks for today. */
const MAX_REPORT_CASES = 1000;
const ADVANCED_CATALOG_IDS: ReadonlySet<string> = new Set([...ADVANCED_DATA_CATALOG, ...ERA_DATA_CATALOG].filter(item => item.advancedCoverageBps).map(item => item.id));
function scores(value: unknown, label: string, bounded = true): asserts value is AdvancedScores {
  check(record(value) && Object.keys(value).sort().join() === [...ADVANCED_DOMAINS].sort().join(), `${label} needs exactly reasoning, long context and multimodal scores.`);
  for (const domain of ADVANCED_DOMAINS) {
    const number = (value as AdvancedScores)[domain]; checkedInteger(number);
    check(!bounded || number <= 10000, `${label} is outside the score range.`);
  }
}
/** What a model's advanced skills must agree with: a copy of its source for a deployment
 * variant or a run without advanced training, or the bounds of its run's frozen receipt. */
function assertModelAdvancedSkills(state: GameState, model: ModelVersion): void {
  const own = model.advancedCapabilities;
  if (studioModelExperimentForOutput(state, model.id)?.status === 'complete') return;
  if (model.runtimeVariant) { check(same(own ?? null, state.slices.models.versions[model.runtimeVariant.sourceModelId]?.advancedCapabilities ?? null), 'A deployment variant changed its source advanced skills.'); return; }
  const run = model.trainingRunId ? state.slices.models.trainingRuns[model.trainingRunId] : undefined;
  if (!run) { check(own === undefined, 'An untrained model acquired advanced skills without paid training.'); return; }
  const receipt = run.plan?.advanced;
  if (!receipt) {
    const inherited = run.plan?.kind === 'foundation' ? undefined : state.slices.models.versions[run.baseModelId]?.advancedCapabilities;
    check(same(own ?? null, inherited ?? null), 'Model advanced skills differ from its parent.');
    return;
  }
  // The scores are what the run produced; they only have to stay within the receipt's reach.
  check(own !== undefined, 'Advanced training produced no advanced skills.');
  const finalWork = model.id === run.outputModelId ? run.requiredWork : 0;
  for (const domain of ADVANCED_DOMAINS) {
    const ceiling = Math.min(10000, receipt.ceilings[domain] + studioOverTrainingJump(run.plan?.modelDesign?.studio, domain, finalWork));
    check(own![domain] <= Math.max(ceiling, receipt.anchors[domain]), 'Model advanced skills exceed their frozen ceiling.');
  }
}

/** Validate earned advanced skills without changing any historical four-domain result. */
export function assertAdvancedSkillsState(state: GameState): void {
  for (const packet of Object.values(state.slices.data.packets)) {
    if (packet.advancedCoverageBps !== undefined) scores(packet.advancedCoverageBps, 'Advanced data coverage');
    if (packet.parentPacketId) {
      const parent = state.slices.data.packets[packet.parentPacketId];
      check(same(packet.advancedCoverageBps ?? null, parent?.advancedCoverageBps ?? null), 'Data revision invented advanced skill coverage.');
    } else check((packet.advancedCoverageBps !== undefined) === (ADVANCED_CATALOG_IDS.has(packet.catalogId ?? '') || packet.sandboxExport !== undefined),
      'Advanced skill coverage has no authored data source.');
  }
  for (const run of Object.values(state.slices.models.trainingRuns)) {
    if (run.evidence.advancedCoverageBps !== undefined) scores(run.evidence.advancedCoverageBps, 'Saved advanced data coverage');
    const plan = run.plan, receipt = plan?.advanced;
    if (!receipt) continue;
    check(record(receipt) && Object.keys(receipt).sort().join() === ['anchors','ceilings','corpus','foundation','requiredEvidence','targets'].sort().join(), 'Advanced training receipt contains missing or unknown fields.');
    const base = state.slices.models.versions[run.baseModelId];
    check(base && base.companyId === run.companyId && typeof receipt.foundation === 'boolean'
      && receipt.foundation === (plan!.kind === 'foundation'), 'Advanced training changed its reference model or foundation choice.');
    scores(receipt.anchors, 'Advanced training anchors'); scores(receipt.targets, 'Advanced training targets'); scores(receipt.ceilings, 'Advanced training ceilings');
    checkedInteger(receipt.requiredEvidence); check(receipt.requiredEvidence > 0, 'Advanced training has no evidence requirement.');
    check(same(receipt.anchors, receipt.foundation ? emptyAdvancedScores() : advancedScores(base)), 'Advanced training changed the selected parent skill scores.');
    // The advanced corpus names the plan's packets and claims no source they do not hold.
    const corpus = receipt.corpus;
    check(record(corpus) && Array.isArray(corpus.packetIds) && same([...corpus.packetIds].sort(), [...plan!.corpus.packetIds].sort()) && Array.isArray(corpus.sourceIds)
      && typeof corpus.fingerprint === 'string' && corpus.fingerprint.length > 0, 'Advanced training changed its frozen prepared evidence.');
    const sources = new Set(corpus.packetIds.flatMap(id => state.slices.data.packets[id] ? packetSources(state.slices.data.packets[id]) : []));
    check(corpus.sourceIds.every(id => sources.has(id)), 'Advanced training names a source its packets do not hold.');
    scores(corpus.relevantUnits, 'Advanced relevant examples', false); scores(corpus.qualityBps, 'Advanced evidence quality');
    for (const domain of ADVANCED_DOMAINS) check(receipt.targets[domain] <= receipt.ceilings[domain], 'Advanced training target exceeds its design ceiling.');
  }
  for (const model of Object.values(state.slices.models.versions)) {
    if (model.advancedCapabilities !== undefined) scores(model.advancedCapabilities, 'Model advanced capabilities');
    assertModelAdvancedSkills(state, model);
  }
  for (const report of Object.values(state.slices.models.reports)) {
    if (report.suiteId !== ADVANCED_EVALUATION_SUITE.id) {
      check(report.advancedCapabilities === undefined, 'An ordinary report invented advanced capability evidence.');
      continue;
    }
    const model = state.slices.models.versions[report.modelId];
    check(model, 'Advanced evaluation has no saved model.'); scores(report.advancedCapabilities, 'Advanced report scores');
    check(same(report.advancedCapabilities, advancedScores(model)), 'Advanced evaluation changed its tested model scores.');
    check(report.cases.length > 0 && report.cases.length <= MAX_REPORT_CASES && report.basicChatEligible === false, 'Advanced evaluation changed its case count or claimed unrelated release evidence.');
    for (const test of report.cases) {
      checkedInteger(test.difficultyBps);
      check(ADVANCED_DOMAINS.includes(test.domain as never) && test.difficultyBps <= 10000, 'Advanced held-out case skill or difficulty is invalid.');
    }
  }
}
