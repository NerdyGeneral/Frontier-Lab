/**
 * Sandbox qualification environments. Release 1.3 ships 'factory' (needed by robots and
 * by the 1.5 robotics building); release 1.5 appends 'extraction', 'logistics',
 * 'planetary' and 'orbital' (see release-1.5/content/sandbox-environments-1-5.ts).
 *
 * Source: Standalone ENVIRONMENTS (engine.js L644-L651: factory difficulty 62, control
 * 68, cases 40, units 900), sandboxQuote and sandboxResult (L658-L679: score
 * .55*taskQuality + .25*metric + .20*plan; 20% of cases are risk cases, blocked when
 * control >= target, otherwise violations; qualified = useful >= 70% and no violations
 * and control >= target), datasetQuote (L681-L686). Changes for the Original:
 *  - The agent layer is dropped: the run is on an exact evaluated model version plus a
 *    review level. Task skill weights use the Original's seven design domains
 *    (src/contracts/model-design.ts:6) and reliabilityBps.
 *  - Randomness is ctx.random.draw keyed by the model fingerprint, environment and
 *    review level, so rerunning the same model cannot reroll the outcome.
 */
import type { DesignDomain } from '../../contracts/model-design';
const U = 1_000_000_000;

export type SandboxEnvironmentId = 'factory';
export interface SandboxEnvironmentDefinition {
  id: string; name: string; requiredResearch: string;
  /** Weights over design domains, summing to 100. Their weighted mean is taskQuality. */
  taskWeights: Partial<Record<DesignDomain, number>>;
  /** The single domain whose score is the environment's metric (Standalone 'metric'). */
  metric: DesignDomain;
  difficultyBps: number; controlTargetBps: number; cases: number;
  /** Reviewed-data export: units at 100% passed cases (Standalone 'units'), coverage per domain in bps. */
  exportUnits: number; exportCoverageBps: Partial<Record<DesignDomain, number>>;
  feeBaseCents: number; feePerCaseCents: number;
  mlPointsPerReviewLevel: number;
}

export const SANDBOX_ENVIRONMENTS: readonly SandboxEnvironmentDefinition[] = [
  { id: 'factory', name: 'Robotic fabrication twin', requiredResearch: 'IND7',
    taskWeights: { tools: 40, coding: 20, reasoning: 25, multimodal: 15 }, metric: 'tools',
    difficultyBps: 6_200, controlTargetBps: 6_800, cases: 40,
    exportUnits: 900, exportCoverageBps: { tools: 9_500, coding: 6_500, reasoning: 8_500, multimodal: 8_000, documents: 2_000 },
    feeBaseCents: 40_000, feePerCaseCents: 2_500, mlPointsPerReviewLevel: U },
];

export const SANDBOX_RULES = {
  reviewLevels: [1, 2, 4] as const,
  /** control = reliabilityBps - 2 * confidentErrorBps + reviewLevel * 300, clamped 0..9900. */
  confidentErrorWeight: 2,
  controlPerReviewLevelBps: 300,
  /** score = (5500 * taskQuality + 2500 * metric + 2000 * planning) / 10000. */
  taskQualityWeightBps: 5_500, metricWeightBps: 2_500, planningWeightBps: 2_000,
  /** Risk cases: draw*100 >= riskThreshold. Challenge offset: floor(draw*25) - 12 points (x100 bps). */
  riskThreshold: 80, challengeSpread: 25, challengeOffset: 12,
  qualifyUsefulPercent: 70,
  /** Development work per case, by model family (RESOURCE_SCALE CUw). */
  workPerCaseCUw: { edge: U / 20, compact: U / 10, medium: U / 4, large: U / 2, frontier: U } as const,
  maxRunsPerCompany: 64,
  /** Export: quality = clamp(score * 75 / 100 + 2000, 3000, 9900) bps; fee = max(30000, units * 200) cents. */
  exportMinFeeCents: 30_000, exportFeePerUnitCents: 200,
} as const;
