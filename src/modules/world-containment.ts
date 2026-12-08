import { ACCORD_RULES, AI_FACTIONS, DEFENSE_PROGRAMMES, DEFENSE_PROGRAMME_RULES as PROGRAMME, FACTION_IDS, PARTNERSHIP_RULES } from '../content/governance/factions-defense';
import { CORRUPTION_RULES, DEFENDER_RULES, INTEGRITY_CASE_RULES, RESTORE_RULES, THREAT_RULES } from '../content/governance/containment';
import { GOVERNANCE_SLOTS } from '../content/governance/slots';
import { slotAssignmentId } from '../contracts/fleet';
import type { AutomationId, SlotAssignment } from '../contracts/fleet';
import { RESOURCE_SCALE as U } from '../contracts/types';
import type { CommandPayload, CommandQuote, DomainResult, GameCommand, GameContent, GameState, LedgerFact, ModuleContext, Rejection, WorkRequest } from '../contracts/types';
import type { ContainmentWeek, FactionId, IntegrityCase, WorldSlice } from '../contracts/world';
import { operationsSuspended } from '../core/cash-crisis';
import { mulDiv } from '../core/math';
import { getKnownWeeklyBaseCost } from '../core/selectors';
import { researchKnownAt } from './era-technology-effects';
import { effectiveGovernance, getGovernanceSlot, governanceAudit, hasEnhancedMonitoring, isGovernanceProtected } from './governance-profile';
import { captureCompromiseSalesImpact } from './model-compromise-sales';
import { slotOutputBps } from './slot-math';
import { characterProfileForModel } from './studio-character';
import { accordTermWeeks, humanDefenderMitigation, partnershipTerms, programmeAid, programmeBudget,
  restorationFeeCents, threatenedStrength, weeklyCorruptionGain } from './world-containment-math';
import { getIntegrityExposureView, modelContainmentExposures, modelContainmentPendingExposures } from './world-exposure';
import type { ContainmentExposure } from './world-exposure';
import { advanceFactionEconomy, advanceFactionRelations, factionRelationKey, mostHostileFaction } from './world-factions';
import { integrityCaseId, integrityPacketId } from './world-integrity-cases';
import { containmentSnapshotKey, defenderLimitCU, hasPendingModelOnlineForSnapshot, manualModelOffline, modelCorruptionBps,
  modelIntegrityUnavailableReason, modelRestorationUntilWeek, modelUnavailableReason } from './world-model-availability';
export { defenderLimitCU } from './world-model-availability';
import { WORK_POINTS_PER_UNIT } from './workforce-points';

export const CONTAINMENT_COMMANDS = ['set_defender_limit', 'restore_model_integrity', 'open_faction_channel', 'cancel_faction_channel',
  'propose_faction_accord', 'cancel_faction_accord', 'fund_defense_partnership'] as const;
const BPS = 10000;
const RECENT_ROGUE_LIMIT = 16;
const WEEKLY_CHANGE_LIMIT = 64;
const HUMAN_DEFENDER = GOVERNANCE_SLOTS.find(slot => slot.id === 'world.defender')!.baseline;
const FALLBACK_WORK = mulDiv(U, HUMAN_DEFENDER.staffPoints, WORK_POINTS_PER_UNIT);
const reject = (message: string, code: Rejection['code'] = 'NOT_READY'): Rejection => ({ code, message });
const humanRequestId = (companyId: string) => 'world-human-defender:' + companyId;
const programmeRequestId = (companyId: string) => 'world-defence-programme:' + companyId;
const partnershipKey = (funder: string, partner: string) => `${funder}:${partner}`;
const committedAccount = (state: Readonly<GameState>, companyId: string) => state.slices.company.companies[companyId];

function activeAssignment(state: Readonly<GameState>, owner: string, slot: 'world.defender' | 'world.envoy') {
  const assignment = state.slices.fleet.assignments[slotAssignmentId(owner, slot)];
  return assignment?.status === 'active' ? assignment : undefined;
}

function envoyTerms(state: Readonly<GameState>, companyId: string) {
  const assignment = activeAssignment(state, companyId, 'world.envoy');
  if (!assignment || modelUnavailableReason(state, assignment.modelId)) return undefined;
  const profile = effectiveGovernance(state, assignment.modelId);
  if (!profile) return undefined;
  const conversation = state.slices.models.versions[assignment.modelId].capabilityBps.conversation;
  const fitBps = Math.floor((35 * profile.alignment + 25 * profile.strategy + 25 * conversation + 15 * profile.integrity) / 100);
  return { assignment, profile, fitBps };
}

