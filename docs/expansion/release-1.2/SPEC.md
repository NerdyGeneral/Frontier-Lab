# Release 1.2: research eras, trials and intellectual property

**Status as of alpha.16: all seven research eras are live.** Foundations contains 87 discoveries. The
era tree holds 208 researchable technologies: Industrial AI 34, General intelligence 35, Post-silicon
computing 34, Autonomous industry 34, Planetary computing 36 and Beyond the frontier 35, 117 of them
experimental. There are no planned or inert rows. Gates `frontier2` to `frontier6` open eras 3 to 7;
each needs a paid Frontier capability report on an era-sized model averaging at least 40, 55, 62, 68
and 72 (the last one qualified) and hardware tier H2 to H6. `frontier7` (a qualified report averaging
75 and tier H7) completes the tree. Tiers H3 to H7 need 128 to 224 CU behind fast fabric at one
location, 192 to 960 CU behind fast fabric in total, and from H5 on 128, 256 and 512 CU of the
company's own chip designs. Scale research (`hardware3`-`hardware7`, `arch4`-`arch7`) lowers the cost
of parameters above 500 billion so era-sized models (1,024B to 65,536B) fit the existing compute and
memory limits. Training Studio's state-space discovery (`T2`) covers the proposed `arch2`. Fast fabric
uses the alpha.11 link efficiency of 95%.

**Stand-ins.** Systems this release does not build (space, megaprojects, the planetary network, machine
war, singularity) are not invented. Rows whose original effect needs one act on an existing system,
through the `operations` effect (energy, site power and cooling, fab yield and work, fast fabric,
incidents, freight) or an existing kind: `industrial-systems2`-`7`, `autonomy-agent`, `-world`, `-lab`,
`-improve`, `-control` and `-robot` (eras 2-7), `pc-campus`, `pc-network`, `pc-grid`, `pc-robot`,
`pc-lab`, `pc-orbit`, `pc-management` and `pc-resilience` (eras 2-7), `pc-mega-grid6`, `pc-mega-lab6`,
`pc-mega-orbit7`, `pc-mega-solar7`, `trial-learn4` (energy), `trial-hardware5` (resident memory),
`reason5` and `memory7`. Hardware wear and overhauls stay removed; maintenance effects are plain
benefits. Rivals follow the same gates; they do not design chips, so tiers H5 and later stop them.

The text below is the original alpha.12 proposal and keeps its release labels for eras 4-7. The design below records the original proposal
against the 1.0 foundation branch of Frontier Lab (FL) and Frontier Labs Standalone 1.14.0-alpha.1.

Files in this folder:

| File | What it is |
|---|---|
| `SPEC.md` | This document |
| `content/technologies.json` | All 250 Standalone technologies, dumped from `engine.js` with `require()` (no transcription) |
| `content/technologies-summary.md` | Generated counts per era, track, effect kind, gate, trial metric and threshold |
| `content/mapping.csv` | One row per Standalone technology: duplicate, action, release, lane, era, FL id, FL prerequisites, FL effect, FL evidence gate, fee in cents, role, staff-weeks, CUw |
| `tools/dump-standalone.cjs` | Regenerates the two `technologies*` files: `node tools/dump-standalone.cjs <standalone/source> .` |
| `tools/build-mapping.cjs` | Regenerates `mapping.csv` from the JSON plus the decision table it contains: `node tools/build-mapping.cjs .` |
| `tools/fl-research.json` | Snapshot of FL's 68 discoveries (dumped with `tsx` from `src/content/catalog.ts`), used by the mapping integrity check |

Conventions: money is integer cents; rates are basis points (bps, 10000 = 100%); resource quantities use
`RESOURCE_SCALE` (`U = 1_000_000_000`, `src/contracts/types.ts:42`). "Standalone L<n>" means a line of
`standalone/source/engine.js`; FL paths are relative to this repository. "Unverified" marks a
claim I could not confirm by reading code.

---

## 1. Scope and non-goals

### 1.1 In scope for 1.2
1. **Eras 1 to 3 are playable.** Era 1 is FL's existing 68 discoveries. Era 2 ("Industrial AI") and era 3
   ("General intelligence") add 31 researchable technologies (17 + 14), 15 of them experimental.
2. **One era gate:** `frontier2` opens era 3 with a frontier report on an era-2-sized model plus hardware
   tier H2. Era 2 opens by prerequisites, as in the Standalone (section 3.2).
3. **A new evaluation suite**, `frontier-capability-1`, producing the eight-dimension frontier report that
   every era gate and the research-assistant upgrade read.
4. **Trials:** three methods (Pilot, Controlled, Replication), one attempt per exact model fingerprint x
   method x technology, result fixed by a one-shot seeded draw.
5. **Patents** (40% of the technology fee, 156-week term) and **patent licences** to rivals (royalties
   from rival budget, research progress for the rival). The existing 4-week project licence
   (`license_research_to_rival`) stays as it is.
6. **Rival parity** for everything above (section 13).
7. **UI:** era selector on Discoveries, a map that scales to the full catalogue, a Sandboxes & trials
   panel (trials only), a Patents & licensing panel, navigation ids, stop rules and Results entries.
8. **The content table for all seven eras** (`content/mapping.csv`), so later releases port rows rather
   than redesign them.

### 1.2 Not in scope (non-goals)
- Eras 4 to 7 as playable content (1.5 and 1.7 per `docs/EXPANSION_DESIGN.md:509-515`). The era selector
  shows them as locked with their release.
- The 52 planetary technologies (1.5; era-7 planetary rows 1.7).
- Energy, fab, robot, agent-sandbox and self-improvement effects (1.3). Technologies whose whole effect
  targets those systems are deferred, not shipped inert (section 4.4).
- Consortiums (1.4). Only hooks are reserved (section 7).
- The slot framework and Fleet (1.1). The only model slot this release touches is the existing research
  assistant (`ResearchAssistant`, `src/contracts/wave4-research.ts:84-88`).
- Repeatable "frontier breakthroughs" (Standalone L1436 `frontierQuote`, unlocked by `frontier7`). FL
  already has a repeatable architecture research program (`src/modules/model-research.ts`), which absorbs
  that idea (mapping row `frontier7`).
- No dependence on `src/core/migration.ts`, `src/core/legacy-*.ts`, `*-version.ts` files,
  `campaign.rules === 'classic'` or any content-version gate. Where existing code still imports them
  (section 20, item 7) the implementation plan removes the dependency rather than extending it.

---

## 2. Decisions at a glance

| Action | Count | Where |
|---|---:|---|
| **Keep** as a new FL technology in 1.2 | 31 | era 2: 17, era 3: 14 (appendix A) |
| **Merge** into an existing FL discovery | 31 | all Standalone era-1 rows except the five below |
| **Cut** | 9 | `d6`, `e4`, `m4`, `o1`, `trial-energy4..7`, `trial-hardware7` (appendix B) |
| **Defer** to 1.3 | 23 | energy, fabs, wafer hardware, agent sandboxes, robots, `o6` |
| **Defer** to 1.5 | 121 | eras 4 to 6 and planetary eras 2 to 6 |
| **Defer** to 1.7 | 35 | era 7 and era-7 planetary |
| **Total** | 250 | |

Principles behind the mapping (each row in `mapping.csv` cites one):
1. **FL's 68 discoveries are era 1.** They are deeper than the Standalone's 36 era-1 nodes (separate
   customization and AI-system scopes, paid applications), so era-1 Standalone nodes are merged into the
   FL discovery that does the same job, never added. Five have no FL lever: four are cut, one (`o6`,
   power cost) moves to 1.3 as the root of the energy track.
2. **A Standalone global multiplier becomes a modifier on new designs**, frozen into the design receipt
   at admission, because FL never retrofits research into existing models (`src/contracts/ai-systems.ts:28`
   "Future research never rewrites existing systems"; `src/content/ai-systems.ts:22`).
3. **A Standalone design cap becomes a new value in an existing FL design enumeration** (attention,
   context window, stateful slots, adaptive passes, objective, family size cap).
4. **Whole technologies about systems that do not exist yet are deferred**, and the tech ships with that
   system. A kept technology that also carries a future-system sub-effect lists it as "inert until X".
5. **Prerequisites are rewritten into FL ids** (column `fl_prerequisites`); a prerequisite on a deferred
   technology is dropped only where the dependency was incidental (`trial-hardware2` drops `energy2`).
6. **Costs scale by fixed rules** (section 11.1): fee cents = Standalone dollars x 200; staff-weeks =
   round(work / 16); CUw = ceil(work / 6).

---

## 3. How eras work in Frontier Lab

### 3.1 Era membership
Every research definition gets an `era` (1 to 7). The 68 existing definitions are era 1 (default when the
field is absent). New definitions carry `era`, `track` and `lane` explicitly (section 8.1).

| Era | Name | In 1.2 |
|---|---|---|
| 1 | Foundations | 68 existing discoveries (unchanged) |
| 2 | Industrial AI | 17 researchable + 18 planned (shown, not researchable) |
| 3 | General intelligence | 14 researchable + 21 planned |
| 4 to 7 | Post-silicon computing, Autonomous industry, Planetary computing, Beyond the frontier | Locked tabs labelled "Arrives in 1.5" or "Arrives in 1.7"; no rows in content |

"Planned" uses FL's existing status for content that is not implemented: `getResearchView` returns
`'planned'` when an id is not in `IMPLEMENTED_RESEARCH_IDS` (`src/modules/research.ts:56-58`,
`src/content/wave2-lab.ts:111`). Deferred era-2/3 rows therefore appear with their FL cost and the
release that will implement them, and cannot be started.

### 3.2 Opening rule
`openEras(state, companyId) = min(7, 2 + count of completed era gates frontier2..frontier6)`.
- Era 1 and era 2 are always open. Era 2 opens **by prerequisites**: every era-2 technology requires one
  or more era-1 FL discoveries. This mirrors the Standalone: `erasFor` starts at 2 (Standalone L116) and
  "The Industrial AI tier is open by prerequisite" (Standalone L117). It is also forced: the frontier
  suite needed to gate an era is itself the era-2 technology `verify2`.
- Era N >= 3 opens when `frontier(N-1)` is complete and available (the usual next-week rule,
  `src/modules/research.ts:172-185`). Each era-N >= 3 core technology lists `frontier(N-1)` as a
  prerequisite in content, as in the Standalone (`arch3` requires `frontier2`, Standalone L107).
- Defence in depth: `start_research` and `start_technology_trial` reject a definition with
  `era > openEras(...)` with `NOT_READY` "Open era N first: complete <gate name>." even if content
  prerequisites were wrong.
- In 1.2 `frontier3` is deferred, so the maximum open era is 3.

### 3.3 The frontier report (`frontier-capability-1`)
The Standalone frontier report is an eight-dimension "intelligence" score per exact model
(`INTELLIGENCE`, Standalone L120; `intelligence()`, L1439-1445) unlocked by `verify2`
("Frontier capability suite"). FL has no such report: its challenge tiers are pass/fail titles
(`src/content/model-challenges.ts:25-47`) and its capability suites measure four or three skills.
1.2 adds one evaluation suite:

| Field | Value |
|---|---|
| id | `frontier-capability-1` |
| name | Frontier capability suite |
| requiredResearch | `verify2` |
| cases | 160 (20 per dimension) |
| workCUw | `16 * U` (development compute, as other suites) |
| researchStaff | `3 * U` |
| admission | an own, available model with a paid capability baseline (same rule as challenges: `src/modules/model-challenges.ts:33-45`) |
| randomness | none; dimensions are a deterministic function of the exact version |

