import { gzipSync } from 'node:zlib';
import { CONTENT } from '../../src/content/catalog';
import { DATA_CATALOG, EVALUATION_SUITES } from '../../src/content/wave2-lab';
import { BUSINESS_CUSTOMERS } from '../../src/content/wave3-commerce';
import { ASSURANCE_BUYERS } from '../../src/content/wave13-assurance';
import { BATCH_ORDERS, BATCH_RULES } from '../../src/content/wave14-batch';
import { getAgentView } from '../../src/modules/agents';
import { RESEARCH_PROGRAM_IDS } from '../../src/content/company-progression';
import { CHAPTERS } from '../../src/content/strategic-variety';
import { OPTIONAL_BRIEF_IDS } from '../../src/contracts/customer-briefs';
import { RESOURCE_SCALE as U } from '../../src/contracts/types';
import type { CommandPayload, DataPacket, GameContent, GameState, ModelVersion, ProductKind, StaffRole } from '../../src/contracts/types';
import type { CampaignOrigin } from '../../src/contracts/wave4-campaign';
import type { ChapterId } from '../../src/contracts/strategic-variety';
import type { DevelopmentPlanSpec } from '../../src/contracts/development-plans';
import { advanceWeek, createInitialState, previewCommand, submitCommand, withdrawQueuedCommand } from '../../src/core/engine';
import { serializeState } from '../../src/core/snapshot';
import { emergencyLoanBlocker, inCashCrisis } from '../../src/core/cash-crisis';
import { getModelDesignForBase, MODEL_DESIGN_FAMILIES } from '../../src/modules/model-design';
import { developmentQuote } from '../../src/modules/development-plans';
import { productDemand } from '../../src/modules/products';
import { getSystemsBriefOffers } from '../../src/modules/systems-briefs';

/**
 * A deterministic scripted player for long campaigns.
 *
 * Every change goes through submitCommand, exactly as the UI sends it. Before
 * spending, the bot asks previewCommand whether a command is allowed and what it
 * costs, and only then submits it. Rejections are expected and counted: the bot
 * offers the engine many plausible moves and lets the rules decide.
 *
 * Nothing here uses Math.random or the clock for decisions, so the same options
 * always play the same campaign. Wall time is only measured, never acted on.
 */

export interface CampaignBotOptions {
  /** Campaign seed; defaults to the content's opening seed. */
  seed?: string;
  origin?: CampaignOrigin;
  /** Take a measurement sample every this many weeks (default 25). */
  sampleEvery?: number;
  /** How many of the largest records each sample lists (default 15). */
  topRecords?: number;
  /** Most new commands the bot submits in one week (default 6). */
  maxCommandsPerWeek?: number;
  /** Called after each sample, for progress output. */
  onSample?: (sample: WeekSample, bot: CampaignBot) => void;
  /** Skip save serialization in samples (much faster; size fields become 0). */
  skipSaveSize?: boolean;
  /** Passed to advanceWeek. False makes a week that cannot finish stop the run instead of cancelling commands. */
  recover?: boolean;
  /** Called after every week with the new state (for extra checks). */
  onWeek?: (state: GameState) => void;
  /** Called for every command the bot queues. */
  onCommand?: (week: number, system: string, payload: CommandPayload) => void;
}

export interface RecordSize { path: string; size: number }
export interface WeekSample {
  week: number;
  /**
   * Median CPU time (user + system) of advanceWeek over the weeks since the
   * previous sample. CPU time, unlike wall time, barely moves when other
   * processes compete for the machine.
   */
  tickMs: number;
  /** Median wall time of advanceWeek over the same weeks, for reports. */
  wallTickMs: number;
  /** Length of the text serializeState returns. */
  saveChars: number;
  /** gzip-compressed length of that text (what a compressed store would hold). */
  saveGzipBytes: number;
  cashCents: number;
  revenueCents: number;
  expenseCents: number;
  staff: number;
  computeCU: number;
  activeProducts: number;
  counts: { commandReceipts: number; journal: number; ledger: number; postedFacts: number; reports: number; modelVersions: number; queuedCommands: number; trainingRuns: number; evaluationRuns: number };
  /** Largest single objects/arrays in the state by number of keys or elements. */
  largestRecords: RecordSize[];
  /** Same, grouped by path pattern (record ids replaced by `*`), summed over instances; four times as many as largestRecords. */
  largestPatterns: RecordSize[];
  /** Serialized JSON characters of each top-level section of the state. */
  sectionChars: Record<string, number>;
}

export interface SystemStats { previews: number; previewRejected: number; submitted: number; applied: number; failed: number }
export interface BotRun {
  state: GameState;
  weeksPlayed: number;
  /** Why play stopped early, if it did. */
  stopped?: { week: number; reason: string };
  bankruptWeek?: number;
  samples: WeekSample[];
  /** CPU time (user + system) of every advanceWeek call, in order. */
  tickMs: number[];
  /** Wall time of every advanceWeek call, in order. */
  wallTickMs: number[];
  systems: Record<string, SystemStats>;
  /** Commands that applied, by kind: which parts of the game the bot reached. */
  appliedByKind: Record<string, number>;
  /** Reasons previews or applications were refused, counted by message. */
  rejections: Record<string, number>;
  crises: number;
  loans: number;
  recoveredWeeks: number;
  minimumCashCents: number;
}

/** The single place that creates a fresh campaign. */
export function newCampaignState(origin: CampaignOrigin = 'garage', seed?: string, content: GameContent = CONTENT): GameState {
  const opened = seed ? { ...content, opening: { ...content.opening, seed } } : content;
  return createInitialState(opened, origin);
}

const DEFAULT_PRICES: Record<ProductKind, { priceCents: number; allowance: number }> = {
  'basic-chat': { priceCents: 1200, allowance: 100 },
  'developer-api': { priceCents: 6000, allowance: 600 },
  'business-docs': { priceCents: 30_000, allowance: 3000 },
};
const PRODUCT_KINDS: readonly ProductKind[] = ['basic-chat', 'developer-api', 'business-docs'];
const HIRING_ORDER: readonly StaffRole[] = ['ml', 'research', 'data', 'commercial', 'infrastructure', 'ml', 'research', 'hardware'];
const SKILLS = ['conversation', 'documents', 'coding', 'tools'] as const;

type Gate = 'essential' | 'growth' | 'luxury';
/** Commitments whose running costs only show after they start; the bot spaces them out. */
const BIG_MOVES = new Set<CommandPayload['kind']>(['deploy_product', 'start_training', 'start_development_plan', 'sign_business_contract', 'buy_data', 'order_rack', 'start_facility',
  'start_chip_design', 'order_chip_batch', 'accept_batch_job', 'sign_assurance_contract', 'start_synthetic_generation', 'accept_systems_brief', 'accept_private_appliance_order']);
interface Task { name: string; every: number; gate: Gate | (() => Gate); build: () => CommandPayload[] }

export function median(values: readonly number[]): number {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b), middle = sorted.length >> 1;
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

export class CampaignBot {
  state: GameState;
  readonly options: Required<Omit<CampaignBotOptions, 'seed' | 'onSample' | 'origin' | 'recover' | 'onWeek' | 'onCommand'>> & Pick<CampaignBotOptions, 'onSample' | 'recover' | 'onWeek' | 'onCommand'>;
  private readonly systems: Record<string, SystemStats> = {};
  private readonly rejections: Record<string, number> = {};
  /** Commands submitted and not yet applied, with the system that sent them. */
  private pending: { id: string; system: string; kind: CommandPayload['kind'] }[] = [];
  private readonly appliedByKind: Record<string, number> = {};
  private nextCommand = 0;
  private submittedThisWeek = 0;
  private trainingCycle = 0;
  private everEstablished = false;
  private lastDataPurchaseWeek = -100;
  private lastBigMoveWeek = -100;
  private readonly coolingDown = new Map<string, number>();
  /** Training recipes that stalled for want of resources; the bot stops choosing them. */
  private readonly abandonedRecipes = new Set<string>();
  /** Recent model upgrades, checked for lost revenue ten weeks later. */
  private readonly upgradeWatch: { productId: string; previousModelId: string; modelId: string; week: number; billedBefore: number }[] = [];
  /** Product/model pairs that lost revenue once; the bot does not try them again. */
  private readonly rejectedUpgrades = new Set<string>();
  private crises = 0;
  /** Consecutive weeks with expenses above revenue. */
  private losingStreak = 0;
  private loans = 0;
  private recoveredWeeks = 0;
  private minimumCashCents: number;
  private readonly tasks: Task[];

