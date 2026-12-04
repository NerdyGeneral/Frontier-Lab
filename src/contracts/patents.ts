export const PATENT_COMMANDS = ['file_patent', 'license_patent_to_rival', 'buy_patent_licence'] as const;

export type PatentCommand =
  | { kind: 'file_patent'; researchId: string }
  | { kind: 'license_patent_to_rival'; patentId: string; rivalId: string }
  | { kind: 'buy_patent_licence'; patentId: string };

export function patentLicenceFactNamespaces(commandId: string) {
  return { payment: `patent-licence-paid:${commandId}`, receipt: `patent-licence-royalty:${commandId}` };
}

export interface Patent {
  id: string;
  companyId: string;
  researchId: string;
  filedWeek: number;
  expiresWeek: number;
  feeCents: number;
  status: 'active' | 'expired';
}

export interface PatentLicencePayment {
  week: number;
  royaltyCents: number;
  computeBonus: number;
  staffBonus: number;
  projectId: string | null;
}

export interface PatentLicence {
  id: string;
  commandId: string;
  patentId: string;
  researchId: string;
  licensorId: string;
  licenseeId: string;
  startWeek: number;
  termWeeks: number;
  royaltyCents: number;
  weeksElapsed: number;
  weeksPaid: number;
  earnedCents: number;
  status: 'active' | 'complete' | 'defaulted' | 'patent-expired';
  payments: PatentLicencePayment[];
}