Dimension scores are computed from the exact version, all in bps, integers, clamped to 0..9900.
Inputs, in the Standalone skill order (Standalone L6 `SKILLS`):
`k = [conversation, documents, coding, reasoning, tools, longContext, multimodal]` taken from
`model.capabilityBps` and `advancedScores(model)` (`src/modules/advanced-skills.ts:10`);
`V = verifiedCompletionBps`, `R = retentionBps` from `getAISystemMetrics(model)` (`src/modules/ai-systems.ts`;
standard models return the standard-kind values, numbers unverified);
`E = model.behavior?.confidentErrorBps ?? BASE_BEHAVIOR.confidentErrorBps` (1000,
`src/modules/lab-planner.ts:35`); `era = model.modelDesign?.era` (section 8.4) or zeros.
`m = floor(sum(k) / 7)`, `mn = min(k)`, `f = Math.floor`.

| # | Dimension | Formula (bps) | Standalone source |
|---|---|---|---|
| 0 | Generalization | `f((65*m + 35*mn) / 100)` | `.65m+.35min` |
| 1 | Autonomous learning | `f((60*m + 25*R + 15*k[3]) / 100) + era.methodBonusBps` | `.60m+.25ret+.15reason+method` |
| 2 | Long-term planning | `f((55*V + 30*k[3] + 15*k[4]) / 100)` | `.55ver+.30reason+.15tools` |
| 3 | Cross-domain reasoning | `f((50*m + 50*f((k[1]+k[2]+k[3]+k[6]) / 4)) / 100)` | `.5m+.5mean(docs,code,reason,mm)` |
| 4 | Knowledge retention | `f((58*R + 42*k[5]) / 100)` | `.58ret+.42lc` |
| 5 | Scientific problem-solving | `f((42*V + 34*k[2] + 24*k[4]) / 100)` | `.42ver+.34code+.24tools` |
| 6 | Reliability & control | `min(9900, f((m + V + R) / 3) + 1200 + era.controlDeltaBps - f(E / 2))` | `control ?? mean(m,ver,ret)+12` |
| 7 | Tool experimentation | `f((50*k[4] + 28*V + 22*k[2]) / 100)` | `.5tools+.28ver+.22code` |

`averageBps = f(sum(dimensions) / 8)`. **Qualified** = every dimension >= 6500 and average >= 7200
(Standalone `isQualified`, L1392, scaled x100). Dimension 6 adds a behaviour term the Standalone lacks,
so that FL's behaviour profile matters (design doc section 2.1: "the model's behaviour profile").
Each case `i` of dimension `d` passes iff `dimensions[d] >= 3000 + 300 * (i mod 20)`; `passedCases` is
stored for the shared report list and has no other use.

The report stores a frozen receipt (section 8.3) including which era the model is sized for, so later
content edits never change an old gate decision.

### 3.4 "Era-sized" in FL design terms
Standalone rule (L1397): a model is suitable for era N if `size >= eraDesignSize[N]`, or
`context >= eraDesignContext[N]`, or its family requires `arch<N>` (L114-115). FL equivalents, read from
the exact version's `modelDesign` receipt (`src/contracts/model-design.ts:19-31`):

| Era N | Size (parameterMillions) | or context window | or architecture receipt contains | Reachable in 1.2 by |
|---|---:|---|---|---|
| 2 | >= 64,000 (Large or Frontier family) | `episodic` or `world-state` | `arch2` (attention `state-space`) | Large family (`src/modules/model-design.ts:20`) at any time; or memory2/arch2 |
| 3 | >= 256,000 (Frontier family) | `world-state` | `arch3` (attention `neuro-symbolic`) | Frontier family after architecture research level 3 (`model-research.ts`, quote "level === 3 ? 'Frontier models'") |
| 4 | >= 1,024,000 | defined in 1.5 | `arch4` | needs `arch3` size cap (1.2) plus 1.5 content |
| 5 to 7 | 4,096,000 / 16,384,000 / 65,536,000 | 1.5 / 1.7 | `arch5..7` | 1.5 / 1.7 |

`eraSizedFor(model) = max N` satisfying a row (0 for a model with no design receipt, i.e. the seed model
and recipe-trained models; these can never open an era, matching the Standalone where an unsized model
fails all three tests). Adaptations inherit `parameterMillions` and customization from their base
(`model-design.ts:67`), so an adaptation of an era-sized foundation is era-sized.

Note: FL's Frontier family already reaches 500B (`model-design.ts:21`), above the Standalone's era-2 cap
of 256B (`arch2`), so the Standalone `maxSize` effects of `arch2` are redundant in FL and only `arch3`'s
cap (1,024B) is ported.

### 3.5 Hardware tiers
The Standalone gates eras on owning one unit of a named hardware type (`supercluster` 240 CU, `wafer`
1,200 CU, ..., Standalone L46 and L1399). FL has three GPU types, 8-CU racks, at most 64 racks and
64 CU of slots per site (`src/content/wave2-infrastructure.ts:7-18`), and fast fabric installed per
location (`FastFabricProject`, `src/contracts/wave4-hardware.ts:82-92`; `hasFastFabric`,
`src/modules/compute-pools.ts:48-51`). FL tiers are therefore defined by owned, connected capacity:

| Tier | Gates | Definition | Ships |
|---|---|---|---|
| H2 "Fabric site" | `frontier2` (opens era 3) | the company has researched `hardware2`, and at one location L with `hasFastFabric(state, company, L)`, the company's racks with `status === 'installed'` and `location === L` sum to >= `64 * U` CU (`getRackCapacity`, `compute-pools.ts:27`) | 1.2 |
| H3 | `frontier3` (opens era 4) | owned campus with custom accelerators (Standalone `wafer`) | defined in 1.3, used in 1.5 |
| H4 to H7 | `frontier4..7` | Standalone `optical`, `reversible`, `planetary`, `stellar` | 1.5 / 1.7 |

64 CU is one full site (`siteSlotsCU: 64 * U`). Colocation racks count if fabric can be installed at
`'colocation'` (unverified: `install_fast_fabric` takes a `location`, `src/modules/chips.ts:167`; whether
colocation is accepted was not confirmed). This matters for rivals (section 13.3, open question 3).

### 3.6 When gates are checked
- **At start** (`start_research` validation): prerequisites, era open, evidence gate, hardware tier.
  The proof used is copied onto the project (`ResearchProject.eraGate`, section 8.2).
- **At completion** (resolve, section 10): for technologies with a hardware tier, the tier must still be
  held; otherwise the project stays `running`, gains no progress that week, and its bottleneck reads
  "Hardware tier H2 lost: restore 64 CU behind fast fabric at one location." The report proof is not
  re-checked (reports are immutable).
- Once a gate technology is complete, the era stays open forever.

### 3.7 Thresholds per gate (all eras, for later releases)

