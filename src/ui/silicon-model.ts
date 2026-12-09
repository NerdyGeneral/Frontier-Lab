import { WORLD_REGIONS, type WorldRegionId } from '../content/industry/world-regions';
import { CHIP_GENERATION_RULES, CHIP_SUCCESSOR_IMPROVEMENTS, chipGenerationStep } from '../content/wave28-silicon';
import type { CommodityId } from '../content/supply/commodities';
import type { ChipSuccessorImprovement } from '../contracts/wave4-hardware';
import type { StudioIntent, StudioPanelId } from '../core/studio-tasks';
import { chipImprovementText } from '../modules/chips';

/** The tabs of the Silicon page, in reading order. Each opens one part; `anchor` is that part's id. */
export const SILICON_PARTS = [
  { id: 'designs', label: 'Chip designs', anchor: 'silicon-designs' },
  { id: 'fit', label: 'Model fit & fast fabric', anchor: 'silicon-fit' },
  { id: 'sales', label: 'Sales & licensing', anchor: 'silicon-sales' },
  { id: 'fabs', label: 'Fabs', anchor: 'silicon-fabs' },
  { id: 'materials', label: 'Materials', anchor: 'silicon-materials' },
  { id: 'help', label: 'Model help', anchor: 'silicon-help' },
] as const;
export type SiliconPart = (typeof SILICON_PARTS)[number]['id'];
/** What a link or task can ask for: a whole part, or licensing inside Sales & licensing. */
export type SiliconTarget = 'designs' | 'fabs' | 'materials' | 'licensing';

export const SILICON_TARGET_ANCHOR: Record<SiliconTarget, string> = {
  designs: 'silicon-designs', fabs: 'silicon-fabs', materials: 'silicon-materials', licensing: 'silicon-licensing',
};
/** The tab that holds each link target. */
export const SILICON_TARGET_TAB: Record<SiliconTarget, SiliconPart> = { designs: 'designs', fabs: 'fabs', materials: 'materials', licensing: 'sales' };

/** The tab a link opens. A tab that is not open yet (chips not researched) falls back to Chip designs, which says what to research. */
export function siliconTabFor(target: SiliconTarget | null, open: readonly SiliconPart[]): SiliconPart {
  const tab = target ? SILICON_TARGET_TAB[target] : 'designs';
  return open.includes(tab) ? tab : 'designs';
}

/** Where an old panel id or deep link lands on the Silicon page. `null` means plain navigation: the first tab. */
export function siliconRequestTarget(requestedPanel: StudioPanelId | null, intent: StudioIntent | null): SiliconTarget | null {
  if (intent?.kind === 'industry-chip-view') return intent.view === 'fabs' ? 'fabs' : 'licensing';
  if (intent?.kind === 'industry-fab') return 'fabs';
  if (intent?.kind === 'industry-supply') return 'materials';
  if (requestedPanel === 'fabs') return 'fabs';
  if (requestedPanel === 'supply-chain') return 'materials';
  if (requestedPanel === 'chips') return 'designs';
  return null;
}

export type MaterialsView = 'markets' | 'stock' | 'freight';
export interface MaterialsFocus { region: WorldRegionId; commodity: CommodityId | null; shipmentId: string | null; view: MaterialsView }

export const DEFAULT_MATERIALS_FOCUS: MaterialsFocus = { region: 'north-america', commodity: null, shipmentId: null, view: 'markets' };

/** The materials row or shipment a supply-chain deep link names. */
export function materialsFocusFor(intent: StudioIntent | null, current: MaterialsFocus): MaterialsFocus {
  if (intent?.kind !== 'industry-supply') return current;
  const region = intent.region && WORLD_REGIONS.some(row => row.id === intent.region) ? intent.region : current.region;
  return { region, commodity: intent.commodity ?? null, shipmentId: intent.shipmentId ?? null, view: intent.view };
}

export type LadderState = 'reached' | 'current' | 'next' | 'later' | 'research';
export interface LadderStep {
  generation: number;
  state: LadderState;
  /** Null for generation 1, the original design. */
  designFeeCents: number | null;
  prototypeFeeCents: number | null;
  /** Production price change against the generation before, in percent. */
  productionIncreasePercent: number | null;
  gains: Readonly<Record<ChipSuccessorImprovement, string>> | null;
}

/** Every chip generation from 1 to the maximum, seen from a design at `currentGeneration`. */
export function chipLadderSteps(currentGeneration: number, unlockedGeneration: number): LadderStep[] {
  const steps: LadderStep[] = [];
  for (let generation = 1; generation <= CHIP_GENERATION_RULES.maximumGeneration; generation++) {
    const state: LadderState = generation < currentGeneration ? 'reached' : generation === currentGeneration ? 'current'
      : generation > unlockedGeneration ? 'research' : generation === currentGeneration + 1 ? 'next' : 'later';
    if (generation === 1) { steps.push({ generation, state, designFeeCents: null, prototypeFeeCents: null, productionIncreasePercent: null, gains: null }); continue; }
    const step = chipGenerationStep(generation);
    steps.push({ generation, state, designFeeCents: step.designFeeCents, prototypeFeeCents: step.prototypeFeeCents,
      productionIncreasePercent: (step.productionPriceBps - 10_000) / 100,
      gains: Object.fromEntries(CHIP_SUCCESSOR_IMPROVEMENTS.map(item => [item, chipImprovementText(step, item)])) as Record<ChipSuccessorImprovement, string> });
  }
  return steps;
}

/** A default successor name: "FL-1" becomes "FL-1 Gen 2", "FL-1 Gen 2" becomes "FL-1 Gen 3". */
export function successorName(parentName: string, generation: number): string {
  return (parentName.replace(/ Gen \d+$/, '') + ' Gen ' + generation).slice(0, 48);
}
