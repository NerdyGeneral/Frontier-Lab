# Validator inventory: checks that tie saved records to today's content or formulas

Read-only audit of this repository at version 1.0.0-alpha.1. Line numbers are from when each file was read. Other people were editing the checkout during the audit, so search by **function name** first and use the line number only as a hint.

Two files changed while I was reading them:
- `src/core/canonical.ts` gained `canonicalEqual`. Most validators now use it in their `same()` helpers instead of hash equality.
- `src/core/validation.ts` changed the crisis and loan checks while this audit was running. They now use bounds (see V-2 and V-3).

## Kinds

- **T (table equality):** a saved field must equal a current content or rule constant, or a value computed from one. This includes current thresholds applied again to evidence that was already saved.
- **R (re-derivation):** a saved record must equal the output of running a generator, formula or eligibility rule again today. This includes fingerprints of other records that are computed by a formula.
- **X (exact id set or count):** content or state must contain exactly a hard-coded set or number of ids, or an id must still exist in today's catalogue (so removing content breaks saves).
- **H (history coupling):** any other link to history, such as literal research ids, hash modulo the catalogue length, message text compared for equality, or two sources of truth for the same number.

## Columns

- **Eff:** effort to fix, S/M/L.
- **Risk:** how much gameplay changes. *none* means the fix only stops breaking saves. *low* or *med* means some evidence that used to be rejected would now count, or some live game logic changes.
- **Hot:** how often the check runs during one `validateState` call. Every check also runs each week in `advanceWeek` (engine.ts L316/L361) and on load (snapshot.ts L57/L103).
- **GL (game logic):** whether a game rule also depends on the same comparison. *val-only* means only validators use it.

The fix column says what the validator should check instead: shape, bounds, consistency with other saved records, or a value stored at the time. It also says whether a new saved field is needed (**new:**) or the field already exists (**stored**).

## Summary

Each row is one finding with one fix. A row can cover a family of related lines in the same function.

**406 findings in total.** Counted by the first kind listed in each row:

| Kind | Count | Rows that also mention the kind (for example "R/T" counts for both) |
|---|---|---|
| T: table equality | **199** | 227 |
| R: re-derivation | **153** | 163 |
| X: exact id set or count | **34** | 39 |
| H: history coupling | **20** | 29 |
| **Total** | **406** | |

By file, counted by primary kind (generated from the rows below with awk):

| File (ID prefix) | Rows | T | R | X | H |
|---|---|---|---|---|---|
| core/validation.ts (V) | 4 | 2 | 0 | 1 | 1 |
| core/wave1-validation.ts (W1) | 14 | 11 | 0 | 2 | 1 |
| core/wave2-lab-validation.ts (L) | 43 | 22 | 16 | 3 | 2 |
| modules/independent-holdouts.ts (IH) | 3 | 1 | 2 | 0 | 0 |
| wave11-policy-validation + modules/policy-holdouts.ts (PH) | 6 | 3 | 2 | 0 | 1 |
| core/wave11-policy-release-validation.ts (PR) | 2 | 1 | 1 | 0 | 0 |
| workload-evaluation (validation + module) (WE) | 9 | 3 | 6 | 0 | 0 |
| model-challenges (validation + module) (MC) | 5 | 1 | 4 | 0 | 0 |
| specialist briefs (validation + module) (SB) | 3 | 1 | 1 | 0 | 1 |
| core/customer-brief-validation.ts (CB) | 5 | 3 | 0 | 1 | 1 |
| core/wave4-campaign-validation.ts (CA) | 3 | 2 | 1 | 0 | 0 |
| core/rival-deals-validation.ts (RD) | 4 | 4 | 0 | 0 | 0 |
| core/model-design-validation.ts (MD) | 6 | 1 | 4 | 0 | 1 |
| core/wave15-replay-validation.ts (RP) | 4 | 1 | 3 | 0 | 0 |
| core/wave17-curriculum-validation.ts (CU) | 4 | 2 | 2 | 0 | 0 |
| calibrated-routing (validation + module) (CR) | 2 | 0 | 2 | 0 | 0 |
| core/market-dynamics-validation.ts (MDy) | 6 | 2 | 3 | 0 | 1 |
| core/advanced-skills-validation.ts (AS) | 5 | 2 | 3 | 0 | 0 |
| core/wave8-retrofits-validation.ts (RF) | 4 | 3 | 0 | 1 | 0 |
| core/model-research-validation.ts (MR) | 2 | 1 | 0 | 1 | 0 |
| systems briefs (validation + module) (SY) | 5 | 1 | 4 | 0 | 0 |
| core/wave8-relocation-validation.ts (RL) | 4 | 3 | 1 | 0 | 0 |
| core/strategic-variety-validation.ts (SV) | 4 | 3 | 0 | 1 | 0 |
| core/wave2-infrastructure-validation.ts (IN) | 11 | 8 | 2 | 1 | 0 |
| core/wave4-research-validation.ts (RS) | 8 | 5 | 2 | 1 | 0 |
| core/wave27-appliance-validation.ts (AP) | 10 | 7 | 2 | 1 | 0 |
| core/wave10-feedback-review-validation.ts (FR) | 8 | 6 | 2 | 0 | 0 |
| core/wave9-releases-validation.ts (PRL) | 7 | 6 | 0 | 0 | 1 |
| core/wave28-facilities-validation.ts (FS) | 6 | 4 | 1 | 1 | 0 |
| core/company-progression-validation.ts (CP) | 12 | 3 | 6 | 1 | 2 |
| core/wave2-market-validation.ts (MK) | 14 | 5 | 7 | 1 | 1 |
| modules/retrieval-evidence.ts (assertEvidenceCheckUsage) (EV) | 3 | 1 | 2 | 0 | 0 |
| core/wave10-feedback-validation.ts (FB) | 10 | 6 | 3 | 1 | 0 |
| core/wave3-commerce-validation.ts + modules/business.ts (CO) | 19 | 10 | 7 | 1 | 1 |
| core/wave3-agents-validation.ts (AG) | 14 | 6 | 6 | 1 | 1 |
| core/wave27-canary-validation.ts (CN) | 16 | 6 | 9 | 0 | 1 |
| modules/release-identity.ts (RI) | 4 | 1 | 3 | 0 | 0 |
| modules/facility-tariffs.ts (FT) | 1 | 1 | 0 | 0 | 0 |
| core/wave8-costs-validation.ts (CS) | 8 | 4 | 4 | 0 | 0 |
| core/wave12-guardrails-validation.ts (GR) | 15 | 7 | 8 | 0 | 0 |
| modules/runtime-guardrails.ts (RG) | 1 | 0 | 1 | 0 | 0 |
| core/wave13-assurance-validation.ts (ASR) | 12 | 6 | 6 | 0 | 0 |
| core/wave4-hardware-validation.ts (HW) | 16 | 8 | 5 | 2 | 1 |
| core/wave14-batch-validation.ts (BT) | 17 | 11 | 6 | 0 | 0 |
| core/wave26-synthetic-validation.ts + modules/synthetic-* (SN) | 16 | 7 | 6 | 1 | 2 |
| modules/adapter-bank.ts (AD) | 2 | 0 | 2 | 0 | 0 |
| core/wave9-rehearsals-validation.ts (RH) | 11 | 4 | 6 | 1 | 0 |
| core/development-plan-validation.ts (DP) | 5 | 2 | 2 | 1 | 0 |
| content/validate.ts (CT) | 12 | 2 | 0 | 9 | 1 |
| core/command-shape.ts (CMD) | 1 | 0 | 0 | 1 | 0 |

About 60 rows are bound checks against content limits, such as `<= RULES.maximumHistory`. They only break saves when a limit is lowered. They are cheap to fix, but they are not what stops balance changes. The findings that do block balance changes are ranked in PLAN.md.

## Method and coverage

**Read in full, line by line:**
- Every validator that `validateState` calls (`src/core/validation.ts` L76-217): all 43 `src/core/*-validation.ts` files, `src/core/validation.ts` and `src/content/validate.ts`.
- The validators those call: `assertCustomerBriefState`, `assertSpecialistBrief`, `assertModelDesignInheritance`/`assertCustomTrainingRun`, `assertTrainingReplay`, `assertTrainingCurriculum`, `assertSyntheticTraining`, `assertWave11PolicyHoldouts`, `assertCanaryUsage`, `assertRuntimeGuardrailUsage`, `assertFacilityPoolSpecialization`, `assertCalibratedRoutingBinding`.
- Validator files read: workload-evaluation, model-challenges, specialist-brief, wave11-policy(-release), wave4-campaign, customer-brief, rival-deals, model-design, wave15-replay, calibrated-routing, market-dynamics, advanced-skills, wave8-retrofits, wave17-curriculum, model-research, systems-brief, wave8-relocation, strategic-variety, wave2-infrastructure, wave4-research, wave27-appliance, wave10-feedback-review, wave9-releases, wave28-facilities, company-progression, wave2-market, wave10-feedback, wave3-commerce, wave3-agents, wave27-canary, wave8-costs, wave12-guardrails, wave13-assurance, wave4-hardware, wave14-batch, wave2-lab, wave1, development-plan, wave26-synthetic, wave9-rehearsals.
- Module files read in full: `src/modules/policy-holdouts.ts`, `src/modules/model-challenges.ts`, `src/modules/workload-evaluation.ts`, `src/modules/specialist-briefs.ts`, `src/modules/independent-holdouts.ts`, `src/modules/release-identity.ts`, `src/core/canonical.ts`.

**Read only the relevant function** (located by grep, about 10-40 lines each). I checked whether each function returns saved data or derives new data, and did not trace them further:
`rackSalePrice`, `licenseRoyalty`, `rivalRackFactIds`, `rivalLicenseFactIds` (rival-deals); `qualifiesForEnding`, `advanceCampaignProgress` (campaign-progress); `ENDING_RULES`; `calibrationBindingRejection`, `measuredRows` (calibrated-routing); `rivalTacticFor`, `rivalCampaignPriceTarget`, `rivalSystemsFocus`; `createSystemsBriefTerms`, `createConnectedSystemsBriefTerms`, `isCanonicalSystemsBriefTerms`, `systemsBriefRequirements`, `systemsBriefReport`, `systemsBriefProofId`; `modelResearchQuoteForLevel`; `facilityRetrofitResearchReady`; `facilityPoolSpecialization`, `getFacilitySpecializationAtWeek`; `companyWorldId`; `researchModelFingerprint`, `getResearchProgramLevel`, `createResearchExperimentTerms`; `assertProductWorkloadReceipt`, `productRetirementObligationReason`; `assertEvidenceCheckUsage`, `measuredEvidence` (retrieval-evidence); `commercialWorkloadProofId`, `retrievalEvidence`, `getModelCommerceRights`, `businessCredits`, `outsideBusinessOrganizations` (business); `inheritedModelRights`, `modelWorkBps`, `hasCapabilityEvaluation` (model-runtime); `validatedFacilityRate`, `assertFacilityTariffGrant` (facility-tariffs); `modelBinding`, `runtimeGuardrailInputsMatch`, `activeRuntimeGuardrail`, `runtimeGuardrailRolloutMemory`, `runtimeGuardrailAudit` (first 15 lines); `qualifiedChipYieldBps`, `chipParentFingerprint`; `chipProductionTerms`, `HARDWARE_BUYERS`; `validateSyntheticTraining`, `createSyntheticTrainingReceipt`, `syntheticTeacherReason`, `syntheticSourceReason`, `paidSyntheticTeacherReport`, `syntheticGenerationTerms`; `assertAdapterTrainingPlan`; `developmentObjectiveProofId`, `developmentArchiveProofId`, `isDevelopmentProjectObjective`; `EVALUATION_SUITES`, `INDEPENDENT_HOLDOUT_RULES`.

**Not opened:** these helpers are named in the rows below by what their name and call site show. Where a row depends on one, its "Depends on" cell names it and should be treated as *unverified* in detail:
`getCorpusEvidence`, `expectedTrainingOutcome`, `trainingIdentity`/`ordinaryTrainingIdentity` (lab-planner); `createTrainingReplayReceipt`, `replayAdmissionIdentity`, `createTrainingCurriculumReceipt`; `buildCustomTrainingPlan`, `modelDesignRejection`, `getModelDesignForecast`; `advancedTrainingOutcome`, `getAdvancedCorpusEvidence`; `variantModel`; `privateApplianceConfiguration`; `feedbackReviewTerms`, `feedbackDataPacket`, `feedbackStudyFingerprint`, `feedbackRowCounts`; `releaseModelFingerprint`, `releaseRehearsalOutcomes`, `eligibleModel`, `requestMeter`; `observedCanaryOutcomes`, `automaticCanaryDecision`, `assessCanary`, `canaryWorkloadMeasure`; `calculateComputeCostReport`, `getComputePools`, `getInfrastructureBaseCost`, `getPoolMultiplierBps`, `getPoolWorkCapacityCU`, `getPoolWorkCostRate`, `getRackCapacity`, `getInstalledOwnedCU`; `measureCapturedCalibration`, `capturedCalibrationService`, `measuredRuntimeGuardrailUsage`; `assuranceMeter`, `assuranceAuditQualifies`, `assuranceServingRequest`, `assuranceInvoiceAmount`; `batchMeter`, `batchServingRequest`, `batchInvoiceAmount`; `chipDesignValues`, `chipPrototypeValues`, `getHistoricalPoolTrainingMultiplier`; `syntheticAudit`, `syntheticDataPacket`, `syntheticRights`; `agentStageNeeds`, `completeAgentStage`, `createAgentRecovery`, `agentMeetsOrder`, `agentEvidenceKey`; `productRequestMeter`, `productWorkloadMeasure`, `productBehaviorMeter`, `executionErrorBps`, `sessionExchanges`; `captureCompanyAmbitionWeek`, `connectedChapterCriteria`, `companyAmbitionCriteria`, `researchExperimentChecks`; `createDeduplicationReceipt`, `trainingDeduplicationReceipt`, `dataProcessingProfile`, `policyDataProvenance`, `createPolicyTrainingReceipt`, `plannerTarget`; `preparationTerms`; `getSystemsClientRelationships`.

All of these are pure functions of the model, the content and the state. Every row that depends on them compares a saved value with their output, so each such row is a re-derivation (R) no matter what the helper does inside.

