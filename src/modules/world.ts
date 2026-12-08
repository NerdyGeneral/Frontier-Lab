import { ACT_IV_COMPLETION } from '../content/governance/act-iv';
import { THREAT_RULES } from '../content/governance/containment';
import type { DomainModule, DomainResult, GameState, ModuleContext } from '../contracts/types';
import type { WorldSlice } from '../contracts/world';
import { resolveProductRouting } from './calibrated-routing';
import { isActComplete } from './industry-acts';
import { governmentProductAccessBps, usableCertificate } from './world-certificates';
import { applyGovernmentCommand, GOVERNMENT_COMMANDS, governanceCommit, governancePlan, governanceReserve,
  governanceResolve, quoteGovernmentCommand, validateGovernmentCommand } from './world-government';
import { applyContainmentCommand, CONTAINMENT_COMMANDS, containmentCommit, containmentReserve,
  containmentResolve, quoteContainmentCommand, validateContainmentCommand } from './world-containment';
import { modelContainmentExposures } from './world-exposure';
import { addMissingWorldRecords, worldMissesContentRecords } from './world-state';
import { applyIntelligenceCommand, INTELLIGENCE_COMMAND, intelligenceCommit, intelligenceResolve,
  quoteIntelligenceCommand, validateIntelligenceCommand } from './world-intelligence';

type WorldPhase = 'commit' | 'reserve' | 'resolve' | 'plan';
type WorldStep = (state: Readonly<GameState>, world: WorldSlice, context: ModuleContext) => DomainResult | void;

const hasKind = (kinds: readonly string[], kind: string) => kinds.includes(kind);

function updateWorldHistory(state: Readonly<GameState>, world: WorldSlice, context: ModuleContext): DomainResult {
  const player = state.playerCompanyId, week = context.week, products = state.slices.products;
  const playerOffers = Object.values(products.offers).filter(offer => offer.companyId === player && offer.status === 'active');
  const paidModels = new Set(playerOffers.flatMap(offer => {
    const usage = products.lastUsage[offer.id];
    if (usage?.week !== week || usage.billedCents <= 0) return [];
    const primary = offer.publicModelId ?? products.deployments[offer.deploymentId]?.modelId;
    const routing = resolveProductRouting(state, offer);
    const models: string[] = [];
    if (primary && routing.secondaryShareBps < 10_000) models.push(primary);
    if (routing.secondaryModelId && routing.secondaryShareBps > 0) models.push(routing.secondaryModelId);
    return models;
  }));
  for (const contract of Object.values(products.commercialContracts)) {
    if (contract.companyId === player && contract.lastUsage?.week === week && contract.lastUsage.billedCents > 0) paidModels.add(contract.modelId);
  }
  const certified = new Set(Object.values(world.governance.certificates).filter(row => row.companyId === player && paidModels.has(row.modelId)
    && usableCertificate(state, row.jurisdictionId, player, row.modelId, ACT_IV_COMPLETION.minimumCertificateLevel)).map(row => row.jurisdictionId));
  const exposure = new Set(modelContainmentExposures(state, week).filter(row => row.companyId === player).map(row => row.key));
  const maxCorruptionBps = Math.max(0, ...[...exposure].map(id => world.containment.corruptionBps[id] ?? 0));
  const threat = world.containment.threat;
  const messages: NonNullable<DomainResult['messages']> = [];
  if (world.actIV.completedWeek === null) {
    const qualified = certified.size >= ACT_IV_COMPLETION.certifiedJurisdictions && maxCorruptionBps < ACT_IV_COMPLETION.maxExposedCorruptionBps
      && threat?.sourceCompanyId !== player;
    world.actIV.streak = qualified ? world.actIV.streak + 1 : 0;
    if (world.actIV.streak === ACT_IV_COMPLETION.consecutiveWeeks) {
      world.actIV.completedWeek = week;
      messages.push({ category: 'project', companyId: player, message: 'Act IV complete. Your lab served paid work under certification in two jurisdictions and kept its fleet contained for four weeks.' });
    }
  }
  const access = playerOffers.map(offer => governmentProductAccessBps(state, offer));
  world.history = [...world.history, { week, pressureBps: world.pressureBps,
    accessBps: access.length ? Math.floor(access.reduce((sum, value) => sum + value, 0) / access.length) : 10_000,
    exposedModels: exposure.size, maxCorruptionBps, threatStrength: threat?.strength ?? 0 }].slice(-12);
  return { messages };
}

