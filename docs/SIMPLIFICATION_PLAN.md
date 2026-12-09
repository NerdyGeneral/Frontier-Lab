# Simplification plan (alpha.16 onward)

Approved by the owner on 2026-12-08 after playing alpha.15.6. The complaint in one line: *too many
places to do one thing, and too much information spread over tabs and dropdowns.* This plan replaces
the navigation table in `docs/EXPANSION_DESIGN.md` §B4 where they differ.

Standing owner decisions that shape everything here:

- **No chores.** Routine hardware maintenance was removed and stays removed. Anything that is upkeep
  without a decision in it should be automatic.
- **One screen per job.** No second page that repeats the screen you were on (the "draft" task page
  was removed in alpha.16). If two screens can do the same thing, one of them goes.
- **Information stays, clicks go.** Do not hide views behind `<select>` controls or dropdowns with
  fewer than four items.
- **No long scrolling pages.** The first pass merged views into one scrolling page per screen; the
  owner found those pages far too long ("infinite scroll"). A screen with more than about two
  screens of content is split into **one row of tabs** (§10): never tabs inside a tab, and every
  part stays mounted so nothing typed or opened is lost.

File references below are to the alpha.15.6 tree and are starting points, not guarantees.

## 1. Navigation

Panel ids and hash routes that existing saves, pins and favourites use must keep resolving: a retired
panel id redirects to the section that absorbed it (`src/core/studio-navigation.ts`,
`src/core/studio-menu-catalog.ts`).

| Workspace | Before | After |
|---|---|---|
| Projects | 7 panels in 3 dropdowns (Build / Evaluate / Track) | **Work queue** · **Data** · **Develop** · **Models** |
| Products | 9 panels in 3 groups, plus 3 nested release flows | **Offers** · **Customers & contracts** · **Market** |
| Research | 7 panels in 3 groups (Discover / Apply / Collaborate) | **Discoveries** · **Data generation** · **Partnerships** |
| Operations | 10 panels in 3 groups | **Team** · **Capacity** · **Sites & power** · **Silicon** |
| Company | 4 panels | **Finances** · **Goals** · **Reputation** |
| World | 4 panels | **Jurisdictions** · **Safety** |

Sections are shown as a visible tab row under the workspace title, never as dropdown groups. Locked
sections stay visible with their requirement.

What moves where:

- *Projects → Models* absorbs Models & evaluations, Compare, Fleet, Sandboxes & trials and the
  certification exams (formerly Research → Challenges).
- *Products → Offers* absorbs the Release desk (as the "Change model" flow, §4) and the per-offer
  Billing tab. *Customers & contracts* holds briefs, business contracts, private appliances, agent
  orders and tenders. *Market* holds segments, rivals, trust-facing demand and intelligence. Cloud
  sales moves to *Operations → Capacity*.
- *Research → Discoveries* absorbs technology trials, the architecture program and the applications
  that are really research outcomes. *Data generation* is synthetic data. *Partnerships* is patents,
  licensing and consortiums.
- *Operations → Capacity* is the only place compute is rented and allocated (§5). *Sites & power* is
  the one region map with racks, energy and site management. *Silicon* is chips, fabs and materials.
- *Company → Goals* is chapters, ambitions and achievements. *Reputation* is public trust, incidents
  and the journal.
- *World → Jurisdictions* is laws, certification, grants and tenders with no second map (the map is in
  Sites & power with a Law overlay). *Safety* merges containment and crisis response.

## 2. Models: one table, one scorecard, automatic housekeeping

Today (week-537 save): 41 model versions, 25 of them automatic checkpoints never tested; 31 reports
holding 2,780 pass/fail case rows shown ten per page with no cause; the per-skill split is hidden;
answering "how good is it and what changed" takes 15–20 clicks; Compare handles two models and has no
serving cost (`src/ui/synthetic-data-panel.tsx:368`, `src/ui/model-evaluation-report.tsx:17,40`,
`src/modules/model-library.ts:124`).

- **Model table.** Rows are models; columns are the skills, reliability, behaviour summary, cost per
  1,000 requests, CUw, memory, latency, where it is live, parent. Sortable and filterable. Tick two to
  four rows for a side-by-side comparison with differences highlighted.
- **Scorecard per model.** Skills, reliability, behaviour (useful / confident error / false refusal /
  unsafe), cost and memory, each with the change against its parent and against the model live in
  each offer, plus pass/fail for each release gate. Failures are grouped by cause (domain × outcome)
  with three example cases each. The raw case list sits behind "Show all cases".
