import type { CampaignOrigin } from '../contracts/wave4-campaign';
import type { StaffRole } from '../contracts/types';
import { CUSTOMER_BRIEFS } from './customer-briefs';

interface OriginDefinition {
  id: CampaignOrigin;
  name: string;
  description: string;
  cashCents: number;
  crew: StaffRole[];
  knowledge: string[];
  team: string;
  advantage: string;
  pressure: string;
  openingNotice: string;
}

export const CAMPAIGN_ORIGINS: Record<CampaignOrigin, OriginDefinition> = {
  garage: {
    id: 'garage', name: 'Garage Lab', description: 'Build your first product from a founder’s workbench.',
    cashCents: 4_800_000, crew: [], knowledge: [], team: 'Solo founder',
    advantage: 'The longest runway and room to choose your first hire.',
    pressure: 'One founder covers every project until you recruit.',
    openingNotice: 'Your garage is open. Prepare the starter data for your first model.',
  },
  university: {
    id: 'university', name: 'University Spinout', description: 'Turn a university research project into a working lab.',
    cashCents: 4_200_000, crew: ['research', 'data'], knowledge: ['R1', 'R2'],
    team: 'Founder, researcher and data engineer',
    advantage: 'Start with a $42,000 university grant, Evaluation Suite and Data Curation.',
    pressure: 'A $700 weekly payroll and an established Atlas Chat audience.',
    openingNotice: 'Your research team is ready. Evaluation Suite and Data Curation are unlocked, and 3 CU are set aside for development.',
  },
  consultancy: {
    id: 'consultancy', name: 'Client Consultancy', description: 'Ship a signed pilot for your first client, Alder & Finch.',
    cashCents: 3_600_000, crew: ['ml'], knowledge: [], team: 'Founder and ML engineer',
    advantage: `Earn $8,000 for launching a tested Basic Chat model and serving the pilot by Week ${CUSTOMER_BRIEFS['consultancy-pilot'].weeks}.`,
    pressure: 'Your engineer costs $300 a week. Harbor AI has a head start with business clients.',
    openingNotice: `Alder & Finch signed your Basic Chat pilot. Serve the client by the end of Week ${CUSTOMER_BRIEFS['consultancy-pilot'].weeks} to earn $8,000.`,
  },
};

export function originStaffId(origin: CampaignOrigin, role: StaffRole) {
  return 'origin-' + origin + '-' + role;
}
