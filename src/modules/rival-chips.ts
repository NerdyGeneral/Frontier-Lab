import { CHIP_GENERATION_RULES, CHIP_SUCCESSOR_IMPROVEMENTS, chipGenerationStep } from '../content/wave28-silicon';
import { RIVAL_INDUSTRY_RULES } from '../content/industry/rival-industry';
import type { CommandPayload, GameState, ModuleContext } from '../contracts/types';
import type { ChipDesign } from '../contracts/wave4-hardware';
import { chipGeneration } from './chips';

type Propose = (payload: CommandPayload, label: string, speculative?: boolean) => boolean;

/** Rivals take the next chip generation by the player's rules, one project at a time:
 * finish a waiting prototype first, then fund one successor per interval. */
export function proposeRivalChipGeneration(state: Readonly<GameState>, companyId: string, ctx: ModuleContext, budget: number, propose: Propose): boolean {
  const own = Object.values(state.slices.compute.chipDesigns).filter(design => design.companyId === companyId)
    .sort((a, b) => a.id.localeCompare(b.id));
  if (own.some(design => design.successor && (design.status === 'designing' || design.status === 'prototyping'))) return false;
  const ready = own.find(design => design.successor && design.status === 'design-ready');
  if (ready) {
    const models = Object.values(state.slices.models.versions).filter(model => model.companyId === companyId)
      .sort((a, b) => a.id.localeCompare(b.id));
    return models.some(model => propose({ kind: 'start_chip_prototype', designId: ready.id, modelId: model.id },
      `Started the prototype of its generation ${chipGeneration(ready)} accelerator.`, true));
  }
  const lastStart = Math.max(-Infinity, ...own.filter(design => design.successor).map(design => design.design.startedWeek));
  if (ctx.week + 1 - lastStart < CHIP_GENERATION_RULES.rivalSuccessorIntervalWeeks) return false;
  const parents = own.filter(design => design.status === 'validated' && chipGeneration(design) < CHIP_GENERATION_RULES.maximumGeneration)
    .sort((a, b) => chipGeneration(b) - chipGeneration(a) || a.id.localeCompare(b.id));
  return parents.some(parent => budget >= RIVAL_INDUSTRY_RULES.investmentReserveMultiple * chipGenerationStep(chipGeneration(parent) + 1).designFeeCents
    && CHIP_SUCCESSOR_IMPROVEMENTS.some(improvement => propose({ kind: 'start_chip_successor', parentDesignId: parent.id, improvement,
      name: successorName(parent) }, `Funded a generation ${chipGeneration(parent) + 1} accelerator design.`, true)));
}

function successorName(parent: ChipDesign): string {
  const base = parent.name.replace(/ G\d+$/, '').slice(0, 44);
  return `${base} G${chipGeneration(parent) + 1}`;
}
