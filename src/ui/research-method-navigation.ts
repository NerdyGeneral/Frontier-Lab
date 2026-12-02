import type { GameState } from '../contracts/types';
import { resolveStudioIntent } from '../core/studio-tasks';
import type { GameSectionVisibility } from './guide-links';
import { getStudioPanelLock } from './studio-navigation';
import type { StudioResearchApplicationSelection } from './studio-interaction-context';

/** One discovery workspace owns inspection and its quoted action, both before
 * and after the catalog opens. Navigation never admits a research command. */
export function getResearchMethodNavigation(game: GameState, sections: GameSectionVisibility, researchId: string) {
  const resolved = resolveStudioIntent(game, { kind: 'research-method', researchId });
  if (!resolved.ok) return { kind: 'unavailable' as const, reason: resolved.reason };
  const catalogLock = getStudioPanelLock('research', sections);
  return { kind: 'tree' as const, researchId, catalogLock, focusId: 'research-tree-details' as const };
}

/** Route the new evidence loop to its real editor. The product's retained
 * selector chooses the offer; opening a method never silently replaces it. */
export function getResearchApplicationNavigation(game: GameState, researchId: 'R1B' | 'R8B', intentId: number, modelId?: string, productId?: string): {
  panelId: 'models' | 'product' | 'developer-api' | 'business-commitments'; selection: StudioResearchApplicationSelection;
} {
  if (researchId === 'R1B') return { panelId: 'models', selection: { intentId, researchId, ...(modelId ? { modelId } : {}), ...(productId ? { returnProductId: productId } : {}) } };
  const products = Object.values(game.slices.products.offers).filter(product => product.companyId === game.playerCompanyId && product.retiredWeek === undefined);
  const exact = productId ? game.slices.products.offers[productId] : undefined;
  const product = productId ? exact?.companyId === game.playerCompanyId ? exact : undefined
    : products.find(product => product.kind === 'basic-chat') ?? products.find(product => product.kind === 'developer-api') ?? products.find(product => product.kind === 'business-docs');
  const productKind = product?.kind ?? 'basic-chat';
  return { panelId: productKind === 'developer-api' ? 'developer-api' : productKind === 'business-docs' ? 'business-commitments' : 'product', selection: { intentId, researchId, productKind, ...(productId ? { productId } : {}) } };
}
