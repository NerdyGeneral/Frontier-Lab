/** Repeatable campaign audit. Run with node --import tsx scripts/audit-economy.ts garage
 * Optional arguments after the origin select specific strategies. Money values are in cents. */
import assert from 'node:assert/strict';
import { NaturalBusinessCampaign } from '../tests/fixtures/wave5-business';
import { CONTENT } from '../src/content/catalog';
import { createInitialState } from '../src/core/engine';
import { RESOURCE_SCALE as U } from '../src/contracts/types';
import type { CampaignOrigin } from '../src/contracts/wave4-campaign';
import { paidServiceBps } from '../src/modules/tier-rules';

const checks = [52, 104, 260];
const strategies = ['mass', 'price10', 'standard', 'price13', 'price14', 'price15', 'price18', 'price21', 'price24', 'price30', 'starter', 'monthly', 'automatic', 'weekly', 'premium', 'api', 'api90', 'apiShock', 'enterprise', 'shock'];
class Audit extends NaturalBusinessCampaign {
  upgrades = 0;
  exits = 0;
  credits = 0;
  shortWeeks = 0;
  cashLow = Infinity;
  when = 0;
  productSales: Record<string, number> = {};
  researchAt = 0;
  openedAt: Record<string, number> = {};
  constructor(readonly origin: CampaignOrigin, readonly strategy: string, seed: string) {
    super(createInitialState({ ...CONTENT, opening: { ...CONTENT.opening, seed } }, origin, { housekeepingOn: true }), 'audit');
    this.incidentResponse = 'compensate';
  }
  override step(count = 1) {
    for (let i = 0; i < count; i++) {
      super.step();
      const { products, markets } = this.state.slices;
      let short = false;
      for (const p of this.offers()) {
        const u = products.lastUsage[p.id], m = markets.movements?.[p.id];
        if (p.status === 'active') this.openedAt[p.kind] ??= this.week;
        if (u?.week !== this.week) continue;
        if (u.paidAccounts && paidServiceBps(u) < 9500) short = true;
        this.productSales[p.kind] = (this.productSales[p.kind] ?? 0) + u.billedCents;
        this.upgrades += m?.upgraded ?? 0;
        this.exits += m?.lost ?? 0;
        this.credits += u.creditsCents;
      }
      if (short) this.shortWeeks++;
      if (this.cash < this.cashLow) { this.cashLow = this.cash; this.when = this.week; }
      if (checks.includes(this.week)) this.record('checkpoint');
    }
    return this;
  }
  record(status: string) {
    const { markets, products } = this.state.slices;
    const paid = markets.cohorts.filter(c => c.companyId === this.state.playerCompanyId);
    const count = (kind: string) => paid.reduce((n,c) => n + (products.offers[c.productId].kind === kind ? c.count : 0), 0);
    console.log(JSON.stringify({ origin: this.origin, strategy: this.strategy, status, week: this.week,
      cash: this.cash, min: Math.min(this.cash, this.cashLow), lowWeek: this.cash < this.cashLow ? this.week : this.when, income: this.company.lastWeek.revenueCents, expenses: this.company.lastWeek.operatingExpenseCents,
      chat: count('basic-chat'), api: count('developer-api'), business: count('business-docs'), starter: paid.reduce((n,c) => n + (c.starter ? c.count : 0), 0),
      sales: this.productSales, opened: this.openedAt, trust: markets.trustBps, upgrades: this.upgrades, lost: this.exits, credits: this.credits,
      cu: this.fleet.cloudCU / U, shortWeeks: this.shortWeeks, research: this.research.length, invest: this.researchAt,
      contracts: this.contractWeeks.length, actions: this.commands.length, endings: Object.keys(this.state.slices.campaign.endings) }));
  }
  run() {
    const strategy = this.strategy;
    const price = strategy === 'mass' ? 800 : strategy.startsWith('price') ? Number(strategy.slice(5)) * 100
      : ['monthly', 'automatic', 'weekly', 'starter'].includes(strategy) ? 1500 : ['premium', 'api', 'api90', 'apiShock', 'enterprise'].includes(strategy) ? 1800 : 1200;
    const packetId = CONTENT.starterData.id;
    this.queue({ kind: 'prepare_data', packetId });
    this.queue({ kind: 'allocate_compute', serving: 0, development: 4 * U, research: 0 });
    this.until(s => s.slices.data.packets[packetId].prepared, 5);
    const modelId = this.train({ baseModelId: CONTENT.seedModel.id, packetId });
    this.evaluate(modelId, 'basic-conversation-1');
    this.queue({ kind: 'deploy_product', modelId, priceCents: price, allowance: strategy === 'mass' ? 50 : 100 });
    this.queue({ kind: 'allocate_compute', serving: 4 * U, development: 0, research: 0 });
    this.until(() => this.offers().some(p => p.status === 'active'), 8);
    const productId = this.offers()[0].id;
    this.autoCapacity = true;
    if (['premium', 'api', 'api90', 'apiShock', 'enterprise'].includes(strategy)) this.invest(productId, modelId);
    const signup = { kind: 'set_offer_access', productId, trialLimit: null, starter: { weeklyPriceCents: 600, allowance: 20 } } as const;
    if (['starter', 'monthly', 'automatic', 'weekly'].includes(strategy)) this.queue(signup);
    while (this.week < 260) {
      if (this.week === 192 && ['api90', 'apiShock'].includes(strategy)) {
        this.queue({ kind: 'set_product_terms', productId: this.offers().find(p => p.kind === 'developer-api')!.id,
          priceCents: strategy === 'api90' ? 9000 : 100000, allowance: 600 });
      }
      if (strategy === 'shock' && this.week === 22) this.queue({ kind: 'set_product_terms', productId, priceCents: 10000, allowance: 100 });
      if (strategy === 'automatic' && this.week === 16) this.queue({ ...signup, autoInvite: true });
      if (this.week >= 16 && (strategy === 'weekly' || (strategy === 'monthly' && this.week % 4 === 0))) this.queue({ ...signup, invite: 'pro' });
      this.step();
    }
  }
  invest(productId: string, basic: string) {
    this.funded(10_000_000, 110);
    this.researchAt = this.week;
    for (const role of ['ml', 'research', 'data', 'commercial'] as const) this.hire(role);
    this.budgets(0, 4);
    for (const id of ['R1', 'R2', 'R5', 'R1A', 'R5A']) this.discover(id);
    if (this.strategy === 'enterprise') {
      for (const id of ['R3', 'R6', 'R9', 'R10']) this.discover(id);
      this.hire('infrastructure');
      this.discover('R12');
    }
    this.budgets(8, 0, 4);
    if (this.strategy === 'premium') {
      const modelId = this.train({ recipeId: 'calibration-curriculum', baseModelId: basic, packetId: CONTENT.starterData.id });
      this.evaluate(modelId);
      this.queue({ kind: 'upgrade_product', modelId, productId });
      this.step();
      this.until(() => this.offers()[0].status === 'active', 12);
      this.queue({ kind: 'set_product_terms', productId, priceCents: 2400, allowance: 150 });
    } else {
      const packetId = this.prepare('specialist-coding-1', 9500);
      let modelId = this.train({ recipeId: 'coding-tools-adaptation', baseModelId: CONTENT.seedModel.id, packetId, profile: 'ambitious' });
      modelId = this.train({ recipeId: 'behavior-reliability', baseModelId: modelId, packetId });
      modelId = this.train({ recipeId: 'calibration-curriculum', baseModelId: modelId, packetId });
      this.evaluate(modelId);
      if (this.strategy.startsWith('api')) {
        this.queue({ kind: 'deploy_product', productKind: 'developer-api', modelId, priceCents: 6000, allowance: 600,
          features: { memory: false, extendedContext: true, deepReasoning: true } });
        this.until(() => this.offers().some(p => p.kind === 'developer-api' && p.status === 'active'), 12);
      } else {
        this.queue({ kind: 'sign_business_contract', customerId: 'vector-studio', contractKind: 'customer-hosted', modelId });
        this.step();
        this.queue({ kind: 'set_business_renewal', contractId: 'business:vector-studio', renew: true });
        this.step();
      }
    }
    this.budgets(0, 0);
  }
}
const origin = process.argv[2] as CampaignOrigin;
assert.ok(['garage', 'university', 'consultancy'].includes(origin));
for (const strategy of process.argv.length > 3 ? process.argv.slice(3) : strategies) {
  assert.ok(strategies.includes(strategy));
  const lab = new Audit(origin, strategy, process.env.AUDIT_SEED ?? CONTENT.opening.seed);
  try { lab.run(); }
  catch (e) {
    if (lab.company.arrearsCents > 0) lab.record('arrears');
    else { lab.record('blocked'); console.error(origin, strategy, String(e)); process.exitCode = 1; }
  }
}
