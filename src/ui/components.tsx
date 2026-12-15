'use client';

import { humanizeDesignRequirement } from './model-design-insights';

import { useEffect, useId, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { CUSTOMER_BRIEFS } from '../content/customer-briefs';
import { CONTENT } from '../content/catalog';
import { ERA_TECHNOLOGIES } from '../content/research-eras';
import { EFFICIENCY_RULES, SYSTEM_RULES } from '../content/wave4-research';
import { formatMoney } from '../core/index';
import type { CommandPayload, GameState, PreviewResult, StaffRole } from '../contracts/types';
import { getUiCommandPreview } from './command-preview';
import { useStudioCommandFlow } from './studio-interaction-context';
import { canonicalStringify } from '../core/canonical';
import { getStudioCommandReviewReason } from './studio-command-flow';

export const ROLE_LABELS: Record<StaffRole, string> = {
  research: 'Research', ml: 'ML engineering', data: 'Data',
  infrastructure: 'Infrastructure', commercial: 'Commercial', hardware: 'Hardware',
};

export function Section({ title, children, className = '', id }: { title: string; children: ReactNode; className?: string; id?: string }) {
  return <section id={id} className={'lab-section ' + className} aria-label={title} tabIndex={id ? -1 : undefined}><div className="section-heading"><h2>{title}</h2>{id && <a className="section-top-link" href="#lab" aria-label={'Back to top from ' + title}>Top</a>}</div>{children}</section>;
}

export function Metrics({ children }: { children: ReactNode }) {
  return <dl className="metrics">{children}</dl>;
}

export function Metric({ label, children, className = '' }: { label: string; children: ReactNode; className?: string }) {
  return <div className={'metric ' + className}><dt>{label}</dt><dd>{children}</dd></div>;
}

export function commandLabel(payload: CommandPayload): string {
  switch (payload.kind) {
    case 'certify_model': return 'Certify this model';
    case 'claim_government_grant': return 'Claim government grant';
    case 'bid_tender': return 'Submit tender bid';
    case 'cancel_tender_bid': return 'Withdraw tender bid';
    case 'set_tender_programme_paused': return payload.paused ? 'Pause public programme' : 'Resume public programme';
    case 'join_consortium': return 'Join research consortium';
    case 'set_defender_limit': return 'Change defender compute limit';
    case 'restore_model_integrity': return 'Restore model integrity';
    case 'open_faction_channel': return 'Open faction channel';
    case 'cancel_faction_channel': return 'Close faction channel';
    case 'propose_faction_accord': return 'Negotiate faction accord';
    case 'cancel_faction_accord': return 'End faction accord';
    case 'fund_defense_partnership': return 'Fund defense partnership';
    case 'commission_intelligence_report': return 'Commission intelligence report';
    case 'start_research_experiment': return 'Fund research experiment';
    case 'configure_product_offer': return 'Update product name and workload';
    case 'retire_product': return 'Retire empty product';
    case 'start_development_plan': return 'Start development plan';
    case 'set_development_plan_paused': return payload.paused ? 'Pause development plan' : 'Resume development plan';
    case 'revise_development_plan': return payload.resume === false ? 'Save development limits' : 'Save limits and resume development';
    case 'cancel_development_plan': return 'Stop development plan';
    case 'set_product_strategy': return 'Apply product strategy';
    case 'select_chapter': return 'Choose chapter goal';
    case 'accept_systems_brief': return 'Accept systems commission';
    case 'accept_customer_brief': return 'Accept ' + CUSTOMER_BRIEFS[payload.briefId].title;
    case 'start_facility_specialization': return 'Fund ' + payload.profile + ' site profile';
    case 'set_facility_specialization_paused': return payload.paused ? 'Pause site profile retrofit' : 'Resume site profile retrofit';
    case 'start_chip_successor': return 'Fund upgraded ' + payload.improvement + ' design “' + payload.name + '”';
    case 'start_release_canary': return 'Start ' + (payload.shareBps / 100) + '% paid release canary';
    case 'stop_release_canary': return 'Stop live test and use the current model';
    case 'accept_private_appliance_order': return 'Accept Cedar Records private appliance';
    case 'start_synthetic_generation': return 'Start paid ' + payload.domain + ' synthetic generation';
    case 'start_synthetic_review': return 'Start synthetic review & audit';
    case 'set_synthetic_job_paused': return payload.paused ? 'Pause synthetic job' : 'Resume synthetic job';
    case 'apply_studio_plan': return 'Confirm staff & compute plan';
    case 'set_batch_capacity': return 'Change batch capacity plan';
    case 'set_batch_job_placement': return 'Change batch GPU pool';
    case 'install_batch_scheduler': return 'Install batch scheduler';
    case 'accept_batch_job': return 'Accept batch job';
    case 'set_batch_job_paused': return payload.paused ? 'Pause batch job' : 'Resume batch job';
    case 'cancel_batch_job': return 'End batch job';
    case 'sign_assurance_contract': return 'Sign assured API contract';
    case 'requalify_assurance_contract': return 'Update accepted API qualification';
    case 'cancel_assurance_contract': return 'End assured API contract';
    case 'rename_company': return 'Rename company to “' + payload.name + '”';
    case 'take_emergency_loan': return 'Take the emergency loan';
    case 'allocate_compute': return 'Change compute allocation';
    case 'specialize_staff': return 'Choose career specialty';
    case 'specialize_team': return 'Choose team specialization';
    case 'hire_staff': return 'Hire ' + ROLE_LABELS[payload.role].toLowerCase() + ' staff';
    case 'dismiss_staff': return 'Dismiss employee';
    case 'assign_founder': return 'Change founder assignments';
    case 'set_staff_allocation': return 'Change employee assignment';
    case 'set_cloud_capacity': return 'Change rented compute capacity';
    case 'prepare_data': return 'Prepare training data';
    case 'set_dataset_archived': return payload.archived ? 'Archive dataset' : 'Restore dataset';
    case 'buy_data': return 'Acquire training data';
    case 'curate_data': return 'Curate training data';
    case 'deduplicate_data': return 'Deduplicate training data';
    case 'start_training': return 'Start training run';
    case 'evaluate_model': return 'Evaluate model';
    case 'queue_model_evaluations': return 'Queue ' + payload.evaluations.length + (payload.evaluations.length === 1 ? ' evaluation' : ' evaluations');
    case 'rename_model': return 'Rename model';
    case 'set_model_archived': return payload.archived ? 'Archive model' : 'Restore model';
    case 'set_models_archived': return payload.archived ? 'Archive models' : 'Restore models';
    case 'set_model_offline': return payload.offline ? 'Take model offline' : 'Bring model online';
    case 'set_model_pinned': return payload.pinned ? 'Pin model' : 'Unpin model';
    case 'set_model_housekeeping': return 'Change model housekeeping';
    case 'set_job_paused': return payload.paused ? 'Pause project' : 'Resume project';
    case 'cancel_lab_job': case 'cancel_research_job': return 'Cancel job';
    case 'cancel_research_experiment': return 'Cancel research experiment';
    case 'deploy_product': return payload.productKind === 'developer-api' ? 'Deploy Developer API' : payload.productKind === 'business-docs' ? 'Deploy Business Documents' : 'Deploy Basic Chat';
    case 'set_product_terms': return 'Change product terms';
    case 'expand_lab': return 'Global markets · '+payload.action.op+' · '+payload.action.region.replaceAll('-',' ');
    case 'fund_distribution': return 'Fund distribution';
    case 'set_market_strategy': return payload.productId?'Set product identity':'Set commercial strategy';
    case 'schedule_transition': return payload.weeks ? payload.to ? 'Schedule migration' : 'Schedule retirement' : 'Cancel retirement';
    case 'set_operating_rules': return payload.rules ? 'Update operating rules' : 'Disable operating rules';
    case 'win_back': return 'Invite former customers back';
    case 'set_offer_access': return 'Change trial and Starter limits';
    case 'accept_pilot_follow_on': return 'Accept the Alder & Finch follow-on';
    case 'set_product_paused': return payload.paused ? 'Pause product' : 'Resume product';
    case 'set_consumer_sessions': return 'Change customer chat history';
    case 'set_product_features': return 'Change product features';
    case 'upgrade_product': return 'Deploy replacement model';
    case 'install_runtime_guardrail': return 'Install and audit ' + payload.profile + ' guardrails';
    case 'set_runtime_guardrail_enabled': return payload.enabled ? 'Enable runtime guardrails' : 'Disable runtime guardrails';
    case 'start_feedback_study': return 'Start customer-feedback study';
    case 'cancel_feedback_study': return 'End feedback study early';
    case 'start_feedback_review': return 'Start paid feedback review';
    case 'set_feedback_review_paused': return payload.paused ? 'Pause feedback review' : 'Resume feedback review';
    case 'start_release_rehearsal': return 'Start paid model rehearsal';
    case 'set_release_rehearsal_paused': return payload.paused ? 'Pause model rehearsal' : 'Resume model rehearsal';
    case 'start_prepared_release': return 'Prepare model handover';
    case 'set_prepared_release_paused': return payload.paused ? 'Pause release preparation' : 'Resume release preparation';
    case 'discard_prepared_release': return 'Discard release preparation';
    case 'promote_prepared_release': return 'Schedule prepared handover';
    case 'start_release_rollback': return 'Prepare a switch back to the original model';
    case 'start_model_research': return 'Fund architecture research';
    case 'set_model_research_paused': return payload.paused ? 'Pause architecture research' : 'Resume architecture research';
    case 'start_research': return 'Research ' + (CONTENT.research.find(item => item.id === payload.researchId)?.name.toLowerCase() ?? payload.researchId);
    case 'set_research_paused': return payload.paused ? 'Pause research' : 'Resume research';
    case 'order_rack': return 'Order GPU rack';
    case 'install_rack': return 'Install GPU rack';
    case 'set_rack_parked': return payload.parked ? 'Park GPU rack' : 'Activate GPU rack';
    case 'start_facility': return payload.autoBuild?'Reserve site and start auto-build':'Reserve a data-center site';
    case 'set_site_automation':return payload.plan?'Auto-complete site':'Stop site automation';
    case 'start_facility_retrofit': return payload.retrofitKind === 'power-feed' ? 'Extend site power feed' : 'Expand site cooling loop';
    case 'set_facility_retrofit_paused': return payload.paused ? 'Pause site extension' : 'Resume site extension';
    case 'start_rack_relocation': return 'Relocate GPU rack';
    case 'set_rack_relocation_paused': return payload.paused ? 'Pause rack relocation' : 'Resume rack relocation';
    case 'fund_facility_stage': return 'Fund next construction stage';
    case 'set_facility_paused': return payload.paused ? 'Pause construction' : 'Resume construction';
    case 'start_agent_job': return 'Accept support order';
    case 'set_agent_job_paused': return payload.paused ? 'Pause support job' : 'Resume support job';
    case 'review_agent_job': return payload.decision === 'approve' ? 'Approve proposed support action' : 'Reject proposed support action';
    case 'recover_agent_job': return 'Recover support workflow';
    case 'cancel_agent_job': return 'Cancel support job';
    case 'install_retrieval': return 'Install document retrieval index';
    case 'sign_business_contract': return payload.contractKind === 'customer-hosted' ? 'Sign customer-hosted model license' : 'Sign private-hosted business contract';
    case 'propose_renewal': return payload.bid ? 'Offer new renewal terms' : 'Withdraw renewal offer';
    case 'set_business_renewal': return payload.renew ? 'Enable business contract renewal' : 'End business contract at term';
    case 'create_model_variant': return payload.variant === 'compression' ? 'Apply model compression' : 'Apply compact memory format';
    case 'install_product_efficiency': return 'Install ' + EFFICIENCY_RULES[payload.method].name.toLowerCase();
    case 'set_product_efficiency_enabled': return (payload.enabled ? 'Enable ' : 'Disable ') + EFFICIENCY_RULES[payload.method].name.toLowerCase();
    case 'start_system_rollout': return 'Install ' + SYSTEM_RULES[payload.method].name.toLowerCase();
    case 'configure_research_assistant': return payload.enabled ? 'Configure research assistance' : 'Disable research assistance';
    case 'assign_model_slot': return 'Assign model to slot';
    case 'clear_model_slot': return 'Clear model slot';
    case 'set_slot_paused': return payload.paused ? 'Pause model slot' : 'Resume model slot';
    case 'configure_model_slot': return 'Configure model slot';
    case 'set_slot_automation': return payload.enabled ? 'Enable slot automation' : 'Disable slot automation';
    case 'respond_to_incident': return payload.response === 'investigate' ? 'Investigate incident' : 'Compensate customers';
    case 'package_operational_logs': return 'Package operational logs';
    case 'take_term_loan': return 'Take a term loan';
    case 'repay_term_loan': return 'Repay the term loan';
    case 'repay_emergency_loan': return 'Repay the emergency loan';
    case 'raise_equity_round': return 'Raise an equity round';
    case 'pay_dividend': return 'Pay a dividend';
    case 'buy_back_equity': return 'Buy back equity';
    case 'start_chip_design': return 'Start chip design “' + payload.name + '”';
    case 'start_chip_prototype': return 'Build and validate chip prototype';
    case 'set_chip_project_paused': return payload.paused ? 'Pause chip project' : 'Resume chip project';
    case 'retire_chip_design': return 'Retire chip design';
    case 'order_chip_batch': return 'Order custom chip production';
    case 'accept_hardware_order': return 'Accept accelerator order';
    case 'sell_rack_to_rival': return 'Offer rack to rival';
    case 'license_research_to_rival': return 'License discovery';
    case 'file_patent': return 'File patent';
    case 'license_patent_to_rival': return 'License patent to a rival';
    case 'buy_patent_licence': return 'Buy a patent licence';
    case 'install_fast_fabric': return 'Install fast fabric';
    case 'set_fabric_paused': return payload.paused ? 'Pause fabric installation' : 'Resume fabric installation';
    case 'start_technology_trial': return 'Start technology trial';
    case 'set_technology_trial_paused': return payload.paused ? 'Pause technology trial' : 'Resume technology trial';
    case 'abandon_studio_experiment': return 'Abandon research bet';
    case 'merge_models': return 'Merge model versions';
    case 'edit_model': return 'Edit model quirk';
    case 'build_fab': return 'Reserve fabrication plant';
    case 'buy_materials': return 'Buy materials';
    case 'dispatch_freight': return 'Dispatch freight';
    case 'set_fab_paused': return payload.paused ? 'Pause fab construction' : 'Resume fab construction';
    case 'order_fab_batch': return 'Order in-house chip batch';
    case 'cancel_fab_batch': return 'Cancel fab batch';
    case 'sign_energy_contract': return 'Sign fixed electricity contract';
    case 'start_overhaul': return 'Start overhaul';
    case 'start_overhaul_batch': return 'Schedule selected overhauls';
    case 'set_overhaul_threshold': return 'Set preventive maintenance threshold';
    case 'accept_cloud_tender': return 'Accept cloud capacity tender';
    case 'set_cloud_spot_offer': return payload.usePlanner ? 'Hand spot pricing back to planner' : 'Set cloud spot offer';
    case 'start_robot_program': return 'Start supervised robot program';
    case 'cancel_robot_program': return 'End supervised robot program';
    case 'license_chip_design': return 'License chip design';
    case 'start_sandbox_run': return 'Run model sandbox';
    case 'set_sandbox_run_paused': return payload.paused ? 'Pause sandbox run' : 'Resume sandbox run';
    case 'export_sandbox_dataset': return 'Export sandbox dataset';
  }
}

/** This only groups pending UI actions; admission remains in the engine. */
function actionKey(payload: CommandPayload): string {
  switch (payload.kind) {
    case 'certify_model': case 'claim_government_grant': return [payload.kind, payload.jurisdictionId, payload.modelId].join(':');
    case 'bid_tender': case 'cancel_tender_bid': case 'set_tender_programme_paused': return [payload.kind, payload.tenderId].join(':');
    case 'join_consortium': return [payload.kind, payload.consortiumId].join(':');
    case 'restore_model_integrity': return [payload.kind, payload.modelId].join(':');
    case 'open_faction_channel': case 'cancel_faction_channel': case 'propose_faction_accord': case 'cancel_faction_accord': return [payload.kind, payload.factionId].join(':');
    case 'fund_defense_partnership': return [payload.kind, payload.partnerCompanyId].join(':');
    case 'commission_intelligence_report': return [payload.kind, payload.targetCompanyId, payload.topic, payload.tenderId].join(':');
    case 'assign_model_slot': case 'clear_model_slot': case 'set_slot_paused': case 'configure_model_slot': return [payload.kind, payload.slotId, payload.scopeId].filter(Boolean).join(':');
    case 'set_slot_automation': return [payload.kind, payload.slotId, payload.scopeId, payload.automationId].filter(Boolean).join(':');
    case 'build_fab': return [payload.kind, payload.siteId, payload.type, payload.name].join(':');
    case 'buy_materials': return [payload.kind, payload.region, payload.commodity, payload.quantity].join(':');
    case 'dispatch_freight': return [payload.kind, payload.from, payload.to, payload.commodity, payload.quantity].join(':');
    case 'set_fab_paused': case 'start_robot_program': return [payload.kind, payload.fabId].join(':');
    case 'order_fab_batch': return [payload.kind, payload.fabId, payload.designId, payload.location].join(':');
    case 'cancel_fab_batch': return [payload.kind, payload.batchId].join(':');
    case 'start_overhaul': return [payload.kind, payload.assetKey].join(':');
    case 'start_overhaul_batch': return payload.kind + JSON.stringify([...payload.assetKeys].sort());
    case 'accept_cloud_tender': return [payload.kind, payload.tenderId].join(':');
    case 'cancel_robot_program': return [payload.kind, payload.programId].join(':');
    case 'license_chip_design': return [payload.kind, payload.designId, payload.rivalId].join(':');
    case 'start_sandbox_run': return [payload.kind, payload.modelId, payload.environmentId, payload.reviewLevel].join(':');
    case 'set_sandbox_run_paused': case 'export_sandbox_dataset': return [payload.kind, payload.runId].join(':');
    case 'respond_to_incident': return payload.kind + ':' + payload.incidentId;
    case 'package_operational_logs': return payload.kind + ':' + payload.source;
    case 'raise_equity_round': return payload.kind + ':' + payload.roundId;
    case 'start_technology_trial': return [payload.kind, payload.researchId, payload.modelId, payload.method].join(':');
    case 'set_technology_trial_paused': return [payload.kind, payload.trialId].join(':');
    case 'abandon_studio_experiment': return [payload.kind, payload.researchId].join(':');
    case 'merge_models': return [payload.kind, ...[payload.modelIdA, payload.modelIdB].sort()].join(':');
    case 'edit_model': return [payload.kind, payload.modelId, payload.quirkId].join(':');
    case 'start_development_plan': return payload.kind + ':' + (payload.leadStaffId ?? 'founder');
    case 'set_development_plan_paused':
    case 'revise_development_plan':
    case 'cancel_development_plan': return payload.kind + ':' + payload.planId;
    case 'accept_customer_brief': return payload.kind + ':' + payload.briefId;
    case 'accept_systems_brief': return payload.kind + ':' + payload.offerId;
    case 'start_facility_specialization': return payload.kind + ':' + payload.facilityId;
    case 'set_facility_specialization_paused': return payload.kind + ':' + payload.specializationId;
    case 'start_chip_successor': return payload.kind + ':' + payload.parentDesignId;
    case 'start_release_canary': return payload.kind + ':' + payload.releaseId;
    case 'stop_release_canary': return payload.kind + ':' + payload.canaryId;
    case 'accept_private_appliance_order': return payload.kind + ':' + payload.buyerId;
    case 'start_synthetic_generation': return [payload.kind, payload.teacherModelId, payload.sourcePacketId, payload.domain].join(':');
    case 'start_synthetic_review': case 'set_synthetic_job_paused': return payload.kind + ':' + payload.jobId;
    case 'set_batch_capacity': case 'install_batch_scheduler': return payload.kind;
    case 'accept_batch_job': return [payload.kind, payload.productId, payload.orderId, payload.modelId, payload.weeklyWorkCapCUw].join(':');
    case 'set_batch_job_placement': case 'set_batch_job_paused': case 'cancel_batch_job': return payload.kind + ':' + payload.jobId;
    case 'sign_assurance_contract': return payload.kind + ':' + payload.buyerId;
    case 'requalify_assurance_contract': case 'cancel_assurance_contract': return payload.kind + ':' + payload.contractId;
    case 'hire_staff': return payload.kind + ':' + payload.role;
    case 'specialize_staff': return payload.kind + ':' + payload.staffId + ':' + payload.specialty;
    case 'specialize_team': return payload.kind + ':' + payload.role + ':' + payload.path;
    case 'dismiss_staff':
    case 'set_staff_allocation': return payload.kind + ':' + payload.staffId;
    case 'prepare_data':
    case 'curate_data': case 'deduplicate_data': case 'set_dataset_archived': return payload.kind + ':' + payload.packetId;
    case 'buy_data': return payload.kind + ':' + payload.catalogId;
    case 'start_training': return payload.kind + ':' + payload.baseModelId + ':' + payload.packetId + ':' + (payload.recipeId ?? 'compact-conversation-adaptation');
    case 'evaluate_model': return payload.kind + ':' + payload.modelId + ':' + (payload.suiteId ?? 'basic-conversation-1');
    case 'queue_model_evaluations':
      return payload.kind + ':' + JSON.stringify(payload.evaluations.map(({ modelId, suiteId }) => JSON.stringify([modelId, suiteId])).sort());
    case 'rename_model': case 'set_model_archived': case 'set_model_offline': case 'set_model_pinned': return payload.kind + ':' + payload.modelId;
    case 'set_model_housekeeping': return payload.kind;
    case 'set_models_archived': return payload.kind + ':' + JSON.stringify([payload.archived, [...payload.modelIds].sort()]);
    case 'set_job_paused': return payload.kind + ':' + payload.jobId;
    case 'cancel_lab_job': case 'cancel_research_job': return payload.kind + ':' + payload.jobId;
    case 'cancel_research_experiment': return payload.kind + ':' + payload.experimentId;
    case 'start_research': return payload.kind + ':' + payload.researchId;
    case 'set_research_paused': return payload.kind + ':' + payload.projectId;
    case 'order_rack': return payload.kind + ':' + payload.hardwareId + ':' + payload.location;
    case 'install_rack':
    case 'set_rack_parked': return payload.kind + ':' + payload.rackId;
    case 'set_site_automation':
    case 'fund_facility_stage':
    case 'set_facility_paused': return payload.kind + ':' + payload.facilityId;
    case 'start_facility_retrofit': return payload.kind + ':' + payload.facilityId + ':' + payload.retrofitKind;
    case 'set_facility_retrofit_paused': return payload.kind + ':' + payload.retrofitId;
    case 'start_rack_relocation': return payload.kind + ':' + payload.rackId;
    case 'set_rack_relocation_paused': return payload.kind + ':' + payload.relocationId;
    case 'deploy_product': return payload.kind + ':' + (payload.productKind ?? 'basic-chat');
    case 'install_runtime_guardrail': case 'set_runtime_guardrail_enabled':
    case 'start_feedback_study': return payload.kind + ':' + payload.productId;
    case 'cancel_feedback_study': case 'start_feedback_review': return payload.kind + ':' + payload.studyId;
    case 'set_feedback_review_paused': return payload.kind + ':' + payload.reviewId;
    case 'start_release_rehearsal': case 'start_prepared_release': return payload.kind + ':' + payload.productId;
    case 'set_model_research_paused': return payload.kind + ':' + payload.projectId;
    case 'set_release_rehearsal_paused': return payload.kind + ':' + payload.rehearsalId;
    case 'set_prepared_release_paused': case 'discard_prepared_release': case 'promote_prepared_release': case 'start_release_rollback': return payload.kind + ':' + payload.releaseId;
    case 'expand_lab': return payload.kind+':'+payload.action.region;
    case 'set_market_strategy':return payload.kind+':'+(payload.productId??'company');
    case 'set_product_strategy':
    case 'accept_pilot_follow_on':
    case 'fund_distribution':
    case 'set_operating_rules': return payload.kind;
    case 'schedule_transition':
    case 'win_back':
    case 'set_offer_access':
    case 'set_product_terms':
    case 'set_consumer_sessions':
    case 'set_product_features':
    case 'upgrade_product':
    case 'set_product_paused': return payload.kind + ':' + payload.productId;
    case 'start_agent_job': return payload.kind + ':' + payload.orderId;
    case 'set_agent_job_paused':
    case 'review_agent_job':
    case 'recover_agent_job':
    case 'cancel_agent_job': return payload.kind + ':' + payload.jobId;
    case 'install_retrieval': return payload.kind + ':' + payload.productId;
    case 'sign_business_contract': return payload.kind + ':' + payload.customerId;
    case 'propose_renewal': case 'set_business_renewal': return payload.kind + ':' + payload.contractId;
    case 'create_model_variant': return payload.kind + ':' + payload.modelId + ':' + payload.variant;
    case 'install_product_efficiency':
    case 'set_product_efficiency_enabled': return payload.kind + ':' + payload.productId + ':' + payload.method;
    case 'start_system_rollout': return payload.kind + ':' + payload.method;
    case 'start_chip_design': return payload.kind + ':' + payload.spec.architecture + ':' + payload.spec.target + ':' + payload.spec.memory;
    case 'start_chip_prototype':
    case 'set_chip_project_paused': return payload.kind + ':' + payload.designId;
    case 'retire_chip_design': return payload.kind + ':' + payload.designId;
    case 'order_chip_batch': return payload.kind + ':' + payload.designId + ':' + payload.location + ':' + (payload.foundry ?? 'standard');
    case 'accept_hardware_order': return payload.kind + ':' + payload.buyerId;
    case 'sell_rack_to_rival': return payload.kind + ':' + payload.rackId;
    case 'license_research_to_rival': return payload.kind + ':' + payload.projectId;
    case 'file_patent': return payload.kind + ':' + payload.researchId;
    case 'license_patent_to_rival': return [payload.kind, payload.patentId, payload.rivalId].join(':');
    case 'buy_patent_licence': return payload.kind + ':' + payload.patentId;
    case 'install_fast_fabric': return payload.kind + ':' + payload.location;
    case 'set_fabric_paused': return payload.kind + ':' + payload.fabricId;
    default: return payload.kind;
  }
}

export function isQueued(game: GameState, payload: CommandPayload): boolean {
  return game.queuedCommands.some(command => command.companyId === game.playerCompanyId && actionKey(command.payload) === actionKey(payload));
}

export function Quote({ preview, queuedWeek, emptyReason, id }: { preview: PreviewResult | null; queuedWeek?: number; emptyReason?: string; id?: string }) {
  if (queuedWeek !== undefined) return <p id={id} className="action-explanation">Queued for Week {queuedWeek}. Resume the game or advance one week to apply.</p>;
  if (!preview) return <p id={id} className="action-explanation blocked-explanation">{emptyReason ?? 'Fill in the options to see the cost.'}</p>;
  return <div id={id} className="action-quote">
    {(preview.upfrontCostCents > 0 || preview.weeklyCostDeltaCents !== 0) && <p className="quote-costs">
      {preview.upfrontCostCents > 0 && <span>{formatMoney(preview.upfrontCostCents)} {preview.payoffAfterBills ? 'after bills' : 'upfront'}</span>}
      {preview.weeklyCostDeltaCents !== 0 && <span>{preview.weeklyCostDeltaCents > 0 ? '+' : ''}{formatMoney(preview.weeklyCostDeltaCents)} / week{preview.payoffAfterBills ? ' if paid off' : ''}</span>}
    </p>}
    {preview.upfrontCostCents > 0 && !preview.payoffAfterBills && <p className="quote-remaining">Cash after planned actions: {formatMoney(preview.cashAfterCommitmentsCents)}</p>}
    <p className={'action-explanation ' + (!preview.accepted ? 'blocked-explanation' : '')}>{preview.reason?.message ?? preview.summary}</p>
    {preview.leavesBillsUnpaid && <p className="action-explanation quote-shortfall">Careful: with this, your cash would not cover next week’s known bills. Unpaid bills start a cash crisis.</p>}
  </div>;
}

export function actionCostLabel(preview: Pick<PreviewResult, 'upfrontCostCents' | 'weeklyCostDeltaCents'> | null): string {
  if (!preview) return '';
  return [preview.upfrontCostCents > 0 ? formatMoney(preview.upfrontCostCents) : '',
    preview.weeklyCostDeltaCents !== 0 ? `${preview.weeklyCostDeltaCents > 0 ? '+' : ''}${formatMoney(preview.weeklyCostDeltaCents)} / week` : '']
    .filter(Boolean).join(' · ');
}

type ActionOutcome =
  | { status: 'accepted'; commandId: string; effectiveWeek: number; label: string }
  | { status: 'rejected'; reason: string };

/** Engine reasons cite discoveries by id; players see their names only. */
export function nameResearchIds(message: string): string {
  const named = message.replace(/ \(([A-Z]\d+[A-Z]?)\)/g, (match, id: string) => CONTENT.research.some(item => item.id === id) ? '' : match)
    .replace(/\b[a-z]+\d\b/g, id => ERA_TECHNOLOGIES.find(item => item.id === id)?.name ?? id);
  return humanizeDesignRequirement(named);
}

/** A panel's primary action. In Studio it acts in place: a command that earns
 * a confirmation expands one directly beneath the button, and the outcome
 * stays beside the button while the form remains usable for the next action. */
export function ActionControl({ game, payload, label, canAct, onQueue, review, emptyReason, extraDisabled = false, compact = false, taskAction }: {
  game: GameState; payload: CommandPayload | null; label: string; canAct: boolean;
  review?: import('../contracts/offer-results').OfferExpectation;
  onQueue: (payload: CommandPayload, review?: import('../contracts/offer-results').OfferExpectation) => void; emptyReason?: string; extraDisabled?: boolean; compact?: boolean;
  /** Names the job this control performs (for example "hire-staff"). */
  taskAction?: string;
}) {
  const quoteId = useId();
  const flow = useStudioCommandFlow();
  const buttonRef = useRef<HTMLButtonElement>(null);
  const confirmRef = useRef<HTMLDivElement>(null);
  const statusRef = useRef<HTMLDivElement>(null);
  const [confirming, setConfirming] = useState<{ payload: CommandPayload; signature: string; state: GameState } | null>(null);
  const [outcome, setOutcome] = useState<ActionOutcome | null>(null);
  const [pending, setPending] = useState(false);
  const rawQuote = payload ? getUiCommandPreview(game, payload, CONTENT) : null;
  const quote = rawQuote?.reason ? { ...rawQuote, reason: { ...rawQuote.reason, message: nameResearchIds(rawQuote.reason.message) } } : rawQuote;
  const queued = payload ? isQueued(game, payload) : false;
  const reviewReason = flow && payload ? getStudioCommandReviewReason(payload) : undefined;
  const actionLabel = payload && /^(review|confirm)\b/i.test(label) ? commandLabel(payload) : label;
  const buttonLabel = queued ? 'Scheduled for Week ' + (game.week + 1) : actionLabel;
  const cost = queued ? '' : actionCostLabel(quote);
  // Editing the form retires an open confirmation; it never confirms other choices.
  const confirmation = confirming && payload && confirming.signature === canonicalStringify(payload) ? confirming : null;
  const confirmationOpen = !!confirmation;
  const staleConfirmation = !!confirmation && confirmation.state !== game;
  const scheduled = outcome?.status === 'accepted' && game.queuedCommands.some(command => command.id === outcome.commandId) ? outcome : null;
  const rejection = outcome?.status === 'rejected' ? outcome : null;

  useEffect(() => { if (confirmationOpen) confirmRef.current?.focus({ preventScroll: true }); }, [confirmationOpen]);

  async function schedule(next: CommandPayload, quotedState: GameState) {
    if (!flow) { onQueue(next, review); return; }
    setPending(true); setOutcome(null);
    try {
      const acknowledgement = await flow.submit(next, quotedState, review);
      if (acknowledgement.status === 'accepted') {
        setConfirming(null);
        setOutcome({ status: 'accepted', commandId: acknowledgement.commandId, effectiveWeek: acknowledgement.effectiveWeek, label: commandLabel(next) });
        if (typeof requestAnimationFrame === 'function') requestAnimationFrame(() => statusRef.current?.focus({ preventScroll: true }));
      } else if (acknowledgement.status === 'rejected') setOutcome({ status: 'rejected', reason: acknowledgement.reason || 'This action was not scheduled.' });
    } finally { setPending(false); }
  }

  function press() {
    if (!payload) return;
    if (!flow) { onQueue(payload, review); return; }
    setOutcome(null);
    if (reviewReason) {
      flow.pause();
      setConfirming({ payload: structuredClone(payload), signature: canonicalStringify(payload), state: game });
    } else void schedule(payload, game);
  }

  function cancel() {
    setConfirming(null); setOutcome(null);
    buttonRef.current?.focus({ preventScroll: true });
  }

  return <div className={'action-control ' + (compact ? 'compact-action' : '')}>
    <button ref={buttonRef} type="button" aria-describedby={quoteId} data-studio-review={payload?.kind ?? 'incomplete'} data-studio-action-flow={reviewReason ? 'confirm' : 'direct'} data-studio-primary-for={taskAction}
      aria-expanded={reviewReason ? confirmationOpen : undefined}
      data-studio-blocked-reason={queued ? 'Already scheduled for Week ' + (game.week + 1) + '.' : !canAct ? 'Wait until this lab is ready to make choices.' : !payload ? emptyReason ?? 'Complete the options above.' : extraDisabled ? 'Complete the requirements above.' : !quote?.accepted ? quote?.reason?.message ?? 'Check the requirements above.' : undefined}
      onClick={press} disabled={!canAct || !quote?.accepted || queued || extraDisabled || pending}>{pending && !confirmation ? 'Scheduling…' : buttonLabel}{!pending && cost && <span className="action-label-cost"> · {cost}</span>}</button>
    {confirmation && flow && <div ref={confirmRef} className="studio-inline-confirm" role="group" aria-label={'Confirm: ' + actionLabel} tabIndex={-1}
      onKeyDown={event => { if (event.key === 'Escape' && !pending) { event.preventDefault(); event.stopPropagation(); cancel(); } }}>
      {flow.renderReview({ game, payload: confirmation.payload, stale: staleConfirmation, busy: pending,
        onRefresh: () => setConfirming({ ...confirmation, state: game }) })}
      <div className="studio-inline-actions">
        <button type="button" className="studio-inline-primary" onClick={() => void schedule(confirmation.payload, confirmation.state)}
          disabled={!canAct || pending || staleConfirmation || !quote?.accepted}>{pending ? 'Scheduling…' : 'Confirm'}{!pending && cost && <span className="action-label-cost"> · {cost}</span>}</button>
        <button type="button" onClick={cancel} disabled={pending}>Cancel</button>
      </div>
      {rejection && <p className="error-message studio-inline-error" role="alert">{rejection.reason}</p>}
    </div>}
    {!confirmation && <Quote id={quoteId} preview={quote} queuedWeek={queued && !scheduled ? game.week + 1 : undefined} emptyReason={emptyReason} />}
    {flow && <div ref={statusRef} className="studio-inline-status" role="status" aria-live="polite" tabIndex={scheduled ? -1 : undefined} hidden={!scheduled}>
      {scheduled && <><p><strong>Scheduled for Week {scheduled.effectiveWeek}</strong> · {scheduled.label}</p>
        <div className="studio-inline-actions">
          <button type="button" onClick={flow.viewQueue}>View work queue</button>
          {flow.withdraw && <button type="button" onClick={() => { flow.withdraw?.(scheduled.commandId); setOutcome(null); }} disabled={!canAct}>Withdraw</button>}
        </div></>}
    </div>}
    {rejection && !confirmation && <p className="error-message studio-inline-error" role="alert">{rejection.reason}</p>}
  </div>;
}

/** Convert user-entered decimals to stored integer units, without float multiplication. */
export function parseFixed(value: string, decimals: number): number | null {
  const trimmed = value.trim();
  if (!/^\d+(?:\.\d*)?$/.test(trimmed)) return null;
  const [whole, fraction = ''] = trimmed.split('.');
  if (fraction.length > decimals) return null;
  const result = Number(whole) * (10 ** decimals) + Number(fraction.padEnd(decimals, '0'));
  return Number.isSafeInteger(result) ? result : null;
}

export function parseWhole(value: string): number | null {
  if (!/^\d+$/.test(value.trim())) return null;
  const result = Number(value);
  return Number.isSafeInteger(result) ? result : null;
}
