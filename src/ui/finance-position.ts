import { regionalBills } from '../modules/expansion-projects';
import { CONTENT } from '../content/catalog';
import { EQUITY_ROUNDS, INVESTOR_CONFIDENCE_RULES, INVESTOR_PRESSURE_RULES, TERM_LOAN_OPTIONS, TERM_LOAN_RULES } from '../content/finance';
import { ENERGY_RULES } from '../content/industry/energy-market';
import { FAB_TYPES } from '../content/industry/fabs';
import type { GameContent, GameState } from '../contracts/types';
import { RESOURCE_SCALE } from '../contracts/types';
import {
  equityBuybackValuationCents, getDebtServiceCents, investorConfidenceAprDiscountBps, investorConfidenceValuationBonusBps, investorPressure,
  nextEquityRoundQuote, termLoanQuote, trailingDividendsCents,
} from '../core/finance';
import type { InvestorPressure } from '../core/finance';
import { checkedAdd, formatMoney, mulDiv } from '../core/math';
import { getRecentRecurringRevenueCents, getWeeklyBaseCost } from '../core/selectors';
import { getPayrollCents } from '../modules/company';
import { getInfrastructureBaseCost } from '../modules/compute-pools';
import { isIndustryActive } from '../modules/industry-state';
import { getRecurringCommitments } from '../modules/recurring-commitments';
import { getFounderStanding } from '../modules/founder-standing';

/* Pure selectors for Company → Finances. They only read engine formulas and
 * saved records; no rule lives here. */

export interface FinanceCostLine { id: string; label: string; cents: number }

const percent = (bps: number) => (bps / 100).toLocaleString('en-US', { maximumFractionDigits: 2 }) + '%';

/** The fixed part of fab upkeep. With industrial electricity billing, half of each
 * fab's upkeep is electricity priced at next week's index (`fabUpkeepCommitmentCents`). */
function fabFixedUpkeepCents(game: Readonly<GameState>, companyId: string, week: number) {
  const split = isIndustryActive(game, companyId, week), share = ENERGY_RULES.fabUpkeepEnergyShareBps;
  return Object.values(game.slices.industry?.fabs ?? {}).filter(fab => fab.companyId === companyId && fab.status === 'active').reduce((total, fab) => {
    const upkeep = FAB_TYPES.find(type => type.id === fab.type)?.upkeepCentsPerWeek ?? 0;
    return checkedAdd(total, split ? mulDiv(upkeep, 10_000 - share, 10_000) : upkeep);
  }, 0);
}

/** Every line of the known weekly base cost. The lines add up to `getWeeklyBaseCost`. */
export function selectWeeklyCostLines(game: Readonly<GameState>, content: GameContent = CONTENT): { lines: FinanceCostLine[]; totalCents: number } {
  const owner = game.playerCompanyId, week = game.week + 1;
  const commitments = getRecurringCommitments(game, owner, week);
  const fabFixed = Math.min(commitments.fabUpkeepCents, fabFixedUpkeepCents(game, owner, week));
  const all: (FinanceCostLine & { always?: boolean })[] = [
    { id: 'cloud', label: 'Reserved cloud (includes its power)', cents: mulDiv(game.slices.compute.fleets[owner].cloudCU, content.opening.rentCentsPerCUWeek, RESOURCE_SCALE), always: true },
    { id: 'regions', label: 'Regional leases, compliance and campus power', cents: regionalBills(game, owner, week) },
    { id: 'payroll', label: 'Employee payroll', cents: getPayrollCents(game, owner, content), always: true },
    { id: 'overhead', label: 'Founder and overhead', cents: content.opening.overheadCentsPerWeek, always: true },
    { id: 'hardware', label: 'Owned hardware and sites', cents: getInfrastructureBaseCost(game, owner, content) },
    { id: 'debt', label: 'Loan payments', cents: getDebtServiceCents(game, owner, week) },
    { id: 'fab-upkeep', label: 'Fab upkeep', cents: fabFixed },
    { id: 'fab-electricity', label: 'Fab electricity', cents: commitments.fabUpkeepCents - fabFixed },
    { id: 'patent-royalties', label: 'Patent royalties you pay', cents: commitments.patentRoyaltyCents },
    { id: 'chip-royalties', label: 'Chip design royalties you pay', cents: commitments.chipRoyaltyCents },
  ];
  return { lines: all.filter(line => line.always || line.cents > 0).map(({ id, label, cents }) => ({ id, label, cents })), totalCents: getWeeklyBaseCost(game, content, owner, week) };
}

export interface OwnershipSummary {
  founderBps: number;
  standingWeightBps: number;
  pressure: InvestorPressure;
  /** Plain words: what the stake does today. */
  sentence: string;
}

