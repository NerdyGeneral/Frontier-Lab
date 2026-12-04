import assert from 'node:assert/strict';
import { CONTENT } from '../../src/content/catalog';
import type { GameState } from '../../src/contracts/types';
import { RESOURCE_SCALE as U } from '../../src/contracts/types';
import { advanceWeek } from '../../src/core/engine';
import { NaturalBusinessCampaign } from './wave5-business';

export const EXPANSION_RESEARCH_PATH = ['R1A', 'R2A', 'R6', 'R9', 'R9A', 'R10', 'R5', 'R11', 'R15'] as const;
export const EXPANSION_CAMPAIGN_WEEKS = 260;

interface CampaignObservations {
  beforeWeek?: (run: ExpansionCampaign) => void;
  afterWeek?: (previous: GameState, run: ExpansionCampaign) => void;
}

export class ExpansionCampaign extends NaturalBusinessCampaign {
  readonly cpuTickMs: number[] = [];

  constructor(private readonly observations: CampaignObservations) {
    super(undefined, 'expansion11-budget');
  }

  override step(count = 1): this {
    for (let index = 0; index < count; index++) {
      const previous = this.state;
      this.observations.beforeWeek?.(this);
      this.manageCapacity();
      const queued = this.state.queuedCommands.filter(command => command.companyId === this.state.playerCompanyId);
      const started = process.cpuUsage();
      const tick = advanceWeek(this.state, CONTENT, undefined, { recover: false });
      const cpu = process.cpuUsage(started);
      this.cpuTickMs.push((cpu.user + cpu.system) / 1000);
      assert.ok(tick.accepted && !tick.recovered, `Week ${this.week + 1}: ${tick.reason?.message} ${JSON.stringify(tick.failedIn)}`);
      this.state = tick.state;
      for (const command of queued) {
        const receipt = this.state.commandReceipts[command.id];
        assert.equal(receipt?.status, 'accepted', `Week ${this.week}, ${command.payload.kind}: ${receipt?.reason?.message}`);
      }
      this.minimumCashCents = Math.min(this.minimumCashCents, this.cash);
      this.observations.afterWeek?.(previous, this);
    }
    return this;
  }
}

/** One garage opening and paid training path used by both engines. Extra actions run from the hooks. */
export function startExpansionCampaign(observations: CampaignObservations = {}): ExpansionCampaign {
  const lab = new ExpansionCampaign(observations);
  lab.queue({ kind: 'prepare_data', packetId: CONTENT.starterData.id });
  lab.queue({ kind: 'allocate_compute', serving: 0, development: 4 * U, research: 0 });
  lab.step(2);
  lab.founder('ml');
  const starter = lab.train({ baseModelId: CONTENT.seedModel.id, packetId: CONTENT.starterData.id });
  lab.founder('research');
  lab.evaluate(starter, 'basic-conversation-1');
  lab.founder('ml');
  const chat = 'product:' + lab.queue({ kind: 'deploy_product', modelId: starter, priceCents: 1200, allowance: 100 });
  lab.queue({ kind: 'allocate_compute', serving: 2 * U, development: 0, research: 0 });
  lab.step();
  lab.founder('commercial');
  lab.queue({ kind: 'set_cloud_capacity', cu: 2 * U });
  lab.step();
  lab.autoCapacity = true;
  lab.funded(10_000_000);
  for (const [role, count] of [['ml', 2], ['research', 1], ['data', 1], ['commercial', 1], ['infrastructure', 1]] as const) lab.hire(role, count);

  lab.privateServingCU = 2;
  lab.privateMemoryMU = 8;
  lab.budgets(6, 4, 6);
  for (const id of ['R1', 'R1A', 'R2', 'R2A', 'R6', 'R9', 'R9A', 'R10', 'R5', 'R11', 'R5A', 'R11A']) lab.discover(id);
  for (const method of ['deduplication', 'action-receipts'] as const) {
    lab.queue({ kind: 'start_system_rollout', method });
    lab.until(state => Object.values(state.slices.research.systemRollouts).some(row => row.companyId === state.playerCompanyId && row.method === method && row.status === 'active'), 16, method);
  }
  const coding = lab.prepare('specialist-coding-1', 9500);
  let api = lab.train({ recipeId: 'coding-tools-adaptation', baseModelId: CONTENT.seedModel.id, packetId: coding, profile: 'ambitious' });
  api = lab.train({ recipeId: 'behavior-reliability', baseModelId: api, packetId: coding });
  api = lab.train({ recipeId: 'calibration-curriculum', baseModelId: api, packetId: coding });
  lab.evaluate(api);
  lab.queue({ kind: 'deploy_product', productKind: 'developer-api', modelId: api, priceCents: 6000, allowance: 600,
    features: { memory: false, extendedContext: true, deepReasoning: true } });
  lab.until(() => lab.offers().some(offer => offer.kind === 'developer-api' && offer.status === 'active'), 12, 'API launch');

  const consumer = lab.train({ recipeId: 'calibration-curriculum', baseModelId: starter, packetId: CONTENT.starterData.id });
  lab.evaluate(consumer);
  lab.evaluate(consumer, 'behavior-cases-1');
  lab.queue({ kind: 'upgrade_product', productId: chat, modelId: consumer });
  lab.until(state => state.slices.products.offers[chat].status === 'active'
    && state.slices.products.deployments[state.slices.products.offers[chat].deploymentId].modelId === consumer, 12, 'early calibrated Chat upgrade');

  const documents = lab.prepare('specialist-documents-1', 9500), broad = lab.prepare('broad-corpus-1', 9500);
  lab.budgets(12, 4, 24);
  let assistant = lab.train({ recipeId: 'medium-foundation', baseModelId: CONTENT.seedModel.id, packetId: broad, packetIds: [broad, coding, documents] });
  lab.workshopMemoryMU = 16;
  assistant = lab.train({ recipeId: 'calibration-curriculum', baseModelId: assistant, packetId: documents });
  assistant = lab.train({ recipeId: 'planner-curriculum', baseModelId: assistant, packetId: coding });
  lab.evaluate(assistant);
  lab.evaluate(assistant, 'behavior-cases-1');
  lab.evaluate(assistant, 'advanced-capabilities-1');
  lab.discover('R15');
  lab.queue({ kind: 'start_system_rollout', method: 'research-assistant' });
  lab.until(state => Object.values(state.slices.research.systemRollouts).some(row => row.companyId === state.playerCompanyId && row.method === 'research-assistant' && row.status === 'active'), 16, 'R15 rollout');
  lab.queue({ kind: 'upgrade_product', productId: chat, modelId: assistant });
  lab.until(state => state.slices.products.offers[chat].status === 'active'
    && state.slices.products.deployments[state.slices.products.offers[chat].deploymentId].modelId === assistant, 12, 'medium Chat upgrade');
  lab.budgets(2, 2, 14);
  lab.discover('R4');
  lab.discover('R4C');
  assert.ok(lab.week < EXPANSION_CAMPAIGN_WEEKS, `The playbook should finish its investments by Week ${EXPANSION_CAMPAIGN_WEEKS}, finished ${lab.week}.`);
  return lab;
}

export function playExpansionCampaign(observations: CampaignObservations = {}): ExpansionCampaign {
  const lab = startExpansionCampaign(observations);
  lab.step(EXPANSION_CAMPAIGN_WEEKS - lab.week);
  return lab;
}
