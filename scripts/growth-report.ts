/**
 * Play a long scripted campaign and print a markdown report of what grows.
 *
 *   FRONTIER_ENGINE_STRICT=0 node --import tsx scripts/growth-report.ts [weeks] [sampleEvery]
 *
 * The bot (tests/helpers/campaign-bot.ts) issues ordinary player commands only.
 * Use FRONTIER_ENGINE_STRICT=0, the mode the real game runs in; strict mode
 * re-validates every state and makes ticks several times slower.
 */
import { CampaignBot, type BotRun, type RecordSize, type WeekSample } from '../tests/helpers/campaign-bot';

const weeks = Number(process.argv[2] ?? 1000);
const sampleEvery = Number(process.argv[3] ?? 25);
const kb = (bytes: number) => (bytes / 1024).toFixed(0);
const dollars = (cents: number) => '$' + Math.round(cents / 100).toLocaleString('en-US');

const bot = new CampaignBot({
  sampleEvery,
  onSample: sample => process.stderr.write(`week ${sample.week}: tick ${sample.tickMs.toFixed(0)} ms CPU (${sample.wallTickMs.toFixed(0)} ms wall), save ${kb(sample.saveChars)} KB (${kb(sample.saveGzipBytes)} KB gzipped), cash ${dollars(sample.cashCents)}\n`),
});
const started = performance.now();
const run = bot.play(weeks);
const seconds = (performance.now() - started) / 1000;
console.log(report(run, seconds));

/** Growth per 100 weeks of a series, by least squares over the second half of the run. */
function ratePer100(points: { week: number; size: number }[]): number {
  const tail = points.slice(Math.floor(points.length / 2));
  if (tail.length < 2) return 0;
  const mx = tail.reduce((s, p) => s + p.week, 0) / tail.length, my = tail.reduce((s, p) => s + p.size, 0) / tail.length;
  const num = tail.reduce((s, p) => s + (p.week - mx) * (p.size - my), 0), den = tail.reduce((s, p) => s + (p.week - mx) ** 2, 0);
  return den ? 100 * num / den : 0;
}

function series(samples: WeekSample[], pick: (sample: WeekSample) => RecordSize[]): Map<string, { week: number; size: number }[]> {
  const all = new Map<string, { week: number; size: number }[]>();
  for (const sample of samples) for (const item of pick(sample)) {
    const list = all.get(item.path) ?? [];
    list.push({ week: sample.week, size: item.size });
    all.set(item.path, list);
  }
  return all;
}

function growthTable(samples: WeekSample[], pick: (sample: WeekSample) => RecordSize[], heading: string): string {
  const last = samples.at(-1)!;
  const rows = [...series(samples, pick)]
    .map(([path, points]) => {
      const final = points.at(-1)!;
      const lastSeen = final.week === last.week;
      const rate = ratePer100(points);
      // Unbounded: still present at the end, still rising over the second half, and never flat at a cap.
      const tail = points.slice(Math.floor(points.length / 2));
      const flat = tail.length > 2 && tail.every(p => p.size === tail[0].size);
      return { path, final: final.size, rate, verdict: !lastSeen ? 'left the top list' : flat ? 'capped/flat' : rate > 0.5 ? 'growing' : rate < -0.5 ? 'shrinking' : 'steady' };
    })
    .filter(row => row.final >= 50)
    .sort((a, b) => b.rate - a.rate || b.final - a.final)
    .slice(0, 25);
  const lines = [`### ${heading}`, '', '| Rank | Path | Entries at end | Growth per 100 weeks (2nd half) | Verdict |', '|---:|---|---:|---:|---|'];
  rows.forEach((row, index) => lines.push(`| ${index + 1} | \`${row.path}\` | ${row.final.toLocaleString('en-US')} | ${row.rate.toFixed(0)} | ${row.verdict} |`));
  return lines.join('\n');
}

