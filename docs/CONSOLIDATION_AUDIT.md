# Frontier Lab alpha.16 desktop · Competition and company strategy

## Where to play

- **Products → Offers** has five views. Overview separates the shopping pool, the current trial queue, spare service slots and next week's admissions. Plans includes price, access and retirement. Models shows workload fit and downtime exposure. Customers includes retention, cohorts and feedback. Financials explains estimated contribution and compares changes over two, four or eight weeks.
- **Operations → Capacity → Automation** controls the whole lab. The shortcut beside the five product views opens the same rules. Choose a preset, check the rental ceiling and cash reserve, then save. The next proposed allocation appears in the regular queue and can be withdrawn.
- **Company → Finances → Strategy & reports** tracks the current quarter and eight completed quarters. Choose how to compete and enroll before the first week of a quarter settles. Growth, service, enterprise and profit are separate objectives. Success earns 10% additional reach for 13 weeks. Older saves begin reporting when they start playing this build. Earlier quarters are not reconstructed.
- **Attention** prioritizes runway, paid service, renewals, costly offers, stalled projects and market threats. Escape closes the list and keeps the current workspace open.

### How to interpret decisions

**Demand.** Initial interest is the first choice before other suppliers fill up. The next-week forecast settles a copy of the complete queued week, including overflow and returns. A later command changes that forecast. The spare-slot count and proposed model's account capacity are estimates at the current request mix. Memory must fit in a compatible pool. Direct deployment exposes the current weekly bill during downtime. Use the longer comparison to model lost customers and payback.

**Money.** The Offers table and Financials use the same sales less credits, attributed compute, estimated staffing and win-back expenses. Cohort figures apportion sales and costs and can differ by rounding. Quarterly operating profit uses company accounts. Cash change also includes financing and capital movements. Research compute is shown at equivalent rental rates as context and is not deducted again.

**Commitments.** Scheduling retirement closes new trials and locks the old terms during 4, 8 or 13 weeks of notice. Choose cancellation of remaining subscriptions explicitly or migrate to an equivalent or better main price and allowance on another active product of the same type. Migration carries tenure and existing Starter terms and clears session history. Unresolved trials and service obligations can delay the move. A migration also checks eligibility and the combined serving allocation. A held notice can be canceled.

**Commercial strategy.** An explicit market promise raises conversion by 8% where met and reduces it by 12% where missed, before limits. General positioning is neutral. Distribution costs $25,000 after $100,000 earned revenue and adds 25% reach for 26 weeks. It cannot ensure admissions. Reliable high-volume APIs gain a conversion bonus for efficiency and scale. From the third contract term, average service of at least 99.5% allows a bid up to 15% over list, subject to competing bids and buyer requirements.

## Campaign results

This development sweep used Garage, Consultancy and University, each with three seeds. Each of the five main strategies ran nine times. Six additional runs compared Conservative and Growth on the first seed. Nine deliberately overpriced labs tested insolvency. All 51 ordinary runs reached Week 520. The nine stress runs failed in Week 34 for University, 48 for Consultancy and 77 for Garage.

Numbers are independent medians across the nine main runs per row. Dollar figures are **cash change since founding** rounded to dollars. They include capital and financing. Public subscriber counts exclude private contracts. Commands are scripted player orders, excluding automatic orders made by the engine.

| Strategy | Week 104 | Week 260 | Week 520 | Subscribers at 520 | Rented CU | Commands |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Compact Chat | $241,266 | $1,264,242 | $3,481,380 | 1,191 | 23 | 127 |
| Balanced automation | $235,066 | $1,229,442 | $3,379,180 | 1,194 | 25 | 73 |
| Premium Chat | $62,813 | $627,433 | $5,353,897 | 1,169 | 64 | 247 |
| Chat + API | $62,813 | $576,270 | $3,239,277 | 611 | 56 | 253 |
| Chat + contracts | $62,813 | $714,331 | $3,266,285 | 563 | 17 | 133 |

- Premium led at Week 520 in all nine matched comparisons, ranging from $5.15M to $5.61M. Compact led much earlier. Premium prices were left unchanged. The investment paths share an opening and incur planned downtime.
- Balanced saved **44–60 commands** against matched Compact runs. The median cash growth gap was **2.95%** (range 2.50–3.35%). Both maintained full paid fulfillment. Conservative gave up 1.04–1.24% and Growth gave up 8.63–9.69% across three matched pairs each. Neither changed the final subscriber count in that sample. Growth is an expensive choice under steady demand. Test a burst of signups before recommending it.
- The API path ranged from $2.68M to $3.98M. Relay replaced Swiftworks in seven of nine API runs. All three original labs survived the other ordinary paths. The replacement rule introduces one independently funded challenger per vacated niche after 13 weeks. It inherits no accounts. The contracts script uses ordinary renewal, so these figures do not measure the new negotiated premium.
- The sweep began before the last Harbor allocation adjustment and reporting refinements. A second pass on the first Garage seed reproduced Week 520 cash growth and subscribers exactly for all five main strategies. These deterministic policies do not try every positioning choice, plan migration, or negotiated bid. They are regression cases, not estimates of outcomes for all players.

### Reproduction

Run from the repository root with dependencies installed. Use each origin and seed for the first command, and each origin with the first seed for the second. Output is one JSON object per checkpoint with money in cents. The seeds are `frontier-lab-wave-0`, `lab-operations-02` and `market-check-03`. The origins are `garage`, `consultancy` and `university`.

```sh
node --import tsx scripts/audit-campaigns.ts garage frontier-lab-wave-0 standard automated premium30 expanded-hosted api stress
node --import tsx scripts/audit-campaigns.ts garage frontier-lab-wave-0 conservative growth
node scripts/test-wave0.mjs offer-operations rival-crisis economy-recovery wave2-receipts mature-performance
npm run bench
```

## Focused checks

**Rivals.** A replay from the saved Week 283 Garage branch prevented Atlas from installing an oversized candidate. Atlas reached Week 321 with $70,236, 602 paying accounts and 100% fulfillment. It reached Week 520 with 689 subscribers and 100% fulfillment. In a separate branch that already had the bad release, Atlas still failed in Week 321. Summit entered in Week 334 and earned 355 subscribers by Week 355. A planning test injects a service failure and verifies that a rollback uses the ordinary upgrade queue and avoids the failed model for 52 weeks.

**Forecasting.** In a saved Garage replay, expected and admitted trials matched in each of Weeks 176–185. Initial interest ranged from 16 to 17. Actual admissions were 43, 40, 43, 45, 41, 45, 46, 40, 46 and 45. A separate automated check compares predictions and settlement on a mature save.

**Performance.** Two profiled runs on the bundled Week 574 save compared commit `1ea5873` and the revised engine. Median repeated-week time moved from 144.8 to 141.3 ms. Mean time per week over 16 consecutive weeks moved from 187.1 to 147.5 ms. Snapshot serialization moved from 101.4 to 89.4 ms. Median validation went from 20.4 to 24.1 ms. These are local engine timings and depend on machine load. They do not measure screen redraws. The automated CPU guard uses a loose ceiling to catch severe regressions. The worker handles forecasts, settlement and snapshot preparation when available.

Closed invoices, model versions and reports are shared across weekly read snapshots. Only known immutable records qualify for the recursive validation cache. Full validation is still applied to imported saves and settled states. Simulation clients discard outdated admission results when the active save or queue changes.
