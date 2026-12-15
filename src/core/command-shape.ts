import { validExpansionAction } from '../contracts/expansion';
import { REGIONS } from '../content/global-markets';
import { DIRECTIVES, POSITIONS, GOALS } from '../contracts/strategy';
import { validTierPolicy } from '../modules/tier-rules';
import { productPortfolioShapeRejection, isProductWorkloadId, validProductName } from '../modules/product-workloads';
import {validSitePlan} from '../contracts/wave2-infrastructure';
import { validRuleCommand } from '../contracts/operations';
import { AUTO_EVALUATION_RULES } from '../content/model-housekeeping';
import { assertCompanyProgressionCommand } from './company-progression-validation';
import { assertStrategicVarietyCommand } from './strategic-variety-validation';
import { assertDevelopmentPlanCommand } from './development-plan-validation';
import { modelDesignShapeRejection } from '../modules/model-design';
import { savedDesignShape } from './saved-model-design';
import { TRAINING_WORKSPACES } from '../content/model-designs';
import { OPTIONAL_BRIEF_IDS } from '../contracts/customer-briefs';
import { assertReplayTrainingChoice } from './wave15-replay-validation';
import { assertTrainingCurriculumChoice } from './wave17-curriculum-validation';
import { assertAssuranceCommand } from './wave13-assurance-validation';
import { assertBatchCommand } from './wave14-batch-validation';
import type { CommandPayload, StaffRole } from '../contracts/types';
import { MAX_MODEL_DISPLAY_NAME_LENGTH, MODEL_ARCHIVE_SELECTION_LIMIT, MODEL_EVALUATION_BATCH_LIMIT, validModelDisplayName } from '../contracts/model-library';
import { HARDWARE_BUYERS, isChipFoundry } from '../content/silicon-market';
import { isChipSpecification } from '../content/wave4-hardware';
import { isKnownOrRetired } from '../content/retired-ids';
import { AGENT_TOOLS } from '../content/wave3-agents';
import { STUDIO_PLAN_KINDS, STUDIO_PLAN_MAX_COMMANDS, STUDIO_PLAN_MAX_HIRES, STUDIO_PLAN_MAX_HIRES_PER_ROLE } from '../contracts/wave25-studio';
import { assertFeedbackCommand } from './wave10-feedback-validation';
import { assertFeedbackReviewCommand } from './wave10-feedback-review-validation';
import { assertWave27ApplianceCommand } from './wave27-appliance-validation';
import { assertWave28FacilityCommand } from './wave28-facilities-validation';
import { isFacilityRegion } from '../content/facility-regions';
import { AUTOMATION_IDS, SLOT_IDS } from '../contracts/fleet';
import { OPERATIONAL_LOG_SOURCES } from '../contracts/operational-logs';
import { assertIndustryCommandShape } from './industry-command-shape';
import { assertWorldCommandShape } from './world-command-shape';
import { validDatasetArchiveCommand } from '../modules/dataset-availability';

/** Every command kind, once. The type checker requires an entry for each kind of
 * CommandPayload and refuses any other, and assertCommandShape's switch must handle each
 * one, so a new kind cannot be half-registered here. COMMAND_KINDS is derived from it. */