const setPressure: WorldStep = (_state, world) => { world.pressureBps = (world.containment.threat?.strength ?? 0) * 100; };
const STEPS: Record<WorldPhase, readonly WorldStep[]> = {
  commit: [containmentCommit, governanceCommit, intelligenceCommit],
  reserve: [governanceReserve, containmentReserve],
  resolve: [governanceResolve, containmentResolve, setPressure, intelligenceResolve],
  plan: [governancePlan, updateWorldHistory],
};

function runWorldPhase(phase: WorldPhase, state: Readonly<GameState>, context: ModuleContext): DomainResult {
  const initial = state.slices.world;
  const opens = initial.unlockedWeek === null && phase === 'commit' && isActComplete(state, 'III');
  // Jurisdictions and factions that content added after the save was made get their records here.
  const fill = phase === 'commit' && worldMissesContentRecords(initial);
  if (initial.unlockedWeek === null && !opens) {
    if (!fill) return {};
    const world = structuredClone(initial);
    addMissingWorldRecords(world, Object.keys(state.slices.company.companies));
    return { updates: { world } };
  }
  const world = structuredClone(initial);
  if (fill) addMissingWorldRecords(world, Object.keys(state.slices.company.companies));
  const messages: NonNullable<DomainResult['messages']> = [];
  const facts: NonNullable<DomainResult['facts']> = [];
  const workRequests: NonNullable<DomainResult['workRequests']> = [];
  if (opens) {
    world.unlockedWeek = context.week;
    world.containment.nextCrisisWeek = context.week + THREAT_RULES.firstCrisisWeeksAfterUnlock;
    messages.push({ category: 'project', companyId: state.playerCompanyId, message: 'Act IV Governance is open. Review AI law and fleet integrity in World.' });
  }
  const snapshot: GameState = { ...state, slices: { ...state.slices, world } };
  for (const step of STEPS[phase]) {
    const result = step(snapshot, world, context);
    if (result?.messages) messages.push(...result.messages);
    if (result?.facts) facts.push(...result.facts);
    if (result?.workRequests) workRequests.push(...result.workRequests);
  }
  return { updates: { world }, facts, messages, workRequests };
}

export function createWorldModule(): DomainModule {
  return { id: 'world', owns: ['world'], commandKinds: [...GOVERNMENT_COMMANDS, ...CONTAINMENT_COMMANDS, INTELLIGENCE_COMMAND],
    handlers: {
      commit: (state, context) => runWorldPhase('commit', state, context),
      reserve: (state, context) => runWorldPhase('reserve', state, context),
      resolve: (state, context) => runWorldPhase('resolve', state, context),
      plan: (state, context) => runWorldPhase('plan', state, context),
    },
    validateCommand(state, command, content) {
      if (state.slices.world.unlockedWeek === null) return { code: 'NOT_READY', message: 'Act IV opens when Act III is complete and you advance a week.' };
      if (command.payload.kind === INTELLIGENCE_COMMAND) return validateIntelligenceCommand(state, command);
      return hasKind(GOVERNMENT_COMMANDS, command.payload.kind) ? validateGovernmentCommand(state, command, content)
        : validateContainmentCommand(state, command, content);
    },
    quoteCommand(state, command, content) {
      if (command.payload.kind === INTELLIGENCE_COMMAND) return quoteIntelligenceCommand(state, command);
      return hasKind(GOVERNMENT_COMMANDS, command.payload.kind) ? quoteGovernmentCommand(state, command, content)
        : quoteContainmentCommand(state, command, content);
    },
    applyCommand(state, command, content) {
      const world = structuredClone(state.slices.world);
      const result = command.payload.kind === INTELLIGENCE_COMMAND ? applyIntelligenceCommand(state, command, world)
        : hasKind(GOVERNMENT_COMMANDS, command.payload.kind) ? applyGovernmentCommand(state, command, world, content)
          : applyContainmentCommand(state, command, world, content);
      return { ...result, updates: { world } };
    },
  };
}
