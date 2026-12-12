# Frontier Lab alpha.16 · Campaign economy audit

This audit records revision `46efecc`. See the [investment comparison](INVESTMENT_AUDIT.md) for the later premium model and enterprise pricing changes.

**A $12 Chat plan was the strongest simple opening by Week 104.** With room to rent compute, all three origins made more cash at $12 than at any of the other single Chat prices tested. At Week 260 every origin had earned more by building a Developer API alongside Chat. The API route needed staff, research and cash to get through a much leaner second year.

## Decisions for this build

- **Keep the current starting cash and Chat prices.** At a fixed allowance of 100 requests, $10 attracted the most accounts and $12 earned the most cash at Week 260. Raising Chat to $30 left University Spinout in arrears in Week 66. Raising an established $12 offer to $100 lost the paying base in every origin. These failures give the player a reason to watch willingness to pay.
- **Make API price increases a real choice.** A late increase from $60 to $90 reduced the Week 260 developer base from 89 to 27 in Garage Lab, 76 to 37 in University Spinout and 92 to 34 in Client Consultancy. Garage Lab finished about $52,000 behind the $60 path. University Spinout finished about $98,000 ahead and Client Consultancy about $1,300 ahead. All three had lower operating profit in the final week. A single cash checkpoint can hide the cost of lost customers.
- **Make repeated invitations optional.** A four-week Pro invitation schedule reproduced manual cash, upgrades and customers at all three checkpoints in all three origins. It removed 60 commands per run. Weekly invitations earned an additional $17,727–$25,040 at Week 260 over manual four-week invitations. The schedule skips a check when paused or either populated plan delivers under 95%. A one-time instruction wins that week. Closing the Starter plan disables the schedule. Existing saves begin with scheduling off.
- **Explain cancellations.** The game counts subscribers who decline before billing exactly. For Chat and API customers who leave after service, it estimates the contributions of price, missed requests, limits, answer quality, trust and ordinary turnover from the churn calculation. Rounding preserves the observed total. These estimates do not affect the simulation.
- **Keep premium and license payouts under review.** The calibrated $24 strategy and one customer-hosted license each trailed $12 Chat. Both pay for a larger staff. A single contract does not test how a portfolio of licenses scales. The next useful experiment would hold staffing and research constant and compare a second license against using that same specialist for an API.

## Pricing regression

The same Week 579 save was replayed from its original boundary for each row. Figures are the offer’s total bills after credits over eight weeks. The API used long context and deep reasoning. Its reference rate is for 600 standard requests. Active features change token use, and the allowance caps actual requests.

| Offer | Price and limit | Before | After | Declined before first bill |
| --- | --- | ---: | ---: | ---: |
| API | $60.01 / 599 | $216,867.49 | $216,867.49 | 0 |
| API | $90 / 600 | $313,425 | $220,050 | 43 |
| API | $120 / 600 | $402,600 | $5,700 | 170 |
| API | $1,000 / 600 | $3,337,493.86 | $0 | 181 |
| API | $1,000 / 25 | $114,374.79 | $0 | 181 |
| Business Documents | $300 / 3,000 | $52,500 | $52,500 | 0 |
| Business Documents | $1,000 / 3,000 | $149,000 | $0 | 22 |

Public buyers can reject an increase before compute is reserved. New trials and conversions stop when the offer is unaffordable for every buyer. Private agreements keep their signed terms. The regression tests separately verify the two signed customer invoices in this save.

The budget thresholds are design choices. Model quality and reliability can add up to 40% to a segment’s reference budget. Additional price resistance rises from zero at 140% of this adjusted budget to complete rejection at 225%. Developers compare the greater of the reference price and half the token bill for 600 typical requests. This allows richer features to command a premium and keeps a low cap from disguising an extreme unit rate. The same per-million rates feed quotes, canary runs and ordinary invoices.

## How to reproduce

Run these commands from the repository root with dependencies installed.

```sh
for origin in garage university consultancy
do
  node --import tsx scripts/audit-economy.ts "$origin" > "audit-$origin.jsonl"
done
node scripts/test-wave0.mjs commercial-pricing offer-economics
```

Pass strategy names after the origin for a subset, for example `node --import tsx scripts/audit-economy.ts garage standard monthly automatic api api90`. Set `AUDIT_SEED` to try a different seed. JSON lines contain cents. The tables round cash to dollars. Counts are paid subscriptions committed for next week. Commands count accepted player commands including cloud and allocation changes. The license is separate from the public account columns.

