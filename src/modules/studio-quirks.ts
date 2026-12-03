import { NEUTRAL_QUIRK_EFFECTS, QUIRK_RULES, QUIRKS } from '../content/training-studio-quirks';
import { PROFILE_TERMS } from '../content/training-studio-character';
import type { DesignDomain, ModelDesignReceipt } from '../contracts/model-design';
import type { StudioQuirkId, StudioQuirkReceipt, StudioQuirkReveal } from '../contracts/studio-quirks';
import type { DomainResult, GameState, ModelVersion, ModuleContext, TrainingRun } from '../contracts/types';
import { mulDiv } from '../core/math';
import { activeRoutingInstallation, resolveProductRouting } from './calibrated-routing';
import { characterProfileForModel } from './studio-character';

export function effectiveStudioQuirk(model: Pick<ModelVersion, 'studioQuirk'>): StudioQuirkReceipt | null {
  return model.studioQuirk;
}

/** Immutable scores are preserved for earned evidence. A talent contributes when the model is used. */
export function effectiveStudioSkill(model: ModelVersion, domain: DesignDomain): number {
  const core = model.capabilityBps as Partial<Record<DesignDomain, number>>;
  const advanced = model.advancedCapabilities as Partial<Record<DesignDomain, number>> | undefined;
  const quirk = effectiveStudioQuirk(model);
  return Math.min(10000, (core[domain] ?? advanced?.[domain] ?? 0) + (quirk?.skill === domain ? quirk.effects.skillDeltaBps : 0));
}

export function getTrueCharacterProfile(model: ModelVersion): ReturnType<typeof characterProfileForModel> {
  const forecast = characterProfileForModel(model), effects = effectiveStudioQuirk(model)?.effects;
  if (!effects) return forecast;
  const score = (value: number) => Math.max(0, Math.min(PROFILE_TERMS.ceilingBps, value));
  return { ...forecast, corrigibility: score(forecast.corrigibility + effects.corrigibilityDeltaBps), strategy: score(forecast.strategy + effects.strategyDeltaBps) };
}

export function inheritedStudioQuirk(run: TrainingRun, base: ModelVersion, state?: Readonly<GameState>): ModelVersion['studioQuirk'] {
  const transfer = run.plan?.modelDesign?.studio.transfer;
  return structuredClone((transfer ? state?.slices.models.versions[transfer.sourceModelId]?.studioQuirk : run.plan?.kind === 'adaptation' ? base.studioQuirk : null) ?? null);
}

export function applyStudioQuirk(model: ModelVersion, run: TrainingRun, ctx: Pick<ModuleContext, 'random'>): ModelVersion {
  const design = run.plan?.modelDesign;
  if (model.studioQuirk || !design?.studio.characterForecast) return model;
  const stages = design.spec.curriculum.stages;
  const adjustment = { reinforce: QUIRK_RULES.reinforceStageBps, compress: QUIRK_RULES.compressStageBps, 'red-team': QUIRK_RULES.redTeamStageBps } as const;
  const stageChance = stages.reduce((total, stage) => total + (adjustment[stage.kind as keyof typeof adjustment] ?? 0), 0);
  const chanceBps = design.studio.experimental?.some(use => !use.proven) ? QUIRK_RULES.maxChanceBps : Math.max(0, Math.min(QUIRK_RULES.maxChanceBps, QUIRK_RULES.baseChanceBps + stageChance
    + (design.spec.run.profile === 'ambitious' ? QUIRK_RULES.ambitiousProfileBps : 0)));
  return assignStudioQuirk(model, weightedQuirkSkills(design), chanceBps, ctx);
}

export function weightedQuirkSkills(design: ModelDesignReceipt): DesignDomain[] {
  return (Object.keys(design.spec.dataMix) as DesignDomain[]).sort().filter(domain => design.spec.dataMix[domain] > 0);
}

export function assignStudioQuirk(model: ModelVersion, skills: readonly DesignDomain[], chanceBps: number, ctx: Pick<ModuleContext, 'random'>, removed?: StudioQuirkId): ModelVersion {
  const fingerprint = model.identityFingerprint;
  if (ctx.random.draw('quirk:' + fingerprint) * 10000 >= chanceBps) return model;
  const options = removed ? QUIRKS.filter(item => item.id !== removed) : QUIRKS;
  const choice = ctx.random.draw('quirk-kind:' + fingerprint) * options.reduce((total, item) => total + item.weight, 0);
  let upper = 0;
  const definition = options.find(item => (upper += item.weight) > choice)!;
  const skill = definition.id === 'hidden-talent' ? skills[Math.floor(ctx.random.draw('quirk-skill:' + fingerprint) * skills.length)] ?? null : null;
  const customerDiscovery = definition.revealedBy.includes('customers')
    ? { minimumExchanges: QUIRK_RULES.customerDiscoveryMinExchanges, chanceBps: QUIRK_RULES.customerDiscoveryChanceBps } : null;
  return { ...model, studioQuirk: { id: definition.id, originModelId: model.id, originFingerprint: fingerprint, chanceBps, skill,
    effects: { ...NEUTRAL_QUIRK_EFFECTS, ...definition.effects }, revealSources: [...definition.revealedBy], customerDiscovery, reveal: null } };
}