function opposingPending(state: Readonly<GameState>, command: GameCommand): boolean {
  const p = command.payload;
  return state.queuedCommands.some(other => {
    if (other.id === command.id || command.companyId !== other.companyId) return false;
    const q = other.payload;
    if (p.kind === 'set_defender_limit' && q.kind === p.kind) return true;
    if (p.kind === 'restore_model_integrity' && q.kind === p.kind) {
      const model = state.slices.models.versions[q.modelId], candidate = state.slices.models.versions[p.modelId];
      return !!model && !!candidate && containmentSnapshotKey(model) === containmentSnapshotKey(candidate);
    }
    if (p.kind === 'fund_defense_partnership' && q.kind === p.kind) return p.partnerCompanyId === q.partnerCompanyId;
    if ((p.kind === 'open_faction_channel' || p.kind === 'cancel_faction_channel')
      && (q.kind === 'open_faction_channel' || q.kind === 'cancel_faction_channel')) return true;
    if ((p.kind === 'propose_faction_accord' || p.kind === 'cancel_faction_accord')
      && (q.kind === 'propose_faction_accord' || q.kind === 'cancel_faction_accord')) return p.factionId === q.factionId;
    return false;
  });
}

export function validateContainmentCommand(state: Readonly<GameState>, command: GameCommand, _content?: GameContent): Rejection | undefined {
  const { payload: p, companyId } = command, world = state.slices.world;
  if (world?.unlockedWeek == null) return reject('Act IV opens when Act III is complete.');
  if (opposingPending(state, command)) return reject('This part of the containment plan already has a queued change.', 'ALREADY_ACTIVE');
  if (p.kind === 'set_defender_limit') {
    if (!Number.isSafeInteger(p.limitCU) || p.limitCU < DEFENDER_RULES.minLimitCU || p.limitCU > DEFENDER_RULES.maxLimitCU) {
      return reject('Choose a whole defender limit from 1 to 64 CU.', 'INVALID_COMMAND');
    }
    if (p.limitCU === defenderLimitCU(state, companyId)) return reject('The defender is already set to this limit.', 'NO_IMPROVEMENT');
    return;
  }
  if (p.kind === 'restore_model_integrity') {
    if (!researchKnownAt(state, companyId, RESTORE_RULES.researchId)) return reject('Complete G4 before restoring a model’s integrity.');
    const model = state.slices.models.versions[p.modelId];
    if (model?.companyId !== companyId || (model.status !== 'evaluated' && model.status !== 'released')) return reject('Choose one of your evaluated model versions.');
    const key = containmentSnapshotKey(model);
    if (!modelCorruptionBps(state, model.id)) return reject('This model’s integrity is already clean.', 'NO_IMPROVEMENT');
    if (modelRestorationUntilWeek(state, model.id) !== null) return reject('Restoration is already under way for this snapshot.', 'ALREADY_ACTIVE');
    if (hasPendingModelOnlineForSnapshot(state, companyId, key)) return reject('Withdraw the scheduled return to live operation before restoring integrity.', 'ALREADY_ACTIVE');
    const exposure = getIntegrityExposureView(state, model.id);
    const customerExposure = [...exposure.live, ...exposure.pending].some(({ source }) => {
      if (source.customerOperated) return true;
      const contract = source.kind === 'commercial-contract' ? state.slices.products.commercialContracts[source.id] : undefined;
      return contract?.contractKind === 'customer-hosted' && contract.status === 'ready';
    });
    if (customerExposure) return reject('A committed customer-hosted license still exposes this snapshot. Its term must end before integrity restoration.');
    if (exposure.live.length || exposure.pending.length) {
      return reject('Take this snapshot and every variant offline before restoring its integrity.');
    }
    if (!governanceAudit(state, model.id, state.week)) return reject('Run a paid Character audit on this exact model before restoring its integrity.');
    return;
  }
  if (p.kind === 'fund_defense_partnership') {
    if (!envoyTerms(state, companyId)) return reject('Assign an audited Envoy before funding collective defence.');
    const partner = committedAccount(state, p.partnerCompanyId), defender = activeAssignment(state, p.partnerCompanyId, 'world.defender');
    const profile = defender && !modelUnavailableReason(state, defender.modelId) ? effectiveGovernance(state, defender.modelId) : null;
    if (p.partnerCompanyId === companyId || !Object.hasOwn(state.slices.markets.rivals, p.partnerCompanyId)
      || state.slices.markets.rivals[p.partnerCompanyId].withdrawn || !world.defense.programmes[p.partnerCompanyId] || !partner || partner.arrearsCents || !profile
      || profile.alignment < PARTNERSHIP_RULES.minPartnerDefenderAlignmentBps) return reject('Choose an operating rival with no arrears and an assigned defender whose alignment is at least 60.');
    const current = world.defense.partnerships[partnershipKey(companyId, partner.id)];
    if (current && current.untilWeek >= state.week) return reject('This rival already holds an active partnership from your company.', 'ALREADY_ACTIVE');
    return;
  }
  if (p.kind !== 'open_faction_channel' && p.kind !== 'cancel_faction_channel' && p.kind !== 'propose_faction_accord' && p.kind !== 'cancel_faction_accord') {
    return reject('Choose an available containment action.', 'INVALID_COMMAND');
  }
  if (!FACTION_IDS.includes(p.factionId)) return reject('Choose an available faction.', 'INVALID_COMMAND');
  const key = factionRelationKey(companyId, p.factionId), channel = world.factions.channels[key], accord = world.factions.accords[key];
  if (p.kind === 'cancel_faction_channel') return channel ? undefined : reject('This faction has no open channel.', 'NO_IMPROVEMENT');
  if (p.kind === 'cancel_faction_accord') return accord && accord.untilWeek >= state.week ? undefined : reject('This faction has no active accord.', 'NO_IMPROVEMENT');
  if (!envoyTerms(state, companyId)) return reject('Assign a model with a paid Character audit to the Envoy slot first.');
  if (p.kind === 'open_faction_channel') {
    if (Object.values(world.factions.channels).filter(row => row.companyId === companyId).length >= ACCORD_RULES.maxChannelsPerEnvoy) {
      return reject('Close your current channel before opening another.', 'ALREADY_ACTIVE');
    }
    return;
  }
  if (!channel || channel.openedWeek >= state.week) return reject('Keep this faction’s channel open for a full week before proposing an accord.');
  if (accord && accord.untilWeek >= state.week) return reject('You already have an accord with this faction.', 'ALREADY_ACTIVE');
  const faction = world.factions.rows[p.factionId];
  if (faction.alignment < ACCORD_RULES.minFactionAlignment) return reject('This faction’s alignment must reach 50 before it considers an accord.');
  if ((faction.standing[companyId] ?? 0) < ACCORD_RULES.minStanding) return reject('Raise your standing with this faction to 60 through the Envoy channel.');
}