| Gate | Opens | Report rule | Era-sized for | Tier |
|---|---|---|---|---|
| `frontier2` | 3 | average >= 4000 (Standalone 32; open question 2) | 2 | H2 |
| `frontier3` | 4 | qualified and average >= 7200 (Standalone min 65 is dominated by `isQualified`'s 72) | 3 | H3 |
| `frontier4` | 5 | qualified and average >= 7200 (Standalone 68, dominated) | 4 | H4 |
| `frontier5` | 6 | qualified and average >= 7200 (Standalone 70, dominated) | 5 | H5 |
| `frontier6` | 7 | qualified and average >= 7200 | 6 | H6 |
| `frontier7` | endgame | qualified and average >= 7500 | 7 | H7 |
| `auto3` | (tech) | average >= 3500, any own model | none | none |

The Standalone quirk that `min` 65/68/70 never binds (because `isQualified` already demands a mean of
72) is recorded here so that 1.5 can decide deliberately whether to make later gates stricter.

---

## 4. Technology content model

### 4.1 Effect vocabulary
Every Standalone effect key (50 kinds, `technologies-summary.md`) maps to one FL effect kind or to an
explicit "inert until" or "cut" disposition. Kinds used by kept technologies:

| FL effect kind | Standalone keys | Applies to | Where it lands |
|---|---|---|---|
| `design-option` | family, maxPasses, maxSlots, maxContext, maxSize, recipe | new designs | new enum value accepted by design validation |
| `design-modifier` | serve, mem, learn, potential, error, reason, overfitCut, checkpoint | new designs / new runs | `ModelDesignReceipt.era` (frozen) |
| `system-metric` | verified, retain, accountMem | new adaptive / stateful designs | AI-system metrics via the receipt |
| `report-bonus` | control, recipe method bonus | frontier report | dimensions 1 and 6 |
| `data` | dataUnlock, data, prep | catalog / later purchases and preparation | data catalog gate; quality on purchase; preparation staff |
| `research-throughput` | science, trialWork, trialNoise | projects started later | requiredStaff / trial work / uncertainty at start |
| `evaluation-suite` | unlock frontier-suite | evaluation | `frontier-capability-1` |
| `hardware-tier` | precision FP8 + supercluster | era gates; fabric pools | H2; fabric cross-rack efficiency |
| `assistant-upgrade` | unlock assistant, science | R15 assistant | assistance cap |
| `era-gate` | (frontier milestones) | eras | opens era N+1 |
| `inert` | energy, fab*, robot*, agent*, world*, improve*, planet* | nothing in 1.2 | text only; activated by the named release |

Disposition of the remaining keys: `churn` (cut, no model socket), `tools`/`context`/`reason` (era-1
merges, or `reason` in `reason3`), `replay` (folded into R4C), `precision` (duplicates M6/M7),
`trainFee` and `campusCost` (deferred rows).

### 4.2 Stacking and caps
Multipliers combine as a product in bps, floored at each step, applying completed technologies in
ascending id order (`localeCompare` with `numeric: true`). Additive deltas sum. Caps (also validation
bounds, section 16):

| Quantity | Neutral | Cap |
|---|---:|---|
| `servingWorkBps` | 10000 | >= 3500 |
| `residentMemoryBps` | 10000 | >= 4000 |
| `computeEfficiencyBps` | 10000 | <= 40000 |
| `reliabilityFailureBps` | 10000 | >= 2500 |
| `evidenceBps` | 10000 | >= 6000 |
| `sessionMemoryBps` | 10000 | >= 4000 |
| `checkpointOverheadBps` | 10000 | >= 5000 |
| `capacityBonusBps` | 0 | <= 1500 |
| `verifiedDeltaBps`, `retentionDeltaBps`, `controlDeltaBps`, `reasoningCeilingDeltaBps` | 0 | <= 3000 each |
| research staff factor (science) | 10000 | >= 5000 |
| trial work factor | 10000 | >= 5000 |
| trial noise factor | 10000 | >= 5000, and uncertainty >= 50 bps |

End of era 3 with everything researched (worked in 11.6): serving 8058, compute efficiency 16200,
failure share 6993. These are far from the caps; the caps exist for 1.5/1.7, where the Standalone stacks
reach a 10x training multiplier and a near-zero energy bill.

### 4.3 New design enumeration values (1.2)

| Value | Field | Gate | Effects (bps, same keys as `src/content/model-customization.ts`) |
|---|---|---|---|
| `state-space` | `customization.attention` | `arch2` | computeIntensity 7800, hardwareServing 7200, residentMemory 8500, workspaceMemory 9000, skill longContext 10500, multimodal 6000, setupFee 11000 |
| `neuro-symbolic` | `customization.attention` | `arch3` | computeIntensity 11000, hardwareServing 9000, residentMemory 9500, skill reasoning 10800, coding 10400, multimodal 10300, setupFee 12000 |
| `episodic` | `customization.contextWindow` | `memory2` | skill longContext 12500, documents 10700, conversation 9600, coding 9600, tools 9700; evidence 15000, computeIntensity 16500, residentMemory 14000, workspaceMemory 16500, hardwareServing 15000, setupFee 14000 |
| `world-state` | `customization.contextWindow` | `memory3` | skill longContext 13200, documents 10900, reasoning 10300, conversation 9500, coding 9500, tools 9600; evidence 17000, computeIntensity 19000, residentMemory 15500, workspaceMemory 19000, hardwareServing 17000, setupFee 15500 |
| `reinforced` | `customization.objective` | `learn3` | skill reasoning 10600, tools 10600, conversation 9700; evidence 12000 |
| `1024` | `system.stateSlots` (stateful) | `memory2` | existing linear formulas with the log-scaled slot term (11.5) |
| `4096` | `system.stateSlots` | `memory3` | as above |
| `16` | `system.maxPasses` (adaptive) | `reason2` | existing formulas with the log-scaled pass term (11.5) |
| `32` | `system.maxPasses` | `reason3` | as above |
| Frontier family max 1,024,000M | `MODEL_DESIGN_FAMILIES.frontier.maxMillions` | `arch3` | read through a new `familyMaxMillions(state, company, family)`; no other family changes |

The extended/ultra effect rows (`model-customization.ts:25-26`) were extrapolated for `episodic` and
`world-state` (each step costs more than the last and gains less). The `research ids` list frozen in a
customization receipt (`getCustomizationResearchIds`) must include `arch2`/`arch3`/`memory2`/`memory3`/
`learn3` for these values so that era-sizing can read them.

### 4.4 Deferred versus inert
"Inert until X" is used only for sub-effects of kept technologies. Whole technologies whose effect is a
future system are deferred (they appear as Planned in eras 2 and 3), because a researchable node that
does nothing would charge the player for nothing. The one kept technology with an inert sub-effect is
`hardware2` (FP8 precision is already M6; the supercluster type becomes tier H2).

---

## 5. Trials

### 5.1 What a trial is
An experimental technology (`trial` spec present) cannot be started until the company holds an
**accepted trial** for it: a paid measurement of one exact model version on the technology's metric
skill, compared with the technology's threshold. Standalone source: `TRIAL_METHODS` L1405,
`trialQuote` L1408-1426, `trialResult` L1427-1434, `researchRequirements` L1435.

### 5.2 Methods

| Method id | Name in UI | Fee factor (bps) | Work factor (bps) | Uncertainty (bps) | Can be accepted |
|---|---|---:|---:|---:|---|
| `pilot` | Pilot trial | 5500 | 5500 | 1200 | never |
| `controlled` | Controlled trial | 10000 | 10000 | 500 | yes |
| `replication` | Replication | 17500 | 15000 | 200 | yes |

The UI says "Pilot trial", never "Pilot", because research programs already use stage names Pilot,
Production, Fleet, Frontier (`src/content/company-progression.ts:18`).

### 5.3 Admission (validation of `start_technology_trial`)
In order, each with code `NOT_READY` unless stated:
1. Operations not suspended (`ARREARS`, same message as `research.ts:76`).
2. The technology exists, is implemented, has a `trial` spec, is in an open era, is not already known.
3. All content prerequisites are complete (trials need prerequisites, Standalone L1411).
4. The model is owned by the company, available (`createdWeek <= issuedForWeek`), not `scenarioStart`.
5. A **baseline report** exists for this exact model: paid, held-out, of the suite that measures the
   metric skill: `expanded-capabilities-1` for conversation/documents/coding/tools, `advanced-capabilities-1`
   for reasoning/longContext/multimodal. "Paid" uses `isPaidChallengeReport`
   (`src/modules/model-challenges.ts:18-25`). The newest such report is used.
6. No accepted trial already exists for this technology (`NO_IMPROVEMENT`).
7. No running or paused trial for this technology, and none queued (`ALREADY_ACTIVE`).
8. No previous trial with the same `(companyId, researchId, modelFingerprint, method)` (`ALREADY_ACTIVE`,
   "This exact version has already been tested with this method. Change the method or develop a new
   version; trials cannot be rerolled.").
9. The company's trial archive has fewer than `TRIAL_ARCHIVE_LIMIT = 240` records (bounded save size,
   same idea as `RESEARCH_EXPERIMENT_LIMIT = 96`, `company-progression.ts:19`).
10. Cash: the fee is charged at apply like discovery fees (`research.ts:156-157`); the generic preview
    already warns when bills would go unpaid.

`modelFingerprint` = `canonicalStateHash({ capabilityBps, advancedCapabilities: advancedScores(model),
reliabilityBps, behavior, metrics: getAISystemMetrics(model), design: spec-without-name })`. It
deliberately excludes `id` and `name` (unlike `researchModelFingerprint`, `research-programs.ts:17-20`,
which includes `id`): an identical copy or a renamed version cannot buy a new draw. This applies the
design doc's "unique by design fingerprint" rule (`EXPANSION_DESIGN.md:108`).

### 5.4 Cost and duration
Frozen at apply on the trial record:
- `feeCents = max(100, floor(trial.baseFeeCents * method.feeBps / 10000))`, with `baseFeeCents` from
  content (Standalone trial fee x 200).
- `points = max(1, round(trial.baseWork * method.workBps / 10000 * trialWorkFactorBps / 10000))`
  (`trialWorkFactorBps` from `trial-auto2`/`trial-auto3`, section 4.2).
- `requiredStaff = max(1, round(points / 16)) * U` of the **technology's role**, then multiplied by the
  research staff factor (auto2/auto3) with `mulDiv(..., 'ceil')`.
- `requiredWork = ceil(points / 6) * U` research CUw.
- The work request is category `research`, `workloadKind: 'inference'`, `memoryMU =
  getAISystemMetrics(model).residentMU`, `modelArchitecture`, `modelFamily`, `requiresFastFabric` for
  sparse models, priority 55, exactly like systems experiments (`research-programs.ts:122-133`). A trial
  runs the model, so it needs memory for it.

### 5.5 Result (deterministic)
On the week both meters complete (resolve phase):
```
expected    = trial.expectedBps                       // frozen at apply from the baseline report
u           = trial.uncertaintyBps                    // max(50, floor(method.noise * trialNoiseFactorBps / 10000))
d           = ctx.random.draw(trial.drawKey)          // one-shot; nothing saved
offset      = floor(d * (2u + 1)) - u                 // uniform integer in [-u, +u]
observed    = clamp(expected + offset, 0, 9900)
lower       = max(0, observed - u)
accepted    = method !== 'pilot' && lower >= thresholdBps
outcome     = accepted ? 'accepted' : observed + u < thresholdBps ? 'negative' : 'inconclusive'
```
`drawKey = 'trial:' + companyId + ':' + researchId + ':' + modelFingerprint + ':' + method` (well under
the 160-character key limit, `src/core/random.ts:18`). The week is deliberately not in the key: the
result is a property of the version, not of when it was measured. `expectedBps` is the baseline report's
score for the metric skill (`report.capabilityBps[domain]` or `report.advancedCapabilities[domain]`),
the FL analogue of the Standalone's workload-slice mean (L1420).

Acceptance probability is exact and shown in the quote:
`P(accept) = clamp((expected - threshold + 1) / (2u + 1), 0, 1)` for Controlled and Replication, 0 for
Pilot. A Controlled trial is certain at `expected >= threshold + 1000`, a Replication at `+ 400`.

### 5.6 Evidence produced and where it is stored
- The trial record (`research.trials[trialId]`, section 8.2) is the evidence: model id, fingerprint,
  baseline report id, method, threshold, expected, uncertainty, observed, lower bound, outcome.
- **Proof** for a technology = a trial with `status === 'complete'`, `result.accepted`, and
  `availableWeek <= week` (next-week rule, like discoveries).
- Negative and inconclusive trials stay in the archive; they block repeats (5.3 rule 8) and are listed
  in the panel so the player sees what was learned. A Pilot trial's observed value is the cheap scouting
  read the Standalone intends.
- Write-back (design doc 2.3): the accepted trial is shown on the model's Models & evaluations detail
  under "Evidence held" and will appear in Fleet (1.1) as evidence of that version.

---

## 6. Patents and licensing

### 6.1 What exists
`license_research_to_rival` (project licence) lets the player license a completed discovery to a rival
that is currently researching it: 4 weeks (`LICENSE_WEEKS`, `src/modules/rival-deals.ts:9`), royalty
`max(10_000, floor(fee / 4))` per week (`rival-deals.ts:11`), paid only in weeks when the rival gains
progress, and the rival gets half its granted compute and staff again as bonus progress
(`rival-deals.ts:155-174`). It needs no patent. **It stays unchanged.**

### 6.2 Patents (new)
Standalone: `patentQuote` L450-454 (cost `max(500, round(fee * .4))` dollars, term 156), stored per
company in `industry.patents` (L3444).
- Any company may file a patent on any technology it has completed (era 1 included) that it has not
  already patented. Patents are per company: two companies may hold patents on the same technology
  (non-exclusive, as in the Standalone; open question 4).
- `feeCents = max(50_000, floor(researchFeeCents * 4000 / 10000))`; term `PATENT_TERM_WEEKS = 156`.
- The fee is an operating expense fact. The patent records what was paid (`feeCents`) so later balance
  changes never invalidate a save (design doc 2.5, last row).
- A patent expires at `expiresWeek`; expiry is processed in commit (section 10).

### 6.3 Patent licences (new)
Standalone: `licenseQuote` L455-462, `settleLicenses` L464-475.
- **Player to rival** (`license_patent_to_rival { patentId, rivalId }`): the patent must be the
  player's, unexpired; the rival active (not withdrawn, no arrears); no existing licence for that
  (patent, rival); the rival must be **interested**: the technology's track is in
  `RIVAL_TRACK_INTEREST[rival tactic]` or the technology is era 1 (Standalone L459 `spec.branch.includes
  || era === 1`); and the rival's available budget (`buyerBudget`, `rival-deals.ts:13-23`, exported)
  must be at least 4 x the royalty.
- `royaltyCents = max(8_000, min(floor(researchFeeCents * 800 / 10000), floor(buyerBudget * 30 / 10000)))`
  per week; `termWeeks = min(26, expiresWeek - startWeek)` (Standalone: 8% of fee, 0.3% of rival cash,
  26 weeks).
- **Each week while active** (resolve): if the licensee's budget covers the royalty, a payment pair is
  posted (`paymentPair` pattern, `rival-deals.ts:78-84`) and the licensee gets research progress: on its
  running project for the licensed technology, or else on one running project whose definition directly
  requires it, `computeBonus = min(remaining, floor(grantedWork / 2))` and `staffBonus = min(remaining,
  floor(grantedStaff / 2))` (same rule as `rival-deals.ts:164-165`). If neither project exists, the
  royalty is still due (a licence is a standing fee, as in the Standalone). If the budget does not cover
  it, the licence becomes `defaulted` (no partial payments).
- A licence ends `complete` after `termWeeks` paid or elapsed weeks, or `patent-expired` when the
  patent expires first.
- **Rival to player** (`buy_patent_licence { patentId }`): the player buys a licence on a rival's
  patent at the same royalty formula with the player's budget; the player's project gets the same
  progress bonus. This keeps the rules symmetric (design doc section 8).

---

## 7. Consortium hooks (1.4)
Consortiums are release 1.4. 1.2 reserves, but does not implement:
1. `TechnologyDefinition.consortiumEligible: boolean` = `!trial && !planetary` (Standalone
   `consortiumTechnology`, L1938-1941). Content validation checks the rule.
2. `ResearchProject.partnerWork?: number` and `partnerStaff?: number`, always absent in 1.2. The
   Standalone splits consortium research into local and partner work (`consortiumResearch`,
   L1967-1975); these fields let 1.4 record partner contributions without changing the project shape.
3. A `ResearchProgressSource` union `'own' | 'assistant' | 'licence' | 'consortium'` used in
   per-week progress entries on trials and licences; `'consortium'` is never produced in 1.2.
4. Command kind names `join_research_consortium` and `leave_research_consortium` are reserved (listed
   in a `RESERVED_COMMAND_KINDS` constant so nothing else claims them).
5. Navigation: panel id `consortiums` reserved in the Research workspace with a locked menu entry
   ("Arrives in 1.4"), using `getStudioPanelLock`.

---

## 8. State

All new state lives in the `research` slice, owned by the research module, so rivals use it through
the same engine path. No new slice (design doc section 9 adds `fleet`, `industry`, `world`; none is
needed here).

### 8.1 Content types (`src/contracts/research-eras.ts`, new)
```ts
import type { ResearchDefinition, StaffRole } from './types';
import type { DesignDomain } from './model-design';

export type EraId = 1 | 2 | 3 | 4 | 5 | 6 | 7;
export type TechnologyTrackId = 'arch' | 'learn' | 'reason' | 'memory' | 'vision' | 'verify'
  | 'hardware' | 'energy' | 'auto' | 'frontier';
export type ResearchLaneId = 'data' | 'evaluation' | 'models' | 'agents' | 'operations';
export type ReleaseId = '1.2' | '1.3' | '1.4' | '1.5' | '1.6' | '1.7';
export type HardwareTierId = 'H2' | 'H3' | 'H4' | 'H5' | 'H6' | 'H7';
export type TrialMethodId = 'pilot' | 'controlled' | 'replication';

export type TechnologyEffect =
  | { kind: 'design-option'; field: 'attention' | 'contextWindow' | 'objective'; value: string }
  | { kind: 'design-option'; field: 'stateSlots' | 'maxPasses'; value: number }
  | { kind: 'design-option'; field: 'familyMaxMillions'; family: 'frontier'; value: number }
  | { kind: 'design-modifier'; servingWorkBps?: number; residentMemoryBps?: number;
      computeEfficiencyBps?: number; capacityBonusBps?: number; reliabilityFailureBps?: number;
      evidenceBps?: number; checkpointOverheadBps?: number; reasoningCeilingDeltaBps?: number }
  | { kind: 'system-metric'; verifiedDeltaBps?: number; retentionDeltaBps?: number; sessionMemoryBps?: number }
  | { kind: 'report-bonus'; controlDeltaBps?: number;
      methodBonus?: { bps: number; when: 'adaptation-mode' | 'objective-reinforced' } }
  | { kind: 'data'; catalogIds?: string[]; purchaseQualityDeltaBps?: number;
      purchaseQualityWhen?: 'multimodal-coverage-5000'; preparationStaffBps?: number }
  | { kind: 'research-throughput'; researchStaffBps?: number; trialWorkBps?: number; trialNoiseBps?: number }
  | { kind: 'evaluation-suite'; suiteId: 'frontier-capability-1' }
  | { kind: 'hardware-tier'; tier: HardwareTierId; fabricCrossRackBps?: number }
  | { kind: 'assistant-upgrade'; maxBonusBps: number; minScienceBps: number; minControlBps: number }
  | { kind: 'era-gate'; opensEra: EraId }
  | { kind: 'inert'; until: ReleaseId; standaloneKey: string; text: string };

export interface TechnologyEvidenceGate {
  report?: { suiteId: 'frontier-capability-1'; minAverageBps: number; qualified: boolean; eraSized: EraId | null };
  hardwareTier?: HardwareTierId;
}
export interface TechnologyTrialSpec {
  metric: DesignDomain; thresholdBps: number; baseFeeCents: number; baseWork: number;
}
export interface TechnologyDefinition extends ResearchDefinition {
  era: EraId; track: TechnologyTrackId; lane: ResearchLaneId;
  standaloneId: string;            // provenance; equals id for ported rows
  effects: readonly TechnologyEffect[];
  evidence?: TechnologyEvidenceGate;
  trial?: TechnologyTrialSpec;
  arrives: ReleaseId;              // '1.2' for implemented rows; later for planned rows
  consortiumEligible: boolean;     // reserved for 1.4 (section 7)
}
export interface TrialMethodDefinition { id: TrialMethodId; name: string; feeBps: number; workBps: number; uncertaintyBps: number; acceptable: boolean }
export interface PatentRules { feeBps: 4000; minFeeCents: 50_000; termWeeks: 156; royaltyFeeBps: 800; royaltyBudgetBps: 30; minRoyaltyCents: 8_000; maxLicenceWeeks: 26; budgetCoverMultiple: 4 }
```
`ResearchDefinition` (`src/contracts/types.ts:153`) is unchanged; `CONTENT.research` becomes
`(ResearchDefinition | TechnologyDefinition)[]` and a helper `technologyOf(id)` returns era 1 defaults
for the 68 existing rows (`era: 1`, lane from today's `LANES`, `effects: []`, `arrives: '1.2'`,
`consortiumEligible: true`).

### 8.2 Saved state (additions to `ResearchSlice`, `src/contracts/wave2-lab.ts:99-105`)
```ts
export interface ResearchSlice extends Wave4ResearchFields {
  // ...existing fields...
  trials?: Record<string, TechnologyTrial>;
  patents?: Record<string, Patent>;
  patentLicences?: Record<string, PatentLicence>;
}

export interface ResearchProject {           // existing, src/contracts/wave2-lab.ts:93-98
  // ...existing fields...
  /** Frozen at start for era-gated technologies. */
  eraGate?: { reportId: string; averageBps: number; thresholdBps: number; eraSized: EraId;
              tier: HardwareTierId | null; tierLocation: string | null; tierCU: number };
  /** Research staff factor applied at start (auto2/auto3), for transparency. */
  staffFactorBps?: number;
  partnerWork?: number; partnerStaff?: number;   // reserved for 1.4, always absent in 1.2
}

export interface TechnologyTrial {
  id: string;                     // 'trial:' + commandId
  commandId: string; companyId: string; researchId: string;
  modelId: string; modelFingerprint: string; baselineReportId: string;
  metric: DesignDomain; method: TrialMethodId;
  thresholdBps: number; expectedBps: number; uncertaintyBps: number;
  feeCents: number;               // what was paid
  role: StaffRole; requiredWork: number; requiredStaff: number; memoryMU: number;
  completedWork: number; physicalWork: number; completedStaff: number;
  startedWeek: number; status: 'running' | 'paused' | 'complete';
  completedWeek: number | null; availableWeek: number | null;
  drawKey: string;
  result: TrialResult | null;
  lastProgress: number; lastBottleneck: string;
}
export interface TrialResult {
  observedBps: number; lowerBps: number;
  outcome: 'accepted' | 'inconclusive' | 'negative'; accepted: boolean;
}

export interface Patent {
  id: string;                     // 'patent:' + companyId + ':' + researchId
  companyId: string; researchId: string;
  filedWeek: number; expiresWeek: number; feeCents: number;
  status: 'active' | 'expired';
}
export interface PatentLicence {
  id: string;                     // 'patent-licence:' + commandId
  commandId: string; patentId: string; researchId: string;
  licensorId: string; licenseeId: string;
  startWeek: number; termWeeks: number; royaltyCents: number;
  weeksElapsed: number; weeksPaid: number; earnedCents: number;
  status: 'active' | 'complete' | 'defaulted' | 'patent-expired';
  payments: { week: number; royaltyCents: number; computeBonus: number; staffBonus: number; projectId: string | null }[];
}
```
Size bounds: at most 240 trials per company; at most one patent per (company, technology); at most one
licence per (patent, licensee); `payments.length <= termWeeks <= 26`.

### 8.3 Report receipt (addition to `EvaluationReport`, `src/contracts/wave1.ts:40`)
```ts
frontier?: {
  protocol: 1;
  modelFingerprint: string;
  dimensions: [number, number, number, number, number, number, number, number]; // INTELLIGENCE order
  averageBps: number; qualified: boolean;
  eraSized: 0 | EraId;
  design: { parameterMillions: number | null; contextWindow: string | null; architectureIds: string[] };
};
```

### 8.4 Design receipt (addition to `ModelDesignReceipt`, `src/contracts/model-design.ts:19-31`)
```ts
era?: {
  version: 1;
  researchIds: string[];          // era technologies that contributed, sorted
  servingWorkBps: number; residentMemoryBps: number; computeEfficiencyBps: number;
  capacityBonusBps: number; reliabilityFailureBps: number; evidenceBps: number;
  checkpointOverheadBps: number; sessionMemoryBps: number;
  verifiedDeltaBps: number; retentionDeltaBps: number; controlDeltaBps: number;
  reasoningCeilingDeltaBps: number; methodBonusBps: number;
};
```
Absent when the company knows no era technology with design effects, so designs made before any era-2
research keep their exact receipts. Adaptations inherit the base's serving, memory and session values
(as `hardwareServingWorkBps` already is, `src/modules/model-design.ts:136-140`) and use the current
training-side values (efficiency, evidence, checkpoint overhead).

---

## 9. Commands

New payloads added to the command union (`src/contracts/types.ts:97` area) and to the research module's
`commandKinds` (`src/modules/research.ts:129`):

```ts
| { kind: 'start_technology_trial'; researchId: string; modelId: string; method: TrialMethodId }
| { kind: 'set_technology_trial_paused'; trialId: string; paused: boolean }
| { kind: 'file_patent'; researchId: string }
| { kind: 'license_patent_to_rival'; patentId: string; rivalId: string }
| { kind: 'buy_patent_licence'; patentId: string }
```

| Command | Validate | Quote (upfront / weekly) | Apply |
|---|---|---|---|
| `start_research` (existing) | existing checks (`research.ts:75-89`) plus: era open; evidence gate from content (report proof and tier, section 3.6); accepted trial proof for experimental technologies ("Accept a Controlled or Replication trial first."); a technology with `arrives` other than '1.2' is `NOT_READY` "Arrives in release X" | fee / 0; summary adds the era gate proof and staff factor | as today, plus `eraGate` and `staffFactorBps` on the project; requiredStaff multiplied by the research staff factor with ceil |
| `start_technology_trial` | section 5.3 | `feeCents` / 0; summary: method, uncertainty, P(accept) to the nearest whole percent, staff and compute, model memory | create `TechnologyTrial`; fee fact `trialId + ':fee'` (operating) |
| `set_technology_trial_paused` | own, not complete, toggles state | 0 / 0 | status flip, bottleneck text, as `set_research_paused` |
| `file_patent` | company knows the technology; no patent of this company on it; none queued; not in arrears | patent fee / 0; summary gives term end week | create `Patent` with `filedWeek = state.week`, `expiresWeek = state.week + 156`; fee fact |
| `license_patent_to_rival` | section 6.3; player only (as `checkPlayer`, `rival-deals.ts:25-30`) for 1.2 since rival-to-rival licensing is out of scope | 0 / 0 (royalty is income); summary gives royalty, term and the progress the rival gains | create `PatentLicence` with `startWeek = state.week + 1` |
| `buy_patent_licence` | the patent belongs to a rival and is unexpired; the player has no licence on it; player budget >= 4 x royalty; the player has completed every prerequisite of the technology or has a project on it | 0 / royalty | create `PatentLicence` (licensee = player) |

Rivals use `start_research`, `start_technology_trial` and `file_patent` through the same validators.
Licence commands stay player-issued in 1.2 (`checkPlayer`), with the rival's acceptance modelled as
validation rules; rivals initiate licences by making their patents purchasable (section 13).

---

## 10. Weekly handlers
Research module handlers (`src/modules/research.ts:171-200`), in the engine's phase order
(`src/contracts/types.ts:49-50`):

| Phase | Work added in 1.2 |
|---|---|
| commit | Trials with `availableWeek === week` become proof (nothing to write; status is derived). Patents with `expiresWeek <= week` become `expired`; their active licences become `patent-expired` with a message to both parties. |
| reserve | One work request per running trial (section 5.4), id `trialId + ':work'`. |
| execute | Apply compute and staff grants to running trials (same guard as `research.ts:116`: a grant above the remaining work throws). Record `lastProgress` and bottleneck text. Research-assistant help applies to trials as to discoveries, except when the assistant model is the trial subject (no self-measurement). |
| resolve | (1) Existing rival project-licence progress. (2) Patent licences: for each active licence whose `startWeek <= week`, charge or default, apply progress bonus, append a payment, increment counters, end at term. (3) Trials whose meters are complete: compute `TrialResult` with `ctx.random.draw`, set `complete`, `completedWeek`, `availableWeek = week + 1`, message. (4) Discovery projects: existing completion, plus the hardware-tier re-check for gate technologies (section 3.6). |
| settle | Nothing new; ledger facts from apply and resolve settle through the company module as today. |
| plan | Rivals (markets module, `src/modules/rivals.ts:21`) propose era research, trials and patents (section 13). |

Determinism: no handler uses `Date`, `Math.random` or iteration order of unsorted objects; licences
and trials are processed sorted by id.

---

## 11. Formulas with worked examples

### 11.1 Content conversion (Standalone to FL)
- `feeCents = standaloneFee * 200`. FL's 68 discoveries average 5,845 dollars against the Standalone
  era-1 average of 3,675 (ratio 1.6); a factor of 2 puts era 2 core (3,500 dollars -> 700,000 cents) in
  FL's upper-middle range and era 3 core (8,050 -> 1,610,000) above FL's top fee (S6, 2,200,000 is
  close). `frontier2` = 1,420,000 cents.
- `staffWeeks = max(1, round(work / 16))`, `workCUw = ceil(work / 6) * U`. FL's discoveries average 3.85
  staff-weeks and 10.2 CUw against Standalone era-1 work 67 (67/16 = 4.2, 67/6 = 11.2). The `/6` matches
  the Standalone's research compute draw (Standalone L3971: `researchCU - local/6`).
- Example `arch2` (work 80): 5 staff-weeks of Research points, 14 CUw, 700,000 cents.
- Trial base fee cents = Standalone trial fee x 200: era 2 140,000; era 3 259,000.

### 11.2 Frontier report (worked)
A Large 64B foundation with conversation 7000, documents 6800, coding 6600, reasoning 5500, tools 6400,
long context 5200, multimodal 3000; V = 5000, R = 4000 (hypothetical metrics); E = 600; no era bonuses.
`m = floor(40500 / 7) = 5785`, `mn = 3000`.

| Dimension | Computation | bps |
|---|---|---:|
| Generalization | (65*5785 + 35*3000)/100 | 4810 |
| Autonomous learning | (60*5785 + 25*4000 + 15*5500)/100 | 5296 |
| Long-term planning | (55*5000 + 30*5500 + 15*6400)/100 | 5360 |
| Cross-domain reasoning | (50*5785 + 50*floor(21900/4))/100 | 5630 |
| Knowledge retention | (58*4000 + 42*5200)/100 | 4504 |
| Scientific problem-solving | (42*5000 + 34*6600 + 24*6400)/100 | 5880 |
| Reliability & control | floor(14785/3) + 1200 - 300 | 5828 |
| Tool experimentation | (50*6400 + 28*5000 + 22*6600)/100 | 6052 |
| **Average** | floor(43360 / 8) | **5420** |

Era-sized for 2 (64,000M >= 64,000M). Average 5420 >= 4000: the report satisfies `frontier2`. Not
qualified (several dimensions below 6500). It also satisfies `auto3` (>= 3500), and as an assistant it
passes the upgrade test (Scientific 5880 >= 5500, Control 5828 >= 5500).

### 11.3 Era gate (worked)
The player owns 8 installed 8-CU racks at facility `site-1` with an active fabric project there:
64 CU, tier H2 held. `frontier2`'s prerequisites are complete. `start_research frontier2` is accepted
with `eraGate = { reportId, averageBps: 5420, thresholdBps: 4000, eraSized: 2, tier: 'H2',
tierLocation: 'site-1', tierCU: 64 * U }`, fee 1,420,000 cents, 11 staff-weeks, 29 CUw. If the player
sells one rack to a rival (`sell_rack_to_rival`) before completion, tier drops to 56 CU and the project
stalls with the "Hardware tier H2 lost" bottleneck until 64 CU are restored.

### 11.4 Trials (worked)
`trial-arch2` (metric coding, threshold 4200, base fee 140,000 cents, base work 32, role research). The
model's paid `expanded-capabilities-1` report says coding 4700.

| Method | Fee (cents) | Points | Staff-weeks | CUw | u | P(accept) |
|---|---:|---:|---:|---:|---:|---|
| Pilot trial | 77,000 | 18 | 1 | 3 | 1200 | 0 |
| Controlled | 140,000 | 32 | 2 | 6 | 500 | (4700-4200+1)/1001 = 50% |
| Replication | 245,000 | 48 | 3 | 8 | 200 | min(1, 501/401) = 100% |

With `draw = 0.3`: Controlled `offset = floor(0.3 * 1001) - 500 = -200`, observed 4500, lower 4000 <
4200, observed + u = 5000 >= 4200: **inconclusive**. Replication `offset = floor(0.3 * 401) - 200 = -80`,
observed 4620, lower 4420 >= 4200: **accepted**. (The two methods use different keys, so their draws are
independent; 0.3 is used twice only for illustration.) After `trial-auto2` (trial work 9200 bps),
Controlled points = round(32 * 0.92) = 29: 2 staff-weeks, 5 CUw.

Era 3 trials (base fee 259,000, base work 51): Pilot 142,450 cents, 28 points (2 staff-weeks, 5 CUw);
Controlled 259,000, 51 points (3, 9); Replication 453,250, 77 points (5, 13).

### 11.5 Extended design formulas
`src/modules/ai-systems.ts:74-93` is linear in `stateSlots` and `maxPasses`, and line 118 is a lookup
for passes 2/4/8. Linear extension to 4096 slots would multiply serving work by 5. 1.2 replaces the
count in the cost terms (not in memory, which stays linear and is the honest cost) with:
- `slotTerm(s) = s <= 256 ? s : 256 + 64 * log2(s / 256)` -> 1024: 384; 4096: 512.
- `passTerm(p) = p <= 8 ? p : 8 + 4 * log2(p / 8)` -> 16: 12; 32: 16.
- Effort lookup (`ai-systems.ts:118`): add 16 -> 5000 and 32 -> 6000 (unverified what "effort" feeds;
  extend in the same monotone pattern 1000/2500/4000).
Worked, 1024 slots, fixed memory, no repair: workspace 9000 + 6*384 = 11304; serving 8500 + 10*384 =
12340; evidence 11000 + 3840 = 14840; setup fee 12000 + 15*384 = 17760; latency 7800 + 4*384 = 9336;
session memory 1024 * 1,000,000 = 1.024 MU per account (unchanged linear rule, `ai-systems.ts:80`).
Values for s <= 256 and p <= 8 are unchanged, so existing receipts are untouched.

### 11.6 Design modifiers (worked)
All era-2/3 technologies complete. Serving: ids sorted `trial-arch2` 9400, `trial-arch3` 9500,
`trial-hardware2` 9400, `trial-reason3` 9600 -> 10000 -> 9400 -> 8930 -> 8394 -> 8058. Compute
efficiency: `learn2` 12000, `learn3` 12500, `trial-learn3` 10800 -> 16200. Failure share: `trial-verify2`
9400, `trial-verify3` 9300, `verify3` 8000 -> 6993. A design whose existing reliability target is 9200
gets `10000 - floor(800 * 6993 / 10000) = 9441` (then the existing 9950 cap). Capacity bonus: vision2
+200, vision3 +200 = +400 bps, added to `familyCeiling + researchBonus` before the 9950 cap
(`model-design.ts:106`). Compute efficiency multiplies `computeRatio` (`model-design.ts:111`) so the
same budget earns a higher fit; it does not reduce the CUw paid.

### 11.7 Patents and licences (worked)
`arch2` (fee 700,000 cents). Patent fee `max(50,000, floor(700,000 * 0.4)) = 280,000`, filed week 300,
expires week 456. Licence to a rival whose `buyerBudget` is 10,000,000 cents:
`royalty = max(8,000, min(56,000, 30,000)) = 30,000` per week, term `min(26, 456 - 301) = 26`.
Validation needs budget >= 120,000. Over a full term the player earns up to 780,000 cents and the
rival's `arch2` (or a direct dependant such as `arch3`) project receives half its weekly grants again
as progress. The patent pays back 2.8x its fee from one rival, in exchange for accelerating a
competitor.

### 11.8 Research throughput
`auto2` and `auto3` each multiply new projects' `requiredStaff` by 8333 bps (1/1.2): combined
`floor(10000 * 8333 / 10000) = 8333`, then `floor(8333 * 8333 / 10000) = 6943`. Example: `learn3`
(9 staff-weeks) started after both needs `mulDiv(9 * U, 6943, 10000, 'ceil') = 6_248_700_000` staff
units (6.25 staff-weeks). Projects already running keep their requirement.

### 11.9 Research assistant upgrade (`auto3`)
`ASSISTANCE.bonusBps` (`src/content/wave4-research.ts:24`) is the 20% cap. With `auto3` complete, an
assistant model whose newest frontier report has Scientific problem-solving >= 5500 and Reliability &
control >= 5500 (Standalone `assistantPotential`, L1456-1459) gets cap 4000 bps; otherwise the existing
2000 applies. `maxAssistedFte` (4 FTE) is unchanged, so the upgrade doubles the boost per assisted FTE,
not the number of FTE. The R15 coding/tools requirement (`research.ts:39`) still applies.

---

## 12. Model socket
Required by the design doc for every system (`EXPANSION_DESIGN.md:49-51`).

| Line | Release 1.2 |
|---|---|
| **Reads** | The exact version's eight frontier dimensions (era gates, assistant upgrade), its tested metric skill (trials), and its design receipt: parameters, context, architecture research ids (era-sizing) |
| **Slot** | Research assistant (existing R15 slot); `auto3` raises its ceiling. No new slot. The trial subject is evidence, not a slot. |
| **Evidence** | `frontier-capability-1` reports (eras, `auto3`); paid capability or advanced reports as trial baselines; accepted trials (experimental technologies) |
| **Writes back** | New design values (attention, context, objective, slots, passes, size cap), design modifiers frozen into new receipts, two data sources, research throughput, a stronger assistant: every era technology is a new reason to design and train the next version |

Feed / Prove / Deploy / Consequence: technologies **feed** design; trials and frontier reports **prove**
exact versions; the assistant is **deployed** in research; patents and licences are the
**consequence** (income now, a faster rival later).

---

## 13. Rivals

### 13.1 Research
Rival research today is a hard-coded priority list per style or tactic (`src/modules/rivals.ts:91-94`,
`rivals.ts:340-343`; `rival-systems.ts:70`). 1.2 adds a fallback after those lists: the cheapest
available era technology whose track is in `RIVAL_TRACK_INTEREST[tactic]`, ties broken by id, subject to
the same budget test the existing code uses (`feeCents <= budget`).

| Tactic (`src/contracts/market-dynamics.ts:24`) | Interested tracks |
|---|---|
| `efficiency` | arch, hardware, learn, verify |
| `reliability` | verify, learn, memory, reason |
| `reach` | reason, vision, memory, auto, verify |

`verify` is in every list so every rival can eventually reach `verify2` and `frontier2`.

### 13.2 Trials
A rival proposes `start_technology_trial` only with method `controlled`, only when its P(accept) is 1
(expected >= threshold + 1000), on its best evaluated model for that metric. Rivals never run Pilot
trials. Same validator, same fee, same archive limit.

### 13.3 Era gates
A rival opens era 3 under the same rule: a frontier report on its own era-2-sized model, plus tier H2.
Two gaps make that unlikely without help:
1. Rival model campaigns train compact models (`rival-systems.ts:26-33`; Medium for quality
   leadership). 1.2 adds: a `quality-leadership` rival with `frontier2`'s other prerequisites complete
   plans one Large (64,000M) foundation, then a frontier evaluation.
2. Rival facility ownership is unverified. If rivals cannot own a fabric site, tier H2 is unreachable
   for them. Open question 3 proposes letting colocation count if fabric can be installed there;
   otherwise rivals need a site-building behaviour, which is 1.3-sized work.

### 13.4 Patents and licences
- A rival files a patent on an era technology when it is the first company to complete it and its
  budget exceeds 10 x the patent fee.
- A rival's patent is purchasable by the player through `buy_patent_licence` under the same formula.
- A rival accepts a player's licence offer under the validation rules in 6.3 (interest, budget).
- Rival-to-rival licensing is out of scope for 1.2 (recorded parity gap; 1.4 consortiums are the
  natural place for inter-rival research deals).

---

## 14. UI

### 14.1 Discoveries: era selector
- A segmented control above the existing scope buttons in `StudioResearchTree`
  (`src/ui/studio-research-tree.tsx:498-512`): "1 Foundations", "2 Industrial AI", "3 General
  intelligence", "4", "5", "6", "7". Each shows `researched / total` and one of: Open, Locked (with the
  gate name and its first missing requirement), Arrives in 1.5 / 1.7. Locked eras remain selectable for
  inspection (same principle as `catalogLock`, `studio-research-tree.tsx:37-38`).