const COMMAND_KIND_TABLE: Readonly<Record<CommandPayload['kind'], true>> = {
  merge_models: true, edit_model: true, start_technology_trial: true, set_technology_trial_paused: true, abandon_studio_experiment: true,
  take_emergency_loan: true, sell_rack_to_rival: true, license_research_to_rival: true, configure_product_offer: true,
  file_patent: true, license_patent_to_rival: true, buy_patent_licence: true,
  retire_product: true, start_research_experiment: true, cancel_research_experiment: true, set_product_strategy: true, select_chapter: true, start_development_plan: true,
  set_development_plan_paused: true, revise_development_plan: true, cancel_development_plan: true, start_model_research: true,
  set_model_research_paused: true, accept_systems_brief: true, accept_customer_brief: true, start_facility_specialization: true,
  set_facility_specialization_paused: true, start_chip_successor: true, start_release_canary: true, stop_release_canary: true,
  accept_private_appliance_order: true, start_synthetic_generation: true, start_synthetic_review: true, set_synthetic_job_paused: true,
  apply_studio_plan: true, set_consumer_sessions: true, set_batch_capacity: true, set_batch_job_placement: true, install_batch_scheduler: true,
  accept_batch_job: true, set_batch_job_paused: true, cancel_batch_job: true, sign_assurance_contract: true, requalify_assurance_contract: true,
  cancel_assurance_contract: true, install_runtime_guardrail: true, set_runtime_guardrail_enabled: true, start_feedback_study: true,
  cancel_feedback_study: true, start_feedback_review: true, set_feedback_review_paused: true, rename_company: true, allocate_compute: true,
  hire_staff: true, specialize_staff: true, specialize_team: true, dismiss_staff: true, assign_founder: true, set_staff_allocation: true,
  set_cloud_capacity: true, prepare_data: true, set_dataset_archived: true, start_training: true, evaluate_model: true, set_job_paused: true,
  rename_model: true, set_model_archived: true, set_models_archived: true, set_model_offline: true, queue_model_evaluations: true, set_model_pinned: true, set_model_housekeeping: true,
  cancel_lab_job: true, cancel_research_job: true, deploy_product: true,
  expand_lab:true, schedule_transition: true, set_market_strategy: true, fund_distribution: true, win_back: true, set_operating_rules: true, set_offer_access: true, accept_pilot_follow_on: true, set_product_terms: true, set_product_paused: true, buy_data: true, curate_data: true, deduplicate_data: true, start_research: true,
  set_research_paused: true, order_rack: true, install_rack: true, set_rack_parked: true, start_facility: true, set_site_automation:true, fund_facility_stage: true,
  set_facility_paused: true, set_product_features: true, upgrade_product: true, start_agent_job: true, set_agent_job_paused: true,
  review_agent_job: true, recover_agent_job: true, cancel_agent_job: true, install_retrieval: true, sign_business_contract: true,
  propose_renewal: true, set_business_renewal: true, create_model_variant: true, install_product_efficiency: true, set_product_efficiency_enabled: true,
  start_system_rollout: true, configure_research_assistant: true, start_chip_design: true, start_chip_prototype: true, set_chip_project_paused: true, retire_chip_design: true,
  order_chip_batch: true, accept_hardware_order: true, install_fast_fabric: true, set_fabric_paused: true, start_facility_retrofit: true,
  set_facility_retrofit_paused: true, start_rack_relocation: true, set_rack_relocation_paused: true, start_release_rehearsal: true,
  set_release_rehearsal_paused: true, start_prepared_release: true, set_prepared_release_paused: true, discard_prepared_release: true,
  promote_prepared_release: true, start_release_rollback: true,
  assign_model_slot: true, clear_model_slot: true, set_slot_paused: true, configure_model_slot: true,
  set_slot_automation: true, respond_to_incident: true, package_operational_logs: true,
  take_term_loan: true, repay_term_loan: true, repay_emergency_loan: true, raise_equity_round: true, pay_dividend: true, buy_back_equity: true,
  build_fab: true, set_fab_paused: true, order_fab_batch: true, cancel_fab_batch: true,
  buy_materials: true, dispatch_freight: true,
  sign_energy_contract: true, start_overhaul: true, start_overhaul_batch: true, set_overhaul_threshold: true,
  accept_cloud_tender: true, set_cloud_spot_offer: true, start_robot_program: true, cancel_robot_program: true, license_chip_design: true,
  start_sandbox_run: true, set_sandbox_run_paused: true, export_sandbox_dataset: true,
  certify_model: true, claim_government_grant: true, bid_tender: true, cancel_tender_bid: true, set_tender_programme_paused: true,
  join_consortium: true, set_defender_limit: true, restore_model_integrity: true, open_faction_channel: true, cancel_faction_channel: true,
  propose_faction_accord: true, cancel_faction_accord: true, fund_defense_partnership: true, commission_intelligence_report: true,
};
export const COMMAND_KINDS: readonly CommandPayload['kind'][] = Object.keys(COMMAND_KIND_TABLE) as CommandPayload['kind'][];
/** A command kind with no shape check is refused; the type checker also flags it. */
function unhandledCommand(payload: never): never {
  throw new Error('Unknown command: ' + String((payload as { kind?: unknown } | null)?.kind) + '.');
}
export const STAFF_ROLES: readonly StaffRole[] = ['research', 'ml', 'data', 'infrastructure', 'commercial', 'hardware'];
const EVALUATION_SUITE_IDS: readonly string[] = [
  'workload-slices-1', 'systems-cost-1', 'systems-memory-1', 'systems-retention-1', 'systems-verification-1',
  'challenge-applied-1', 'challenge-frontier-1', 'challenge-horizon-1', 'advanced-capabilities-1', 'basic-conversation-1',
  'expanded-capabilities-1', 'behavior-cases-1', 'independent-holdouts-1', 'policy-boundaries-1',
  'character-audit-1', 'interpretability-probe-1', 'frontier-capability-1',
];
/** Checks a command payload. With `saved`, the payload is a queued command or plan step already in
 * a save: content option lists (model design choices) are then admission rules checked again when
 * the command runs, so only the saved structure is checked here and a rebalance cannot block loading. */