export function canRevealStudioQuirk(model: ModelVersion, source: StudioQuirkReveal['by']): boolean {
  const quirk = effectiveStudioQuirk(model);
  return !!quirk && !quirk.reveal && quirk.revealSources.includes(source);
}

export function revealStudioQuirk(model: ModelVersion, reveal: Omit<StudioQuirkReveal, 'modelId'>): ModelVersion {
  return canRevealStudioQuirk(model, reveal.by) ? { ...model, studioQuirk: { ...model.studioQuirk!, reveal: { ...reveal, modelId: model.id } } } : model;
}

export function getRevealedStudioQuirk(model: ModelVersion) {
  const quirk = effectiveStudioQuirk(model);
  if (!quirk?.reveal) return null;
  const row = QUIRKS.find(item => item.id === quirk.id)!;
  return { id: quirk.id, name: row.name, effect: row.description, skill: quirk.skill, revealedWeek: quirk.reveal.week, revealedBy: quirk.reveal.by };
}

/** Count delivered paid exchanges, attributed only to versions with a paid usage meter. */
export function paidStudioExchanges(state: Readonly<GameState>, week: number): ReadonlyMap<string, number> {
  const paid = new Map<string, number>(), products = state.slices.products;
  const add = (modelId: string, count: number) => paid.set(modelId, (paid.get(modelId) ?? 0) + count);
  const split = (primaryId: string, count: number, secondaryId: string | null | undefined, shareBps: number) => {
    const secondary = secondaryId ? mulDiv(count, shareBps, 10000) : 0;
    add(primaryId, count - secondary);
    if (secondaryId) add(secondaryId, secondary);
  };
  for (const usage of Object.values(products.lastUsage)) {
    if (usage.week !== week || usage.paidAccounts <= 0) continue;
    if (usage.canary) {
      add(usage.canary.incumbent.modelId, usage.canary.incumbent.executedRequests);
      add(usage.canary.candidate.modelId, usage.canary.candidate.executedRequests);
      continue;
    }
    const offer = products.offers[usage.productId], modelId = offer && (offer.publicModelId ?? products.deployments[offer.deploymentId]?.modelId);
    const work = usage.meter?.paidRequestWork ?? usage.consumerSessions?.paidWorkPerExchange;
    if (modelId && work) {
      const route = activeRoutingInstallation(state, offer);
      split(modelId, Math.floor(usage.paidExecutedWork / work), route?.secondaryModelId, route ? resolveProductRouting(state, offer).secondaryShareBps : 0);
    }
  }
  for (const contract of Object.values(products.commercialContracts)) {
    const usage = contract.lastUsage;
    if (usage?.week === week && usage.billedCents > 0 && contract.contractKind === 'private-hosted') add(contract.modelId, Math.floor(usage.executedWorkCUw / contract.workPerRequestCUw));
  }
  for (const contract of Object.values(products.assuranceContracts ?? {})) {
    const usage = contract.lastUsage;
    if (usage?.week !== week || !usage.billedCents) continue;
    const binding = contract.qualifications.find(qualification => qualification.version === usage.qualificationVersion)?.binding;
    if (binding) split(binding.primary.modelId, usage.servedRequests, binding.secondary?.modelId, binding.secondaryShareBps);
  }
  return paid;
}

export function resolveStudioCustomerReveals(state: Readonly<GameState>, ctx: ModuleContext): DomainResult {
  if (!Object.values(state.slices.models.versions).some(model => canRevealStudioQuirk(model, 'customers'))) return {};
  const models = { ...state.slices.models, versions: { ...state.slices.models.versions } }, messages: NonNullable<DomainResult['messages']> = [];
  for (const [modelId, paidExchanges] of paidStudioExchanges(state, ctx.week)) {
    const model = models.versions[modelId], terms = model?.studioQuirk?.customerDiscovery;
    if (!model || !terms || !canRevealStudioQuirk(model, 'customers') || paidExchanges < terms.minimumExchanges) continue;
    if (ctx.random.draw(`quirk-customers:${model.identityFingerprint}:${ctx.week}`) * 10000 >= terms.chanceBps) continue;
    const revealed = revealStudioQuirk(model, { by: 'customers', week: ctx.week, reportId: null, paidExchanges, minimumExchanges: terms.minimumExchanges });
    models.versions[modelId] = revealed;
    messages.push({ companyId: model.companyId, category: 'project', message: `${model.name} showed a quirk during customer use. ${getRevealedStudioQuirk(revealed)!.name}.` });
  }
  return messages.length > 0 ? { updates: { models }, messages } : {};
}