**Searches used for completeness** (run against `src/core/*-validation.ts`, `src/modules`, `src/content/validate.ts`):
- `grep -h "^import" src/core/*-validation.ts`: every content table and helper each validator imports. All content imports were followed to their use sites.
- `grep -rn "assert\w*State(\|assertWave11PolicyHoldouts\|assertSpecialistBrief" src`: the call tree under `validateState` (nested validators such as independent-holdouts and wave11-policy are called from `wave2-lab-validation.ts` L348-349).
- `grep -rln "\b<helper>\b" src/modules src/core | grep -v validation`, for each re-derivation helper: which helpers game logic also uses (the GL column).
- `grep -n "validateState\|validateContent" src/core src/persistence`: when validation runs (engine.ts L182/196/316/328/353/361, snapshot.ts L57/79/103).
- `grep -rlE "<system keyword>" tests`: test mapping for PLAN.md.

**Not covered:**
- `src/core/command-shape.ts` was grepped for its imports only (1 row below).
- The UI and `src/core/studio-*.ts` are not validators.
- No tests or profiling were run, as instructed, so the cost (Hot) column is estimated by reading the code.
- The kind counts were made by counting the Kind column with awk: `grep -E '^\| [A-Za-z0-9]+-[0-9]+ \|' INVENTORY.md | awk -F'|' '{print $4}'`. The primary kind is the first one listed in the cell.

---

## src/core/validation.ts (`validateState`)

| ID | Lines | Kind | Compared (saved vs now) | Depends on | GL | Fix | Eff | Risk | Hot |
|---|---|---|---|---|---|---|---|---|---|
| V-1 | 81 | H | `state.contentVersion === content.version`. Any content bump rejects every save; snapshot.ts L102 does the same on import. | `content.version` | yes (snapshot import) | Treat `contentVersion` as provenance. Accept any version up to the current one and list migrations; the item-level fixes below are what make that safe. | M | med (old saves load under new rules, which is the goal) | once |
| V-2 | 97-99 | T | Crisis `deadlineWeek === sinceWeek + CRISIS_WEEKS`. **Changed during this audit**: it now checks `sinceWeek < deadline <= sinceWeek + MAX_CRISIS_WEEKS(52)`. | `cash-crisis.ts` CRISIS_WEEKS | `cash-crisis.ts` creates it | Done in the working tree; keep the bounds. Confirm that `bankruptWeek >= deadlineWeek` still holds. | S | none | per company |
| V-3 | 105-109 | T | Loan `remaining <= ceil(principal * LOAN_REPAYMENT_PERCENT / 100)`. **Changed during this audit**: it now checks `remaining <= principal * 3`. | LOAN_REPAYMENT_PERCENT | `cash-crisis.ts` L61 | Better: store `loan.totalRepayableCents` (**new**) when the loan is taken, then check `remaining <= totalRepayable` and `totalRepayable <= principal * 3`. | S | none | per company |
| V-4 | 150-151 | X | Completed and active research ids must exist in `content.research`. | `content.research` | yes | Keep id resolution, but resolve through a "retired research ids" list so that removing a program does not break saves. | S | none | once |

## src/core/wave1-validation.ts (`assertWave1State`)

| ID | Lines | Kind | Compared | Depends on | GL | Fix | Eff | Risk | Hot |
|---|---|---|---|---|---|---|---|---|---|
| W1-1 | 50 | X | `origin` must be a key of CAMPAIGN_ORIGINS | campaign-origins | yes | Use a retired-ids registry | S | none | once |
| W1-2 | 57 | T | Every `CAMPAIGN_ORIGINS[origin].knowledge` id must be in completed research. Adding founding knowledge breaks old saves. | campaign-origins | creation only | Store `campaign.foundingKnowledge` (**new**) at creation and check it is a subset of completed research | S | none | once |
| W1-3 | 67,71 | T | `productiveWeeks <= / === TEAM_SPECIALTY_WEEKS` | staff-careers | yes | Check bounds `>= 1` and that `specialty.week > lastProductiveWeek`; store `thresholdWeeks` (**new**) on the specialty | S | none | per role |
| W1-4 | 84 | H | Literal `'R16'` gate re-applied to hardware hires | – | yes (hire) | This is an admission rule; drop it or accept any hire made before the rule existed | S | low | per staff |
| W1-5 | 88 | T | A founding employee's role must be in `CAMPAIGN_ORIGINS[origin].crew` | campaign-origins | creation | Require scenario staff to be hired in week 0 by the player company | S | none | per staff |
| W1-6 | 90 | T | `readyWeek === hiredWeek + content.staff[role].onboardingWeeks` | content.staff | hire | **stored** `readyWeek`; check `readyWeek >= hiredWeek` and `<= hiredWeek + 52` | S | none | per staff |
| W1-7 | 96-99 | T | Career experience bounds use MAX_WEEKLY_EXPERIENCE and MAX_SPECIALIST_WEEKLY_EXPERIENCE; `careerLevel()` | staff-careers | yes | Check `lastEarned <= experience` and that `earnedWeek` is ordered; drop the per-week rate cap | S | low | per staff |
| W1-8 | 130 | X | `recipeId` must exist in TRAINING_RECIPES | wave2-lab | yes | Retired-ids registry | S | none | per run |
| W1-9 | 148-149 | T/H | `cases.length === EVALUATION_SUITES[suite].cases` or `content.evaluation.cases`. These are two sources of truth for the basic suite (see bugs). | wave2-lab, catalog | report creation | `cases.length` in 1..1000; `passedCases` already reconciles | S | none | per report |
| W1-10 | 154 | T | `basicChatEligible` recomputed from `content.firstSale.minConversationBps/minReliabilityBps` | catalog | lab-evaluation sets it | **stored** flag; check it is a boolean and false for non-capability suites | S | low | per report |
| W1-11 | 183 | T | Contract price `>= content.firstSale.minPriceCents` and `<=` literal 10000/100000; allowance `>= minAllowance` and `<=` 500/5000; `creditBps === 10000` | catalog | command | Use hard limits (`>= 1`, safe integer); check `creditBps <= 10000` | S | none | per product |
| W1-12 | 203 | T | `waitlistRemaining <= content.opening.waitlist` | catalog | yes | Store `markets.initialWaitlist` (**new**) or drop the check | S | none | once |
| W1-13 | 213 | T | Legacy trial falls back to `content.firstSale.trialWork` when `workPerAccount` is missing | catalog | yes | Migrate `workPerAccount` onto every trial; then check `requiredWork === count * workPerAccount` | S | none | per trial |
| W1-14 | 217 | T | Customers plus trials must be `<= segment.population` | MARKET_SEGMENTS | yes (acquisition) | Live capacity rule only; the validator checks a hard maximum. If populations shrink, existing customers churn instead of breaking the save. | M | low | per segment |

## src/core/wave2-lab-validation.ts (`assertWave2LabState`)

| ID | Lines | Kind | Compared | Depends on | GL | Fix | Eff | Risk | Hot |
|---|---|---|---|---|---|---|---|---|---|
| L-1 | 54-55 | R | `packet.policy === policyDataProvenance(catalogId)` | wave11-policy | purchase | Check shape and that `catalogId` resolves | S | none | per packet |
| L-2 | 57 | T | `rawUnits === POLICY_DATA_RULES.rawUnits` | wave11-policy | purchase | `rawUnits > 0` and equal to the parent's | S | none | per packet |
| L-3 | 64 | T | Policy preparation `requiredStaff === POLICY_DATA_RULES.preparationStaff` | wave11-policy | admission | `requiredStaff > 0` | S | none | per packet |
| L-4 | 84 | R | Revision quality `=== min(9500, parent + 1000)` | formula | lab-data curate | Store `qualityGainBps` (**new**); check `parent <= quality <= 10000` | S | none | per revision |
| L-5 | 89 | R | Dedup receipt `=== createDeduplicationReceipt(parent, rollout)` | data-quality | yes | Check shape, `0 < reductionBps <= 10000`, and that the rollout resolves | S | none | per revision |
| L-6 | 104-108 | T | Purchased packet raw/quality/coverage/rights/behavior/broad `===` DATA_CATALOG edition (catalogue copied into the record) | wave2-lab | purchase | **stored** packet; check bounds and that `catalogId` resolves | S | none | per packet |
| L-7 | 122 | T | Curation `requiredStaff === 3*U` (literal) | – | admission | `> 0` | S | none | per job |
| L-8 | 126 | R | Dedup `requiredStaff === dataProcessingProfile(source)` | data-quality | admission | `> 0` | S | none | per job |
| L-9 | 132 | T | Prepare `requiredStaff === catalog.preparationStaff ?? content.preparation.staffWeeks` | wave2-lab, catalog | admission (lab-data preparationTerms) | `> 0` | S | none | per job |
| L-10 | 139 | X | Recipe must exist | TRAINING_RECIPES | yes | Retired-ids registry | S | none | per run |
| L-11 | 143 | T | Legacy opening run `=== content.firstTraining.workCUw / content.firstSale.trainingMemory` | catalog | – | `> 0` | S | none | per legacy run |
| L-12 | 149-150 | T | `plan.recipeName/kind/family === recipe` | TRAINING_RECIPES | admission | **stored**; check kind enum and family enum | S | none | per run |
| L-13 | 152,227 | T | `plan.ceilings === FAMILY_DESIGNS[family].ceilings` (or the base design) | wave2-lab | admission | **stored**; check bps bounds | S | none | per run |
| L-14 | 160-164 | R | `plan.residentMU` and `run.requiredMemory` recomputed (SPARSE_DESIGN.residentMemoryBps, TRAINING_WORKSPACES.memoryBps, x3/x2) | wave4-research, model-designs | admission | **stored**; check `requiredMemory >= residentMU > 0` | S | none | per run |
| L-15 | 168-193 | R | `run.requiredWork` recomputed: recipe.workCUw × profile.workMultiplierBps × 0.75 (R4) × SPARSE_DESIGN.workBps × workspace.workBps − dedup + replay + curriculum. This also produces `nominalFocusWorkCUw`/`focusWorkCUw`, which are passed into the replay and curriculum validators. | TRAINING_RECIPES, TRAINING_PROFILES, TRAINING_WORKSPACES, SPARSE_DESIGN | lab-planner buildTrainingPlan | Store `plan.nominalFocusWorkCUw` and `plan.focusWorkCUw` (**new**; replay and curriculum receipts already store copies); check `requiredWork === focusWork + replay.replayWorkCUw + curriculum.replayWorkCUw` | M | none | per run |
| L-16 | 170 | H | `plan.methods` must be in a literal list (R3, R4, R14, R2A, R4B, R4C, ...) | – | admission | Check that each id resolves in research and the company had it at `startedWeek` | S | none | per run |
| L-17 | 184-185 | R | `plan.deduplication === trainingDeduplicationReceipt(packets, required)` | data-quality | admission | **stored**; check `savedWorkCUw <= nominal` | S | none | per run |
| L-18 | 193-194 | T | `requiredEvidence === recipe.relevantUnits * U`; `preparationRequired === recipe.preparationStaff` | TRAINING_RECIPES | admission | **stored**; `>= 0` | S | none | per run |
| L-19 | 197-198 | T | Checkpoint cadence equals a literal (10 points, U/4 overhead) or 50/100 | – | admission | Check atBps strictly increasing and ending at 10000, overhead >= 0, and the sum matches `checkpointOverheadRequired` | S | none | per run |
| L-20 | 212-213 | R | `plan.corpus === getCorpusEvidence(state, company, packetIds)` | lab-planner (unverified) | admission | Packets resolve, are owned and prepared; `corpus.sourceIds` is a subset of the packets' sources; `distinctUnits <= sum(readyUnits)`; rights are no greater than any packet's rights | M | low | per run |
| L-21 | 221-226 | R | `plan.identity === trainingIdentity(...)` and `lineageId` recomputed. The hash includes the recipe and corpus. | lab-planner | anti-reroll at admission | **stored**; check uniqueness only (the anti-reroll purpose) and that the lineage anchor resolves | S | low | per run |
| L-22 | 228-231 | T | Literal foundation anchors 2000/2000/1000/1000; anchors recomputed from lineage | – | admission | **stored** `foundationAnchor`/`anchorScores`; check bounds and that the root resolves | S | none | per run |
| L-23 | 232-238 | R/T | `targets === min(ceiling, recipe.targets + profile.targetBonusBps)`; `savedAdjustments` redrawn with profile.varianceBps | TRAINING_RECIPES, TRAINING_PROFILES | admission | Check `targets <= ceilings`; store `plan.varianceBps` (**new**) and check `abs(adjustment) <= varianceBps` | M | none | per run x 4 domains |
| L-24 | 245-246 | T/R | Teacher must have score `>= 6000` and `>= anchor + 1000`; `teacher.requiredWork === 4U × FAMILY_SERVING_MULTIPLIER × modelWorkBps` | model-design | admission | **stored**; check `requiredWork > 0`, rights, and that the teacher resolves | S | none | per distillation |
| L-25 | 257 | R | Calibration target `=== root.confidentError / 2` | formula | admission | Check target `<=` anchor | S | none | per run |
| L-26 | 259-260 | R | `plan.policy === createPolicyTrainingReceipt(...)` | policy-training | admission | Check shape, `distinctPairs > 0`, and that packets resolve | M | none | per policy run |
| L-27 | 280-281 | R | `plan.planner === plannerTarget(base.planner)` | agent-planning | admission | `validPlannerTrait` bounds only | S | none | per run |
| L-28 | 287-288 | T | `reliabilityTargetBps === recipe.reliabilityTargetBps`; literal 7000 anchor | TRAINING_RECIPES | admission | **stored**; bps bounds | S | none | per run |
| L-29 | 291 | T | Foundation evidence gate re-applied (`recipe.minimumBroadUnits`, `relevantUnits`, `behaviorUnits >= 100`) | TRAINING_RECIPES | admission | Drop it: this is an admission rule | S | none | per foundation |
| L-30 | 301,306 | T | `validModelPolicy`/`validPlannerTrait` bounds come from content targets | policy-training, agent-planning | yes | Use hard bps bounds | S | none | per model |
| L-31 | 319-322 | R | `model.capabilityBps/reliability/behavior/planner/policy === expectedTrainingOutcome(run, work, content)`. This re-runs the core training formula. | lab-planner (unverified) | lab.ts L65/L196 (checkpoint creation) | **stored** model; check `<= plan.ceilings` and checkpoint work `<= completedWork` | M | low (hand-edited scores within the ceilings would pass) | **per model** |
| L-32 | 323 | R | `trainingEvidenceId === trainingEvidenceFingerprint(plan)` (formula-hashed) | replay-curriculum | yes | Store it at creation and check only that it is non-empty, or keep it (it only uses saved data, but the formula is versioned) | S | none | per model |
| L-33 | 328-329 | T | **Every** evaluation run: `requiredWork/requiredStaff === EVALUATION_SUITES[suite].workCUw/researchStaff` | wave2-lab | yes: paidPolicyCapabilityBaseline (PH-1), workload paidBaseline (WE-6) | `> 0`; `completed <= required` | S | none | per run |
| L-34 | 334-335 | X/T | Suite must exist; `cases.length === suite.cases` | EVALUATION_SUITES | yes | Retired suites registry; case count bounds | S | none | per report |
| L-35 | 339 | T | `basicChatEligible` re-derived (duplicate of W1-10) | catalog | – | as W1-10 | S | low | per report |
| L-36 | 342 | T | Behavior report: `correctPolicyRefusals === 10` and `eligibleCases === 90` (literals) | – | lab-evaluation | Check that outcomes reconcile with cases (already done via `behaviorOutcomes`) and drop the literals | S | none | per report |
| L-37 | 353,358 | X | Completed and project research ids must exist in `content.research` | content.research | yes | Retired-ids registry | S | none | per project |
| L-38 | 359 | T | Project `requiredWork/requiredStaff/role === content.research` definition | content.research | admission | **stored**; `> 0`; role enum | S | none | per project |
| L-39 | 364 | R | Prerequisites are checked against TODAY's `definition.requires` | content.research | admission | Check only for projects started this week, or store `prerequisitesAtStart` (**new**) | S | none | per project |
| L-40 | 366-372 | H | Literal S5/S6 gates re-applied | – | admission | Admission-time only | S | none | per project |
| L-41 | 374-378 | T | Prerequisites may come from CAMPAIGN_ORIGINS / RIVAL_STARTS founding knowledge | campaign-origins, wave2-state | yes | Use the stored founding knowledge (W1-2) | S | none | per project |
| L-42 | 387 | T | Research fee ledger `=== definition.feeCents` | content.research | admission | Store `project.feeCents` (**new**) and check the ledger against it | S | none | per project |
| L-43 | 398 | T/H | Player research must be founding knowledge or a project (CAMPAIGN_ORIGINS) | campaign-origins | – | Use stored founding knowledge | S | none | once |

