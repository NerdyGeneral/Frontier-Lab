import type { FacilityProject, SiteBuildPlan, SiteBuild } from '../contracts/wave2-infrastructure';
import {
  RESOURCE_SCALE,
  type CommandPayload,
  type CommandQuote,
  type GameCommand,
  type GameContent,
  type GameState,
  type Rejection,
} from '../contracts/types';
import { getKnownWeeklyBaseCost, reservedCash } from '../core/selectors';
import { formatMoney, mulDiv } from '../core/math';
import { getAvailableRoleCapacity } from './workforce';
import { getInfrastructureOperatingStaff } from './compute-pools';
import { committedRackSlotsCU, inboundRackRelocations } from './rack-relocation';
import { committedFabRacks, committedCompanyRackCount } from './industry-fab-capacity';

export function rackPrice(content: GameContent, hardwareId: string) {
  const hardware = content.hardware.find((h) => h.id === hardwareId);
  return hardware ? mulDiv(content.infrastructure.rackCU, hardware.purchaseCentsPerCU, RESOURCE_SCALE) : 0;
}

/** Count reservations once. A custom batch can occupy several rack slots before delivery. */
export function siteRackProgress(state: Readonly<GameState>, site: FacilityProject, content: GameContent) {
  const { companyId: id, id: location } = site;
  const racks = Object.values(state.slices.compute.racks).filter((r) => r.companyId === id && r.location === location);
  const incoming =
    inboundRackRelocations(state, id, location).length +
    committedFabRacks(state, id, location).reduce((n, b) => n + b.racks, 0);
  const queued = state.queuedCommands.reduce((n, q) => {
    if (q.companyId !== id) return n;
    const p = q.payload;
    if (
      (p.kind === 'order_rack' && p.location === location) ||
      (p.kind === 'start_rack_relocation' && p.destination === location)
    )
      return n + 1;
    if ((p.kind === 'order_chip_batch' || p.kind === 'order_fab_batch') && p.location === location) return n + p.racks;
    return n;
  }, 0);
  const committed = racks.length + incoming + queued;
  const free = Math.max(
    0,
    Math.floor((site.slotsCU - committedRackSlotsCU(state, id, location, content)) / content.infrastructure.rackCU)
  );
  const installed = racks.filter((r) => r.status === 'installed' || r.status === 'parked').length;
  const installing = racks.filter((r) => r.status === 'installing').length;
  return { committed, installed, installing, racks, maximum: committed + free };
}

export function newSiteBuild(plan: SiteBuildPlan, content: GameContent, committed = 0): SiteBuild {
  const { target, hardwareId, reserveCents } = plan;
  return {
    target,
    hardwareId,
    reserveCents,
    ordersLeft: Math.max(0, target - committed),
    unitPriceCents: rackPrice(content, hardwareId),
  };
}

export function sitePlanSummary(plan: SiteBuildPlan, content: GameContent, committed = 0, building = true) {
  const count = Math.max(0, plan.target - committed);
  const hardware = content.hardware.find((h) => h.id === plan.hardwareId);
  const steps = [];
  if (building) steps.push('Fund the remaining construction stages.');
  if (plan.target) {
    if (count)
      steps.push(
        'Order up to ' +
          count +
          ' ' +
          hardware?.name +
          (count === 1 ? ' rack' : ' racks') +
          ' for ' +
          formatMoney(count * rackPrice(content, plan.hardwareId)) +
          '.'
      );
    steps.push('Install deliveries until the site has ' + plan.target + (plan.target === 1 ? ' rack.' : ' racks.'));
  } else steps.push('Skip hardware.');
  steps.push('Keep ' + formatMoney(plan.reserveCents) + ' after known weekly bills before automated spending.');
  return steps.join(' ');
}

// A manual stop, change or construction pause takes back the pending automation
// step before the weekly boundary. Already settled purchases stay at the site.
export function cancelPendingSiteStep(state: GameState, change: CommandPayload) {
  if (change.kind !== 'set_site_automation' && !(change.kind === 'set_facility_paused' && change.paused)) return;
  const build = state.slices.compute.facilities[change.facilityId]?.autoBuild;
  if (!build?.pending) return;
  const id = build.pending;
  state.queuedCommands = state.queuedCommands.filter((q) => q.id !== id);
  state.commandReceipts[id] = {
    id,
    week: state.week,
    status: 'rejected',
    reason: { code: 'WITHDRAWN', message: 'Site plan changed before settlement. No charge.' },
  };
  delete build.pending;
}

