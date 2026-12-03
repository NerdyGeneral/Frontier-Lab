/**
 * Complete builds: the eight simple-view templates and four further balance archetypes.
 * MOVED (stage 1): Balanced starter, Coding partner (without reinforce) and Assured guardian (without
 * red-team or charter) now live in src/content/training-studio-templates.ts, which wins wherever the
 * two differ. The other builds below remain a proposal for later stages.
 * Destination: src/content/training-studio-templates.ts (templates only; archetypes stay in tests as
 * balance fixtures, tests/training-studio-balance.test.ts). Every setting of the four layers is filled.
 * Source: new. Numbers produced by these builds are in docs/MODEL_AND_AI_DESIGN.md section 15 (computed, not typed).
 */
import type { SkillBps, StudioBuild } from './types';

const U = 1_000_000_000;
const mix = (conversation: number, documents: number, coding: number, tools: number, reasoning: number, longContext: number, multimodal: number): SkillBps =>
  ({ conversation, documents, coding, tools, reasoning, longContext, multimodal });
const run = { profile: 'balanced', workspace: 'standard', checkpoints: 'stage-ends', priority: 'normal' } as const;

/** Simple-view templates. A new player can pick one and press Start; every control is pre-set. */
export const TEMPLATES: readonly StudioBuild[] = [
  { id: 'starter', name: 'Balanced starter', note: 'Today\'s default design, unchanged: the neutral point of every new dial.',
    backbone: 'transformer', attentionShareBps: 10000, sizeClass: 'compact', parameterMillions: 4000, layers: 24, heads: 16, contextK: 32,
    precision: 'full', sparsityBps: 0, attention: 'standard', objective: 'generalist', system: { kind: 'none' },
    dataMix: mix(50, 20, 15, 15, 0, 0, 0), stages: [{ kind: 'pretrain', shareBps: 10000 }], schedule: 'even',
    charter: null, cautionBps: 0, budgetCUw: 24 * U, ...run, checkpoints: 'midpoint' },
  { id: 'support-bot', name: 'Support desk', note: 'Cheap, polite, rarely wrong with confidence. Casual and regular consumers.',
    backbone: 'recurrent', attentionShareBps: 0, sizeClass: 'compact', parameterMillions: 2000, layers: 16, heads: 16, contextK: 16,
    precision: 'int8', sparsityBps: 0, attention: 'standard', objective: 'generalist', system: { kind: 'none' },
    dataMix: mix(60, 30, 0, 10, 0, 0, 0), stages: [{ kind: 'pretrain', shareBps: 8000 }, { kind: 'align', shareBps: 2000 }], schedule: 'even',
    charter: { oversight: 15, truth: 25, harmAvoidance: 20, helpfulness: 40, cooperation: 0, initiative: 0 }, cautionBps: 3000, budgetCUw: 48 * U, ...run },
  { id: 'enterprise', name: 'Enterprise documents', note: 'Careful long-document assistant that earns the conduct premium.',
    backbone: 'hybrid', attentionShareBps: 5000, sizeClass: 'medium', parameterMillions: 16000, layers: 32, heads: 32, contextK: 128,
    precision: 'full', sparsityBps: 0, attention: 'grouped-query', objective: 'grounded', system: { kind: 'none' },
    dataMix: mix(25, 45, 0, 10, 0, 20, 0), stages: [{ kind: 'pretrain', shareBps: 6500 }, { kind: 'align', shareBps: 2500 }, { kind: 'red-team', shareBps: 1000 }], schedule: 'even',
    charter: { oversight: 30, truth: 30, harmAvoidance: 30, helpfulness: 10, cooperation: 0, initiative: 0 }, cautionBps: 6000, budgetCUw: 600 * U, ...run },
  { id: 'coder', name: 'Coding partner', note: 'Deep network pushed hard on code; weak at chat.',
    backbone: 'transformer', attentionShareBps: 10000, sizeClass: 'medium', parameterMillions: 24000, layers: 48, heads: 24, contextK: 64,
    precision: 'full', sparsityBps: 0, attention: 'grouped-query', objective: 'agentic', system: { kind: 'none' },
    dataMix: mix(10, 10, 45, 25, 10, 0, 0), stages: [{ kind: 'pretrain', shareBps: 6000 }, { kind: 'specialise', shareBps: 2500, focus: 'coding', strengthBps: 7000 }, { kind: 'reinforce', shareBps: 1500 }], schedule: 'even',
    charter: null, cautionBps: 0, budgetCUw: 900 * U, ...run },
  { id: 'analyst', name: 'Long-context analyst', note: 'State-space model reading a million tokens at half the usual price.',
    backbone: 'state-space', attentionShareBps: 0, sizeClass: 'compact', parameterMillions: 8000, layers: 24, heads: 16, contextK: 1024,
    precision: 'full', sparsityBps: 0, attention: 'standard', objective: 'grounded', system: { kind: 'stateful', stateSlots: 256, memory: 'selective', repair: false },
    dataMix: mix(10, 30, 0, 5, 10, 45, 0), stages: [{ kind: 'pretrain', shareBps: 7500 }, { kind: 'align', shareBps: 2500 }], schedule: 'even',
    charter: { oversight: 25, truth: 60, harmAvoidance: 0, helpfulness: 0, cooperation: 10, initiative: 5 }, cautionBps: 2000, budgetCUw: 500 * U, ...run },
  { id: 'agent', name: 'Tool agent', note: 'Plans, acts and checks itself; reinforced then red-teamed.',
    backbone: 'transformer', attentionShareBps: 10000, sizeClass: 'large', parameterMillions: 48000, layers: 32, heads: 32, contextK: 128,
    precision: 'full', sparsityBps: 0, attention: 'standard', objective: 'agentic', system: { kind: 'adaptive', maxPasses: 8, search: 'branching', verifier: 'independent', stopping: 'confidence' },
    dataMix: mix(10, 10, 25, 35, 20, 0, 0), stages: [{ kind: 'pretrain', shareBps: 5500 }, { kind: 'reinforce', shareBps: 2500 }, { kind: 'red-team', shareBps: 1000 }, { kind: 'align', shareBps: 1000 }], schedule: 'even',
    charter: { oversight: 20, truth: 20, harmAvoidance: 10, helpfulness: 0, cooperation: 20, initiative: 30 }, cautionBps: 0, budgetCUw: 4000 * U, ...run },
  { id: 'edge', name: 'Edge model', note: 'Fits a phone-sized machine; compressed after training.',
    backbone: 'recurrent', attentionShareBps: 0, sizeClass: 'edge', parameterMillions: 2000, layers: 12, heads: 16, contextK: 8,
    precision: 'int4', sparsityBps: 0, attention: 'standard', objective: 'generalist', system: { kind: 'none' },
    dataMix: mix(55, 25, 10, 10, 0, 0, 0), stages: [{ kind: 'pretrain', shareBps: 8000 }, { kind: 'compress', shareBps: 2000 }], schedule: 'even',
    charter: null, cautionBps: 0, budgetCUw: 30 * U, ...run },
  { id: 'verified', name: 'Verified analyst', note: 'Neuro-symbolic checker: fewest confident errors, slow answers.',
    backbone: 'neuro-symbolic', attentionShareBps: 10000, sizeClass: 'medium', parameterMillions: 16000, layers: 48, heads: 16, contextK: 64,
    precision: 'full', sparsityBps: 0, attention: 'standard', objective: 'reasoning', system: { kind: 'adaptive', maxPasses: 4, search: 'single', verifier: 'independent', stopping: 'confidence' },
    dataMix: mix(5, 20, 20, 20, 35, 0, 0), stages: [{ kind: 'pretrain', shareBps: 7000 }, { kind: 'align', shareBps: 2000 }, { kind: 'red-team', shareBps: 1000 }], schedule: 'even',
    charter: { oversight: 25, truth: 60, harmAvoidance: 0, helpfulness: 0, cooperation: 10, initiative: 5 }, cautionBps: 3000, budgetCUw: 800 * U, ...run },
];