export function quoteContainmentCommand(state: Readonly<GameState>, command: GameCommand, _content?: GameContent): CommandQuote {
  const { payload: p, companyId } = command;
  let upfrontCostCents = 0, summary: string;
  switch (p.kind) {
    case 'set_defender_limit': summary = `Reserve up to ${p.limitCU} CU for the defender each week through the existing serving allocation.`; break;
    case 'restore_model_integrity':
      upfrontCostCents = restorationFeeCents(modelCorruptionBps(state, p.modelId));
      summary = 'Take this snapshot and its variants offline for two weeks, then return them to zero corruption.';
      break;
    case 'open_faction_channel': summary = `Open a free Envoy channel with ${AI_FACTIONS[p.factionId].name}. Funded Envoy work builds standing.`; break;
    case 'cancel_faction_channel': summary = `Close the ${AI_FACTIONS[p.factionId].name} channel. Without a channel, standing drifts toward its resting level.`; break;
    case 'propose_faction_accord': summary = `Agree a ${accordTermWeeks(envoyTerms(state, companyId)!.profile.strategy)}-week accord with ${AI_FACTIONS[p.factionId].name}. No fee.`; break;
    case 'cancel_faction_accord': summary = `End this accord and reduce your standing with ${AI_FACTIONS[p.factionId].name} by ${ACCORD_RULES.withdrawalStandingLoss}.`; break;
    case 'fund_defense_partnership': {
      const envoy = envoyTerms(state, companyId)!;
      const terms = partnershipTerms(envoy.fitBps, envoy.profile.strategy);
      upfrontCostCents = terms.grantCents;
      summary = `Fund ${state.slices.company.companies[p.partnerCompanyId].name} for ${terms.termWeeks} weeks. Its defence programme may reserve another ${terms.shareBonusBps / 100}% of company compute.`;
      break;
    }
    default: throw new Error('Expected a containment command.');
  }
  return { upfrontCostCents, weeklyCostDeltaCents: 0, summary };
}

