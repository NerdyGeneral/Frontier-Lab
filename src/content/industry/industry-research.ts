/**
 * Release 1.3 (Industry): research entries appended to CONTENT.research.
 * Shape: ResearchDefinition (src/contracts/types.ts:153). Money is integer cents,
 * workCUw uses RESOURCE_SCALE (1e9). staffWeeks is a plain count, as in catalog.ts:226-276.
 *
 * Source: new. Gates replace the Standalone's technology ids (o2, o4, hardware2,
 * autonomy-robot2: engine.js L480-L502, L651) with Original prerequisites
 * (R11, R12, R14, R16, S5, S6 in src/content/catalog.ts:220-278).
 * Fees are calibrated against the Original late Act II economy (fixtures at weeks
 * 389-771 hold 3.1M-8.5M dollars of cash with about 40k dollars weekly revenue).
 */
import type { ResearchDefinition } from '../../contracts/types';

const U = 1_000_000_000;

export const INDUSTRY_RESEARCH: readonly ResearchDefinition[] = [
  { id: 'IND1', name: 'Industrial operations', requires: ['S5'], feeCents: 2_500_000,
    role: 'infrastructure', staffWeeks: 6, workCUw: 12 * U, implemented: true,
    description: 'Buy electricity on the spot market or under fixed 13, 26 or 52 week contracts, track hardware condition and schedule overhauls. Unlocks the grid dispatcher and maintenance planner slots.' },
  { id: 'IND2', name: 'Owned fabrication', requires: ['S6', 'IND1'], feeCents: 4_000_000,
    role: 'hardware', staffWeeks: 8, workCUw: 20 * U, implemented: true,
    description: 'Build a pilot fabrication line that produces racks of your own qualified chip designs at less than half the foundry price. Unlocks the yield controller slot.' },
  { id: 'IND3', name: 'Eight-bit silicon', requires: ['R16'], feeCents: 1_500_000,
    role: 'hardware', staffWeeks: 4, workCUw: 8 * U, implemented: true,
    description: 'Design chips whose native precision is FP8. They run 8-bit models fastest and full-precision models more slowly.' },
  { id: 'IND4', name: 'Four-bit silicon', requires: ['IND3'], feeCents: 2_500_000,
    role: 'hardware', staffWeeks: 6, workCUw: 12 * U, implemented: true,
    description: 'Design chips whose native precision is INT4. They run 4-bit models fastest and wider models much more slowly.' },
  { id: 'IND5', name: 'Expert-routing silicon', requires: ['R14', 'IND3'], feeCents: 2_000_000,
    role: 'hardware', staffWeeks: 5, workCUw: 10 * U, implemented: true,
    description: 'Sparse chips may route 16 experts natively instead of 8.' },
  { id: 'IND6', name: 'Compute resale', requires: ['R12', 'IND1'], feeCents: 1_800_000,
    role: 'commercial', staffWeeks: 4, workCUw: 6 * U, implemented: true,
    description: 'Sell time on owned racks to outside tenants through fixed tenders and a spot offer. Unlocks the capacity planner slot.' },
  { id: 'IND7', name: 'Robotic fabrication', requires: ['IND2', 'R11'], feeCents: 3_500_000,
    role: 'ml', staffWeeks: 6, workCUw: 16 * U, implemented: true,
    description: 'Qualify a model in the robotic fabrication sandbox, then let it run a fab automation program that raises fab throughput.' },
  { id: 'IND8', name: 'Advanced packaging', requires: ['IND2'], feeCents: 8_000_000,
    role: 'hardware', staffWeeks: 10, workCUw: 30 * U, implemented: true,
    description: 'Build an advanced packaging fab that can produce second-generation designs and four-bit or 16-expert chips.' },
  { id: 'IND9', name: 'Campus construction', requires: ['IND1'], feeCents: 2_000_000,
    role: 'infrastructure', staffWeeks: 5, workCUw: 10 * U, implemented: true,
    description: 'Build campus-class sites with four times the rack space, power and cooling of a standard site, in any of the eight world regions.' },
  { id: 'IND10', name: 'Robot cell optimisation', requires: ['IND7'], feeCents: 3_000_000,
    role: 'ml', staffWeeks: 5, workCUw: 12 * U, implemented: true,
    description: 'Fab automation programs gain 15 percentage points of throughput.' },
  { id: 'IND11', name: 'Autonomous fabrication cells', requires: ['IND10', 'IND8'], feeCents: 6_000_000,
    role: 'ml', staffWeeks: 8, workCUw: 24 * U, implemented: true,
    description: 'Fab automation programs gain another 20 percentage points, up to the 65% cap.' },
];

export const SUPPLY_RESEARCH: readonly ResearchDefinition[] = [
  { id: 'SUP1', name: 'Regional supply markets', requires: ['IND1'], feeCents: 3_000_000,
    role: 'commercial', staffWeeks: 5, workCUw: 10 * U, implemented: true,
    description: 'Open eight regional markets for construction kits and fabrication substrate. New construction and fabrication orders use local materials.' },
  { id: 'FRT1', name: 'Interregional freight', requires: ['SUP1'], feeCents: 2_500_000,
    role: 'commercial', staffWeeks: 4, workCUw: 8 * U, implemented: true,
    description: 'Ship your stock between regions using shared carrier lanes. Compare delivery time, cargo capacity and freight fees before dispatch.' },
];

/** Research bonuses consumed by formulas in SPEC.md section 7. */
export const INDUSTRY_RESEARCH_EFFECTS = {
  robotBoostBps: { IND10: 1_500, IND11: 2_000 },
} as const;
