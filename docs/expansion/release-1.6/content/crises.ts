/**
 * Release 1.6 — concurrent world crises (fronts) and civilisation stability.
 * Destination: src/content/world-crises.ts.
 * Strength is whole points 1..100 (Standalone scale); stability is bps 0..10000 (Standalone 0..100 × 100).
 */
import type { ConflictKind } from './types';

export interface ConflictDefinition {
  id: ConflictKind;
  name: string;
  /** Weekly escalation before strength and pressure terms (Standalone `escalation`). */
  escalation: number;
  /** Stability damage weight, bps (Standalone `impact` × 10000). */
  impactBps: number;
  /**
   * New: how effective each response source is against this kind, bps. 10000 = full effect.
   * defender = 1.4 Defender slot; civic = Policy analyst + Envoy (1.4); continuity = 1.3 operations slots
   * (`energy.grid-dispatcher`, `hardware.maintenance-planner`, `sites.capacity-planner`, release-1.3/content/industry-slots.ts); allies = factions,
   * governments and rival programmes.
   */
  response: { defender: number; civic: number; continuity: number; allies: number };
  description: string;
}

/** Standalone engine.js L1733-1738 WORLD_CONFLICT_TYPES (escalation, impact). Response weights are new. */
export const CONFLICT_KINDS: Readonly<Record<ConflictKind, ConflictDefinition>> = {
  systemic: { id: 'systemic', name: 'Systemic intelligence crisis', escalation: 2, impactBps: 10000,
    response: { defender: 10000, civic: 2500, continuity: 2500, allies: 10000 },
    description: 'An outside intelligence probes networks. Defenders and allied factions answer it.' },
  infrastructure: { id: 'infrastructure', name: 'Infrastructure disruption', escalation: 3, impactBps: 12500,
    response: { defender: 5000, civic: 2500, continuity: 10000, allies: 7500 },
    description: 'Grids and supply lines fail. Your operations models (energy, maintenance, capacity) answer it best.' },
  institutional: { id: 'institutional', name: 'Institutional instability', escalation: 1, impactBps: 15000,
    response: { defender: 5000, civic: 10000, continuity: 2500, allies: 7500 },
    description: 'Public institutions lose trust in AI. Your policy analyst and envoy answer it best.' },
  integrity: { id: 'integrity', name: 'Owned-model integrity crisis', escalation: 2, impactBps: 11000,
    response: { defender: 12500, civic: 2500, continuity: 2500, allies: 7500 },
    description: 'A deployed model went rogue. Take it offline to stop the escalation; defenders answer it best.' },
};

export const CRISIS_RULES = {
  /** Standalone MAX_WORLD_FRONTS. */
  maxFronts: 3,
  /** A new wave every 4 weeks while fronts exist and fewer than 3 are active (Standalone L1781-1786). */
  waveEveryWeeks: 4,
  waveKinds: ['infrastructure', 'institutional', 'systemic'] as readonly ConflictKind[],
  /** Wave strength = 28 + (3·week + 7·serial) mod 17. */
  waveBase: 28, waveWeekMultiplier: 3, waveSerialMultiplier: 7, waveModulo: 17,
  /** After the last front closes: next external crisis in 26 weeks, waves resume 30 weeks later. */
  quietWeeks: 26, waveResumeWeeks: 30,
  /** Escalation += floor(strength / 25). The dominant front also takes hostile faction pressure and +15 per new rogue model. */
  escalationPerStrength: 25, escalationPerNewRogue: 15,
  /** Pressure = dominant strength + 35% of the others (Standalone conflictPressure L1744). */
  secondaryPressureBps: 3500,
  /** New: while an integrity front's source snapshot is offline, that front does not escalate. */
  offlineSourceStopsEscalation: true,
} as const;

/** Stability (Standalone worldConflictPlan L1788-1793 and worldDemandMultiplier L1745). */
export const STABILITY_RULES = {
  /** damage = ceil(Σ strength × impactBps / 10000 / 65) points → × 100 bps. */
  damageDivisor: 65,
  recoveryPerQuietWeekBps: 400,
  recoveryPerResolvedFrontBps: 300,
  stableAtBps: 9000,
  /** Demand: segment shopping × (6500 + 3500 × stability / 10000) / 10000. */
  demandFloorBps: 6500, demandSpanBps: 3500,
  warningBelowBps: 5000,
} as const;

/** Player focus: focused front receives the player's defender first; the rest is shared round-robin by severity (Standalone allocateIncidentPoints L1756-1765). */
export const FOCUS_RULES = { allowSpillover: true } as const;
