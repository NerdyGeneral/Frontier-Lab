import assert from 'node:assert/strict';
import { CONTENT } from '../../src/content/catalog';
import type { GameState } from '../../src/contracts/types';
import { RESOURCE_SCALE as U } from '../../src/contracts/types';
import type { ModelDesignSpec } from '../../src/contracts/model-design';
import { DEFAULT_MODEL_DESIGN } from '../../src/modules/model-design';
import { withContextK } from '../../src/modules/studio-architecture';
import { NaturalBusinessCampaign } from './wave5-business';
import { getCustomizationReadyFixture } from './model-customization';

/** The research every stage 3 build needs before the backbones themselves. */
export const BACKBONE_PREREQUISITES = ['M2', 'M3', 'M4', 'M5', 'M6', 'M7', 'M9', 'M10', 'M12', 'M13', 'A1', 'A2', 'A4', 'A5', 'A6', 'A7', 'T1', 'R14'] as const;
export const BACKBONE_RESEARCH = ['T2', 'T3', 'T4', 'T15'] as const;

interface BackboneFixture { state: GameState; packetId: string; readerId: string }
let cached: BackboneFixture | undefined;

/** The published business continued through ordinary paid commands until it can build every
 * backbone: the prerequisite research, a custom long-context foundation trained and tested with a
 * paid Advanced capabilities report (the evidence T2 asks for), then T2, T3, T4 and T15. */
export function getBackboneReadyFixture(): BackboneFixture {
  if (!cached) {
    const ready = getCustomizationReadyFixture(['M4']);
    const run = new NaturalBusinessCampaign(ready.state, 'backbones');
    const discover = (id: string) => {
      if (run.research.includes(id)) return;
      for (const prerequisite of CONTENT.research.find(item => item.id === id)!.requires) discover(prerequisite);
      run.discover(id);
    };
    for (const id of BACKBONE_PREREQUISITES) discover(id);
    const reader: ModelDesignSpec = withContextK({ ...structuredClone(DEFAULT_MODEL_DESIGN), name: 'Long reader', mode: 'foundation', family: 'compact', parameterMillions: 4000,
      computeBudgetCUw: 60 * U, dataMix: { conversation: 10, documents: 30, coding: 0, tools: 0, reasoning: 0, longContext: 60, multimodal: 0 } }, 128);
    const readerId = run.train({ baseModelId: CONTENT.seedModel.id, packetId: ready.packetId, packetIds: [ready.packetId], recipeId: 'custom-model-foundation', modelDesign: reader });
    run.evaluate(readerId, 'advanced-capabilities-1');
    const report = Object.values(run.state.slices.models.reports).find(item => item.modelId === readerId && item.suiteId === 'advanced-capabilities-1');
    assert.ok((report?.advancedCapabilities?.longContext ?? 0) >= 4000, 'the reader measures long context 40 or more: ' + report?.advancedCapabilities?.longContext);
    for (const id of BACKBONE_RESEARCH) discover(id);
    cached = { state: run.state, packetId: ready.packetId, readerId };
  }
  return structuredClone(cached);
}
