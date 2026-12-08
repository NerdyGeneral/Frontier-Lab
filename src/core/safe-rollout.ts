import { SAFE_ROLLOUT_RULES as RULES } from '../content/safe-rollout';
import { CANARY_RULES } from '../content/wave27-canary';
import type { CommandPayload, CommandQuote, GameCommand, GameContent, GameState, Rejection } from '../contracts/types';
import type { CanaryRelease } from '../contracts/wave27-canary';
import type { PreparedRelease } from '../contracts/wave9-releases';
import type { ReleaseRehearsal } from '../contracts/wave9-rehearsals';
import { DEFAULT_FEATURES } from '../content/wave2-market';
import { canaryUnsupportedReason } from '../modules/release-canary';
import { requestMeter } from '../modules/product-models';
import { hasResearch } from '../modules/research';
import { checkedAdd } from './math';

/** Where a safe rollout is. `stopped` and `switched` are final. */
export type SafeRolloutStage = 'rehearsal' | 'preparing' | 'live-test' | 'switching' | 'switched' | 'stopped';

export interface SafeRolloutStatus {
  rehearsalId: string; productId: string; sourceModelId: string; candidateModelId: string;
  stage: SafeRolloutStage;
  /** Whether the lab still carries this rollout forward by itself. */
  automatic: boolean;
  /** Why it stopped, or what it is waiting for, in plain words. */
  note: string;
  /** Whether the live test runs (false when it is skipped, with `liveTestNote` saying why). */
  liveTest: boolean; liveTestNote: string | null;
  release: PreparedRelease | null; canary: CanaryRelease | null;
}

type Admit = (command: GameCommand) => { quote?: CommandQuote; rejection?: Rejection };
type Notify = (companyId: string, message: string) => void;

const modelName = (state: Readonly<GameState>, modelId: string) => state.slices.models.versions[modelId]?.name ?? 'the new model';
const productName = (state: Readonly<GameState>, productId: string) => state.slices.products.offers[productId]?.name ?? 'the offer';

/** The rehearsal's verdict once its results are available: the candidate passes unless it gives
 * clearly fewer useful answers or clearly more confident errors than the current model. */
export function rehearsalVerdict(state: Readonly<GameState>, rehearsal: ReleaseRehearsal): { passed: boolean; reason: string } | null {
  const source = rehearsal.arms.source.outcomes, candidate = rehearsal.arms.candidate.outcomes;
  if (rehearsal.status !== 'complete' || !source || !candidate) return null;
  const current = modelName(state, rehearsal.sourceModelId), next = modelName(state, rehearsal.candidateModelId);
  if (source.useful - candidate.useful >= RULES.rehearsalToleranceCases)
    return { passed: false, reason: `${next} gave ${candidate.useful} useful answers of ${candidate.cases} against ${source.useful} for ${current}.` };
  if (candidate.confidentError - source.confidentError >= RULES.rehearsalToleranceCases)
    return { passed: false, reason: `${next} made ${candidate.confidentError} confident errors in ${candidate.cases} cases against ${source.confidentError} for ${current}.` };
  return { passed: true, reason: `${next} gave ${candidate.useful} useful answers of ${candidate.cases} (${current}: ${source.useful}) and ${candidate.confidentError} confident errors (${current}: ${source.confidentError}).` };
}

/** Why the live test is skipped for this offer, or null when it runs. */
export function liveTestSkipReason(state: Readonly<GameState>, companyId: string, productId: string, candidateModelId: string): string | null {
  if (!hasResearch(state, companyId, CANARY_RULES.requiredResearch)) return 'Research Release telemetry (S3) to add a live test on paid requests.';
  const unsupported = canaryUnsupportedReason(state, productId); if (unsupported) return unsupported.message;
  const product = state.slices.products.offers[productId], candidate = state.slices.models.versions[candidateModelId];
  if (!product || !candidate) return 'The offer or the new model is no longer available.';
  if (RULES.liveTestBudgetCUw < RULES.liveTestSampleFloor * requestMeter(candidate, product.features ?? DEFAULT_FEATURES).work) return 'The new model needs more work per request than a live test allows.';
  return null;
}

