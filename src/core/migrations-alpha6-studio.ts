import type { GameState } from '../contracts/types';

/* Training studio stage 3 (docs/MODEL_AND_AI_DESIGN.md sections 4.1, 4.4, 4.6 and 17.3). Every custom
 * design and design receipt saved before the alternative backbones gains its required fields, filled
 * with what it already was: a transformer keeps all of its attention, and its receipt records no
 * weekly training limit, no change to memory per account, response time or confident errors, the
 * context window its design saved (which new deployments with Extended context read, as the design
 * says for every studio model; a deployment already serving keeps working) and the long-context
 * bonus every product already paid. These give every model, plan and forecast exactly the numbers it
 * had. The values are copies of what alpha.5 meant; they must never be edited, so this step gives the
 * same result however the live tables change later. Designs are found wherever the save holds them. */

const ATTENTION_SHARE_BPS = 10000;
const ARCHITECTURE_RECEIPT = { weeklyTrainingCapCUw: null, sessionMemoryBps: 10000, responseTimeBps: 10000, confidentErrorBps: 10000, contextFeatureBonusBps: 1000 } as const;
const SPEC_KEYS = ['name', 'mode', 'family', 'parameterMillions', 'sparsityBps', 'computeBudgetCUw', 'dataMix', 'architecture'];
const RECEIPT_KEYS = ['spec', 'researchLevel', 'frontierRating', 'servingWorkBps', 'requiredEvidence', 'ceilings', 'advancedCeilings', 'studio'];

type Bag = Record<string, unknown>;
const isBag = (value: unknown): value is Bag => !!value && typeof value === 'object' && !Array.isArray(value);

function visit(value: unknown, seen: Set<object>): void {
  if (!value || typeof value !== 'object' || seen.has(value)) return;
  seen.add(value);
  if (Array.isArray(value)) { for (const item of value) visit(item, seen); return; }
  const bag = value as Bag;
  for (const child of Object.values(bag)) visit(child, seen);
  if (SPEC_KEYS.every(key => Object.hasOwn(bag, key)) && isBag(bag.dataMix) && isBag(bag.architecture) && !Object.hasOwn(bag.architecture, 'attentionShareBps'))
    bag.architecture.attentionShareBps = ATTENTION_SHARE_BPS;
  if (RECEIPT_KEYS.every(key => Object.hasOwn(bag, key)) && isBag(bag.spec) && isBag(bag.studio) && !Object.hasOwn(bag.studio, 'architecture'))
    bag.studio.architecture = { ...ARCHITECTURE_RECEIPT, contextK: isBag(bag.spec.architecture) && Number.isSafeInteger(bag.spec.architecture.contextK) ? bag.spec.architecture.contextK : null };
}

/** Fills, in place, the backbone fields of every saved custom design and design receipt. Safe on a
 * state that holds none, and on a state that already has them. */
export function backfillStudioStage3(state: GameState): void {
  visit(state.slices, new Set());
  visit(state.queuedCommands, new Set());
  visit(state.commandReceipts, new Set());
  visit(state.scheduled, new Set());
}
