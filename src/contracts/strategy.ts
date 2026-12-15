export const POSITIONS = ['general','affordability','capability','reliability','privacy','efficiency'] as const;
export const GOALS = ['growth','service','enterprise','profit','release','regions','lean','scale','deal'] as const;
export type Position = typeof POSITIONS[number];
export type Goal = typeof GOALS[number];
export interface Transition {
  to: string | null;
  due: number;
  price: number;
  allowance: number;
  hold?: string;
}
export const DIRECTIVES=['manual','leader','margin','premium','access','enterprise'] as const;
export type Directive=typeof DIRECTIVES[number];
export interface Milestone {imported?:boolean;id:string;week:number;title:string;detail:string}
export interface Report {
  runRate?:number; openingRent?:number; closingRent?:number; launches?:number; regions?:number; deals?:number;

  from: number; to: number; revenue: number; operating: number; openingCash: number; closingCash: number;
  openingPaid: number; paid: number; newPaid: number; exits: number; serviceWeeks: number; businessWeeks: number;
  research: number; discoveries: number; shares: Record<string, number>; goal: Goal; eligible: boolean; earned: boolean;
  events: string[];
}
export interface CompanyStrategy {
  milestones?:Milestone[];
  enrolled?: boolean;
  position: Position;
  goal: Goal;
  rewardUntil?: number;
  outreachUntil?: number;
  current?: Report;
  history: Report[];
}
export type StrategyCommand =
  | {kind:'set_market_strategy'; directive?:Directive; productId?:string; inherit?:boolean; position: Position; goal: Goal}
  | {kind:'fund_distribution'}
  | {kind:'schedule_transition'; productId:string; to:string|null; weeks:0|4|8|13};