export function assertCommandShape(payload: CommandPayload, saved = false): void {
  if (!payload || typeof payload !== 'object' || !COMMAND_KINDS.includes(payload.kind)) throw new Error('Unknown command.');
  const number = (v: unknown) => { if (typeof v !== 'number' || !Number.isSafeInteger(v) || v < 0) throw new Error('Command quantity must be a nonnegative safe integer.'); };
  const id = (v: unknown) => { if (typeof v !== 'string' || !v.trim() || v.length > 160 || ['__proto__', 'constructor', 'prototype'].includes(v)) throw new Error('Command identifier is invalid.'); };
  const slotKeys = (...keys: string[]) => {
    if ('scopeId' in payload) { id(payload.scopeId); keys.push('scopeId'); }
    return Object.keys(payload).sort().join() === keys.sort().join();
  };
  switch (payload.kind) {
    case 'certify_model': case 'claim_government_grant': case 'bid_tender': case 'cancel_tender_bid': case 'set_tender_programme_paused':
    case 'join_consortium': case 'set_defender_limit': case 'restore_model_integrity': case 'open_faction_channel': case 'cancel_faction_channel':
    case 'propose_faction_accord': case 'cancel_faction_accord': case 'fund_defense_partnership': case 'commission_intelligence_report':
      assertWorldCommandShape(payload);
      break;
    case 'build_fab': case 'set_fab_paused': case 'order_fab_batch': case 'cancel_fab_batch':
    case 'buy_materials': case 'dispatch_freight':
    case 'sign_energy_contract': case 'start_overhaul': case 'start_overhaul_batch': case 'set_overhaul_threshold':
    case 'accept_cloud_tender': case 'set_cloud_spot_offer': case 'start_robot_program': case 'cancel_robot_program':
    case 'license_chip_design': case 'start_sandbox_run': case 'set_sandbox_run_paused': case 'export_sandbox_dataset':
      assertIndustryCommandShape(payload);
      break;
    case 'set_slot_automation': {
      const fields = ['kind', 'slotId', 'automationId', 'enabled'];
      if (Object.hasOwn(payload, 'targetResearchId')) { id(payload.targetResearchId); fields.push('targetResearchId'); }
      if (Object.hasOwn(payload, 'maxFeeCents')) { number(payload.maxFeeCents); fields.push('maxFeeCents'); }
      if (Object.hasOwn(payload, 'priceBps')) { number(payload.priceBps); fields.push('priceBps'); }
      if (!SLOT_IDS.includes(payload.slotId) || !AUTOMATION_IDS.includes(payload.automationId) || typeof payload.enabled !== 'boolean'
        || !payload.enabled && fields.length > 4 || !slotKeys(...fields))
        throw new Error('Choose a slot, its automation, and the relevant settings.');
      break;
    }
    case 'respond_to_incident':
      id(payload.incidentId);
      if (Object.keys(payload).sort().join() !== 'incidentId,kind,response' || !['investigate', 'compensate'].includes(payload.response))
        throw new Error('Choose an incident and a valid response.');
      break;
    case 'package_operational_logs':
      if (Object.keys(payload).sort().join() !== 'kind,source' || !OPERATIONAL_LOG_SOURCES.includes(payload.source)) throw new Error('Choose an operational log source.');
      break;
    case 'take_term_loan':
      number(payload.amountCents);
      if (Object.keys(payload).sort().join() !== 'amountCents,kind,termWeeks' || ![52, 104].includes(payload.termWeeks))
        throw new Error('Choose a loan amount and an available term.');
      break;
    case 'repay_term_loan': case 'repay_emergency_loan':
      if (Object.keys(payload).length !== 1) throw new Error('This action repays the full loan balance.');
      break;
    case 'raise_equity_round':
      id(payload.roundId);
      if (Object.keys(payload).sort().join() !== 'kind,roundId') throw new Error('Choose an equity round.');
      break;
    case 'buy_back_equity':
      number(payload.tranches);
      if (Object.keys(payload).sort().join() !== 'kind,tranches') throw new Error('Choose how much equity to buy back.');
      break;
    case 'pay_dividend':
      number(payload.amountCents);
      if (Object.keys(payload).sort().join() !== 'amountCents,kind') throw new Error('Choose the dividend amount.');
      break;
    case 'assign_model_slot':
      id(payload.slotId);
      id(payload.modelId);
      id(payload.reportId);
      number(payload.scaleCU);
      number(payload.oversightBps);
      if (!slotKeys('kind', 'modelId', 'oversightBps', 'reportId', 'scaleCU', 'slotId')) throw new Error('Choose a slot, exact model and report, compute limit and oversight share.');
      break;
    case 'clear_model_slot':
      id(payload.slotId);
      if (!slotKeys('kind', 'slotId')) throw new Error('Choose a slot to clear.');
      break;
    case 'set_slot_paused':
      id(payload.slotId);
      if (!slotKeys('kind', 'paused', 'slotId') || typeof payload.paused !== 'boolean') throw new Error('Choose a slot and whether to pause it.');
      break;
    case 'configure_model_slot':
      id(payload.slotId);
      number(payload.scaleCU);
      number(payload.oversightBps);
      if (!slotKeys('kind', 'oversightBps', 'scaleCU', 'slotId')) throw new Error('Choose a slot, compute limit and oversight share.');
      break;
    case 'start_technology_trial':
      id(payload.modelId); id(payload.researchId);
      if (Object.keys(payload).sort().join() !== 'kind,method,modelId,researchId'
        || !['pilot', 'controlled', 'replication'].includes(payload.method)) throw new Error('Choose a prototype, model and trial method.');
      break;
    case 'set_technology_trial_paused':
      id(payload.trialId);
      if (Object.keys(payload).sort().join() !== 'kind,paused,trialId' || typeof payload.paused !== 'boolean') throw new Error('Choose a trial and whether to pause it.');
      break;
    case 'abandon_studio_experiment':
      if (Object.keys(payload).sort().join() !== 'kind,researchId' || !['T5', 'T12', 'T16'].includes(payload.researchId)) throw new Error('Choose a prototype research project.');
      break;
    case 'merge_models':
      id(payload.modelIdA); id(payload.modelIdB);
      if (Object.keys(payload).sort().join() !== 'kind,modelIdA,modelIdB,name' || typeof payload.name !== 'string'
        || !payload.name.trim() || payload.name.trim().length > 48 || /[\u0000-\u001f\u007f]/.test(payload.name)) throw new Error('Choose two models and a name of 1–48 characters.');
      break;
    case 'edit_model':
      id(payload.modelId); id(payload.quirkId);
      if (Object.keys(payload).sort().join() !== 'kind,modelId,quirkId') throw new Error('Choose an exact model and a discovered quirk.');
      break;
    case 'start_development_plan': case 'set_development_plan_paused': case 'revise_development_plan': case 'cancel_development_plan': assertDevelopmentPlanCommand(payload, saved); break;
    case 'set_product_strategy': case 'select_chapter': assertStrategicVarietyCommand(payload); break;
    case 'start_research_experiment': case 'cancel_research_experiment': assertCompanyProgressionCommand(payload); break;
    case 'configure_product_offer': case 'retire_product': { const error = productPortfolioShapeRejection(payload); if (error) throw new Error(error.message); break; }
    case 'accept_systems_brief':
      id(payload.offerId); id(payload.modelId);
      if (!['kind,modelId,offerId', 'kind,modelId,offerId,terms'].includes(Object.keys(payload).sort().join())) throw new Error('Choose a systems offer and its delivery model.');
      break;
    case 'accept_customer_brief':
      if (!OPTIONAL_BRIEF_IDS.includes(payload.briefId) || Object.keys(payload).sort().join() !== 'briefId,kind') throw new Error('Choose an available customer brief.');
      break;
    case 'start_facility_specialization': case 'set_facility_specialization_paused': assertWave28FacilityCommand(payload); break;
    case 'start_chip_successor':
      id(payload.parentDesignId);
      if (Object.keys(payload).sort().join() !== 'improvement,kind,name,parentDesignId'
        || !['memory', 'throughput', 'efficiency'].includes(payload.improvement)
        || typeof payload.name !== 'string' || !payload.name.trim() || payload.name.trim().length > 48
        || /[\u0000-\u001f\u007f]/.test(payload.name)) throw new Error('Choose a qualified parent design, a name and one frozen memory, throughput or efficiency target.');
      break;
    case 'start_release_canary':
      id(payload.releaseId); number(payload.sampleFloor); number(payload.budgetCUw);
      if (![100, 500, 1000].includes(payload.shareBps) || payload.sampleFloor < 100 || payload.sampleFloor > 10000
        || payload.budgetCUw <= 0 || payload.budgetCUw > 32_000_000_000
        || Object.keys(payload).sort().join() !== 'budgetCUw,kind,releaseId,sampleFloor,shareBps') throw new Error('Choose a 1%, 5% or 10% canary, a sample floor of 100–10,000 requests, and a positive compute budget up to 32 CUw.');
      break;
    case 'stop_release_canary':
      id(payload.canaryId); if (Object.keys(payload).sort().join() !== 'canaryId,kind') throw new Error('Choose one canary to stop.');
      break;
    case 'accept_private_appliance_order': assertWave27ApplianceCommand(payload); break;
    case 'start_synthetic_generation':
      id(payload.teacherModelId); id(payload.sourcePacketId);
      if (!['conversation', 'documents', 'coding', 'tools'].includes(payload.domain)
        || Object.keys(payload).sort().join() !== 'domain,kind,sourcePacketId,teacherModelId') throw new Error('Choose only an owned teacher, licensed source and target domain.');
      break;
    case 'start_synthetic_review':
      id(payload.jobId); if (Object.keys(payload).sort().join() !== 'jobId,kind') throw new Error('Choose one synthetic job to review.');
      break;
    case 'set_synthetic_job_paused':
      id(payload.jobId); if (typeof payload.paused !== 'boolean' || Object.keys(payload).sort().join() !== 'jobId,kind,paused') throw new Error('Choose a synthetic job and explicit pause state.');
      break;
    case 'apply_studio_plan': {
      if (Object.keys(payload).sort().join() !== 'commands,kind' || !Array.isArray(payload.commands)
        || payload.commands.length < 1 || payload.commands.length > STUDIO_PLAN_MAX_COMMANDS
        || payload.commands.some(command => !command || !(STUDIO_PLAN_KINDS as readonly string[]).includes(command.kind))) throw new Error('A Studio plan must contain 1 to 64 supported staffing and compute changes.');
      const keys = { assign_founder: 'allocations,kind', set_staff_allocation: 'fte,kind,staffId', hire_staff: 'kind,role', set_cloud_capacity: 'cu,kind', allocate_compute: 'development,kind,research,serving' };
      const assignments = new Set<string>(), hires = new Map<StaffRole, number>();
      payload.commands.forEach(command => {
        if (Object.keys(command).sort().join() !== keys[command.kind]) throw new Error('A Studio plan change contains an unknown or missing field.');
        assertCommandShape(command, saved);
        if (command.kind === 'hire_staff') hires.set(command.role, (hires.get(command.role) ?? 0) + 1);
        else {
          const key = command.kind === 'set_staff_allocation' ? command.kind + ':' + command.staffId : command.kind;
          if (assignments.has(key)) throw new Error('Each assignment or capacity setting may appear only once in a Studio plan.');
          assignments.add(key);
        }
      });
      if ([...hires.values()].some(count => count > STUDIO_PLAN_MAX_HIRES_PER_ROLE)
        || [...hires.values()].reduce((sum, count) => sum + count, 0) > STUDIO_PLAN_MAX_HIRES) throw new Error('A Studio plan supports up to eight hires per role and sixteen hires in total.');
      break;
    }
    case 'set_batch_capacity': number(payload.cloudCU); number(payload.servingCU); if (Object.keys(payload).sort().join() !== ['cloudCU', 'kind', 'servingCU'].join()) throw new Error('Batch capacity plan contains an unknown or missing field.'); break;
    case 'set_batch_job_placement': case 'install_batch_scheduler': case 'accept_batch_job': case 'set_batch_job_paused': case 'cancel_batch_job': assertBatchCommand(payload); break;
    case 'sign_assurance_contract': case 'requalify_assurance_contract': case 'cancel_assurance_contract': assertAssuranceCommand(payload); break;
    case 'install_runtime_guardrail': id(payload.productId); if (!['balanced', 'strict'].includes(payload.profile)) throw new Error('Choose a supported runtime guardrail profile.'); break;
    case 'set_runtime_guardrail_enabled': id(payload.productId); if (typeof payload.enabled !== 'boolean') throw new Error('Guardrail enabled flag is invalid.'); break;
    case 'start_feedback_study': case 'cancel_feedback_study': assertFeedbackCommand(payload); break;
    case 'start_feedback_review': case 'set_feedback_review_paused': assertFeedbackReviewCommand(payload); break;
    case 'take_emergency_loan': if (Object.keys(payload).length !== 1) throw new Error('An emergency loan takes no options.'); break;
    case 'rename_company': if (typeof payload.name !== 'string' || !payload.name.trim() || payload.name.trim().length > 48 || /[\u0000-\u001f\u007f]/.test(payload.name)) throw new Error('Company name is invalid.'); break;
    case 'allocate_compute': number(payload.serving); number(payload.development); number(payload.research); break;
    case 'hire_staff': if (!STAFF_ROLES.includes(payload.role)) throw new Error('Unknown staff role.'); break;
    case 'specialize_staff':
      id(payload.staffId);
      if (!['depth', 'breadth'].includes(payload.specialty) || Object.keys(payload).sort().join() !== 'kind,specialty,staffId') throw new Error('Choose an employee and one of their two career specialties.');
      break;
    case 'specialize_team':
      if (!STAFF_ROLES.includes(payload.role) || !['specialist', 'efficient'].includes(payload.path)
        || Object.keys(payload).sort().join() !== 'kind,path,role') throw new Error('Choose a team and one of its two specializations.');
      break;
    case 'dismiss_staff': id(payload.staffId); break;
    case 'assign_founder': if (!payload.allocations || Object.keys(payload.allocations).sort().join() !== [...STAFF_ROLES].sort().join()) throw new Error('All founder roles must be specified.'); STAFF_ROLES.forEach(r => number(payload.allocations[r])); break;
    case 'set_staff_allocation': id(payload.staffId); number(payload.fte); break;
    case 'set_cloud_capacity': number(payload.cu); break;
    case 'prepare_data': id(payload.packetId); break;
    case 'set_dataset_archived':
      if (!validDatasetArchiveCommand(payload)) throw new Error('Choose a dataset and whether to archive it.');
      break;
    case 'rename_model':
      id(payload.modelId);
      if (Object.keys(payload).sort().join() !== 'kind,modelId,name' || !validModelDisplayName(payload.name))
        throw new Error(`Use a model name of 1–${MAX_MODEL_DISPLAY_NAME_LENGTH} characters.`);
      break;
    case 'set_model_archived':
      id(payload.modelId);
      if (Object.keys(payload).sort().join() !== 'archived,kind,modelId' || typeof payload.archived !== 'boolean')
        throw new Error('Choose a model and whether to archive it.');
      break;
    case 'set_model_pinned':
      id(payload.modelId);
      if (Object.keys(payload).sort().join() !== 'kind,modelId,pinned' || typeof payload.pinned !== 'boolean')
        throw new Error('Choose a model and whether to pin it.');
      break;
    case 'set_model_housekeeping':
      if (Object.keys(payload).sort().join() !== 'autoArchive,autoEvaluate,autoEvaluationWeeklyCapCUw,kind'
        || typeof payload.autoArchive !== 'boolean' || typeof payload.autoEvaluate !== 'boolean'
        || !Number.isSafeInteger(payload.autoEvaluationWeeklyCapCUw) || payload.autoEvaluationWeeklyCapCUw < 0
        || payload.autoEvaluationWeeklyCapCUw > AUTO_EVALUATION_RULES.maxWeeklyCapCUw)
        throw new Error('Choose whether to evaluate and archive automatically, and a weekly compute limit within range.');
      break;
    case 'set_model_offline':
      id(payload.modelId);
      if (Object.keys(payload).sort().join() !== 'kind,modelId,offline' || typeof payload.offline !== 'boolean')
        throw new Error('Choose an exact model and whether to take it offline.');
      break;
    case 'set_models_archived':
      if (Object.keys(payload).sort().join() !== 'archived,kind,modelIds' || typeof payload.archived !== 'boolean'
        || !Array.isArray(payload.modelIds) || !payload.modelIds.length || payload.modelIds.length > MODEL_ARCHIVE_SELECTION_LIMIT
        || new Set(payload.modelIds).size !== payload.modelIds.length)
        throw new Error(`Choose 1–${MODEL_ARCHIVE_SELECTION_LIMIT} distinct models to archive or restore.`);
      for (const modelId of payload.modelIds) id(modelId);
      break;
    case 'start_training': id(payload.baseModelId); id(payload.packetId); if (payload.recipeId !== undefined) id(payload.recipeId); if (payload.packetIds !== undefined) { if (!Array.isArray(payload.packetIds) || payload.packetIds.length > 100) throw new Error('Invalid training corpus.'); payload.packetIds.forEach(id); } if (payload.profile !== undefined && !['stable','balanced','ambitious'].includes(payload.profile)) throw new Error('Invalid training profile.'); if (payload.asAdapter !== undefined && typeof payload.asAdapter !== 'boolean') throw new Error('Invalid adapter choice.'); if (payload.automatedCheckpoints !== undefined && typeof payload.automatedCheckpoints !== 'boolean') throw new Error('Invalid checkpoint choice.'); if (payload.teacherModelId !== undefined) id(payload.teacherModelId); if (payload.teacherDomain !== undefined && !['conversation','documents','coding','tools'].includes(payload.teacherDomain)) throw new Error('Invalid teacher domain.'); if (payload.architecture !== undefined && !['dense','sparse'].includes(payload.architecture)) throw new Error('Invalid training architecture.');
      if (payload.modelDesign !== undefined) {
        if (saved) { if (!savedDesignShape(payload.modelDesign)) throw new Error('Queued training has an invalid model design.'); }
        else { const rejection = modelDesignShapeRejection(payload.modelDesign); if (rejection) throw new Error(rejection.message); }
      }
      if (payload.continueFromParent !== undefined && payload.continueFromParent !== true) throw new Error('Invalid parent training choice.');
      if (payload.workspace !== undefined && !Object.hasOwn(TRAINING_WORKSPACES, payload.workspace)) throw new Error('Unknown training workspace.');
      if (payload.replay !== undefined) assertReplayTrainingChoice(payload.replay);
      if (payload.curriculum !== undefined) {
        assertTrainingCurriculumChoice(payload.curriculum);
        if (payload.replay !== undefined) throw new Error('Choose one-skill replay or a two-skill curriculum, not both.');
      }
      break;
    case 'evaluate_model':
      id(payload.modelId);
      if (payload.suiteId !== undefined && !EVALUATION_SUITE_IDS.includes(payload.suiteId)) throw new Error('Invalid evaluation suite.');
      break;
    case 'queue_model_evaluations': {
      if (Object.keys(payload).sort().join() !== 'evaluations,kind' || !Array.isArray(payload.evaluations)
        || !payload.evaluations.length || payload.evaluations.length > MODEL_EVALUATION_BATCH_LIMIT)
        throw new Error(`Choose 1–${MODEL_EVALUATION_BATCH_LIMIT} evaluations to queue together.`);
      const pairs = new Set<string>();
      for (const pair of payload.evaluations) {
        if (!pair || typeof pair !== 'object' || Object.keys(pair).sort().join() !== 'modelId,suiteId'
          || !EVALUATION_SUITE_IDS.includes(pair.suiteId)) throw new Error('Choose an exact model and evaluation suite for each entry.');
        id(pair.modelId);
        const key = JSON.stringify([pair.modelId, pair.suiteId]);
        if (pairs.has(key)) throw new Error('Each model and suite pair can appear only once.');
        pairs.add(key);
      }
      break;
    }
    case 'set_job_paused': id(payload.jobId); if (typeof payload.paused !== 'boolean') throw new Error('Pause flag is invalid.'); break;
    case 'cancel_lab_job': case 'cancel_research_job':
      id(payload.jobId);
      if (Object.keys(payload).sort().join() !== 'jobId,kind') throw new Error('Choose one exact job to cancel.');
      break;
    case 'deploy_product': if(payload.idleCU!==undefined && ![1,2].includes(payload.idleCU))throw Error('Choose 1 or 2 idle CU.'); id(payload.modelId); number(payload.priceCents); number(payload.allowance); if (payload.name !== undefined && !validProductName(payload.name)) throw new Error('Choose a product name of 1–48 characters.'); if (payload.workload !== undefined && !isProductWorkloadId(payload.workload)) throw new Error('Choose a listed customer workload.'); break;
    case 'expand_lab':
      if(!validExpansionAction(payload.action,REGIONS)) throw new Error('Invalid regional decision.');
      break;
    case 'set_market_strategy':
      if(payload.productId!==undefined)id(payload.productId);
      if(payload.directive!==undefined&&(!payload.productId||!DIRECTIVES.includes(payload.directive)))throw new Error('Invalid product objective.');
      if(payload.inherit!==undefined&&(!payload.productId||typeof payload.inherit!=='boolean'))throw new Error('Invalid positioning.');
      if (!POSITIONS.includes(payload.position) || !GOALS.includes(payload.goal)) throw new Error('Invalid strategy.');
      break;
    case 'fund_distribution': break;
    case 'schedule_transition':
      id(payload.productId);
      if (payload.to!==null) id(payload.to);
      if (![0,4,8,13].includes(payload.weeks) || (!payload.weeks && payload.to!==null)) throw new Error('Invalid notice period.');
      break;
    case 'set_operating_rules':
      if (payload.rules !== null && !validRuleCommand(payload.rules)) throw new Error('Invalid operating rules.');
      break;
    case 'win_back': id(payload.productId); break;
    case 'set_offer_access':
      id(payload.productId);
      if (payload.trialLimit !== null) number(payload.trialLimit);
      if (payload.starter !== null) {
        if (!payload.starter || !['allowance,weeklyPriceCents', 'allowance,overageCents,weeklyPriceCents'].includes(Object.keys(payload.starter).sort().join())) throw new Error('Starter requires a price and an allowance.');
        number(payload.starter.weeklyPriceCents); number(payload.starter.allowance);
        if (payload.starter.overageCents !== undefined) number(payload.starter.overageCents);
      }
      if (payload.tierPolicy != null) {
        const policy = payload.tierPolicy;
        if (policy.compactModelId !== null) id(policy.compactModelId);
        if (!validTierPolicy(policy)) throw new Error('Choose an eligible model and a valid overload policy.');
      }
      if (payload.autoInvite !== undefined && typeof payload.autoInvite !== 'boolean') throw new Error('Invalid invitation schedule.');
      if (payload.invite !== undefined && payload.invite !== 'starter' && payload.invite !== 'pro') throw new Error('Choose a plan to invite existing customers to.');
      break;
    case 'accept_pilot_follow_on': id(payload.productId); break;
    case 'set_product_terms': id(payload.productId); number(payload.priceCents); number(payload.allowance); break;
    case 'set_product_paused': id(payload.productId); if (typeof payload.paused !== 'boolean') throw new Error('Pause flag is invalid.'); break;
    case 'buy_data': id(payload.catalogId); break;
    case 'curate_data': case 'deduplicate_data': id(payload.packetId); break;
    case 'start_model_research': if (Object.keys(payload).some(key => !['kind', 'focus'].includes(key)) || (payload.focus !== undefined && !['balanced', 'capability', 'efficiency', 'reliability'].includes(payload.focus))) throw new Error('Choose an available research focus. Cost and level are calculated.'); break;
    case 'set_model_research_paused': id(payload.projectId); if (typeof payload.paused !== 'boolean' || Object.keys(payload).sort().join() !== 'kind,paused,projectId') throw new Error('Choose a project and pause state.'); break;
    case 'start_research': if(payload.idleCU!==undefined && payload.idleCU!==1)throw Error('Research can borrow 1 CU.'); id(payload.researchId); break;
    case 'set_research_paused': id(payload.projectId); if (typeof payload.paused !== 'boolean') throw new Error('Pause flag is invalid.'); break;
    case 'order_rack': id(payload.hardwareId); id(payload.location); break;
    case 'install_rack': id(payload.rackId); break;
    case 'set_rack_parked': id(payload.rackId); if (typeof payload.parked !== 'boolean') throw new Error('Parking flag is invalid.'); break;
    case 'set_site_automation':
      id(payload.facilityId);
      if(payload.plan!==null&&!validSitePlan(payload.plan))throw new Error('Choose a rack target and a valid cash reserve.');
      break;
    case 'start_facility':
      if(payload.autoBuild!==undefined&&!validSitePlan(payload.autoBuild))throw new Error('Choose a rack target and a valid cash reserve.');
      if (payload.region !== undefined && !isFacilityRegion(payload.region)) throw new Error('Unknown facility region.');
      if (payload.siteClass !== undefined && payload.siteClass !== 'campus') throw new Error('Choose a standard site or campus.');
      if (payload.includeMaterials !== undefined && typeof payload.includeMaterials !== 'boolean') throw new Error('Choose whether to include materials.');
      break;
    case 'start_facility_retrofit': id(payload.facilityId); if (!['power-feed', 'cooling-loop'].includes(payload.retrofitKind)) throw new Error('Unknown facility extension.'); break;
    case 'set_facility_retrofit_paused': id(payload.retrofitId); if (typeof payload.paused !== 'boolean') throw new Error('Facility extension pause flag is invalid.'); break;
    case 'start_rack_relocation': id(payload.rackId); id(payload.destination); break;
    case 'set_rack_relocation_paused': id(payload.relocationId); if (typeof payload.paused !== 'boolean') throw new Error('Rack relocation pause flag is invalid.'); break;
    case 'fund_facility_stage': id(payload.facilityId); break;
    case 'set_facility_paused': id(payload.facilityId); if (typeof payload.paused !== 'boolean') throw new Error('Pause flag is invalid.'); break;
    case 'start_release_rehearsal': case 'start_prepared_release': id(payload.productId); id(payload.candidateModelId);
      if (payload.kind === 'start_release_rehearsal' && payload.autoAdvance !== undefined && typeof payload.autoAdvance !== 'boolean') throw new Error('Safe rollout choice is invalid.');
      break;
    case 'set_release_rehearsal_paused': id(payload.rehearsalId); if (typeof payload.paused !== 'boolean') throw new Error('Rehearsal pause flag is invalid.'); break;
    case 'set_prepared_release_paused': id(payload.releaseId); if (typeof payload.paused !== 'boolean') throw new Error('Release preparation pause flag is invalid.'); break;
    case 'discard_prepared_release': case 'promote_prepared_release': case 'start_release_rollback': id(payload.releaseId); break;
    case 'upgrade_product': id(payload.productId); id(payload.modelId); break;
    case 'set_consumer_sessions': id(payload.productId); if (!['off', 'brief', 'extended'].includes(payload.profile) || Object.keys(payload).sort().join() !== 'kind,productId,profile') throw new Error('Consumer session policy is invalid.'); break;
    case 'set_product_features': id(payload.productId); if (!payload.features || Object.keys(payload.features).sort().join() !== ['deepReasoning','extendedContext','memory'].sort().join() || Object.values(payload.features).some(v => typeof v !== 'boolean')) throw new Error('Product features are invalid.'); break;
    case 'start_agent_job':
      id(payload.orderId); id(payload.modelId); number(payload.maxSteps); number(payload.maxRetries); number(payload.workBudget);
      if (!['draft','approval','bounded'].includes(payload.mode) || !['basic','independent'].includes(payload.verification)) throw new Error('Agent mode or verification choice is invalid.');
      if (!Array.isArray(payload.tools) || payload.tools.length > AGENT_TOOLS.length || new Set(payload.tools).size !== payload.tools.length || payload.tools.some(tool => !AGENT_TOOLS.some(allowed => allowed.id === tool))) throw new Error('Choose a unique allowlist of supported agent tools.');
      break;
    case 'set_agent_job_paused': id(payload.jobId); if (typeof payload.paused !== 'boolean') throw new Error('Agent pause flag is invalid.'); break;
    case 'review_agent_job': id(payload.jobId); if (!['approve','reject'].includes(payload.decision)) throw new Error('Agent review decision is invalid.'); break;
    case 'recover_agent_job': id(payload.jobId); number(payload.maxSteps); number(payload.workBudget); if (payload.maxSteps < 4 || payload.maxSteps > 24 || payload.workBudget < 10_000_000 || payload.workBudget > 32_000_000_000) throw new Error('Recovery ceilings must be 4–24 steps and 0.01–32 CUw.'); break;
    case 'cancel_agent_job': id(payload.jobId); break;
    case 'install_retrieval': id(payload.productId); id(payload.packetId); break;
    case 'sign_business_contract':
      if (payload.expanded !== undefined && typeof payload.expanded !== 'boolean') throw new Error('Invalid enterprise delivery scope.');
      id(payload.customerId); id(payload.modelId); if (!['private-hosted','customer-hosted'].includes(payload.contractKind)) throw new Error('Business hosting choice is invalid.'); if (payload.packetId !== undefined) id(payload.packetId); break;
    case 'propose_renewal':
      id(payload.contractId);
      if (payload.bid !== null) {
        if (!payload.bid || Object.keys(payload.bid).length !== 4 || ![-5, 0, 5, 10, 15].includes(payload.bid.adjustment)
          || typeof payload.bid.dedicated !== 'boolean' || typeof payload.bid.expanded !== 'boolean') throw new Error('Invalid renewal bid.');
        id(payload.bid.modelId);
      }
      break;
    case 'set_business_renewal': id(payload.contractId); if (typeof payload.renew !== 'boolean') throw new Error('Renewal flag is invalid.'); break;
    case 'create_model_variant': id(payload.modelId); if (!['compression','memory-format'].includes(payload.variant)) throw new Error('Unknown deployment variant.'); break;
    case 'install_product_efficiency':
      id(payload.productId);
      if (!['routing','prefix-cache','evidence-links'].includes(payload.method)) throw new Error('Unknown product efficiency method.');
      if (payload.secondaryModelId !== undefined) id(payload.secondaryModelId);
      if (payload.calibration !== undefined) {
        if (payload.method !== 'routing' || !payload.calibration || typeof payload.calibration !== 'object' || Array.isArray(payload.calibration)
          || Object.keys(payload.calibration).sort().join() !== 'primaryReportId,qualityFloorBps,secondaryReportId') throw new Error('Choose paired workload reports and one quality floor for request routing.');
        id(payload.calibration.primaryReportId); id(payload.calibration.secondaryReportId); number(payload.calibration.qualityFloorBps);
        if (payload.calibration.qualityFloorBps > 10000) throw new Error('The routing quality floor must be between 0% and 100%.');
        if (!payload.secondaryModelId) throw new Error('Calibrated routing needs the exact secondary model.');
      }
      break;
    case 'set_product_efficiency_enabled': id(payload.productId); if (!['routing','prefix-cache','evidence-links'].includes(payload.method) || typeof payload.enabled !== 'boolean') throw new Error('Invalid product efficiency choice.'); break;
    case 'start_system_rollout': if (!['run-supervisor','research-assistant','deduplication','capacity-forecast','adapter-bank','action-receipts','cost-accounting'].includes(payload.method)) throw new Error('Unknown system rollout.'); break;
    case 'configure_research_assistant': id(payload.modelId); number(payload.maxAssistedFte); if (payload.maxAssistedFte > 4_000_000_000 || typeof payload.enabled !== 'boolean') throw new Error('Research assistant scope is invalid.'); break;
    case 'start_chip_design':
      if (typeof payload.name !== 'string' || !payload.name.trim() || payload.name.trim().length > 48 || /[\u0000-\u001f\u007f]/.test(payload.name)) throw new Error('Chip name is invalid.');
      if (!isChipSpecification(payload.spec)) throw new Error('Chip specification is invalid.');
      break;
    case 'start_chip_prototype': id(payload.designId); id(payload.modelId); break;
    case 'set_chip_project_paused': id(payload.designId); if (typeof payload.paused !== 'boolean') throw new Error('Chip pause flag is invalid.'); break;
    case 'retire_chip_design': id(payload.designId); if (Object.keys(payload).sort().join() !== 'designId,kind') throw new Error('Choose one chip design to retire.'); break;
    case 'order_chip_batch':
      id(payload.designId); id(payload.location);
      if (![1,2,4].includes(payload.racks)) throw new Error('Choose one, two or four production racks.');
      if (Object.hasOwn(payload, 'foundry') && !isChipFoundry(payload.foundry)) throw new Error('Unknown foundry route.');
      break;
    case 'accept_hardware_order':
      id(payload.designId);
      // A retired buyer passes the shape check so a save that queued it still loads; the order is then refused.
      if (typeof payload.buyerId !== 'string' || !isKnownOrRetired('buyers', payload.buyerId, Object.keys(HARDWARE_BUYERS)) || !isChipFoundry(payload.foundry)
        || Object.keys(payload).sort().join() !== 'buyerId,designId,foundry,kind') throw new Error('Hardware buyer or foundry is invalid.');
      break;
    case 'sell_rack_to_rival': id(payload.rackId); id(payload.rivalId); break;
    case 'license_research_to_rival': id(payload.projectId); break;
    case 'file_patent':
      id(payload.researchId);
      if (Object.keys(payload).sort().join() !== 'kind,researchId') throw new Error('Choose a completed technology to patent.');
      break;
    case 'license_patent_to_rival':
      id(payload.patentId); id(payload.rivalId);
      if (Object.keys(payload).sort().join() !== 'kind,patentId,rivalId') throw new Error('Choose a patent and rival for this licence.');
      break;
    case 'buy_patent_licence':
      id(payload.patentId);
      if (Object.keys(payload).sort().join() !== 'kind,patentId') throw new Error('Choose a rival patent to license.');
      break;
    case 'install_fast_fabric': id(payload.location); break;
    case 'set_fabric_paused': id(payload.fabricId); if (typeof payload.paused !== 'boolean') throw new Error('Fabric pause flag is invalid.'); break;
    default: unhandledCommand(payload);
  }
}
