# Research expansion roadmap

Source audit: 23 November 2026, following the 0.39.1 workflow release. The original audit and proposal below are preserved as the design rationale. The provisional N1–N14 IDs are discussion references, not save identifiers.

## Implementation status — 0.40.0

The first complete loop from this roadmap is implemented as **R1B Workload-slice evaluation** (proposed N11) and **R8B Evidence-calibrated routing** (proposed N3). See [the 0.40.0 release record](releases/0.40.0.md) for actual rules, validation, and limitations. The catalogue now contains 68 discoveries.

The remaining twelve proposed discoveries are future work. They have not been added as placeholder unlocks or automatic bonuses. Numerical examples below describe the original proposal; the release record and authored content define the implemented prices and work requirements.

The implemented first protocol measures eight routine/demanding text slices with 40 fixed cases each. New calibration retains the product's ordinary primary request and token basis; paired measured cost ratios and selected-versus-primary outcome differences determine its live effects. Evaluation alone never changes skills, release eligibility, or live service. Unsupported feature, session, retrieval, or specialized workload contexts use explicit primary fallback. Existing presets retain their previous formulas.

## Recommendation

Expand the decisions made with research, then add discoveries that unlock those decisions. The catalogue already has substantial breadth, but funding an ordinary discovery is almost always the same action: pay an entry fee, allocate staff and research compute, and wait. Its interesting consequences occur later in model design, training, installation, or product operations. More names on the map would not fix that experience.

The smallest meaningful gameplay slice is **paid workload-slice evaluation followed by evidence-calibrated request routing**. A player would evaluate two models on the same workload slices, choose a quality floor for routing, and pay for installation. The visible result is a different balance of serving cost, hard-case quality, and coverage. Existing Economy/Balanced/Quality routing already provides different request shares; the proposed addition is a policy grounded in paired evidence and explicit constraints, not another set of percentage presets.

Ship the immediate UI improvement independently: a completed discovery should expose its actual application action in the persistent decision footer. “Review method” should remain secondary. Research unlocks an option; a separate paid run or installation realizes it; evaluation measures the result.

## What is already implemented

### Tree structure

The current catalogue contains **66 implemented discoveries and 105 prerequisite edges**. There are three entry nodes: R1 Evaluation suite, R3 Checkpoint automation, and D1 Support dialogue. The longest path contains eight prerequisite edges. Sixty discoveries descend from R1. Every prerequisite list is an AND requirement; there are no alternative-path or mutually exclusive discovery rules.

There are **24 terminal discoveries**. A terminal discovery is not necessarily a dead end in play: replay, low-bit models, bounded reasoning, customer appliances, and silicon all lead to useful production decisions. The structural issue is that many endpoints do not feed evidence or results back into subsequent research. The tree ends even when the product lifecycle could create another interesting experiment.

R12 Enterprise operations is a particularly broad junction: its seven direct dependants and eleven transitive descendants span advanced architecture, context, operations, facilities, and hardware. The three AI systems chains each contain four mostly linear discoveries. Adding every new branch behind R12 would reinforce an already concentrated progression path.

Only six ordinary discoveries have an additional practical evidence or hardware gate in `researchEvidenceGate`: R13 requires a suitable evaluated teacher; R14 needs compatible capacity; R15 needs a sufficiently capable evaluated assistant; R16 needs serving history; S5 needs an owned facility; S6 needs a completed accelerator buyer shipment. Most other admission gates concern prerequisites, cash, ownership, and duplicate work.

Sources: [catalogue](../../src/content/catalog.ts), [customization research](../../src/content/model-customization-research.ts), [AI systems research](../../src/content/ai-systems.ts), [research admission and progress](../../src/modules/research.ts), [research contracts](../../src/contracts/types.ts).

### Existing choices that should be easier to find

| Existing area | Actual decision and consequence |
| --- | --- |
| Training workspaces | D5 recomputation reduces training memory by 25% and adds 25% work. D6 large batches add 50% memory and reduce work by 15%. |
| Attention and precision | Grouped-query, sliding-window, hybrid attention, int8, and int4 change memory, work, and skill limits in different directions. A new paid model must earn its potential; old models retain their design. |
| Context and objectives | Extended/ultra-long context and focused objectives trade broader capability or lower costs for a specific strength. Ultra-long context increases evidence, training, serving, and memory requirements. |
| Retention and data | Replay already protects one or two retained skills using fixed shares. Feedback already supports representative or failure-focused sampling. Synthetic data already requires generation, paid review, source rights, and overlap filtering. |
| AI systems | Expert systems trade active compute against resident experts and routing/fabric needs; stateful models trade persistent state against memory and overhead; adaptive reasoning trades extra passes/checking against latency and completion. A design currently selects one of these system families. |
| Serving | Routing already offers Economy/Balanced/Quality policies with 80/60/20% secondary-model shares. Both models remain resident. Retrieval, evidence links, caches, guardrails, and canaries have separate installations and operating costs. |
| Hardware | Site specialization already improves serving or training at the expense of the other. Successor silicon already chooses additional memory or compatible throughput. These are existing mechanics, not proposed additions. |