function latestRelease(state: Readonly<GameState>, rehearsal: ReleaseRehearsal): PreparedRelease | null {
  return Object.values(state.slices.products.preparedReleases ?? {}).filter(item => item.rehearsalId === rehearsal.id)
    .sort((a, b) => b.startedWeek - a.startedWeek || b.id.localeCompare(a.id))[0] ?? null;
}
function canaryFor(state: Readonly<GameState>, release: PreparedRelease | null): CanaryRelease | null {
  return release ? Object.values(state.slices.products.canaryReleases ?? {}).find(item => item.releaseId === release.id) ?? null : null;
}

/** Read-only: where one safe rollout stands. Null for a comparison started on its own. */
export function getSafeRolloutStatus(state: Readonly<GameState>, rehearsal: ReleaseRehearsal): SafeRolloutStatus | null {
  const release = latestRelease(state, rehearsal), canary = canaryFor(state, release);
  if (!rehearsal.autoAdvance && !release) return null;
  const skip = liveTestSkipReason(state, rehearsal.companyId, rehearsal.productId, rehearsal.candidateModelId);
  const base = { rehearsalId: rehearsal.id, productId: rehearsal.productId, sourceModelId: rehearsal.sourceModelId, candidateModelId: rehearsal.candidateModelId,
    automatic: rehearsal.autoAdvance, liveTest: canary !== null || !skip, liveTestNote: canary ? null : skip, release, canary };
  if (rehearsal.status !== 'complete') return { ...base, stage: 'rehearsal', note: rehearsal.paused ? 'The rehearsal is paused.' : rehearsal.lastBottleneck || 'Rehearsal running.' };
  const verdict = rehearsalVerdict(state, rehearsal)!;
  if (!release) return verdict.passed ? { ...base, stage: 'preparing', note: 'Rehearsal passed. ' + verdict.reason }
    : { ...base, stage: 'stopped', note: 'Stopped after the rehearsal: ' + verdict.reason };
  if (release.status === 'released') return { ...base, stage: 'switched', note: `Switched in week ${release.releasedWeek}. The previous model can be restored until week ${release.rollbackExpiresWeek}.` };
  if (release.status === 'discarded') return { ...base, stage: 'stopped', note: canary?.status === 'stopped' ? 'Stopped during the live test: ' + canary.lastMessage : release.lastBottleneck || 'The prepared switch was discarded.' };
  if (release.status === 'scheduled') return { ...base, stage: 'switching', note: `Switches in week ${release.cutoverWeek}.` };
  if (release.status === 'preparing') return { ...base, stage: 'preparing', note: release.paused ? 'Preparation is paused.' : release.lastBottleneck || 'Preparing the switch.' };
  if (canary && (canary.status === 'scheduled' || canary.status === 'collecting')) return { ...base, stage: 'live-test', note: canary.lastMessage };
  if (canary?.status === 'stopped') return { ...base, stage: 'stopped', note: 'Stopped during the live test: ' + canary.lastMessage };
  return { ...base, stage: canary?.status === 'qualified' || skip ? 'switching' : 'live-test', note: canary?.status === 'qualified' ? 'The live test passed.' : 'The switch is prepared.' };
}

/** The safe rollout of an offer that is still under way, if any. */
export function activeSafeRollout(state: Readonly<GameState>, productId: string): SafeRolloutStatus | null {
  const rehearsals = Object.values(state.slices.products.releaseRehearsals ?? {}).filter(item => item.productId === productId && item.autoAdvance)
    .sort((a, b) => b.startedWeek - a.startedWeek || b.id.localeCompare(a.id));
  for (const rehearsal of rehearsals) {
    const status = getSafeRolloutStatus(state, rehearsal);
    if (status && status.stage !== 'stopped' && status.stage !== 'switched') return status;
  }
  return null;
}

/** Commands this company already has queued for the offer or its prepared switch. */
function hasQueuedStep(state: Readonly<GameState>, companyId: string, productId: string, release: PreparedRelease | null): boolean {
  return state.queuedCommands.some(command => command.companyId === companyId && (
    (command.payload.kind === 'start_prepared_release' && command.payload.productId === productId)
    || (release !== null && 'releaseId' in command.payload && command.payload.releaseId === release.id)));
}

