import type { CommandQuote, DomainResult, GameCommand, GameState, ModelVersion, ModuleContext, Rejection, ResearchSlice } from '../contracts/types';
import type { ConsortiumId, ConsortiumMembership, WorldSlice } from '../contracts/world';
import { CONSORTIUM_MATCH_RULES as MATCH, CONSORTIUM_TERM_WEEKS, CONSORTIUMS, type ConsortiumDefinition } from '../content/governance/tenders-consortiums';
import { CORRUPTION_RULES } from '../content/governance/containment';
import { JURISDICTIONS } from '../content/governance/jurisdictions';
import { formatUnits, mulDiv } from '../core/math';
import { certificationLevel, governmentModel, governmentRejection, usableCertificate } from './world-certificates';
import { governanceCorruptionBps, isGovernanceFrontierModel, isGovernanceRestoring } from './governance-profile';
import { manualModelOfflineReason } from './world-model-availability';

type Join = GameCommand & { payload: Extract<GameCommand['payload'], { kind: 'join_consortium' }> };

function eligibleSponsor(state: Readonly<GameState>, model: ModelVersion, definition: ConsortiumDefinition) {
  const jurisdictions = state.slices.world.governance.jurisdictions;
  return definition.sponsors.map(id => jurisdictions[id])
    .filter(sponsor => usableCertificate(state, sponsor.id, model.companyId, model.id, certificationLevel(sponsor)))
    .sort((a, b) => b.readinessBps - a.readinessBps)[0];
}

function consortiumIssue(state: Readonly<GameState>, model: ModelVersion, definition: ConsortiumDefinition, atWeek: number, enrollmentWeek: number) {
  const membership = state.slices.world.consortiums[model.companyId];
  if (membership && enrollmentWeek < membership.endWeek) return `Your active membership runs until Week ${membership.endWeek}.`;
  if (!isGovernanceFrontierModel(state, model.id, atWeek)) return 'Choose a frontier-class model with its own Expanded capabilities evaluation.';
  const offline = manualModelOfflineReason(state, model.id);
  if (offline) return offline;
  if (isGovernanceRestoring(state, model.id) || governanceCorruptionBps(state, model.id) >= CORRUPTION_RULES.rogueBps) return 'This model is offline or compromised.';
  if (!eligibleSponsor(state, model, definition)) return 'This exact model needs a valid certificate at a sponsoring jurisdiction’s current or announced tier.';
  return null;
}

export function validateConsortiumCommand(state: Readonly<GameState>, command: Join): Rejection | undefined {
  const definition = CONSORTIUMS[command.payload.consortiumId];
  if (!definition) return governmentRejection('Choose an available consortium.', 'INVALID_COMMAND');
  const model = governmentModel(state, command.companyId, command.payload.modelId);
  if (!model) return governmentRejection('Choose one of your evaluated models.');
  const issue = consortiumIssue(state, model, definition, Math.min(state.week, command.issuedForWeek - 1), command.issuedForWeek);
  if (issue) return governmentRejection(issue);
}

export function quoteConsortiumCommand(command: Join): CommandQuote {
  const terms = CONSORTIUMS[command.payload.consortiumId];
  return { upfrontCostCents: terms.duesCents, weeklyCostDeltaCents: 0,
    summary: `Matching research for ${CONSORTIUM_TERM_WEEKS} weeks, up to ${formatUnits(terms.termQuotaCUw)} CUw.` };
}

export function applyConsortiumCommand(state: Readonly<GameState>, command: Join, world: WorldSlice): DomainResult {
  const { companyId, payload } = command, terms = CONSORTIUMS[payload.consortiumId];
  const model = governmentModel(state, companyId, payload.modelId)!;
  const sponsor = eligibleSponsor(state, model, terms)!;
  world.consortiums[companyId] = { companyId, consortiumId: terms.id, modelId: model.id, sponsorId: sponsor.id, startedWeek: state.week,
    endWeek: state.week + CONSORTIUM_TERM_WEEKS, duesPaidCents: terms.duesCents, commandId: command.id,
    matchedCUw: 0, termQuotaCUw: terms.termQuotaCUw, weeklyMatchCUw: terms.weeklyMatchCUw, last: null };
  return { facts: [{ id: `government-consortium:${command.id}`, companyId, week: state.week, sourceId: companyId,
    category: 'operating', kind: 'expense', amountCents: terms.duesCents, label: terms.name + ' dues' }],
  messages: [{ companyId, category: 'project', message: `Joined ${terms.name} with sponsorship from ${JURISDICTIONS[sponsor.id].name}.` }] };
}

