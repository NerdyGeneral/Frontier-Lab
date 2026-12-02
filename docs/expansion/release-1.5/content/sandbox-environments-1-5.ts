/**
 * Release 1.5: sandbox environments appended to SANDBOX_ENVIRONMENTS (release-1.3).
 *
 * Source: Standalone ENVIRONMENTS (engine.js L644-L651): research (difficulty 42,
 * control 55, 24 cases, 200 units), logistics (50, 60, 32, 450), planetary (78, 78, 64,
 * 10000), stellar (85, 85, 80, 40000) — renamed 'orbital' because orbit, not stars, is
 * what the two orbital megaprojects need. 'extraction' is new (the design doc requires a
 * qualified extraction run for autonomous mines; the Standalone has none); its values sit
 * between logistics and factory. Export units are the Standalone 'units' except planetary
 * and orbital, divided by 10 to keep dataset sizes in the Original's range.
 */
import type { SandboxEnvironmentDefinition } from '../industry/sandbox-environments';
const U = 1_000_000_000;

export const SANDBOX_ENVIRONMENTS_1_5: readonly SandboxEnvironmentDefinition[] = [
  { id: 'research', name: 'Research sandbox', requiredResearch: 'PLN4',
    taskWeights: { reasoning: 40, documents: 25, coding: 20, longContext: 15 }, metric: 'reasoning',
    difficultyBps: 4_200, controlTargetBps: 5_500, cases: 24,
    exportUnits: 200, exportCoverageBps: { reasoning: 9_000, documents: 7_000, coding: 6_000, longContext: 6_000 },
    feeBaseCents: 40_000, feePerCaseCents: 2_000, mlPointsPerReviewLevel: U },
  { id: 'logistics', name: 'Logistics digital twin', requiredResearch: 'FRT1',
    taskWeights: { reasoning: 30, tools: 30, longContext: 20, documents: 20 }, metric: 'reasoning',
    difficultyBps: 5_000, controlTargetBps: 6_000, cases: 32,
    exportUnits: 450, exportCoverageBps: { reasoning: 8_500, tools: 9_000, longContext: 7_000, documents: 6_500 },
    feeBaseCents: 60_000, feePerCaseCents: 2_500, mlPointsPerReviewLevel: U },
  { id: 'extraction', name: 'Autonomous extraction twin', requiredResearch: 'EXT1',
    taskWeights: { tools: 35, reasoning: 25, multimodal: 25, documents: 15 }, metric: 'tools',
    difficultyBps: 5_600, controlTargetBps: 6_400, cases: 32,
    exportUnits: 600, exportCoverageBps: { tools: 9_000, multimodal: 8_500, reasoning: 7_000, documents: 5_000 },
    feeBaseCents: 60_000, feePerCaseCents: 2_500, mlPointsPerReviewLevel: U },
  { id: 'planetary', name: 'Planetary systems twin', requiredResearch: 'PLN5',
    taskWeights: { reasoning: 30, longContext: 25, tools: 20, documents: 15, multimodal: 10 }, metric: 'longContext',
    difficultyBps: 7_800, controlTargetBps: 7_800, cases: 64,
    exportUnits: 1_000, exportCoverageBps: { reasoning: 9_000, longContext: 9_500, tools: 8_500, documents: 9_000, multimodal: 8_000 },
    feeBaseCents: 150_000, feePerCaseCents: 4_000, mlPointsPerReviewLevel: 2 * U },
  { id: 'orbital', name: 'Orbital systems twin', requiredResearch: 'PLN6',
    taskWeights: { reasoning: 30, tools: 25, longContext: 20, multimodal: 15, coding: 10 }, metric: 'reasoning',
    difficultyBps: 8_500, controlTargetBps: 8_500, cases: 80,
    exportUnits: 4_000, exportCoverageBps: { reasoning: 9_500, tools: 9_500, longContext: 9_500, multimodal: 9_000, coding: 8_000 },
    feeBaseCents: 300_000, feePerCaseCents: 6_000, mlPointsPerReviewLevel: 2 * U },
];
