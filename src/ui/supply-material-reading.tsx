import type { WorldRegionId } from '../content/industry/world-regions';
import type { CommodityId } from '../content/supply/commodities';
import type { GameState } from '../contracts/types';
import { constructionMaterialLabel } from '../modules/construction-materials';
import { companyMaterialStock } from '../modules/industry-supply';

export function SupplyMaterialReading({ game, region, kind, quantity, consumedWeek }: {
  game: GameState; region: WorldRegionId; kind: CommodityId; quantity: number; consumedWeek?: number | null;
}) {
  if (consumedWeek != null) return <p className="small-note">Used {constructionMaterialLabel(region, kind, quantity)} in Week {consumedWeek}.</p>;
  const stock = companyMaterialStock(game, game.playerCompanyId, region, kind);
  return <p className="small-note">Optional: {constructionMaterialLabel(region, kind, quantity, stock)} lowers the price; without stock it proceeds at full price.{' '}
    <a href={`#supply-chain/markets/${region}/${kind}`}>Open regional market</a>
  </p>;
}