The baseline used 14 paths per origin at revision `c899260`. The updated run used 20 paths per origin, including three closer Chat prices, automatic invitations and two late API increases. Across the 121 shared checkpoints and arrears stops, cash, product bills, account counts, service credits and command counts matched. The baseline paths used ordinary commercial prices. The late-save test isolates the deliberate changes to extreme pricing.

All runs used the same default seed `frontier-lab-wave-0`, normal commands, housekeeping and weekly settlement. After the first deployment, the test player rents whole cloud units to cover memory, about 110% of paid and queued work, a new intake and planned development or research. It compensates for public incidents. It takes no emergency financing. The run stops on the first unpaid bill, so arrears indicate a decision point where a player could still intervene. These are controlled strategy comparisons on one seed. They cannot establish an optimal price across every campaign or a fixed compute budget.

### Strategy key

- Prices use dollars per week and included requests. Starter uses $6 for 20 requests alongside $15 Pro for 100. Invitations begin with Week 17. The four-week strategies repeat in Week 21, Week 25 and so on.
- The investment paths start with $18 Chat. At $100,000 cash they add missing staff and pursue the same first five research items. Premium calibrates the original model, replaces it and charges $24 for 150 requests.
- The API paths train and evaluate a coding specialist. They launch at $60 for 600 standard requests with long context and deep reasoning. The two increases start in Week 193. The enterprise path does additional research and signs a renewing Vector Studio customer-hosted license.
- The $100 Chat increase takes effect in Week 23. A dash after arrears means the run had already stopped.

## Garage Lab

| Strategy | W52 cash | W104 cash | W260 cash | W260 Chat | W260 API | W260 rented CU | Commands |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| $8 / 50 | $80,812 | $250,678 | $1,006,092 | 1,035 | 0 | 12 | 48 |
| $10 / 100 | $97,710 | $314,880 | $1,350,630 | 1,236 | 0 | 23 | 80 |
| $12 / 100 | $103,648 | $333,618 | $1,435,572 | 1,027 | 0 | 20 | 68 |
| $13 / 100 | $103,009 | $322,924 | $1,360,456 | 882 | 0 | 18 | 64 |
| $14 / 100 | $101,920 | $308,262 | $1,263,178 | 741 | 0 | 15 | 53 |
| $15 / 100 | $99,620 | $294,285 | $1,168,600 | 610 | 0 | 13 | 49 |
| $18 / 100 | $91,116 | $245,348 | $921,518 | 362 | 0 | 8 | 43 |
| $21 / 100 | $79,057 | $185,905 | $634,130 | 198 | 0 | 5 | 29 |
| $24 / 100 | $67,936 | $137,774 | $421,494 | 112 | 0 | 3 | 24 |
| $30 / 100 | $47,570 | $66,740 | $126,010 | 36 | 0 | 2 | 21 |
| Starter, no invites | $65,858 | $189,517 | $815,274 | 531 | 0 | 10 | 45 |
| Starter, manual every four weeks | $90,394 | $269,287 | $1,082,162 | 570 | 0 | 12 | 123 |
| Starter, automatic every four weeks | $90,394 | $269,287 | $1,082,162 | 570 | 0 | 12 | 63 |
| Starter, manual every week | $93,766 | $277,998 | $1,107,202 | 573 | 0 | 12 | 297 |
| Calibrated Chat at $24 | $91,116 | $125,072 | $572,988 | 265 | 0 | 7 | 72 |
| API at $60 | $91,116 | $130,774 | $1,528,302 | 439 | 89 | 40 | 149 |
| API raised to $90 | $91,116 | $130,774 | $1,476,471 | 439 | 27 | 20 | 156 |
| API raised to $1,000 | $91,116 | $130,774 | $1,039,048 | 440 | 0 | 10 | 130 |
| Vector Studio license | $91,116 | $130,330 | $815,828 | 536 | 0 | 12 | 81 |
| Chat raised to $100 | $21,804 | Arrears W89 | — | — | — | — | — |

## University Spinout