function effectiveWeeklyMatch(weeklyMatchCUw: number, readinessBps: number): number {
  return mulDiv(weeklyMatchCUw, 5000 + Math.floor(readinessBps / 2), 10_000);
}

export function getConsortiumView(state: Readonly<GameState>, consortiumId: ConsortiumId, companyId = state.playerCompanyId) {
  const definition = CONSORTIUMS[consortiumId];
  const latestMembership = state.slices.world.consortiums[companyId] ?? null;
  const activeMembership = latestMembership && state.week < latestMembership.endWeek ? latestMembership : null;
  const membership = latestMembership?.consortiumId === consortiumId ? latestMembership : null;
  const models = Object.values(state.slices.models.versions).filter(model => governmentModel(state, companyId, model.id)).map(model => {
    const sponsor = eligibleSponsor(state, model, definition);
    return { modelId: model.id, name: model.name, reason: consortiumIssue(state, model, definition, state.week, state.week + 1),
      sponsorId: sponsor?.id ?? null, weeklyMatchCUw: sponsor ? effectiveWeeklyMatch(definition.weeklyMatchCUw, sponsor.readinessBps) : null };
  });
  return { definition, membership, activeMembership, models,
    sponsors: definition.sponsors.map(id => ({ definition: JURISDICTIONS[id], jurisdiction: state.slices.world.governance.jurisdictions[id] })) };
}

function matchingIssue(state: Readonly<GameState>, membership: ConsortiumMembership, week: number): string | null {
  if (week >= membership.endWeek) return 'Membership term ended.';
  if (membership.matchedCUw >= membership.termQuotaCUw) return 'Term matching quota is used.';
  const offline = manualModelOfflineReason(state, membership.modelId);
  if (offline) return offline;
  const sponsor = state.slices.world.governance.jurisdictions[membership.sponsorId];
  if (!usableCertificate(state, sponsor.id, membership.companyId, membership.modelId, sponsor.level)) return 'The sponsoring certificate is no longer sufficient.';
  return null;
}

export function resolveConsortiumMatching(state: Readonly<GameState>, world: WorldSlice, ctx: ModuleContext): void {
  for (const membership of Object.values(world.consortiums)) {
    if (ctx.week >= membership.endWeek) continue;
    const issue = matchingIssue(state, membership, ctx.week);
    if (issue) {
      membership.last = { week: ctx.week, matchedCUw: 0, reason: issue };
      continue;
    }
    const definition = CONSORTIUMS[membership.consortiumId], sponsor = world.governance.jurisdictions[membership.sponsorId];
    let cap = Math.min(membership.termQuotaCUw - membership.matchedCUw, effectiveWeeklyMatch(membership.weeklyMatchCUw, sponsor.readinessBps));
    const byProject: Record<string, number> = {};
    const projects = Object.values(state.slices.research.projects).filter(project => project.companyId === membership.companyId
      && project.status === 'running' && definition.eligibleResearch.includes(project.researchId)).sort((a, b) => a.id.localeCompare(b.id));
    for (const project of projects) {
      if (!cap) break;
      const local = ctx.resources.computeGrants.find(grant => grant.requestId === `${project.id}:work`)?.hardwareEffectiveCUw ?? 0;
      const remainingWork = project.requiredWork - project.completedWork;
      const target = mulDiv(remainingWork, MATCH.maxShareOfRemaining.numerator, MATCH.maxShareOfRemaining.denominator);
      const match = Math.min(cap, target, mulDiv(local, MATCH.maxPerLocal.numerator, MATCH.maxPerLocal.denominator));
      if (!match) continue;
      byProject[project.id] = match;
      cap -= match;
    }
    const matchedCUw = Object.values(byProject).reduce((sum, units) => sum + units, 0);
    membership.matchedCUw += matchedCUw;
    membership.last = { week: ctx.week, matchedCUw, ...(matchedCUw ? { byProject } : {}),
      reason: matchedCUw ? '' : 'This week had no eligible locally granted work to match.' };
  }
}

/** A credit earned after the preceding week's grants is applied before this
 * week's ordinary reservation and any replacement membership command. */
export function applyPriorConsortiumMatching(state: Readonly<GameState>, research: ResearchSlice, week: number): void {
  if (state.slices.world?.unlockedWeek == null) return;
  for (const membership of Object.values(state.slices.world.consortiums)) {
    if (membership.last?.week !== week - 1) continue;
    for (const [projectId, work] of Object.entries(membership.last.byProject ?? {})) {
      const project = research.projects[projectId];
      if (project?.companyId !== membership.companyId || project.status !== 'running') continue;
      project.completedWork += Math.min(work, project.requiredWork - project.completedWork);
    }
  }
}