- Default era: the highest open era with an available or running item; else 1.
- Era 1 keeps today's three scopes (All research, Customization, AI systems). Eras 2 and 3 use the same
  five lanes; the lane of a technology comes from content (`lane`), replacing the hard-coded id lists in
  `LANES` (`studio-research-tree.tsx:43-49`) for eras >= 2. Era 1 keeps those lists until they are moved
  into content (commit 12a).
- Each era tab has a gate card at the top of the list: the gate technology, its report rule (with the
  best qualifying report found, or the gap), the era-sized rule (with the nearest model), and tier H2
  status (location, CU, fabric). Actions: "Open frontier evaluation" (Models), "Develop an era-sized
  model" (Develop, with size pinned), "Open infrastructure".
- Detail tabs (existing `benefits | timing | application | path`) gain an "Evidence" section in
  Benefits listing report/trial requirements, and for experimental technologies a "Run a trial" link to
  the trials panel with the technology preselected.
- Era-1 rows that absorbed Standalone era-1 nodes need no change.

### 14.2 Map view at catalogue scale
Today's map lays every visible node in one graph with fixed 188 x 124 nodes, 216-pixel lanes and
166-pixel rows (`studio-research-tree.tsx:79-83`, `graphLayout` 157-181). With 68 + 31 + 39 planned
nodes and, by 1.7, about 250, that grid becomes too tall to use. Rules:
1. **Per-era maps.** The map shows the selected era only. Prerequisites in an earlier era appear as
   compact "from era N" stubs in a top row, one per distinct prerequisite, clickable to jump.