- **Standard evaluation.** One action runs capability, behaviour and policy suites as eligible. It is
  offered automatically when training finishes (a setting, on by default, with a spending cap). Suites
  never run collapse into "More tests". Locked suites are not listed among choices.
- **Automatic archive.** Superseded checkpoints, and untested versions older than a set number of
  weeks, archive themselves unless they are live, the parent of a live model, assigned to a slot, or
  pinned. Pickers hide checkpoints and archived versions by default, with a toggle.
- **Certification exams.** The seven challenge tiers live here. The four systems exams also appear in
  the customer brief that needs them. The three title-only tiers (Applied, Frontier, Horizon) gain a
  real reward (`src/content/model-challenges.ts:26`).

## 3. Develop a model: settings beside the forecast, one row of tabs each

The original designer showed nine navigation controls at once and about 28 distinct views. The first
rebuild replaced them with one scrolling form, which the owner rejected: the page became too long to
find anything in, and the bar graph was missed. The owner's decision: keep the original graph and
tabs, with fewer of them.

- **Page tabs:** Design, Compare plans, Training runs. Saved plans and Reset choices sit in that row.
- **Left (Design):** a compact starting-point row, then six tabs: Plan (objective, name, templates),
  Learning, Architecture, AI system, Data mix, Budget. One "Show advanced settings" switch reveals
  extra rows in place. Every tab stays mounted, so a draft, an undo step or an open row is never lost.
- **Right:** Start training, then three tabs: Skills (the bar graph, with a Bars/Table switch for the
  exact table with limits and rival markers), Cost and time (led by the training memory check),
  Behaviour. Explanations such as "What each dataset adds" stay as expandable rows inside their tab.
- **Rule:** one row of tabs per side and no tabs inside a tab. No view selects.

## 4. Offers: change a model in one flow, and explain growth

Today there are three places to change an offer's model, the replacement picker shows no scores, and
neither growth limits nor demand factors are visible (`src/ui/product-panels.tsx:181,194-198,220,253`,
`src/ui/studio-release-desk.tsx:342`, `src/modules/markets.ts:89-101,248-292`,
`src/modules/compute-pools.ts:125-150`).

- **Change model.** Pick a replacement → see current versus candidate (skills, behaviour, cost per
  1,000, memory, gate status, forecast demand per segment) → choose *Swap now* or *Safe rollout*. Safe
  rollout runs rehearsal → live test → switch on its own, with rollback. The Release desk and the
  per-offer Release tab are removed as destinations.
- **Growth limited by.** Every offer shows the binding limit with numbers and the cheapest fix, for
  example "Reach 27 of 27 trials a week: one more commercial hire adds 22" or "Operations staff cover
  60 of 144 CU".
- **Demand breakdown.** Overview shows fit, price, fulfilment, trust and rival pressure as the factors
  behind this week's demand.
- **Offer overlap.** Before creating another offer, show how many customer segments it shares with
  existing offers and the net new trials a week. All offers appear in one table.
- The offer page becomes Overview / Settings / Model / Feedback, with Settings as one page. The
  company-wide "Model slot" tab moves out of the offer.

## 5. Capacity: one screen that does the arithmetic

Today five places change compute, and releasing rented capacity takes two weeks because the check
ignores queued changes (`src/modules/compute.ts:129`, `src/ui/studio-planner.tsx:312`,
`src/core/studio-planning.ts:68-70`, `src/ui/batch-planning-panel.tsx:161`).

- One Capacity screen for renting and allocating compute and for staff allocation. The planner, the
  batch panel and the home compute rack link to it instead of duplicating it.
- When total capacity drops, allocations shrink proportionally in the engine (serving protected last),
  and the preview shows the result before the player commits. A capacity change and an allocation
  change can be queued for the same week.
- The planner no longer refuses to open while changes are queued; it shows them.

## 6. Research: act where you are

- **Trials in place.** A discovery that needs a trial shows "Prove it" in its own detail panel: choose
  the model and method, then fund. The separate trials section goes away
  (`src/modules/research-gates.ts:105`).
- **Architecture program** becomes repeatable nodes in the Discoveries tree
  (`src/modules/model-research.ts:51-78`). **Systems experiments** (interest bonus for matching
  offers) move to Products → Customers & contracts as accreditation.
- **Sandboxes** are removed as a section. The one environment that exists becomes a single
  "Qualification test" button on the fab automation screen. Saved sandbox runs remain valid.
- **Applications.** The list of links is deleted. Deployment variants live under Models; the run
  supervisor and the research assistant under Team.
