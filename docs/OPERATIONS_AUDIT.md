# Frontier Lab alpha.16 · Operations and campaign balance

This report describes the earlier rules at `1ea5873`. See [the latest campaign results](CONSOLIDATION_AUDIT.md) for the current presets and rival behavior.

## Findings

**Premium Chat led all six long campaigns.** The medium model at $30 for 200 requests finished Week 520 with $5.35–5.71 million in net cash growth. The API path needed the most rented compute and the most player commands at the median. The contract path used the least rented compute and earned less than Premium Chat. The Week 52 and 104 figures for the three research paths reflect the same opening strategy.

**Operating rules traded cash for fewer decisions.** At Week 520 the two $12 Chat strategies had identical customer counts in each pairing. Both served 100% of billed demand throughout. The rules saved 50–62 player commands per campaign and left $237,400–$362,000 less cash (6.6–11.1% of manual cash growth). The manual benchmark sizes rentals each week using the scripted workload. The rules allow spare capacity, use a 90% expansion threshold and wait three quiet weeks to release it.

**Two worlds lost all competition.** On seed A in Garage Lab and University Spinout, across all five solvent strategies, the rivals held zero public subscriptions by Week 520. In a separate Garage Lab replay, Atlas switched deployments around Week 285 and reported zero paid fulfillment even after the deployment went live. Atlas entered bankruptcy in Week 321, Harbor in Week 473 and Swiftworks in Week 481. Swiftworks and Harbor raised prices repeatedly as their customer counts fell. This is a balance risk. The replay does not isolate a single cause. Investigate deployment recovery and price sensitivity before tuning the player’s late-game income.

## How the campaigns ran

All 36 campaigns started from a new lab, with housekeeping enabled. Each of three origins ran both seeds on six paths. A is `frontier-lab-wave-0` and B is `lab-operations-02`. The simulated player compensated incidents when able. No grants or edited saves financed the runs.

* Compact Chat trained and evaluated a starter model, charged $12 for 100 requests, and managed cloud capacity with ordinary commands.
* Compact + rules used the same offer. After launch, it enabled capacity additions, releases and signup protection with a 64 CU ceiling and a $5,000 cash reserve.
* The three investment paths started at $18 for 100 requests, hired staff, completed R12, calibrated Chat, and trained both a coding model and a medium model. They then switched to Premium Chat, added an API at $60 per 600 requests, or signed company-wide Vector Studio and Aster Services agreements. Vector supplied its own GPUs. Aster used private hosting. Both agreements used ordinary auto-renewal.
* The stress case charged $100 for the opening 100-request plan and made no rescue attempt after falling behind on bills.

These are deterministic playthroughs. They compare these specific strategies, including the cost of preparing both models. They do not measure an optimized single-model strategy or the value of negotiating a new contract. The shared investment paths included a week with no paid fulfillment during a model change. They recovered and finished solvent. The optional win-back campaign was tested separately.

## Checkpoints

Each row gives the median of six runs at that checkpoint. Cash growth is ending cash less opening cash, including training, purchases and setup. Public accounts count subscriptions across offers and exclude private contracts. Commands include normal incident responses and exclude plans created by the rules. The last column reports median per-run p50 and p95 milliseconds for weekly steps since the prior checkpoint. This includes ordinary campaign decisions and engine work on a shared machine running concurrent campaigns. It excludes desktop rendering and is unsuitable for comparing browser latency.

