import type { GameState } from '../contracts/types';
import { modelIdentityFingerprintV1 } from './model-identity';
import { ALPHA_4_BACKFILLS } from './migrations-alpha4';
import { ALPHA_5_BACKFILLS } from './migrations-alpha5';
import { ALPHA_6_BACKFILLS } from './migrations-alpha6';
import { ALPHA_7_BACKFILLS } from './migrations-alpha7';
import { ALPHA_16_BACKFILLS } from './migrations-alpha16';
import { ALPHA_8_BACKFILLS } from './migrations-alpha8';
import { ALPHA_9_BACKFILLS } from './migrations-alpha9';
import { ALPHA_10_BACKFILLS } from './migrations-alpha10';
import { ALPHA_11_BACKFILLS } from './migrations-alpha11';
import { ALPHA_12_BACKFILLS } from './migrations-alpha12';
import { ALPHA_13_BACKFILLS } from './migrations-alpha13';
import { migrateHardwareUpkeep } from './migrations-alpha155';
import { createInitialWorld } from '../modules/world-state';

/** One step that upgrades a save from content version `from` to content version `to`.
 * `migrate` is pure: it returns a new state and never changes its argument. It fills each
 * field the newer version added, from the save's own records. It does not stamp the
 * version fields; the loader does that after the last step. A step never changes once it
 * has shipped, because saves from its `from` version may be opened by any later build. */
export interface StateMigration { from: string; to: string; summary: string; migrate: (state: GameState) => GameState }

/** Total repaid on an emergency loan, as a percentage of the amount borrowed, in 1.0.0-alpha.1.
 * Kept here, not read from today's terms, because it is what those loans were drawn at. */
const ALPHA_1_LOAN_REPAYMENT_PERCENT = 130;

/** Ordered: each step's `from` is the previous step's `to`. Versions before 1.0.0-alpha.1
 * have no step, so those saves are still refused. */