/** Safe rollouts, for every company under the same rule. Called by the engine after the weekly
 * phases, like automatic evaluation: each rollout whose comparison was started with
 * `autoAdvance` queues its next step as the ordinary command for next week, admitted under the
 * ordinary rules. A passed rehearsal prepares the switch; a prepared switch starts a live test
 * when the company can run one, or switches; a passed live test switches; a stopped live test
 * (whose traffic has already returned to the current model) discards the prepared switch. A
 * failed rehearsal needs no step. A step the rules refuse stops the automation with its reason. */
export function advanceSafeRollouts(state: GameState, content: GameContent, admit: Admit, notify: Notify): void {
  void content;
  const week = state.week;
  const rehearsals = Object.values(state.slices.products.releaseRehearsals ?? {}).filter(item => item.autoAdvance).sort((a, b) => a.id.localeCompare(b.id));
  for (const rehearsal of rehearsals) {
    const status = getSafeRolloutStatus(state, rehearsal);
    if (!status) continue;
    const { companyId, productId, candidateModelId } = rehearsal;
    const offer = productName(state, productId), candidate = modelName(state, candidateModelId), current = modelName(state, rehearsal.sourceModelId);
    const release = status.release, canary = status.canary;
    const queue = (payload: CommandPayload, message: string): void => {
      if (hasQueuedStep(state, companyId, productId, release)) return;
      const stop = (reason: string) => {
        rehearsal.autoAdvance = false;
        notify(companyId, `Safe rollout of ${candidate} on ${offer} paused: ${reason} ${current} keeps serving. Choose the change again in Offers to continue.`);
      };
      if (state.queuedCommands.length >= 128) return;
      const command: GameCommand = { id: 'safe-rollout-' + state.nextId, companyId, issuedForWeek: week + 1, payload };
      const result = admit(command);
      if (result.rejection?.code === 'ALREADY_ACTIVE') return; // Another queued change for this offer applies first.
      if (result.rejection || !result.quote) { stop(result.rejection?.message ?? 'The next step could not be admitted.'); return; }
      command.reservedCents = result.quote.payoffAfterBills ? 0 : result.quote.upfrontCostCents;
      state.nextId = checkedAdd(state.nextId, 1);
      state.queuedCommands.push(command);
      notify(companyId, message);
    };
    if (status.stage === 'switched') {
      if (release?.releasedWeek === week) notify(companyId, `Safe rollout complete: ${offer} now runs ${candidate}. ${current} can be restored until week ${release.rollbackExpiresWeek}.`);
      continue;
    }
    if (status.stage === 'stopped') {
      if (!release && rehearsal.availableWeek === week) notify(companyId, `Safe rollout of ${candidate} on ${offer} stopped after the rehearsal. ${rehearsalVerdict(state, rehearsal)!.reason} ${current} keeps serving.`);
      if (release?.status === 'ready' && canary?.status === 'stopped') queue({ kind: 'discard_prepared_release', releaseId: release.id },
        `Safe rollout of ${candidate} on ${offer} stopped during the live test. ${canary.lastMessage} ${current} keeps serving; the prepared switch is discarded.`);
      continue;
    }
    if (status.stage === 'rehearsal' || status.stage === 'switching' && release?.status === 'scheduled') continue;
    if (status.stage === 'preparing') {
      if (release) continue;
      queue({ kind: 'start_prepared_release', productId, candidateModelId }, `Safe rollout: ${candidate} passed the rehearsal on ${offer}. ${rehearsalVerdict(state, rehearsal)!.reason} Preparing the switch.`);
      continue;
    }
    if (!release || release.status !== 'ready' || release.availableWeek === null || release.availableWeek > week) continue;
    if (status.stage === 'live-test') {
      if (canary) continue;
      queue({ kind: 'start_release_canary', releaseId: release.id, shareBps: RULES.liveTestShareBps, sampleFloor: RULES.liveTestSampleFloor, budgetCUw: RULES.liveTestBudgetCUw },
        `Safe rollout: the switch to ${candidate} on ${offer} is prepared. A live test on ${RULES.liveTestShareBps / 100}% of paid requests starts next week; ${current} keeps the rest.`);
      continue;
    }
    queue({ kind: 'promote_prepared_release', releaseId: release.id }, canary?.status === 'qualified'
      ? `Safe rollout: ${candidate} passed the live test on ${offer}. It switches next week.`
      : `Safe rollout: the switch to ${candidate} on ${offer} is prepared. It switches next week. ${status.liveTestNote ?? ''}`.trim());

  }
}