  constructor(options: CampaignBotOptions = {}) {
    this.state = newCampaignState(options.origin ?? 'garage', options.seed);
    this.options = { sampleEvery: options.sampleEvery ?? 25, topRecords: options.topRecords ?? 15, maxCommandsPerWeek: options.maxCommandsPerWeek ?? 6, skipSaveSize: options.skipSaveSize ?? false, onSample: options.onSample, recover: options.recover, onWeek: options.onWeek, onCommand: options.onCommand };
    this.minimumCashCents = this.company.cashCents;
    this.tasks = this.createTasks();
  }

  // ---------- views of the state ----------
  get player() { return this.state.playerCompanyId; }
  get week() { return this.state.week; }
  get company() { return this.state.slices.company.companies[this.player]; }
  get fleet() { return this.state.slices.compute.fleets[this.player]; }
  private mine<T extends { companyId?: string }>(record: Record<string, T> | undefined): T[] {
    return Object.values(record ?? {}).filter(item => (item.companyId ?? this.player) === this.player);
  }
  private research(): string[] { return this.state.slices.research.completedByCompany[this.player] ?? []; }
  private has(researchId: string) { return this.research().includes(researchId); }
  private models() { return this.mine(this.state.slices.models.versions); }
  private evaluatedModels() { return this.models().filter(model => model.status !== 'checkpoint'); }
  private score(model: ModelVersion) { return SKILLS.reduce((sum, skill) => sum + model.capabilityBps[skill], 0) + model.reliabilityBps; }
  private best(models: ModelVersion[], skill?: typeof SKILLS[number]) {
    return [...models].sort((a, b) => (skill ? b.capabilityBps[skill] - a.capabilityBps[skill] : 0) || this.score(b) - this.score(a) || a.id.localeCompare(b.id));
  }
  private offers() { return this.mine(this.state.slices.products.offers).filter(offer => offer.retiredWeek === undefined); }
  private packets() { return this.mine(this.state.slices.data.packets); }
  private preparedPackets() { return this.packets().filter(packet => packet.prepared).sort((a, b) => b.readyUnits - a.readyUnits || b.qualityBps - a.qualityBps || a.id.localeCompare(b.id)); }
  private staff() { return this.mine(this.state.slices.company.staff); }
  private queued(kind?: CommandPayload['kind']) { return this.state.queuedCommands.filter(command => command.companyId === this.player && (!kind || command.payload.kind === kind)); }
  private isFoundation(recipeId: string) { return recipeId.endsWith('-foundation'); }
  /** Training in progress, other than a long foundation run, which gets its own lane. */
  private trainingActive() { return this.mine(this.state.slices.models.trainingRuns).some(run => run.status === 'running' && !this.isFoundation(run.recipeId)) || this.queued('start_training').length > 0 || this.mine(this.state.slices.models.developmentPlans).some(plan => plan.status === 'running'); }
  private evaluationActive() { return this.mine(this.state.slices.models.evaluationRuns).some(run => run.status !== 'complete') || this.queued('evaluate_model').length > 0; }
  private researchProjects() { return this.mine(this.state.slices.research.projects).filter(project => project.status !== 'complete'); }
  private researchActive() { return this.researchProjects().length > 0; }
  /** Whether the company has at least one live product earning money. */
  private launched() { return this.offers().length > 0; }
  /** Past the founder's bootstrap: a live product and a cash cushion, as a careful player would wait for. */
  private established() { return this.launched() && (this.everEstablished ||= this.company.cashCents >= 10_000_000); }
  /**
   * Weekly cloud rent the bot may spend on development and research: most of
   * revenue beyond the other bills, plus a slow draw on cash above a reserve of
   * twenty weeks of costs (at least $100,000). Returned as whole CU.
   */
  private discretionaryCU(): number {
    const rent = CONTENT.opening.rentCentsPerCUWeek, allocation = this.fleet.allocation;
    const current = Math.ceil((allocation.development + allocation.research) / U) * rent;
    const otherBills = Math.max(0, this.weeklyCost() - current);
    const budget = 0.85 * this.weeklyRevenue() - otherBills + Math.max(0, this.company.cashCents - Math.max(10_000_000, 20 * this.weeklyCost())) / 40;
    return Math.max(0, Math.min(96, Math.floor(budget / rent)));
  }
  private weeklyCost() { return Math.max(this.company.lastWeek.operatingExpenseCents, 1); }
  private weeklyRevenue() { return this.company.lastWeek.revenueCents; }

  // ---------- issuing commands ----------
  private stats(system: string): SystemStats { return this.systems[system] ??= { previews: 0, previewRejected: 0, submitted: 0, applied: 0, failed: 0 }; }
  private reject(message: string | undefined) {
    const key = (message ?? 'unknown').replace(/\d[\d,.]*/g, '#').slice(0, 140);
    this.rejections[key] = (this.rejections[key] ?? 0) + 1;
  }

  /** Cash the bot keeps untouched after a command, by how optional the command is. */
  private reserveFor(gate: Gate, weeklyDelta: number): number {
    const burn = Math.max(0, this.weeklyCost() + Math.max(0, weeklyDelta) - this.weeklyRevenue());
    const weeks = gate === 'essential' ? 2 : gate === 'growth' ? 8 : 16;
    return weeks * (this.weeklyCost() + Math.max(0, weeklyDelta)) + 26 * burn;
  }

  /** Preview, check affordability, and submit. Returns true if the command was queued. */
  private attempt(system: string, payload: CommandPayload, gate: Gate): boolean {
    const stats = this.stats(system);
    // A refused optional move is not offered again for a few weeks.
    const key = gate === 'essential' ? '' : JSON.stringify(payload);
    if (key && (this.coolingDown.get(key) ?? -1) > this.week) return false;
    // One big commitment at a time: their running costs (serving, workspace memory, support) are not all in the quote.
    if (gate !== 'essential' && BIG_MOVES.has(payload.kind) && this.week - this.lastBigMoveWeek < 4) return false;
    stats.previews++;
    const preview = previewCommand(this.state, payload);
    if (!preview.accepted) { stats.previewRejected++; this.reject(preview.reason?.message); if (key) this.coolingDown.set(key, this.week + 6); return false; }
    if (gate !== 'essential' && (preview.leavesBillsUnpaid || preview.cashAfterCommitmentsCents < this.reserveFor(gate, preview.weeklyCostDeltaCents))) { stats.previewRejected++; this.reject('bot: not affordable yet'); return false; }
    if (gate === 'essential' && preview.leavesBillsUnpaid && payload.kind !== 'take_emergency_loan') { stats.previewRejected++; this.reject('bot: would leave bills unpaid'); return false; }
    return this.submit(system, payload);
  }

  private submit(system: string, payload: CommandPayload): boolean {
    const id = `bot-${++this.nextCommand}`;
    const result = submitCommand(this.state, payload, CONTENT, id);
    if (!result.accepted) { this.stats(system).previewRejected++; this.reject(result.reason?.message); return false; }
    this.state = result.state;
    this.stats(system).submitted++;
    this.submittedThisWeek++;
    this.pending.push({ id, system, kind: payload.kind });
    if (BIG_MOVES.has(payload.kind)) this.lastBigMoveWeek = this.week;
    if (payload.kind === 'upgrade_product') {
      const previousModelId = this.liveModel(payload.productId);
      // A rollback (moving off a model already marked as worse) is not watched again.
      if (previousModelId && !this.rejectedUpgrades.has(payload.productId + '>' + previousModelId)) this.upgradeWatch.push({ productId: payload.productId, previousModelId, modelId: payload.modelId, week: this.week, billedBefore: this.state.slices.products.lastUsage[payload.productId]?.billedCents ?? 0 });
    }
    this.options.onCommand?.(this.week, system, payload);
    return true;
  }

