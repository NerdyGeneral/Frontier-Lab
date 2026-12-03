import type { BriefId, CustomerBrief, SpecialistBriefId, SpecialistBriefRequirements } from '../contracts/customer-briefs';
import type { GameState } from '../contracts/types';

/* Customer briefs gain, in content version 1.0.0-alpha.5, the fee and delivery streak they were
 * accepted with, and a specialist brief gains its signed requirements and the identity its
 * delivery proofs carry. This fills them on an older save. Every number below is a copy of the
 * table it came from in 1.0.0-alpha.4 (src/content/customer-briefs.ts); it must never be edited,
 * so that this step gives the same result however the live tables change later. */

const U = 1_000_000_000;
/** CUSTOMER_BRIEFS fee and qualifying weeks in alpha.4. */
const ALPHA_4_BRIEF_TERMS: Readonly<Record<BriefId, { feeCents: number; requiredWeeks: number }>> = {
  'launch-window': { feeCents: 480_000, requiredWeeks: 2 },
  'lean-service': { feeCents: 660_000, requiredWeeks: 2 },
  'research-sprint': { feeCents: 400_000, requiredWeeks: 1 },
  'model-acceptance': { feeCents: 600_000, requiredWeeks: 1 },
  'compact-efficiency': { feeCents: 900_000, requiredWeeks: 2 },
  'visual-documents': { feeCents: 1_400_000, requiredWeeks: 2 },
  'long-context-review': { feeCents: 1_600_000, requiredWeeks: 2 },
  'support-at-scale': { feeCents: 1_800_000, requiredWeeks: 2 },
  'consultancy-pilot': { feeCents: 800_000, requiredWeeks: 1 },
};
/** SPECIALIST_BRIEF_RULES in alpha.4. */
const ALPHA_4_SPECIALIST_RULES: Readonly<Record<SpecialistBriefId, SpecialistBriefRequirements>> = {
  'compact-efficiency': { minimumScores: { conversation: 4500 }, reliabilityBps: 8800, residentMU: U,
    workPerThousandCUw: 150_000_000, requestsPerWeek: 1000, extendedContext: false },
  'visual-documents': { minimumScores: { documents: 6500, multimodal: 6000 }, reliabilityBps: 9000, residentMU: 16 * U,
    workPerThousandCUw: 1_200_000_000, requestsPerWeek: 2000, extendedContext: false },
  'long-context-review': { minimumScores: { documents: 6500, longContext: 7000 }, reliabilityBps: 9000, residentMU: 24 * U,
    workPerThousandCUw: 1_500_000_000, requestsPerWeek: 2000, extendedContext: true },
  'support-at-scale': { minimumScores: { conversation: 6500 }, reliabilityBps: 9000, residentMU: 6 * U,
    workPerThousandCUw: 500_000_000, requestsPerWeek: 10000, extendedContext: false, falseRefusalBps: 500, confidentErrorBps: 1600 },
};

type Fill<T> = { -readonly [K in keyof T]?: T[K] };

/** Fills, in place:
 * - each customer brief's fee and required delivery weeks (by its id);
 * - each specialist brief's signed requirements (by its id) and its proof identity, read from the
 *   admission proof the brief posted when it was signed. That fact id ends with the identity the
 *   alpha.4 formula gave, so nothing is recomputed.
 * A brief whose id alpha.4 did not know, or a specialist brief without its admission proof, is
 * left for validation to refuse. Safe on a state that holds no briefs. */
export function backfillAlpha5Briefs(state: GameState): void {
  const briefs = state.slices.campaign.customerBriefs;
  if (!briefs || typeof briefs !== 'object') return;
  for (const brief of Object.values(briefs) as Fill<CustomerBrief>[]) {
    if (!brief || typeof brief !== 'object' || typeof brief.id !== 'string') continue;
    const terms = Object.hasOwn(ALPHA_4_BRIEF_TERMS, brief.id) ? ALPHA_4_BRIEF_TERMS[brief.id] : undefined;
    if (terms) { brief.feeCents ??= terms.feeCents; brief.requiredWeeks ??= terms.requiredWeeks; }
    const specialist = brief.specialist as Fill<NonNullable<CustomerBrief['specialist']>> | undefined;
    if (!specialist || typeof specialist !== 'object') continue;
    const rule = Object.hasOwn(ALPHA_4_SPECIALIST_RULES, brief.id) ? ALPHA_4_SPECIALIST_RULES[brief.id as SpecialistBriefId] : undefined;
    if (specialist.requirements === undefined && rule) specialist.requirements = structuredClone(rule) as SpecialistBriefRequirements;
    if (specialist.proofIdentity === undefined) {
      const prefix = `brief-proof:${state.playerCompanyId}:${brief.id}:${brief.startedWeek}:admission:`;
      const admission = Object.keys(state.slices.company.postedFacts).filter(id => id.startsWith(prefix));
      if (admission.length === 1) specialist.proofIdentity = admission[0].slice(prefix.length);
    }
  }
}
