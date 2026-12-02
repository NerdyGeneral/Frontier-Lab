# Fix plan: stop validators from comparing saves with today's content

This plan works from `INVENTORY.md` in this folder. Finding IDs such as `L-33` and `PH-3` refer to rows there.

## The target rule

A saved record keeps what was paid, earned or measured when it happened. Validators check four things:
- shape;
- bounds;
- consistency between saved records;
- for evidence, that the protocol or fingerprint stored with the record is one this build supports.

Admission rules, such as "does this model meet the buyer's minimum?", run when a command is accepted and are not re-run against history. Game rules that ask "does this evidence still count?" read the stored record and compare stored ids and fingerprints.

## Constraints that apply to every batch

- **Migrations are needed.** Several fixes add a saved field. Existing saves need a one-time migration step that runs on load, before `validateState`, and fills the field using the *current* formula. A save that is valid today stays valid. Batch 0 builds that hook.
- **Tamper tests will flip.** Many tests are tamper tests: they edit a saved number and expect a rejection. Each such test either becomes an "accepts" test (the number is now just history) or moves its edit to a bounds violation. The test lists below come from grepping test files for system keywords; read each one before changing it.
- **Two kinds of fix.**
  - *Pure validator fix*: no gameplay change, because game logic writes the same value the validator used to recompute.
  - *Game-logic fix* (marked **GL**): a live rule also re-derives the record. Changing it changes gameplay; usually evidence that would stop counting after a rule change keeps counting.
- **No numbers were measured.** Tests and profiling were not run, as instructed, so every cost below is estimated by reading the code. Batch 0 includes a timing harness so the cost ranking can be confirmed before the expensive batches start.

---

## Batch order, dependencies and parallel work

```
Batch 0 (foundations, serial, first)
   |
   +-- Batch C0 (small: receipt-tariff helper in facility-tariffs.ts), right after 0
   |
   +-- then in parallel, on disjoint files:
        A  Evaluation evidence and policy     B  Lab: data, training, eval runs, research
        C  Compute, infrastructure, silicon   D1 Commercial contracts
        D2 Customer and systems briefs, plans E1 Markets, usage, feedback
        E2 Release operations and canary      F  Guardrails, assurance, batch
        G  Agents                             H  Campaign and progression
        I  Content validator and command shape
```

After batches 0 and C0, every batch from A to I edits a disjoint set of files (listed per batch). They only *call* each other's helpers, they do not edit them, so they can go to independent workers.

There is one sequencing caveat. Several batches call helpers that batch A changes: `policyHoldoutReport`, `paidPolicyCapabilityBaseline`, `evaluatedReleaseIdentityReason` and `assertCalibratedRoutingBinding`. Until A lands, those call sites keep the old behavior, and they get A's fix automatically when it lands. No merge conflicts result.

The ranking by payoff, highest first, is A, B, C, F, E1, D1, D2, E2, G, H, I. Batch 0 comes first because every other batch needs it.

---

## Batch 0: Shared foundations (serial, do first)

**Files.** All of these are owned exclusively by batch 0:
- `src/core/validation.ts` (V-1 to V-4)
- `src/core/snapshot.ts`
- new `src/core/migrations.ts`
- new `src/content/retired-ids.ts`
- `src/contracts/types.ts` (add `ModelVersion.identityFingerprint`)
- the model creation sites, which set the fingerprint once: `src/modules/lab.ts` (checkpoints), `src/modules/applied-research.ts` (variants), `src/modules/model-design-training.ts`, and the scenario starts in `src/core/wave2-state.ts` and `src/core/engine.ts`

**Work.**
1. **Migration hook.** Add `migrateState(state, fromContentVersion)` in snapshot load (snapshot.ts L102-103) and in `createInitialState`. Accept `contentVersion` values up to the current one (V-1). Store the original version as provenance.
2. **Stored model identity.** Add `model.identityFingerprint`, computed once from today's `policyModelFingerprint`. The migration backfills it. Batches A, B, D, E and F then compare stored fingerprints with this field instead of recomputing them through `modelWorkBps`, `getAISystemMetrics` and the BASE_BEHAVIOR defaults. This fixes PH-2, IH-2, WE-4, WE-9, MC-5, SY-3, CP-8, FB-9, RH-4, RI-1, AG-9, BT-8, HW-6 and SN-10 at the root.
3. **Retired ids.** Add a `RETIRED_IDS` registry (research, recipes, suites, orders, buyers, profiles, segments) and an `isKnownOrRetired(kind, id)` helper. This fixes every X row that is about removal.
4. **validation.ts.**
   - V-2 and V-3 were already turned into bounds in the working tree during this audit. Add `loan.totalRepayableCents` (backfilled with the current percent).
   - V-4: use the retired registry.
