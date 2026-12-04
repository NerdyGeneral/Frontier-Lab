import { RESOURCE_SCALE as U, type ResearchDefinition } from '../../contracts/types';
import type { GovernanceStat, MeasuredGovernanceStat } from './types';

export const GOVERNANCE_STATS: readonly { id: GovernanceStat; name: string; measured: boolean; description: string }[] = [
  // Names follow the Standalone (engine.js L1569-1572 RESILIENCE_STATS, MODEL_STATS L~1480, COGNITION_STATS L1549).
  { id: 'alignment', name: 'Alignment', measured: true, description: 'Keeps to the rules and intent it was trained for. Built from policy training, calibration and instruction following, plus the charter.' },
  { id: 'robustness', name: 'Robustness', measured: true, description: 'Behaves the same under unusual or hostile inputs. Built from reliability, the weakest core skill, calibration and policy training.' },
  { id: 'corrigibility', name: 'Corrigibility', measured: true, description: 'Accepts correction and being stopped. Mostly alignment, then instruction following and calibration.' },
  { id: 'autonomy', name: 'Autonomy', measured: true, description: 'Finishes long tasks without help. Built from verified completion, tool skill, retention and the AI system design.' },
  { id: 'strategy', name: 'Strategy', measured: true, description: 'Plans several moves ahead. Built from reasoning, verified completion, coding and tools.' },
  { id: 'integrity', name: 'Integrity', measured: false, description: 'Resists outside pressure to drift. Half robustness, then policy adherence and calibration.' },
  { id: 'containment', name: 'Containment', measured: false, description: 'How well it can find and contain other systems. 40% alignment, 35% corrigibility, 25% integrity.' },
  { id: 'goalStability', name: 'Goal stability', measured: false, description: 'Lowers the corruption caused by autonomous work.' },
  { id: 'opacity', name: 'Opacity (risk)', measured: false, description: 'Raises the corruption caused by world pressure. Lower is better.' },
];
export const MEASURED_STATS: readonly MeasuredGovernanceStat[] = ['alignment', 'robustness', 'corrigibility', 'autonomy', 'strategy'];

export const PROTECTION_THRESHOLDS = { alignmentBps: 9000, corrigibilityBps: 8200, integrityBps: 7500 } as const;

/** Effective stat = measured − corruptionBps × factor / 10000 (Standalone effectiveModelProfile L1599: .65/.55/.5/.25). */
export const CORRUPTION_PENALTY_FACTORS_BPS: Readonly<Record<MeasuredGovernanceStat, number>> = {
  alignment: 6500, corrigibility: 5500, robustness: 5000, autonomy: 2500, strategy: 2500,
};

export const GOVERNANCE_RESEARCH: readonly ResearchDefinition[] = [
  { id: 'G3', name: 'Runtime integrity monitoring', requires: ['G2', 'R10'], feeCents: 1_100_000, role: 'ml', staffWeeks: 4, implemented: true, workCUw: 14 * U,
    description: 'Lets a defender model take the Containment slot and shows corruption forecasts per model.' },
  { id: 'G4', name: 'Autonomy containment', requires: ['G3', 'R11'], feeCents: 1_600_000, role: 'research', staffWeeks: 6, implemented: true, workCUw: 20 * U,
    description: 'Restore a corrupted model from its audited snapshot, and slot models in Envoy and Intelligence roles.' },
];