export const MIGRATIONS: readonly StateMigration[] = [
  {
    from: '1.0.0-alpha.1', to: '1.0.0-alpha.2',
    summary: 'Store each model version\'s identity fingerprint and each emergency loan\'s total repayable; drop the campaign rule set.',
    migrate: state => {
      const next = structuredClone(state);
      // alpha.1 stored the rule set on each campaign. Only one rule set exists now, so the
      // field is dropped. Any other value was never written by a 1.0 build and is left for
      // validation to refuse.
      const campaign = next.slices.campaign as unknown as { rules?: unknown };
      if (campaign.rules === 'release') delete campaign.rules;
      for (const model of Object.values(next.slices.models.versions)) model.identityFingerprint = modelIdentityFingerprintV1(model);
      for (const company of Object.values(next.slices.company.companies)) {
        const loan = company.loan;
        // A loan drawn in alpha.1 owed principal x 130%, rounded up. A save may already hold
        // less or (within the old bound) more; the total never goes below what is still owed.
        if (loan) loan.totalRepayableCents = Math.max(Math.ceil(loan.principalCents * ALPHA_1_LOAN_REPAYMENT_PERCENT / 100), loan.remainingCents);
      }
      return next;
    },
  },
  {
    // Released as a playable build with no new saved fields, so this step only re-stamps.
    from: '1.0.0-alpha.2', to: '1.0.0-alpha.3',
    summary: 'No change to saved records.',
    migrate: state => structuredClone(state),
  },
  {
    from: '1.0.0-alpha.3', to: '1.0.0-alpha.4',
    summary: 'Store on each record what validators used to recompute from current content.',
    migrate: state => {
      const next = structuredClone(state);
      for (const backfill of ALPHA_4_BACKFILLS) backfill(next);
      return next;
    },
  },
  {
    from: '1.0.0-alpha.4', to: '1.0.0-alpha.5',
    summary: 'Store on each record what later work added (see migrations-alpha5.ts).',
    migrate: state => {
      const next = structuredClone(state);
      for (const backfill of ALPHA_5_BACKFILLS) backfill(next);
      return next;
    },
  },
  {
    from: '1.0.0-alpha.5', to: '1.0.0-alpha.6',
    summary: 'Store on each record what later work added (see migrations-alpha6.ts).',
    migrate: state => {
      const next = structuredClone(state);
      for (const backfill of ALPHA_6_BACKFILLS) backfill(next);
      return next;
    },
  },
  {
    from: '1.0.0-alpha.6', to: '1.0.0-alpha.7',
    summary: 'Store on each record what later work added (see migrations-alpha7.ts).',
    migrate: state => {
      const next = structuredClone(state);
      for (const backfill of ALPHA_7_BACKFILLS) backfill(next);
      return next;
    },
  },
  {
    from: '1.0.0-alpha.7', to: '1.0.0-alpha.8',
    summary: 'Store on each record what later work added (see migrations-alpha8.ts).',
    migrate: state => {
      const next = structuredClone(state);
      for (const backfill of ALPHA_8_BACKFILLS) backfill(next);
      return next;
    },
  },
  {
    from: '1.0.0-alpha.8', to: '1.0.0-alpha.9',
    summary: 'Store the new Experimental Track fields (see migrations-alpha9.ts).',
    migrate: state => {
      const next = structuredClone(state);
      for (const backfill of ALPHA_9_BACKFILLS) backfill(next);
      return next;
    },
  },
  {
    from: '1.0.0-alpha.9', to: '1.0.0-alpha.10',
    summary: 'Open the Stage 7 content version (see migrations-alpha10.ts).',
    migrate: state => {
      const next = structuredClone(state);
      for (const backfill of ALPHA_10_BACKFILLS) backfill(next);
      return next;
    },
  },
  {
    from: '1.0.0-alpha.10', to: '1.0.0-alpha.11',
    summary: 'Open the Expansion 1.1 content version (see migrations-alpha11.ts).',
    migrate: state => {
      const next = structuredClone(state);
      for (const backfill of ALPHA_11_BACKFILLS) backfill(next);
      return next;
    },
  },
  {
    from: '1.0.0-alpha.11', to: '1.0.0-alpha.12',
    summary: 'Open the Expansion 1.2 content version (see migrations-alpha12.ts).',
    migrate: state => {
      const next = structuredClone(state);
      for (const backfill of ALPHA_12_BACKFILLS) backfill(next);
      return next;
    },
  },
  {
    from: '1.0.0-alpha.12', to: '1.0.0-alpha.13',
    summary: 'Open the Expansion 1.3 content version (see migrations-alpha13.ts).',
    migrate: state => {
      const next = structuredClone(state);
      for (const backfill of ALPHA_13_BACKFILLS) backfill(next);
      return next;
    },
  },
  {
    from: '1.0.0-alpha.13', to: '1.0.0-alpha.13.1',
    summary: 'Open the Expansion 1.3 dataset organization patch. Existing datasets open in the active library.',
    migrate: state => structuredClone(state),
  },
  {
    from: '1.0.0-alpha.13.1', to: '1.0.0-alpha.13.2',
    summary: 'Open the Expansion 1.3 training readiness and dataset comparison patch.',
    migrate: state => structuredClone(state),
  },
  {
    from: '1.0.0-alpha.13.2', to: '1.0.0-alpha.13.3',
    summary: 'Open the Expansion 1.3 hardware purchase preview and work queue patch.',
    migrate: state => structuredClone(state),
  },
  {
    from: '1.0.0-alpha.13.3', to: '1.0.0-alpha.14',
    summary: 'Open the Expansion 1.4 Governance content version.',
    migrate: state => {
      const next = structuredClone(state);
      next.slices.world = createInitialWorld(next.playerCompanyId, Object.keys(next.slices.company.companies));
      return next;
    },
  },
  {
    from: '1.0.0-alpha.14', to: '1.0.0-alpha.14.1',
    summary: 'Open the dataset review and training memory patch with the same saved state.',
    migrate: state => structuredClone(state),
  },
  {
    from: '1.0.0-alpha.14.1', to: '1.0.0-alpha.14.2',
    summary: 'Open the model library update. Existing models remain active in the library.',
    migrate: state => structuredClone(state),
  },
  {
    from: '1.0.0-alpha.14.2', to: '1.0.0-alpha.14.3',
    summary: 'Open the dataset archive guidance patch with the same saved state.',
    migrate: state => structuredClone(state),
  },
  {
    from: '1.0.0-alpha.14.3', to: '1.0.0-alpha.15',
    summary: 'Open regional materials and freight with the existing campaign intact.',
    migrate: state => structuredClone(state),
  },
  {
    from: '1.0.0-alpha.15', to: '1.0.0-alpha.15.1',
    summary: 'Open the government and model operations update with the existing campaign intact.',
    migrate: state => structuredClone(state),
  },
  {
    from: '1.0.0-alpha.15.1', to: '1.0.0-alpha.15.2',
    summary: 'Open the crisis response update with the existing campaign intact.',
    migrate: state => structuredClone(state),
  },
  {
    from: '1.0.0-alpha.15.2', to: '1.0.0-alpha.15.3',
    summary: 'Open the performance and repair update with the existing campaign intact.',
    migrate: state => structuredClone(state),
  },
  {
    from: '1.0.0-alpha.15.3', to: '1.0.0-alpha.15.4',
    summary: 'Open the hardware reliability update with the existing campaign intact.',
    migrate: state => structuredClone(state),
  },
  {
    from: '1.0.0-alpha.15.4', to: '1.0.0-alpha.15.5',
    summary: 'Cancel unpaid routine maintenance orders. Keep paid schedules and history.',
    migrate: migrateHardwareUpkeep,
  },
  {
    from: '1.0.0-alpha.15.5', to: '1.0.0-alpha.15.6',
    summary: 'Open grouped desktop navigation using the same saved game data.',
    migrate: state => structuredClone(state),
  },
  {
    from: '1.0.0-alpha.15.6', to: '1.0.0-alpha.16',
    summary: 'Store on each record what later work added (see migrations-alpha16.ts).',
    migrate: state => {
      const next = structuredClone(state);
      for (const backfill of ALPHA_16_BACKFILLS) backfill(next);
      return next;
    },
  },
  {
    from: '1.0.0-alpha.16', to: '1.0.0-alpha.20',
    summary: 'Enable regional markets and long-term projects. Existing labs start without overseas commitments.',
    migrate: state => structuredClone(state),
  },
  {
    from: '1.0.0-alpha.20', to: '1.0.0-alpha.20.6',
    summary: 'Keep existing campaigns, bids and earned endings. Start recording the regional service history.',
    migrate: state => structuredClone(state),
  },
  {
    from: '1.0.0-alpha.20.6', to: '1.0.0-alpha.20.7',
    summary: 'Preserve existing sites, committed orders and construction. Automatic builds are opt-in.',
    migrate: state => structuredClone(state),
  },
  {
    from: '1.0.0-alpha.20.7', to: '1.0.0-alpha.21',
    summary: 'Keep projects, customers and sites. Check pending rental returns against current workloads.',
    migrate: state => structuredClone(state),
  },
];