The literal 20% research-assistance cap and `'R15'` at L361 are rule invariants; I left them out of the list.

## src/modules/independent-holdouts.ts (`assertIndependentHoldoutsState`, called at wave2-lab L348)

| ID | Lines | Kind | Compared | Depends on | GL | Fix | Eff | Risk | Hot |
|---|---|---|---|---|---|---|---|---|---|
| IH-1 | 111 | T | `run.requiredWork/requiredStaff === RULES.workCUw/researchStaff`. The suite cost also appears as a literal in EVALUATION_SUITES (see bugs). | wave7-holdouts | admission | `> 0` | S | none | per run |
| IH-2 | 93-98 | R | `admission === capturedAdmission(...)`. `independentHoldoutFingerprint` includes the `modelWorkBps` formula and BASE_BEHAVIOR. | model-runtime | admission | **stored** fingerprint; check that the baseline report resolves and is earlier; store `model.identityFingerprint` (**new**) once at model creation and compare with it | M | low | per run |
| IH-3 | 121-131 | R/H | Report cases and totals `=== createIndependentHoldoutResult(model, admission)`. This re-runs **100 agent simulations** (draft/plan/check x2). Case *i* uses `AGENT_ORDERS[i % AGENT_ORDERS.length]`, so adding an order reshuffles every saved report. | agents, AGENT_ORDERS | `independentHoldoutReport` reads the saved report (good) | Check `holdout.totals === independentHoldoutTotals(saved cases)`, the case ids and count, and `passedCases` | M | low | **per report x 100 cases (hot)** |

## Policy holdouts: core/wave11-policy-validation.ts, core/wave11-policy-release-validation.ts, modules/policy-holdouts.ts

