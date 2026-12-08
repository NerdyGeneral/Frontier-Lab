import { WORLD_REGIONS } from '../content/industry/world-regions';
import type { WorldRegionId } from '../content/industry/world-regions';
import { commodityDefinition, MATERIAL_DISCOUNTS, MATERIAL_REQUIREMENTS } from '../content/supply/commodities';
import type { CommodityId } from '../content/supply/commodities';
import { chipNativeExperts, chipNativePrecision } from '../content/wave4-hardware';
import type { ChipDesign } from '../contracts/wave4-hardware';

/** The price cut for using `quantity` units of stock on a purchase of `priceCents`. */
export function materialDiscountCents(kind: CommodityId, quantity: number, priceCents: number): number {
  const value = Math.floor(commodityDefinition(kind).basePriceCents * quantity * MATERIAL_DISCOUNTS.valueBps / 10_000);
  return Math.max(0, Math.min(value, Math.floor(priceCents * MATERIAL_DISCOUNTS.maxShareOfPriceBps / 10_000)));
}

export function constructionKitCount(feeCents: number): number {
  return Math.ceil(Math.sqrt(feeCents / MATERIAL_REQUIREMENTS.facilityKitsFeeDivisorCents));
}

export function fabSubstrateUnits(design: Pick<ChipDesign, 'spec' | 'successor'>, racks: number): number {
  const advanced = !!design.successor || chipNativePrecision(design.spec) === 'int4' || chipNativeExperts(design.spec) === 16;
  return racks * MATERIAL_REQUIREMENTS.substratePerRackTier * (advanced ? 2 : 1);
}

export function constructionMaterialLabel(region: WorldRegionId, kind: CommodityId, quantity: number, stock?: number): string {
  const name = kind === 'kits' ? (quantity === 1 ? 'construction kit' : 'construction kits') : 'fabrication substrate units';
  return `${quantity.toLocaleString('en-US')} ${name} in ${WORLD_REGIONS.find(item => item.id === region)!.name}${stock === undefined ? '' : ` (${stock.toLocaleString('en-US')} in stock)`}`;
}
