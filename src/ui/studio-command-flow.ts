import type { CommandPayload } from '../contracts/types';
import type { ModelDesignSpec } from '../contracts/model-design';

export function hasExperimentalTrainingChoice(design: ModelDesignSpec | undefined): boolean {
  return !!design && (design.architecture.backbone === 'neuro-symbolic' || design.architecture.retrievalNative
    || !!design.architecture.transferFromModelId || design.run.overTraining);
}

/** Routine actions show their quote in the editor. Keep an extra decision for
 * committed choices and grouped work that benefits from reviewing its members. */
export function getStudioCommandReviewReason(payload: CommandPayload): string | undefined {
  switch (payload.kind) {
    case 'set_product_paused':return payload.paused?'Pause all service for this offer, including its regional deployments. Fixed bills continue. Close signups to protect current accounts.':undefined;
    case 'expand_lab':
      if(payload.action.op==='bid')return 'Confirm the fee and service promise for the next term.';
      if(payload.action.op==='finish')return 'This records one ending permanently. You can keep playing.';
      if(payload.action.op==='withdraw'||payload.action.op==='spin'||(payload.action.op==='suspend'&&payload.action.paused))return 'Review the service interruption and any continuing costs.';
      return undefined;
    case 'start_training': {
      const curriculum = payload.modelDesign?.curriculum;
      if (hasExperimentalTrainingChoice(payload.modelDesign))
        return 'Once training starts, the experiment choices and extra work are fixed for this run.';
      if (payload.modelDesign?.character.charter) return 'Once training starts, the run keeps the charter, stages, learning schedule and any teacher you chose.';
      if (curriculum && (curriculum.schedule !== 'even' || curriculum.stages.some(stage => stage.kind === 'reinforce' || stage.kind === 'compress')))
        return 'Once training starts, the run keeps its stages, learning schedule and any teacher you chose.';
      return undefined;
    }
    case 'start_technology_trial':
      return 'This uses the selected trial method’s one attempt on this exact version.';
    case 'start_chip_design':
      return payload.spec.precision || payload.spec.experts ? 'Funding fixes the chip’s native precision, routing and compatible workloads for this design.' : undefined;
    case 'set_site_automation':
      return payload.plan ? 'Auto-build can spend cash on this site each week until the target is reached.' : undefined;
    case 'start_facility':
      if (payload.autoBuild) return 'The reservation is paid first. Auto-build can then spend cash each week until the target is reached.';
      return payload.siteClass === 'campus' ? 'This reserves a campus and fixes the region and its construction stages.' : undefined;
    case 'sign_energy_contract':
      return 'This commits your company to the reviewed electricity rate for the full term.';
    case 'build_fab':
      return 'This funds the fabrication line and reserves its space at the selected site.';
    case 'dispatch_freight':
      return 'At departure, the shipment leaves your origin stock and reserves space at the destination. You can use it when it arrives.';
    case 'order_fab_batch':
      return 'This pays for the batch inputs and fixes its yield and delivery destination.';
    case 'cancel_fab_batch':
      return 'Cancelling frees the fabrication queue and gives up the paid materials and work.';
    case 'accept_cloud_tender':
      return 'This commits owned serving capacity to an outside customer and carries penalties for missed delivery.';
    case 'start_robot_program':
      return 'This pays for the full robot program term. The boost requires the selected model to stay in the fab’s automation slot.';
    case 'cancel_robot_program':
      return 'This ends the robot program and its throughput boost. The paid fee is already committed.';
    case 'license_chip_design':
      return 'The rival can order foundry racks using this design during the licence term.';
    case 'start_sandbox_run':
      return 'This uses the exact model’s one attempt at the selected environment and human review level.';
    case 'export_sandbox_dataset':
      return 'This pays for a training dataset from the selected qualified run. Each run supplies one export.';
    case 'file_patent':
      return 'This pays the filing fee and starts the patent’s 156-week term.';
    case 'license_patent_to_rival':
      return 'This records the weekly royalties and gives the rival a progress bonus for eligible research.';
    case 'buy_patent_licence':
      return 'This commits your company to the licence’s weekly royalties for the reviewed term.';
    case 'abandon_studio_experiment':
      return 'Abandoning this bet exposes the weak result and leaves Trial logs for future training.';
    case 'merge_models':
      return 'The merge keeps both inputs and creates a separate version. Some gains can be lost when their weights are combined.';
    case 'edit_model':
      return 'The edit makes a separate version. Removing a quirk can lower nearby skills or leave a different quirk.';
    case 'queue_model_evaluations':
      return 'Review each model and test before scheduling them together.';
    case 'set_models_archived':
      return payload.archived ? 'These versions will leave new-work choices. Existing work and reports keep their exact links.'
        : 'These versions will return to new-work choices.';
    case 'set_model_offline':
      return payload.offline ? 'Pause this exact version across the services and assignments your company runs.'
        : 'Allow this exact version to serve again wherever its assignments are eligible.';
    case 'retire_product':
      return 'This empty offer will be retired permanently. Its invoice history stays available, and the portfolio slot becomes free.';
    case 'sell_rack_to_rival':
      return 'The buyer takes ownership of this rack and can use its compute after installation.';
    case 'specialize_staff':
      return 'This career specialty is permanent for this employee.';
    case 'specialize_team':
      return 'This specialization applies permanently to this team, including future hires.';
    case 'dismiss_staff':
      return 'This employee and their earned experience leave your lab. Two weeks of severance are charged.';
    case 'discard_prepared_release':
      return 'This release preparation cannot resume after it is discarded. Money and work already spent are not refunded.';
    case 'cancel_batch_job':
      return 'This ends the order and settles its final invoice. Unfinished work is credited, and the finite order cannot be accepted again.';
    case 'cancel_agent_job':
      return 'This ends the support job. Work already used remains spent and the same order cannot be restarted.';
    case 'cancel_assurance_contract':
      return 'This ends the contract and its future income. The integration expense is not refunded.';
    default:
      return undefined;
  }
}
