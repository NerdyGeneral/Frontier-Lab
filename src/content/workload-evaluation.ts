import type { CapabilityDomain } from '../contracts/wave2-lab';
import type { WorkloadDifficulty, WorkloadSliceId } from '../contracts/workload-evaluation';

const U = 1_000_000_000;
export const WORKLOAD_EVALUATION_RULES = {
  protocol: 1 as const,
  suiteId: 'workload-slices-1' as const,
  researchId: 'R1B',
  casesPerSlice: 40,
  minimumCasesPerSlice: 40,
  safetyReserveCases: 2,
} as const;

export interface WorkloadSliceDefinition {
  id: WorkloadSliceId;
  name: string;
  domain: CapabilityDomain;
  supportDomain: CapabilityDomain;
  difficulty: WorkloadDifficulty;
  difficultyBps: number;
  domainWeightBps: number;
  inputTokens: number;
  outputTokens: number;
  internalTokens: number;
}

const domains: readonly { domain: CapabilityDomain; name: string; supportDomain: CapabilityDomain }[] = [
  { domain: 'conversation', name: 'Conversation', supportDomain: 'tools' },
  { domain: 'documents', name: 'Documents', supportDomain: 'conversation' },
  { domain: 'coding', name: 'Coding', supportDomain: 'tools' },
  { domain: 'tools', name: 'Tools', supportDomain: 'coding' },
];

/** Protocol 1 measures plain, single-request text work. Features and long-lived
 * sessions must not be extrapolated from these cases by a calibrated router. */
export const WORKLOAD_SLICES: readonly WorkloadSliceDefinition[] = domains.flatMap(({ domain, name, supportDomain }) => [
  { id: `${domain}-routine` as WorkloadSliceId, name: name + ' · routine', domain, supportDomain, difficulty: 'routine' as const,
    difficultyBps: 1500, domainWeightBps: 8000, inputTokens: 500, outputTokens: 100, internalTokens: 0 },
  { id: `${domain}-demanding` as WorkloadSliceId, name: name + ' · demanding', domain, supportDomain, difficulty: 'demanding' as const,
    difficultyBps: 4500, domainWeightBps: 6000, inputTokens: 1000, outputTokens: 200, internalTokens: 100 },
]);

export const WORKLOAD_EVALUATION_SUITE = {
  id: WORKLOAD_EVALUATION_RULES.suiteId,
  name: 'Workload slices',
  cases: WORKLOAD_SLICES.length * WORKLOAD_EVALUATION_RULES.casesPerSlice,
  workCUw: 8 * U,
  researchStaff: 2 * U,
  requiredResearch: WORKLOAD_EVALUATION_RULES.researchId,
  description: 'Compare 40 fixed cases in each of eight routine and demanding text slices. A paid capability report for this exact model is required. The routing score reserves two useful cases (5 percentage points); it is not a confidence interval. Testing does not train weights or replace release evidence, and the same model cannot reroll this fixed test.',
} as const;
