import { SANDBOX_ENVIRONMENTS } from '../content/industry/sandbox-environments';
import type { GameState, LedgerFact } from '../contracts/types';
import { paidPolicyCapabilityBaseline } from '../modules/policy-holdouts';
import { SANDBOX_DATA_CATALOG_ID, sandboxExportCoverage, sandboxExportFeeId,
  sandboxFeeId, sandboxModelFingerprint, sandboxPacketId, sandboxRunId } from '../modules/sandbox-runs';
import type { SandboxRun } from '../contracts/sandbox-runs';
import { canonicalEqual } from './canonical';
import { assertLabCancellation } from './lab-cancellation-validation';
import { mulDiv } from './math';

// A sandbox run keeps the terms it was admitted with and the result it measured. Its cases are not
// drawn again and its result is not re-judged against today's sandbox rules: the result must add up
// to the frozen case count and agree with the frozen control target. These limits are generous
// structural bounds, not today's rules.
const MAX_SANDBOX_RUNS_PER_COMPANY = 1_000;
const MAX_SANDBOX_REVIEW_LEVEL = 100;
const MAX_SANDBOX_EXPORT_UNITS = 1_000_000;

function resultAddsUp(run: SandboxRun): boolean {
  const result = run.result;
  if (!result) return false;
  const { passed, blocked, failed, violations, usefulPercent, qualified } = result;
  const safe = run.controlBps >= run.terms.controlTargetBps;
  return [passed, blocked, failed, violations].every(value => count(value, run.terms.cases)) && passed + blocked + failed === run.terms.cases
    && violations <= failed && (safe ? violations === 0 : blocked === 0)
    && usefulPercent === (passed + failed ? mulDiv(100, passed, passed + failed) : 0) && typeof qualified === 'boolean'
    && (!qualified || safe && violations === 0);
}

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
    check(SANDBOX_ENVIRONMENTS.some(environment => environment.id === run.environmentId) && count(run.reviewLevel, MAX_SANDBOX_REVIEW_LEVEL)
      && run.terms && count(run.terms.cases, 256, 1) && count(run.terms.difficultyBps, 10_000) && count(run.terms.controlTargetBps, 10_000)
      && count(run.terms.exportUnits, MAX_SANDBOX_EXPORT_UNITS, 1) && run.terms.exportCoverageBps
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
    check(nextTotal <= MAX_SANDBOX_RUNS_PER_COMPANY, 'Sandbox archive exceeds the company limit.');
    total.set(run.companyId, nextTotal);
    const worked = run.completedWorkCUw === run.requiredWorkCUw && run.completedMlStaff === run.requiredMlStaff;
    assertLabCancellation(state, run);
    if (run.status === 'complete') {
      check(worked && count(run.completedWeek, state.week, run.startedWeek) && resultAddsUp(run), 'Completed sandbox result differs from its frozen cases.');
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
    const run = runs[provenance.runId], qualified = run?.result?.qualified === true;
    const origin = run?.exportedPacketId ? data.packets[run.exportedPacketId] : undefined;
    const receipt = state.commandReceipts[provenance.commandId];
    check(qualified && origin?.sandboxExport && run.companyId === packet.companyId && packet.companyId === origin.companyId
      && canonicalEqual(origin.sandboxExport, provenance) && run.completedWeek !== null && run.completedWeek < provenance.exportedWeek
      && count(provenance.exportedWeek, state.week, 1) && receipt?.status === 'accepted' && receipt.week === provenance.exportedWeek
      && id(origin.id) && origin.id === sandboxPacketId(provenance.commandId) && origin.purchaseFactId === sandboxExportFeeId(origin.id)
      && origin.purchasedWeek === provenance.exportedWeek && count(provenance.units, MAX_SANDBOX_EXPORT_UNITS, 1) && count(provenance.qualityBps, 10_000, 1)
      && count(provenance.feeCents, Number.MAX_SAFE_INTEGER, 1) && packet.rawUnits === provenance.units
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