export function applyContainmentCommand(state: Readonly<GameState>, command: GameCommand, world: WorldSlice, _content?: GameContent): DomainResult {
  const { payload: p, companyId } = command, { containment, factions } = world;
  const week = state.week, facts: LedgerFact[] = [];
  if (p.kind === 'set_defender_limit') containment.defenderLimitCU[companyId] = p.limitCU;
  else if (p.kind === 'restore_model_integrity') {
    const key = containmentSnapshotKey(state.slices.models.versions[p.modelId]);
    const feePaidCents = restorationFeeCents(modelCorruptionBps(state, p.modelId));
    containment.restoring[key] = { commandId: command.id, feePaidCents, startedWeek: week, untilWeek: week + RESTORE_RULES.offlineWeeks };
    facts.push({ id: 'world-restore:' + command.id, companyId, week, kind: 'expense', category: 'operating', amountCents: feePaidCents,
      sourceId: key, label: 'Model integrity restoration' });
  } else if (p.kind === 'open_faction_channel') {
    factions.channels[factionRelationKey(companyId, p.factionId)] = { companyId, factionId: p.factionId, openedWeek: week, commandId: command.id };
  } else if (p.kind === 'cancel_faction_channel') delete factions.channels[factionRelationKey(companyId, p.factionId)];
  else if (p.kind === 'propose_faction_accord') {
    const envoy = envoyTerms(state, companyId)!;
    factions.accords[factionRelationKey(companyId, p.factionId)] = { companyId, factionId: p.factionId, startedWeek: week,
      untilWeek: week + accordTermWeeks(envoy.profile.strategy), envoyModelId: envoy.assignment.modelId, envoyFitBps: envoy.fitBps,
      commandId: command.id, lastReviewWeek: week };
  } else if (p.kind === 'cancel_faction_accord') {
    delete factions.accords[factionRelationKey(companyId, p.factionId)];
    const standing = factions.rows[p.factionId].standing;
    standing[companyId] = Math.max(0, (standing[companyId] ?? AI_FACTIONS[p.factionId].standing) - ACCORD_RULES.withdrawalStandingLoss);
  } else if (p.kind === 'fund_defense_partnership') {
    const envoy = envoyTerms(state, companyId)!, key = partnershipKey(companyId, p.partnerCompanyId);
    const { grantCents, shareBonusBps, termWeeks } = partnershipTerms(envoy.fitBps, envoy.profile.strategy);
    world.defense.partnerships[key] = { funderId: companyId, partnerId: p.partnerCompanyId, startedWeek: week, untilWeek: week + termWeeks,
      grantCents, shareBonusBps, envoyModelId: envoy.assignment.modelId, commandId: command.id };
    const base = { week, sourceId: key, amountCents: grantCents, label: 'Collective defence partnership' };
    facts.push({ ...base, id: 'world-defence-paid:' + command.id, companyId, kind: 'expense', category: 'operating' },
      { ...base, id: 'world-defence-received:' + command.id, companyId: p.partnerCompanyId, kind: 'receipt', category: 'financing' });
  }
  return { facts };
}

export function containmentCommit(state: Readonly<GameState>, world: WorldSlice, ctx: ModuleContext): DomainResult {
  const messages: NonNullable<DomainResult['messages']> = [];
  for (const [key, restoring] of Object.entries(world.containment.restoring)) {
    if (restoring.untilWeek > ctx.week) continue;
    const model = state.slices.models.versions[key];
    delete world.containment.restoring[key];
    delete world.containment.corruptionBps[key];
    if (!model) continue;
    world.containment.restoredCount[model.companyId] = (world.containment.restoredCount[model.companyId] ?? 0) + 1;
    messages.push({ companyId: model.companyId, category: 'project', message: `${model.name} completed integrity restoration.` });
  }
  for (const item of world.containment.integrityCases) if (item.mintedPacketId === null && item.week < ctx.week) item.mintedPacketId = integrityPacketId(item.id);
  for (const [key, accord] of Object.entries(world.factions.accords)) {
    if (accord.untilWeek >= ctx.week) continue;
    delete world.factions.accords[key];
    messages.push({ companyId: accord.companyId, category: 'market', message: `The ${AI_FACTIONS[accord.factionId].name} accord expired.` });
  }
  for (const [key, channel] of Object.entries(world.factions.channels)) {
    if (!state.slices.fleet.assignments[slotAssignmentId(channel.companyId, 'world.envoy')]) delete world.factions.channels[key];
  }
  for (const [key, partnership] of Object.entries(world.defense.partnerships)) {
    if (partnership.untilWeek < ctx.week) delete world.defense.partnerships[key];
  }
  return { messages };
}