  /** Try candidates in order until one is queued. */
  private firstOf(system: string, gate: Gate, candidates: CommandPayload[], limit = 6): boolean {
    for (const payload of candidates.slice(0, limit)) if (this.attempt(system, payload, gate)) return true;
    return false;
  }

  // ---------- the weekly decision ----------
  private decide() {
    this.submittedThisWeek = 0;
    if (this.week % 50 === 0) for (const [key, until] of this.coolingDown) if (until <= this.week) this.coolingDown.delete(key);
    if (this.company.arrearsCents > 0 || inCashCrisis(this.state)) { this.respondToCrisis(); return; }
    const runwayWeeks = this.company.cashCents / this.weeklyCost();
    const losing = this.weeklyRevenue() < this.weeklyCost();
    if (losing && runwayWeeks < 6) this.austerity();
    // A sustained loss with under half a year of runway: stop optional compute, raise prices, then shed staff.
    const cutting = this.losingStreak >= 8 && runwayWeeks < 26;
    this.manageCapacity(cutting);
    if (this.losingStreak >= 3 && this.week % 8 === 0) this.firstOf('pricing', 'essential', this.priceMoves(), 4);
    if (cutting) {
      // Release training workspaces: their memory is rented cloud. Paused work resumes once the company recovers.
      for (const run of this.mine(this.state.slices.models.trainingRuns)) if (run.status === 'running' && !this.queued('set_job_paused').length) this.attempt('crisis', { kind: 'set_job_paused', jobId: run.id, paused: true }, 'essential');
    }
    this.checkUpgrades();
    // Still losing: retire the product that bills least, keeping at least one. Its serving memory and compute go with it.
    if (cutting && this.week % 6 === 0 && !this.queued('retire_product').length) {
      const usage = this.state.slices.products.lastUsage;
      const weakest = this.offers().sort((a, b) => (usage[a.id]?.billedCents ?? 0) - (usage[b.id]?.billedCents ?? 0) || b.createdWeek - a.createdWeek)[0];
      if (weakest && this.offers().length > 1) this.attempt('crisis', { kind: 'retire_product', productId: weakest.id }, 'essential');
    }
    if (cutting && this.losingStreak >= 12 && this.week % 3 === 0) {
      const team = this.staff().sort((a, b) => b.hiredWeek - a.hiredWeek || b.id.localeCompare(a.id));
      if (team.length > 6) this.attempt('crisis', { kind: 'dismiss_staff', staffId: team[0].id }, 'essential');
    }
    if ((losing && runwayWeeks < 10) || cutting) return;
    const start = this.week % this.tasks.length;
    for (let i = 0; i < this.tasks.length && this.submittedThisWeek < this.options.maxCommandsPerWeek; i++) {
      const index = (start + i) % this.tasks.length, task = this.tasks[index];
      if ((this.week + index) % task.every !== 0) continue;
      const candidates = task.build();
      if (candidates.length) this.firstOf(task.name, typeof task.gate === 'function' ? task.gate() : task.gate, candidates, task.name === 'training' ? 12 : 6);
    }
  }

  /** Unpaid bills: borrow, withdraw queued spending, and cut running costs. */
  private respondToCrisis() {
    if (!this.company.crisis || this.company.crisis.sinceWeek === this.week) this.crises++;
    if (!emergencyLoanBlocker(this.state, this.player) && this.attempt('crisis', { kind: 'take_emergency_loan' }, 'essential')) this.loans++;
    for (const command of this.queued()) {
      if (['take_emergency_loan', 'allocate_compute', 'set_cloud_capacity', 'dismiss_staff', 'retire_product'].includes(command.payload.kind)) continue;
      const result = withdrawQueuedCommand(this.state, command.id);
      if (result.accepted) { this.state = result.state; this.stats('crisis').submitted++; }
    }
    this.austerity();
  }

  /** Stop optional work and shrink compute to what live products need. */
  private austerity() {
    for (const project of this.researchProjects()) if (project.status === 'running') this.attempt('crisis', { kind: 'set_research_paused', projectId: project.id, paused: true }, 'essential');
    this.manageCapacity(true);
    // A long crisis: shed the most recent hires, one a week, keeping a core team.
    const crisisWeeks = this.company.crisis ? this.week - this.company.crisis.sinceWeek : 0;
    const team = this.staff().sort((a, b) => b.hiredWeek - a.hiredWeek || b.id.localeCompare(a.id));
    if ((crisisWeeks >= 1 || this.company.cashCents < 2 * this.weeklyCost()) && team.length > 3 && !this.queued('dismiss_staff').length) this.attempt('crisis', { kind: 'dismiss_staff', staffId: team[0].id }, 'essential');
  }

  /** Rent enough cloud for live products plus development and research budgets. */
  private manageCapacity(lean = false) {
    let work = 0, memory = 0, paidWork = 0;
    for (const offer of this.offers()) {
      if (offer.status === 'paused') continue;
      try {
        const demand = productDemand(this.state, offer, CONTENT, this.week + 1);
        work += Math.ceil((demand.paidWork + demand.trialWork) * 1.15) + 50 * demand.meter.work;
        paidWork += Math.ceil(demand.paidWork * 1.1);
        memory += demand.memory + 30 * demand.meter.sessionMemory;
      } catch { /* a product without a model yet */ }
    }
    // Training workspaces need memory in one pool; cloud memory comes with rented CU.
    for (const run of this.mine(this.state.slices.models.trainingRuns)) if (run.status === 'running') memory += run.requiredMemory;
    const developing = this.trainingActive() || this.mine(this.state.slices.models.trainingRuns).some(run => run.status === 'running') || this.evaluationActive() || this.packets().some(p => !p.prepared);
    const researching = this.mine(this.state.slices.research.projects).some(project => project.status === 'running') || this.queued('start_research').length > 0;
    const spare = this.discretionaryCU();
    const researchShare = researching ? (developing ? Math.max(1, Math.floor(spare / 3)) : Math.max(1, spare)) : 0;
    const development = lean || !developing ? 0 : Math.max(this.launched() ? 1 : 4, spare - researchShare) * U;
    // Research is cheap next to serving and unlocks most systems: keep a small floor once there is cash for it.
    const researchFloor = this.company.cashCents > 20_000_000 ? 4 : this.company.cashCents > 10_000_000 ? 2 : 1;
    const research = lean || !researching ? 0 : Math.min(16, Math.max(researchShare, researchFloor)) * U;
    const serving = Math.ceil(work / U) * U;
    const owned = this.fleet.ownedCU;
    let wantCloud = Math.min(CONTENT.firstSale.maxCloudCU, Math.max(2 * U, Math.ceil(Math.max(0, serving + development + research - owned) / U) * U, Math.ceil(memory / (2 * U)) * U));
    // Never rent more serving than about 60% of revenue pays for: past that, extra customers cost more than they bring.
    // Paying customers are always served in full, though: a business customer left
    // under-served for two weeks cancels outright, and one week's lumpy revenue must
    // not cut the service the rest of that revenue depends on.
    const paidServing = Math.ceil(paidWork / U) * U;
    if (this.established()) {
      const servingBudgetCU = Math.max(4, Math.floor(0.6 * this.weeklyRevenue() / CONTENT.opening.rentCentsPerCUWeek));
      const trainingMemoryCU = Math.ceil(this.mine(this.state.slices.models.trainingRuns).filter(run => run.status === 'running').reduce((sum, run) => sum + run.requiredMemory, 0) / (2 * U));
      wantCloud = Math.min(wantCloud, Math.max(2 * U, Math.max(servingBudgetCU * U, paidServing) + trainingMemoryCU * U + development + research - owned));
    }
    const pendingCloud = this.queued('set_cloud_capacity').length > 0;
    if (!pendingCloud && wantCloud !== this.fleet.cloudCU && (wantCloud > this.fleet.cloudCU || wantCloud < this.fleet.cloudCU - 2 * U)) {
      this.attempt('compute', { kind: 'set_cloud_capacity', cu: wantCloud }, 'essential');
    }
    const available = Math.min(this.fleet.cloudCU, wantCloud) + owned;
    // Serving for paying customers comes first; development and research share what is left.
    const servingFirst = Math.min(available, paidServing);
    const dev = Math.min(development, available - servingFirst), res = Math.min(research, Math.max(0, available - servingFirst - dev));
    const allocation = { serving: Math.max(0, available - dev - res), development: dev, research: res };
    const current = this.fleet.allocation;
    if (!this.queued('allocate_compute').length && (current.serving !== allocation.serving || current.development !== allocation.development || current.research !== allocation.research)) {
      this.attempt('compute', { kind: 'allocate_compute', ...allocation }, 'essential');
    }
  }

