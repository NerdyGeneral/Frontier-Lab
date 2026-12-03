import type { ModelDesignSpec } from '../contracts/model-design';
import { RESOURCE_SCALE } from '../contracts/types';
import { DEFAULT_STUDIO_ARCHITECTURE } from './training-studio-architecture';
import { CHARTER_TEMPLATES } from './training-studio-character';
import { DEFAULT_STUDIO_RUN } from './training-studio-curriculum';

export const RIVAL_EXPERIMENT_RULES = {
  intervalWeeks: 26,
  entryFeeMultiple: 4,
  minimumSurplusWeeks: 2,
  corpusQualityBps: 9500,
  reasoningTestbedWorkCUw: 400 * RESOURCE_SCALE,
  reasoningCatalogIds: ['advanced-reasoning-1', 'advanced-broad-1'],
  retrievalCatalogIds: ['advanced-broad-1'],
} as const;

/** Frontier generalist from the twelve archetypes in Model and AI Design §15. */
export const RIVAL_FRONTIER_GENERALIST: ModelDesignSpec = {
  name: 'Frontier generalist', mode: 'foundation', family: 'frontier', parameterMillions: 100000, sparsityBps: 0,
  computeBudgetCUw: 8000 * RESOURCE_SCALE,
  dataMix: { conversation: 20, documents: 20, coding: 15, tools: 15, reasoning: 15, longContext: 10, multimodal: 5 },
  customization: { version: 1, attention: 'grouped-query', contextWindow: 'ultra', precision: 'full', objective: 'generalist', behavior: 'balanced' },
  architecture: { ...DEFAULT_STUDIO_ARCHITECTURE, layers: 48, heads: 64, contextK: 256 },
  curriculum: { version: 1, schedule: 'even', stages: [
    { kind: 'broad', shareBps: 8000, focus: null, strengthBps: 0, teacherModelId: null },
    { kind: 'align', shareBps: 2000, focus: null, strengthBps: 0, teacherModelId: null },
  ] },
  character: { version: 2, cautionBps: 0, charter: CHARTER_TEMPLATES.find(item => item.id === 'balanced')!.weights },
  run: { ...DEFAULT_STUDIO_RUN, checkpoints: 'stage-ends' },
};