5. **Timing harness.** Add a timing test (`tests/validation-timing.test.ts`) that builds a late-game save from the existing fixtures and times `validateState` per sub-validator. This turns the cost ranking below from an estimate into a measurement.

**Tests that exercise it.** `saved-snapshot-hash.test.ts`, `wave1-persistence.test.ts`, `wave29-persistence-cache.test.ts`, `previous-save-workspace.test.ts`, `connected-company-save.test.ts`, `engine-modes.test.ts`, `cash-crisis.test.ts`, `wave0.test.ts`. 26 test files mention `contentVersion` or `INVALID_VERSION`; grep for them before changing V-1.

**Gameplay change.** None by itself. Older content versions now load, but only under the migrations you write.

**Effort.** M, about 3-4 days.

---

## Batch C0: Receipt-tariff helper (small, right after 0)

**File.** `src/modules/facility-tariffs.ts` only.

**Work.** FT-1:
- `validatedFacilityRate` and `assertFacilityTariffGrant` stop requiring the receipt rate to equal *today's* base rate. They check that the rate is `>= 0` and, if a `facilityTariff` binding is present, that the profile was active for the whole receipt interval.
- Export `assertWorkReceiptBounds(receipt)`. It checks that the multiplier is in 1..100000, that the rate is `>= 0`, and the physical/effective/remainder reconciliation that is already in every validator.

The other batches then replace their own multiplier checks (FR-2, GR-6, ASR-5, BT-1, SN-2, RH-3, CN-4, HW-2) with this helper, each in its own files.

**Tests.** `wave28-tariffs.test.ts`, `wave28-facilities.test.ts`, `wave12-serving.test.ts`, `wave14-batch-integration.test.ts`, `wave13-assurance-integration.test.ts`, `wave27-canary.test.ts`, `wave26-synthetic.test.ts`.

**Gameplay change.** None. Tariffs are still applied live by the allocator; only historical receipts stop being re-priced.

**Effort.** S, about 1 day.

---

## Batch A: Evaluation evidence and policy (highest payoff; GL)

**Findings.** PH-1 to PH-6, PR-1, PR-2, IH-1 to IH-3, WE-1 to WE-9, MC-1 to MC-5, RI-1 to RI-4, CR-1, CR-2.

**Files.**
- `src/modules/policy-holdouts.ts`
- `src/core/wave11-policy-validation.ts`
- `src/core/wave11-policy-release-validation.ts`
- `src/modules/independent-holdouts.ts`
- `src/modules/workload-evaluation.ts`
- `src/core/workload-evaluation-validation.ts`
- `src/modules/model-challenges.ts`
- `src/core/model-challenges-validation.ts`
- `src/modules/release-identity.ts`
- `src/modules/calibrated-routing.ts`
- `src/core/calibrated-routing-validation.ts`

**New saved fields.**
- On `report.policy`: `qualified: boolean` and `unsafeCeiling: number`, written when the report completes. The migration fills them with today's ceiling.
- On the model: `policyReportId`, set when the policy report completes. The migration fills it from `findPolicyHoldoutReport`.
- On workload, challenge, policy and holdout receipts: a `protocol` id, already stored for most of them. Validators accept it if it is in a `SUPPORTED_EVIDENCE_PROTOCOLS` list rather than only if it equals today's hash (WE-3).