  // ---------- systems the bot plays ----------
  private createTasks(): Task[] {
    return [
      { name: 'data', every: 2, gate: 'growth', build: () => this.dataMoves() },
      { name: 'research', every: 2, gate: 'growth', build: () => this.researchMoves() },
      { name: 'evaluation', every: 1, gate: 'essential', build: () => this.evaluationMoves() },
      { name: 'training', every: 3, gate: () => this.launched() ? 'growth' : 'essential', build: () => this.trainingMoves() },
      { name: 'products', every: 1, gate: () => this.launched() ? 'growth' : 'essential', build: () => this.productMoves() },
      { name: 'hiring', every: 4, gate: 'growth', build: () => this.hiringMoves() },
      { name: 'business', every: 6, gate: 'growth', build: () => this.businessMoves() },
      { name: 'agents', every: 5, gate: 'growth', build: () => this.agentMoves() },
      { name: 'product-ops', every: 7, gate: 'growth', build: () => this.productOperationMoves() },
      { name: 'releases', every: 5, gate: 'growth', build: () => this.releaseMoves() },
      { name: 'service-deals', every: 8, gate: 'growth', build: () => this.serviceDealMoves() },
      { name: 'synthetic', every: 9, gate: 'luxury', build: () => this.syntheticMoves() },
      { name: 'organization', every: 11, gate: 'luxury', build: () => this.organizationMoves() },
      { name: 'owned-compute', every: 10, gate: 'luxury', build: () => this.ownedComputeMoves() },
      { name: 'campus', every: 12, gate: 'luxury', build: () => this.campusMoves() },
      { name: 'chips', every: 13, gate: 'luxury', build: () => this.chipMoves() },
      { name: 'portfolio', every: 50, gate: 'growth', build: () => this.portfolioMoves() },
    ];
  }

  private apiOffer() { return this.offers().find(offer => offer.kind === 'developer-api' && offer.status === 'active'); }
  private chatOffer() { return this.offers().find(offer => offer.kind === 'basic-chat' && offer.status === 'active'); }
  private liveModel(productId: string) { const offer = this.state.slices.products.offers[productId]; return offer ? this.state.slices.products.deployments[offer.deploymentId]?.modelId : undefined; }
  private rotate<T>(items: T[], salt = 0): T[] { if (!items.length) return items; const shift = (this.week + salt) % items.length; return [...items.slice(shift), ...items.slice(0, shift)]; }

  private agentMoves(): CommandPayload[] {
    if (!this.established()) return [];
    const moves: CommandPayload[] = [];
    const jobs = this.mine(this.state.slices.agents.jobs);
    for (const job of jobs) if (job.status === 'awaiting-approval') moves.push({ kind: 'review_agent_job', jobId: job.id, decision: 'approve' });
    if (jobs.filter(job => job.status === 'running' || job.status === 'paused' || job.status === 'awaiting-approval').length < 2) {
      const model = this.best(this.evaluatedModels(), 'tools')[0];
      const view = getAgentView(this.state, this.player);
      const modes = view.boundedUnlocked ? ['bounded', 'approval', 'draft'] as const : ['approval', 'draft'] as const;
      if (model) for (const order of this.rotate([...view.orders, ...view.codingOrders].filter(item => !item.claimed))) for (const mode of modes) {
        moves.push({ kind: 'start_agent_job', orderId: order.id, modelId: model.id, mode, verification: view.independentUnlocked ? 'independent' : 'basic',
          tools: [...order.readTools, order.actionTool], maxSteps: 24, maxRetries: 1, workBudget: 8 * U });
      }
    }
    return moves;
  }

  /** Features, routing, retrieval, efficiency methods and runtime checks on live products. */
  private productOperationMoves(): CommandPayload[] {
    if (!this.established()) return [];
    const moves: CommandPayload[] = [];
    const evaluated = this.evaluatedModels();
    for (const offer of this.rotate(this.offers().filter(item => item.status === 'active'))) {
      const modelId = this.liveModel(offer.id);
      const products = this.state.slices.products;
      if (!products.retrievalInstalls[offer.id]) for (const packet of this.preparedPackets().slice(0, 2)) moves.push({ kind: 'install_retrieval', productId: offer.id, packetId: packet.id });
      for (const method of ['prefix-cache', 'evidence-links'] as const) if (!products.efficiencyInstalls[offer.id + ':' + method]) moves.push({ kind: 'install_product_efficiency', productId: offer.id, method });
      const secondary = this.best(evaluated.filter(model => model.id !== modelId))[0];
      if (secondary) moves.push({ kind: 'install_product_efficiency', productId: offer.id, method: 'routing', secondaryModelId: secondary.id });
      moves.push({ kind: 'install_runtime_guardrail', productId: offer.id, profile: this.week % 2 ? 'balanced' : 'strict' });
      if (offer.kind !== 'business-docs') moves.push({ kind: 'start_feedback_study', productId: offer.id, sampling: this.week % 2 ? 'representative' : 'failure-focused', consent: 'hosted-only' });
      if (offer.kind === 'basic-chat' && !offer.sessionProfile) moves.push({ kind: 'set_consumer_sessions', productId: offer.id, profile: 'brief' });
      if (!offer.features?.extendedContext) moves.push({ kind: 'set_product_features', productId: offer.id, features: { memory: false, deepReasoning: false, ...offer.features, extendedContext: true } });
      moves.push({ kind: 'set_product_strategy', productId: offer.id, audience: (['broad', 'value', 'professional'] as const)[this.week % 3], routingPolicy: (['balanced', 'quality', 'economy'] as const)[this.week % 3] });
    }
    for (const study of this.mine(this.state.slices.data.feedbackStudies)) moves.unshift({ kind: 'start_feedback_review', studyId: study.id, mode: this.week % 2 ? 'quick' : 'verified' });
    return moves;
  }

  /** Rehearse, prepare, canary and promote a better model onto a live product. */
  private releaseMoves(): CommandPayload[] {
    if (!this.established()) return [];
    const moves: CommandPayload[] = [];
    const products = this.state.slices.products;
    for (const release of this.mine(products.preparedReleases)) {
      moves.push({ kind: 'promote_prepared_release', releaseId: release.id });
      if (!this.mine(products.canaryReleases).some(canary => canary.releaseId === release.id)) moves.push({ kind: 'start_release_canary', releaseId: release.id, shareBps: 500, sampleFloor: 500, budgetCUw: 4 * U });
    }
    const evaluated = this.evaluatedModels();
    for (const offer of this.offers().filter(item => item.status === 'active')) {
      const live = this.liveModel(offer.id);
      const candidate = this.best(evaluated.filter(model => model.id !== live))[0];
      if (!candidate) continue;
      moves.push({ kind: 'start_release_rehearsal', productId: offer.id, candidateModelId: candidate.id });
      moves.push({ kind: 'start_prepared_release', productId: offer.id, candidateModelId: candidate.id });
    }
    return moves;
  }