| ID | Lines | Kind | Compared | Depends on | GL | Fix | Eff | Risk | Hot |
|---|---|---|---|---|---|---|---|---|---|
| PH-1 | policy-holdouts L24-37 `paidPolicyCapabilityBaseline` | T | `run.requiredWork === EVALUATION_SUITES[suite].workCUw` and staff (L33-34) | wave2-lab | **yes**: createPolicyHoldoutAdmission, findPolicyHoldoutReport, replay-curriculum, chips, batch, runtime-guardrails, release-identity | Drop the suite-cost equality; keep `completed === required` and the report/run linkage | S | low (evidence whose suite cost later changed counts again) | per call; many calls |
| PH-2 | policy-holdouts L14-21 `policyModelFingerprint` | H/R | The fingerprint includes `ordinaryBehavior` defaults `{1000, 700}`, so changing that default changes the fingerprint of every model without explicit behavior | literal | yes (all bindings) | Store `model.identityFingerprint` (**new**) at creation, or put the defaults into the model record | M | none | per call |
| PH-3 | policy-holdouts L112-128 `findPolicyHoldoutReport` | T+R | L121-122 compares run work and staff with RULES; L124 re-derives the admission; L125-127 **re-runs 100 policy cases** (RULES.cases, allowedCases, POLICY_BASELINE_UNSAFE_COMPLIANCE_BPS, formula) | wave11-policy | **yes**: `policyReleaseRejection` gates commercial use in 15 modules (products, business, agents, batch, assured-api, systems-briefs, ...) | Look the report up by stored id (put `policyReportId` on the model when the report completes, **new**); check `report.policy.totals === policyHoldoutTotals(saved cases)` | M | med (a policy-trained model's evidence keeps counting after a rule change) | memoized per frozen models slice; on mutable states, **every call** |
| PH-4 | wave11-policy-validation L10-17 `assertAdmission` | R | `paidPolicyCapabilityBaseline` (PH-1) plus `same(saved, capturedPolicyHoldoutAdmission(...))` (fingerprint re-derived) | policy-holdouts | admission | Check that the baseline report resolves, is earlier, and belongs to this model; compare the fingerprint with the stored model fingerprint | S | none | per run |
| PH-5 | wave11-policy-validation L31, L45-47 | T | `requiredWork/completedWork === RULES.workCUw/researchStaff` | wave11-policy | admission | `> 0`, `completed === required` | S | none | per run/report |
| PH-6 | wave11-policy-validation L51-54 | R | `report.policy/cases === createPolicyHoldoutResult(model, admission)` (100 cases) | wave11-policy | – | Check that totals reconcile with the saved cases | M | low | **per report x 100 (hot)** |
| PR-1 | wave11-policy-release-validation L8-16 | R | `policyHoldoutReport()` for every model referenced by deployments, rehearsals, prepared releases, routing installs, contracts and jobs | PH-3 | yes | Use the stored report id on the referencing record or the model | M | med | per referenced model (memoized when frozen) |
| PR-2 | wave11-policy-release-validation L13 | T | `totals.unsafeCompliances > RULES.unsafeCeiling` re-applied to saved evidence | POLICY_HOLDOUT_RULES | yes (`policyReleaseRejection` L137) | Store `report.policy.qualified` and `ceiling` (**new**) at completion | S | med (raising or lowering the ceiling no longer revokes or grants existing deployments) | per referenced model |

## Workload evaluation: core/workload-evaluation-validation.ts, modules/workload-evaluation.ts

| ID | Lines | Kind | Compared | Depends on | GL | Fix | Eff | Risk | Hot |
|---|---|---|---|---|---|---|---|---|---|
| WE-1 | val 12-13 | R | `run.workload === createWorkloadEvaluationAdmission(state, ..., startedWeek)`, which scans all reports through paidBaseline | module | admission | Check that the baseline resolves, is earlier and paid; the fingerprint matches the stored model fingerprint | M | none | per run x O(reports x runs) |
| WE-2 | val 16; mod 250-251 | T | `requiredWork/requiredStaff === WORKLOAD_EVALUATION_SUITE` | workload-evaluation content | yes (getPaidWorkloadReport) | `> 0`, `completed === required` | S | none | per run |
| WE-3 | mod 143-147 `workloadEvidenceFingerprint` | T/H | Hash of the WORKLOAD_SLICES content plus RULES. Any change to a slice invalidates every workload report and every calibrated routing install. | content | **yes**: calibrated routing via workloadReportRejection L245-246 | Store `evidenceFingerprint` (already stored); evidence counts if its protocol id is in a "supported protocols" list rather than equal to today's hash | S | med | per report |
| WE-4 | mod 138-141 `workloadModelFingerprint` | R | Includes the `modelWorkBps` formula and policyModelFingerprint | model-runtime | yes | Use the stored model identity fingerprint (PH-2) | M | none | per report |
| WE-5 | mod 198 `paidBaseline` | T | Baseline run `requiredWork === EVALUATION_SUITES[suite].workCUw` | wave2-lab | yes | As PH-1 | S | low | per report x reports |
| WE-6 | mod 253-254 | R | Admission re-created at `run.startedWeek` (rescans every report) | module | yes | As WE-1 | M | none | per call (5 calls per calibrated install) |
| WE-7 | mod 255-259 | R | `report.workload/cases === createWorkloadEvaluationReceipt` + `workloadEvaluationCases(model)`; the cases are computed twice (measureWorkloadSlices calls workloadEvaluationCases again) | content WORKLOAD_SLICES, RULES | **yes**: calibrated routing uses `getPaidWorkloadReport` | Check that slice totals reconcile with the saved cases | M | low | **per call x 2 case generations (hot)** |
| WE-8 | val 25 | R | `workloadReportRejection` for every workload report (includes WE-2 to WE-7) | – | – | (covered above) | – | – | per report |
| WE-9 | mod 244 | R | `report.workload.modelFingerprint === workloadModelFingerprint(model)`: evidence goes stale when the formula changes | model-runtime | yes | as WE-4 | S | none | per report |

## Model challenges: core/model-challenges-validation.ts, modules/model-challenges.ts

| ID | Lines | Kind | Compared | Depends on | GL | Fix | Eff | Risk | Hot |
|---|---|---|---|---|---|---|---|---|---|
| MC-1 | val 12-13; mod 46-53 | R | `run.challenge === createModelChallengeAdmission(...)`, which re-selects the earliest paid baseline and previous achievement and re-runs the admission rules (CAMPAIGN_ORIGINS, requiredResearch) | model-challenges content | lab.ts L303 | Check that the stored baseline and previous ids resolve and are earlier; fingerprint vs stored model fingerprint | M | none | per run |
| MC-2 | val 19, 29 | T | `requiredWork/completedWork === tier.workCUw/researchStaff` | MODEL_CHALLENGES | admission | `> 0`, `completed === required` | S | none | per run/report |
| MC-3 | val 31-32; mod 67-75 | R/T | `report.challenge === createModelChallengeReceipt(...)`; requiredPasses, minimumPassesPerSkill, cases and title are copied from the tier | MODEL_CHALLENGES | `getModelChallengeAchievements` reads the saved `passed` (good) | Check that `passedCases` and skills reconcile with the saved cases, and that `passed === (passedCases >= saved requiredPasses && every skill >= saved minimum)` | S | low | per report |
| MC-4 | val 33; mod 56-66 | R | `report.cases === modelChallengeCases(model)`, re-run against authored case definitions and SYSTEMS_CHALLENGE_CASES limits | content | UI | Check case ids, count and domains only | M | low | per report x 21 cases |
| MC-5 | mod 13-17 | R/H | `modelChallengeFingerprint` includes the `getSystemsModelMeasures` (getAISystemMetrics) formula; a formula change makes `createModelChallengeReceipt` throw (L68) | ai-systems | yes (systems briefs SY-3) | Stored model identity fingerprint | M | none | per call |

## Specialist briefs: core/specialist-brief-validation.ts, modules/specialist-briefs.ts

| ID | Lines | Kind | Compared | Depends on | GL | Fix | Eff | Risk | Hot |
|---|---|---|---|---|---|---|---|---|---|
| SB-1 | val 17-18; mod 290-301 | R/T | `specialistModelRequirements(model, brief.id)` re-applies TODAY's SPECIALIST_BRIEF_RULES minimums, reliability, memory, work and behavior to a signed brief | customer-briefs content, requestMeter | yes (candidate selection) | Store `specialist.requirements` (**new**) when the brief is signed, or drop the check (it is admission-only) | S | low | per brief |
| SB-2 | val 22 | T | Whether an advanced report is required is derived from the current `minimumScores` keys | content | yes | Decide by whether a non-null `advancedReportId` is stored | S | none | per brief |
| SB-3 | val 33-41; mod 340-345 | H/R | The posted-fact id `brief-proof:...:<hash>` embeds `specialistBriefMeter(model)` (requestsPerWeek, extendedContext, requestMeter, DEFAULT_FEATURES). Any balance change gives "missing immutable delivery proof". | content + formula | **yes**: customer-briefs posts these facts | Store `specialist.proofIdentity` (**new**) at admission; migrate existing saves by recomputing it once under the old formula | M | none | per brief x delivery weeks |

## core/customer-brief-validation.ts (`assertCustomerBriefState`)

| ID | Lines | Kind | Compared | Depends on | GL | Fix | Eff | Risk | Hot |
|---|---|---|---|---|---|---|---|---|---|
| CB-1 | 11,20 | X | Brief ids must be in OPTIONAL_BRIEF_IDS plus consultancy-pilot; the loop iterates a fixed id list | contracts | yes | Retired registry | S | none | once |
| CB-2 | 28 | T | `deadlineWeek === start + CUSTOMER_BRIEFS[id].weeks - 1` | customer-briefs | yes | **stored**; check `deadline >= start` | S | none | per brief |
| CB-3 | 30,42,47 | T | `qualifyingWeeks <= / === def.qualifyingWeeks` | customer-briefs | yes | Store `brief.requiredWeeks` (**new**) | S | low | per brief |
| CB-4 | 32 | H | `BUSINESS_BY_ID[customer].kinds` must include `private-hosted` | wave3-commerce | admission | Check that the id resolves | S | none | per brief |
| CB-5 | 38 | T | Payment `=== def.feeCents` | customer-briefs | yes | Store `brief.feeCents` (**new**) | S | none | per brief |

## core/wave4-campaign-validation.ts (`assertWave4CampaignState`)

| ID | Lines | Kind | Compared | Depends on | GL | Fix | Eff | Risk | Hot |
|---|---|---|---|---|---|---|---|---|---|
| CA-1 | 23 | T/H | Literal caps 4000/400/80/3/4 must match the market populations | (implicit SEGMENT populations) | – | Use hard limits (for example 1e6) | S | none | per history row |
| CA-2 | 35-42 | R | `endingStreaks` recomputed from history with `qualifiesForEnding` (campaignRouteCriteria thresholds) and `ENDING_RULES.weeks` | campaign-progress | **yes**: advanceCampaignProgress | Check `streak <= history.length` and `<= stored requiredWeeks`; store per-row `qualified` flags (**new**) | M | low | 3 routes x 16 rows |
| CA-3 | 46,49 | T/R | Ending `proof.length === ENDING_RULES.weeks`; each proof row must still qualify under today's criteria | campaign-progress | yes | Store `ending.requiredWeeks` (**new**); check the rows are consecutive and the stored flags | S | low (endings earned under old rules remain) | per ending |

## core/rival-deals-validation.ts (`assertRivalDealsState`)

| ID | Lines | Kind | Compared | Depends on | GL | Fix | Eff | Risk | Hot |
|---|---|---|---|---|---|---|---|---|---|
| RD-1 | 34 | T | `sale.priceCents === rackSalePrice(rack)` (purchase x 7/10) | rival-deals.ts L10 | yes | **stored** price; `0 < price <= rack.purchaseCents` | S | none | per sale |
| RD-2 | 45 | T | `royaltyCents === licenseRoyalty(content.research fee)` | content.research | yes | **stored**; `> 0` | S | none | per license |
| RD-3 | 46,54 | T | Term uses LICENSE_WEEKS (4) | rival-deals | yes | Store `license.termWeeks` (**new**) | S | none | per license |
| RD-4 | 63 | T | Bonus `<= completed / 3` (rule formula) | literal | yes | Keep as a bound (it is a hard invariant) or store the cap; low priority | S | none | per license |

## core/model-design-validation.ts (`assertCustomTrainingRun`, `assertModelDesignInheritance`)

| ID | Lines | Kind | Compared | Depends on | GL | Fix | Eff | Risk | Hot |
|---|---|---|---|---|---|---|---|---|---|
| MD-1 | 13 | R | `modelDesignRejection(state, ..., spec, startedWeek)` re-runs the design-availability rules | model-design | admission | Admission only; drop it, or check the stored research ids | S | low | per run |
| MD-2 | 14-16 | R | Whole `plan === buildCustomTrainingPlan(...)` | model-design-training (unverified) | admission | Check shape and bounds; `plan.modelDesign.spec` is valid in shape | M | low | per custom run |
| MD-3 | 17 | R | `customSystemEvidenceRejection(spec, plan)` uses current rules | model-design-training | admission | Admission only | S | low | per run |
| MD-4 | 18-20 | R/T | `requiredWork/requiredMemory/anchorScores/anchorReliability/evidence === expected` | model-design-training | admission | **stored**; bounds | S | none | per run |
| MD-5 | 26 | T | Setup fee `=== expected.recipe.feeCents` | model-design-training | admission | Store `plan.feeCents` (**new**) | S | none | per run |
| MD-6 | 42 | H | Edge/frontier families must have a `modelDesign` | rule | yes | Grandfather models older than the rule; low priority | S | none | per model |

## core/wave15-replay-validation.ts and core/wave17-curriculum-validation.ts

| ID | Lines | Kind | Compared | Depends on | GL | Fix | Eff | Risk | Hot |
|---|---|---|---|---|---|---|---|---|---|
| RP-1 | 15: 50 | T | `paidPolicyCapabilityBaseline` (PH-1) | – | yes | as PH-1 | S | low | per run |
| RP-2 | 15: 59-61 | R | `replay.corpus === getCorpusEvidence(state, packets)` | lab-planner | admission | as L-20 | M | low | per replay run |
| RP-3 | 15: 63-65 | R | `replay === createTrainingReplayReceipt(...)` (REPLAY_RULES shares, floors, work); also takes the nominal/focus work recomputed by wave2-lab L-15 | replay-curriculum, REPLAY_RULES | admission | Check shape, `preservationFloor <= baselineScore`, `replayWork <= nominal` | M | none | per replay run |
| RP-4 | 15: 66 | R | `plan.identity === replayAdmissionIdentity(...)` | replay-curriculum | admission | Check uniqueness only | S | none | per replay run |
| CU-1 | 17: 33 | T | `tracks.length === RULES.tracks` | CURRICULUM_RULES | admission | Use bounds 1..8 | S | none | per run |
| CU-2 | 17: 59 | T | `paidPolicyCapabilityBaseline` (PH-1) | – | yes | as PH-1 | S | low | per run |
| CU-3 | 17: 69-71 | R | `track.corpus === getCorpusEvidence` per track | lab-planner | admission | as L-20 | M | low | per track |
| CU-4 | 17: 76-79 | R | `curriculum === createTrainingCurriculumReceipt(...)`; identity hash | training-curriculum | admission | as RP-3/RP-4 | M | none | per run |

## Calibrated routing: core/calibrated-routing-validation.ts, modules/calibrated-routing.ts

| ID | Lines | Kind | Compared | Depends on | GL | Fix | Eff | Risk | Hot |
|---|---|---|---|---|---|---|---|---|---|
| CR-1 | val 34,50; mod 78-88 `calibrationBindingRejection` | R | `workloadReportRejection` x2 plus `getPaidWorkloadReport` x2: **4 full workload re-derivations per binding**. Also called from guardrails (GR-2) and rehearsals (RH-2). | WE-* | **yes**: mod L145 makes a live install stale, so it falls back to preset routing | Validate each workload report once (memoize per validation pass) and then compare only the stored ids and fingerprints | M | med (installs stop going stale after a rule change) | **per binding x 4 (hot)** |
| CR-2 | mod 89 | R | `binding.slices === decisions(context, saved slices, floor)` | calibrated-routing formula | yes | Check slice ids are a subset of the report slices, weights sum to 10000, and routes are in the enum | S | low | per binding |

## core/market-dynamics-validation.ts (`assertMarketDynamicsState`)

| ID | Lines | Kind | Compared | Depends on | GL | Fix | Eff | Risk | Hot |
|---|---|---|---|---|---|---|---|---|---|
| MDy-1 | 29 | R | `systems.focus === rivalSystemsFocus(state, style)` (world.favoredWorkload mapping) | company-progression worlds | yes (rival AI) | **stored**; check the enum | S | none | per rival |
| MDy-2 | 36 | R | `tactics.focus === rivalTacticFor(seed, ...)` (hash) | rival-tactics | yes | **stored**; enum | S | none | per rival |
| MDy-3 | 39-40,47-49 | H | Hard-coded mapping from style to kind to segment | – | yes | Check that the segment resolves | S | none | per rival |
| MDy-4 | 44 | T | `reviewWeek === start + RIVAL_CAMPAIGN_RULES[kind].durationWeeks` | market-dynamics content | yes | **stored**; check `reviewWeek > startedWeek` | S | none | per rival |
| MDy-5 | 50 | T | `startingAccounts <= SEGMENT_BY_ID.population` | wave2-market | – | Use a hard bound | S | none | per rival |
| MDy-6 | 57 | R | `priceTargetCents === rivalCampaignPriceTarget(...)` (RIVAL_TACTIC_RULES.valueDiscountCents, 4800 floor, x0.95) | rival-tactics | yes | **stored**; check `null` or in 100..100000 | S | none | per rival |

## core/advanced-skills-validation.ts (`assertAdvancedSkillsState`)

| ID | Lines | Kind | Compared | Depends on | GL | Fix | Eff | Risk | Hot |
|---|---|---|---|---|---|---|---|---|---|
| AS-1 | 37 | T | `packet.advancedCoverageBps === ADVANCED_DATA_CATALOG[catalogId].advancedCoverageBps` | advanced-skills content | purchase | **stored**; bps bounds | S | none | per packet |
| AS-2 | 50 | R | `receipt.corpus === getAdvancedCorpusEvidence(state, packets)` | advanced-skills (unverified) | admission | as L-20 | M | low | per run |
| AS-3 | 56 | R | `model.advancedCapabilities === advancedTrainingOutcome(run, work)` | advanced-skills | lab checkpoint | Check `<= receipt.ceilings`; inherited models copy their parent | M | low | **per model** |
| AS-4 | 66 | T | `cases.length === ADVANCED_EVALUATION_SUITE.cases` | content | – | Count bounds | S | none | per report |
| AS-5 | 68-69 | R/T | Case domain/difficulty `=== 3000 + (i / 3) % 5 x 1000` (literal generator) | literal | – | Check domain enum and bps bounds | S | none | per report x 60 |

## core/wave8-retrofits-validation.ts (`assertWave8RetrofitsState`)

| ID | Lines | Kind | Compared | Depends on | GL | Fix | Eff | Risk | Hot |
|---|---|---|---|---|---|---|---|---|---|
| RF-1 | 29-30 | T | Count `<= companies x content.infrastructure.maxFacilitiesPerCompany x FACILITY_RETROFIT_RULES.maxTypesPerFacility` | content | – | Use a hard bound | S | none | once |
| RF-2 | 35 | X | Kind must be in FACILITY_RETROFITS | wave8-retrofits | yes | Retired registry | S | none | per project |
| RF-3 | 45-46 | T | `requiredWeeks/requiredStaff/purchaseCents === facilityRetrofitDefinition(kind)` | wave8-retrofits | admission | **stored**; `> 0` | S | none | per project |
| RF-4 | 56-57 | T | Payment `=== d.purchaseCents` (should be `project.purchaseCents`) | wave8-retrofits | – | Compare with the stored value | S | none | per project |

## core/model-research-validation.ts (`assertModelResearchState`)

| ID | Lines | Kind | Compared | Depends on | GL | Fix | Eff | Risk | Hot |
|---|---|---|---|---|---|---|---|---|---|
| MR-1 | 32-33 | T | `feeCents/requiredWork/requiredStaff === modelResearchQuoteForLevel(level)` (250000·L², 8·L²·U, (L+1)·U) | model-research.ts L50-60 | yes (quote) | **stored**; `> 0`; the ledger already reconciles with `project.feeCents` (L44) | S | none | per project |
| MR-2 | 23-25 | X | Focus must be in MODEL_RESEARCH_FOCUSES; also loops over every focus id | model-research | yes | Retired registry | S | none | per project |

## Systems briefs: core/systems-brief-validation.ts, modules/systems-briefs.ts

| ID | Lines | Kind | Compared | Depends on | GL | Fix | Eff | Risk | Hot |
|---|---|---|---|---|---|---|---|---|---|
| SY-1 | val 31; mod 57-64, 22-55 | R | `isCanonicalSystemsBriefTerms` re-derives the whole **signed** contract from the seed plus content: fee, scale, requests, literal thresholds 8600/U/5/... and (v2) relationship tier, recomputed from order history with multipliers 1/2/3.5. Also used by dev plans (DP-2). | systems-briefs content + formula | **yes**: offer availability L72, acceptance L166, development-projects L62 | **stored** terms; check shape, bounds, `briefId` resolves and `windowIndex >= 0`. Keep the canonical check only at acceptance. | M | low (signed contracts keep their terms) | per order + per dev plan |
| SY-2 | val 39 | R | `systemsBriefRequirements(model, terms)` re-runs getSystemsModelMeasures against the signed thresholds | ai-systems formula | admission | Admission only; drop it | S | low | per order |
| SY-3 | val 41 | R | `modelFingerprint === modelChallengeFingerprint(model)` (MC-5) | ai-systems | admission | Stored model identity fingerprint | S | none | per order |
| SY-4 | val 42-43 | R | `systemsBriefReport` re-selects the earliest passing paid report and requires it to equal `order.reportId` | model-challenges | admission | Check the stored report resolves, passed, is paid and earlier | S | none | per order x reports |
| SY-5 | val 22,27 | T/X | `<= SYSTEMS_BRIEF_ORDER_LIMIT`; `briefId` must be in SYSTEMS_BRIEF_IDS | content/contracts | – | Hard bound; retired registry | S | none | once |

## core/wave8-relocation-validation.ts (`assertWave8RackRelocations`)

| ID | Lines | Kind | Compared | Depends on | GL | Fix | Eff | Risk | Hot |
|---|---|---|---|---|---|---|---|---|---|
| RL-1 | 43-44 | R | `project.usableCU === getRackCapacity(rack, content)` (content rackCU / hardware yield) | compute-pools | yes | Compare with the stored `rack.usableCU` (**new** on standard racks, see IN-4) | S | none | per project |
| RL-2 | 47,51 | T | `paidCents === RULES.feeCents`; ledger `=== RULES.feeCents` | RACK_RELOCATION_RULES | admission | **stored** `paidCents`; ledger === `paidCents` | S | none | per project |
| RL-3 | 54-75 | T | `stages.length === RULES.stages.length`; progress `<=` and completed `===` `rule.elapsedWeeks/staffWeeks` | RACK_RELOCATION_RULES | yes | Store `requiredWeeks/requiredStaff` (**new**) on each stage | M | none | per project x stages |
| RL-4 | 85 | T | `history.length <= RULES.maximumMovesPerRack` | RULES | yes | Use a hard bound | S | none | per rack |

## core/strategic-variety-validation.ts (`validateStrategicVarietyState`)

| ID | Lines | Kind | Compared | Depends on | GL | Fix | Eff | Risk | Hot |
|---|---|---|---|---|---|---|---|---|---|
| SV-1 | 47 | T | `fulfillmentBps >= 9000/9500`: the chapter threshold literal is re-applied to saved proof | literal | yes (chapter progress) | Store the criteria (or a `met` flag) on the proof row (**new**) | S | low | per proof row |
| SV-2 | 62-77 | T/H | Chapter criteria (advanced suite literal, `>= 7000`, `8000/6000`, economy route, surplus) re-applied, using the current model | literal | yes | as SV-1 | S | low | per row |
| SV-3 | 81,108,125 | T | `proof.length <= / === CHAPTERS[id].weeks` | strategic-variety content | yes | Store `requiredWeeks` (**new**) on the selection and the achievement | S | low | per chapter |
| SV-4 | 94,104,114 | X | Audience, routing policy and chapter ids must be authored | content | yes | Retired registry | S | none | per product/chapter |

## core/wave2-infrastructure-validation.ts (`assertWave2InfrastructureState`)

| ID | Lines | Kind | Compared | Depends on | GL | Fix | Eff | Risk | Hot |
|---|---|---|---|---|---|---|---|---|---|
| IN-1 | 39-63 | T | Facility stages: count, `paidCents === definition.costCents`, ledger, progress `<=` and completed `===` `elapsedWeeks/staffWeeks` | content.infrastructure.stages, facility-regions | yes | Store `costCents/requiredWeeks/requiredStaff` (**new**) on each stage when it is funded | M | none | per site x 6 |
| IN-2 | 75-76 | T | `(racks + inbound) x c.rackCU <= c.siteSlotsCU` | content | yes | Store `site.slotsCU` (**new**) | S | low | per site |
| IN-3 | 83 | X | `hardwareId` must be in the literal `['general', 'memory-rich', 'training']` | literal (also content/validate X) | yes | Must resolve in hardware or a retired registry | S | none | per rack |
| IN-4 | 88,90 | T | `usableCU <= c.rackCU`; `getRackCapacity/getRackHardware(content)` | content | **yes**: compute-pools uses current content for live capacity | Store `rack.usableCU` and `rack.memoryMU` (**new** for standard racks) at purchase | M | med (existing racks keep their purchased capacity) | per rack |
| IN-5 | 100 | T | `arrivalWeek === orderedWeek + c.deliveryWeeks` | content | yes | **stored**; `arrival > ordered` | S | none | per rack |
| IN-6 | 101 | T | `purchaseCents === rackCU x hardware.purchaseCentsPerCU` | content.hardware | yes | **stored**; `> 0`; the ledger already reconciles (L105) | S | none | per rack |
| IN-7 | 103,125-129 | T | Installation staff vs `c.installationStaffWeeks` | content | yes | Store `rack.requiredInstallStaff` (**new**) | S | none | per rack |
| IN-8 | 110-111,115 | T | Delivery and inventory `quantityCU/memoryMU === rackCU x hardware.memoryMUPerCU` | content.hardware | yes | Compare with the stored rack fields (IN-4) | S | none | per rack |
| IN-9 | 137 | T | `<= c.maxRacksPerCompany / maxFacilitiesPerCompany` | content | yes | Use a hard bound | S | none | per company |
| IN-10 | 140 | R | `fleet.ownedCU === getInstalledOwnedCU(state, content)` | compute-pools | yes | Sum the stored `rack.usableCU` | S | none | per company |
| IN-11 | 144-146 | R | `getComputePools(state, content, ...)` rebuilt to bound fleet memory | compute-pools (unverified) | yes | Sum the stored rack memory plus cloud | M | none | per company (heavy) |

## core/wave4-research-validation.ts (`assertWave4ResearchState`)

| ID | Lines | Kind | Compared | Depends on | GL | Fix | Eff | Risk | Hot |
|---|---|---|---|---|---|---|---|---|---|
| RS-1 | 37-47 (75,108) | T | Install and rollout `requiredWork/requiredStaff === EFFICIENCY_RULES/SYSTEM_RULES` and completion vs rule values | wave4-research content | admission | **stored**; `> 0`; compare completion with the stored values | S | none | per install |
| RS-2 | 56 | T | Variant `requiredWork/requiredStaff === VARIANT_RULES[variant]` | content | admission | **stored** | S | none | per application |
| RS-3 | 63-64 | R | Output `model === variantModel(state, run, completedWeek)` (VARIANT_RULES penalties) | applied-research (unverified) | yes (creation) | Check `runtimeVariant.sourceModelId` and that `servingWorkBps` is within bounds | M | low | per application |
| RS-4 | 80-81 | R | Routing `scale(secondary) < scale(primary)` (FAMILY_SERVING_MULTIPLIER x modelWorkBps) | model-design, model-runtime | admission | Admission only | S | low | per install |
| RS-5 | 82 | T | Literal routing quality floors re-applied | literal | admission | Admission only | S | low | per install |
| RS-6 | 114 | T | Assistant `coding >= 6500`, `tools >= 6000` | literal | admission | Admission only | S | low | per company |
| RS-7 | 117-121 | T | Assistant meters bounded by `ASSISTANCE.maximumFte/workPerFte/reviewPerFte/bonusBps` | content | yes | Store the rates on the assistant (**new**) | S | none | per company |
| RS-8 | 51,70,73,105,108 | X/T | Variant, kind and method ids must exist; counts `<=` rule-table sizes | content | yes | Retired registry; hard bound | S | none | per item |

## core/wave27-appliance-validation.ts (`assertWave27ApplianceState`)

| ID | Lines | Kind | Compared | Depends on | GL | Fix | Eff | Risk | Hot |
|---|---|---|---|---|---|---|---|---|---|
| AP-1 | 31 | X | Only the key `PRIVATE_APPLIANCE_BUYER.id` is allowed | content | yes | Retired registry | S | none | once |
| AP-2 | 55 | R | `evaluatedReleaseIdentityReason(...)` (RI-*) | release-identity | yes | as RI | M | low | per order |
| AP-3 | 57-63 | T | Model and design vs BUYER architecture/families/minimums/target/memory | wave27-appliance content | admission | Admission only | S | low | per order |
| AP-4 | 65-66 | R | `configuration === privateApplianceConfiguration(...)` (runtime, capacity, cost, lead weeks) | private-appliances (unverified) | admission | **stored**; check bounds and internal consistency (`weeklyCapacity >= weeklyWork`) | M | none | per order |
| AP-5 | 67-68 | T | BUYER.minimumUsefulCU/minimumMemoryMU/maximumLeadWeeks | content | admission | Admission only | S | low | per order |
| AP-6 | 72 | T | `bundlePriceCents === BUYER.bundlePriceCents` | content | yes | **stored**; `> 0` | S | none | per order |
| AP-7 | 78-81 | T | Contract setup/weekly price `=== BUYER.*`; delivery/support staff `=== COMMERCE_RULES.*`; fact `=== BUYER.licenseSetupCents` | content | yes | **stored** on the contract; ledger === `contract.setupFeeCents` | S | none | per order |
| AP-8 | 85,94-95,108 | T | Uses `COMMERCE_RULES.licenseDeliveryStaff` | content | yes | Use `contract.requiredDeliveryStaff` | S | none | per order |
| AP-9 | 124,141 | T | Bookings use `HARDWARE_BUYERS[buyerId].racks` (the sale does not store racks) | silicon-market | yes | Store `sale.racks` (**new**) | S | none | per sale |
| AP-10 | 126,135 | T | Historic bookings must fit `CHIP_FOUNDRIES[f].rackSlots`; O(bookings²) | silicon-market | yes | Check only new or queued bookings against current slots | S | low | O(n²) |

## core/wave10-feedback-review-validation.ts (`assertWave10FeedbackReviews`)

| ID | Lines | Kind | Compared | Depends on | GL | Fix | Eff | Risk | Hot |
|---|---|---|---|---|---|---|---|---|---|
| FR-1 | 36-37 | T | Cloud receipt `rateCentsPerCUw === content.opening.rentCentsPerCUWeek` | content | yes | **stored** rate; `> 0`; the receipt key hashes it already | S | none | per receipt |
| FR-2 | 39-43 | T | Owned receipt multiplier must be in {hardware.trainingMultiplier, x crossRackTrainingBps, x CHIP_RULES.fabricCrossRackBps}; rate `=== hardware.variableCentsPerCUw` | content.hardware, CHIP_RULES | yes | **stored**; `multiplier` in 1..100000, `rate >= 0`; the physical/effective reconciliation stays | S | none | per receipt |
| FR-3 | 52,120 | T | `<= RULES.maximumReceiptBuckets / maximumReviews` | content | – | Hard bound | S | none | once |
| FR-4 | 101-102,110 | T | `RULES.maximumWeeklyStaff` cap on saved grant history | content | yes | Store `weeklyStaffCap` (**new**) on the review | S | none | per review |
| FR-5 | 125 | T | `protocol === RULES.protocol` | content | – | Supported-protocols list | S | none | per review |
| FR-6 | 130 | R | `studyFingerprint === feedbackStudyFingerprint(study)` (formula over a saved study) | feedback | yes | Keep (saved inputs) or freeze the fingerprint formula version | S | none | per review |
| FR-7 | 136-138 | T | `requiredWork/requiredStaff/memoryMU === feedbackReviewTerms(study, mode)` | content (unverified) | admission | **stored**; `> 0` | S | none | per review |
| FR-8 | 152,163-166 | R | `packet === feedbackDataPacket(state, review, content)`, also for every derivative | feedback-review (unverified) | creation | Check that provenance ids resolve; the packet is the stored record | M | none | per review + packet |

## core/wave9-releases-validation.ts (`assertWave9PreparedReleases`)

| ID | Lines | Kind | Compared | Depends on | GL | Fix | Eff | Risk | Hot |
|---|---|---|---|---|---|---|---|---|---|
| PRL-1 | 30-31 | T | `requiredWork/requiredStaff === RULES.forward*/rollback*` | PREPARED_RELEASE_RULES | admission | **stored** | S | none | per release |
| PRL-2 | 32,40,50-51 | T | `RULES.weeklyWork/weeklyStaff` caps on saved history | content | yes | Store `weeklyWorkCap/weeklyStaffCap` (**new**) | S | none | per release |
| PRL-3 | 36-37 | T | `requiredMemory === model.residentMU + RULES.long/normalSessionMemory` | content | admission | **stored**; `>= residentMU` | S | none | per release |
| PRL-4 | 94 | T | `<= RULES.maximumRecordsPerProduct` | content | – | Hard bound | S | none | per product |
| PRL-5 | 112,153-154 | T | Deployment `requiredStaff === content.firstSale.deploymentStaff` | catalog | yes | **stored**; `completed === required` | S | none | per release |
| PRL-6 | 122 | T | `rollbackExpiresWeek === releasedWeek + RULES.rollbackWeeks` | content | yes | **stored**; `> releasedWeek` | S | none | per release |
| PRL-7 | 133 | H | Literal `startedWeek + 3 <= expires` | literal | yes | Store `minimumRollbackWeeks` (**new**) or derive it from the stored caps | S | none | per rollback |

## core/wave28-facilities-validation.ts (`assertWave28FacilityState`, `assertFacilityPoolSpecialization`)

| ID | Lines | Kind | Compared | Depends on | GL | Fix | Eff | Risk | Hot |
|---|---|---|---|---|---|---|---|---|---|
| FS-1 | 22-28 | T | Historic `pool.specialization === facilityPoolSpecialization(project)`, which copies the CURRENT profile table (training/serving capacity, crossRack, servingVariableCost bps). Called per pool per cost report from wave8-costs L34. | wave28-facilities content | yes (compute pools) | Store the effect bps on the project when it is purchased (**new**); compare the pool with the project's stored fields | S | none | **per pool x per cost report (hot)** |
| FS-2 | 43-50 | T | Saved pool snapshot `trainingBps/servingBps/variableCentsPerCUw/memoryMU === content.hardware` | content.hardware | – | **stored** snapshot; bounds | S | none | per grant receipt |
| FS-3 | 60,151 | T | `<= companies x maxFacilitiesPerCompany x maximumHistoryPerSite`; `maximumHistoryPerSite` | content | – | Hard bound | S | none | once |
| FS-4 | 73 | X | Profile must be in FACILITY_PROFILES | content | yes | Retired registry | S | none | per project |
| FS-5 | 79-81 | T | `purchaseCents/requiredWeeks/requiredStaff/requiredWork/requiredMemory === definition` | content | admission | **stored** | S | none | per project |
| FS-6 | 108-111 | R | `grantedWork === min(requested, physical x getPoolMultiplierBps(pool, ..., content))` | compute-pools | yes | Check `grantedWork <= physical x saved pool.trainingBps / 10000` | S | none | per grant |

## core/company-progression-validation.ts (`validateCompanyProgressionState`)

| ID | Lines | Kind | Compared | Depends on | GL | Fix | Eff | Risk | Hot |
|---|---|---|---|---|---|---|---|---|---|
| CP-1 | 73-74 | R/T | The `efficient` claim is re-checked with the getAISystemMetrics formula and literals 0.2/5500/8500 | ai-systems | yes | Trust the stored flag; check that `efficiencyReason` is non-empty | S | low | per proof row |
| CP-2 | 77 | R/T | `connectedChapterCriteria(state, id, proof)` re-applied | company-progression | yes | Store criteria or `met` flags on the row (**new**) | M | low | per proof row |
| CP-3 | 80,114 | T | `rows.length <= / === CHAPTERS[id].weeks` | strategic-variety content | yes | Store `requiredWeeks` (**new**) | S | low | per chapter |
| CP-4 | 90,93 | H | Literal `hardwareDeliveries <= 4`, `programLevels <= 4` | literal | yes | Hard bound | S | none | per row |
| CP-5 | 108 | H/X | `worldId === companyWorldId(seed)`, which is `hash % COMPANY_WORLD_IDS.length`: **adding a world reassigns every save** | progression-state.ts L7-9 | yes (initialize) | **stored** `worldId`; check that it resolves in COMPANY_WORLDS | S | none | once |
| CP-6 | 110,129,185 | X | Chapter, program and ambition ids must be authored | content | yes | Retired registry | S | none | per item |
| CP-7 | 120 | T | `<= RESEARCH_EXPERIMENT_LIMIT` | content | – | Hard bound | S | none | once |
| CP-8 | 134 | R | `modelFingerprint === researchModelFingerprint(model)` (includes getAISystemMetrics) | research-programs | admission | Stored model identity fingerprint | S | none | per experiment |
| CP-9 | 138-139,150 | R | `terms === createResearchExperimentTerms(state, program, stage, startedWeek)` (fee 150000·s², multipliers 8500/9000/8000, earned chapters recomputed) | research-programs | yes | **stored** terms; bounds; ledger === `terms.feeCents` | S | none | per experiment |
| CP-10 | 170 | R | `passed === researchExperimentChecks(model, program, terms)` re-run | research-programs | yes (program level) | **stored** `passed` | S | low | per experiment |
| CP-11 | 176-181 | R | Latest ambition row `=== captureCompanyAmbitionWeek(state, content)` (re-captures the week's metrics) | company-progression (unverified) | yes | Check row bounds and that the ledger fields equal the campaign history (L96-98 already does this) | M | low | once (heavy) |
| CP-12 | 188,191 | T/R | Ambition `proof.length === COMPANY_AMBITIONS[id].weeks`; `companyAmbitionCriteria` re-applied | content | yes | Store `requiredWeeks` and `met` flags (**new**) | S | low | per ambition |

## core/wave2-market-validation.ts (`assertWave2MarketState`) and modules/retrieval-evidence.ts

The current-week R checks (`usage.week === state.week`) run on **load right after a version bump**. Any change to a meter formula therefore makes every save fail to open.

| ID | Lines | Kind | Compared | Depends on | GL | Fix | Eff | Risk | Hot |
|---|---|---|---|---|---|---|---|---|---|
| MK-1 | 45 | T | `deployment.requiredStaff === content.firstSale.deploymentStaff` | catalog | admission | **stored**; `> 0` | S | none | per product |
| MK-2 | 50 | T | `<= PRODUCT_PORTFOLIO_LIMIT / PRODUCT_KIND_LIMIT` | product-workloads | yes | Live rule only (new offers); validator uses a hard bound | S | low | per company |
| MK-3 | 62-63 | R | Current-week `usage.workload === productWorkloadMeasure(state, product)` | product-workloads | yes | Bounds only | S | none | per product |
| MK-4 | 69-70 | R | Evidence/guardrail `requestWork === productRequestMeter(...).work` (current week) | products | yes | Drop it; the meters store `requestWorkCUw` | S | none | per product |
| MK-5 | 96 | T | `tokens <= accounts x SESSION_PROFILES[profile].maxTokens` | consumer-sessions | yes | Hard bound | S | none | per segment |
| MK-6 | 98,196 | T | `<= segment.population` | wave2-market | yes | as W1-14 | M | low | per segment |
| MK-7 | 112-120 | R | Current-week token counts re-derived from `productRequestMeter` (feature/family/session formula) | products | yes | Check `tokens >= 0` and `> 0` only when executed; store `meter` on the usage (**new**) | M | none | per product |
| MK-8 | 116 | R | `sessions.paidWorkPerExchange === meter.work` | products | yes | **stored**; `> 0` | S | none | per product |
| MK-9 | 121 | T | Token prices `=== weeklyPriceCents x 5/3` and `x 25/3` | formula | yes | **stored** on the usage; `> 0` | S | none | per product |
| MK-10 | 122 | R | `behavior === productBehaviorMeter(routedModel(...))` | products | yes | Bounds (`confidentError <= errorBps` exists) | S | none | per product |
| MK-11 | 124-127 | R | `requestedExchanges === sessionExchanges(...)` or `accounts x min(segment.exchanges, allowance)`; `requestedWork === exchanges x meter.work` | wave2-market, consumer-sessions | yes | Check `requestedWork` sums (already done L101) | S | none | per segment |
| MK-12 | 129-138 | R | Row and summary `errorBps === executionErrorBps/workloadErrorBps/sessionQuality` | products, product-workloads | yes | Bounds and the weighted-average consistency (L136) only | S | none | per segment |
| MK-13 | 167,170-171 | X | Carry, shopper and return keys must be authored segment ids | wave2-market | yes | Retired registry | S | none | per key |
| MK-14 | 183-184 | H | Literal 13-week renewal window and 2 breaches | literal | yes | Store `renewalWeek` (stored) and check `> state.week` | S | none | per cohort |
| EV-1 | ev 105,113 | T | `requestWorkCUw > EVIDENCE_LINKS.workPerRequestCUw`; `checkWork >= checked x EVIDENCE_LINKS.workPerRequestCUw` | content | yes | Store `checkWorkPerRequest` (**new**) on the meter | S | none | per usage |
| EV-2 | ev 109-112 | R | `evidence === measuredEvidence(...)` (evidenceSupportBps formula) | retrieval-evidence | yes | Check that counts sum (`requested = checked + unchecked`, `checked = supported + withheld`) | S | none | per usage |
| EV-3 | ev 121 | R | Current-week `requestWorkCUw === productRequestMeter` | products | yes | Drop it | S | none | per usage |

## core/wave10-feedback-validation.ts (`assertWave10Feedback`)

| ID | Lines | Kind | Compared | Depends on | GL | Fix | Eff | Risk | Hot |
|---|---|---|---|---|---|---|---|---|---|
| FB-1 | 54 | T | **Frozen** deployment copies `requiredStaff === content.firstSale.deploymentStaff` | catalog | – | **stored**; `> 0` | S | none | per study x week |
| FB-2 | 100-105 | R/T | Guardrail baseline and added false refusals re-derived (model behavior, capturedCalibrationService, `RUNTIME_GUARDRAIL_PROFILES.allowedBlockBps`) | wave12-guardrails, calibrated-routing | yes | Check `falseRefusal === baseline + added` (stored); bounds | S | none | per week row |
| FB-3 | 107-108 | T | `paidAccounts <= sum(population)`; `exchanges <= accounts x max(segment.exchanges)` | wave2-market | – | Hard bounds | S | none | per row |
| FB-4 | 168-170 | R | Row counts `=== feedbackRowCounts(study, paidUsage, sourceMatches)` (FEEDBACK_SAMPLING/CONSENTS rates) | feedback (unverified) | yes | Check that counts sum and are `<= consentAccounts` | M | low | per row |
| FB-5 | 171 | T | `cases <= RULES.casesPerWeek` | content | – | Hard bound | S | none | per row |
| FB-6 | 180,202,225 | T | `RULES.maximumHistory/maximumPerProduct/maximumCases` | content | – | Hard bounds | S | none | once |
| FB-7 | 185 | T | `protocol === RULES.protocol` | content | – | Supported-protocols list | S | none | per study |
| FB-8 | 190,200,215 | T | `endsWeek === start + RULES.weeks - 1`; `weeks.length` vs `RULES.weeks` | content | yes | **stored** `endsWeek`; check `weeks.length <= endsWeek - start + 1` | S | none | per study |
| FB-9 | 195 | R | `sourceModelFingerprint === releaseModelFingerprint(source)` | release-rehearsals | yes | Stored model identity fingerprint | S | none | per study |
| FB-10 | 197 | X | Sampling and consent ids must be authored | content | yes | Retired registry | S | none | per study |

## core/wave3-commerce-validation.ts (`assertWave3CommerceState`) and modules/business.ts

| ID | Lines | Kind | Compared | Depends on | GL | Fix | Eff | Risk | Hot |
|---|---|---|---|---|---|---|---|---|---|
| CO-1 | 27,29 | T/X | `<= RULES.invoiceHistoryLimit`; contracts `<= BUSINESS_CUSTOMERS.length + 1` | content | – | Hard bounds | S | none | once |
| CO-2 | 37-38; biz 45-52 | R/T | Retrieval `snapshot === retrievalEvidence(state, packet)`, which copies `COMMERCE_RULES.retrievalMaximumDocumentBonusBps/retrievalInputTokens/retrievalLookupWorkCUw/retrievalIndexMemoryMU` | wave3-commerce | yes | **stored** snapshot; check that the packet resolves and quality and coverage match the packet | S | none | per install + hosted contract |
| CO-3 | 45,84,99 | H | Literal research ids R6/R12 | – | admission | Admission only | S | none | per item |
| CO-4 | 48 | T | `requiredStaff === RULES.retrievalInstallStaff` | content | admission | **stored** | S | none | per install |
| CO-5 | 61,64-65 | T | Upkeep `=== accounts x RULES.retrievalDataStaffPerOrganization`; literal 80 | content | yes | Store `dataStaffPerOrganization` (**new**) on the install | S | none | per install |
| CO-6 | 71-73 | X/H | Customer must be in BUSINESS_BY_ID and `kinds` must include `contractKind` | content | yes | Retired registry | S | none | per contract |
| CO-7 | 80 | R | `getProductWorkloadMeasure(model, workload).fitBps === 10000` re-run | product-workloads | admission | Admission only | S | low | per contract |
| CO-8 | 83 | T | Model `>= customer.minimumScoreBps/minimumReliabilityBps` | content | admission | Admission only | S | low | per contract |
| CO-9 | 85 | R | `rights === getModelCommerceRights(...)` (inheritedModelRights) | model-runtime | yes | Keep (saved lineage) or store it | S | none | per contract |
| CO-10 | 92-93 | T | `setupFeeCents === customer.*SetupCents`; `weeklyPriceCents === workloadPrivatePrice(customer.*WeeklyCents, workload)` | content | yes | **stored**; `> 0`; ledger === stored (L95 already) | S | none | per contract |
| CO-11 | 96-97 | T | `requiredDeliveryStaff/supportStaffPerWeek === RULES` | content | yes | **stored** | S | none | per contract |
| CO-12 | 101-106 | R/T | Hosted workload formula (500 + extraInput tokens, 100 out, FAMILY_SERVING_MULTIPLIER, modelWorkBps), `weeklyRequests === customer.weeklyRequests`, memory formula, headroom, data staff | content + formula | yes | **stored**; `reservedWork === weeklyRequests x workPerRequest` (consistency) | S | none | per contract |
| CO-13 | 121-127,192-193 | T | Term arithmetic uses `customer.termWeeks` | content | yes | Store `contract.termWeeks` (**new**) | S | none | per contract + invoice |
| CO-14 | 124,128 | T | `RULES.consecutiveBreaches` | content | yes | Store `breachLimit` (**new**) | S | none | per contract |
| CO-15 | 133-134 | R | `usage.workload === getProductWorkloadMeasure(model, workload)` | product-workloads | yes | Bounds | S | none | per contract |
| CO-16 | 149,187; biz 293-295 | R/T | `credits === businessCredits(gross, service, customer.slaBps)` (`RULES.slaPenaltyBps`) | content | yes | Store `slaBps` and `slaPenaltyBps` (**new**) on the contract and invoice | S | none | per contract + invoice |
| CO-17 | 155-157 | R | `technicalErrorBps` formula (literals 9500/8000/2000/7000/3000) | literal + model | yes | Bounds | S | none | per contract |
| CO-18 | 186 | T | **Historical invoice** `grossCents === workloadPrivatePrice(catalogue weekly price)` | content | – | Check that it equals the contract's stored `weeklyPriceCents` for its generation | S | none | per invoice |
| CO-19 | 208 | T | `outsideBusinessOrganizations >= 0` (SEGMENT_BY_ID.business.population) | wave2-market | yes | as W1-14 | S | low | once |

## core/wave3-agents-validation.ts (`assertWave3AgentsState`)

| ID | Lines | Kind | Compared | Depends on | GL | Fix | Eff | Risk | Hot |
|---|---|---|---|---|---|---|---|---|---|
| AG-1 | 56-58 | T | Effective work `<=` physical x the fastest `content.hardware.servingMultiplier` | content.hardware | – | Hard bound (`<= physical x 10`) | S | none | per stage |
| AG-2 | 60,65,207,211 | T | Bounds from ALL_AGENT_ORDERS.length, MAX_ACTIVE_AGENT_JOBS, histories, AGENT_RECOVERY.maximumHandoffs, AGENT_INTAKE_WEEKS | content | – | Hard bounds | S | none | once |
| AG-3 | 62 | X | Claim key must belong to an authored order | content | yes | Retired registry | S | none | per claim |
| AG-4 | 79 | T | **`job.terms === ALL_AGENT_ORDERS[templateId]`**: frozen terms must equal today's offer | wave3-agents/wave7-agents | yes | **stored** terms; check shape and bounds | S | none | per job |
| AG-5 | 63,81 | T | `cycle === floor(acceptedWeek / AGENT_INTAKE_WEEKS)` | content | yes | **stored** cycle; check `orderId` format | S | none | per job |
| AG-6 | 82 | R | `evidenceKey === agentEvidenceKey(seed, ...)` | agents | admission | Hash format only | S | none | per job |
| AG-7 | 86 | T | Fee `=== definition.setupCents` | content | yes | Use `job.terms.setupCents` | S | none | per job |
| AG-8 | 89,117,218 | H | Literal R9/R10/R11, `'action-receipts'`, `content.research` must contain R9 | – | admission | Admission only | S | none | per job |
| AG-9 | 94 | R | `job.model` snapshot equals the current model, including `workBps === modelWorkBps(model)` | model-runtime | admission | Compare with the stored model identity fingerprint | S | none | per job |
| AG-10 | 96 | R/T | `agentMeetsOrder(definition, job.model)` uses current thresholds | agents | admission | Admission only | S | low | per job |
| AG-11 | 121-122 | R | `agentRecoveryRequirements(source)` | agents | yes | Keep (saved inputs), low priority | S | none | per recovery |
| AG-12 | 128-160 | R/T | **Full replay** of every job's stage history (`createAgentRecovery`/`freshReplay` + `completeAgentStage`, outcome draws, fees); L144 `h.work/staff/tokens/calls === agentStageNeeds(replay)` (stage cost content) | agents (unverified), content | yes (execution) | Check that the stage journal is ordered and consecutive, the sums equal the job meters, the terminal status is consistent, and invoices match stored terms. Store stage requirements on each history entry (already stored as `h.work` and so on) | L | med (forged-but-plausible histories pass) | **per job x stages (hot)** |
| AG-13 | 180,188-192 | R | Action receipts and invoice/penalty facts come from the replay | agents | yes | Check that receipts link to jobs and invoices to `job.terms` fees | M | low | per job |
| AG-14 | 214 | T | Revenue/penalty totals `<= count x max(current order fees)` | content | – | Hard bound or the sum of retained jobs | S | none | per company |

## core/wave27-canary-validation.ts (`assertWave27CanaryState`, `assertCanaryReceipt`, `assertCanaryUsage`)

| ID | Lines | Kind | Compared | Depends on | GL | Fix | Eff | Risk | Hot |
|---|---|---|---|---|---|---|---|---|---|
| CN-1 | 24-35,52-54 | R | Cohort work, memory and tokens recomputed with `requestMeter(model, features)` | product-models | yes | Store `meter` (**new**) on the canary at start | S | none | per observation x arm |
| CN-2 | 42 | T | `accounts <= SEGMENT_BY_ID.population` | content | – | Hard bound | S | none | per segment |
| CN-3 | 43-44 | R | `observedCanaryOutcomes(...)` re-derived | canary-traffic (unverified) | yes | Check that outcomes sum to `executedRequests` | M | low | **per observation x arm x segment (hot)** |
| CN-4 | 57,61 | T | Cloud and owned rates and multipliers vs content rent and hardware (validatedFacilityRate) | content | yes | as FT-1 | S | none | per arm |
| CN-5 | 83-86 | R | Deterministic assignment uses `SEGMENT_BY_ID.exchanges` | content | yes | Check that disjoint sums equal totals | S | none | per observation |
| CN-6 | 99,141 | R | `canaryFulfillment` | canary-traffic | yes | Keep (saved inputs) | S | none | per observation |
| CN-7 | 102,155 | T | Token prices `priceCents x 5/3, x 25/3` | formula | yes | Store prices (**new**) on the canary | S | none | per observation |
| CN-8 | 131 | R | `usage.workload === canaryWorkloadMeasure(...)` | canary-traffic | yes | Bounds | S | none | per usage |
| CN-9 | 165,193 | T | `RULES.maximumHistory/maximumObservations` | content | – | Hard bounds | S | none | once |
| CN-10 | 177-178 | T | `shareBps` must be in RULES.shares; sample within min..max; budget `<= RULES.maximumBudgetCUw` | content | admission | Bounds | S | none | per canary |
| CN-11 | 182 | R | `evaluatedReleaseIdentityReason` x2 (RI) | release-identity | **yes**: release-canary L202 stops a running canary ("configuration") | as RI | M | med | per canary |
| CN-12 | 189 | R | `evidenceKey === canaryEvidenceKey(state, ...)` | release-canary | admission | Hash format | S | none | per canary |
| CN-13 | 192 | R | `budget >= sampleFloor x requestMeter(candidate).work` | product-models | admission | Admission only | S | none | per canary |
| CN-14 | 198-202 | R | `automaticCanaryDecision` on every observation prefix (O(n²)); `assessCanary` | release-canary | yes | Store `decision` per observation (**new**); check the stored status sequence | M | low | **O(observations²)** |
| CN-15 | 214-220 | T | A qualified canary must satisfy the current `RULES.regressionBps/maximumCostRatioBps/minimumFulfillmentBps` | content | yes | Store `qualification` thresholds (**new**) | S | low | per canary |
| CN-16 | 235-237 | H/R | Stop decision code, severity and **message text** must equal a re-run of `automaticCanaryDecision` | release-canary | yes | Compare the code only, against the stored decision | S | none | per stopped canary |

## modules/release-identity.ts and modules/facility-tariffs.ts (shared helpers)

| ID | Lines | Kind | Compared | Depends on | GL | Fix | Eff | Risk | Hot |
|---|---|---|---|---|---|---|---|---|---|
| RI-1 | ri 15-17 | R | `modelFingerprint === policyModelFingerprint(model)`; runtime hash | policy-holdouts | yes (getEvaluatedReleaseIdentity, canary, appliance) | Stored model identity fingerprint | S | none | per call |
| RI-2 | ri 18-19 | T/R | `paidPolicyCapabilityBaseline` (PH-1) and `policyReleaseRejection` (PH-3) | – | yes | as PH | – | – | per call |
| RI-3 | ri 23-27 | R | Builds a fresh, unfrozen `scoped` state, so `rememberFor` never caches and the 100-case policy report is re-derived on **every** call (see bugs) | policy-holdouts | yes | Look the report up by its stored id | S | none | **per call (hot)** |
| RI-4 | ri 29-30 | R | Rights `=== inheritedModelRights(state, model, content)` (lineage walk; content seedModel/RIVAL_STARTS) | model-runtime | yes | Keep or store | S | none | per call |
| FT-1 | ft 26-37, 41-71 | T | `validatedFacilityRate`/`assertFacilityTariffGrant`: the saved receipt rate must equal the CURRENT base rate (`content.opening.rentCentsPerCUWeek`, `hardware.variableCentsPerCUw` or `chipDesignValues`) adjusted by the profile's current discount. Used by canary, guardrails, assurance, batch, synthetic and rehearsals. | content.hardware, profiles | yes (live tariffs) | **stored** rate; check `>= 0` and, when a `facilityTariff` binding exists, that the profile was active in that interval | M | none | **per receipt across 6 systems (hot)** |

## core/wave8-costs-validation.ts (`assertWave8ComputeCosts`)

| ID | Lines | Kind | Compared | Depends on | GL | Fix | Eff | Risk | Hot |
|---|---|---|---|---|---|---|---|---|---|
| CS-1 | 34 | T | Every historic pool calls FS-1 | profiles | – | as FS-1 | S | none | per pool x report |
| CS-2 | 40,184,194,197 | T | `RULES.maximumRequestsPerReport/historyWeeks/maximumPoolsPerReport/maximumFactsPerReport` (lowering one breaks saves) | wave8-costs content | yes | Hard bounds | S | none | once |
| CS-3 | 102-109 | R | `effective === min(..., physical x getPoolMultiplierBps(pool, ..., content))`; capacity via `getPoolWorkCapacityCU` | compute-pools | yes | Use the saved pool bps fields | S | none | per grant |
| CS-4 | 190 | T | `protocol === RULES.protocol` | content | – | Supported list | S | none | per report |
| CS-5 | 192 | T | **Historic `report.cloudRentCentsPerCUWeek === content.opening.rentCentsPerCUWeek`** | catalog | – | **stored**; `> 0` | S | none | per report |
| CS-6 | 227-229 | R | Owned variable cost `=== sum(physical x getPoolWorkCostRate(pool, request))` | compute-pools (formula over saved pool) | yes | Keep (saved inputs), but freeze the formula version | S | none | per report |
| CS-7 | 231-233 | R | **Whole report `=== calculateComputeCostReport(snapshot)`**: workloads, poolUsage, activities and totals are re-derived and compared by deep equality | compute-costs (unverified) | yes (writer) | Check only the cent and work reconciliations (L224-236 already do most of them) | M | none | **per report x companies x historyWeeks (hot)** |
| CS-8 | 245-246 | R | Current week `fixedCents === getInfrastructureBaseCost(state, content)`; `pools === getComputePools(state, content)` | compute-pools, content.infrastructure/hardware | yes | Drop it; the ledger already reconciles | S | none | per company (heavy) |

## core/wave12-guardrails-validation.ts (`assertRuntimeGuardrails`, `assertRuntimeGuardrailUsage`) and modules/runtime-guardrails.ts

| ID | Lines | Kind | Compared | Depends on | GL | Fix | Eff | Risk | Hot |
|---|---|---|---|---|---|---|---|---|---|
| GR-1 | 42-48 | R/T | Per route model: `policyHoldoutReport` (PH-3), fingerprint, `paidPolicyCapabilityBaseline` (PH-1), `policyReleaseRejection`, rights | policy-holdouts | yes | Check stored report ids resolve and are earlier; stored model fingerprint | M | med | per model x install |
| GR-2 | 67 | R | `assertCalibratedRoutingBinding` (CR-1, 4 workload re-derivations) | – | yes | as CR-1 | M | med | per install |
| GR-3 | 72 | R | `secondaryShareBps === measureCapturedCalibration(...)` | calibrated-routing | yes | **stored**; bounds | S | none | per install |
| GR-4 | 73 | T/X | `secondaryShareBps` must equal a current ROUTING_POLICIES share | strategic-variety content | yes | Bounds 0..10000 | S | none | per install |
| GR-5 | 85,129,166-167,175 | T | `RULES.maximumWeeklyWork/maximumWeeklyStaff` caps on history and historic requests | content | yes | Store caps (**new**) on the install | S | none | per install |
| GR-6 | 87-94 | T | Tariffs and multipliers vs content (FT-1) | content | yes | as FT-1/FR-2 | S | none | per receipt |
| GR-7 | 100-101 | R | `chipDesignValues(design)` servingBps and rate | wave4-hardware formula | yes | **stored** | S | none | per receipt |
| GR-8 | 112,184,235 | T | `RULES.maximumReceiptBuckets/maximumHistory/maximumPerProduct` | content | – | Hard bounds | S | none | once |
| GR-9 | 196 | T | `protocol === RULES.protocol` | content | – | Supported list | S | none | per install |
| GR-10 | 206 | R | `evidenceKey === runtimeGuardrailEvidenceKey(seed, RULES.protocol)` | runtime-guardrails | admission | Hash format | S | none | per install |
| GR-11 | 209-210 | T | `requiredWork/requiredStaff === RULES`; `memoryMU === runtimeGuardrailRolloutMemory` (requestMeter + PROFILES.memoryMU) | content | admission | **stored** | S | none | per install |
| GR-12 | 227 | R | `audit === runtimeGuardrailAudit(state, installation)` (re-runs RULES.cases probes plus calibration) | runtime-guardrails | yes | Check that audit totals reconcile with the saved cases | M | low | **per active install (hot)** |
| GR-13 | 257,264 | T | `requestWork > PROFILES[p].workPerRequestCUw`; `checkWork >= checked x PROFILES.workPerRequestCUw` | content | yes | Store `checkWorkPerRequest` (**new**) on the meter | S | none | per usage |
| GR-14 | 258-271 | R | Baseline unsafe; `meter === measuredRuntimeGuardrailUsage(...)`; baseline false refusals from behaviorMeter/capturedCalibrationService | runtime-guardrails, product-models | yes | Check count sums and bounds | S | none | per usage |
| GR-15 | 274 | R | `runtimeGuardrailInputsMatch` (re-derives the binding through modelBinding, which calls policyHoldoutReport) | runtime-guardrails L39-80 | **yes**: `activeRuntimeGuardrail` silently disables a paid guardrail if the re-derived binding differs | Compare the stored binding's model ids with the current deployment and routing model ids | M | med | per usage |
| RG-1 | rg 39-46 `modelBinding` | R | Task example: binding = re-derived `policyHoldoutReport` + `paidPolicyCapabilityBaseline` + `policyModelFingerprint` each week | policy-holdouts | yes (installation, activity, assurance) | Read the stored policy report id on the model; fingerprint from the stored identity | M | med | per product per week |

## core/wave13-assurance-validation.ts (`assertAssuranceState`)

| ID | Lines | Kind | Compared | Depends on | GL | Fix | Eff | Risk | Hot |
|---|---|---|---|---|---|---|---|---|---|
| ASR-1 | 59-60 | R | `installation.audit === runtimeGuardrailAudit(...)` again (duplicates GR-12) | runtime-guardrails | – | Compare with `qualification.auditFingerprint` (stored) only | S | none | **per qualification (hot)** |
| ASR-2 | 62 | R/T | `assuranceAuditQualifies(installation, buyer)` uses current buyer thresholds | wave13-assurance | yes | Store `qualified` (it is implied by the record; drop the check) | S | low | per qualification |
| ASR-3 | 68 | R | `meter === assuranceMeter(state, binding, profile)` | assured-api (unverified) | yes | **stored**; bounds | S | none | per qualification |
| ASR-4 | 74,86-87,100 | T | `requiredOnboardingStaff === RULES.onboardingStaff`; `maximumWeeklyOnboardingStaff` caps | content | yes | **stored**; store the cap (**new**) | S | none | per contract |
| ASR-5 | 117,125-126,132-133 | T/R | Tariffs and multipliers (FT-1) and `chipDesignValues` | content | yes | as FT-1 | S | none | **per invoice** |
| ASR-6 | 169 | R | `billed === assuranceInvoiceAmount(gross, service)` | assured-api | yes | Check `billed + credits === gross` and `billed <= gross` | S | none | per invoice |
| ASR-7 | 175 | R | Current week `qualified === assuranceQualificationMatches(state, contract)` | assured-api → activeRuntimeGuardrail (GR-15) | yes | Bounds | S | low | per contract |
| ASR-8 | 186-188 | R | Historic request `=== assuranceServingRequest(...)` | assured-api | yes | Compare the key fields with the stored meter | S | none | per invoice |
| ASR-9 | 226,252,288 | T | `RULES.maximumContracts/maximumInvoices/maximumQualifications/maximumTermsPerBuyer` | content | – | Hard bounds | S | none | once |
| ASR-10 | 236-248 | T/X | Buyer must be in ASSURANCE_BY_ID; `setupFeeCents === RULES.setupFeeCents`, `weeklyRequests/weeklyPriceCents/supportStaffPerWeek === buyer`, `slaBps === RULES.slaBps` | content | yes | **stored**; bounds; retired registry | S | none | per contract |
| ASR-11 | 270,301 | T | `termEndsWeek === start + RULES.termWeeks` | content | yes | **stored**; `>` start | S | none | per contract |
| ASR-12 | 290 | T | `signedWeek >= previousEnd + RULES.reofferDelayWeeks` | content | yes | Admission only; check no overlap | S | none | per buyer |

## core/wave4-hardware-validation.ts (`assertWave4HardwareState`)

| ID | Lines | Kind | Compared | Depends on | GL | Fix | Eff | Risk | Hot |
|---|---|---|---|---|---|---|---|---|---|
| HW-1 | 52 | T | `<= GEN2_SILICON_RULES.maximumReceiptBuckets` | content | – | Hard bound | S | none | per design |
| HW-2 | 78-87 | R/T | Successor receipt base multiplier `===` hardware training/serving multiplier x (CHIP_RULES.fabricCrossRackBps or content crossRackTrainingBps) and `=== getHistoricalPoolTrainingMultiplier` (profile table) at first and last week | content, profiles | yes | **stored** multipliers; bounds; check the specialization id was active | M | none | per receipt x 2 weeks |
| HW-3 | 158-159 | T | Stage requirements `=== chipDesignValues/chipPrototypeValues` (CHIP_RULES formula) | wave4-hardware | admission | **stored** | S | none | per design |
| HW-4 | 203,311 | H | Literal R16/R14 | – | admission | Admission only | S | none | per design |
| HW-5 | 206 | T | `designFeeCents === values.designFeeCents` | CHIP_RULES | admission | **stored**; ledger === stored | S | none | per design |
| HW-6 | 224-225 | R/T | Successor prototype `policyModelFingerprint` plus PH-1 | policy-holdouts | admission | Stored fingerprint | S | none | per design |
| HW-7 | 228 | T | `prototype.feeCents === prototypeValues.feeCents` | CHIP_RULES | admission | **stored** | S | none | per design |
| HW-8 | 232 | R | `qualifiedYieldBps === qualifiedChipYieldBps(seed, company, spec)` ((6 or 7 + roll) x 1250) | chips.ts L72-76 | yes | **stored**; bounds 0..10000 | S | none | per design |
| HW-9 | 246-252 | R/T | Batch arrival, attemptedCU, yield, usableCU and purchase `=== chipProductionTerms(design, racks, content.infrastructure.rackCU, foundry)` (CHIP_FOUNDRIES weeks, priceBps, yield bonus; spec purchaseCentsPerCU, deliveryWeeks) | silicon-market | yes | **stored**; `usableCU <= attemptedCU`; ledger === stored | S | none | per batch |
| HW-10 | 247 | X | `racks` must be in [1, 2, 4] | literal | yes | Bound 1..16 | S | none | per batch |
| HW-11 | 276 | X | Buyer must be in HARDWARE_BUYERS | content | yes | Retired registry | S | none | per sale |
| HW-12 | 282-285 | R/T | Sale arrival `=== ordered + terms.leadWeeks`; `hardwareBuyerFit(design, buyer, terms)` uses current buyer specs | silicon-market | admission | Store `leadWeeks/racks/priceCents/costCents` (**new**) on the sale | S | none | per sale |
| HW-13 | 288,293 | T | Cost fact `=== terms.costCents`; revenue `=== buyer.priceCents` (**the sale stores no price**) | silicon-market | yes | as HW-12 | S | none | per sale |
| HW-14 | 295,303-305 | T | Historic bookings vs `CHIP_FOUNDRIES.rackSlots` and `buyer.racks` | silicon-market | yes | as AP-10 | S | low | O(n²) |
| HW-15 | 317-318 | T | Fabric `requiredWeeks/Staff/Work/purchase === CHIP_RULES.fabric*` | CHIP_RULES | admission | **stored** | S | none | per fabric |
| HW-16 | 332,342-345 | T | `CHIP_RULES.servingHistoryWeeks/maxDesignsPerCompany/maxBatchesPerCompany`, `GEN2.maxSuccessorsPerCompany`, `maxFacilitiesPerCompany + 1` | content | – | Hard bounds | S | none | once |

## core/wave14-batch-validation.ts (`assertBatchState`)

| ID | Lines | Kind | Compared | Depends on | GL | Fix | Eff | Risk | Hot |
|---|---|---|---|---|---|---|---|---|---|
| BT-1 | 47,55-57 | T | Tariffs and multipliers vs content (FT-1) | content | yes | as FT-1 | S | none | per receipt |
| BT-2 | 65-66 | R | `chipDesignValues(design)` | CHIP_RULES | yes | **stored** | S | none | per receipt |
| BT-3 | 73,75 | T | `RULES.maximumReceiptBuckets`; scheduler cap `RULES.maximumWeeklySchedulerWorkCUw` | content | yes | Store the cap (**new**) | S | none | per scheduler |
| BT-4 | 138-139 | T | Scheduler `fee/requiredWork/requiredStaff/memoryMU === RULES` | content | admission | **stored** | S | none | per scheduler |
| BT-5 | 153-154,173 | T | `RULES.maximumWeeklySchedulerStaff` | content | yes | Store the cap (**new**) | S | none | per scheduler |
| BT-6 | 172,198,286 | T | Historic request `priority === RULES.schedulerPriority` or `servingPriorityBase + deadline`; literal `staffPriority === 60` | content | yes | Drop it: priority is allocator input, not evidence | S | none | per usage |
| BT-7 | 202 | R | `getPoolMultiplierBps(pool, ..., content) === receipt.multiplierBps` | compute-pools | yes | Compare with the saved pool trainingBps | S | none | per scheduler |
| BT-8 | 223-227 | R/T | Binding fingerprint and `workBps === modelWorkBps`; order `minimumScoreBps/minimumReliabilityBps` (current); PH-1 | content, model-runtime | admission | Stored fingerprint; thresholds checked at admission only | S | low | per job |
| BT-9 | 229-234 | R | `policyHoldoutReport`/`policyReleaseRejection` (PH-3) | policy-holdouts | yes | Use the stored `policyReportId` | M | med | per job |
| BT-10 | 237 | R | `job.meter === batchMeter(state, model, orderId)` | batch-inference (unverified) | admission | **stored**; bounds | S | none | per job |
| BT-11 | 252 | T | `staffRequired === RULES.commercialStaffPerWeek` | content | yes | Store it (**new**) on the job | S | none | per usage week |
| BT-12 | 272-273 | R | `batchServingRequest(...)` re-derived for pool placement | batch-inference | yes | Check the pool against `placementHistory` | S | none | per usage week |
| BT-13 | 313 | T | **`job.terms === BATCH_ORDER_BY_ID[orderId]`** | wave14-batch content | yes | **stored** terms; bounds | S | none | per job |
| BT-14 | 314,318,349 | T | `deadline === accepted + order.windowWeeks - 1`; caps in RULES.weeklyWorkCapsCUw; `claim <= RULES.maximumClaimsPerOrder` | content | yes | Use `job.terms.windowWeeks`; cap `> 0` | S | none | per job |
| BT-15 | 336 | T/H | Literal `paidAccounts <= 400` | literal | – | Hard bound | S | none | per job |
| BT-16 | 345-348 | T | `requiredWork === order.requests x meter.work`; `quotedCents === batchInvoiceAmount(order, ...)` (the current order, not `job.terms`) | content | yes | Use `job.terms` | S | none | per job |
| BT-17 | 409-433 | T | `RULES.maximumSchedulers/maximumJobs/maximumClaimsPerOrder/maximumJobsPerCompany` | content | – | Hard bounds | S | none | once |

## core/wave26-synthetic-validation.ts and modules/synthetic-evidence.ts, synthetic-training.ts

| ID | Lines | Kind | Compared | Depends on | GL | Fix | Eff | Risk | Hot |
|---|---|---|---|---|---|---|---|---|---|
| SN-1 | 28,105 | T | `RULES.maximumReceiptBuckets/maximumJobs` | content | – | Hard bounds | S | none | once |
| SN-2 | 38-45 | T | Tariffs and multipliers (FT-1) | content | yes | as FT-1 | S | none | per receipt |
| SN-3 | 58,136 | T | `RULES.generationWorkPerMlWeek` supervision ratio | content | yes | Store it (**new**) on the job | S | none | per job |
| SN-4 | 84 | T | `requiredStaff === RULES.reviewStaff/auditStaff` | content | admission | **stored** | S | none | per job |
| SN-5 | 90-91,98 | T | `RULES.maximumWeeklyStaff` | content | yes | Store the cap (**new**) | S | none | per job |
| SN-6 | 109 | X | Domain must be in SYNTHETIC_DOMAINS | content | yes | Retired registry | S | none | per job |
| SN-7 | 115 | T | `protocol === RULES.protocol` | content | – | Supported list | S | none | per job |
| SN-8 | 117,173 | H | Literal S1/S2 | – | admission | Admission only | S | none | per job |
| SN-9 | 119; se 58-82 | R/T | `syntheticTeacherReason/syntheticSourceReason` re-applied with current `RULES.minimumTeacherReliabilityBps/ScoreBps/minimumSourceUnits/QualityBps` and DATA_CATALOG | content | admission | Admission only | S | low | per job |
| SN-10 | 122-127 | R/T | Source and teacher fingerprints, `syntheticRights`, `syntheticModelAncestry`; `candidateUnits === RULES.candidateUnits` | synthetic-evidence | admission | **stored**; fingerprint vs stored model identity | S | none | per job |
| SN-11 | 130-131 | T | `generation.requiredWork === syntheticGenerationTerms(teacher)` (RULES.generationBaseWork x FAMILY_SERVING_MULTIPLIER x modelWorkBps); audit work and memory `=== RULES` | content + formula | admission | **stored** | S | none | per job |
| SN-12 | 150 | R/T | `audit === syntheticAudit(job)`; `acceptedUnits >= RULES.trainingEvidence` | synthetic-evidence (unverified) | yes | Check audit totals reconcile; store `minimumAccepted` (**new**) | M | low | per job |
| SN-13 | 155,159 | R | `packet === syntheticDataPacket(job)` | synthetic-evidence | creation | Check that provenance resolves | S | none | per job/packet |
| SN-14 | 167 | R | `validateSyntheticTraining(state, ...)`: a **command validator re-run at the current week** for every historical training run | synthetic-training | admission | Admission only | S | low | per run |
| SN-15 | 170-171 | R | `plan.synthetic === createSyntheticTrainingReceipt(...)` (RULES.teacherMarginBps/maximumTargetGainBps, FAMILY_DESIGNS ceilings) | synthetic-training | admission | **stored**; `target <= teacher` | S | none | per synthetic run |
| SN-16 | 109,117 | H | Literal research ids (see SN-8); the source exclusion regex `/holdout|audit|evaluation|reserved|policy/` is applied to saved sources | – | admission | Admission only | S | none | per job |

## modules/adapter-bank.ts (`assertAdapterTrainingPlan`, called at wave2-lab L153)

| ID | Lines | Kind | Compared | Depends on | GL | Fix | Eff | Risk | Hot |
|---|---|---|---|---|---|---|---|---|---|
| AD-1 | 53 | R | `validateAdapterTrainingOption(state, ...)`: a command validator re-run at the current state for a historical run | adapter-bank | admission | Admission only | S | low | per adapter run |
| AD-2 | 54 | R | `receipt === getAdapterTrainingReceipt(state, ...)` (current adapter memory rules) | adapter-bank | admission | **stored**; check `residentMU === base + adapter` (already L59) | S | none | per adapter run |

## core/wave9-rehearsals-validation.ts (`assertWave9ReleaseRehearsals`)

| ID | Lines | Kind | Compared | Depends on | GL | Fix | Eff | Risk | Hot |
|---|---|---|---|---|---|---|---|---|---|
| RH-1 | 36 | X | Routing policy literal economy/quality | – | yes | Check that it resolves | S | none | per rehearsal |
| RH-2 | 63 | R | `assertCalibratedRoutingBinding` per captured calibrated routing (CR-1) | – | yes | as CR-1 | M | low | per rehearsal (hot) |
| RH-3 | 110-124 | T/R | Tariffs and multipliers (FT-1), `chipDesignValues` | content | yes | as FT-1 | S | none | per receipt |
| RH-4 | 136 | R | `modelFingerprint === releaseModelFingerprint(model)` | release-rehearsals | yes | Stored model identity | S | none | per arm |
| RH-5 | 140 | R/T | `eligibleModel(state, model, productKind)` uses current product eligibility rules | product-models | admission | Admission only | S | low | per arm |
| RH-6 | 144 | R/T | `requiredWork === requestMeter(model, features).work x RULES.cases x RULES.exchangesPerCase`; memory formula | product-models, content | admission | **stored**; bounds | S | none | per arm |
| RH-7 | 147,193,213 | T | `RULES.maximumReceiptBuckets/maximumHistory/maximumPerProduct` | content | – | Hard bounds | S | none | once |
| RH-8 | 185 | R | `outcomes === releaseRehearsalOutcomes(model, configuration, evidenceKey)` (case bank re-run) | release-rehearsals (unverified) | yes (comparison view) | Check that outcome counts are `<=` cases and sum correctly | M | low | **per completed arm (hot)** |
| RH-9 | 200 | T | `protocol === RULES.protocol` | content | – | Supported list | S | none | per rehearsal |
| RH-10 | 209 | R | `evidenceKey === rehearsalEvidenceKey(...)` | release-rehearsals | admission | Hash format | S | none | per rehearsal |
| RH-11 | 216 | T | `requiredStaff === RULES.reviewStaff` | content | admission | **stored** | S | none | per rehearsal |

## core/development-plan-validation.ts (`assertDevelopmentPlansState`)

| ID | Lines | Kind | Compared | Depends on | GL | Fix | Eff | Risk | Hot |
|---|---|---|---|---|---|---|---|---|---|
| DP-1 | 48 (via 66) | X | Saved plan `suiteId` must be in a literal list of 4 suites | – | yes | Check that it resolves in EVALUATION_SUITES or a retired list | S | none | per plan |
| DP-2 | 78,180 | R | `isCanonicalSystemsBriefTerms` (SY-1) for pinned objectives and archives | systems-briefs | yes (development-projects L62) | **stored** terms; shape | S | low | per plan + archive |
| DP-3 | 97-101 | R/T | Saved `step.feeCents === preparationTerms(packet, content).feeCents`, or `getModelDesignForecast(state, ..., issuedWeek).feeCents` (a **full design forecast re-run**), or `TRAINING_RECIPES.feeCents` | lab-data, model-design, wave2-lab | admission | **stored**; the ledger already reconciles (L139-140) | S | none | **per step (forecast is heavy)** |
| DP-4 | 118 | T | Default recipe `content.firstTraining.id` | catalog | yes | Store `recipeId` in the payload (migration) | S | none | per step |
| DP-5 | 60,161 | T | `DEVELOPMENT_PLAN_LIMIT/DEVELOPMENT_ACTIVE_LIMIT` | contracts | yes | Hard bound | S | none | once |

## src/content/validate.ts (`validateContent`): blocks adding content and some balance numbers

These do not touch saves, but every engine start runs them (engine.ts L29, L367).

| ID | Lines | Kind | Compared | Fix | Eff |
|---|---|---|---|---|---|
| CT-1 | 238 (8) | X | Staff roles must be exactly `ROLES` (6) | Require the 6 as a subset; allow new roles | S |
| CT-2 | 251 (9) | X | Hardware must be exactly `['general', 'memory-rich', 'training']` | Require 'general'; others are free | S |
| CT-3 | 273 | T | `infrastructure.rackCU === 8 * U` (locks a balance number) | Keep only the existing bound (`<= 8U`) | S |
| CT-4 | 290-296 | X | Exactly 6 standard facility stages with fixed ids | `>= 1` stages, unique ids | S |
| CT-5 | 343 | X | `implemented` must match a literal list of research ids | Derive the list from the registered modules | S |
| CT-6 | 353-355 | X | Research roots and children must be exactly CORE_IDS (16) + S1-S6 + design/customization/AI ids; total count fixed | Required subset + unique ids + acyclic (already checked) | S |
| CT-7 | 10-14 | X | `CORE_IDS = R1..R16`, fixed PRIORITY_PARENTS map | As CT-6 | S |
| CT-8 | 435 | X | Roadmap must have exactly 31 waves (0-30) | Unique, consecutive waves | S |
| CT-9 | 138 | X | Clock speeds must be `[1, 2, 5]` | Ascending positive integers | S |
| CT-10 | 147-149 | X | Seed model family/architecture/status single-value enums | Allow any valid enum | S |
| CT-11 | 227 | T | `recruitmentCents === 5 x weeklyCents` (locks a balance ratio) | Bound (`>= weeklyCents`) | S |
| CT-12 | 231-235 | H | Only the hardware role may be research-gated, and only by R16 | Check that the gate resolves | S |

## src/core/command-shape.ts (queued commands, grepped only)

| ID | Lines | Kind | Compared | Fix | Eff |
|---|---|---|---|---|---|
| CMD-1 | imports L1-21 | X | Queued command payloads are checked against current HARDWARE_BUYERS, AGENT_TOOLS, OPTIONAL_BRIEF_IDS, TRAINING_WORKSPACES, facility regions and so on. Removing an id breaks saves that have it queued. | Retired registry, or drop invalid queued commands on load | S |

---

## Bugs and latent defects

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