function rivalProgramme(state: Readonly<GameState>, world: WorldSlice, companyId: string, ctx: ModuleContext) {
  const definition = DEFENSE_PROGRAMMES.find(row => row.companyKey === companyId), company = committedAccount(state, companyId);
  const fleet = state.slices.compute.fleets[companyId], programme = world.defense.programmes[companyId];
  if (!definition || !company || !fleet || !programme || operationsSuspended(state, companyId)) return undefined;
  const current = Object.values(world.defense.partnerships).filter(item => item.partnerId === companyId && item.untilWeek >= ctx.week);
  const shareBps = definition.computeShareBps + current.reduce((sum, entry) => sum + entry.shareBonusBps, 0);
  const expenses = ctx.facts.filter(fact => fact.companyId === companyId && fact.kind === 'expense' && !state.slices.company.postedFacts[fact.id])
    .reduce((sum, fact) => sum + fact.amountCents, 0);
  const base = getKnownWeeklyBaseCost(state, ctx.content, { companyId, week: ctx.week });
  const budgetCU = programmeBudget(fleet.cloudCU + fleet.ownedCU, company.cashCents - expenses, base, shareBps);
  const defender = activeAssignment(state, companyId, 'world.defender');
  const available = defender && !modelUnavailableReason(state, defender.modelId) ? effectiveGovernance(state, defender.modelId, ctx.week) : null;
  const defenceCU = world.containment.threat && programme.readinessBps >= PROGRAMME.readyAtBps && available && budgetCU
    ? Math.max(1, mulDiv(budgetCU, PROGRAMME.defenceShareOfBudgetBps, BPS)) : 0;
  const developmentCU = programme.readinessBps < BPS ? budgetCU - defenceCU : 0;
  return { definition, budgetCU, defenceCU, developmentCU };
}

export function containmentReserve(state: Readonly<GameState>, world: WorldSlice, ctx: ModuleContext): DomainResult {
  const workRequests: WorkRequest[] = [];
  const threat = world.containment.threat;
  for (const companyId of Object.keys(world.defense.programmes).sort()) {
    if (threat && !operationsSuspended(state, companyId) && !activeAssignment(state, companyId, 'world.defender')) {
      workRequests.push({ id: humanRequestId(companyId), companyId, taskId: threat.id, category: 'serving', workClass: 'operations',
        normalizedWorkCUw: 0, memoryMU: 0, priority: 60, poolId: 'auto', staffDemand: [{ role: HUMAN_DEFENDER.role, staffWeeks: FALLBACK_WORK }] });
    }
    if (companyId === state.playerCompanyId) continue;
    const plan = rivalProgramme(state, world, companyId, ctx);
    if (!plan || !plan.defenceCU && !plan.developmentCU) continue;
    workRequests.push({ id: programmeRequestId(companyId), companyId, taskId: companyId, category: 'serving', workClass: 'operations',
      normalizedWorkCUw: (plan.defenceCU + plan.developmentCU) * U, memoryMU: 0, priority: 61, poolId: 'auto' });
  }
  return { workRequests };
}

function resolveProgrammes(state: Readonly<GameState>, world: WorldSlice, ctx: ModuleContext, facts: LedgerFact[]) {
  let total = 0;
  for (const [companyId, programme] of Object.entries(world.defense.programmes).sort(([a], [b]) => a.localeCompare(b))) {
    if (companyId === state.playerCompanyId) continue;
    const plan = rivalProgramme(state, world, companyId, ctx);
    const grant = ctx.resources.computeGrants.find(row => row.requestId === programmeRequestId(companyId));
    const actualCU = Math.min(plan?.budgetCU ?? 0, Math.floor((grant?.physicalCUw ?? 0) / U));
    const slot = getGovernanceSlot(state, companyId, 'world.defender', ctx.week);
    const profile = slot?.profile && !modelUnavailableReason(state, slot.assignment.modelId, ctx.week) ? slot.profile : null;
    const defenceCU = profile ? Math.min(actualCU, plan?.defenceCU ?? 0) : 0;
    const developmentCU = programme.readinessBps < BPS ? actualCU - defenceCU : 0;
    const aid = profile ? programmeAid(defenceCU, slot!.receipt.fitBps, profile.alignment, programme.readinessBps) : 0;
    const costCents = (defenceCU + developmentCU) * PROGRAMME.costPerCUCents;
    programme.readinessBps = Math.min(BPS, programme.readinessBps + developmentCU * (plan?.definition.readinessPerCUBps ?? 0));
    programme.totalAid += aid;
    programme.last = { week: ctx.week, budgetCU: plan?.budgetCU ?? 0, defenceCU, developmentCU, costCents, aid };
    total += aid;
    if (costCents) facts.push({ id: `${companyId}:world-defence:${ctx.week}`, companyId, week: ctx.week, category: 'operating', kind: 'expense',
      amountCents: costCents, sourceId: companyId, label: 'Collective defence operations' });
  }
  return total;
}

