import type { EvaluationSuiteId } from '../contracts/wave2-lab';

const U = 1_000_000_000;

/** What each entry of the standard evaluation is for. */
export type StandardEvaluationPurpose = 'capability' | 'advanced' | 'behaviour' | 'policy';

/** One suite of the standard evaluation and when it belongs in it. Locked suites (their research
 * is not complete for the company) are never part of the set. */
export interface StandardEvaluationEntry {
  suiteId: EvaluationSuiteId;
  purpose: StandardEvaluationPurpose;
  /** Leave this suite out when the company can run the named suite instead (it measures more). */
  replacedBy?: EvaluationSuiteId;
  /** Only for models with this property. `advanced-skills`: the model carries reasoning, long-context
   * or multimodal scores. */
  onlyFor?: 'advanced-skills';
  /** The suite's admission needs a paid capability report of the same version first, so it is
   * queued in a second step once that report exists. */
  afterCapabilityReport: boolean;
}

export const STANDARD_EVALUATION: readonly StandardEvaluationEntry[] = [
  { suiteId: 'basic-conversation-1', purpose: 'capability', replacedBy: 'expanded-capabilities-1', afterCapabilityReport: false },
  { suiteId: 'expanded-capabilities-1', purpose: 'capability', afterCapabilityReport: false },
  { suiteId: 'advanced-capabilities-1', purpose: 'advanced', onlyFor: 'advanced-skills', afterCapabilityReport: false },
  { suiteId: 'behavior-cases-1', purpose: 'behaviour', afterCapabilityReport: false },
  // Policy-trained models need this report to pass their commercial release gate.
  { suiteId: 'policy-boundaries-1', purpose: 'policy', afterCapabilityReport: true },
];

export const AUTO_EVALUATION_RULES = {
  /** New labs and existing saves both start with automatic evaluation on. */
  defaultEnabled: true,
  /** Default weekly limit on development compute committed by automatic evaluation: enough for the
   * capability, behaviour and advanced suites of one model in a week. */
  defaultWeeklyCapCUw: 16 * U,
  maxWeeklyCapCUw: 10_000 * U,
  /** Weeks after training finishes during which the lab can choose the tests itself. Automatic
   * evaluation then stands down for that model; otherwise it queues the standard evaluation. */
  graceWeeks: 1,
  /** An automatic evaluation that cannot queue anything for this many weeks stops trying. */
  giveUpAfterWeeks: 12,
} as const;

export const AUTO_ARCHIVE_RULES = {
  defaultEnabled: true,
  /** A version with no evaluation report this many weeks after it was made archives itself. */
  untestedAfterWeeks: 26,
} as const;