  /** Assurance, batch work, customer and systems briefs, research programs and model research. */
  private serviceDealMoves(): CommandPayload[] {
    if (!this.established()) return [];
    const moves: CommandPayload[] = [];
    const api = this.apiOffer(), best = this.best(this.evaluatedModels())[0];
    if (api) {
      for (const buyer of ASSURANCE_BUYERS) moves.push({ kind: 'sign_assurance_contract', buyerId: buyer.id, productId: api.id });
      for (const contract of this.mine(this.state.slices.products.assuranceContracts)) moves.push({ kind: 'requalify_assurance_contract', contractId: contract.id });
      moves.push({ kind: 'install_batch_scheduler' });
      const modelId = this.liveModel(api.id);
      if (modelId) for (const order of this.rotate([...BATCH_ORDERS])) moves.push({ kind: 'accept_batch_job', productId: api.id, orderId: order.id, modelId, weeklyWorkCapCUw: BATCH_RULES.weeklyWorkCapsCUw[1] });
    }
    for (const offer of getSystemsBriefOffers(this.state)) if (offer.available && offer.candidateModelId) moves.push({ kind: 'accept_systems_brief', offerId: offer.id, modelId: offer.candidateModelId });
    for (const briefId of this.rotate([...OPTIONAL_BRIEF_IDS])) moves.push({ kind: 'accept_customer_brief', briefId });
    if (best) for (const programId of this.rotate([...RESEARCH_PROGRAM_IDS])) moves.push({ kind: 'start_research_experiment', programId, modelId: best.id });
    moves.push({ kind: 'start_model_research', focus: (['balanced', 'capability', 'efficiency', 'reliability'] as const)[this.week % 4] });
    return moves;
  }

  private syntheticMoves(): CommandPayload[] {
    if (!this.has('S1')) return [];
    const moves: CommandPayload[] = [];
    for (const job of this.mine(this.state.slices.data.syntheticJobs)) if (job.phase === 'awaiting-review') moves.push({ kind: 'start_synthetic_review', jobId: job.id });
    const teacher = this.best(this.evaluatedModels())[0];
    if (teacher) for (const packet of this.preparedPackets().slice(0, 3)) for (const domain of this.rotate([...SKILLS])) moves.push({ kind: 'start_synthetic_generation', teacherModelId: teacher.id, sourcePacketId: packet.id, domain });
    return moves;
  }

  /** Team paths, system rollouts, the research assistant, model variants, chapters and rival licences. */
  private organizationMoves(): CommandPayload[] {
    if (!this.established()) return [];
    const moves: CommandPayload[] = [];
    const best = this.best(this.evaluatedModels())[0];
    for (const role of this.rotate(['ml', 'research', 'data', 'infrastructure', 'commercial'] as StaffRole[])) if (this.staff().filter(member => member.role === role).length >= 2) moves.push({ kind: 'specialize_team', role, path: this.week % 2 ? 'specialist' : 'efficient' });
    for (const method of this.rotate(['run-supervisor', 'deduplication', 'capacity-forecast', 'adapter-bank', 'action-receipts', 'cost-accounting', 'research-assistant'] as const)) moves.push({ kind: 'start_system_rollout', method });
    if (best) {
      if (best.evaluationReportId) moves.push({ kind: 'assign_model_slot', slotId: 'research-assistant', modelId: best.id,
        reportId: best.evaluationReportId, scaleCU: U / 4, oversightBps: 5000 });
      for (const variant of ['compression', 'memory-format'] as const) moves.push({ kind: 'create_model_variant', modelId: best.id, variant });
    }
    for (const chapterId of Object.keys(CHAPTERS) as ChapterId[]) moves.push({ kind: 'select_chapter', chapterId });
    for (const project of this.mine(this.state.slices.research.projects).filter(item => item.status === 'complete').slice(-3)) moves.push({ kind: 'license_research_to_rival', projectId: project.id });
    return moves;
  }

  /** Cash a player would want before buying hardware or land, in cents. */
  private wealthy(cents: number) { return this.company.cashCents >= cents && this.weeklyRevenue() > this.weeklyCost(); }

  private ownedComputeMoves(): CommandPayload[] {
    if (!this.wealthy(100_000_000)) return [];
    const moves: CommandPayload[] = [];
    const racks = this.mine(this.state.slices.compute.racks);
    for (const rack of racks) if (rack.status === 'inventory') moves.push({ kind: 'install_rack', rackId: rack.id });
    const sites = ['colocation', ...this.mine(this.state.slices.compute.facilities).filter(site => site.status === 'active').map(site => site.id)];
    if (racks.filter(rack => rack.status === 'ordered').length === 0) for (const location of sites.reverse()) for (const hardwareId of this.rotate(['general', 'memory-rich', 'training'])) moves.push({ kind: 'order_rack', hardwareId, location });
    // Sell a parked rack to a rival.
    const parked = racks.find(rack => rack.status === 'parked');
    const rival = this.state.slices.markets.activeRivalIds[0];
    if (parked && rival) moves.push({ kind: 'sell_rack_to_rival', rackId: parked.id, rivalId: rival });
    return moves;
  }

  private campusMoves(): CommandPayload[] {
    if (!this.wealthy(300_000_000) || !this.has('R12')) return [];
    const moves: CommandPayload[] = [];
    const sites = this.mine(this.state.slices.compute.facilities);
    for (const site of sites) {
      if (site.status === 'building' && site.paused) moves.push({ kind: 'set_facility_paused', facilityId: site.id, paused: false });
      if (site.status === 'building') moves.push({ kind: 'fund_facility_stage', facilityId: site.id });
      if (site.status === 'active') {
        moves.push({ kind: 'start_facility_specialization', facilityId: site.id, profile: this.week % 2 ? 'serving' : 'training' });
        for (const retrofitKind of ['power-feed', 'cooling-loop'] as const) moves.push({ kind: 'start_facility_retrofit', facilityId: site.id, retrofitKind });
        moves.push({ kind: 'install_fast_fabric', location: site.id });
      }
    }
    moves.push({ kind: 'start_facility', region: sites.length % 2 ? 'coastal-exchange' : 'solar-basin' });
    return moves;
  }

  private chipMoves(): CommandPayload[] {
    if (!this.has('R16') || !this.wealthy(200_000_000)) return [];
    const moves: CommandPayload[] = [];
    const designs = this.mine(this.state.slices.compute.chipDesigns);
    const best = this.best(this.evaluatedModels())[0];
    for (const design of designs) {
      if (design.status === 'design-ready' && best) moves.push({ kind: 'start_chip_prototype', designId: design.id, modelId: best.id });
      if (design.status === 'validated') {
        moves.push({ kind: 'order_chip_batch', designId: design.id, racks: 1, location: 'colocation', foundry: 'standard' });
        for (const buyerId of ['relay-edge', 'summit-research', 'vesper-systems'] as const) moves.push({ kind: 'accept_hardware_order', buyerId, designId: design.id, foundry: 'standard' });
        if (best) moves.push({ kind: 'accept_private_appliance_order', buyerId: 'cedar-records', modelId: best.id, designId: design.id, foundry: 'standard' });
        if (!design.successor) moves.push({ kind: 'start_chip_successor', parentDesignId: design.id, name: 'Bot Two ' + (designs.length + 1), improvement: this.week % 2 ? 'memory' : 'throughput' });
      }
    }
    if (!designs.length) moves.push({ kind: 'start_chip_design', name: 'Bot One', spec: { architecture: 'dense', target: 'inference', memory: 'balanced' } });
    return moves;
  }