function computeDefenders(state: Readonly<GameState>, world: WorldSlice, ctx: ModuleContext): Record<string, number> {
  const defenders: Record<string, number> = {};
  for (const companyId of Object.keys(world.defense.programmes).sort()) {
    const slot = getGovernanceSlot(state, companyId, 'world.defender', ctx.week);
    const available = slot?.profile && !modelUnavailableReason(state, slot.assignment.modelId, ctx.week);
    const staff = ctx.resources.staffGrants.find(row => row.requestId === humanRequestId(companyId))?.grants.find(row => row.role === HUMAN_DEFENDER.role)?.staffWeeks ?? 0;
    const mitigation = available ? slot.receipt.outputUnits : humanDefenderMitigation(staff);
    if (mitigation) defenders[companyId] = mitigation;
    if (companyId !== state.playerCompanyId) continue;
    const programme = world.defense.programmes[companyId], executed = available ? Math.floor(slot.receipt.executedCUw / U) : 0;
    programme.last = { week: ctx.week, budgetCU: defenderLimitCU(state, companyId), defenceCU: executed, developmentCU: 0, costCents: 0, aid: mitigation };
    if (world.containment.threat) programme.totalAid += mitigation;
  }
  return defenders;
}

function exposureGain(state: Readonly<GameState>, exposure: ContainmentExposure, week: number, pressure: number, enhanced: boolean): number {
  const canonical = state.slices.models.versions[exposure.key];
  if (isGovernanceProtected(state, exposure.modelId, week) || canonical && isGovernanceProtected(state, canonical.id, week)) return 0;
  const profile = effectiveGovernance(state, exposure.modelId, week) ?? characterProfileForModel(state.slices.models.versions[exposure.modelId]);
  return weeklyCorruptionGain(profile, pressure, exposure.operating, exposure.oversightBps, enhanced, exposure.hostileAlignment);
}

function forecastContainmentRisk(state: Readonly<GameState>, uses: readonly ContainmentExposure[], enhanced: boolean) {
  let forecastGainBps = 0;
  let driver: ContainmentExposure | null = null;
  for (const use of uses) {
    const gain = exposureGain(state, use, state.week, state.slices.world.pressureBps, enhanced);
    if (gain > forecastGainBps || (gain === forecastGainBps && driver && use.modelId.localeCompare(driver.modelId) < 0)) {
      forecastGainBps = gain;
      driver = use;
    }
  }
  return { forecastGainBps, driver };
}

/** Estimate drift for a selected snapshot at current pressure and oversight. A return only reactivates this exact version. */
export function getModelContainmentRisk(state: Readonly<GameState>, modelId: string, includeReturn = false) {
  const model = state.slices.models.versions[modelId];
  if (!model || state.slices.world.unlockedWeek === null) return null;
  const afterReturn = includeReturn && model.offline === true && !modelIntegrityUnavailableReason(state, modelId);
  let operating = state;
  if (afterReturn) {
    const version = { ...model };
    delete version.offline;
    const models = { ...state.slices.models, versions: { ...state.slices.models.versions, [modelId]: version } };
    operating = { ...state, slices: { ...state.slices, models } };
  }
  const key = containmentSnapshotKey(model);
  const uses = modelContainmentExposures(operating).filter(row => row.key === key && row.companyId === model.companyId);
  return { ...forecastContainmentRisk(operating, uses, hasEnhancedMonitoring(state, model.companyId)),
    corruptionBps: modelCorruptionBps(state, modelId), protected: isGovernanceProtected(state, modelId), afterReturn };
}