- **Model slots** remain only where a model does what staff cannot: support, monitoring, chip design,
  fab yield, grid dispatch, capacity planning, fab automation, governance roles. The research
  assistant and data curator become **AI staff** under Team: shown beside human hires with the same
  units (output per week, cost per week), so the choice is a straight comparison.

## 7. Map, materials, chips, equity

- **One map.** Sites & power shows the eight regions once, with overlays for Energy, Law and
  Materials. The World map and the campus expansion map are removed.
- **Materials.** Never required. A build order has "Include materials" on by default: it buys what the
  order needs at that region's price and applies the discount. Buying ahead in a cheap region and
  shipping remains as an optimisation in Silicon → Materials.
- **Chip generations.** Successors up to generation 5, each step costing more and giving a smaller
  gain. Existing generation-2 designs stay valid (`src/modules/chips.ts:68-119`,
  `src/content/wave28-silicon.ts:4-11`).
- **Equity.** Founder ownership starts to matter (weighting of endings and score; investor pressure for
  dividends when ownership is below half). Then buyback at current valuation plus a premium
  (`src/core/finance.ts:120-121,239-246`).

## 8. Build order

1. Engine changes that do not depend on the interface: proportional allocation, chip generations,
   standard evaluation and auto-run, automatic archive, exam rewards, equity ownership and buyback,
   AI staff pricing, and the read-only selectors the new screens need (scorecard, comparison, growth
   limit, demand breakdown, offer overlap).
2. Navigation shell: six workspaces with visible section tabs, redirects for retired panel ids.
3. Screens, one workspace at a time: Projects (Models, Develop), Products (Offers), Operations
   (Capacity, Sites & power, Silicon), Research, Company and World.
4. Remove what was replaced, update the guides and the "All menus" catalog, and re-walk every screen
   at desktop and phone width.

Every step keeps saves from alpha.15.6 and earlier loading, follows the save rules in
`docs/ADDING_A_SYSTEM.md`, and ships with tests for behaviour rather than markup snapshots.

## 9. Status at alpha.16

All four steps are built. The interface has seven workspaces and nineteen section tabs; every
section except two opens as one screen. "One screen" below means one screen with one row of tabs
where §10 lists them.

| Section | State |
|---|---|
| Projects: Work queue, Data, Develop, Models | One screen each. Models is one table with a scorecard, comparison, standard evaluation and housekeeping. |
| Research: Discoveries, Data generation | One screen each. Trials, the architecture program and applications are actions on a discovery's row. |
| Research: Partnerships | Still a short row of member pages (patents, consortiums). |
| Products: Offers, Market | One screen each. Changing an offer's model is one flow on the offer (swap now or safe rollout). |
| Products: Customers & contracts | Still a row of member pages (briefs, business customers, agent workflows, tenders, accreditation). |
| Operations: Team, Capacity, Sites & power, Silicon | One screen each. |
| Company: Finances, Goals, Reputation | One page each. |
| World: Jurisdictions, Safety | One page each. |

Decisions taken while building, for whoever continues:

- **Automatic evaluation and archiving** are on for a lab started from the interface and off for a
  save from before alpha.16, which sees one "Turn on" line on the Models screen. The content
  defaults stay off (`src/content/model-housekeeping.ts`) so engine tests and old saves do not change.
- **A section with its own screen states its locked parts in place.** The header names a lock only
  when the whole section is locked.
- **Old panel ids remain valid routes.** `#release-desk`, `#fleet`, `#energy` and the rest open the
  owning screen at the right part, and "All menus" search still finds the old names.

Not done, and worth doing next: make Customers & contracts and Partnerships one screen each; play
eras 5 to 7 end to end for balance; connect era research to cloud rental cost, material prices and
AI staff output.

## 10. One row of tabs per long screen

Added after the owner played alpha.16: the merged screens scrolled for three to seven screens each.
Each long screen now has one row of tabs, built from `src/ui/screen-tabs.tsx` (the same row the
Develop page uses). Heights are from a late campaign at 1440 x 1000.

