import type { GameState } from '../contracts/types';

/* Training studio stage 2 (docs/MODEL_AND_AI_DESIGN.md sections 7, 9.1 and 17.2). Every custom
 * design and design receipt saved before the Run layer gains its required fields, filled with the
 * neutral values: the balanced profile without variance, the standard workspace, normal priority,
 * no branch, no red-team change to behavior, and the quarter of a falling skill an adaptation has
 * always kept losing. These give every model, plan and forecast exactly the numbers it had. The
 * values are copies of what alpha.4 meant; they must never be edited, so this step gives the same
 * result however the live tables change later. Designs are found wherever the save holds them. */

const RUN = { profile: 'balanced', workspace: 'standard', priority: 'normal', branch: false } as const;
const RUN_RECEIPT = { profileWorkBps: 10000, targetBonusBps: 0, workspaceWorkBps: 10000, workspaceMemoryBps: 10000, requestPriority: 40, branch: null } as const;
const PARENT_LOSS_BPS = 2500;
const SPEC_KEYS = ['name', 'mode', 'family', 'parameterMillions', 'sparsityBps', 'computeBudgetCUw', 'dataMix', 'run'];
const RECEIPT_KEYS = ['spec', 'researchLevel', 'frontierRating', 'servingWorkBps', 'requiredEvidence', 'ceilings', 'advancedCeilings', 'studio'];

type Bag = Record<string, unknown>;
const isBag = (value: unknown): value is Bag => !!value && typeof value === 'object' && !Array.isArray(value);

function fillSpec(spec: Bag): void {
  const run = spec.run as Bag;
  for (const [key, value] of Object.entries(RUN)) if (!Object.hasOwn(run, key)) run[key] = value;
}
function fillReceipt(receipt: Bag): void {
  const studio = receipt.studio as Bag;
  if (!Object.hasOwn(studio, 'run')) studio.run = { ...RUN_RECEIPT };
  if (!Object.hasOwn(studio, 'parentLossBps')) studio.parentLossBps = PARENT_LOSS_BPS;
  if (Array.isArray(studio.stages)) for (const stage of studio.stages) if (isBag(stage) && !Object.hasOwn(stage, 'behaviorBps')) stage.behaviorBps = { falseRefusalBps: 10000, unsafeComplianceBps: 10000 };
}
function visit(value: unknown, seen: Set<object>): void {
  if (!value || typeof value !== 'object' || seen.has(value)) return;
  seen.add(value);
  if (Array.isArray(value)) { for (const item of value) visit(item, seen); return; }
  const bag = value as Bag;
  for (const child of Object.values(bag)) visit(child, seen);
  if (SPEC_KEYS.every(key => Object.hasOwn(bag, key)) && isBag(bag.dataMix) && isBag(bag.run)) fillSpec(bag);
  if (RECEIPT_KEYS.every(key => Object.hasOwn(bag, key)) && isBag(bag.spec) && isBag(bag.studio)) fillReceipt(bag);
}

/** Fills, in place, the Run layer fields of every saved custom design and design receipt. Safe on
 * a state that holds none, and on a state that already has them. */
export function backfillStudioStage2(state: GameState): void {
  visit(state.slices, new Set());
  visit(state.queuedCommands, new Set());
  visit(state.commandReceipts, new Set());
  visit(state.scheduled, new Set());
}