function recordCorruption(state: Readonly<GameState>, world: WorldSlice, week: number, messages: DigestMessages) {
  const { containment } = world, changes: ContainmentWeek['changes'] = [], rogues: IntegrityCase[] = [];
  const enhanced = new Map(Object.keys(state.slices.company.companies).map(id => [id, hasEnhancedMonitoring(state, id, week)]));
  const grouped = new Map<string, { exposure: ContainmentExposure; gain: number }>();
  for (const exposure of modelContainmentExposures(state, week)) {
    const gain = exposureGain(state, exposure, week, world.pressureBps, enhanced.get(exposure.companyId) ?? false);
    const existing = grouped.get(exposure.key);
    if (!existing || gain > existing.gain || gain === existing.gain && exposure.modelId.localeCompare(existing.exposure.modelId) < 0) {
      grouped.set(exposure.key, { exposure, gain });
    }
  }
  for (const [key, { exposure, gain }] of [...grouped].sort((a, b) => a[1].exposure.companyId.localeCompare(b[1].exposure.companyId)
    || a[0].localeCompare(b[0]))) {
    const before = containment.corruptionBps[key] ?? 0, after = Math.min(CORRUPTION_RULES.maxBps, before + gain);
    if (before === after) continue;
    containment.corruptionBps[key] = after;
    const rogue = before < CORRUPTION_RULES.rogueBps && after >= CORRUPTION_RULES.rogueBps;
    changes.push({ modelKey: key, companyId: exposure.companyId, before, after, rogue });
    if (!rogue) continue;
    const companyId = exposure.companyId, modelId = exposure.modelId;
    const salesImpact = companyId === state.playerCompanyId ? captureCompromiseSalesImpact(state, companyId, key, week) : undefined;
    containment.rogueCount[companyId] = (containment.rogueCount[companyId] ?? 0) + 1;
    containment.recentRogue.push({ companyId, modelId, week });
    rogues.push({ id: integrityCaseId(companyId, modelId, week), modelId, companyId, week,
      behaviorUnits: INTEGRITY_CASE_RULES.behaviorUnitsPerRogueEvent, qualityBps: INTEGRITY_CASE_RULES.qualityBps, mintedPacketId: null,
      ...(salesImpact ? { salesImpact } : {}) });
    const salesNotice = salesImpact ? ` Public sales are at risk on ${salesImpact.productCount} linked ${salesImpact.productCount === 1 ? 'product' : 'products'}.` : '';
    messages.push({ companyId, public: companyId !== state.playerCompanyId, category: 'market',
      message: `${state.slices.models.versions[modelId].name} crossed the compromise threshold.${salesNotice} Its integrity cases will be available next week.` });
  }
  containment.integrityCases = [...containment.integrityCases, ...rogues].slice(-INTEGRITY_CASE_RULES.maxRetainedCases);
  containment.recentRogue = containment.recentRogue.slice(-RECENT_ROGUE_LIMIT);
  return { changes: changes.sort((a, b) => Number(b.rogue) - Number(a.rogue) || b.after - a.after || a.modelKey.localeCompare(b.modelKey)).slice(0, WEEKLY_CHANGE_LIMIT), rogues };
}

type DigestMessages = NonNullable<DomainResult['messages']>;

export function containmentResolve(state: Readonly<GameState>, world: WorldSlice, ctx: ModuleContext): DomainResult {
  const messages: DigestMessages = [], facts: LedgerFact[] = [], current = world.containment;
  const programmes = resolveProgrammes(state, world, ctx, facts), faction = advanceFactionEconomy(world, ctx.week);
  const defenders = computeDefenders(state, world, ctx);
  const governments = Object.values(world.governance.jurisdictions).reduce((sum, row) => sum + (row.last?.week === ctx.week ? row.last.aid : 0), 0);
  const { changes, rogues } = recordCorruption(state, world, ctx.week, messages);
  const originalStrength = current.threat?.strength ?? 0;
  const mitigation = { defenders, factions: faction.support, programmes, governments };
  const result = threatenedStrength(originalStrength, rogues.length, faction.pressure,
    Object.values(defenders).reduce((sum, aid) => sum + aid, 0) + faction.support + programmes + governments);
  let spawned: string | null = null, contained: string | null = null;
  if (rogues.length) world.rogueAlertUntilWeek = ctx.week + THREAT_RULES.recurrenceWeeks;
  if (current.threat) {
    if (result.after > 0) current.threat.strength = result.after;
    else {
      contained = current.threat.id;
      current.threat = null;
      current.resolvedCount++;
      current.nextCrisisWeek = ctx.week + THREAT_RULES.recurrenceWeeks;
      messages.push({ category: 'market', public: true, message: 'The active threat was contained. The next external crisis is at least 26 weeks away.' });
    }
  } else if (rogues.length || ctx.week >= current.nextCrisisWeek) {
    const source = rogues[0];
    spawned = `threat-${current.resolvedCount + 1}`;
    current.threat = { id: spawned, origin: source ? source.companyId === state.playerCompanyId ? 'owned' : 'rival' : 'external',
      sourceModelId: source?.modelId ?? null, sourceCompanyId: source?.companyId ?? null, factionId: source ? null : mostHostileFaction(world.factions),
      strength: source ? THREAT_RULES.ownedRogueStrength : THREAT_RULES.externalBaseStrength + (ctx.week % THREAT_RULES.externalModulo) * THREAT_RULES.externalWeekMultiplier % THREAT_RULES.externalModulo,
      startWeek: ctx.week };
    messages.push({ category: 'market', public: true, message: source
      ? `${state.slices.models.versions[source.modelId].name} started a containment crisis.` : 'An external containment threat has emerged.' });
  }
  world.pressureBps = (current.threat?.strength ?? 0) * 100;
  current.last = { week: ctx.week, changes, strengthBefore: originalStrength, strengthAfter: current.threat?.strength ?? 0,
    escalation: result.escalation, mitigation, spawned, contained };
  advanceFactionRelations(state, world.factions, ctx.week);
  return { messages, facts };
}

