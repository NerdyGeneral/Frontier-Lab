import type { CommandPayload } from '../contracts/types';
import type { ModelDesignSpec } from '../contracts/model-design';

export function hasExperimentalTrainingChoice(design: ModelDesignSpec | undefined): boolean {
  return !!design && (design.architecture.backbone === 'neuro-symbolic' || design.architecture.retrievalNative
    || !!design.architecture.transferFromModelId || design.run.overTraining);
}

/** Routine actions already show an authoritative quote in their editor. Keep
 * an extra decision only where the action permanently removes earned work or
 * fixes a choice that cannot be changed later. Expense alone is not a reason
 * to repeat an already visible quote. */
export function getStudioCommandReviewReason(payload: CommandPayload): string | undefined {
  switch (payload.kind) {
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
