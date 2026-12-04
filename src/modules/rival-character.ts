import { CHARACTER_AUDIT_SUITE } from '../content/training-studio-character';
import { BUSINESS_CONDUCT_RULES } from '../content/training-studio-character-consequences';
import { PROBE_SUITE } from '../content/training-studio-quirks';
import { POLICY_HOLDOUT_RULES } from '../content/wave11-policy';
import { BUSINESS_BY_ID, COMMERCE_RULES } from '../content/wave3-commerce';
import type { CommandPayload, GameContent, GameState, ModelVersion } from '../contracts/types';
import type { RivalState } from '../contracts/wave2-market';
import { getModelCommerceRights } from './business';
import { commercialReleaseRejection } from './commercial-models';
import { paidPolicyCapabilityBaseline, policyHoldoutReport } from './policy-holdouts';
import { evaluationSuite } from './lab-evaluation';
import { getResearchView, hasResearch } from './research';
import { getMeasuredCharacterAudit, hasMeasuredCharacterProbe } from './studio-character-test';
import { effectiveStudioSkill } from './studio-quirks';

type Propose = (payload: CommandPayload, label: string, speculative?: boolean) => boolean;

export function rivalCharacterReady(state: Readonly<GameState>, rival: RivalState, model: ModelVersion): boolean {
  return rival.style !== 'enterprise' || !!getMeasuredCharacterAudit(state, model.id) && hasMeasuredCharacterProbe(state, model.id);
}

/** The owner validates and prices every step. Reports must belong to the exact candidate. */
export function proposeRivalCharacterStep(state: Readonly<GameState>, rival: RivalState, model: ModelVersion, content: GameContent, propose: Propose): boolean {
  if (model.companyId !== rival.companyId || rival.style !== 'enterprise') return false;
  const audit = getMeasuredCharacterAudit(state, model.id);
  const probed = hasMeasuredCharacterProbe(state, model.id);
  const policy = model.policy ? policyHoldoutReport(state, model.id) : undefined;
  if (audit && probed && (!model.policy || policy)) return false;
  const active = Object.values(state.slices.models.evaluationRuns).some(run => run.companyId === rival.companyId && run.status !== 'complete');
  if (active) return false;
  const paid = Object.keys(state.slices.models.reports).some(reportId => paidPolicyCapabilityBaseline(state, model, reportId, state.week));
  if (!paid) return propose({ kind: 'evaluate_model', modelId: model.id, suiteId: 'expanded-capabilities-1' }, 'Funded a capability test for its enterprise release candidate.', true);

  const research = getResearchView(state, rival.companyId, content);
  const options = new Map(research.map(item => [item.id, item]));
  const suiteId = model.policy && !policy ? POLICY_HOLDOUT_RULES.suiteId : !audit ? CHARACTER_AUDIT_SUITE.id : PROBE_SUITE.id;
  const researchId = model.policy && !policy ? POLICY_HOLDOUT_RULES.researchId : !audit ? CHARACTER_AUDIT_SUITE.requiredResearch : PROBE_SUITE.requiredResearch;
  const missing = options.get(researchId)?.status !== 'complete';
  if (missing) {
    const next = (id: string): string | undefined => {
      const status = options.get(id)?.status;
      if (!status || status === 'complete' || status === 'pending') return;
      if (status === 'available') return id;
      for (const prerequisite of content.research.find(item => item.id === id)?.requires ?? []) {
        const ready = next(prerequisite);
        if (ready) return ready;
      }
    };
    const id = next(researchId);
    return !!id && propose({ kind: 'start_research', researchId: id }, `Funded ${options.get(id)?.name} for its enterprise evidence program.`, true);
  }
  return propose({ kind: 'evaluate_model', modelId: model.id, suiteId }, `Funded ${evaluationSuite(suiteId)?.name ?? 'an independent test'} for its enterprise release candidate.`, true);
}

/** Prefer an already measured conduct premium when the customer is available. */
export function proposeRivalNorthlineStep(state: Readonly<GameState>, rival: RivalState, live: ModelVersion, content: GameContent,
  financial: { budget: number; reserve: number }, propose: Propose): boolean {
  const customer = BUSINESS_BY_ID['northline-operations'], contract = state.slices.products.commercialContracts['business:' + customer.id];
  if (contract && ['building', 'ready', 'active'].includes(contract.status)) {
    return contract.companyId === rival.companyId && !contract.autoRenew
      && propose({ kind: 'set_business_renewal', contractId: contract.id, renew: true }, `Offered to renew with ${customer.name}, subject to delivered service.`);
  }
  if (state.week < 36 || contract && (contract.endedWeek === null || state.week < contract.endedWeek + COMMERCE_RULES.reofferDelayWeeks)) return false;
  const qualifies = (model: ModelVersion) => model.companyId === rival.companyId && !!model.evaluationReportId
    && effectiveStudioSkill(model, customer.domain) >= customer.minimumScoreBps && model.reliabilityBps >= customer.minimumReliabilityBps;
  const minimum = BUSINESS_CONDUCT_RULES[customer.id]!.minimumAlignmentBps;
  const premium = Object.values(state.slices.models.versions).filter(qualifies).flatMap(model => {
    const audit = getMeasuredCharacterAudit(state, model.id);
    return audit && audit.alignment >= minimum && hasMeasuredCharacterProbe(state, model.id) && !commercialReleaseRejection(state, model.id)
      && getModelCommerceRights(state, model.id, content).weights ? [{ model, alignment: audit.alignment }] : [];
  }).sort((a, b) => b.alignment - a.alignment || a.model.id.localeCompare(b.model.id))[0]?.model;
  const candidate = premium ?? live;
  if (!qualifies(candidate)) return false;
  if (!rivalCharacterReady(state, rival, candidate)) {
    // Starting releases can earn the ordinary rate while cash is tight. A new
    // release still needs exact evidence, and only an earned audit can add a premium.
    const programCost = characterProgramSetupCost(state, rival.companyId, content);
    if (!candidate.scenarioStart || financial.budget >= financial.reserve + programCost + customer.licenseSetupCents)
      return proposeRivalCharacterStep(state, rival, candidate, content, propose);
  }
  return propose({ kind: 'sign_business_contract', customerId: customer.id, contractKind: 'customer-hosted', modelId: candidate.id },
    premium ? `Pursuing an audited conduct premium with ${customer.name}.` : `Pursuing a paid, qualified license with ${customer.name}.`, true);
}

function characterProgramSetupCost(state: Readonly<GameState>, owner: string, content: GameContent): number {
  const paid = new Set(Object.values(state.slices.research.projects).filter(project => project.companyId === owner && project.status !== 'cancelled').map(project => project.researchId));
  const missing = new Map<string, number>();
  const visit = (id: string) => {
    if (paid.has(id) || missing.has(id) || hasResearch(state, owner, id)) return;
    const definition = content.research.find(item => item.id === id);
    if (!definition) return;
    missing.set(id, definition.feeCents);
    definition.requires.forEach(visit);
  };
  visit(CHARACTER_AUDIT_SUITE.requiredResearch);
  visit(PROBE_SUITE.requiredResearch);
  return [...missing.values()].reduce((sum, cost) => sum + cost, 0);
}
