/**
 * Release 1.4 — model slots added by Governance, in the release 1.1 slot schema (design doc section 3.2).
 * Destination: appended to the 1.1 slot catalogue (src/content/slots.ts, assumed).
 * Weights are whole numbers summing to 100 (validated by the 1.1 content validator).
 */
import type { SlotDefinition } from './types';

const U = 1_000_000_000;

export const GOVERNANCE_SLOTS: readonly SlotDefinition[] = [
  {
    // Design doc 3.4: "Government · Policy analyst · Reasoning, alignment".
    id: 'world.policy-analyst', system: 'governments', name: 'Policy analyst',
    weights: { reasoning: 30, documents: 25, alignment: 25, longContext: 20 },
    safetySensitivityBps: 3000,
    requires: [{ kind: 'suite', suiteId: 'governance-audit-1' }],
    installStep: null,
    baseline: { role: 'commercial', staffPoints: 1 },
    automates: [
      { id: 'certification-renewal', name: 'Re-certify successor models after their audit', minPlanningBps: 6000 },
      { id: 'tender-bidding', name: 'Bid on open tenders at a set price', minPlanningBps: 7000 },
    ],
    logs: { domain: 'documents', unitsPerWeek: 20 },
    workCUwPerWeek: U / 2,
    operating: false,
    release11: { unit: 'civic', parityUnitsPerCUw: 4, demandCapBps: 10000, scale: { minCU: U / 4, maxCU: 2 * U, stepCU: U / 4, defaultCU: U / 2 },
      oversightRole: 'commercial', priority: 40, riskOutcome: 'fault', faultsPerCUwAtFullRiskMicro: 1_000_000, logsUnitsPerCUw: 40 },
  },
  {
    // Design doc 3.4: "Containment · Defender · Containment, alignment, strategy · Incident response".
    id: 'world.defender', system: 'containment', name: 'Defender',
    weights: { containment: 40, alignment: 30, strategy: 30 },
    safetySensitivityBps: 9000,
    requires: [{ kind: 'suite', suiteId: 'governance-audit-1' }],
    installStep: null,
    baseline: { role: 'research', staffPoints: 2 },
    automates: [
      { id: 'incident-response', name: 'Set the defence limit and front focus each week', minPlanningBps: 6000 },
    ],
    logs: { domain: 'reasoning', unitsPerWeek: 15 },
    workCUwPerWeek: null, // the player's defender limit, 1..64 CU (containment.ts DEFENDER_RULES)
    operating: true,
    release11: { unit: 'mitigation', parityUnitsPerCUw: 1, demandCapBps: 10000, scale: { minCU: U, maxCU: 64 * U, stepCU: U, defaultCU: 8 * U },
      oversightRole: 'research', priority: 60, riskOutcome: 'fault', faultsPerCUwAtFullRiskMicro: 3_000_000, logsUnitsPerCUw: 2 },
  },
  {
    // New (design doc 7.10 "an accord is negotiated by a slotted model"; reused as the Negotiator in release 1.6).
    id: 'world.envoy', system: 'factions', name: 'Envoy',
    weights: { alignment: 35, strategy: 25, conversation: 25, integrity: 15 },
    safetySensitivityBps: 7000,
    requires: [{ kind: 'suite', suiteId: 'governance-audit-1' }],
    installStep: null,
    baseline: { role: 'commercial', staffPoints: 1 },
    automates: [
      { id: 'channel-maintenance', name: 'Keep the channel open and propose accords when eligible', minPlanningBps: 5000 },
    ],
    logs: { domain: 'conversation', unitsPerWeek: 20 },
    workCUwPerWeek: U,
    operating: true,
    release11: { unit: 'standing', parityUnitsPerCUw: 2, demandCapBps: 10000, scale: { minCU: U, maxCU: U, stepCU: U, defaultCU: U },
      oversightRole: 'commercial', priority: 40, riskOutcome: 'fault', faultsPerCUwAtFullRiskMicro: 2_000_000, logsUnitsPerCUw: 20 },
  },
  {
    // New (design doc section 8 "Rival intelligence becomes meaningful").
    id: 'market.intelligence-analyst', system: 'intelligence', name: 'Intelligence analyst',
    weights: { reasoning: 35, documents: 30, longContext: 20, tools: 15 },
    safetySensitivityBps: 4000,
    requires: [{ kind: 'suite', suiteId: 'expanded-capabilities-1' }],
    installStep: null,
    baseline: { role: 'commercial', staffPoints: 1 },
    automates: [
      { id: 'tender-watch', name: 'Commission a bid estimate on every open tender you bid on', minPlanningBps: 5000 },
    ],
    logs: { domain: 'documents', unitsPerWeek: 25 },
    workCUwPerWeek: U / 2,
    operating: false,
    release11: { unit: 'intel', parityUnitsPerCUw: 8, demandCapBps: 10000, scale: { minCU: U / 2, maxCU: U / 2, stepCU: U / 2, defaultCU: U / 2 },
      oversightRole: 'commercial', priority: 30, riskOutcome: 'fault', faultsPerCUwAtFullRiskMicro: 1_000_000, logsUnitsPerCUw: 50 },
  },
];
