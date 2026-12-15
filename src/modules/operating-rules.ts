import {returnRisk} from './capacity-protection';
import { expansionRequests } from './global-markets';
import { RESOURCE_SCALE as U, type GameState, type GameContent, type GameCommand, type Rejection } from '../contracts/types';
import { getKnownWeeklyBaseCost, reservedCash } from '../core/selectors';
import { formatMoney, formatUnits } from '../core/math';
import { PRESETS } from '../contracts/operations';
import { getMarketOpportunityView } from './market-opportunities';
import { commercialCapacityRequests } from './business';
import { signupsOpen } from './customer-retention';
import { getOfferDemandBreakdown } from './offer-insights';
import { SEGMENT_BY_ID } from '../content/wave2-market';
import { pilotFollowOnRequests } from './pilot-follow-on';
import { productDemand, standardServingRequests } from './products';
import { weakestServiceBps } from './tier-rules';

/** Decide after settlement. Every change goes through normal Studio plan admission,
 * appears in the queue, and can be withdrawn before the next settlement. */
export function planCapacity(
  state: GameState,
  content: GameContent,
  assess: (command: GameCommand) => { rejection?: Rejection }
) {
  const rules = state.slices.products.operatingRules;
  if (!rules) return;
  const id = state.playerCompanyId,
    fleet = state.slices.compute.fleets[id],
    company = state.slices.company.companies[id];
  const { serving, development, research } = fleet.allocation;
  const rate = content.opening.rentCentsPerCUWeek;
  const manual = state.queuedCommands.some(
    (c) =>
      c.companyId === id &&
      !c.id.startsWith('capacity-rule-') &&
      (c.payload.kind === 'set_cloud_capacity' ||
        (c.payload.kind === 'apply_studio_plan' && c.payload.commands.some((x) => x.kind === 'set_cloud_capacity')))
  );
  rules.baselineCU ??= fleet.cloudCU;
  rules.rentSavedCents = (rules.rentSavedCents ?? 0) + Math.round(((rules.baselineCU - fleet.cloudCU) * rate) / U);
  if (manual) {
    delete rules.baselineCU;
    rules.rentSavedCents = 0;
  }
  const waiting = (note: string) => {
    rules.note = note;
  };
  if (!rules.rent && !rules.release) return waiting('Monitoring paid service. Rental capacity stays manual.');
  if (
    company.arrearsCents ||
    state.queuedCommands.length >= 128 ||
    state.queuedCommands.some(
      (c) =>
        c.companyId === id &&
        ['apply_studio_plan', 'allocate_compute', 'set_cloud_capacity', 'set_batch_capacity', 'hire_staff'].includes(
          c.payload.kind
        )
    )
  )
    return waiting('Waiting for pending plans or unpaid bills to clear.');
  const publicWork = standardServingRequests(state, content, state.week + 1, id);
  const requests = publicWork.concat(
    expansionRequests(state, state.week + 1, id).filter((r) => r.priority < 99),
    commercialCapacityRequests(state, id),
    pilotFollowOnRequests(state, state.week + 1)
  );
  // Size one incoming class using actual admissions, including shoppers
  // redistributed from rivals. The existing queue is already in publicWork.
  const preset = PRESETS[rules.preset ?? 'balanced'];
  const window = getMarketOpportunityView(state);
  const season = window.upcoming?.startsWeek === state.week + 1 ? window.upcoming : null;
  let intake = 0,
    sessions = 0,
    expectedSales = 0,
    acquisitionValue = 0;
  for (const p of Object.values(state.slices.products.offers)) {
    if (p.companyId !== id || p.status !== 'active' || p.retiredWeek !== undefined || !signupsOpen(state, p)) continue;
    const segments = getOfferDemandBreakdown(state, p.id, content)?.segments ?? [];
    const { meter, contract } = productDemand(state, p, content, state.week + 1);
    const usage = state.slices.products.lastUsage[p.id];
    const price =
      p.kind === 'developer-api' && usage?.paidAccounts ? usage.billedCents / usage.paidAccounts : contract.weeklyPriceCents;
    const estimates = segments
      .filter((s) => s.eligible)
      .map((s) => {
        const segment = SEGMENT_BY_ID[s.segmentId as keyof typeof SEGMENT_BY_ID];
        const boost = season?.segmentIds.includes(segment.id) ? season.demandMultiplierBps / 10000 : 1;
        return {
          segment,
          count: Math.ceil(Math.max(s.expectedTrials, s.lastWeek.trials * boost)),
          conversion: s.conversionBps,
        };
      });
    const total = estimates.reduce((n, s) => n + s.count, 0);
    const share = Math.min(1, (p.trialLimit ?? Infinity) / Math.max(1, total));
    for (const { segment, count, conversion } of estimates) {
      // Growth prices acquisition over a longer lifetime. Margin requires faster payback.
      const weight=p.directive==='leader'?1.5:p.directive==='margin'?0.5:p.directive==='access'?1.25:1;
      intake += count * share * segment.trialExchanges * meter.work;
      sessions += count * share * meter.sessionMemory;
      const sales = (count * share * conversion * price) / 10000;
      expectedSales += sales;
      acquisitionValue += weight * sales;
    }
  }
  const committed = Math.max(
    fleet.lastWork.serving,
    requests.reduce((sum, r) => sum + r.normalizedWorkCUw * (1 + (r.headroomBps ?? 0) / 10000), 0)
  );
  const memory = Math.max(
    fleet.lastReservedMemoryMU,
    requests.reduce((sum, r) => sum + r.memoryMU, sessions)
  );
  const memoryFloor = Math.ceil(Math.max(0, memory - (fleet.memoryMU - 2 * fleet.cloudCU)) / (2 * U)) * U;
  const required = committed + intake;
  const short = Object.values(state.slices.products.offers).some((p) => {
    const u = state.slices.products.lastUsage[p.id];
    return p.companyId === id && p.status === 'active' && u?.paidAccounts && weakestServiceBps(u) < (rules.serviceFloor??98)*100;
  });
  const free = Math.max(0, fleet.cloudCU + fleet.ownedCU - research - development);
  let target = serving,
    cloud = fleet.cloudCU;
  // Existing SLAs have first claim. Do not pad the service headroom twice.
  // Price marginal intake against one more rental, over a preset-specific
  // expected paying lifetime. Idle, unassigned capacity is always used first.
  const extraWork = Math.max(0, required - free);
  const fraction = Math.min(1, extraWork / Math.max(1, intake));
  const marginal = Math.round(expectedSales * fraction);
  const lifetime = rules.preset === 'growth' ? 13 : rules.preset === 'conservative' ? 4 : 8;
  const rentalCost = Math.ceil(Math.max(extraWork, memoryFloor - cloud, 0) / U) * rate;
  const covered = short || committed > free || memoryFloor > cloud || Math.round(acquisitionValue * fraction) * lifetime >= rentalCost;
  const desired = Math.ceil((covered ? required : Math.max(committed, Math.min(required, free))) / U) * U;
  const busy = desired > serving || memoryFloor > cloud;
  const spare = free - desired >= U && memoryFloor < cloud;
  rules.quiet = !short && !busy && spare ? Math.min(3, rules.quiet + 1) : 0;
  const outlook =
    (season ? 'Season opens next week. ' : '') +
    'Estimated new billing from extra capacity ' +
    formatMoney(marginal * lifetime) +
    ' over ' +
    lifetime +
    ' weeks per intake vs ' +
    formatMoney(rentalCost) +
    ' rent.';
  // A loan is opt-in and starts only with zero development allocation.
  // A withdrawn command or a manual allocation must never create a return obligation.
  const loan = rules.evaluationLoan;
  if (loan && (development !== U || state.commandReceipts[loan.command]?.status !== 'accepted')) delete rules.evaluationLoan;
  const jobs = Object.values(state.slices.models.evaluationRuns).filter((e) => e.companyId === id && e.status === 'running');
  const stalled = jobs.some((e) => !e.lastProgress && /development capacity/i.test(e.lastBottleneck));
  const needsService = short || committed > free || memoryFloor > cloud;
  const cannotRent =
    cloud + U > rules.ceilingCU * U ||
    company.cashCents - reservedCash(state) - getKnownWeeklyBaseCost(state, content) - rules.reserveCents < rate;
  const recover = !!rules.evaluationLoan && (!jobs.length || short || (needsService && cannotRent));
  const assist = rules.evaluations && rules.rent && rules.release && !development && stalled && !short && !busy;
  let nextDevelopment = development;
  if (recover) {
    nextDevelopment = 0;
    if (rules.evaluationLoan?.rented && cloud >= memoryFloor + U && free >= serving && !busy && !short) cloud -= U;
    if (short || busy) target = Math.max(serving, Math.min(free + U, desired));
  } else if (assist) {
    if (free - serving < U) {
      if (cloud + U > rules.ceilingCU * U) return waiting('Stalled evaluations need one spare CU. Rental ceiling reached.');
      if (company.cashCents - reservedCash(state) - getKnownWeeklyBaseCost(state, content) - rules.reserveCents < rate)
        return waiting('Stalled evaluations need one spare CU. Cash reserve protected.');
      cloud += U;
    }
    nextDevelopment = U;
  } else if (rules.rent && busy) {
    const headroom = company.cashCents - reservedCash(state) - getKnownWeeklyBaseCost(state, content) - rules.reserveCents;
    const affordable = Math.max(0, Math.floor(headroom / content.opening.rentCentsPerCUWeek)) * U;
    const extra = Math.max(0, desired - free, memoryFloor - cloud);
    const increase = Math.min(Math.max(0, rules.ceilingCU * U - cloud), affordable, Math.ceil(extra / U) * U);
    cloud += increase;
    target = Math.max(serving, Math.min(desired, free + increase));
    if (target === serving && !increase)
      return waiting(
        affordable < U
          ? 'Cash reserve protects the next base bill. No extra rental.'
          : 'At the rental ceiling. Review serving demand.'
      );
  } else if (rules.release && rules.quiet >= preset.wait && cloud >= U) {
    // Do not give up capacity assigned to training, research or private service.
    const floor = Math.max(desired, requests.length ? U : 0);
    const release = Math.max(0, Math.min(cloud - memoryFloor, Math.floor((free - floor) / U) * U));
    if (release < U) return waiting('Keeping the remaining compute for workloads and memory.');
    target = Math.min(serving, free - release);
    cloud -= release;
  } else
    return waiting(
      rules.quiet && rules.release ? 'Low serving demand for ' + rules.quiet + ' of ' + preset.wait + ' weeks.' : outlook
    );
  const rent = { kind: 'set_cloud_capacity' as const, cu: cloud };
  const allocation = { kind: 'allocate_compute' as const, serving: target, development: nextDevelopment, research };
  const commands = [
    ...(cloud > fleet.cloudCU ? [rent] : []),
    ...(target !== serving || nextDevelopment !== development ? [allocation] : []),
    ...(cloud < fleet.cloudCU ? [rent] : []),
  ];
  const command: GameCommand = {
    id: 'capacity-rule-' + state.nextId,
    companyId: id,
    issuedForWeek: state.week + 1,
    payload: { kind: 'apply_studio_plan', commands },
  };
  const risk=returnRisk(state,command,content);
  if(risk) return waiting(('Keeping rentals. '+risk).slice(0,390));
  const { rejection } = assess(command);
  if (rejection) return waiting(('Capacity unchanged. ' + rejection.message).slice(0, 390));
  command.reservedCents = 0;
  state.nextId++;
  state.queuedCommands.push(command);
  rules.quiet = 0;
  if (assist) rules.evaluationLoan = { command: command.id, rented: cloud > fleet.cloudCU };
  if (recover) delete rules.evaluationLoan;
  rules.note =
    (assist ? 'Temporary evaluation CU. ' : recover ? 'Returning evaluation CU. ' : '') +
    'Queued for Week ' +
    command.issuedForWeek +
    ' · ' +
    formatUnits(target) +
    ' CU serving · ' +
    formatUnits(cloud) +
    ' CU rented at ' +
    formatMoney((cloud / U) * content.opening.rentCentsPerCUWeek) +
    '/week. ' +
    outlook;
}
