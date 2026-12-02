# Bugs and latent defects found during the validator audit

This is a copy of the last section of INVENTORY.md. Line numbers are from when each file was read.


1. **`modules/release-identity.ts` `evaluatedReleaseIdentityReason` L23-26: the cache is always bypassed.** It builds a new `scoped` state whose `models` object is not deep-frozen. `policyHoldoutReport` → `rememberFor` (canonical.ts) only caches deep-frozen records, so for policy-trained models the full 100-case policy report is re-derived on every call. Callers are canary (x2 per canary per validation), appliance, `getEvaluatedReleaseIdentity` and live canary checks.
2. **Two sources of truth for the same suite numbers.**
   - The basic suite: `content.evaluation` (catalog.ts L67: workCUw 2e9, cases 20) and `EVALUATION_SUITES[0]` (wave2-lab.ts L101: 2U, 20). wave1-validation L148 uses `content.evaluation.cases`; wave2-lab-validation L335 uses `EVALUATION_SUITES`.
   - Independent holdouts: an inline literal `4 * U` in EVALUATION_SUITES (wave2-lab.ts L105) and `INDEPENDENT_HOLDOUT_RULES.workCUw` (wave7-holdouts.ts L9).
   
   Each run is checked against **both** (wave2-lab L329 and independent-holdouts L111). Changing only one copy of either number makes every save with such a run invalid.
3. **`wave3-agents-validation.ts` L86** checks the intake fee against `definition.setupCents` rather than the frozen `job.terms.setupCents`. It only works today because L79 forces `terms === definition`. The same pattern appears in:
   - `wave8-retrofits-validation.ts` L56-57 (`d.purchaseCents` instead of `project.purchaseCents`)
   - `wave8-relocation-validation.ts` L51 (`RULES.feeCents` instead of `project.paidCents`)
   - `wave27-appliance-validation.ts` L81/L85/L94/L108 (`BUYER.licenseSetupCents` and `COMMERCE_RULES.licenseDeliveryStaff` instead of the contract's stored fields)
   - `wave14-batch-validation.ts` L345-348 (`order` instead of `job.terms`)
   
   These will silently become wrong if only the T check is removed, so fix them in the same change.
4. **`wave2-market-validation.ts` current-week re-derivations (MK-3/4/7/8/10/11/12, EV-3) run on load.** A save made on build N and opened on build N+1 with any meter or formula tweak is rejected with "Token meter differs ..." even when the content version did not change. This is the clearest form of problem (1) in the brief.
5. **`wave27-appliance-validation.ts` L29 and `wave4-hardware-validation.ts` L272** contain `check(true, '... unavailable in this content version.')`. These are dead feature gates that never fire, so they are misleading.
6. **`modules/synthetic-evidence.ts` `syntheticSourceReason` L79** uses the global `CONTENT.starterData` instead of the `content` argument the caller passes in. This is inconsistent with the other checks when a test passes custom content.
7. **`specialistBriefProofId` (specialist-briefs.ts L340-345)** hashes values derived from current rules into an *immutable* posted-fact id. Game logic posts the fact, and the validator re-derives the id from current rules. Any change to SPECIALIST_BRIEF_RULES or the request meter therefore orphans the posted proof ("missing its immutable delivery proof"), even though nothing was tampered with.
8. **`companyWorldId` (progression-state.ts L7-9)** uses `hash % COMPANY_WORLD_IDS.length`. Adding a world changes the world of most existing seeds, and company-progression-validation L108 then rejects those saves.
9. **`IH-3`**: independent holdout case *i* uses `AGENT_ORDERS[i % AGENT_ORDERS.length]`. Adding an agent order changes every reserved case of every saved holdout report, so those saves become invalid.
10. **`wave27-canary-validation.ts` L235-237** compares the stop *message text* with a re-run decision. Rewording a message breaks saves that contain a stopped canary.
11. **Performance, not correctness:**
    - `calibrationBindingRejection` calls `workloadReportRejection` and then `getPaidWorkloadReport`, which calls `workloadReportRejection` again. That is 2x redundant work per report.
    - `wave13-assurance` re-runs `runtimeGuardrailAudit`, which `wave12` already checked.
    - `wave27-canary` L198 re-runs `automaticCanaryDecision` on every prefix, which is O(n²).
    - The foundry booking checks (appliance L128, hardware L304) are O(n²).
