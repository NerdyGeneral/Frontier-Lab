import assert from 'node:assert/strict';
import { CONTENT } from '../../src/content/catalog';
import type { GameState } from '../../src/contracts/types';
import { advanceWeek, validateState } from '../../src/core/engine';
import { canonicalStateHash } from '../../src/core/canonical';
import { deserializeState, serializeState } from '../../src/core/snapshot';
import { CampaignBot, median, type BotRun } from './campaign-bot';

/**
 * Budgets for a long scripted campaign. Each asserted value is one the engine
 * meets today with headroom; the comment beside it gives the target we want once
 * the growing records are capped. Tighten an asserted value toward its target as
 * caps land.
 */
// Gzipped save. Target: 400 KB (met: the bot's week-1,000 save measured 80 KB gzipped, 1.24 MB raw).
export const SAVE_GZIP_BUDGET_BYTES = 400 * 1024;
// Keys or elements in any single record. Target: 5,000 (met: largest is commandReceipts, 1,687 at week 1,000).
export const RECORD_SIZE_BUDGET = 5_000;
// Median weekly tick in the game's normal (non-strict) mode, as the median of the
// sample windows' medians. Target: 150 ms (NOT met: 223 ms over a 1,000-week run,
// late windows up to 290 ms, on a shared machine). Asserted at 280 ms (about 25%
// headroom), times a multiple for a busy machine; lower both toward the target as
// ticks get cheaper.
//
// Ticks are measured in CPU time (user + system), not wall time, so other processes
// on the machine barely move the number. Over 150 weeks on four cores the median was
// 73 ms CPU / 70 ms wall with the machine nearly idle, and 96 ms CPU / 216 ms wall
// with six busy processes competing: wall time tripled, CPU time rose about 30%
// (shared caches and clocks). The multiple covers that remaining rise.
export const MEDIAN_TICK_BUDGET_MS = 280;
export const BUSY_MACHINE_MULTIPLE = 1.5;

export interface BudgetRun { run: BotRun; invalidWeeks: number[] }

/**
 * Play the default bot for `weeks` in the engine mode the real game uses
 * (non-strict), with weekly recovery off so a week that cannot finish stops the
 * run instead of silently cancelling commands. Every week's state is validated.
 */
export function playBudgetCampaign(weeks: number, sampleEvery = 50): BudgetRun {
  const strict = process.env.FRONTIER_ENGINE_STRICT;
  process.env.FRONTIER_ENGINE_STRICT = '0';
  const invalidWeeks: number[] = [];
  try {
    const bot = new CampaignBot({ sampleEvery, recover: false, onWeek: state => { if (validateState(state, CONTENT).length) invalidWeeks.push(state.week); } });
    return { run: bot.play(weeks), invalidWeeks };
  } finally {
    if (strict === undefined) delete process.env.FRONTIER_ENGINE_STRICT; else process.env.FRONTIER_ENGINE_STRICT = strict;
  }
}

export function assertCampaignBudgets({ run, invalidWeeks }: BudgetRun, weeks: number): void {
  assert.equal(run.stopped, undefined, `The campaign stopped early: ${JSON.stringify(run.stopped)}`);
  assert.equal(run.weeksPlayed, weeks);
  assert.equal(run.bankruptWeek, undefined);
  assert.deepEqual(invalidWeeks, [], 'Every week must pass validateState.');
  assert.ok(run.samples.length > 0);
  for (const sample of run.samples) {
    assert.ok(sample.saveChars > 0, `Week ${sample.week}: the state could not be saved.`);
    assert.ok(sample.saveGzipBytes <= SAVE_GZIP_BUDGET_BYTES, `Week ${sample.week}: gzipped save is ${sample.saveGzipBytes} bytes, budget ${SAVE_GZIP_BUDGET_BYTES}.`);
    const largest = sample.largestRecords[0];
    assert.ok(largest.size <= RECORD_SIZE_BUDGET, `Week ${sample.week}: ${largest.path} holds ${largest.size} entries, budget ${RECORD_SIZE_BUDGET}.`);
  }
  // Timing: the median of the sample windows' medians, so one slow window on a busy machine does not fail the run.
  const tick = median(run.samples.map(sample => sample.tickMs));
  assert.ok(tick <= MEDIAN_TICK_BUDGET_MS * BUSY_MACHINE_MULTIPLE, `Median weekly tick ${tick.toFixed(0)} ms of CPU time exceeds ${MEDIAN_TICK_BUDGET_MS} ms × ${BUSY_MACHINE_MULTIPLE}.`);
}

/** A save/load round trip reproduces the state exactly, and the next week is identical from both. */
export function assertRoundTrip(state: GameState): void {
  const loaded = deserializeState(serializeState(state, CONTENT), CONTENT);
  assert.ok(loaded.ok, loaded.ok ? '' : loaded.error);
  assert.equal(canonicalStateHash(loaded.state), canonicalStateHash(state));
  assert.deepEqual(loaded.state, state);
  const fromLive = advanceWeek(state, CONTENT, undefined, { recover: false }), fromSave = advanceWeek(loaded.state, CONTENT, undefined, { recover: false });
  assert.ok(fromLive.accepted, fromLive.reason?.message);
  assert.ok(fromSave.accepted, fromSave.reason?.message);
  assert.equal(canonicalStateHash(fromSave.state), canonicalStateHash(fromLive.state));
  assert.deepEqual(fromSave.state, fromLive.state);
}