export function siteSpendingBlock(
  state: GameState,
  content: GameContent,
  build: SiteBuild,
  quote: CommandQuote,
  available: number,
  week: number
) {
  const floor =
    build.reserveCents + getKnownWeeklyBaseCost(state, content, { week }) + Math.max(0, quote.weeklyCostDeltaCents);
  const gap = floor + quote.upfrontCostCents - available;
  return gap > 0 ? 'Waiting for ' + formatMoney(gap) + ' more to cover this step, known bills and the cash reserve.' : '';
}

type Assess = (c: GameCommand) => { rejection?: Rejection; quote?: CommandQuote };

/** One ordinary, withdrawable action per selected site per week. Complete
 * construction payments first, then install inventory before purchasing more. */
export function advanceSiteBuilds(state: GameState, content: GameContent, assess: Assess, announce: (text: string) => void) {
  const companyId = state.playerCompanyId;
  const company = state.slices.company.companies[companyId];
  for (const site of Object.values(state.slices.compute.facilities)) {
    const build = site.autoBuild;
    if (site.companyId !== companyId || !build) continue;
    const last = build.blocked;
    const hold = (message: string) => {
      build.blocked = message.slice(0, 300);
      if (!last) announce(site.name + ' · Auto-build on hold. ' + build.blocked);
    };
    if (build.pending) {
      if (state.queuedCommands.some((q) => q.id === build.pending)) continue;
      delete build.pending;
    }
    delete build.blocked;
    if (site.paused) continue;
    const { committed, installed, installing, racks, maximum } = siteRackProgress(state, site, content);
    // Never replace sold or relocated hardware beyond the original purchase cap.
    build.ordersLeft = Math.min(build.ordersLeft, Math.max(0, build.target - committed));
    if (site.status === 'active' && installed >= build.target) {
      delete site.autoBuild;
      announce(
        site.name +
          ' · Auto-build complete. ' +
          (build.target
            ? installed + (installed === 1 ? ' rack installed.' : ' racks installed.')
            : 'Construction finished.') +
          ' Review usable compute in Sites & power.'
      );
      continue;
    }
    if (company.arrearsCents || company.bankruptWeek) {
      hold('Clear unpaid bills before continuing.');
      continue;
    }
    const week = state.week + 1,
      stage = site.stages[site.stageIndex];
    const staff =
      getAvailableRoleCapacity(state, companyId, 'infrastructure', week) -
      getInfrastructureOperatingStaff(state, companyId, content);
    if (staff <= 0 && (stage || installed < build.target)) {
      hold('No spare Operations points. Add Operations staff to continue.');
      continue;
    }
    const inventory = racks.find(
      (r) => r.status === 'inventory' && state.slices.compute.rivalRackSales?.[r.id]?.settled !== false
    );
    const remainingWeeks = site.stages
      .slice(site.stageIndex)
      .reduce((n, s) => n + Math.max(0, s.requiredWeeks - s.elapsedWeeks), 0);
    let payload: CommandPayload;
    if (stage && !stage.paidCents) payload = { kind: 'fund_facility_stage', facilityId: site.id };
    else if (inventory && installed + installing < build.target) payload = { kind: 'install_rack', rackId: inventory.id };
    else if (committed < build.target) {
      // Stagger deliveries around commissioning. The normal staff allocator still
      // decides how quickly construction and installation can actually progress.
      if (remainingWeeks > content.infrastructure.deliveryWeeks + build.ordersLeft + 2) continue;
      if (!build.ordersLeft) {
        hold('Authorized rack purchases used. Review the target after hardware changes.');
        continue;
      }
      if (maximum <= committed || committedCompanyRackCount(state, companyId) >= content.infrastructure.maxRacksPerCompany) {
        hold('No uncommitted rack slots. Check incoming equipment and company limits.');
        continue;
      }
      if (rackPrice(content, build.hardwareId) > build.unitPriceCents) {
        hold('Rack price increased. Review the purchase plan.');
        continue;
      }
      payload = { kind: 'order_rack', hardwareId: build.hardwareId, location: site.id };
    } else continue;
    if (state.queuedCommands.length >= 128) {
      hold('The command queue is full.');
      continue;
    }
    const cmd: GameCommand = { id: 'site-auto-' + state.nextId, companyId, issuedForWeek: week, payload };
    const { quote, rejection } = assess(cmd);
    if (!quote || (rejection && rejection.code !== 'INSUFFICIENT_FUNDS')) {
      hold(rejection?.message ?? 'Step unavailable.');
      continue;
    }
    const blocked = siteSpendingBlock(state, content, build, quote, company.cashCents - reservedCash(state), week);
    if (blocked || rejection) {
      hold(blocked || rejection!.message);
      continue;
    }
    cmd.reservedCents = quote.upfrontCostCents;
    state.nextId++;
    state.queuedCommands.push(cmd);
    build.pending = cmd.id;
  }
}
