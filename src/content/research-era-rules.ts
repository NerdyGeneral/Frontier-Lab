import type { EraId } from '../contracts/research-eras';
import type { StudioBackbone } from '../contracts/training-studio';
import { RESOURCE_SCALE as U } from '../contracts/types';

export const ERA_MODEL_SIZING: readonly { era: EraId; minimumMillions: number; contextK?: number; backbones?: readonly StudioBackbone[] }[] = [
  { era: 7, minimumMillions: 65_536_000 },
  { era: 6, minimumMillions: 16_384_000 },
  { era: 5, minimumMillions: 4_096_000 },
  { era: 4, minimumMillions: 1_024_000 },
  { era: 3, minimumMillions: 256_000, contextK: 2048, backbones: ['neuro-symbolic'] },
  { era: 2, minimumMillions: 64_000, contextK: 1024, backbones: ['state-space', 'hybrid'] },
];

export const H2_RULE = { tier: 'H2', requiredResearch: 'hardware2', minimumCU: 64 * U } as const;
export const ERA_MIN_RESEARCH_FACTOR_BPS = 5000;

type FoundationEvidenceGate =
  | { kind: 'teacher'; minimumBps: number; leadBps: number; message: string }
  | { kind: 'sparse-compute'; minimumCU: number; message: string }
  | { kind: 'assistant-capability'; codingBps: number; toolsBps: number; message: string }
  | { kind: 'owned-site' | 'shipped-accelerator'; message: string }
  | { kind: 'serving-history'; minimumWeeks: number; message: string };

export const FOUNDATION_EVIDENCE_GATES: Readonly<Partial<Record<string, FoundationEvidenceGate>>> = {
  R13: { kind: 'teacher', minimumBps: 6000, leadBps: 1000,
    message: 'Choose one of your tested teacher models with a license that allows model distribution. It needs at least 60 in one skill and a ten-point lead over a compact student’s starting score.' },
  R14: { kind: 'sparse-compute', minimumCU: 16 * U,
    message: 'You need at least 16 compatible CU to research Sparse architecture. You will install the fast fabric network in a separate project afterward.' },
  R15: { kind: 'assistant-capability', codingBps: 6500, toolsBps: 6000,
    message: 'Test a model with coding 65 and tool use 60 before researching assistance.' },
  S5: { kind: 'owned-site', message: 'Finish opening a site you own before researching facility specialization.' },
  S6: { kind: 'shipped-accelerator', message: 'Ship a verified accelerator order to a buyer before researching second-generation silicon.' },
  R16: { kind: 'serving-history', minimumWeeks: 8, message: 'Use your GPUs to serve customers for eight weeks before researching chip feasibility.' },
};
