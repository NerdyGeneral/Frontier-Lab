import { RESOURCE_SCALE as U, type GameState, type GameContent, type GameCommand, type Rejection } from '../contracts/types';
import { getKnownWeeklyBaseCost, reservedCash } from '../core/selectors';
import { formatMoney, formatUnits } from '../core/math';
import { PRESETS } from '../contracts/operations';
import { commercialCapacityRequests } from './business';
import { signupsOpen } from './customer-retention';
import { getOfferDemandBreakdown } from './offer-insights';
import { SEGMENT_BY_ID } from '../content/wave2-market';
import { pilotFollowOnRequests } from './pilot-follow-on';
import { productDemand, standardServingRequests } from './products';
import { weakestServiceBps } from './tier-rules';

/** Decide after settlement. Every change goes through normal Studio plan admission,
 * appears in the queue, and can be withdrawn before the next settlement. */
export function planCapacity(state: GameState, content: GameContent, assess: (command: GameCommand) => { rejection?: Rejection }) {
  const rules = state.slices.products.operatingRules;
  if (!rules) return;
  const id = state.playerCompanyId, fleet = state.slices.compute.fleets[id], company = state.slices.company.companies[id];
  const { serving, development, research } = fleet.allocation;
  const waiting = (note: string) => { rules.note = note; };
  if (!rules.rent && !rules.release) return waiting('Monitoring paid service. Rental capacity stays manual.');
  if (company.arrearsCents || state.queuedCommands.length >= 128 || state.queuedCommands.some(c => c.companyId === id
    && ['apply_studio_plan','allocate_compute','set_cloud_capacity','set_batch_capacity','hire_staff'].includes(c.payload.kind)))
    return waiting('Waiting for pending plans or unpaid bills to clear.');
  const publicWork = standardServingRequests(state, content, state.week + 1, id);
  const requests = publicWork.concat(commercialCapacityRequests(state, id), pilotFollowOnRequests(state, state.week + 1));
  // Include one intake. With only settled utilization, admission headroom can
  // block new trials just before utilization ever crosses the rent threshold.
  let intake = 0, sessions = 0;
  for (const p of Object.values(state.slices.products.offers)) {
    if (p.companyId !== id || p.status !== 'active' || p.retiredWeek !== undefined || !signupsOpen(state, p)) continue;
    const segments = getOfferDemandBreakdown(state, p.id, content)?.segments ?? [];
    const meter = productDemand(state, p, content, state.week + 1).meter;
    let room = Math.min(p.trialLimit ?? Infinity, p.kind === 'basic-chat' ? 40 : p.kind === 'developer-api' ? 8 : 2);
    for (const segment of segments) {
      const n = Math.min(room, segment.expectedTrials);
      room -= n;
      intake += n * SEGMENT_BY_ID[segment.segmentId as keyof typeof SEGMENT_BY_ID].trialExchanges * meter.work;
      sessions += n * meter.sessionMemory;
    }
  }
  const required = Math.max(fleet.lastWork.serving, requests.reduce((sum, r) => sum + Math.ceil(r.normalizedWorkCUw * (1 + (r.headroomBps ?? 0) / 10000)), intake));
  const memory = Math.max(fleet.lastReservedMemoryMU, requests.reduce((sum,r) => sum + r.memoryMU, sessions));
  const memoryFloor = Math.ceil(Math.max(0, memory - (fleet.memoryMU - 2 * fleet.cloudCU)) / (2 * U)) * U;
  const preset=PRESETS[rules.preset ?? 'balanced'];
  const busy = required > serving * preset.busy/100 || memoryFloor > fleet.cloudCU;
  const short = Object.values(state.slices.products.offers).some(p => {
    const u = state.slices.products.lastUsage[p.id];
    return p.companyId === id && p.status === 'active' && u?.paidAccounts && weakestServiceBps(u) < 9800;
  });
  rules.quiet = !short && !busy && required < serving * preset.release/100 ? Math.min(3, rules.quiet + 1) : 0;
  const free = Math.max(0, fleet.cloudCU + fleet.ownedCU - research - development);
  let target = serving, cloud = fleet.cloudCU;
  const desired = Math.ceil(required / (preset.target/100 * U)) * U;
  if (rules.rent && busy) {
    const headroom = company.cashCents - reservedCash(state) - getKnownWeeklyBaseCost(state, content) - rules.reserveCents;
    const affordable = Math.max(0, Math.floor(headroom / content.opening.rentCentsPerCUWeek)) * U;
    const extra = Math.max(0, desired - free, memoryFloor - cloud);
    const increase = Math.min(Math.max(0, rules.ceilingCU * U - cloud), affordable, Math.ceil(extra / U) * U);
    cloud += increase;
    target = Math.max(serving, Math.min(desired, free + increase));
    if (target === serving && !increase) return waiting(affordable < U ? 'Cash reserve protects the next base bill. No extra rental.' : 'At the rental ceiling. Review serving demand.');
  } else if (rules.release && rules.quiet >= preset.wait && cloud >= U) {
    // Do not give up capacity assigned to training, research or private service.
    const floor = Math.max(desired, requests.length ? U : 0);
    const release = Math.max(0, Math.min(cloud - memoryFloor, Math.floor((free - floor) / U) * U));
    if (release < U) return waiting('Keeping the remaining compute for workloads and memory.');
    target = Math.min(serving, free - release);
    cloud -= release;
  } else return waiting(rules.quiet && rules.release ? 'Low serving demand for ' + rules.quiet + ' of ' + preset.wait + ' weeks.' : 'Watching serving demand and connected memory.');
  const rent = { kind: 'set_cloud_capacity' as const, cu: cloud };
  const allocation = { kind: 'allocate_compute' as const, serving: target, development, research };
  const commands = [...(cloud > fleet.cloudCU ? [rent] : []), ...(target !== serving ? [allocation] : []), ...(cloud < fleet.cloudCU ? [rent] : [])];
  const command: GameCommand = { id: 'capacity-rule-' + state.nextId, companyId: id, issuedForWeek: state.week + 1, payload: { kind: 'apply_studio_plan', commands } };
  const { rejection } = assess(command);
  if (rejection) return waiting(('Capacity unchanged. ' + rejection.message).slice(0, 390));
  command.reservedCents = 0;
  state.nextId++;
  state.queuedCommands.push(command);
  rules.quiet = 0;
  rules.note = 'Queued for Week ' + command.issuedForWeek + ' · ' + formatUnits(target) + ' CU serving · ' + formatUnits(cloud) + ' CU rented at ' + formatMoney(cloud / U * content.opening.rentCentsPerCUWeek) + '/week.';
}