  /** Launch a second offer on a new workload every so often, and retire the older of two of a kind. */
  private portfolioMoves(): CommandPayload[] {
    if (!this.established() || this.week < 150) return [];
    const moves: CommandPayload[] = [];
    const offers = this.offers();
    for (const kind of PRODUCT_KINDS) {
      const same = offers.filter(offer => offer.kind === kind).sort((a, b) => a.createdWeek - b.createdWeek || a.id.localeCompare(b.id));
      if (same.length >= 2) moves.push({ kind: 'retire_product', productId: same[0].id });
    }
    const workloads = ['responsive', 'local', 'continuity', 'verified', 'general'] as const;
    const model = this.best(this.evaluatedModels(), 'conversation')[0];
    if (this.chatOffer() && model && offers.length < 4) {
      const workload = workloads[Math.floor(this.week / 50) % workloads.length];
      moves.push({ kind: 'deploy_product', productKind: 'basic-chat', modelId: model.id, ...DEFAULT_PRICES['basic-chat'], workload, name: `Bot Chat ${this.week}` });
    }
    return moves;
  }

  private dataMoves(): CommandPayload[] {
    const moves: CommandPayload[] = [];
    for (const packet of this.packets()) if (!packet.prepared && !Object.values(this.state.slices.data.preparationJobs).some(job => (job as { packetId?: string }).packetId === packet.id && (job as { status?: string }).status !== 'complete')) moves.push({ kind: 'prepare_data', packetId: packet.id });
    const owned = new Set(this.packets().map(packet => (packet as { catalogId?: string }).catalogId));
    // Buy one more licensed source at a time, at most every twenty weeks, with a cash cushion of ten times its fee.
    if (this.established() && this.week - this.lastDataPurchaseWeek >= 20) for (const item of DATA_CATALOG) if (!owned.has(item.id)) {
      if (this.company.cashCents >= 10 * item.feeCents && this.weeklyRevenue() >= this.weeklyCost()) { moves.push({ kind: 'buy_data', catalogId: item.id }); this.lastDataPurchaseWeek = this.week; }
      break;
    }
    if (this.has('R2')) {
      // Curate only the best prepared copy of each source, one step at a time.
      const bestBySource = new Map<string, DataPacket>();
      for (const packet of this.preparedPackets()) {
        const source = (packet as { catalogId?: string }).catalogId ?? packet.id, known = bestBySource.get(source);
        if (!known || packet.qualityBps > known.qualityBps) bestBySource.set(source, packet);
      }
      const busy = Object.values(this.state.slices.data.preparationJobs).some(job => job.companyId === this.player && job.status !== 'complete');
      if (!busy) for (const packet of bestBySource.values()) if (packet.qualityBps < 9500) moves.push({ kind: 'curate_data', packetId: packet.id });
    }
    if (this.has('R2A')) for (const packet of this.preparedPackets().slice(0, 2)) moves.push({ kind: 'deduplicate_data', packetId: packet.id });
    return moves;
  }

  private researchMoves(): CommandPayload[] {
    const paused = this.researchProjects().filter(project => project.status === 'paused');
    if (paused.length) return paused.map(project => ({ kind: 'set_research_paused', projectId: project.id, paused: false }));
    if (this.researchActive() || this.queued('start_research').length || !this.established()) return [];
    const done = new Set(this.research());
    return CONTENT.research.filter(item => item.implemented && !done.has(item.id) && item.requires.every(id => done.has(id))).map(item => ({ kind: 'start_research', researchId: item.id }));
  }

  private evaluationMoves(): CommandPayload[] {
    if (this.evaluationActive()) return [];
    const reported = new Set(Object.values(this.state.slices.models.reports).map(report => report.modelId));
    const suite = this.has('R1') ? 'expanded-capabilities-1' : 'basic-conversation-1';
    const fresh = this.models().filter(model => model.status === 'checkpoint' && !reported.has(model.id)).sort((a, b) => b.id.localeCompare(a.id));
    const moves: CommandPayload[] = fresh.map(model => ({ kind: 'evaluate_model', modelId: model.id, suiteId: suite }));
    // Every half year, put the best model through one of the other suites.
    if (!moves.length && this.week % 26 === 0) {
      const best = this.best(this.evaluatedModels())[0];
      const suites = EVALUATION_SUITES.map(item => item.id);
      if (best) for (let i = 0; i < suites.length; i++) moves.push({ kind: 'evaluate_model', modelId: best.id, suiteId: suites[(this.week / 26 + i) % suites.length] });
    }
    return moves;
  }