2. **"All eras" overview** (a sixth control, map only): eras stacked vertically with compact nodes
   (120 x 44: name and status icon only), rank computed within each era, lanes shared.
3. **Windowed rendering:** only nodes whose rectangle intersects the scrolled viewport plus one row of
   margin are rendered as buttons; edges are drawn for rendered nodes only. Keyboard navigation
   (arrow keys) moves selection through the full ordered list and scrolls the target into view.
4. **Zoom** keeps today's state (`mapZoom`, default 0.8) with presets 0.5 / 0.8 / 1.0; at 0.5 the
   compact node is used.
5. **Budget:** at most 120 node buttons in the DOM at once; layout computation for 250 nodes under
   10 ms in the UI test environment (measured with `performance.now()` around `graphLayout`).
6. The list view and pagination (`getStudioResearchPage`, lines 67-72) are unchanged; search covers all
   eras with an era chip on each result.

### 14.3 Models -> Sandboxes & trials (new panel)
Panel id `sandboxes-trials`, title "Sandboxes & trials", workspace `projects`. Layout follows the
shared template (design doc 6.1).
- **Status strip:** trials running; accepted proofs held; experimental technologies waiting for proof;
  the current bottleneck (Research points or research compute).
- **List:** experimental technologies in open eras with prerequisites complete, grouped "Needs proof",
  "Proof held", "Researched". Filters: era, track, metric skill.