| Screen | Tabs | Before | Longest tab now |
|---|---|---|---|
| Models | All models, the selected model, Where models work, Certification exams | 5.8 screens | 1.9 |
| Offers | All offers, New offer, Private appliances | 2.0 | 1.5 |
| Team | People, AI staff | 2.1 | 1.5 |
| Capacity | Now and next week, Change capacity, Forecast, Costs, Sell spare capacity, Operations staff | 1.9 | 1.1 |
| Sites & power | Map & regions, Your sites and racks, Electricity, Model help | 3.5 | 1.9 |
| Silicon | Chip designs, Model fit & fast fabric, Sales & licensing, Fabs, Materials, Model help | 6.7 | 3.1 with a design open |
| Finances | Position, Ledger, Loans, Equity, Dividends | 2.9 | 2.2 (Ledger) |
| Goals | Chapters, Specialist paths, Long-term ambitions, Campaign conditions; the next step stays above the row | 2.1 | 1.5 |
| Reputation | Open incidents, Incident history, Company journal (ten entries a page) | 4.0 | 1.9 |
| Jurisdictions | Law & certification, Market access, Policy analyst | 1.6 | 1.2 |
| Safety | Threat, Exposed models, Defender, Factions, Collective defence, Crisis | 3.2 | 1.6 |

Discoveries keeps its list and detail and folds earlier prerequisites (2.3 screens to 1.7).

Rules for a screen with tabs:

- Every part stays mounted and keeps its id. A link, task or old route to a part opens its tab and
  then scrolls to it (`useTabForHashLinks` in `src/ui/screen-tab-links.ts`).
- The screen opens on the tab that needs attention (an active crisis, an open incident), otherwise
  on the first tab.
- A count in a tab label ("Open incidents · 2") replaces a status line that only said the count.
- On a phone the row scrolls sideways and keeps the open tab in view.

Not done: Chip designs and Fabs are still long when a design or fab is open; phone pages on the
heaviest tabs are still three to six phone screens; Customers & contracts and Partnerships keep
their member pages.

## 11. Linked memory pools

Asked for by the owner with the scrolling feedback: a way to hold a model larger than one pool.
Recorded as R2-D10 in `docs/expansion/DECISIONS.md`.

- Era-2 discovery **Linked memory pools** (`pc-link2`), after Cross-rack link tuning.
- Once known, every owned pool behind active fast fabric lends its free memory to training,
  evaluation and research work in the other fast-fabric pools, at any site. Nothing to switch on.
- Compute is not pooled: the job runs on one pool's compute and borrows memory. A job larger than
  its own pool runs at the fast-fabric cross-rack rate.
- Serving still has to fit in one pool. Rented cloud stays a separate pool. Rivals follow the same rule.
- Nothing new is saved by the player: the link is worked out each week from fabric and research.

## 12. Distillation and continued training

Asked for by the owner after a compact model beat an edge model trained on more data. Recorded as
R2-D11 in `docs/expansion/DECISIONS.md`.

- Why the edge model lost: the edge family has lower skill limits for conversation and documents, the
  adaptive AI system lowers them by a further 8% and multiplies serving work by about 4.7, the
  multimodal objective lowers conversation, and an ambitious draw cost about 5 points. Edge still won
  coding, tools, reasoning and long context.
- **Distil and compress** saves every round: serving work −17% and memory −10% from where the model
  already is, down to half the undistilled design. Each round lowers skill limits a little more (3% per
  17% of serving work saved), for as long as the line stays distilled. The Develop page says what a
  round saves, and says plainly when a line is already at the floor.
- **Continued training**: a skill the run raises starts from the parent's score, so good data always
  improves it. Runs already paid finish as forecast.

## 13. One desktop screen per tab

Asked for by the owner: "remove scrolling where-ever possible by fitting the information on one
screen, optimized for computer use".

- Target: every tab reads 1.00 screens tall at 1920x940; 1.3 or less at 1440x800. Phone layouts are
  unchanged or shorter; desktop rules sit inside `(min-width: 1180px) and (min-height: 700px)`.
- Status at the end of the pass: every tab of every workspace is 1.00 at 1920x940, on a late save and
  on a fresh lab. At 1440x800 the worst is Silicon · Chip designs at 1.38; Fabs is 1.29, Studio home
  1.29, Sites · Map 1.28; everything else is 1.25 or less.
- How: the repeated screen title is kept for screen readers only; a list on the left with the chosen
  record on the right (`side-detail-list.tsx`); long lists page to the window (`useFitRows`,
  `useFitPage`) instead of scrolling; forms in two or three columns; short selects became buttons.
- Still taller than one screen at 1920x940: a few opened states (an opened Profile and design row on
  a selected model, the "Evidence calibrated" serving-efficiency view, a new foundation's
  Architecture tab with advanced settings on, at 1.12), and any tab right after a week ends while the
  "View results" banner is showing.
- Still one level of tabs inside a tab in two places, left for the owner to decide: Business customers
  (model and release views, contract views) and Agent workflows (support or coding orders).
