import { SANDBOX_ENVIRONMENTS, SANDBOX_RULES } from '../content/industry/sandbox-environments';
import type { GameState, LedgerFact } from '../contracts/types';
import { paidPolicyCapabilityBaseline } from '../modules/policy-holdouts';
import { SANDBOX_DATA_CATALOG_ID, sandboxCaseResult, sandboxExportCoverage, sandboxExportFeeId, sandboxExportTerms,
  sandboxFeeId, sandboxModelFingerprint, sandboxPacketId, sandboxRunId } from '../modules/sandbox-runs';
import { canonicalEqual } from './canonical';
import { drawOnce } from './random';
import { assertLabCancellation } from './lab-cancellation-validation';

const domains = ['conversation', 'documents', 'coding', 'tools', 'reasoning', 'longContext', 'multimodal'];
const id = (value: unknown) => typeof value === 'string' && value.length > 0 && value.length <= 160;
const count = (value: unknown, maximum = Number.MAX_SAFE_INTEGER, minimum = 0): boolean =>
  typeof value === 'number' && Number.isSafeInteger(value) && value >= minimum && value <= maximum;

function check(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

export function assertSandboxRuns(state: GameState): void {
  const { company, data, models } = state.slices, runs = models.sandboxRuns ?? {};
  check(models.sandboxRuns === undefined || (typeof models.sandboxRuns === 'object' && models.sandboxRuns !== null && !Array.isArray(models.sandboxRuns)),
    'Sandbox archive must be a record.');
  const cases = Object.values(data.packets).filter(packet => packet.sandboxExport !== undefined || packet.catalogId === SANDBOX_DATA_CATALOG_ID);
  if (!Object.keys(runs).length && !cases.length) return;
  const total = new Map<string, number>(), attempts = new Set<string>();
  const ledger = new Map(company.ledger.map(fact => [fact.id, fact]));
  const checkFee = (fee: LedgerFact | undefined, feeId: string, sourceId: string, owner: string, week: number, amountCents: number) => {
    check(company.postedFacts[feeId] === true && (!fee || fee.sourceId === sourceId && fee.companyId === owner && fee.week === week
      && fee.category === 'operating' && fee.kind === 'expense' && fee.amountCents === amountCents), 'Sandbox is missing its paid charge.');
  };
  for (const [key, run] of Object.entries(runs)) {
    const model = models.versions[run.modelId], receipt = state.commandReceipts[run.commandId];
    check(id(key) && key === run.id && key === sandboxRunId(run.commandId) && Object.hasOwn(company.companies, run.companyId)
      && model?.companyId === run.companyId && !model.scenarioStart && run.modelFingerprint === sandboxModelFingerprint(model)
      && count(run.startedWeek, state.week, 1) && receipt?.status === 'accepted' && receipt.week === run.startedWeek
      && paidPolicyCapabilityBaseline(state, model, run.reportId, run.startedWeek - 1), 'Sandbox has no exact paid model admission.');
    check(SANDBOX_ENVIRONMENTS.some(environment => environment.id === run.environmentId) && SANDBOX_RULES.reviewLevels.includes(run.reviewLevel)
      && run.terms && count(run.terms.cases, 256, 1) && count(run.terms.difficultyBps, 10_000) && count(run.terms.controlTargetBps, 10_000)
      && count(run.terms.exportUnits, 1_000_000, 20) && run.terms.exportCoverageBps
      && Object.entries(run.terms.exportCoverageBps).every(([domain, coverage]) => domains.includes(domain) && count(coverage, 10_000)),
    'Sandbox has invalid frozen environment terms.');
    check(count(run.feeCents, Number.MAX_SAFE_INTEGER, 1) && run.feeFactId === sandboxFeeId(run.id)
      && count(run.scoreBps, 10000) && count(run.controlBps, 9900)
      && count(run.requiredWorkCUw, Number.MAX_SAFE_INTEGER, 1) && count(run.completedWorkCUw, run.requiredWorkCUw)
      && count(run.requiredMlStaff, Number.MAX_SAFE_INTEGER, 1) && count(run.completedMlStaff, run.requiredMlStaff), 'Sandbox work exceeds the frozen plan.');
    checkFee(ledger.get(run.feeFactId), run.feeFactId, run.id, run.companyId, run.startedWeek, run.feeCents);
    const attempt = JSON.stringify([run.companyId, run.modelFingerprint, run.environmentId, run.reviewLevel]);
    check(!attempts.has(attempt), 'Sandbox repeated the same model fingerprint and review level.');
    attempts.add(attempt);
    const nextTotal = (total.get(run.companyId) ?? 0) + 1;
    check(nextTotal <= SANDBOX_RULES.maxRunsPerCompany, 'Sandbox archive exceeds the company limit.');
    total.set(run.companyId, nextTotal);
    const worked = run.completedWorkCUw === run.requiredWorkCUw && run.completedMlStaff === run.requiredMlStaff;
    assertLabCancellation(state, run);
    if (run.status === 'complete') {
      check(worked && count(run.completedWeek, state.week, run.startedWeek)
        && canonicalEqual(run.result, sandboxCaseResult(run, key => drawOnce(state.seed, 'lab:' + key))), 'Completed sandbox result differs from its frozen cases.');
    } else {
      check((run.status === 'running' || run.status === 'paused' || run.status === 'cancelled') && !worked && run.result === null && run.completedWeek === null
        && run.exportedPacketId === null, 'Unfinished sandbox already has a result or export.');
    }
    if (run.exportedPacketId !== null) {
      const packet = data.packets[run.exportedPacketId];
      check(run.result?.qualified && packet && !packet.parentPacketId && packet.sandboxExport?.runId === run.id, 'Sandbox export is missing its original reviewed packet.');
    }
  }
  for (const packet of cases) {
    const provenance = packet.sandboxExport;
    check((packet.catalogId === SANDBOX_DATA_CATALOG_ID) === (provenance !== undefined), 'Sandbox data has incomplete provenance.');
    if (!provenance) continue;
    const run = runs[provenance.runId], terms = run?.result?.qualified ? sandboxExportTerms(run) : null;
    const origin = run?.exportedPacketId ? data.packets[run.exportedPacketId] : undefined;
    const receipt = state.commandReceipts[provenance.commandId];
    check(terms && origin?.sandboxExport && run.companyId === packet.companyId && packet.companyId === origin.companyId
      && canonicalEqual(origin.sandboxExport, provenance) && run.completedWeek !== null && run.completedWeek < provenance.exportedWeek
      && count(provenance.exportedWeek, state.week, 1) && receipt?.status === 'accepted' && receipt.week === provenance.exportedWeek
      && id(origin.id) && origin.id === sandboxPacketId(provenance.commandId) && origin.purchaseFactId === sandboxExportFeeId(origin.id)
      && origin.purchasedWeek === provenance.exportedWeek && provenance.units === terms.units && provenance.qualityBps === terms.qualityBps
      && count(provenance.feeCents, Number.MAX_SAFE_INTEGER, 1) && packet.rawUnits === terms.units
      && canonicalEqual(packet.sourceIds, [run.id]) && canonicalEqual(packet.rights, { hosted: true, weights: true, feedback: false }),
    'Sandbox data lost its fixed, once-paid export provenance.');
    if (packet.id !== origin.id) {
      const parent = packet.parentPacketId ? data.packets[packet.parentPacketId] : undefined;
      check(parent?.sandboxExport && canonicalEqual(parent.sandboxExport, provenance), 'Sandbox data revision has no matching original lineage.');
    }
    const coverage = sandboxExportCoverage(run);
    check(canonicalEqual(packet.coverageBps, coverage.coverageBps) && canonicalEqual(packet.advancedCoverageBps, coverage.advancedCoverageBps)
      && origin.qualityBps === provenance.qualityBps, 'Sandbox data changed measured quality or coverage.');
    checkFee(ledger.get(origin.purchaseFactId), origin.purchaseFactId, origin.id, run.companyId, provenance.exportedWeek, provenance.feeCents);
    if (packet.prepared) check(Object.values(data.preparationJobs).some(job => job.packetId === packet.id && job.companyId === packet.companyId
      && job.status === 'complete') && packet.readyUnits === packet.rawUnits, 'Sandbox data entered training before preparation.');
  }
}