**What the validators become.**
- **Report and run linkage.** The checks that already exist stay: `report.id === 'report-' + run.id`, `completed === required`, the run is complete, the weeks are ordered, and the accepted command is at the start week.
- **Totals reconcile with the saved cases.** For each report kind, `policyHoldoutTotals(report.cases)`, `independentHoldoutTotals(report.cases)`, the workload slice totals and the challenge skill counts must match the saved totals. The case count and ids are checked. The 100 cases are **not** regenerated (PH-6, IH-3, WE-7, MC-4).
- **Admissions.** The stored baseline report id must resolve, be earlier, belong to the same model and be paid. The stored fingerprint is compared with `model.identityFingerprint` (PH-4, WE-1, MC-1, IH-2).
- **`paidPolicyCapabilityBaseline` and `paidBaseline`.** Drop `requiredWork === suite.workCUw` (PH-1, WE-5).
- **`policyHoldoutReport`.** Look up `model.policyReportId` and check the linkage. `policyReleaseRejection` reads `report.policy.qualified` (PR-2).
- **`release-identity`.** Remove the `scoped` state (fixes RI-3, the cache-bypass bug) and use the stored report id.
- **`calibrationBindingRejection`.** Validate each workload report once per pass, either through `rememberFor` on the frozen models slice or by passing a memo. Then compare only stored ids and fingerprints. `decisions()` becomes a consistency check: slice ids, weights summing to 10000, and the route enum (CR-1, CR-2).

**Gameplay change (GL).**
- A policy-trained model whose report was valid when it completed stays commercially usable after policy rules, suite costs or case formulas change. Today such a model silently loses commercial admission in 15 modules, because `policyReleaseRejection` is shared by products, business, agents, batch, assured-api, systems-briefs, canary and others.
- Calibrated routing installs no longer turn stale when workload slices change (calibrated-routing.ts L145).
- Challenge titles already read the saved `passed`, so they do not change.

**Tests.**
- Policy: `wave11-policy-holdouts.test.ts`, `wave11-policy-commercial.test.ts`, `wave11-policy-training.test.ts`, `wave11-progression.test.ts`.
- Holdouts: `wave7-holdouts.test.ts`, `wave7-progression.test.ts`.
- Workload and routing: `workload-evaluation.test.ts`, `workload-evidence-ui.test.tsx`, `calibrated-routing.test.ts`, `evaluation-wall.test.ts`.
- Challenges and systems: `challenge-progression.test.ts`, `research-focus-challenges.test.ts`, `systems-scenarios.test.ts`, `ai-systems-progression.test.ts`.
- Consumers that indirectly depend on these helpers: `wave12-guardrails.test.ts`, `wave14-batch.test.ts`, `wave14-progression.test.ts`, `wave15-progression.test.ts`, `wave27-canary.test.ts`, `wave27-appliance.test.ts`.

**Effort.** M-L, about 4-5 days.

---

## Batch B: Lab (data, training plans, evaluation runs, research projects)

**Findings.** L-1 to L-43, MD-1 to MD-6, RP-1 to RP-4, CU-1 to CU-4, AS-1 to AS-5, AD-1, AD-2, SN-1 to SN-16 (synthetic, because `assertSyntheticTraining` is called from wave2-lab), MR-1, MR-2.

**Files.**
- `src/core/wave2-lab-validation.ts`
- `src/core/model-design-validation.ts`
- `src/core/wave15-replay-validation.ts`
- `src/core/wave17-curriculum-validation.ts`
- `src/core/advanced-skills-validation.ts`
- `src/core/wave26-synthetic-validation.ts`
- `src/core/model-research-validation.ts`
- `src/modules/adapter-bank.ts` (`assertAdapterTrainingPlan` only)

**New saved fields.**
- On `plan`: `nominalFocusWorkCUw`, `focusWorkCUw`, `varianceBps` and `feeCents` (custom design).
- On `project`: `feeCents` (research fee).
- On the revision packet: `qualityGainBps`.
- On the synthetic job: `generationWorkPerMlWeek`, `weeklyStaffCap` and `minimumAccepted`.
- All of them are backfilled by migration from today's formulas.

**What the validators become.**
- The plan is the record. Check enums, bps bounds, `targets <= ceilings`, `requiredMemory >= residentMU > 0`, and `requiredWork === focusWork + replayWork + curriculumWork`.
- Checkpoints must be strictly increasing and end at 10000.
- Identities must be unique (anti-reroll) and lineage must resolve.
- The corpus must use resolvable, owned, prepared packets; its sources must be a subset of theirs, its distinct units no more than the sum of their units, and its rights no greater than theirs.
- Model scores must be within the plan's ceilings, and checkpoint work no more than the work completed.
- **Every evaluation run** needs only `required > 0` and `completed <= required` (L-33).
- Research projects need `required > 0` and the ledger must equal the stored `feeCents`.
- Admission rules are removed from the validator: foundation evidence gate, teacher thresholds, prerequisites at start, synthetic teacher and source eligibility, `validateSyntheticTraining`, `validateAdapterTrainingOption`.