  private trainingMoves(): CommandPayload[] {
    // A run that has made no progress for ten weeks is starved (usually of memory): pause it and stop choosing that recipe.
    const runs = this.mine(this.state.slices.models.trainingRuns);
    const stalled = runs.find(run => run.status === 'running' && run.completedWork === 0 && this.week - run.startedWeek > 10 && /memory/i.test(run.lastBottleneck));
    if (stalled) { this.abandonedRecipes.add(stalled.recipeId); return [{ kind: 'set_job_paused', jobId: stalled.id, paused: true }]; }
    // Resume paused work: plans first, then plain runs the bot did not give up on. Old stuck plans are cancelled.
    const plans = this.mine(this.state.slices.models.developmentPlans).filter(plan => plan.status === 'paused' || plan.status === 'blocked');
    for (const plan of plans) return [this.week - plan.createdWeek > 100 ? { kind: 'cancel_development_plan', planId: plan.id } : { kind: 'set_development_plan_paused', planId: plan.id, paused: false }];
    const paused = runs.filter(run => run.status === 'paused' && !this.abandonedRecipes.has(run.recipeId) && !/development plan/i.test(run.lastBottleneck));
    if (paused.length) return paused.map(run => ({ kind: 'set_job_paused', jobId: run.id, paused: false }));
    if (this.trainingActive() || this.evaluationActive()) return [];
    const starter = this.state.slices.data.packets[CONTENT.starterData.id];
    // The founder's first model: the plain first training run on the starter data.
    if (!this.mine(this.state.slices.models.trainingRuns).length) return starter?.prepared ? [{ kind: 'start_training', baseModelId: CONTENT.seedModel.id, packetId: starter.id }] : [];
    if (!this.established()) return [];
    const models = this.evaluatedModels();
    const base = this.best(models)[0];
    const packets = this.preparedPackets();
    if (!base || !packets.length) return [];
    const cycle = ++this.trainingCycle;
    const moves: CommandPayload[] = [];
    const design = getModelDesignForBase(base);
    const focus = SKILLS[cycle % SKILLS.length];
    const mix = { conversation: 25, documents: 25, coding: 25, tools: 25, reasoning: 0, longContext: 0, multimodal: 0, [focus]: 40 } as typeof design.dataMix;
    const total = Object.values(mix).reduce((a, b) => a + b, 0);
    mix.conversation += 100 - total;
    const custom: Extract<CommandPayload, { kind: 'start_training' }> = { kind: 'start_training', baseModelId: base.id, packetId: packets[0].id, recipeId: 'custom-model-adaptation',
      modelDesign: { ...design, name: `Bot model ${cycle}`, dataMix: mix, computeBudgetCUw: design.computeBudgetCUw + (cycle % 5) * 4 * U } };
    // Every third cycle, hand the job to a development plan instead of running it directly.
    if (cycle % 3 === 0) {
      const spec: DevelopmentPlanSpec = { name: `Bot plan ${cycle}`, training: custom, suiteId: this.has('R1') ? 'expanded-capabilities-1' : 'basic-conversation-1', feeBudgetCents: 0, cashReserveCents: 4 * this.weeklyCost(), deadlineWeek: this.week + 60 };
      try { spec.feeBudgetCents = developmentQuote(this.state, spec, CONTENT).totalFeeCents; moves.push({ kind: 'start_development_plan', ...spec }); } catch { /* quote unavailable */ }
    }
    moves.push(custom);
    // Variations a player tries when the obvious next step no longer improves: other strong bases and other focus skills.
    for (const [index, other] of this.best(models).slice(1, 3).entries()) {
      const otherDesign = getModelDesignForBase(other), otherFocus = SKILLS[(cycle + index + 1) % SKILLS.length];
      const otherMix = { conversation: 20, documents: 20, coding: 20, tools: 20, reasoning: 0, longContext: 0, multimodal: 0, [otherFocus]: 40 } as typeof design.dataMix;
      moves.push({ kind: 'start_training', baseModelId: other.id, packetId: packets[(cycle + index) % packets.length].id, recipeId: 'custom-model-adaptation',
        modelDesign: { ...otherDesign, name: `Bot variant ${cycle}-${index}`, dataMix: otherMix, computeBudgetCUw: otherDesign.computeBudgetCUw + ((cycle + index) % 4) * 8 * U } });
    }
    const packetFor = (catalogId: string) => packets.find(packet => (packet as { catalogId?: string }).catalogId === catalogId)?.id;
    const broad = ['broad-corpus-1', 'broad-corpus-2', 'broad-corpus-3'].map(packetFor).filter((id): id is string => !!id);
    const coding = packetFor('specialist-coding-1'), documents = packetFor('specialist-documents-1');
    if (coding) moves.push({ kind: 'start_training', recipeId: 'coding-tools-adaptation', baseModelId: this.best(models, 'coding')[0].id, packetId: coding });
    if (documents) moves.push({ kind: 'start_training', recipeId: 'document-adaptation', baseModelId: this.best(models, 'documents')[0].id, packetId: documents });
    moves.push({ kind: 'start_training', recipeId: 'behavior-reliability', baseModelId: base.id, packetId: packets[0].id });
    moves.push({ kind: 'start_training', recipeId: 'calibration-curriculum', baseModelId: base.id, packetId: packets[0].id });
    // Foundations hold tens of MU of rented workspace for months: only a well-funded lab starts one.
    const canAfford = (family: string) => this.company.cashCents >= (family === 'medium' ? 30_000_000 : 100_000_000) && this.weeklyRevenue() > this.weeklyCost();
    if (broad.length >= 3 && canAfford('large')) moves.push({ kind: 'start_training', recipeId: 'large-foundation', baseModelId: CONTENT.seedModel.id, packetId: broad[0], packetIds: [...broad, ...(coding ? [coding] : []), ...(documents ? [documents] : [])] });
    // A custom foundation one family above the best model so far.
    const families = ['compact', 'medium', 'large', 'frontier'] as const;
    const next = families[Math.min(families.length - 1, families.indexOf(base.family as typeof families[number]) + 1)];
    if (next && broad.length && canAfford(next)) {
      const family = MODEL_DESIGN_FAMILIES[next];
      moves.push({ kind: 'start_training', recipeId: 'custom-model-foundation', baseModelId: CONTENT.seedModel.id, packetId: broad[0], packetIds: [...broad, ...(coding ? [coding] : []), ...(documents ? [documents] : [])],
        modelDesign: { ...design, mode: 'foundation', family: next, name: `Bot ${family.name} ${cycle}`, parameterMillions: family.defaultMillions, sparsityBps: 0, computeBudgetCUw: family.defaultComputeCUw, dataMix: mix } });
    }
    if (broad.length && canAfford('medium')) moves.push({ kind: 'start_training', recipeId: 'medium-foundation', baseModelId: CONTENT.seedModel.id, packetId: broad[0], packetIds: [broad[0], ...(coding ? [coding] : []), ...(documents ? [documents] : [])] });
    // Rotate which kind of training goes first so every path gets used.
    const foundationRunning = this.mine(this.state.slices.models.trainingRuns).some(run => run.status === 'running' && this.isFoundation(run.recipeId));
    const usable = moves.filter(move => move.kind !== 'start_training' || !this.abandonedRecipes.has(move.recipeId ?? '') && !(foundationRunning && this.isFoundation(move.recipeId ?? '')));
    const shift = cycle % usable.length;
    return [...usable.slice(shift), ...usable.slice(0, shift)];
  }

  private productMoves(): CommandPayload[] {
    const moves: CommandPayload[] = [];
    const offers = this.offers();
    const evaluated = this.evaluatedModels();
    if (!evaluated.length) return moves;
    for (const kind of PRODUCT_KINDS) {
      if (offers.some(offer => offer.kind === kind)) continue;
      const skill = kind === 'developer-api' ? 'coding' : kind === 'business-docs' ? 'documents' : 'conversation';
      for (const model of this.best(evaluated, skill).slice(0, 2)) moves.push({ kind: 'deploy_product', productKind: kind, modelId: model.id, ...DEFAULT_PRICES[kind] });
    }
    // Upgrade a live product to a clearly better evaluated model.
    for (const offer of offers) {
      if (offer.status !== 'active') continue;
      const current = this.state.slices.models.versions[this.state.slices.products.deployments[offer.deploymentId]?.modelId];
      const skill = offer.kind === 'developer-api' ? 'coding' : offer.kind === 'business-docs' ? 'documents' : 'conversation';
      const better = this.best(evaluated, skill)[0];
      if (current && better && better.id !== current.id && better.capabilityBps[skill] > current.capabilityBps[skill] + 200 && better.reliabilityBps >= current.reliabilityBps - 100
        && !this.rejectedUpgrades.has(offer.id + '>' + better.id)) moves.push({ kind: 'upgrade_product', productId: offer.id, modelId: better.id });
    }
    return moves;
  }

  /** Raise each live product's price by about 15%, the simplest lever on a loss-making service. */
  private priceMoves(): CommandPayload[] {
    const moves: CommandPayload[] = [];
    for (const offer of this.offers()) {
      const contract = this.state.slices.products.contracts[offer.contractId];
      if (!contract) continue;
      const priceCents = Math.ceil(contract.weeklyPriceCents * 1.15 / 100) * 100;
      // Never more than double the launch price: past that, customers leave faster than margins grow.
      // Business customers renew well only up to a quarter above the going rate.
      if (priceCents > (offer.kind === 'business-docs' ? 1.25 : 2) * DEFAULT_PRICES[offer.kind].priceCents) continue;
      moves.push({ kind: 'set_product_terms', productId: offer.id, priceCents, allowance: contract.allowance });
    }
    return moves;
  }

  /**
   * Ten weeks after a model upgrade, compare the product's billing with the week
   * before it. If it fell by more than a fifth, move back to the previous model
   * and do not offer that model to that product again.
   */
  private checkUpgrades() {
    const products = this.state.slices.products;
    for (const watch of [...this.upgradeWatch]) {
      if (this.week < watch.week + 10) continue;
      this.upgradeWatch.splice(this.upgradeWatch.indexOf(watch), 1);
      const offer = products.offers[watch.productId];
      if (!offer || offer.retiredWeek !== undefined) continue;
      const billed = products.lastUsage[offer.id]?.billedCents ?? 0;
      if (billed < 0.8 * watch.billedBefore && this.liveModel(offer.id) === watch.modelId) {
        this.rejectedUpgrades.add(offer.id + '>' + watch.modelId);
        this.attempt('products', { kind: 'upgrade_product', productId: offer.id, modelId: watch.previousModelId }, 'essential');
      }
    }
  }

  private hiringMoves(): CommandPayload[] {
    if (!this.established()) return [];
    const team = this.staff();
    if (this.queued('hire_staff').length) return [];
    // A core team first, as long as there is cash for most of a year of current costs.
    const core: StaffRole[] = ['ml', 'ml', 'research', 'data', 'commercial', 'infrastructure'];
    const missing = core.find((role, index) => team.filter(member => member.role === role).length < core.slice(0, index + 1).filter(item => item === role).length);
    if (missing) return [{ kind: 'hire_staff', role: missing }];
    // Then grow with revenue.
    const margin = this.weeklyRevenue() - this.weeklyCost();
    const cap = Math.min(40, 6 + Math.floor(Math.max(0, this.weeklyRevenue()) / 300_000));
    if (team.length >= cap || margin < 30_000) return [];
    const role = this.has('R16') ? HIRING_ORDER[team.length % HIRING_ORDER.length] : HIRING_ORDER.filter(item => item !== 'hardware')[team.length % (HIRING_ORDER.length - 1)];
    return [{ kind: 'hire_staff', role }, { kind: 'hire_staff', role: 'ml' }];
  }

