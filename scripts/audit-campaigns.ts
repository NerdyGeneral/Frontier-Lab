/** node --import tsx scripts/audit-campaigns.ts garage [seed] */
import assert from 'node:assert/strict';
import { CONTENT } from '../src/content/catalog';
import { createInitialState, advanceWeek } from '../src/core/engine';
import type { CampaignOrigin } from '../src/contracts/wave4-campaign';
import { RESOURCE_SCALE as U } from '../src/contracts/types';
import { NaturalBusinessCampaign } from '../tests/fixtures/wave5-business';
import { prepare, invest } from './audit-investments';

const origin = process.argv[2] as CampaignOrigin, seed = process.argv[3] ?? CONTENT.opening.seed;
assert.ok(['garage', 'consultancy', 'university'].includes(origin));
const checkpoints = [52, 104, 260, 520];

class Campaign extends NaturalBusinessCampaign {
  startCash = this.cash;
  times: number[] = [];
  arrears = 0;
  worstService = 10000;
  constructor(readonly path: string) {
    super(createInitialState({ ...CONTENT, opening: { ...CONTENT.opening, seed } }, origin, { housekeepingOn: true }), 'audit');
    this.incidentResponse = 'compensate';
  }
  report() {
    const shares: Record<string, number> = {};
    for (const cohort of this.state.slices.markets.cohorts) shares[cohort.companyId] = (shares[cohort.companyId] ?? 0) + cohort.count;
    const total = Object.values(shares).reduce((a,b) => a + b, 0), paid = shares[this.state.playerCompanyId] ?? 0;
    const sorted = this.times.slice().sort((a,b) => a-b);
    const pct = (p: number) => Math.round(sorted[Math.floor((sorted.length-1)*p)] * 10) / 10;
    const survivors = Object.values(this.state.slices.markets.rivals).filter(r=>!this.state.slices.company.companies[r.companyId].bankruptWeek).map(r=>r.companyId);
    console.log(JSON.stringify({ origin, seed, survivors, path: this.path, week: this.week, cash: this.cash, net: this.cash - this.startCash,
      minimum: this.minimumCashCents, arrears: this.arrears, failed: this.company.bankruptWeek ?? null,
      weeklyProfit: this.company.lastWeek.revenueCents - this.company.lastWeek.operatingExpenseCents, worstService: this.worstService,
      paid, total, shares, rivals: this.state.slices.markets.activeRivalIds.length, rentedCU: this.fleet.cloudCU/U,
      commands: this.commands.length, p50: pct(.5), p95: pct(.95) }));
    this.times = [];
  }
  override step(n = 1) {
    for (let i=0; i<n; i++) {
      const start = performance.now();
      try { super.step(); } catch (err) {
        if (!this.company.arrearsCents) throw err;
        this.arrears ||= this.week;
        this.minimumCashCents = 0;
      }
      this.times.push(performance.now() - start);
      for (const p of this.offers()) {
        const u = this.state.slices.products.lastUsage[p.id];
        if (u?.paidAccounts) this.worstService = Math.min(this.worstService, u.fulfillmentBps);
      }
      if (checkpoints.includes(this.week)) this.report();
      if (this.arrears) throw new Error('arrears');
    }
    return this;
  }
  run() {
    if (this.path === 'standard' || ['automated','conservative','growth'].includes(this.path) || this.path === 'stress') {
      const packetId = CONTENT.starterData.id;
      this.queue({ kind: 'prepare_data', packetId });
      this.queue({ kind: 'allocate_compute', serving: 0, development: 4 * U, research: 0 });
      this.until(state => state.slices.data.packets[packetId].prepared, 5);
      const modelId = this.train({ baseModelId: CONTENT.seedModel.id, packetId });
      this.evaluate(modelId, 'basic-conversation-1');
      this.queue({ kind: 'deploy_product', modelId, priceCents: this.path === 'stress' ? 10000 : 1200, allowance: 100 });
      this.queue({ kind: 'allocate_compute', serving: 4 * U, development: 0, research: 0 });
      this.until(() => this.offers().some(p => p.status === 'active'), 8);
      if (['automated','conservative','growth'].includes(this.path)) this.queue({ kind: 'set_operating_rules', rules:
        { preset: this.path === 'conservative' ? 'conservative' : this.path==='growth' ? 'growth' : 'balanced', rent: true, release: true, protect: true, reserveCents: 500000, ceilingCU: 64 } });
      else this.autoCapacity = true;
    } else {
      const opening = prepare(this);
      invest(this, this.path, opening);
    }
    this.step(520 - this.week);
  }
  recover() {
    while (this.week < 520 && !this.company.bankruptWeek) {
      const result = advanceWeek(this.state);
      assert.ok(result.accepted, result.reason?.message);
      this.state = result.state;
      if (checkpoints.includes(this.week)) this.report();
    }
    if (!checkpoints.includes(this.week)) this.report();
  }
}
for (const path of process.argv.length > 4 ? process.argv.slice(4) : ['standard','premium30','expanded-hosted','api','automated','stress']) {
  const lab = new Campaign(path);
  try { lab.run(); } catch(e) { if (lab.arrears) lab.recover(); else throw e; }
}
