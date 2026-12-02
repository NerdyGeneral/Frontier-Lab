import type { GameState } from '../contracts/types';

/* Training studio stage 1 (docs/MODEL_AND_AI_DESIGN.md section 3.4). Every custom design saved
 * before the studio gains the studio's required fields, filled with the neutral values, which
 * give every model, plan and forecast exactly the numbers it had. Designs are found wherever the
 * save holds them: models, training plans, development plans, queued commands and receipts. The
 * values below are copies of what the version before the studio meant; they must never be edited,
 * so this step gives the same result however the live tables change later. */

/** The window and caution each saved tier stood for before the studio. */
const CONTEXT_K: Readonly<Record<string, number>> = { standard: 32, extended: 128, ultra: 512 };
const CAUTION_BPS: Readonly<Record<string, number>> = { balanced: 0, careful: 10000, expressive: -10000 };
const DOMAINS = ['conversation', 'documents', 'coding', 'tools', 'reasoning', 'longContext', 'multimodal'] as const;
const EFFECT_KEYS = ['computeIntensityBps', 'residentMemoryBps', 'workspaceMemoryBps', 'hardwareServingBps', 'runtimeServingBps', 'evidenceBps', 'setupFeeBps'] as const;
const SPEC_KEYS = ['name', 'mode', 'family', 'parameterMillions', 'sparsityBps', 'computeBudgetCUw', 'dataMix'];
const RECEIPT_KEYS = ['spec', 'researchLevel', 'frontierRating', 'servingWorkBps', 'requiredEvidence', 'ceilings', 'advancedCeilings'];

type Bag = Record<string, unknown>;
const isBag = (value: unknown): value is Bag => !!value && typeof value === 'object' && !Array.isArray(value);
const choice = (spec: Bag, field: 'contextWindow' | 'behavior'): string | undefined => isBag(spec.customization) ? spec.customization[field] as string | undefined : undefined;

function fillSpec(spec: Bag): void {
  spec.architecture ??= { version: 1, backbone: 'transformer', layers: 24, heads: 16, contextK: CONTEXT_K[choice(spec, 'contextWindow') ?? 'standard'] ?? 32 };
  spec.curriculum ??= { version: 1, stages: [{ kind: 'broad', shareBps: 10000, focus: null, strengthBps: 0 }] };
  spec.character ??= { version: 1, cautionBps: CAUTION_BPS[choice(spec, 'behavior') ?? 'balanced'] ?? 0 };
  spec.run ??= { version: 1, checkpoints: 'midpoint' };
}
function fillReceipt(receipt: Bag): void {
  if (receipt.studio !== undefined) return;
  const spec = receipt.spec as Bag, budget = spec.computeBudgetCUw as number;
  const saved = isBag(receipt.customization) && isBag(receipt.customization.effects) ? receipt.customization.effects : undefined;
  const skills = isBag(saved?.skillBps) ? saved.skillBps : {};
  // The customization effects applied before the studio are its composed effects; no other row applied.
  const effects = { skillBps: Object.fromEntries(DOMAINS.map(domain => [domain, (skills[domain] as number | undefined) ?? 10000])),
    ...Object.fromEntries(EFFECT_KEYS.map(key => [key, (saved?.[key] as number | undefined) ?? 10000])),
    reliabilityDeltaBps: (saved?.reliabilityDeltaBps as number | undefined) ?? 0, latencyBps: 10000 };
  receipt.studio = { version: 1, effects, effectiveBudgetCUw: budget,
    stages: [{ kind: 'broad', shareBps: 10000, focus: null, strengthBps: 0, startWork: 0, endWork: budget, learnWeightBps: 10000, kBps: 10000,
      evidenceBps: 10000, targetDeltaBps: Object.fromEntries(DOMAINS.map(domain => [domain, 0])), reliabilityDeltaBps: 0 }] };
}
function visit(value: unknown, seen: Set<object>): void {
  if (!value || typeof value !== 'object' || seen.has(value)) return;
  seen.add(value);
  if (Array.isArray(value)) { for (const item of value) visit(item, seen); return; }
  const bag = value as Bag;
  for (const child of Object.values(bag)) visit(child, seen);
  if (SPEC_KEYS.every(key => Object.hasOwn(bag, key)) && isBag(bag.dataMix)) fillSpec(bag);
  if (RECEIPT_KEYS.every(key => Object.hasOwn(bag, key)) && isBag(bag.spec)) fillReceipt(bag);
}

/** Fills, in place, the training studio fields of every saved custom design and design receipt.
 * Safe on a state that holds none, and on a state that already has them. */
export function backfillStudioStage1(state: GameState): void {
  visit(state.slices, new Set());
  visit(state.queuedCommands, new Set());
  visit(state.commandReceipts, new Set());
  visit(state.scheduled, new Set());
}
