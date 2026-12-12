import type { DomainModule, GameContent } from '../contracts/types';
import { createCompanyModule } from '../modules/company';
import { createComputeModule } from '../modules/compute';
import { createFleetModule } from '../modules/fleet';
import { createResearchModule } from '../modules/research';
import { createLabModule } from '../modules/lab';
import { createProductsModule } from '../modules/products';
import { createAgentsModule } from '../modules/agents';
import { createMarketsModule } from '../modules/markets';
import { createCampaignModule } from '../modules/campaign';
import { createIndustryModule } from '../modules/industry';
import { createWorldModule } from '../modules/world';

/** One writer per durable slice; the coordinator owns ordering and settlement. */
export function createDefaultModules(content: GameContent): readonly DomainModule[] {
  return [createCompanyModule(content), createComputeModule(content), createFleetModule(), createIndustryModule(), createWorldModule(), createLabModule(content),
    // Price renewals must precede the reservation of paid product work.
    createResearchModule(content), createMarketsModule(content), createProductsModule(content), createAgentsModule(content), createCampaignModule()];
}
