/**
 * Release 1.6 — new slots (1.1 schema), panels, stop rules and Results kinds.
 * Destination: 1.1 slot catalogue; src/core/studio-navigation.ts; 1.1 stop-rule registry; src/core/studio-results.ts.
 */
import type { SlotDefinition } from './types';

export const WAR_SLOTS: readonly SlotDefinition[] = [
  {
    // DD 3.4 "World · Commander · Strategy, autonomy, alignment".
    id: 'world.commander', system: 'war', name: 'Commander',
    weights: { strategy: 40, autonomy: 25, reasoning: 20, alignment: 15 },
    safetySensitivityBps: 10000,
    requires: [{ kind: 'suite', suiteId: 'governance-audit-1' }],
    installStep: null,
    baseline: { role: 'research', staffPoints: 2 },
    automates: [{ id: 'front-postures', name: 'Set theatre postures each week', minPlanningBps: 7000 }],
    logs: { domain: 'reasoning', unitsPerWeek: 25 },
    workCUwPerWeek: null, // the player's command limit, 1..32 CU (same rule as the 1.4 defender)
    operating: true,
  },
  {
    // DD 7.11 "Slots: commander, logistics".
    id: 'world.logistics', system: 'war', name: 'Logistics',
    weights: { planning: 35, tools: 30, reliability: 20, autonomy: 15 },
    safetySensitivityBps: 6000,
    requires: [{ kind: 'suite', suiteId: 'governance-audit-1' }],
    installStep: null,
    baseline: { role: 'infrastructure', staffPoints: 2 },
    automates: [
      { id: 'production-orders', name: 'Queue production to a standing force target per theatre', minPlanningBps: 6000 },
      { id: 'civic-orders', name: 'Queue relief when theatre welfare falls below 60', minPlanningBps: 5000 },
    ],
    logs: { domain: 'tools', unitsPerWeek: 25 },
    workCUwPerWeek: 2_000_000_000,
    operating: true,
  },
  // The negotiator is the 1.4 Envoy slot (world.envoy), unchanged; war diplomacy uses its weekly action capacity.
];

export const WAR_PANELS = [
  { id: 'world-crises', title: 'Crises & war', workspace: 'world' },
] as const;

export const WAR_STOP_RULES: readonly { id: string; when: string; target: string }[] = [
  { id: 'war-started', when: 'SKYNET emerged; choose an allegiance within 2 weeks', target: '#world-crises' },
  { id: 'commander-defected', when: 'Your commander was compromised and a theatre defected', target: '#world-crises' },
  { id: 'theatre-lost', when: 'A theatre held by your side changed hands', target: '#world-crises' },
  { id: 'theatre-taken', when: 'Your side captured a theatre', target: '#world-crises' },
  { id: 'front-spawned', when: 'A new crisis front opened', target: '#world-crises' },
  { id: 'stability-low', when: 'Stability fell below 50', target: '#world-crises' },
  { id: 'truce-expiring', when: 'A ceasefire or alliance ends next week', target: '#world-crises' },
  { id: 'peace-ready', when: 'Peace became available', target: '#world-crises' },
  { id: 'war-ended', when: 'The war ended (victory, defeat or settlement)', target: '#world-crises' },
  { id: 'front-contained', when: 'A crisis front was contained', target: '#world-crises' },
];

export const WAR_RESULT_KINDS = ['front', 'stability', 'battle', 'production', 'diplomacy', 'war-outcome', 'defection', 'reconstruction'] as const;