Sources: [workspace and blueprint rules](../../src/content/model-designs.ts), [customization effects](../../src/content/model-customization.ts), [AI system calculations](../../src/modules/ai-systems.ts), [routing policies](../../src/content/strategic-variety.ts), [routing execution](../../src/modules/product-efficiency.ts), [site specialization](../../src/content/wave28-facilities.ts).

### Programs have a useful scaffold, but a limited set of questions

Architecture research repeats indefinitely with increasing cost and diminishing returns. Its four funding focuses—Balanced, Capability, Efficiency, and Reliability—change the potential of future designs. Edge unlocks at level one and Frontier at level three. This is useful progression, but primarily moves numerical limits rather than creating new experiment types.

Systems Programs have three tracks, Efficient/Persistent/Verified, with four authored stages each. A paid experiment freezes the exact model and operating terms, checks real quality, memory, latency, retention, or verified-completion constraints, and requires research staff and compute. One systems experiment runs at a time. The same exact model fingerprint cannot retry the same stage. Each passed stage adds 2% acquisition interest for matching workloads, capped at 8% per track. The constraints are visible before funding; this is paid qualification, not an uncertain hypothesis experiment.

Reuse those frozen protocols and real work accounting for new research. Give successful experiments a concrete new method or qualified operating profile, rather than another universal percentage improvement. Do not insert random “breakthrough chance” without a way to choose experiments, interpret failure, and change the next attempt.

Sources: [architecture programs](../../src/modules/model-research.ts), [systems experiment rules](../../src/modules/research-programs.ts), [program definitions](../../src/content/company-progression.ts), [existing systems briefs](../../src/content/systems-briefs.ts), [model challenges](../../src/content/model-challenges.ts).

## Proposed branches

Each branch below adds two concrete methods. Fourteen is an outline for staged development, not a release target. The important distinction is the new player decision and saved outcome. Every research unlock still needs a separate funded application where appropriate.

| Branch | Proposed discovery and prerequisites | New decision, tradeoff, and outcome |
| --- | --- | --- |
| **1. Data & learning** | **N1 Error-cluster curation**: R2A Deduplication + R1A Behavior cases; application requires a completed paid feedback review. **N2 Adaptive replay**: R4C Replay curricula + N1; application requires a baseline report for the retained skill. | N1 lets the player choose an observed failure slice for paid curation. More examples of that slice improve relevant training evidence while narrowing coverage; source rights and overlap checks remain. It extends existing broad failure-focused sampling. N2 chooses a retention floor and a bounded replay budget, reallocating that budget in response to measured forgetting during a paid run. Protecting old skills consumes work that could improve the target skill. Fixed replay shares remain available. |
| **2. Architecture & inference efficiency** | **N3 Evidence-calibrated routing**: R8 Request routing + N11 Workload-slice evaluation; requires compatible primary and secondary models with paired reports. **N4 Quantization recovery**: M7 4-bit weights + R13 Distillation; requires a licensed teacher and calibration data. | N3 adds a quality floor and a calibrated route decision derived from slice evidence. More secondary traffic saves compute but risks difficult cases; fallbacks increase cost. Both models and router overhead remain resident/paid. Existing routing presets continue working. N4 is a paid new-model recipe that recovers part of low-bit quality loss using teacher evidence; extra data and training work compete with accepting the original loss. It does not upgrade existing weights automatically. |
| **3. Reasoning & agents** | **N5 Tool-assisted reasoning**: A10 Candidate search + D3 Function calling + R10A Independent holdouts. **N6 Verifier distillation**: A11 Independent verification + R13 Distillation. | N5 chooses which reasoning stages may invoke named tools, within explicit permissions and budgets. Better completion on suitable tasks costs tool calls, latency, and new failure modes; it produces checked execution receipts. N6 trains a smaller checker against licensed teacher evidence, reducing verification work at the cost of false approvals or missed successes. Independent evaluation must measure those errors before the checker can qualify for outcome-sensitive work. |
| **4. Memory & grounded knowledge** | **N7 Retrieval-backed state**: A7 Selective memory + R6A Evidence links. **N8 Freshness policies**: N7 + A8 State contradiction repair. | N7 offers a runtime choice between bounded resident state and external per-customer retrieved state. External state saves session memory but adds lookup work, latency, and upkeep. N8 exposes a paid update/invalidation policy: frequent refresh and contradiction checks consume Data/serving work, while relaxed refresh allows stale or conflicting context to reduce service quality. Existing retrieval upkeep remains; the new element is a controllable lifecycle with observable consequences. |
| **5. Multimodal systems** | **N9 Document layout grounding**: M11 Multimodal curriculum + M10 Grounded curriculum. **N10 Cross-modal verification**: N9 + R10A Independent holdouts. | N9 adds a paired text/visual-structure training recipe and evidence format. Better layout-dependent extraction requires more evidence and encoding work and sacrifices some breadth. N10 checks agreement between the visual source and the textual claim; unsupported results can be withheld, adding latency/work and false-refusal risk. Visual-document customer briefs already exist; this branch must add measurable correspondence errors and delivery behavior, not just another multimodal score bonus. |
| **6. Evaluation & deployment reliability** | **N11 Workload-slice evaluation**: R1 Evaluation suite + R1A Behavior cases. **N12 Drift-triggered release review**: N11 + S3 Release telemetry. | N11 funds a report on explicit workload slices, with fixed evidence identity and sample limits. Comparing models reveals strengths hidden by aggregate quality; testing consumes staff/compute and changes no model skill. N12 selects monitoring thresholds and a re-evaluation budget for changes in live workload mix. Stricter thresholds catch degradation sooner but spend more work and can hold an otherwise acceptable release. Existing canaries and stop rules remain; the new mechanic is persistent workload-shift evidence and review triggers. |
| **7. Compute & hardware co-design** | **N13 Hardware-aware training trials**: D5 Activation recomputation + D6 Large-batch training + R12A Capacity forecast. **N14 Workload co-design**: R16 Chip feasibility + S5 Facility specialization + either M7 or A4, chosen as the funded protocol’s target. | N13 funds bounded pilot runs comparing real workspace/batch/pool behavior; a qualified profile helps choose a later full run but consumes capacity now. Existing free draft comparisons remain estimates. N14 qualifies a chip/site design for a frozen workload profile: gains apply to matching memory/compute patterns, with reduced flexibility for other work. This extends existing successor-silicon choices with workload compatibility rather than repeating its memory-versus-throughput choice. |

