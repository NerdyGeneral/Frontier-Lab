/**
 * Release 1.7 — what happens to Frontier Lab's three existing endings (DD open question 5), the campaign
 * length option, the Act VI slots and UI registrations.
 * Destination: src/content/wave4-campaign.ts (labels only), src/content/campaign-length.ts, 1.1 slot catalogue,
 * src/core/studio-navigation.ts, the 1.1 stop-rule registry.
 */

type SlotSkill = 'conversation' | 'documents' | 'coding' | 'tools' | 'reasoning' | 'longContext' | 'multimodal' | 'reliability' | 'planning'
  | 'alignment' | 'robustness' | 'corrigibility' | 'autonomy' | 'strategy' | 'integrity' | 'containment' | 'goalStability' | 'opacity';
interface SlotDefinition {
  id: string; system: string; name: string; weights: Partial<Record<SlotSkill, number>>; safetySensitivityBps: number;
  requires: readonly ({ kind: 'suite'; suiteId: string } | { kind: 'sandbox'; environmentId: string })[];
  installStep: string | null; baseline: { role: 'research' | 'ml' | 'data' | 'infrastructure' | 'commercial' | 'hardware'; staffPoints: number };
  automates: readonly { id: string; name: string; minPlanningBps: number }[];
  logs: { domain: 'reasoning' | 'multimodal' | 'tools'; unitsPerWeek: number } | null; workCUwPerWeek: number | null; operating: boolean;
}

/**
 * The existing endings (src/content/wave4-campaign.ts:4-8: frontier, platform, specialist) keep their ids, rules and
 * proof records (src/modules/campaign-progress.ts:92-150) and are relabelled "company goals" — the Act II goals of DD 4.
 * Only display strings change; saved `campaign.endings` keep their key for compatibility.
 */
export const ACT_II_GOAL_LABELS = {
  sectionTitle: 'Company goals',
  achievedMessage: (name: string, weeks: number) => `${name} achieved after ${weeks} consecutive qualifying weeks. Act III is open.`,
  /** Act III opens when any one goal is achieved (DD 4 "the three ways into Act III"). */
  goalsToOpenActIII: 1,
} as const;

/** New campaign field `campaign.length`, chosen at new game. Absent on a loaded save → 'full'. */
export const CAMPAIGN_LENGTHS = {
  full: { name: 'Full campaign', description: 'Six acts, from a garage to orbit. The game ends with a singularity ending.' },
  classic: { name: 'Classic length', description: 'The original game: the first company goal you achieve ends the campaign. Industry and World never open. You can extend to a full campaign later; you cannot shorten one.' },
} as const;

export const ACT_VI_SLOTS: readonly SlotDefinition[] = [
  {
    // DD 3.4 "Space · Mission autonomy · Autonomy, reliability · Mission operations".
    id: 'world.mission-autonomy', system: 'space', name: 'Mission autonomy',
    weights: { autonomy: 40, reliability: 30, tools: 15, robustness: 15 },
    safetySensitivityBps: 8000,
    requires: [{ kind: 'suite', suiteId: 'governance-audit-1' }, { kind: 'sandbox', environmentId: 'orbital' }],
    installStep: null, baseline: { role: 'infrastructure', staffPoints: 2 },
    automates: [
      { id: 'mission-operations', name: 'Queue resupply and the next facility at each colony', minPlanningBps: 6500 },
      { id: 'local-logistics', name: 'Build shipyards and freighters when cargo is short', minPlanningBps: 7000 },
    ],
    logs: { domain: 'multimodal', unitsPerWeek: 20 }, workCUwPerWeek: 2_000_000_000, operating: true,
  },
  // DD 7.14 "Slot: commander": one slot per path; only the committed path's slot exists in play.
  { id: 'world.singularity-humanity', system: 'singularity', name: 'Command model · Humanity', weights: { containment: 65, alignment: 35 }, safetySensitivityBps: 10000,
    requires: [{ kind: 'suite', suiteId: 'governance-audit-1' }], installStep: null, baseline: { role: 'research', staffPoints: 0 }, automates: [], logs: null, workCUwPerWeek: null, operating: true },
  { id: 'world.singularity-machine', system: 'singularity', name: 'Command model · Machine', weights: { autonomy: 60, strategy: 40 }, safetySensitivityBps: 10000,
    requires: [{ kind: 'suite', suiteId: 'governance-audit-1' }], installStep: null, baseline: { role: 'research', staffPoints: 0 }, automates: [], logs: null, workCUwPerWeek: null, operating: true },
  { id: 'world.singularity-coexistence', system: 'singularity', name: 'Command model · Coexistence', weights: { strategy: 50, alignment: 25, integrity: 25 }, safetySensitivityBps: 10000,
    requires: [{ kind: 'suite', suiteId: 'governance-audit-1' }], installStep: null, baseline: { role: 'research', staffPoints: 0 }, automates: [], logs: null, workCUwPerWeek: null, operating: true },
];

export const ACT_VI_PANELS = [
  { id: 'world-space', title: 'Space', workspace: 'world' },
  { id: 'world-singularity', title: 'Singularity', workspace: 'world' },
] as const;

export const ACT_VI_STOP_RULES: readonly { id: string; when: string; target: string }[] = [
  { id: 'ending', when: 'The campaign reached an ending', target: '#world-singularity' },
  { id: 'emergence', when: 'Rival emergence began (12 weeks after Act VI) without a committed path', target: '#world-singularity' },
  { id: 'rival-75', when: 'Rival influence crossed 75', target: '#world-singularity' },
  { id: 'command-ineligible', when: 'The command model stopped meeting its path (effort is 0 this week)', target: '#world-singularity' },
  { id: 'mission-arrived', when: 'A mission arrived or failed on arrival', target: '#world-space' },
  { id: 'colony-shortage', when: 'A colony ran short of materials or energy', target: '#world-space' },
  { id: 'slot-taken', when: 'A rival or polity took the last settlement slot at a destination you are heading to', target: '#world-space' },
];

export const ACT_VI_RESULT_KINDS = ['mission', 'colony', 'offworld-data', 'singularity-week', 'ending', 'fleet-verdict'] as const;