- **Detail:** metric skill and threshold; candidate models table (exact versions with a paid baseline:
  tested score, P(accept) per method, methods already used on that fingerprint greyed with their
  outcome); history of every trial for the technology; the action box (method radio, model select,
  `Quote` and `ActionControl` from `src/ui/components.tsx`).
- **Sandboxes section:** a locked card, "Agent and robot sandboxes arrive in 1.3", so the panel title
  matches the design doc's map (`EXPANSION_DESIGN.md:226`).

### 14.4 Research -> Patents & licensing (new panel)
Panel id `patents-licensing`, title "Patents & licensing", workspace `research`.
- **Your patents:** technology, filed, expires (weeks left), licences, royalties earned; action "File a
  patent" listing completed, unpatented technologies with their fee.
- **Licence to a rival:** for a selected patent, one row per rival: interested or not (with reason),
  royalty, term, what the rival gains. Action `license_patent_to_rival`.
- **Rival patents:** patents held by rivals on technologies the player lacks, with royalty and benefit.
  Action `buy_patent_licence`.
- **Project licences:** the existing `RivalResearchLicenseControl` (imported in
  `studio-research-tree.tsx:16`) is also listed here so all IP deals live in one place.

### 14.5 Navigation, menu and ids
- `STUDIO_PANEL_TITLES` (`src/core/studio-tasks.ts:14-24`): add `'sandboxes-trials': 'Sandboxes &
  trials'`, `'patents-licensing': 'Patents & licensing'`, `consortiums: 'Consortiums'` (locked).
- `STUDIO_PANEL_DESTINATIONS` (`src/core/studio-navigation.ts:26-37`): `'sandboxes-trials': 'projects'`,
  `'patents-licensing': 'research'`, `consortiums: 'research'`.