  private businessMoves(): CommandPayload[] {
    const moves: CommandPayload[] = [];
    const evaluated = this.evaluatedModels();
    const contracts = this.mine(this.state.slices.products.commercialContracts);
    for (const customer of BUSINESS_CUSTOMERS) {
      if (contracts.some(contract => contract.customerId === customer.id && contract.status !== 'expired' && contract.status !== 'terminated')) continue;
      const model = this.best(evaluated, customer.domain)[0];
      if (model) for (const kind of customer.kinds) moves.push({ kind: 'sign_business_contract', customerId: customer.id, modelId: model.id, contractKind: kind });
    }
    for (const contract of contracts) if (!contract.autoRenew && contract.status === 'active') moves.push({ kind: 'set_business_renewal', contractId: contract.id, renew: true });
    return moves;
  }

  // ---------- playing and measuring ----------
  /** The founder's first eight weeks: prepare data, train, test and launch Basic Chat. */
  private opening() {
    this.submit('opening', { kind: 'prepare_data', packetId: CONTENT.starterData.id });
    this.submit('opening', { kind: 'allocate_compute', serving: 0, development: 4 * U, research: 0 });
  }

  private settlePending() {
    const still: typeof this.pending = [];
    for (const item of this.pending) {
      const receipt = this.state.commandReceipts[item.id];
      if (!receipt) { if (this.state.queuedCommands.some(command => command.id === item.id)) still.push(item); continue; }
      if (receipt.status === 'accepted') { this.stats(item.system).applied++; this.appliedByKind[item.kind] = (this.appliedByKind[item.kind] ?? 0) + 1; }
      else { this.stats(item.system).failed++; this.reject(receipt.reason?.message); }
    }
    this.pending = still;
  }

  play(weeks: number): BotRun {
    const tickMs: number[] = [], wallTickMs: number[] = [], samples: WeekSample[] = [];
    let stopped: BotRun['stopped'];
    if (this.week === 0) this.opening();
    const target = this.week + weeks;
    while (this.week < target) {
      if (this.week > 0) this.decide();
      const started = performance.now(), cpuStarted = process.cpuUsage();
      const result = advanceWeek(this.state, CONTENT, undefined, this.options.recover === undefined ? {} : { recover: this.options.recover });
      const cpu = process.cpuUsage(cpuStarted);
      wallTickMs.push(performance.now() - started);
      tickMs.push((cpu.user + cpu.system) / 1000);
      if (!result.accepted) { stopped = { week: this.week + 1, reason: result.reason?.message ?? 'The week could not finish.' }; break; }
      if (result.recovered) this.recoveredWeeks++;
      this.state = result.state;
      this.settlePending();
      this.options.onWeek?.(this.state);
      this.minimumCashCents = Math.min(this.minimumCashCents, this.company.cashCents);
      this.losingStreak = this.company.lastWeek.revenueCents < this.company.lastWeek.operatingExpenseCents && this.launched() ? this.losingStreak + 1 : 0;
      if (this.week % this.options.sampleEvery === 0) {
        const sample = this.sample(tickMs.slice(-this.options.sampleEvery), wallTickMs.slice(-this.options.sampleEvery));
        samples.push(sample);
        this.options.onSample?.(sample, this);
      }
      if (this.company.bankruptWeek !== undefined) { stopped = { week: this.week, reason: 'bankrupt' }; break; }
    }
    return { state: this.state, weeksPlayed: this.week, stopped, bankruptWeek: this.company.bankruptWeek, samples, tickMs, wallTickMs, systems: structuredClone(this.systems), appliedByKind: { ...this.appliedByKind }, rejections: { ...this.rejections }, crises: this.crises, loans: this.loans, recoveredWeeks: this.recoveredWeeks, minimumCashCents: this.minimumCashCents };
  }

  /** `window` holds CPU times of recent ticks, `wallWindow` their wall times. */
  sample(window: readonly number[], wallWindow: readonly number[] = window): WeekSample {
    const state = this.state;
    let saveChars = 0, saveGzipBytes = 0;
    if (!this.options.skipSaveSize) {
      try { const text = serializeState(state); saveChars = text.length; saveGzipBytes = gzipSync(text).byteLength; }
      catch (error) { this.reject('save failed: ' + (error instanceof Error ? error.message : String(error))); saveChars = -1; saveGzipBytes = -1; }
    }
    const sectionChars: Record<string, number> = {};
    for (const [key, value] of Object.entries(state)) {
      if (key === 'slices') for (const [slice, data] of Object.entries(state.slices)) sectionChars['slices.' + slice] = JSON.stringify(data).length;
      else sectionChars[key] = JSON.stringify(value ?? null).length;
    }
    const { records, patterns } = measureRecords(state, this.options.topRecords, 4 * this.options.topRecords);
    return {
      week: state.week, tickMs: median(window), wallTickMs: median(wallWindow), saveChars, saveGzipBytes,
      cashCents: this.company.cashCents, revenueCents: this.company.lastWeek.revenueCents, expenseCents: this.company.lastWeek.operatingExpenseCents,
      staff: this.staff().length, computeCU: (this.fleet.cloudCU + this.fleet.ownedCU) / U, activeProducts: this.offers().length,
      counts: {
        commandReceipts: Object.keys(state.commandReceipts).length, journal: state.journal.length, ledger: state.slices.company.ledger.length,
        postedFacts: Object.keys(state.slices.company.postedFacts).length, reports: Object.keys(state.slices.models.reports).length,
        modelVersions: Object.keys(state.slices.models.versions).length, queuedCommands: state.queuedCommands.length,
        trainingRuns: Object.keys(state.slices.models.trainingRuns).length, evaluationRuns: Object.keys(state.slices.models.evaluationRuns).length,
      },
      largestRecords: records, largestPatterns: patterns, sectionChars,
    };
  }
}

/** A key that names one record among many (an id), rather than a fixed field. */
function isRecordKey(key: string, siblings: number): boolean {
  return /^\d+$/.test(key) || siblings > 24 || /[-:]\w*\d/.test(key) || /^(company|product|model|report|command|bot|staff|rival|training|evaluation|offer|contract|packet)[-:]/.test(key);
}

/** Walk the state and list the largest objects/arrays, singly and grouped by path pattern. */
export function measureRecords(state: unknown, top = 15, topPatterns = top): { records: RecordSize[]; patterns: RecordSize[] } {
  const records: RecordSize[] = [];
  const patterns = new Map<string, number>();
  const walk = (value: unknown, path: string, pattern: string) => {
    if (!value || typeof value !== 'object') return;
    const entries = Array.isArray(value) ? value.map((item, index) => [String(index), item] as const) : Object.entries(value);
    records.push({ path, size: entries.length });
    patterns.set(pattern, (patterns.get(pattern) ?? 0) + entries.length);
    for (const [key, child] of entries) {
      if (!child || typeof child !== 'object') continue;
      const generic = Array.isArray(value) || isRecordKey(key, entries.length);
      walk(child, path ? `${path}.${key}` : key, `${pattern ? pattern + '.' : ''}${generic ? '*' : key}`);
    }
  };
  walk(state, '', '');
  const largest = (list: RecordSize[], count: number) => list.filter(item => item.path).sort((a, b) => b.size - a.size || a.path.localeCompare(b.path)).slice(0, count);
  return { records: largest(records, top), patterns: largest([...patterns].map(([path, size]) => ({ path, size })), topPatterns) };
}