/** What founder ownership does, in plain words, from the engine's own standing and pressure rules. */
export function selectOwnershipSummary(game: Readonly<GameState>): OwnershipSummary {
  const standing = getFounderStanding(game), pressure = investorPressure(game), founder = standing.founderOwnershipBps;
  const threshold = percent(INVESTOR_PRESSURE_RULES.founderBelowBps), payout = percent(INVESTOR_PRESSURE_RULES.expectedPayoutShareBps);
  const weight = `Your ambitions and endings count at ${percent(standing.weightBps)} of their points (50% plus half your stake).`;
  let sentence: string;
  if (founder >= INVESTOR_PRESSURE_RULES.founderBelowBps) {
    sentence = `You own ${percent(founder)}. ${weight} Below ${threshold}, investors expect dividends of about ${payout} of a year's operating profit; paying less makes the next round cheaper for them and the next loan dearer for you.`;
  } else if (pressure.active) {
    sentence = `You own ${percent(founder)}, below ${threshold}. ${weight} Investors expect ${formatMoney(pressure.expectedDividendsCents)} of dividends over 52 weeks and have had ${formatMoney(pressure.paidDividendsCents)}. Until that is paid, the next round is valued ${percent(pressure.valuationPenaltyBps)} lower and the next loan costs ${(pressure.aprPenaltyBps / 100).toLocaleString('en-US')} points more. Buying back above ${threshold} ends this.`;
  } else {
    sentence = `You own ${percent(founder)}, below ${threshold}. ${weight} Investors will expect about ${payout} of a year's operating profit as dividends once the lab makes an operating profit outside a cash crisis. Buying back above ${threshold} ends this.`;
  }
  return { founderBps: founder, standingWeightBps: standing.weightBps, pressure, sentence };
}

export interface ValuationSummary {
  /** Today's value at the latest round's terms, if the lab has raised. */
  currentCents: number | null;
  /** What the next round would value the lab at (post-money), if one is left. */
  nextRoundCents: number | null;
  nextRoundName: string | null;
}

export function selectValuation(game: Readonly<GameState>): ValuationSummary {
  const current = equityBuybackValuationCents(game), next = nextEquityRoundQuote(game);
  const name = next ? roundName(next.roundId) : null;
  return { currentCents: current?.valuationCents ?? null, nextRoundCents: next && next.stakeBps > 0 ? mulDiv(next.amountCents, 10_000, next.stakeBps) : null, nextRoundName: name };
}

const roundName = (roundId: string) => EQUITY_ROUNDS.find(round => round.id === roundId)?.name ?? null;

export interface DividendEffect {
  /** Dividends already counted toward the next financing. */
  countedCents: number;
  /** Next equity round valuation bonus (multiplier bps) without and with this dividend. */
  round: { name: string; beforeBps: number; afterBps: number } | null;
  /** Term-loan APR discount (bps) for a 52-week loan at the current limit, without and with this dividend. */
  loan: { amountCents: number; termWeeks: number; beforeBps: number; afterBps: number } | null;
  /** How much of the investors' expected payout this dividend would cover, while pressure applies. */
  pressure: { expectedCents: number; paidCents: number } | null;
  maxValuationBonusBps: number;
  maxAprDiscountBps: number;
}

/** What a dividend of `amountCents` buys: confidence on the next financing, with the engine's own formulas. */
export function selectDividendEffect(game: Readonly<GameState>, amountCents: number): DividendEffect {
  const owner = game.playerCompanyId, week = game.lastTick?.week ?? game.week;
  const counted = trailingDividendsCents(game), after = checkedAdd(counted, Math.max(0, amountCents));
  const next = nextEquityRoundQuote(game), recurring = getRecentRecurringRevenueCents(game, owner, week);
  const round = next ? { name: roundName(next.roundId) ?? 'Next round',
    beforeBps: investorConfidenceValuationBonusBps(counted, next.amountCents, recurring), afterBps: investorConfidenceValuationBonusBps(after, next.amountCents, recurring) } : null;
  const term = TERM_LOAN_OPTIONS[0].termWeeks, quote = termLoanQuote(game, term);
  const loanAmount = Math.max(TERM_LOAN_RULES.minimumCents, quote.limitCents);
  const loan = { amountCents: loanAmount, termWeeks: term, beforeBps: investorConfidenceAprDiscountBps(counted, loanAmount, term, quote.avgRecurringCents),
    afterBps: investorConfidenceAprDiscountBps(after, loanAmount, term, quote.avgRecurringCents) };
  const pressure = investorPressure(game);
  return { countedCents: counted, round, loan, pressure: pressure.active ? { expectedCents: pressure.expectedDividendsCents, paidCents: pressure.paidDividendsCents } : null,
    maxValuationBonusBps: INVESTOR_CONFIDENCE_RULES.maxValuationBonusBps, maxAprDiscountBps: INVESTOR_CONFIDENCE_RULES.maxAprDiscountBps };
}
