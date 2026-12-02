/**
 * Release 1.4 — Act IV chapter, completion rule, World workspace panels, stop rules and Results kinds.
 * Destination: src/content/act-iv.ts (chapter and completion), src/core/studio-navigation.ts (panels),
 * the 1.1 stop-rule registry (assumed) and src/core/studio-results.ts (result kinds).
 */

/** Design doc section 4: Act IV "Certified in two jurisdictions with a contained fleet". Exact rule (new). */
export const ACT_IV_COMPLETION = {
  certifiedJurisdictions: 2,
  /** A certificate counts at certificate level ≥ 1 while valid this week, on a model with paid service this week.
   * A voluntary certificate in a jurisdiction whose law is still level 0 counts. */
  minimumCertificateLevel: 1,
  /** "Contained fleet": no exposed player model at or above this corruption, and no active threat from a player model. */
  maxExposedCorruptionBps: 5000,
  consecutiveWeeks: 4,
} as const;

/** Guided first run (the studio-journey pattern, src/core/studio-journey.ts:64). Each step names the panel and the command that completes it. */
export const ACT_IV_JOURNEY: readonly { id: string; title: string; panel: string; completesOn: string }[] = [
  { id: 'open-world', title: 'Open the World map and read the four jurisdictions', panel: 'world-map', completesOn: 'view' },
  { id: 'audit', title: 'Run a governance audit on your best serving model', panel: 'models', completesOn: 'evaluate_model:governance-audit-1' },
  { id: 'certify', title: 'Certify that model where the law already requires it', panel: 'world-governments', completesOn: 'certify_model' },
  { id: 'defender', title: 'Assign a defender before the first crisis (forecast: 8 weeks)', panel: 'world-containment', completesOn: 'assign_slot:world.defender' },
];

/** World workspace (design doc 5.2) panel ids added in 1.4; 1.6 adds world-crises, 1.7 world-space and world-singularity. */
export const WORLD_PANELS_1_4 = [
  { id: 'world-map', title: 'Map', workspace: 'world' },
  { id: 'world-governments', title: 'Governments & law', workspace: 'world' },
  { id: 'world-containment', title: 'Safety & containment', workspace: 'world' },
  { id: 'contracts-tenders', title: 'Contracts & tenders', workspace: 'products' },
  { id: 'rival-intelligence', title: 'Intelligence', workspace: 'products' },
  { id: 'consortiums', title: 'Consortiums', workspace: 'research' },
] as const;

/** Next decision stop rules registered by 1.4 (policy flag `world`, default on). Ordered by priority. */
export const WORLD_STOP_RULES_1_4: readonly { id: string; when: string; target: string }[] = [
  { id: 'model-rogue', when: 'A player model crossed 7500 corruption this week', target: '#world-containment' },
  { id: 'threat-spawned', when: 'A crisis started this week', target: '#world-containment' },
  { id: 'law-announced', when: 'A jurisdiction announced a level above a valid player certificate there', target: '#world-governments' },
  { id: 'certificate-suspended', when: 'A player certificate stopped granting access this week', target: '#world-governments' },
  { id: 'corruption-warning', when: 'A player model crossed 5000 corruption this week', target: '#fleet' },
  { id: 'tender-opened', when: 'A tender opened that a player model is eligible for', target: '#contracts-tenders' },
  { id: 'tender-decided', when: 'A tender the player bid on was awarded', target: '#contracts-tenders' },
  { id: 'accord-expiring', when: 'An accord or partnership ends next week', target: '#world-containment' },
  { id: 'consortium-expiring', when: 'Consortium membership ends next week', target: '#consortiums' },
  { id: 'threat-contained', when: 'A crisis was contained', target: '#world-containment' },
  { id: 'intel-detected', when: 'A rival commissioned a report on you and your analyst noticed', target: '#rival-intelligence' },
  { id: 'act-iv-complete', when: 'Act IV completion held for 4 weeks', target: '#campaign' },
];

export const WORLD_RESULT_KINDS_1_4 = [
  'certificate', 'law-change', 'grant', 'tender-award', 'tender-delivery', 'consortium-match',
  'corruption', 'rogue-model', 'restoration', 'crisis', 'accord', 'partnership', 'intel-report',
] as const;
