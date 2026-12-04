import { INDUSTRY_SLOT_EFFECTS } from '../content/industry/industry-slots';
import { INDUSTRY_COMMAND_KINDS } from '../core/industry-command-shape';
import { mulDiv } from '../core/math';
import type { IndustrySlice, IndustryWeekRecord } from '../contracts/industry';
import type { CommandQuote, DomainModule, DomainResult, GameCommand, GameContent, GameState, LedgerFact, ModuleContext, Rejection } from '../contracts/types';
import { updateIndustryActs } from './industry-acts';
import { advanceEnergyMarket, applyEnergyCommand, executeIndustryEnergy, quoteEnergyCommand, validateEnergyCommand } from './industry-energy';
import { applyReliabilityCommand, quoteReliabilityCommand, resolveIndustryReliability, validateReliabilityCommand } from './industry-reliability';
import { advanceFabs, applyFabCommand, fabRequests, fabUpkeepEntries, quoteFabCommand, resolveFabs, validateFabCommand } from './industry-fabs';
import { applyCloudCommand, cloudWorkRequests, quoteCloudCommand, settleCloudMarket, updateCloudTenders, validateCloudCommand } from './industry-cloud';
import { applyChipLicenseCommand, quoteChipLicenseCommand, settleChipLicences, validateChipLicenseCommand } from './industry-licensing';
import { getIndustrySlot } from './industry-slots';
import { conditionBand } from './industry-reliability';
import { rivalIdleOwnedPool } from './rival-industry';
import { WORLD_REGIONS } from '../content/industry/world-regions';
import { commodityDefinition } from '../content/supply/commodities';
import { applySupplyCommand, commitSupply, executeSupply, grantMaterials, quoteSupplyCommand, updateSupplyPrices, validateSupplyCommand } from './industry-supply';

interface CommandHandlers {
  validate: (state: Readonly<GameState>, command: GameCommand, content: GameContent) => Rejection | undefined;
  quote: (state: Readonly<GameState>, command: GameCommand, content: GameContent) => CommandQuote;
  apply: (state: Readonly<GameState>, command: GameCommand, content: GameContent) => DomainResult;
}
const fabrication = { validate: validateFabCommand, quote: quoteFabCommand, apply: applyFabCommand };
const electricity = { validate: validateEnergyCommand, quote: quoteEnergyCommand, apply: applyEnergyCommand };
const reliability = { validate: validateReliabilityCommand, quote: quoteReliabilityCommand, apply: applyReliabilityCommand };
const sales = { validate: validateCloudCommand, quote: quoteCloudCommand, apply: applyCloudCommand };
const license = { validate: validateChipLicenseCommand, quote: quoteChipLicenseCommand, apply: applyChipLicenseCommand };
const supply = { validate: validateSupplyCommand, quote: quoteSupplyCommand, apply: applySupplyCommand };
const COMMAND_HANDLERS: Record<(typeof INDUSTRY_COMMAND_KINDS)[number], CommandHandlers> = {
  build_fab: fabrication, set_fab_paused: fabrication, order_fab_batch: fabrication, cancel_fab_batch: fabrication,
  start_robot_program: fabrication, cancel_robot_program: fabrication,
  sign_energy_contract: electricity, start_overhaul: reliability, start_overhaul_batch: reliability, set_overhaul_threshold: reliability,
  accept_cloud_tender: sales, set_cloud_spot_offer: sales, license_chip_design: license,
  buy_materials: supply, dispatch_freight: supply,
};

function commandHandlers(command: GameCommand): CommandHandlers {
  const key = command.payload.kind as keyof typeof COMMAND_HANDLERS;
  return COMMAND_HANDLERS[key];
}

function recordHistory(state: Readonly<GameState>, industry: IndustrySlice, ctx: ModuleContext, settled: readonly LedgerFact[]) {
  type Totals = Omit<IndustryWeekRecord, 'week'>;
  const totals = new Map<string, Totals>();
  for (const account of Object.values(industry.companies)) {
    if (account.activeSinceWeek == null || account.activeSinceWeek > ctx.week) continue;
    totals.set(account.companyId, { energyCents: 0, fabUpkeepCents: 0, robotFeesCents: 0, overhaulCents: 0, cloudRevenueCents: 0,
      cloudPenaltyCents: 0, licenseRoyaltyCents: 0, derateLostCU: 0, fabRacksCompleted: 0 });
  }
  if (!totals.size) return;
  for (const rack of Object.values(state.slices.compute.racks)) {
    const total = totals.get(rack.companyId);
    if (!total || rack.status !== 'installed') continue;
    const condition = industry.condition[`rack:${rack.id}`]?.conditionBps ?? 10000;
    total.derateLostCU += rack.usableCU - mulDiv(rack.usableCU, conditionBand(condition).performanceBps, 10000);
  }
  for (const fact of [...ctx.facts, ...settled]) {
    const total = totals.get(fact.companyId);
    if (!total) continue;
    if (fact.id.startsWith('cloud-revenue:') || fact.id.startsWith('cloud-spot:')) total.cloudRevenueCents += fact.amountCents;
    else if (fact.id.startsWith('cloud-penalty:')) total.cloudPenaltyCents += fact.amountCents;
    else if (fact.id.startsWith('chip-license-royalty:')) total.licenseRoyaltyCents += fact.amountCents;
    else if (fact.id.startsWith('overhaul:')) total.overhaulCents += fact.amountCents;
    else if (fact.id.startsWith('robot-program:')) total.robotFeesCents += fact.amountCents;
    else if (fact.id.includes(':fab-upkeep:')) total.fabUpkeepCents += fact.amountCents;
  }
  for (const batch of Object.values(industry.fabBatches)) {
    const total = totals.get(batch.companyId);
    if (total && batch.completedWeek === ctx.week) total.fabRacksCompleted += batch.racks;
  }
  for (const [id, total] of totals) {
    const account = industry.companies[id];
    const energy = account.energyBills.at(-1);
    total.energyCents = energy?.week === ctx.week ? energy.chargedCents : 0;
    const spareOwnedPool = rivalIdleOwnedPool(state, id, ctx);
    account.history = [...account.history, { week: ctx.week, ...total, ...(spareOwnedPool ? { spareOwnedPool } : {}) }].slice(-12);
  }
}