| Week | Strategy | Cash growth | Cash balance | Public accounts | Rented CU | Player commands | Step p50 / p95 (ms) |
|---:|---|---:|---:|---:|---:|---:|---:|
| 52 | Compact Chat | $46,474 | $82,474 | 392.5 | 7 | 20 | 53.3 / 116.8 |
| 52 | Compact + rules | $43,078 | $79,078 | 394 | 8 | 8 | 71.6 / 138.9 |
| 52 | Premium Chat | $29,814 | $65,814 | 165 | 4 | 14 | 35.0 / 93.1 |
| 52 | Chat + API | $29,814 | $65,814 | 165 | 4 | 14 | 31.4 / 90.0 |
| 52 | Chat + contracts | $29,814 | $65,814 | 165 | 4 | 14 | 35.0 / 80.1 |
| 104 | Compact Chat | $244,563 | $280,563 | 649 | 12 | 33.5 | 57.0 / 118.5 |
| 104 | Compact + rules | $230,453 | $266,453 | 649 | 13.5 | 11.5 | 76.5 / 147.1 |
| 104 | Premium Chat | $63,413 | $104,501 | 311.5 | 11 | 36.5 | 46.8 / 150.4 |
| 104 | Chat + API | $63,413 | $104,501 | 311.5 | 11 | 36.5 | 43.3 / 93.8 |
| 104 | Chat + contracts | $63,413 | $104,501 | 311.5 | 11 | 36.5 | 47.8 / 100.8 |
| 260 | Compact Chat | $1,301,052 | $1,337,052 | 1,015 | 19.5 | 70 | 65.1 / 170.2 |
| 260 | Compact + rules | $1,210,468 | $1,246,468 | 1,015 | 23 | 30 | 94.4 / 226.0 |
| 260 | Premium Chat | $655,912 | $691,912 | 682 | 37 | 142 | 72.1 / 263.9 |
| 260 | Chat + API | $538,471 | $574,471 | 452 | 21.5 | 118.5 | 74.4 / 325.4 |
| 260 | Chat + contracts | $736,492 | $772,492 | 498.5 | 16 | 95.5 | 74.9 / 218.2 |
| 520 | Compact Chat | $3,479,529 | $3,515,529 | 1,160 | 22.5 | 126.5 | 62.1 / 258.1 |
| 520 | Compact + rules | $3,193,618 | $3,235,618 | 1,160 | 25 | 71.5 | 101.3 / 266.8 |
| 520 | Premium Chat | $5,426,292 | $5,462,292 | 1,172.5 | 64 | 250 | 96.3 / 303.3 |
| 520 | Chat + API | $3,582,373 | $3,621,373 | 581.5 | 79 | 285 | 118.3 / 275.4 |
| 520 | Chat + contracts | $3,249,841 | $3,291,841 | 486 | 15 | 128 | 87.0 / 207.3 |

## Individual Week 520 outcomes

The five strategy columns give net cash growth from opening. The last two columns show the public market for the compact offer with manual management.

| Origin | Seed | Compact | Rules | Premium | API | Contracts | Player accounts | Rival accounts |
|---|---|---:|---:|---:|---:|---:|---:|---:|
| Garage Lab | A | $3,546,626 | $3,184,626 | $5,707,053 | $3,354,773 | $2,646,127 | 988 | 0 |
| Garage Lab | B | $3,594,248 | $3,356,848 | $5,528,317 | $3,244,767 | $3,257,049 | 1,198 | 635 |
| Consultancy | A | $3,499,848 | $3,239,220 | $5,467,427 | $3,563,973 | $3,242,633 | 1,158 | 568 |
| Consultancy | B | $3,459,210 | $3,202,610 | $5,385,157 | $4,001,817 | $3,351,783 | 1,162 | 533 |
| University Spinout | A | $3,135,804 | $2,787,604 | $5,347,623 | $3,811,974 | $2,637,408 | 977 | 0 |
| University Spinout | B | $3,322,082 | $3,059,398 | $5,357,164 | $3,600,773 | $3,306,175 | 1,217 | 527 |

## Stress case

The $100 opening plan failed for both seeds in every origin. No other tested strategy went into arrears.

| Origin | First missed bill | Bankruptcy |
|---|---:|---:|
| Garage Lab | Week 73 | Week 77 |
| Consultancy | Week 44 | Week 48 |
| University Spinout | Week 30 | Week 34 |

## Reproduce

Run from the repository root after installing dependencies. The output contains one JSON object per checkpoint or bankruptcy. Financial fields are in cents, service is in basis points and times are in milliseconds.

```sh
for origin in garage consultancy university
do
  for seed in frontier-lab-wave-0 lab-operations-02
  do
    node --import tsx scripts/audit-campaigns.ts "$origin" "$seed"
  done
done
```

Append one or more of `standard`, `automated`, `premium30`, `api`, `expanded-hosted` and `stress` after the seed to run a subset. A run with no timed steps in its final interval reports null for timing.
