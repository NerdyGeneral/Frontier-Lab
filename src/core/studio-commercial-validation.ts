import type { GameState } from '../contracts/types';
import { studioExperimentStatus } from '../modules/experimental-models';

/** Check the submission boundary on retained contracts and deployments, even if
 * a trial for that design has been accepted in the meantime. */
export function assertStudioCommercialAssignments(state: GameState): void {
  const { products, agents, models } = state.slices;
  function prove(modelId: string | undefined, week: number) {
    if (!modelId) return;
    const model = models.versions[modelId];
    if (model?.modelDesign?.studio.experimental?.some(use => studioExperimentStatus(state, model.companyId, use.researchId, week) !== 'proven'))
      throw new Error('A model with an unproven experimental design was assigned to customers.');
  }
  for (const deployment of Object.values(products.deployments)) prove(deployment.modelId, deployment.startedWeek);
  for (const route of Object.values(products.efficiencyInstalls ?? {})) {
    if (route.kind === 'routing') prove(route.secondaryModelId, route.startedWeek);
  }
  for (const agreement of Object.values(products.commercialContracts)) prove(agreement.modelId, agreement.signedWeek);
  for (const agreement of Object.values(products.assuranceContracts ?? {})) {
    for (const { binding, acceptedWeek } of agreement.qualifications) {
      prove(binding.primary.modelId, acceptedWeek);
      prove(binding.secondary?.modelId, acceptedWeek);
    }
  }
  for (const order of Object.values(products.privateApplianceOrders ?? {})) if (order) prove(order.modelId, order.orderedWeek);
  for (const job of Object.values(products.batchJobs ?? {})) prove(job.model.modelId, job.acceptedWeek);
  for (const job of Object.values(agents.jobs)) prove(job.model.id, job.acceptedWeek);
  for (const canary of Object.values(products.canaryReleases ?? {})) prove(canary.candidateModelId, canary.startedWeek);
}
