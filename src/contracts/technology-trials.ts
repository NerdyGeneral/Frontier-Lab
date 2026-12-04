import type { StudioExperimentCommand, StudioTrial, StudioTrialMethod } from './studio-experiments';

export type TrialMethodId = StudioTrialMethod;
export type StartTechnologyTrial = Extract<StudioExperimentCommand, { kind: 'start_technology_trial' }>;
export type TechnologyTrialCommand = StartTechnologyTrial | Extract<StudioExperimentCommand, { kind: 'set_technology_trial_paused' }>;

/** Era trials store their own admission while keeping the Studio trials' paid meters and evidence. */
export interface TechnologyTrial extends Omit<StudioTrial, 'researchId'> {
  researchId: string;
}