N14’s alternative target prerequisite would be a new protocol-level rule. It should not silently introduce OR prerequisites into the existing discovery schema. Either implement explicit protocol admission or author separate specializations after a common discovery.

## Rollout

### Phase 0 — reveal existing depth in the UI

Keep the five-row Choices list and optional full map. Keep the exact discovery’s application action visible after it is completed, even while reviewing requirements. In the method task, show the application and its costs directly rather than hiding it behind “Put it to work.” Use the existing exact-ID handoff to the designer, training form, product controls, or installation. Do not silently fund work or reset retained drafts.

Explain each discovery with three facts: **the option it unlocks, the separate work needed to use it, and its tradeoff**. Reuse authoritative descriptions and real application status. Do not add a second list of generic benefits or one accordion per new branch.

### Phase 1 — one complete evidence-to-operation loop

Implement N11 and N3 together as the first gameplay slice; if scope requires splitting, deliver the useful paid slice report first and preserve the later policy integration contract.

1. Pay to evaluate exact candidate models against the same named, versioned workload slices.
2. Review per-slice quality, behavior, compute, and sample limits alongside aggregate results.
3. Choose a route quality floor and inspect expected cost/coverage from those reports.
4. Fund the installation with exact primary/secondary/report/policy identities.
5. Observe actual routed service cost and quality; changing a model invalidates its prior calibration.

This requires genuine slice-specific outcomes and routing admission rules. A new report made only by splitting the existing aggregate score into cosmetic rows would not satisfy the design. Existing Economy/Balanced/Quality presets must keep their current semantics for old saves and for players who choose them.

Acceptance should prove that the two models can trade places across slices, tightening the floor changes route coverage and cost, insufficient or stale evidence blocks calibration, unsupported slices fall back explicitly, both models consume memory, and the report itself never improves model capability. Cover save round-trips and a progressed-save upgrade in addition to the new loop.

### Phase 2 — close the learning loop

Add N1/N2 and N6. Paid feedback and evaluation should inform the next data/model experiment; verifier cost and error tradeoffs should affect real workflow payouts. Reuse immutable report identities, source rights, and frozen run plans. Add lateral prerequisites from evidence and application results without making every branch depend on Enterprise operations.

### Phase 3 — introduce new outcome dimensions deliberately

Add the tool, state, multimodal, and hardware branches only when their new failure modes and resource consequences are modeled. These require more than catalogue entries: cross-modal agreement, state freshness, tool errors, and workload-specific hardware compatibility need persistent evidence and actual customer outcomes. Validate each as a complete playable loop before extending its node chain.

## Compatibility and design constraints

- Leave existing research IDs, completed discoveries, model plans, reports, and installations valid. Add optional specializations; do not retroactively move old capabilities behind new gates.
- Version new evaluation and calibration records. Preserve exact model/data identities and the existing next-week activation model.
- Keep paid staff, compute, source rights, and review requirements explicit. Research never creates free training data, free serving capacity, or an automatic upgrade to deployed models.
- Prefer choices within an experiment/design/runtime over permanent research exclusions. Resource opportunity cost can support distinct strategies without invalidating a long-running save.
- Bound the interface by branch/goal selection and one selected detail. A larger tree should add strategy, not scrolling.

## Audit limitations

This proposal is based on catalogue, admission, calculation, and UI source inspection; it is not a balance study or a claim that every late-game route has been playtested in this audit. The current formulas support substantial deterministic tradeoffs. New slice evidence, drift, cross-modal agreement, and calibrated policies require explicit new engine behavior and targeted tests before they can be described as shipped mechanics.
