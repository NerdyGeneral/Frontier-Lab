import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

/** Re-run the identical garage playbook against a local checkout of the published patch. */
export function measureExpansionBaseline(releasedRoot: string, projectRoot: string): { rawBytes: number; normalizedBytes: number; meanCpuMs: number } {
  const baselineRoot = resolve(releasedRoot);
  const baselinePackage = JSON.parse(readFileSync(join(baselineRoot, 'package.json'), 'utf8'));
  assert.equal(baselinePackage.version, '1.0.0-alpha.10.1', 'Use the released alpha.10.1 checkout for comparison.');
  const work = mkdtempSync(join(tmpdir(), 'frontier-lab-expansion-baseline-'));
  try {
    const fixtures = join(work, 'tests', 'fixtures');
    mkdirSync(fixtures, { recursive: true });
    symlinkSync(join(baselineRoot, 'src'), join(work, 'src'), 'dir');
    symlinkSync(join(baselineRoot, 'tests', 'fixtures', 'wave5-business.ts'), join(fixtures, 'wave5-business.ts'));
    symlinkSync(join(projectRoot, 'node_modules'), join(work, 'node_modules'), 'dir');
    copyFileSync(join(projectRoot, 'tests', 'fixtures', 'expansion11-campaign.ts'), join(fixtures, 'expansion11-campaign.ts'));
    writeFileSync(join(work, 'package.json'), '{"type":"module"}\n');
    const entry = join(work, 'measure.mts');
    writeFileSync(entry, `import { serializeState } from './src/core/snapshot.ts';
import { playExpansionCampaign } from './tests/fixtures/expansion11-campaign.ts';
const run = playExpansionCampaign();
const weeks = run.cpuTickMs.slice(199);
const save = serializeState(run.state);
console.log(JSON.stringify({ rawBytes: Buffer.byteLength(save), normalizedBytes: Buffer.byteLength(JSON.stringify(JSON.parse(save))), meanCpuMs: weeks.reduce((sum, elapsed) => sum + elapsed, 0) / weeks.length }));
`);
    const result = spawnSync(process.execPath, ['--import', 'tsx', entry], {
      cwd: work, env: { ...process.env, FRONTIER_ENGINE_STRICT: '0' }, encoding: 'utf8',
    });
    if (result.error) throw result.error;
    assert.equal(result.status, 0, result.stderr);
    return JSON.parse(result.stdout.trim());
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
}