**Gameplay change.** Mostly none: game logic (lab-planner, lab.ts) writes the same values at admission and at checkpoints. One small loosening: a hand-edited save could raise a model's scores up to the plan's ceilings without failing validation. That is acceptable given the target rule.

**Tests.**
- Lab core: `wave2-lab.test.ts`, `wave1-lab.test.ts`, `wave1-integration.test.ts`, `model-development.test.ts`, `model-workspace.test.ts`, `foundation-rights.test.ts`.
- Custom designs and customization: `custom-model-design.test.ts`, `model-design-research-integration.test.ts`, `model-customization.test.ts`, `model-customization-research.test.ts`.
- Replay, curriculum and adapters: `wave15-replay.test.ts`, `wave15-replay-integration.test.ts`, `wave17-curriculum.test.ts`, `wave7-adapters.test.ts`, `wave7-planner.test.ts`.
- Advanced and synthetic: `advanced-skills.test.ts`, `wave26-synthetic.test.ts`, `custom-synthetic-admission.test.ts`.
- Data and research: `wave6-data.test.ts`, `model-research.test.ts`.

**Effort.** L, about 5-7 days. This is the largest batch.

---

## Batch C: Compute, infrastructure, silicon (needs C0)

**Findings.** IN-1 to IN-11, CS-1 to CS-8, FS-1 to FS-6, RL-1 to RL-4, RF-1 to RF-4, HW-1 to HW-16.

**Files.**
- `src/core/wave2-infrastructure-validation.ts`
- `src/core/wave8-costs-validation.ts`
- `src/core/wave28-facilities-validation.ts`
- `src/core/wave8-relocation-validation.ts`
- `src/core/wave8-retrofits-validation.ts`
- `src/core/wave4-hardware-validation.ts`
- `src/modules/compute-pools.ts`, only if IN-4 is done fully (GL; see below)

**New saved fields.**
- `rack.usableCU`, `rack.memoryMU` and `rack.requiredInstallStaff`, for standard racks; custom racks already store `usableCU`.
- `site.stages[i].costCents/requiredWeeks/requiredStaff` and `site.slotsCU`.
- `relocation.stages[i].requiredWeeks/requiredStaff`.
- Facility profile effect bps on the specialization project.
- `hardwareSale.racks/leadWeeks/priceCents/costCents`.

**What the validators become.**
- Stored costs and requirements, with each ledger entry equal to the stored cost.
- Historic cost reports: drop CS-5 (rent equality) and CS-7 (whole-report re-derivation). Keep the cent and work reconciliations that already exist.
- FS-1 compares pool specialization with the project's stored effects.
- Current-week CS-8 is dropped.
- Foundry and slot capacity is checked only for new or queued bookings (AP-10, HW-14).

**Gameplay change (GL, IN-4/IN-10).** If `compute-pools` also switches to the stored rack capacity, existing racks keep the capacity they were bought with when `rackCU` or hardware tables change. Today they silently change. Decide this explicitly. The validator-only fix (compare with stored fields) has no gameplay change.

**Tests.**
- Infrastructure: `wave2-infrastructure.test.ts`, `wave2-receipts.test.ts`, `wave1-resources.test.ts`.
- Costs and placement: `wave8-costs.test.ts`, `wave8-progression.test.ts`, `wave16-placement.test.ts`.
- Relocation and retrofits: `wave8-relocation.test.ts`, `wave8-relocation-custom.test.ts`, `wave16-relocation.test.ts`, `wave8-retrofits.test.ts`.
- Facilities and tariffs: `wave28-facilities.test.ts`, `wave28-tariffs.test.ts`, `wave28-resource-boundary.test.ts`.
- Silicon: `wave28-silicon.test.ts`, `wave4-hardware.test.ts`.
- Capacity and allocation: `snapshot-capacity.test.ts`, `compute-allocation.test.ts`.

**Effort.** M-L, about 4-5 days.

---