| Strategy | W52 cash | W104 cash | W260 cash | W260 Chat | W260 API | W260 rented CU | Commands |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| $8 / 50 | $43,576 | $175,040 | $825,470 | 1,061 | 0 | 13 | 44 |
| $10 / 100 | $59,330 | $244,800 | $1,179,360 | 1,249 | 0 | 23 | 80 |
| $12 / 100 | $65,702 | $263,106 | $1,259,116 | 1,033 | 0 | 21 | 81 |
| $13 / 100 | $66,219 | $252,249 | $1,182,015 | 889 | 0 | 18 | 64 |
| $14 / 100 | $65,480 | $238,970 | $1,072,786 | 718 | 0 | 15 | 54 |
| $15 / 100 | $63,910 | $226,970 | $983,665 | 617 | 0 | 13 | 50 |
| $18 / 100 | $54,096 | $176,622 | $710,440 | 364 | 0 | 8 | 31 |
| $21 / 100 | $42,452 | $118,142 | $423,123 | 163 | 0 | 4 | 22 |
| $24 / 100 | $26,296 | $64,804 | $212,146 | 80 | 0 | 3 | 17 |
| $30 / 100 | $4,610 | Arrears W66 | — | — | — | — | — |
| Starter, no invites | $29,768 | $121,494 | $636,561 | 554 | 0 | 11 | 54 |
| Starter, manual every four weeks | $53,469 | $200,706 | $907,562 | 594 | 0 | 12 | 111 |
| Starter, automatic every four weeks | $53,469 | $200,706 | $907,562 | 594 | 0 | 12 | 51 |
| Starter, manual every week | $57,250 | $209,592 | $925,289 | 548 | 0 | 11 | 292 |
| Calibrated Chat at $24 | $54,096 | $103,734 | $540,066 | 271 | 0 | 7 | 54 |
| API at $60 | $54,096 | $109,979 | $1,356,449 | 443 | 76 | 36 | 124 |
| API raised to $90 | $54,096 | $109,979 | $1,454,224 | 443 | 37 | 23 | 136 |
| API raised to $1,000 | $54,096 | $109,979 | $934,665 | 446 | 0 | 11 | 114 |
| Vector Studio license | $54,096 | $117,755 | $786,884 | 531 | 0 | 12 | 82 |
| Chat raised to $100 | Arrears W38 | — | — | — | — | — | — |

## Client Consultancy

| Strategy | W52 cash | W104 cash | W260 cash | W260 Chat | W260 API | W260 rented CU | Commands |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| $8 / 50 | $62,112 | $219,662 | $948,606 | 1,038 | 0 | 13 | 50 |
| $10 / 100 | $80,800 | $290,330 | $1,312,980 | 1,242 | 0 | 23 | 73 |
| $12 / 100 | $85,608 | $303,194 | $1,381,810 | 1,041 | 0 | 20 | 65 |
| $13 / 100 | $85,721 | $291,862 | $1,290,399 | 881 | 0 | 18 | 69 |
| $14 / 100 | $84,632 | $277,416 | $1,192,032 | 732 | 0 | 15 | 54 |
| $15 / 100 | $83,225 | $263,730 | $1,090,840 | 598 | 0 | 12 | 61 |
| $18 / 100 | $76,410 | $218,194 | $835,142 | 352 | 0 | 8 | 28 |
| $21 / 100 | $64,800 | $160,288 | $544,945 | 187 | 0 | 5 | 36 |
| $24 / 100 | $52,176 | $109,204 | $348,358 | 105 | 0 | 3 | 16 |
| $30 / 100 | $29,400 | $31,120 | $45,080 | 34 | 0 | 2 | 22 |
| Starter, no invites | $50,807 | $161,686 | $734,901 | 529 | 0 | 10 | 42 |
| Starter, manual every four weeks | $74,248 | $239,752 | $1,005,866 | 569 | 0 | 12 | 116 |
| Starter, automatic every four weeks | $74,248 | $239,752 | $1,005,866 | 569 | 0 | 12 | 56 |
| Starter, manual every week | $77,399 | $248,401 | $1,029,959 | 571 | 0 | 12 | 297 |
| Calibrated Chat at $24 | $76,410 | $118,939 | $570,769 | 266 | 0 | 7 | 69 |
| API at $60 | $76,410 | $124,987 | $1,514,471 | 428 | 92 | 41 | 142 |
| API raised to $90 | $76,410 | $124,987 | $1,515,796 | 428 | 34 | 22 | 146 |
| API raised to $1,000 | $76,410 | $124,987 | $1,012,799 | 428 | 0 | 10 | 124 |
| Vector Studio license | $76,410 | $127,472 | $829,333 | 535 | 0 | 12 | 80 |
| Chat raised to $100 | $2,456 | Arrears W55 | — | — | — | — | — |
