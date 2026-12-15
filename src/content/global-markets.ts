import { WORLD_REGIONS } from './industry/world-regions';
import type { Deployment, Region } from '../contracts/expansion';

// Fictional addressable accounts, weekly reference price in cents, local plans,
// cost of entry, compliance charge per week and a named institutional buyer.
export const TERRITORIES: Record<
  Region,
  { size: number; price: number; focus: Deployment['plan']; fee: number; rules: number; buyer: string; note: string }
> = {
  'north-america': {
    size: 2600,
    price: 3000,
    focus: 'Pro',
    fee: 9000,
    rules: 140,
    buyer: 'Aster Services',
    note: 'Premium subscribers value capability. Rivals bid aggressively.',
  },
  europe: {
    size: 1900,
    price: 3400,
    focus: 'Business',
    fee: 8000,
    rules: 240,
    buyer: 'Arden Partners',
    note: 'Audited buyers require local data residency.',
  },
  'east-asia': {
    size: 3200,
    price: 1800,
    focus: 'API',
    fee: 7500,
    rules: 125,
    buyer: 'Kite Manufacturing',
    note: 'High throughput and coding quality win volume deals.',
  },
  'south-asia': {
    size: 5100,
    price: 600,
    focus: 'Starter',
    fee: 3500,
    rules: 65,
    buyer: 'Lotus Learning',
    note: 'Large audience. Keep prices and inference costs low.',
  },
  'south-america': {
    size: 2400,
    price: 950,
    focus: 'Starter',
    fee: 4000,
    rules: 75,
    buyer: 'Nube Retail',
    note: 'A distribution network improves access to emerging demand.',
  },
  africa: {
    size: 2950,
    price: 650,
    focus: 'Starter',
    fee: 3000,
    rules: 50,
    buyer: 'Acacia Cooperative',
    note: 'Efficient models expand affordable access.',
  },
  oceania: {
    size: 820,
    price: 3700,
    focus: 'Business',
    fee: 4500,
    rules: 120,
    buyer: 'Coral Analytics',
    note: 'Small market with high-value specialist accounts.',
  },
  'middle-east': {
    size: 1300,
    price: 4000,
    focus: 'Business',
    fee: 8200,
    rules: 175,
    buyer: 'Meridian Works',
    note: 'Winning the anchor buyer supports infrastructure investment.',
  },
};
export const REGIONS = WORLD_REGIONS.map((r) => r.id);
export const STAGES = [
  'Pilot',
  'First agreement',
  'Department expansion',
  'Regional agreement',
  'Strategic partnership',
] as const;
export const CYCLES = [
  ['Investment boom', 'New demand rises by 25%.'],
  ['Grid shortage', 'Local power costs rise 60%.'],
  ['Regulatory review', 'Compliance costs double. Enterprise renewals require residency or the international standard.'],
  ['Recession', 'New demand falls 25% and buyers cut renewal budgets.'],
  ['Supply disruption', 'Supplier deliveries pause and leases cost more.'],
  ['International summit', 'Certified providers earn trust and attract additional customers.'],
] as const;