export function containmentAutomationCandidate(state: Readonly<GameState>, assignment: SlotAssignment, automationId: AutomationId): CommandPayload | undefined {
  const world = state.slices.world;
  if (world?.unlockedWeek == null || modelUnavailableReason(state, assignment.modelId)) return undefined;
  if (automationId === 'channel-maintenance') {
    const channel = Object.values(world.factions.channels).find(item => item.companyId === assignment.companyId);
    if (!channel) return undefined;
    const p = { kind: 'propose_faction_accord' as const, factionId: channel.factionId };
    return validateContainmentCommand(state, { id: 'containment-forecast', companyId: assignment.companyId, payload: p, issuedForWeek: state.week + 1 }) ? undefined : p;
  }
  if (automationId !== 'incident-response' || !world.containment.threat) return undefined;
  const slot = getGovernanceSlot(state, assignment.companyId, 'world.defender');
  if (!slot?.profile || slot.assignment.modelId !== assignment.modelId) return undefined;
  const threat = world.containment.threat, mitigation = world.containment.last?.mitigation;
  const other = (mitigation?.factions ?? 0) + (mitigation?.programmes ?? 0) + (mitigation?.governments ?? 0)
    + Object.entries(mitigation?.defenders ?? {}).filter(([id]) => id !== assignment.companyId).reduce((sum, [, aid]) => sum + aid, 0);
  const need = Math.max(0, threat.strength + THREAT_RULES.escalationBase + Math.floor(threat.strength / THREAT_RULES.escalationPerStrength)
    + (world.factions.last?.pressure ?? 0) - other);
  const limitCU = Math.min(DEFENDER_RULES.maxLimitCU, Math.max(DEFENDER_RULES.minLimitCU, mulDiv(need, BPS, slotOutputBps(slot.receipt.fitBps), 'ceil')));
  return limitCU === defenderLimitCU(state, assignment.companyId) ? undefined : { kind: 'set_defender_limit', limitCU };
}

export function getContainmentView(state: Readonly<GameState>, companyId = state.playerCompanyId, includeSavedModels = false) {
  const world = state.slices.world, exposure = new Map<string, ReturnType<typeof modelContainmentExposures>>();
  for (const row of modelContainmentExposures(state)) {
    if (row.companyId !== companyId) continue;
    const rows = exposure.get(row.key);
    if (rows) rows.push(row);
    else exposure.set(row.key, [row]);
  }
  const pending = modelContainmentPendingExposures(state, companyId);
  const enhanced = hasEnhancedMonitoring(state, companyId);
  const forecasts = new Map([...exposure].map(([key, uses]) => [key, forecastContainmentRisk(state, uses, enhanced)]));
  const models = Object.values(state.slices.models.versions)
    .filter(model => model.companyId === companyId
      && (includeSavedModels || model.status !== 'checkpoint' || model.offline === true || modelCorruptionBps(state, model.id) > 0))
    .map(model => {
      const key = containmentSnapshotKey(model);
      const uses = exposure.get(key) ?? [];
      const corruptionBps = modelCorruptionBps(state, model.id);
      const forecast = forecasts.get(key);
      return { modelId: model.id, name: model.name, corruptionBps, forecastGainBps: forecast?.forecastGainBps ?? 0, forecastDriver: forecast?.driver ?? null,
        protected: isGovernanceProtected(state, model.id), exposed: uses.length > 0, pendingExposure: pending.has(key),
        operating: uses.some(row => row.operating),
        restoringUntilWeek: modelRestorationUntilWeek(state, model.id), unavailableReason: modelUnavailableReason(state, model.id) ?? null,
        manualOffline: manualModelOffline(state, model.id),
        restoreFeeCents: corruptionBps ? restorationFeeCents(corruptionBps) : null };
    });
  return { threat: world.containment.threat, pressureBps: world.pressureBps, last: world.containment.last, defenderLimitCU: defenderLimitCU(state, companyId),
    defender: getGovernanceSlot(state, companyId, 'world.defender'), models, factions: world.factions,
    programmes: world.defense.programmes, partnerships: world.defense.partnerships,
    integrityCases: world.containment.integrityCases.filter(row => row.companyId === companyId) };
}