function execute(state: Readonly<GameState>, ctx: ModuleContext): DomainResult {
  if (!state.slices.industry.supply && !Object.keys(state.slices.industry.companies).length && !Object.keys(state.slices.industry.fabs).length) return {};
  const industry = structuredClone(state.slices.industry);
  const advanced = executeSupply(state, state.slices.industry.supply, ctx.week);
  if (advanced) industry.supply = advanced;
  const facts = executeIndustryEnergy(state, ctx, industry, fabUpkeepEntries(state), companyId => {
    const { trainingEnergyDiscountBps, penaltyBps } = INDUSTRY_SLOT_EFFECTS['energy.grid-dispatcher'];
    const q = getIndustrySlot(state, companyId, 'energy.grid-dispatcher', undefined, ctx.week)?.qBps ?? 0;
    return Math.sign(q) * mulDiv(Math.abs(q), q >= 0 ? trainingEnergyDiscountBps : penaltyBps, 10000);
  });
  const messages = advanceFabs(state, industry, ctx);
  for (const delivery of advanced?.events ?? []) {
    if (delivery.kind !== 'deliver' || delivery.week !== ctx.week) continue;
    const region = WORLD_REGIONS.find(row => row.id === delivery.region);
    messages.push({ category: 'delivery', companyId: delivery.actor,
      message: `Freight delivered ${delivery.quantity.toLocaleString('en-US')} units of ${commodityDefinition(delivery.commodity).name.toLowerCase()} to ${region?.name ?? delivery.region}.` });
  }
  return { updates: { industry }, facts, messages };
}

function resolve(state: Readonly<GameState>, ctx: ModuleContext): DomainResult {
  const current = state.slices.industry;
  if (!Object.keys(current.companies).length && !Object.keys(current.fabs).length
    && !Object.keys(current.cloudContracts).length && !Object.keys(current.chipLicenses).length) return {};
  const industry = structuredClone(current);
  const { facts, messages } = resolveIndustryReliability(state, ctx, industry, companyId => {
    const { wearReductionBps, penaltyBps } = INDUSTRY_SLOT_EFFECTS['hardware.maintenance-planner'];
    const slot = getIndustrySlot(state, companyId, 'hardware.maintenance-planner', undefined, ctx.week);
    const q = slot?.qBps ?? 0;
    return { wearReductionBps: Math.sign(q) * mulDiv(Math.abs(q), q >= 0 ? wearReductionBps : penaltyBps, 10000),
      scheduling: !!slot?.funded && slot.planningBps >= 6000 && !!slot.assignment.automation['overhaul-scheduling'] };
  });
  const cloudFacts = settleCloudMarket(industry, ctx);
  const royalties = settleChipLicences(state, { ...ctx, facts: [...ctx.facts, ...facts, ...cloudFacts] }, industry);
  const settled = [...facts, ...cloudFacts, ...royalties];
  const fabMessages = resolveFabs(state, industry, ctx);
  recordHistory(state, industry, ctx, settled);
  return { updates: { industry }, facts: settled, messages: [...messages, ...fabMessages] };
}

export function createIndustryModule(): DomainModule {
  return {
    id: 'industry', owns: ['industry'], commandKinds: INDUSTRY_COMMAND_KINDS,
    validateCommand: (state, command, content) => commandHandlers(command).validate(state, command, content),
    quoteCommand: (state, command, content) => commandHandlers(command).quote(state, command, content),
    applyCommand: (state, command, content) => commandHandlers(command).apply(state, command, content),
    grantResources: (state, ctx) => grantMaterials(state, ctx.resources.materialRequests ?? [], ctx.week),
    handlers: {
      commit(state, ctx) {
        const supply = commitSupply(state, ctx.week);
        return supply ? { updates: { industry: { ...state.slices.industry, supply } } } : {};
      },
      reserve: (state, ctx) => ({ workRequests: [...fabRequests(state), ...cloudWorkRequests(state, ctx)] }),
      execute,
      resolve,
      market(state, ctx) {
        const industry = structuredClone(state.slices.industry);
        industry.energy = advanceEnergyMarket(industry.energy, state.seed, ctx.week);
        updateIndustryActs(state, industry, ctx.week);
        updateCloudTenders(state, industry, ctx.week);
        if (industry.supply) {
          const priced = updateSupplyPrices({ ...state, slices: { ...state.slices, industry } }, industry.supply, ctx.week);
          if (priced) industry.supply = priced;
        }
        return { updates: { industry } };
      },
    },
  };
}