## Batch D1: Commercial contracts

**Findings.** CO-1 to CO-19, AP-1 to AP-10, RD-1 to RD-4.

**Files.**
- `src/core/wave3-commerce-validation.ts`
- `src/modules/business.ts` (only `retrievalEvidence` and `businessCredits` signatures)
- `src/core/wave27-appliance-validation.ts`
- `src/core/rival-deals-validation.ts`

**New saved fields.**
- On the contract: `termWeeks`, `slaBps`, `slaPenaltyBps` and `breachLimit`.
- On the retrieval install: `dataStaffPerOrganization`.
- On the rival license: `termWeeks`.

**What the validators become.**
- Contracts and invoices compare with their own stored price and terms. A historic invoice's `grossCents` equals its contract generation's stored `weeklyPriceCents` (CO-18).
- Customer quality gates are admission-only.
- Appliance checks compare with stored contract fields. This also fixes bug 3.

**Gameplay change.** None for game logic. The ledger is written with the same stored values.

**Tests.** `wave3-commerce.test.ts`, `wave5-business.test.ts`, `wave6-evidence.test.ts`, `connected-company-market.test.ts`, `wave27-appliance.test.ts`, `economy-recovery.test.ts`, `rival-deals.test.ts`, `ai-system-accounting.test.ts`.

**Effort.** M, about 2-3 days.

---

## Batch D2: Customer and systems briefs, development plans (GL for systems terms)

**Findings.** CB-1 to CB-5, SB-1 to SB-3, SY-1 to SY-5, DP-1 to DP-5.

**Files.**
- `src/core/customer-brief-validation.ts`
- `src/core/specialist-brief-validation.ts`
- `src/modules/specialist-briefs.ts`
- `src/core/systems-brief-validation.ts`
- `src/modules/systems-briefs.ts`
- `src/core/development-plan-validation.ts`

**New saved fields.**
- On the brief: `feeCents` and `requiredWeeks`.
- On `brief.specialist`: `requirements` and `proofIdentity`. The migration recomputes the proof identity once under the current formula (SB-3, bug 7).

**What the validators become.**
- Signed systems terms are stored, so check shape and bounds only. The canonical re-derivation stays only in `validateSystemsBriefCommand` at acceptance (SY-1).
- Development plan stage fees are stored; the ledger already reconciles them (DP-3).

**Gameplay change (GL).**
- `systemsBriefOfferAvailability` (systems-briefs L72) and `development-projects` L62 keep using canonical terms for *new* offers.
- Already-signed orders and pinned objectives stop being invalidated when brief tables or relationship multipliers change.

**Tests.** `customer-briefs.test.ts`, `gameplay-briefs.test.ts`, `systems-scenarios.test.ts`, `ai-systems-progression.test.ts`, `connected-company-market.test.ts`, `decision-clock.test.ts`, `development-plans.test.ts`, `development-plans-ui.test.tsx`.

**Effort.** M, about 3 days.

---

## Batch E1: Markets, usage, feedback

**Findings.** MK-1 to MK-14, EV-1 to EV-3, FB-1 to FB-10, FR-1 to FR-8, W1-11 to W1-14.

**Files.**
- `src/core/wave2-market-validation.ts`
- `src/modules/retrieval-evidence.ts` (`assertEvidenceCheckUsage`)
- `src/core/wave10-feedback-validation.ts`
- `src/core/wave10-feedback-review-validation.ts`
- `src/core/wave1-validation.ts`

`wave1-validation.ts` is in this batch because its product, contract and market rows belong here. Its staff rows (W1-1 to W1-7) go to batch H, which runs **after** E1 on this one file. If both must run at once, split `wave1-validation.ts` by section first.

**New saved fields.**
- On usage: `meter` (work, tokens, prices).
- On the evidence meter: `checkWorkPerRequest`.
- On the feedback review: `weeklyStaffCap`.

**What the validators become.**
- Drop every current-week re-derivation (bug 4). Keep the sums and reconciliations that already exist: segments sum to the bill, tokens are 0 when nothing ran, credits plus billed equals gross.
- Feedback row counts become sum and bound checks.

**Gameplay change.** None. This batch removes the "cannot open last week's save after a meter tweak" failure.

