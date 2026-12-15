# Frontier Lab desktop alpha.20

For the current release, see [desktop alpha.20.6](ALPHA20-6.md). The guide and campaign results below describe the original alpha.20 release.

This build combines the five stages of the roadmap in one release. Download the
[standalone archive](https://github.com/NerdyGeneral/Frontier-Lab/archive/refs/heads/downloads/alpha.20.zip),
extract it, and open `frontier-lab.html` locally. The game works offline.

## Start from an existing lab

1. Export the lab from alpha.16. Keep that copy if you want to switch back. A new file location may have its own browser storage.
2. Load the export in alpha.20. You can keep playing the original campaign indefinitely. The regional economy starts on your first regional launch.
3. Get an evaluated commercial model and an active offer. Open **Products → Customers & contracts → Global markets** or use the shortcut in Offers.
4. Compare demand, reference prices, power, competitors and latency. Select a region and choose **Plan expansion**. Start with one market. Check model memory and weekly costs before accepting the entry fee.
5. Advance a week. Check **Results** for earnings, service and competitive activity. Visit **Customers** to bid on a pilot and **World & space** to see the longer objectives.

## Smarter Operations

The three presets protect existing work, leave training and research allocations alone, use spare compute before renting, and respect the rental ceiling and cash reserve. The rule estimates next week's trial demand using the market forecast, recent actual admissions and announced seasonal demand. It compares incremental rent with estimated billing from one intake over 4, 8 or 13 weeks for Conservative, Balanced or Growth. This estimate assumes continued payments. Rental savings use a reference rental level, so they do not equal profit caused by automation.

**Offers → Financials → Forecasts** can compare a proposed change with leaving the lab alone over 2, 4, 8 or 13 weeks. The simulation includes queued decisions. New manual decisions after the preview can change the outcome. Plans and deployment drafts survive switching views during editing. Submit a change to include it in the campaign.

## Global Markets

There are eight fictional markets. Each company can run one regional deployment per market from a live offer. A single offer can serve several regions with different models, fallback choices, plans and prices. The regional account pool is separate from public trials. Competitors can enter, adjust service, bid for buyers and leave after losses. Regional entry, leases and service appear in the company ledger.

- **Remote** requests work from normal lab compute. **Local** uses dedicated regional capacity with 4 memory units per CU. A residency commitment requires local service.
- **Overflow** uses local capacity first and requests spare service elsewhere. **Lowest cost** favors the less compute-intensive eligible model. Model selection happens weekly for the deployment. Choose a compact fallback to keep serving when a larger model no longer fits.
- The **Profit** map layer gives regional contribution, including leases and local costs. Shared lab compute, headquarters expenses and capital investments are accounted for separately. Check the company ledger for total cash movement.
- A pilot can grow into a first agreement, department expansion, regional agreement and strategic partnership. Terms last 4, 13, 26, 39 and 52 weeks respectively. Loyalty, document capability, service, price and rival bids matter. Serve at least 98% of the contracted workload to receive the fee. Two consecutive breaches end the deal. Exclusive agreements lock the model and require reserved capacity.
- Developer API pricing uses blocks of 100 requests. The usage minimum only applies with at least 98% service. Version support reduces migration losses when changing models. It does not run multiple versions at the same time.

| API terms | Weekly requests per account at full use | Price per block as a share of list | Billing floor at good service |
| --- | ---: | ---: | ---: |
| Metered | 300 | 100% | 0% |
| Committed | 500 | 85% | 90% |
| Reserved | 700 | 95% | 100% |
| Batch | 400 | 60% | 0% |
| Enterprise | 900 | 80% | 85% |

## Industrial Power

Compare rented capacity with building a campus or a joint venture. Lease unused units, improve cooling and distribution, or acquire a supplier. A specialized cluster helps cloud training. Research Regional supply markets (SUP1) for standing orders of actual supply kits. Extraction and manufacturing also produce dedicated hardware sets, each worth 20% off the next eligible construction project. Materials remain optional.

Industrial investments have fixed prices and completion dates. Minority investments pay a 5% share of positive operating earnings subject to the rival's finances. Technology licences reduce regional inference work. Wind down service, supply orders and leases before selling a regional division.

## The Connected World and Beyond Earth

Regional events follow a deterministic cycle. Expect changes to demand, costs, compliance or supplies for eight weeks at a time. An international research exchange improves model efficiency. International standards help with compliance. Connect three regions to build a planetary network, then extend it with a backbone and orbital capacity. Space projects provide overflow capacity, lunar materials and scientific discoveries.

| Ending | Qualifying position |
| --- | --- |
| Access for all | Operate in four regions and serve 2,000 accounts at $10 or less with at least 98% service |
| Trusted partner | Hold two active strategic partnerships and reach 85 trust |
| Compute backbone | Operate 64 campus or joint venture CU and finish the planetary network |
| Scientific frontier | Earn three discoveries and finish the autonomous science institute |

Choose an earned ending in **World & space**. You can continue the campaign after recording it.

## Verification and limits

- A desktop Chromium run at 1280 × 800 and another at 1440 × 900 imported a Week 175 alpha.16 lab, deployed North America, settled Week 176 and reloaded the local autosave. Both checked all eight map label rectangles for overlap and exercised draft preservation. The larger run also previewed an extra rental for Weeks 177–189 and followed the Europe link.
- A separate engine replay from the earned Week 175 lab deployed in eight regions, won all five Aster Services stages, funded the industrial, research, network and space projects, recorded Scientific frontier at Week 340 and reloaded the save. A boundary test checks all four victory thresholds and reloads each ending. The other three paths have yet to receive full individual campaign playthroughs.
- In a 13-week Garage buying-season replay, manual operation and each of the three presets gained $64,240, admitted 242 trials during the event, finished with 515 subscribers and fulfilled 100% of paid requests. The 13-week comparison test also reconciles projected cash with actual settlement.
- The development balance audit covered 60 runs across Garage, University and Consultancy and three seeds. It tested the original commercial strategies before optional regional launches. All 51 ordinary scenarios survived to Week 520. Nine deliberately underfunded scenarios failed. Across nine paired runs, Balanced had 0.23% higher median relative cash growth than manual and saved 44–58 commands. These comparisons do not establish the balance of every new regional strategy.
- The Week 574 fixture took 127.6 ms per week on average over 16 consecutive weeks on this machine, down from 163.2 ms on the earlier build. Median serialization went from 58.9 to 41.4 ms. Wall times vary with load. The under-100 ms target remains open.

Run `npm run typecheck`, `npm run test:ui`, `node scripts/test-wave0.mjs global-markets` and `npm run bench`. For a matched ordinary campaign comparison use `node --import tsx scripts/audit-campaigns.ts garage frontier-lab-wave-0 standard automated`. Build with `npm run build` followed by `npm run build:standalone`. The latter creates `dist/standalone/frontier-lab.html`.
