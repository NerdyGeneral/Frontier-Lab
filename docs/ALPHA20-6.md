# Frontier Lab desktop alpha.20.6

[Download the standalone ZIP](https://github.com/NerdyGeneral/Frontier-Lab/archive/refs/heads/downloads/alpha.20.6.zip).
Extract the archive, then open `frontier-lab.html` in a desktop browser. The game runs offline.
This release combines the six desktop updates below.

## Moving a campaign

Use **Save** in your previous game to export the lab. Load the export in the new file.
Browser storage can change when you move an HTML file. Keep the original export to return to
the previous version. Existing agreements keep their signed terms. Already recorded endings
remain earned. Regional history begins with the first week you settle in this version.

## 20.1 · Money and service

- The weekly bill breakdown includes regional rent, compliance, support and campus power.
  The top bar labels the shared compute pool when you have a regional business. Local capacity is separate.
- Regional bids reflect the economy in the week the bid takes effect. The game checks the
  quoted fee at settlement and rejects stale terms. A higher-scoring rival can still win.
- **Offers → Plans → Settings** shows which markets, customers and signed buyers depend on an
  offer. Confirming a pause stops service in every linked region. Fixed bills continue.
- To stop new signups, use **Price & access**. To suspend a single market, open
  **Regions → Deployment → Interrupt local service**. Finish the local buyer agreement first.
  Withdrawing from a market releases its rentals and loses the local accounts.

## 20.2 · Finding work

**Regions** opens the map for a new operator and results for an established network.
Use **Ctrl+K** or **Cmd+K** to search for a buyer, a region, regional industry or world projects.
The Studio puts chapter objectives in a disclosure above the workstations. Once the lab is
selling, use **Strategic focus** to jump to the current business priority. This selector is
a navigation aid for the current session. Company strategy is saved separately.

## 20.3 · Making decisions

**Attention** groups stalled evaluations and links to the affected incident, offer,
regional bid or deployment. **Operations → Capacity → Change capacity** can compare moving
or renting one development CU over 13 weeks. Queue the preferred allocation from the forecast.
The manual allocation stays in effect until changed.

For temporary assistance, enable the rental and return rules in **Automation**, then enable
evaluation assistance. With zero development allocation, the rule can assign one idle CU or
rent one within the ceiling and reserve. It tracks the temporary allocation and queues its
return when the work clears. Paid service has priority. Preview or withdraw queued changes
before advancing. Disabling the rules leaves the current allocation under manual control.

## 20.4 · Product and buyer promises

Open **Offers → Overview → Product identity**. A public offer can follow company positioning or
choose its own. Meeting a specialized promise improves conversion by 8% in matching segments.
Missing it costs 12%. Discoveries explain commercial applications, including the largest
current paid workload for relevant efficiency research.

In **Regions → Customers**, match the buyer's preferred promise for 12 extra bid points.
A different specialized promise gives three. Standard terms give no bonus.

| Promise | Obligation |
| --- | --- |
| Standard | Supply at least 98% of the buyer's workload. |
| Continuity | Keep serving on the signed model. A fallback can break the promise. |
| Residency | Keep all work local for the term. |
| Throughput | Keep at least two CU reserved and deliver 100% of the buyer's workload. |

Buyer work comes first. A missed guarantee forfeits that week's fee. Two consecutive misses
end the agreement. Review the effect on public service when taking on more work.

## 20.5 · Regional strategy

Market entry ramps up over time. Local acquisition weighs task performance, price,
plan fit and service. Compact models have an advantage in Starter markets. Rivals check memory,
workload, profit and existing agreements before upgrading local models.

Sort **Regions → Results** by missed service, renewal date, contribution or accounts.
When markets are short, compare one more local CU in each eligible market together.
This is a forecast. Open individual deployments to choose which changes to queue.
The **Industry** view estimates campus payback at current rent and power prices.
Owning capacity does not cancel a rental. Review the replacement in Deployment.

## 20.6 · Progress and endings

Quarterly reports include recorded regional accounts, service margin, active buyers and missed
requests. Amber bars identify weeks with missed work. History retains 52 weeks. Service margin
excludes lease income, lab-wide costs and investment. Check the ledger for cash movements.

Open **Company → Goals** to track the four company endings. **Access for all** requires
four consecutive qualifying weeks, each with four active regions and 2,000 non-API subscribers
on plans of $10 or less receiving at least 98% service. Endings are optional. Choose one
under **Regions → World & space** and keep playing with that legacy recorded.

## Replay checks

A 13-week comparison from a Week 227 campaign with eight active regions matched direct
simulation for both paths. The figures apply to this saved campaign.

| Weeks 228–240 | Cash gained | Regional accounts at close | Missed regional requests |
| --- | ---: | ---: | ---: |
| Keep current capacity | $895,252.33 | 5,389 | 80,660 |
| Add one CU in each of five short markets | $897,190.00 | 5,552 | 49,280 |

The same lab's weekly cost lines summed to $30,446, including $26,846 in regional bills.
A separate bid replay across the recession boundary quoted and paid $523.98 per week.
In a Week 520 lab with four stalled evaluations, automation cleared the evaluation queue
by Week 545 and returned its temporary development allocation in Week 546.

Run `npm ci`, `npm run typecheck`, `npm run test:ui` and
`node scripts/test-wave0.mjs global-markets offer-operations studio-menu-catalog decision-clock decision-clock-registry`.
Build the hosted version with `npm run build`, then run `npm run build:standalone` for
`dist/standalone/frontier-lab.html`.