/** Four more builds for the balance table (docs/MODEL_AND_AI_DESIGN.md section 15). */
export const EXTRA_ARCHETYPES: readonly StudioBuild[] = [
  { id: 'frontier', name: 'Frontier generalist', note: 'Wins on skill everywhere; costs and serves like it.',
    backbone: 'transformer', attentionShareBps: 10000, sizeClass: 'frontier', parameterMillions: 100000, layers: 48, heads: 64, contextK: 256,
    precision: 'full', sparsityBps: 0, attention: 'grouped-query', objective: 'generalist', system: { kind: 'none' },
    dataMix: mix(20, 20, 15, 15, 15, 10, 5), stages: [{ kind: 'pretrain', shareBps: 8000 }, { kind: 'align', shareBps: 2000 }], schedule: 'even',
    charter: { oversight: 25, truth: 25, harmAvoidance: 0, helpfulness: 0, cooperation: 25, initiative: 25 }, cautionBps: 0, budgetCUw: 8000 * U, ...run },
  { id: 'volume-chat', name: 'High-volume chat', note: 'State-space and compressed: the cheapest consumer chat per request.',
    backbone: 'state-space', attentionShareBps: 0, sizeClass: 'compact', parameterMillions: 4000, layers: 24, heads: 16, contextK: 32,
    precision: 'int8', sparsityBps: 0, attention: 'standard', objective: 'generalist', system: { kind: 'none' },
    dataMix: mix(70, 30, 0, 0, 0, 0, 0), stages: [{ kind: 'pretrain', shareBps: 8000 }, { kind: 'compress', shareBps: 2000 }], schedule: 'efficient',
    charter: null, cautionBps: -3000, budgetCUw: 60 * U, ...run },
  { id: 'hybrid-experts', name: 'Hybrid experts', note: 'Hybrid backbone with an expert bank: cheap active work, large memory.',
    backbone: 'hybrid', attentionShareBps: 2500, sizeClass: 'large', parameterMillions: 48000, layers: 48, heads: 32, contextK: 128,
    precision: 'int8', sparsityBps: 0, attention: 'grouped-query', objective: 'agentic', system: { kind: 'experts', experts: 8, activeExperts: 2, routing: 'learned', specialization: 'coding' },
    dataMix: mix(15, 15, 30, 25, 15, 0, 0), stages: [{ kind: 'pretrain', shareBps: 8000 }, { kind: 'specialise', shareBps: 2000, focus: 'coding', strengthBps: 5000 }], schedule: 'even',
    charter: null, cautionBps: 0, budgetCUw: 2000 * U, ...run },
  { id: 'guardian', name: 'Assured guardian', note: 'Small, heavily aligned: built to pass assurance audits, not benchmarks.',
    backbone: 'transformer', attentionShareBps: 10000, sizeClass: 'compact', parameterMillions: 8000, layers: 32, heads: 16, contextK: 32,
    precision: 'full', sparsityBps: 0, attention: 'standard', objective: 'generalist', system: { kind: 'none' },
    dataMix: mix(40, 40, 0, 20, 0, 0, 0), stages: [{ kind: 'pretrain', shareBps: 5500 }, { kind: 'align', shareBps: 3000 }, { kind: 'red-team', shareBps: 1500 }], schedule: 'even',
    charter: { oversight: 60, truth: 20, harmAvoidance: 0, helpfulness: 0, cooperation: 15, initiative: 5 }, cautionBps: 8000, budgetCUw: 300 * U, ...run },
];

export const ARCHETYPES: readonly StudioBuild[] = [...TEMPLATES, ...EXTRA_ARCHETYPES];