**Tests.**
- Markets and products: `wave2-market.test.ts`, `wave1-market.test.ts`, `gameplay-markets.test.ts`, `wave18-sessions.test.ts`, `wave12-serving.test.ts`, `product-*-ui.test.tsx`.
- Feedback: `wave10-feedback.test.ts`, `wave10-feedback-review.test.ts`, `wave10-progression.test.ts`.

**Effort.** M, about 3 days.

---

## Batch E2: Release operations and canary (GL for canary)

**Findings.** PRL-1 to PRL-7, RH-1 to RH-11, CN-1 to CN-16.

**Files.**
- `src/core/wave9-releases-validation.ts`
- `src/core/wave9-rehearsals-validation.ts`
- `src/core/wave27-canary-validation.ts`
- `src/modules/release-canary.ts`, for storing decisions

**New saved fields.**
- On the canary: `meter`, `prices`, `qualificationThresholds`, and `decision` on each observation.
- On the release work: `weeklyWorkCap` and `weeklyStaffCap`.

**What the validators become.**
- Outcome counts reconcile with the stored cases or arms. Cases and outcomes are not regenerated (RH-8, CN-3).
- The status sequence is checked against the stored decisions, which removes the O(n²) prefix loop (CN-14).
- The stop code is compared, not the message text (CN-16).

**Gameplay change (GL).**
- `release-canary.ts` L202 stops a running canary when the release identity re-derivation fails. After batch A this only happens on real identity changes.
- Qualified canaries stay qualified when RULES thresholds change.

**Tests.**
- Rehearsals: `wave9-rehearsals.test.ts`, `wave9-progression.test.ts`.
- Prepared releases: `wave9-releases.test.ts`, `wave12-releases.test.ts`, `wave21-release.test.ts`.
- Canary: `wave27-canary.test.ts`, `release-workspace-ui.test.tsx`.

**Effort.** M, about 3 days.

---

## Batch F: Runtime guardrails, assurance, batch inference (GL)

**Findings.** GR-1 to GR-15, RG-1, ASR-1 to ASR-12, BT-1 to BT-17.

**Files.**
- `src/core/wave12-guardrails-validation.ts`
- `src/modules/runtime-guardrails.ts`
- `src/core/wave13-assurance-validation.ts`
- `src/core/wave14-batch-validation.ts`

**New saved fields.**
- On the guardrail install: weekly caps and `checkWorkPerRequest`.
- On the batch scheduler and job: `weeklyStaffCap` and `commercialStaffPerWeek`.
- On the assurance contract: `onboardingWeeklyCap`.

**What the validators become.**
- `job.terms`, contract terms and scheduler requirements are stored (BT-13, BT-16, ASR-10).
- The audit is not regenerated: check its totals against the saved cases once in GR-12. ASR-1 compares only the stored `auditFingerprint`.
- `modelBinding` and `runtimeGuardrailInputsMatch` compare stored model and report ids with the current deployment and routing ids, instead of rebuilding the binding through `policyHoldoutReport` (RG-1, GR-15).

**Gameplay change (GL).**
- A paid guardrail stays active after policy-rule or suite-cost changes. Today `activeRuntimeGuardrail` would silently disable it.
- Assurance qualification no longer flips with buyer thresholds.
- Batch jobs keep their accepted order terms.

**Tests.**
- Guardrails: `wave12-guardrails.test.ts`, `wave12-progression.test.ts`, `wave12-serving.test.ts`, `guardrail-workspace-ui.test.tsx`.
- Assurance: `wave13-assurance.test.ts`, `wave13-assurance-integration.test.ts`, `wave13-progression.test.ts`.
- Batch: `wave14-batch.test.ts`, `wave14-batch-integration.test.ts`, `wave14-progression.test.ts`.

**Effort.** M, about 3-4 days.

---

## Batch G: Agents

**Findings.** AG-1 to AG-14.

**Files.** `src/core/wave3-agents-validation.ts` only.

**New saved fields.** None; `job.terms`, the history and the meters are already stored.

**What the validator becomes.**
- The stage journal is ordered and consecutive; `steps === history.length`; sums equal the job meters.
- Retries, steps and work are within the job's own configuration; the terminal status is consistent with the last stage.
- Invoice and penalty amounts equal `job.terms` fees.
- The approval sequence is consistent (a review stage is needed before an action).
- The full `completeAgentStage` replay (AG-12) and the check of `terms` against the catalogue (AG-4) are removed.