function report(run: BotRun, seconds: number): string {
  const out: string[] = [];
  const samples = run.samples;
  out.push(`# Frontier Lab growth report`, '');
  out.push(`Scripted campaign of ${run.weeksPlayed} weeks from a fresh garage start (release rules), engine strict mode ${process.env.FRONTIER_ENGINE_STRICT === '1' ? 'on' : 'off'}, played in ${seconds.toFixed(0)} s.`);
  out.push(run.stopped ? `Stopped early at week ${run.stopped.week}: ${run.stopped.reason}.` : 'The company stayed solvent for the whole run.');
  out.push(`Cash crises: ${run.crises}, emergency loans: ${run.loans}, weeks finished by recovery: ${run.recoveredWeeks}, lowest cash: ${dollars(run.minimumCashCents)}.`, '');
  out.push('## Over time', '');
  out.push('| Week | Tick CPU ms (median) | Tick wall ms (median) | Save KB raw | Save KB gzipped | Cash | Revenue/wk | Staff | Products | Receipts | Journal | Ledger | Reports | Models | Queued | Three largest records |');
  out.push('|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---|');
  for (const s of samples) {
    const top = s.largestRecords.slice(0, 3).map(r => `\`${r.path}\` ${r.size}`).join(', ');
    out.push(`| ${s.week} | ${s.tickMs.toFixed(0)} | ${s.wallTickMs.toFixed(0)} | ${kb(s.saveChars)} | ${kb(s.saveGzipBytes)} | ${dollars(s.cashCents)} | ${dollars(s.revenueCents)} | ${s.staff} | ${s.activeProducts} | ${s.counts.commandReceipts} | ${s.counts.journal} | ${s.counts.ledger} | ${s.counts.reports} | ${s.counts.modelVersions} | ${s.counts.queuedCommands} | ${top} |`);
  }
  const last = samples.at(-1);
  if (last) {
    out.push('', `## Largest records at week ${last.week}`, '', '| Path | Keys/elements |', '|---|---:|');
    for (const r of last.largestRecords) out.push(`| \`${r.path}\` | ${r.size.toLocaleString('en-US')} |`);
    out.push('', `## Largest record patterns at week ${last.week} (ids replaced by \`*\`, summed over instances)`, '', '| Pattern | Total entries |', '|---|---:|');
    for (const r of last.largestPatterns.slice(0, 25)) out.push(`| \`${r.path}\` | ${r.size.toLocaleString('en-US')} |`);
    const first = samples[0];
    out.push('', '## Serialized size by section (characters of JSON)', '', `| Section | Week ${first.week} | Week ${last.week} | Growth per 100 weeks (2nd half) |`, '|---|---:|---:|---:|');
    const sections = Object.keys(last.sectionChars).sort((a, b) => last.sectionChars[b] - last.sectionChars[a]);
    for (const key of sections) {
      const points = samples.map(s => ({ week: s.week, size: s.sectionChars[key] ?? 0 }));
      out.push(`| \`${key}\` | ${(first.sectionChars[key] ?? 0).toLocaleString('en-US')} | ${last.sectionChars[key].toLocaleString('en-US')} | ${ratePer100(points).toFixed(0)} |`);
    }
    out.push('', '## What grows without bound', '');
    out.push('Ranked by growth over the second half of the run (least-squares slope of the samples from week ${Math.round(samples[Math.floor(samples.length / 2)].week)} on). "capped/flat" means the record stopped growing (a cap is already in place); "growing" records have no visible bound; "left the top list" means it was no longer among the largest records sampled.', '');
    out.push(growthTable(samples, s => s.largestPatterns, 'By path pattern (total entries across instances)'), '');
    out.push(growthTable(samples, s => s.largestRecords, 'Single records'), '');
  }
  out.push('## Systems the bot exercised', '', '| System | Previews | Refused at preview | Submitted | Applied | Cancelled at apply |', '|---|---:|---:|---:|---:|---:|');
  for (const [name, s] of Object.entries(run.systems).sort()) out.push(`| ${name} | ${s.previews} | ${s.previewRejected} | ${s.submitted} | ${s.applied} | ${s.failed} |`);
  out.push('', '### Commands applied by kind', '', '| Command | Applied |', '|---|---:|');
  for (const [kind, n] of Object.entries(run.appliedByKind).sort((a, b) => b[1] - a[1])) out.push(`| ${kind} | ${n} |`);
  out.push('', '### Most common refusals', '');
  for (const [message, n] of Object.entries(run.rejections).sort((a, b) => b[1] - a[1]).slice(0, 25)) out.push(`- ${n} × ${message}`);
  return out.join('\n');
}