/** The steps that take a save from `from` to `to`, in order, or null when the table has
 * no unbroken chain between them. An empty list means the versions are equal. */
export function migrationPath(from: string, to: string, table: readonly StateMigration[] = MIGRATIONS): StateMigration[] | null {
  const path: StateMigration[] = []; let version = from;
  while (version !== to) {
    const step = table.find(item => item.from === version);
    if (!step || path.includes(step)) return null;
    path.push(step); version = step.to;
  }
  return path;
}

/** A failed upgrade names the step that failed, when one did, and its error. */
export type MigrationResult = { ok: true; state: GameState; migratedFrom?: string }
  | { ok: false; failedStep?: { from: string; to: string; message: string } };
/** Upgrade a saved state to content version `to`, then stamp the version fields. The
 * caller still validates the result. A state already at `to` is returned unchanged. */
export function migrateState(state: GameState, to: string, buildVersion: string, table: readonly StateMigration[] = MIGRATIONS): MigrationResult {
  const from = state.contentVersion;
  if (from === to) return { ok: true, state };
  const path = typeof from === 'string' ? migrationPath(from, to, table) : null;
  if (!path) return { ok: false };
  let next = state;
  for (const step of path) {
    try { next = step.migrate(next); }
    catch (error) { return { ok: false, failedStep: { from: step.from, to: step.to, message: error instanceof Error ? error.message : String(error) } }; }
  }
  if (next === state) next = structuredClone(state);
  next.contentVersion = to; next.buildVersion = buildVersion;
  return { ok: true, state: next, migratedFrom: from };
}