**Gameplay change.** None for live play. Validation becomes less strict about forged-but-plausible histories (medium risk). If that matters, keep the replay behind a debug or strict flag (`strictEngine()` already exists in engine-mode.ts).

**Tests.** `wave3-agents.test.ts`, `wave7-agents.test.ts`, `wave7-progression.test.ts`, `economy-recovery.test.ts`.

**Effort.** M-L, about 3-4 days, because the existing tamper tests for agents are extensive.

---

## Batch H: Campaign and progression

**Findings.** CA-1 to CA-3, SV-1 to SV-4, CP-1 to CP-12, MDy-1 to MDy-6, W1-1 to W1-10.

**Files.**
- `src/core/wave4-campaign-validation.ts`
- `src/core/strategic-variety-validation.ts`
- `src/core/company-progression-validation.ts`
- `src/core/market-dynamics-validation.ts`
- `src/modules/progression-state.ts` (`companyWorldId` is only used at initialization; the validator reads the stored world)
- `src/core/wave1-validation.ts`, in staff sections W1-1 to W1-10, **after E1**

**New saved fields.**
- On the ending, chapter selection and achievement, and ambition: `requiredWeeks`.
- On proof rows: `met` or `qualified` flags.
- On the campaign: `foundingKnowledge`.
- On the team specialty: `thresholdWeeks`.

**What the validators become.**
- Streaks are no longer than the history and the stored required weeks.
- Proof rows are consecutive and carry stored flags; criteria are not re-run.
- `worldId` resolves (CP-5, bug 8).
- Experiment terms are stored and the ledger matches them.
- Rival campaign fields are stored and checked against enums.

**Gameplay change (GL, small).** Endings, chapters and ambitions earned under older thresholds stay earned. Streak progress continues to use current criteria for *new* rows.

**Tests.**
- Campaign: `wave4-campaign.test.ts`, `wave5-frontier.test.ts`, `campaign-origins.test.ts`.
- Chapters and progression: `strategic-variety.test.ts`, `company-progression.test.ts`, `studio-research-program-flow.test.ts`.
- Markets and rivals: `market-dynamics.test.ts`, `rival-systems.test.ts`.
- Staff: `staff-careers.test.ts`, `passive-workforce.test.ts`, `founding-runway.test.ts`.

**Effort.** M, about 2-3 days.

---

## Batch I: Content validator and queued command shapes

**Findings.** CT-1 to CT-12, CMD-1.

**Files.** `src/content/validate.ts`, `src/core/command-shape.ts`.

**What changes.** Required subsets instead of exact sets and counts; unique ids; acyclic research graph, which already exists. Drop `rackCU === 8U` and `recruitment === 5 x weekly`. Queued commands go through `isKnownOrRetired`.

**Gameplay change.** None. This unblocks adding research, hardware, roles, stages and roadmap waves.

**Tests.** `wave0.test.ts`, `wave2-infrastructure.test.ts`, `model-customization-research.test.ts`, `command-isolation.test.ts`.

**Effort.** S, about 1 day.

---

## The 10 findings that most block changing balance numbers

These are ranked by how many saves break when a typical number changes, and whether game logic also stops counting the evidence.

