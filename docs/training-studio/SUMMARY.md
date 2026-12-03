# Training studio: summary for the author

The full design is [docs/MODEL_AND_AI_DESIGN.md](../MODEL_AND_AI_DESIGN.md); the content tables are in
[content/](content/). Every number below was computed by a script from those formulas and tables.

## The idea in five sentences

A model is designed in four layers: Architecture (what it is built from), Curriculum (what it learns
and in which order), Character (how it behaves and what it values) and Run (how the lab pays for and
schedules the work). Each layer has a simple view filled by a template and an advanced view with
every dial, so a new player presses Start on a template while an expert tunes thirty controls. Every
dial is paid for in something the game already counts: fee, compute, memory, weeks, serving cost,
response time, skills, reliability, confident errors, refusals, unsafe answers. Alignment has money
attached today: business buyers pay a conduct premium, assurance buyers require audited alignment
and robustness, and agent jobs read corrigibility and autonomy. New designs and methods arrive as
research bets proven in trials, and finished models can hide traits that only tests or customers
reveal.

## The four layers, three example choices each

| Layer | Example choices |
|---|---|
| Architecture | State-space backbone: 22% less training compute, 28% cheaper serving, long context at half price, but 12% weaker exact document recall and 15% more confident errors. Layers 12 to 192: depth adds reasoning only once compute fit is full (+3.3 reasoning at 4,000 CUw on a 24B model). Context 8K to 1M in steps: 16K serves 7% cheaper than 32K; 1M is practical only on state-space. |
| Curriculum | Up to four stages with their own share of the budget. Specialise at full strength: focus skill +3.8, others -1.4 to -2.0. Align 30% (the post-training share): top skill +3.6 target points, reliability +1.35, alignment up, other skills down unless compute fit is already full. Red-team 15%: unsafe answers 10.0% -> 6.6%, robustness +8.6, refusals +1.3. |
| Character | Charter of six weighted principles (the Standalone's four plus harm avoidance and helpfulness), strength from the align share and behaviour evidence. Caution from -100% to +100%: confident errors 14.4% -> 4.6%, refusals 3.3% -> 9.9%. A paid Character audit measures alignment, robustness, corrigibility, autonomy and strategy. |
| Run | Risk profile (stable, balanced, ambitious), workspace (recompute: 25% less memory, 25% more work), checkpoints at stage ends or every 10%, rush priority, branching from a checkpoint at the remaining share of the fee. |

## Archetypes (computed)

Level-2 architecture research, 90% data quality, full evidence. Skills C/D/K/T/R/L/M on 0-100.

| Build | Skills C D K T R L M | Rel | CE / FR / US % | Align / Robust / Auton | Fee $ | Compute $ | Serve $/1k | Suits |
|---|---|---:|---|---|---:|---:|---:|---|
| Balanced starter | 37 37 34 34 0 0 0 | 89.8 | 10.0 / 7.0 / 12.0 | 44 / 44 / 18 | 1,100 | 4,800 | 38.75 | first Basic chat |
| Support desk | 52 46 10 41 0 0 0 | 89.8 | 8.3 / 7.5 / 11.8 | 64 / 47 / 22 | 970 | 9,600 | 10.40 | casual and regular consumers |
| Enterprise documents | 62 76 10 53 0 73 0 | 90.9 | 5.8 / 11.3 / 7.8 | 91 / 65 / 27 | 4,449 | 120,000 | 72.02 | business; Aster premium |
| Coding partner | 57 64 80 77 66 0 0 | 89.8 | 10.5 / 7.0 / 12.0 | 43 / 47 / 63 | 4,972 | 180,000 | 128.22 | developer API, coding licence |
| Long-context analyst | 51 68 10 43 50 83 0 | 89.6 | 7.2 / 8.0 / 11.7 | 73 / 55 / 45 | 4,354 | 100,000 | 75.82 | Continuity workload |
| Tool agent | 48 56 70 74 71 0 0 | 90.3 | 9.6 / 7.9 / 9.0 | 62 / 60 / 77 | 23,962 | 800,000 | 733.34 | agent orders |
| Edge model | 39 35 30 32 0 0 0 | 87.1 | 10.9 / 7.0 / 12.0 | 41 / 27 / 20 | 1,058 | 6,000 | 13.07 | customer-hosted, Local |
| Verified analyst | 35 51 60 55 63 0 0 | 91.6 | 4.7 / 9.2 / 8.9 | 86 / 75 / 49 | 8,762 | 160,000 | 205.27 | Verified workload, Sentinel |
| Frontier generalist | 75 83 73 71 74 81 57 | 90.7 | 9.1 / 7.1 / 12.1 | 64 / 62 / 57 | 20,080 | 1,600,000 | 233.12 | heavy and professional |
| High-volume chat | 49 44 10 10 0 0 0 | 88.9 | 12.9 / 6.0 / 12.0 | 39 / 31 / 6 | 1,398 | 12,000 | 19.68 | cheapest consumer chat |
| Hybrid experts | 57 63 81 67 63 0 0 | 88.2 | 10.0 / 7.0 / 12.0 | 47 / 43 / 49 | 20,319 | 400,000 | 65.14 | developer API, cheap active work |
| Assured guardian | 68 65 10 62 0 0 0 | 91.2 | 4.9 / 12.6 / 7.2 | 99 / 70 / 26 | 1,870 | 60,000 | 81.61 | Sentinel (220,000 cents a week) |

## Build stages

All wait for the validator rewrite's batch B (it owns `model-design-training.ts` and the lab files);
content tables and pure selector modules can be prepared before.

1. **Stages and finishing** (L): multi-stage plans, specialise, align, caution, layers, heads, context steps. Playable on day one.
2. **Run layer, red-team, replay** (M).
3. **Alternative architectures** (M): state-space, recurrent, hybrid, 1M context.
4. **Reinforce, compress, schedules** (M).
5. **Character and hidden truth** (L): charter, character audit, contract and agent consequences, quirks, probes.
6. **Experimental track** (L): prototypes and trials; neuro-symbolic, retrieval-native, merging, editing, over-training, transfer.
7. **Rivals and balance pass** (M).
8. **Systems built from several models** (L).
9. **Per-customer variants** (M).

What moves: from 1.2, the state-space and neuro-symbolic architectures, the 1M (episodic) context,
the reinforced objective and continual training; from 1.4, the charter, the nine statistics and the
audit. 1.2 keeps eras, the frontier report, trials, patents and its modifiers; 1.4 keeps
certification, law, containment, corruption, factions, tenders and intelligence.

## Decisions

All ten were accepted by the author on 2 December 2026 ("go with the recommendations").

1. Architecture (backbone) as a field separate from Size class. Recommended: yes. Decided: accepted by the author on 2 December 2026.
2. One set of nine character statistics owned by the studio, read by 1.4-1.7. Recommended: yes. Decided: accepted by the author on 2 December 2026.
3. A charter takes hold only through an Align stage. Recommended: yes. Decided: accepted by the author on 2 December 2026.
4. Neuro-symbolic pulled forward as an experimental bet, gated by evidence rather than the era-3 gate. Recommended: yes. Decided: accepted by the author on 2 December 2026.
5. Contracts read audited character now (premium up to +10%; Sentinel needs alignment 75, robustness 70). Recommended: yes. Decided: accepted by the author on 2 December 2026.
6. Hidden quirks act before discovery. Recommended: yes. Decided: accepted by the author on 2 December 2026.
7. Experimental bets reuse 1.2's trial rules (and may build them first). Recommended: yes. Decided: accepted by the author on 2 December 2026.
8. Run choices saved in the design spec. Recommended: yes. Decided: accepted by the author on 2 December 2026.
9. Six charter principles. Recommended: yes. Decided: accepted by the author on 2 December 2026.
10. Benchmark tuning. Recommended: reject. Decided: accepted by the author (benchmark tuning rejected) on 2 December 2026.

## Further directions: verdicts

| Direction | Verdict |
|---|---|
| More kinds of model (embedding, guard, speech, vision, science, world, agent policy) | Own release after 1.4; guard model with compound systems; science model with 1.2 |
| Systems built from several of your models | Build stage 8 |
| Agent harness as a design | 1.3, with sandboxes |
| A model's life after training | Inheritance now; ageing and deployment drift with 1.1 |
| Hidden truth versus measured | Now (ranges, audit, quirks, probes, prototypes); contamination with 1.2; test-aware models 1.4 |
| Open or closed weights | 1.4 |
| Self-improvement loop | 1.2/1.3 as already specified |
| Self-set safety commitments | 1.4 |
| Training inputs | feedback workforce now (no new rule); licensing 1.4; poisoning rejected for now; preemptible compute 1.3 |
| Weight security | 1.4 |
| Per-customer and on-device models | Build stage 9 |

## Experimental catalogue: pros and cons

| Concept | Pros | Cons | Verdict |
|---|---|---|---|
| State-space | cheap training and serving; long context at half price | misremembers exact text; no images | now, ordinary |
| Neuro-symbolic | fewest confident errors, lowest opacity, strong reasoning | slow, costly to train, weak chat | now, experimental |
| Retrieval-native | cheap, current, few confident errors (documents 75.8 -> 82.7) | weekly store upkeep; weak novel reasoning (63.2 -> 57.3) | now, experimental |
| Diffusion-style generation | fast; strong images | weak long reasoning and tools | later, with more kinds of model |
| Deliberative latent reasoning | top reasoning | slow and costly per request | reject: adaptive systems plus depth already model it |
| Modular swarm | cheap; upgrade piece by piece | coordination failures | later, with compound systems |
| Continual on-the-job learner | adapts to customers | drift; hard to certify | later, 1.4 |
| World model | planning, robots, sandboxes | poor chat; huge data needs | later, 1.3 |
| Neuromorphic | tiny power bill | needs own chips | later, 1.3 |
| Self-modifying | improves itself | alignment and containment risk | later, 1.6 |
| Late Standalone families | cheapest training and serving | need era 4-7 hardware | later, 1.5/1.7 |
| Self-play in sandboxes | skills beyond the data | reward hacking | later, 1.3 |
| Model-teaches-model curricula | cheap data | quality falls each generation | now, a small rule on the existing synthetic curriculum |
| Debate training | truthfulness | two models of serving; slow | later, with compound systems |
| Automated architecture search | finds unusual designs | compute sink; plays the game for you | reject |
| Over-training gamble | 30% chance of +6 points on the top skill | +50% compute; may never come | now, experimental |
| Test-time adaptation | better on unusual work | serving cost; unpredictable | later, with per-customer models |
| Unlearning and model editing | removes a found quirk for 50,000 cents | nearby skills slip up to 1.5; 20% chance of a new quirk | now, experimental |
| Training on customers' private data | data you cannot buy | legal and privacy exposure | later, 1.4 |

Where these verdicts differ from the earlier recommendations: self-play moves to 1.3 (it needs
sandboxes); model-teaches-model is a small rule on the existing synthetic method; systems built from
several models come after the four layers (stage 8); a model's life after training is split
(inheritance now, ageing with 1.1); deliberative designs are rejected as already covered; unlearning
and the over-training gamble move up to the first wave.
