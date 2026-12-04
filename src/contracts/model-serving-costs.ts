export const MODEL_SERVING_WORK_KINDS = [
  'product', 'canary', 'private-service', 'assured-api', 'batch', 'agent', 'fleet-slot', 'brief', 'teacher',
] as const;

export type ModelServingWorkKind = typeof MODEL_SERVING_WORK_KINDS[number];

/** Exact models named by a request at the start of the week. A shared request has one grant. */
export interface ModelServingBinding {
  kind: ModelServingWorkKind;
  sourceId: string;
  label: string;
  modelIds: string[];
}

export interface ModelServingAmounts {
  physicalCUw: number;
  cloudCents: number;
  ownedWorkCents: number;
  electricityCents: number;
  totalCents: number;
}

export interface ModelServingCostLine extends ModelServingBinding, ModelServingAmounts {}

export interface ModelServingCost extends ModelServingAmounts {
  week: number;
  modelId: string;
  workloads: ModelServingCostLine[];
  sharedWorkloads: ModelServingCostLine[];
}

export interface ModelServingCostRecord {
  companyId: string;
  week: number;
  lines: ModelServingCostLine[];
}