- `resolveStudioHash` (`studio-navigation.ts:58-79`): `#research-era/<n>` -> research screen with era
  intent; `#technology/<id>` -> research screen selecting the id (same as today's selection intent);
  `#trial/<trialId>` -> `sandboxes-trials` with the trial selected; `#patent/<patentId>` ->
  `patents-licensing`.
- `StudioIntent` gains `{ kind: 'research-era'; era: EraId }`, `{ kind: 'technology-trial'; trialId?:
  string; researchId?: string }`, `{ kind: 'patent'; patentId: string }`.
- Menu catalog (`src/core/studio-menu-catalog.ts`): `PANEL_COPY` entries for the two panels (keywords
  "trial pilot controlled replication experiment experimental proof sandbox" and "patent licence license
  royalty intellectual property rival"); `FEATURE_ACTIONS['panel:sandboxes-trials'] =
  [taskAction('technology-trial', 'Run a trial')]`; `FEATURE_ACTIONS['panel:patents-licensing'] =
  [taskAction('file-patent', 'File a patent'), taskAction('license-patent', 'License a patent')]`;
  `screen:research` keywords add "era industrial general intelligence frontier milestone".
- New `StudioTaskId`s: `technology-trial`, `file-patent`, `license-patent`, with task copy in the same
  style as `research-program` (`studio-menu-catalog.ts:78`).

### 14.6 Stop rules (Next decision)
Added under `policy.research` in `nextDecisionStop` (`src/core/decision-clock.ts:93-99`), in this order
before the existing discovery stop:
1. A trial completed: "A trial finished: <outcome> for <technology>. Review the evidence." target
   `#trial/<id>`.
2. An era opened: "Era <n> is open. New discoveries are available." target `#research-era/<n>`.
3. A gate project stalled on a lost tier (first week only): target `#technology/<id>`.
4. A patent licence ended `defaulted` or `patent-expired`: target `#patent/<patentId>`.
Under `policy.opportunities` (existing flag): a rival filed a patent on a technology the player is
researching: target `#patent/<patentId>`.

### 14.7 Results entries
In `selectStudioResults` (`src/core/studio-results.ts:64`), kind `research` unless stated:

| Key | Title | Details | Action |
|---|---|---|---|
| `trial:<id>` | "Trial accepted" / "Trial inconclusive" / "Trial negative" | technology, model, method, threshold, observed +/- u, fee, work delivered | "Review trial" -> `#trial/<id>` |
| `era:<n>` | "Era <n> open: <name>" | gate report (average, era-sized), tier location and CU | "Explore era <n>" -> `#research-era/<n>` |
| `patent:<id>` | "Patent filed" | technology, fee, expiry | "Open patents" |
| `patent-licence:<id>` (at end) | "Licence complete" / "defaulted" / "patent expired" | counterparty, weeks paid, earned or paid | "Open patents" |
| kind `evaluation`, `frontier-report:<reportId>` | "Frontier report" | eight dimensions, average, qualified, era-sized | "Open report" (Models) |

`STUDIO_RESULT_LIMIT = 200` (`studio-results.ts:18`) is unchanged.

---

## 15. Exploits considered

| # | Exploit | Defence |
|---|---|---|
| 1 | Re-roll a trial by renaming, copying or re-saving the same model | Fingerprint excludes id and name (5.3); one attempt per fingerprint x method x technology |
| 2 | Re-roll by a trivial retrain | Any score change needs a paid training run and a new paid baseline report; the result is anchored on the new expected value, so a retrain only helps if the model is better. Replication makes rerolls pointless near the threshold (u = 200). |
| 3 | Same model with three methods for three draws | Allowed by design (Standalone too); Pilot can never be accepted, so only two draws can succeed, and each costs its fee |
| 4 | Read the hidden draw from the quote | The quote shows only the probability; the draw is computed in resolve and never in previews (previews must not change saved randomness, `src/core/engine.ts:387`) |
| 5 | Era gate with a briefly held tier: buy or move racks, start `frontier2`, sell them | Tier re-checked at completion (3.6); rack sale reduces the tier |
| 6 | Era gate with an old, cheap, oversized model | Report must be on an era-sized own model and meet the average; a 64B model trained on a tiny budget scores low. Threshold 4000 instead of 3200 (open question 2) |
| 7 | Use a licensed or customer-hosted model as gate evidence | Own model only (`model.companyId === companyId`, not `scenarioStart`) |
| 8 | Milk rivals with royalties | One licence per (patent, rival); royalty <= 0.3% of the rival's available budget; 26 weeks; rival must be interested; licence accelerates the rival's research (real cost) |
| 9 | Patent spam for nothing | Patents do nothing unless licensed; fee 40% of the research fee |
| 10 | Assistant measuring itself in a trial | Assistance never applies to a trial whose subject is the assistant model |
| 11 | Stacking design modifiers to absurdity in later eras | Caps in 4.2, validated in content and in receipts |
| 12 | Trials as cheap research progress | Trials produce proof only; no progress toward the technology itself |
| 13 | Gate proof from a report that later becomes invalid | Reports are immutable; the proof is frozen on the project |
| 14 | Fingerprint collision (32-bit FNV, `src/core/canonical.ts:24-29`) | Collision would only block a trial, never grant one; accepted risk |
| 15 | Queue two trials for one technology in the same week | Validation checks queued commands (5.3 rule 7) |

---

## 16. Validation rules
Bounds and consistency only; nothing compares a saved value with the current content table by equality
(design doc 2.5). Current code does compare: `src/content/validate.ts:343` checks `implemented` against
a literal id list and `:353-355` require an exact set and count of research ids. Those three checks
become bounds (commit 2).

### 16.1 Content
- Ids unique across all research; existing id pattern; `era` 1..7; `lane` and `track` from the unions.
- Prerequisites exist, are acyclic, and each prerequisite's era <= the technology's era.
- Every era-N (N >= 3) technology reaches `frontier(N-1)` through its prerequisites (graph walk).
- `feeCents` integer in `[50_000, 200_000_000]`; `staffWeeks` in `[1, 400]`; `workCUw` in
  `[1 * U, 2_000 * U]`; fees non-decreasing in era on average (mean of era N >= mean of era N-1).
- `trial` present => `metric` is a design domain, `thresholdBps` in `[3000, 9500]`, `baseFeeCents >= 100`,
  `baseWork >= 1`; `consortiumEligible === !trial && !planetary`.
- Effects: each multiplier in `[5000, 15000]`, each delta in `[0, 1500]`, option values in the
  extended unions; cumulative products over all implemented technologies respect the caps in 4.2.
- Evidence: `minAverageBps` in `[0, 9900]`; `qualified` => `minAverageBps >= 7200`; `hardwareTier` known.
- `arrives !== '1.2'` <=> id not in `IMPLEMENTED_RESEARCH_IDS`.

### 16.2 Saved state
- Trial: `feeCents >= 100`; `0 <= completedWork <= requiredWork`, same for staff; `status === 'complete'`
  <=> `result !== null` <=> `completedWeek !== null`; `availableWeek === completedWeek + 1`;
  `uncertaintyBps >= 50`; `|observedBps - expectedBps| <= uncertaintyBps` unless clamped at 0 or 9900;
  `lowerBps === max(0, observedBps - uncertaintyBps)`; `accepted === (method !== 'pilot' && lowerBps >=
  thresholdBps)`; outcome consistent with the three-way rule; `drawKey` equals the formula from the
  record's fields; `researchId` exists; the model and baseline report exist and belong to the company;
  unique `(companyId, researchId, modelFingerprint, method)`; at most one non-complete trial per
  (company, technology); at most 240 per company.
- Patent: `feeCents >= 1`; `1 <= expiresWeek - filedWeek <= 520`; unique per (company, technology); the
  company knew the technology at `filedWeek`; `status === 'expired'` <=> `expiresWeek <= state.week`.
- Licence: licensor != licensee; patent exists; `startWeek >= filedWeek`; `1 <= termWeeks <= 52`;
  `weeksPaid <= weeksElapsed <= termWeeks`; `earnedCents === sum(payments.royaltyCents)`;
  `payments.length === weeksPaid`; `royaltyCents >= 1`; one per (patent, licensee); status transitions
  only forward.
- Project `eraGate`: report exists, is a `frontier-capability-1` report of the same company,
  `averageBps >= thresholdBps`, `eraSized >= 1`; `tierCU >= 0`.
- Design receipt `era`: each field within the caps of 4.2; `researchIds` known and sorted.

---

## 17. Test plan
Engine suites go in `tests/*.test.ts` (run by `scripts/test-wave0.mjs`); UI suites in
`tests/*.test.tsx`.

| Suite | Cases |
|---|---|
| `research-eras-content.test.ts` | 31 implemented, 39 planned rows; graph acyclic; era rule; every kept prerequisite is FL or kept (mirrors `tools/build-mapping.cjs` integrity check); caps hold for the full product; costs follow 11.1 |
| `frontier-report.test.ts` | Worked example 11.2 exactly; clamping; qualified boundary (6499/6500, 7199/7200); era-sized table rows incl. adaptation inheritance and no-receipt models; report receipt frozen |
| `research-era-gates.test.ts` | Era 2 open by prerequisites; era 3 closed until `frontier2`; `frontier2` rejected without report / with unsized model / below threshold / without H2; accepted case 11.3; tier lost before completion stalls, restored completes; era cannot exceed 3 in 1.2 |
| `technology-trials.test.ts` | Quotes of 11.4; P(accept) formula equals empirical rate over 2,001 synthetic draws; same key -> same result; method keys independent; Pilot never accepted; uncertainty floor 50; rename/copy cannot retry; trivial retrain with identical scores cannot retry; archive limit; pause/resume; fee fact once; assistant not applied to its own trial; proof available next week |
| `patents.test.ts` | Fee and term; duplicate rejected; expiry in commit; licence royalty formula (11.7); default when budget falls; progress bonus on licensed and dependent projects; no bonus otherwise but royalty due; buy licence from rival; existing project licence unchanged (regression of `rival-deals` behaviour) |
| `era-design.test.ts` | New enum values gated; worked 11.5 values; values for <= 256 slots / <= 8 passes unchanged (snapshot of existing receipts); modifiers 11.6; adaptation inheritance; receipt absent before era research |
| `rival-eras.test.ts` | Rival picks interested era technologies; Controlled trials only at P = 1; rival patent filing; quality-leadership rival plans a Large foundation; rival gate parity (same validator rejects the same states) |
| `research-eras-save.test.ts` | Save/load round trip with trials, patents and licences; validator rejects each inconsistent field of 16.2; save-size budget: a 600-week scripted campaign stays under the existing save limit with trials and licences at their caps |
| `research-eras-long-campaign.test.ts` (slow group) | Scripted player reaches era 3 by week 400 with a fixed seed; week-time budget no worse than 1.1 + 10% (`npm run bench` baseline) |
| `research-era-tree-ui.test.tsx` | Era selector states; locked era inspection; gate card; per-era map with stubs; windowed rendering keeps <= 120 node buttons with 250 nodes; layout under 10 ms; search across eras |
| `sandboxes-trials-ui.test.tsx` | Candidate table, P(accept) shown, used methods disabled, history, sandbox placeholder |
| `patents-ui.test.tsx` | File, licence to rival with reasons, buy rival licence, project licences listed |
| `studio-navigation` (extend existing) | New hashes resolve; panel destinations; menu catalog entries searchable; stop rules and Results entries appear once |

---

## 18. Implementation plan
Ordered, each a small reviewable commit that leaves `npm test` green. Size: S < 150 lines, M 150-400,
L 400-800.

| # | Commit | Size | Files |
|---|---|---|---|
| 1 | Contracts for eras, effects, trials, patents (types only) | S | `src/contracts/research-eras.ts` (new), `src/contracts/wave2-lab.ts`, `src/contracts/types.ts`, `src/contracts/wave1.ts`, `src/contracts/model-design.ts` |
| 2 | Content validation by bounds instead of literal id lists | S | `src/content/validate.ts` (lines 343-355) |
| 3 | Remove `*-version` dependencies from the research module (use content flags for customization and AI-system ids) | S | `src/modules/research.ts` (lines 1-2, 158), `src/content/model-customization-research.ts`, `src/content/ai-systems.ts` |
| 4 | Era content: 31 implemented + 39 planned rows, trial methods, patent rules, tier table; generated from `mapping.csv` by a checked-in script or written by hand and diffed against it | M | `src/content/research-eras.ts` (new), `src/content/catalog.ts`, `src/content/wave2-lab.ts` (`IMPLEMENTED_RESEARCH_IDS`) |
| 5 | Data-driven evidence gates: move `researchEvidenceGate` id branches into typed gate kinds; add report and tier gates | M | `src/modules/research-gates.ts` (new), `src/modules/research.ts` |
| 6 | Frontier capability suite and report receipt | M | `src/modules/frontier-evaluation.ts` (new), `src/modules/lab-evaluation.ts`, `src/content/wave2-lab.ts` (`EVALUATION_SUITES`), `src/modules/models*.ts` admission (unverified file name) |
| 7 | Era opening, era-sizing, tier H2, gate proof on project, completion re-check | M | `src/modules/research-eras.ts` (new), `src/modules/research.ts`, `src/modules/compute-pools.ts` (export helper) |
| 8a | Design options: attention, context, objective values; frontier size cap | M | `src/contracts/model-customization.ts`, `src/content/model-customization.ts`, `src/modules/model-design.ts` |
| 8b | AI-system slots/passes extension with log terms | S | `src/contracts/ai-systems.ts`, `src/modules/ai-systems.ts` |
| 8c | Era design receipt and modifiers | M | `src/modules/era-design.ts` (new), `src/modules/model-design.ts`, `src/modules/ai-systems.ts` |
| 9 | Data effects: two catalog items, purchase quality, preparation staff | S | `src/content/wave2-lab.ts`, `src/modules/lab-data.ts`, `src/modules/data-quality.ts` |
| 10 | Research throughput and assistant upgrade | S | `src/modules/research.ts`, `src/modules/applied-research.ts`, `src/content/wave4-research.ts` |
| 11 | Trials: commands, handlers, records | L | `src/modules/technology-trials.ts` (new), `src/modules/research.ts` |
| 12 | Patents and patent licences | M | `src/modules/patents.ts` (new), `src/modules/rival-deals.ts` (export `buyerBudget`, `paymentPair`), `src/modules/research.ts` |
| 13 | Rivals: era research fallback, trials, patents, Large foundation plan | M | `src/modules/rivals.ts`, `src/modules/rival-systems.ts`, `src/content/research-eras.ts` (`RIVAL_TRACK_INTEREST`) |
| 14 | Save validation for 16.2 | S | the slice validator that covers `research` (wherever `ResearchSlice` is validated today; unverified file) |
| 15a | Move era-1 lanes into content; era selector; gate card | M | `src/ui/studio-research-tree.tsx`, `src/ui/research-era-selector.tsx` (new), `src/content/research-eras.ts` |
| 15b | Map scaling: per-era graph, stubs, overview, windowing | M | `src/ui/studio-research-tree.tsx`, `src/ui/research-map.tsx` (new, extracted from `graphLayout`) |
| 16 | Sandboxes & trials panel | M | `src/ui/sandboxes-trials-panel.tsx` (new), panel registry |
| 17 | Patents & licensing panel | M | `src/ui/patents-panel.tsx` (new), `src/ui/rival-deal-controls.tsx` |
| 18 | Navigation, menu catalog, stop rules, Results | S | `src/core/studio-tasks.ts`, `src/core/studio-navigation.ts`, `src/core/studio-menu-catalog.ts`, `src/core/decision-clock.ts`, `src/core/studio-results.ts` |
| 19 | Guided first run for the era chapter (journey) | S | `src/core/studio-journey.ts` |
| 20 | Long-campaign test, bench budget, slow-group entry | S | `tests/research-eras-long-campaign.test.ts`, `scripts/test-groups.json` |

Each engine commit carries its test suite from section 17.

---

## 19. Open questions for the author

1. **Era-1 Standalone nodes: merge, never add?** 31 merge into FL discoveries, 4 are cut, `o6` moves to
   1.3. *Recommendation: yes.* FL's era 1 is already deeper; adding parallel nodes would duplicate R14,
   A1, R1B and others under different names.
2. **Era-3 gate threshold.** The Standalone needs an average of 32; FL's dimension 6 has a +1200 floor,
   so weak models score higher than in the Standalone. *Recommendation: 4000 bps*, which a properly
   funded 64B model clears (5420 in 11.2) and a starved one does not.
3. **Tier H2 for rivals.** If fast fabric cannot be installed at colocation and rivals cannot own sites,
   no rival can open era 3. *Recommendation:* count colocation racks behind fabric if the engine allows
   fabric there; otherwise accept that rivals stay in era 2 in 1.2 and give rivals sites in 1.3.
4. **Exclusive patents?** The Standalone's are non-exclusive income instruments. *Recommendation:
   non-exclusive in 1.2*; revisit exclusivity with jurisdictions in 1.4, where a law can grant it.
5. **Show deferred era-2/3 technologies as Planned?** *Recommendation: yes* (39 rows, not researchable),
   so the era's shape and the coming systems are visible; eras 4-7 stay empty tabs until their release.
6. **Fee scale (x200 cents per Standalone dollar).** *Recommendation: keep*; it lands era-2 core at
   7,000 dollars, between FL's median (4,800) and top (22,000) discoveries.
7. **Trial uniqueness by fingerprint rather than model id.** *Recommendation: fingerprint*, per the
   design doc's own fix for chip licences; it closes the copy/rename re-roll.
8. **Agent sandboxes and robots release.** The design doc's build order never schedules section 7.8.
   *Recommendation: 1.3*, alongside robots (which need sandbox qualification); 1.2 ships the panel with
   trials only.

---

## 20. Disagreements with the design doc

1. **Era gates are not uniform.** Section 7.1 and 2.2 say "an era opens with a qualified frontier report
   on a model sized for that era, plus the era's hardware tier". Era 2 cannot work that way because the
   frontier suite is an era-2 technology (`verify2`), and the Standalone's era-3 gate is explicitly not
   qualified (`frontier2` evidence `qualified: false`, `min: 32`). This spec: era 2 by prerequisites,
   era 3 by an unqualified report (4000), eras 4-7 qualified.
2. **"Ports: eras 2-7 (to about 250 technologies)".** 40 of the 250 are absorbed or cut (31 merges
   into the 68 discoveries, 9 cuts), so the full port adds 210 nodes to FL's 68: 278 in total, not 250.
3. **Design caps are partly redundant.** Section 7.1 lists "design caps" as write-back; FL already
   allows 500B models (above the Standalone's era-2 cap), so the size caps start mattering only at
   `arch3`. The real era-2 write-back is new design values and modifiers.
4. **Sandboxes have no release.** Section 5.2 puts "Sandboxes & trials" in Models and 7.8 describes
   sandboxes, self-improvement and robots, but section 10 schedules none of them. 12 era-2/3 autonomy
   technologies depend on them. Proposed: 1.3 (open question 8).
5. **Consortiums.** Section 7.1 lists Consortiums under Research for this system and section 5.2 shows
   them as a section; the build order omits them. This spec reserves hooks for 1.4 as instructed.
6. **"At least two slots" per release (section 10).** 1.2 adds no slot: its socket is the existing
   research assistant, upgraded by `auto3`. Adding a slot only to meet the rule would be artificial.
   Proposed: the rule should read "at least one slot used or upgraded".
7. **Rivals' parity has limits in 1.2.** Section 8 says rivals own sites; in today's FL that is
   unverified for rivals, which makes tier H2 possibly unreachable for them, and rival-to-rival
   licensing is not specified anywhere. Recorded in 13.3 and 13.4.
8. **Planetary content in eras 2-3.** The Standalone places 16 planetary technologies in eras 2 and 3,
   which 1.2 opens; the design doc schedules planetary systems for 1.5. They appear as Planned.

---

## Appendix A: the 31 technologies implemented in 1.2
Full text, gates and Standalone provenance are in `content/mapping.csv`. Fees in cents; staff-weeks of
the given role; CUw research compute.

| Id | Name | Era | Lane | FL prerequisites | Fee | Role | Staff-wk | CUw | Effect (summary) |
|---|---|---:|---|---|---:|---|---:|---:|---|
| arch2 | State-space sequence engines | 2 | models | M2, A5 | 700,000 | research | 5 | 14 | attention `state-space`; era-2 architecture |
| learn2 | Continual learning | 2 | data | R4C | 700,000 | ml | 5 | 14 | compute efficiency x1.20; adaptation method bonus +700 |
| reason2 | Parallel deliberation | 2 | evaluation | A10 | 700,000 | research | 5 | 14 | 16 passes; verified +300 |
| memory2 | Episodic memory | 2 | agents | A6, M5 | 700,000 | ml | 5 | 14 | 1024 slots; context `episodic` |
| vision2 | Industrial multimodal corpora | 2 | data | M11 | 700,000 | data | 5 | 14 | catalog source; capacity +200 |
| verify2 | Frontier capability suite | 2 | evaluation | R1B | 700,000 | research | 5 | 14 | `frontier-capability-1` |
| hardware2 | High-bandwidth superclusters | 2 | operations | R14, R12 | 700,000 | infrastructure | 5 | 14 | tier H2; fabric cross-rack 9500 -> 9800 |
| auto2 | Experiment orchestration | 2 | agents | R9, verify2, reason2 | 1,060,000 | research | 8 | 21 | Research points x1/1.2 |
| frontier2 | Industrial intelligence milestone | 2 | evaluation | arch2, learn2, verify2, hardware2, memory2, vision2, auto2 | 1,420,000 | research | 11 | 29 | opens era 3 |
| trial-arch2 | Conditional computation | 2 | models | arch2 | 420,000 | research | 3 | 9 | serving x0.94 |
| trial-learn2 | Checkpoint recombination | 2 | data | learn2, verify2 | 420,000 | ml | 3 | 9 | checkpoint overhead x0.85 |
| trial-reason2 | Search calibration | 2 | evaluation | reason2, arch2 | 420,000 | research | 3 | 9 | verified +200 |
| trial-memory2 | Memory retrieval ablations | 2 | agents | memory2, learn2 | 420,000 | ml | 3 | 9 | session memory x0.92 |
| trial-vision2 | Multimodal holdout validation | 2 | data | vision2 | 420,000 | data | 3 | 9 | multimodal purchase quality +200 |
| trial-verify2 | Confidence calibration | 2 | evaluation | verify2 | 420,000 | research | 3 | 9 | failure share x0.94 |
| trial-hardware2 | Accelerator kernel profiling | 2 | operations | hardware2 | 420,000 | infrastructure | 3 | 9 | serving x0.94 |
| trial-auto2 | Research protocol optimization | 2 | agents | auto2, verify2 | 420,000 | research | 3 | 9 | trial work x0.92 |
| arch3 | Neuro-symbolic systems | 3 | models | frontier2, arch2 | 1,610,000 | research | 9 | 25 | attention `neuro-symbolic`; 1,024B cap |
| learn3 | Reinforced curriculum | 3 | data | frontier2, learn2 | 1,610,000 | ml | 9 | 25 | efficiency x1.25; objective `reinforced` |
| reason3 | Hierarchical planning | 3 | evaluation | frontier2, reason2 | 1,610,000 | research | 9 | 25 | 32 passes; reasoning ceiling +400 |
| memory3 | World-state representations | 3 | agents | frontier2, memory2 | 1,610,000 | ml | 9 | 25 | 4096 slots; context `world-state`; retention +500 |
| vision3 | World-model experience | 3 | data | frontier2, vision2 | 1,610,000 | data | 9 | 25 | catalog source; capacity +200 |
| verify3 | Adversarial generalization | 3 | evaluation | frontier2, verify2 | 1,610,000 | research | 9 | 25 | failure share x0.80; control +400 |
| auto3 | Verified AI research assistants | 3 | agents | frontier2, auto2, verify3, reason3, R15 | 2,438,000 | research | 14 | 39 | assistant cap 40%; Research points x1/1.2 |
| trial-arch3 | Composable neural modules | 3 | models | arch3, trial-arch2 | 882,000 | research | 6 | 16 | serving x0.95; memory x0.97 |
| trial-learn3 | Evidence-guided curriculum | 3 | data | learn3, verify3, trial-learn2 | 882,000 | ml | 6 | 16 | efficiency x1.08; evidence x0.97 |
| trial-reason3 | Verifier-guided decomposition | 3 | evaluation | reason3, arch3, trial-reason2 | 882,000 | research | 6 | 16 | serving x0.96; verified +200 |
| trial-memory3 | Episodic recall verification | 3 | agents | memory3, learn3, trial-memory2 | 882,000 | ml | 6 | 16 | retention +300 |
| trial-vision3 | Embodied transfer studies | 3 | data | vision3, trial-vision2 | 882,000 | data | 6 | 16 | preparation staff x1/1.1 |
| trial-verify3 | Adversarial holdout replication | 3 | evaluation | verify3, trial-verify2 | 882,000 | research | 6 | 16 | failure share x0.93; control +200 |
| trial-auto3 | Hypothesis prioritization | 3 | agents | auto3, verify3, trial-auto2 | 882,000 | research | 6 | 16 | trial work x0.90 |

Trials required (all 15 `trial-*` above): era 2 threshold 4200, era 3 threshold 5200; metric skills:
coding 5, reasoning 4, long context 2, multimodal 2, conversation 2 (per row in `technologies.json`). Total implemented fees: 29,012,000 cents.

## Appendix B: cuts

| Id | Name | Reason |
|---|---|---|
| d6 | Cross-modal verification | Era-1 preparation-throughput multiplier with no FL lever; the effect returns in `trial-vision3`, where it must be trialled |
| e4 | Drift monitoring | Flat churn multiplier, no model socket; FL churn follows product quality and trust; S3 already covers monitoring |
| m4 | Freshness policies | As e4 |
| o1 | Developer platform | Unlocks API offers; FL's Developer API is gated by an evaluated coding score, not research (`src/modules/products.ts:206`) |
| trial-energy4..7 | Optical cooling experiments, Adaptive facility utilization, Orbital energy accounting, Stellar heat rejection models | Each duplicates its era's core energy technology with another flat cut; with the 1.3 market, 13 stacked flat cuts (product about 0.1) would make energy free. Dependants `trial-energy5..7` and `industrial-systems4..7` drop the prerequisite |
| trial-hardware7 | Stellar compute reliability | A hardware trial whose only effect is an energy multiplier (0.93) duplicating `energy7`; dependants `industrial-yield7` and `autonomy-robot7` drop it |

## Appendix C: Standalone references used

| Topic | engine.js |
|---|---|
| Era-1 branches, nodes, fees `800+600i+150i^2`, work `22+18i` | L55-104, L107 |
| Eras, frontier tracks | L105-106 |
| Later-era and experimental tables | L107-112 (planetary via `planetary-content.js` L143-173) |
| Era sizes and contexts, `erasFor`, `currentEra` | L114-118 |
| Intelligence dimensions | L120, L1439-1445 |
| Families | L229 |
| Design options and caps (`maxEffect`) | L228, L1369-1375 |
| Frontier report, `isQualified`, evidence requirements | L1391-1404 |
| Trials | L1405-1434, command L3324-3326, completion L3994 |
| Research requirements | L1435 |
| Research job compute draw (work/6) | L3971 |
| Patents and licences | L450-475, commands L3443-3446 |
| Consortium research | L1938-1975 |
| Rival interests (`RIVAL_SPECS.branch`) | exported `RIVAL_SPECS` (axiom: arch/hardware/energy; meridian: hardware/energy/verify; helix: reason/learn/auto/verify; bastion: memory/vision/verify) |
