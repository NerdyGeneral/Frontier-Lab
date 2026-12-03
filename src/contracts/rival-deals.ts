export type RivalDealCommand =
  | { kind: 'sell_rack_to_rival'; rackId: string; rivalId: string }
  | { kind: 'license_research_to_rival'; projectId: string };

export interface RivalRackSale {
  commandId: string;
  buyerId: string;
  sellerId: string;
  rackId: string;
  originalLocation: string;
  shippedWeek: number;
  priceCents: number;
  settled: boolean;
}

export interface RivalResearchLicense {
  commandId: string;
  projectId: string;
  researchId: string;
  buyerId: string;
  sellerId: string;
  startedWeek: number;
  /** Weeks of paid use the license was sold for, fixed at signing. */
  termWeeks: number;
  royaltyCents: number;
  payments: { week: number; computeBonus: number; staffBonus: number }[];
}