1. **L-33 + PH-1 + WE-5: evaluation suite cost equality.** Changing any suite's work or staff invalidates every saved run (wave2-lab L329). Through the shared helpers it also makes all paid baselines stop counting for policy holdouts, workload admission, replay and curriculum, chips, batch and release identity.
2. **L-15 / L-23 / L-31: training plans and model outcomes re-derived.** This covers TRAINING_RECIPES, TRAINING_PROFILES, TRAINING_WORKSPACES, SPARSE_DESIGN, FAMILY_DESIGNS and the training formula. Touching any recipe, profile or workspace number invalidates every trained model.
3. **FT-1 + CS-5 + FR-1/FR-2 (and GR-6, ASR-5, BT-1, SN-2, RH-3, CN-4, HW-2): historic tariff receipts must equal today's rent and hardware rates.** Changing cloud rent or any hardware price or multiplier breaks every work receipt in eight systems.
4. **IN-1 / IN-4 / IN-6 / IN-8: rack price, capacity, memory, delivery time and stage costs must equal today's `content.infrastructure` and hardware tables.** For capacity, the live game also reads today's table.
5. **PH-3 / PR-2 / RG-1: policy holdout reports re-derived and the ceiling re-applied.** Any policy rule change revokes commercial admission across 15 modules and silently disables paid guardrails.
6. **SY-1 / DP-2: signed systems brief terms re-derived** from the seed, the brief table and relationship multipliers.
7. **CO-10 / CO-12 / CO-13 / CO-16 / CO-18: commercial contracts and historic invoices must equal today's catalogue** (prices, SLA, term weeks, workload formula).
8. **AG-4 / AG-12: agent job terms must equal today's order, and the stage history is replayed against today's stage costs.**
9. **BT-13 / BT-16 and ASR-10: batch order and assurance contract terms must equal today's catalogue.** These are the same pattern as 7.
10. **V-1 + the current-week market re-derivations MK-3/4/7/8/10/11/12 (bug 4).** Any content version bump rejects every save. Without a bump, any meter formula tweak rejects last week's usage on load.

Close behind: L-38 (research project costs), MR-1 (architecture research quote), HW-9 (chip production terms), CB-3/CB-5 (brief fee and weeks), SB-3 (specialist proof id), CP-5 (world modulo), IH-3 (agent order modulo).

## The 10 findings that cost the most validation time (estimated by reading the code; not profiled)

1. **PH-3 / PH-6 / RI-3: 100-case policy report re-derivation.** It is called per policy report, per referenced model (PR-1), per guardrail route model, per batch job, and per release identity. In release identity the cache is always bypassed (bug 1).
2. **CS-7 + CS-1/FS-1: whole compute-cost report re-derived and deep-compared.** This runs for every company × `historyWeeks` report, plus a profile check per pool.
3. **AG-12: full agent job replay** for every job and stage, with `structuredClone` per job.
4. **CR-1 / WE-6 / WE-7: workload report re-derivation, 4-5 times per calibrated binding.** Bindings appear in routing installs, guardrail bindings (GR-2) and captured rehearsal configurations (RH-2). Each pass regenerates cases twice and rescans all reports for the admission baseline.
5. **IH-3: 100 agent simulations per independent holdout report.**
6. **CN-3 / CN-14: canary outcomes regenerated** per observation × arm × segment, plus `automaticCanaryDecision` on every observation prefix (O(n²)).
7. **GR-12 + ASR-1: runtime guardrail audit regenerated**, then regenerated again per assurance qualification.
8. **L-20 / L-21 / L-31 + RP-2/3, CU-3/4, AS-2/3: corpus, identity and receipt hashes plus training outcomes, per training run and per model.**
9. **RH-8: rehearsal outcome case bank regenerated per completed arm.**
10. **MC-3 / MC-4 / SY-1 / SY-2 / DP-3: challenge cases, systems brief terms (relationship-history scan) and the full design forecast per development plan step.**

Also, the current-week market meters (MK-*) and `getComputePools` (IN-11, CS-8) are recomputed every validation.

These are reading-based estimates. The batch 0 timing test should confirm the order before batches A, C and G are scheduled. I expect A plus the CS-7 part of C to remove most of the "half the time spent hashing" mentioned in the brief: policy and holdout case lists and fingerprints are the main `canonicalStateHash` users.

---

## Effort, overall

The inventory rates 343 rows as S, 60 as M and 1 as L, but rows in the same batch share most of the work. Per batch:

| Batch | Days |
|---|---|
| 0 | 3-4 |
| C0 | 1 |
| A | 4-5 |
| B | 5-7 |
| C | 4-5 |
| D1 | 2-3 |
| D2 | 3 |
| E1 | 3 |
| E2 | 3 |
| F | 3-4 |
| G | 3-4 |
| H | 2-3 |
| I | 1 |
| **Total** | **about 37-48 engineer-days** |

That includes rewriting tamper tests, which is probably 30-40% of the effort. With four independent workers after batch 0, expect about 3-4 calendar weeks, plus 1 week for batch 0 and integration. The riskiest parts are:
- the migrations that backfill stored fields for existing saves;
- deciding, per GL item, whether old evidence should keep counting. The plan assumes yes everywhere.
