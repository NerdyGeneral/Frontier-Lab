# Frontier Lab

Frontier Lab is a browser strategy game about running an AI lab. You prepare data, design, train
and evaluate models, ship them as products, and run the company (staff, compute, hardware,
customers and cash) week by week against rival labs that play by the same rules. The game is a
deterministic weekly simulation written in TypeScript with a React interface.

## Desktop alpha.21

[Download the standalone ZIP](https://github.com/NerdyGeneral/Frontier-Lab/archive/refs/heads/downloads/alpha.21.zip)
and open the extracted `frontier-lab.html` in a desktop browser. Export an existing
lab first, then load the export in the new file. Keep the original export for older builds.

### Manage your company in alpha.21

- **Studio** shows new decisions, work in progress and, after launch, sales, operating
  profit, subscriptions and market share. Select the performance strip for team
  output. Results and Attention use the same list of open decisions.
- **Review launch** after evaluating your first model. Set the price and allowance
  and choose **Launch Basic Chat** to assign up to two idle CU and schedule deployment
  together. Advanced settings open the full product editor. You still approve prices,
  major purchases and contracts.
- **Run settings** lets you stop at a decision, a selected project or the end of
  a quarter. **Managed operation** requires operating rules. Choose a rental ceiling,
  cash reserve and paid service floor in Operations. A deadline or safety check can
  stop any of these longer runs early. **Next week** remains available for manual play.
- **Products** lets you set a commercial objective under **Product identity**.
  Compare a price change over 13 weeks before scheduling it. An objective changes
  the service or acquisition policy used by automation. It does not rewrite prices.
- **Plan a model** starts a design from an opportunity. Review data, research, staff,
  funds and deadlines before starting work. In Research you can lend an idle CU
  to a project until it finishes or you take over the allocation.
- **Quarterly report** includes a choice of goals, progress, market events and
  company history. Choose a goal ahead of a full quarter to compete for extra reach.
  The opening projection extends the prior week's operating profit for 13 weeks.
  The product comparison runs the weekly simulation.

When loading older saves, milestones already reached can only be dated to when
they were first observed. Opening projections begin at the next full quarter.
Automatic rental returns check individual compute pools. If a return would reduce
a workload at settlement, the game keeps the rental and reports the reason.
Manual reductions remain your decision.

### Auto-build a site

Open **Operations → Sites & power**. On **Map & regions**, pick the location and
enable **Auto-complete site and install racks** before reserving the site.
For a site you already own, expand its row in **Your sites and racks** and open
the auto-build controls. You can finish construction only, choose a rack total
or fill the site. Hardware selection applies to new orders.

- The total counts existing racks, including parked racks, and inbound equipment.
  Auto-build installs available inventory first and never buys replacements beyond
  the original order allowance. It switches off when the site is operational and
  the installation target is met.
- The initial reservation is a manual payment. Future automatic steps check the
  cash reserve you set against known bills and other commitments. The default is
  $5,000. Your other spending and variable costs can still reduce your cash.
- Stages, shipments and installation use normal costs, timing and Operations staff.
  Plans wait when blocked. **Attention** opens the affected site. Power, cooling
  and staffing still limit usable compute.
- **Stop auto-build** cancels the pending automatic step. Paid work and deliveries
  continue. Saves from before alpha.20.7 start with existing sites under manual
  control. Later saves retain your auto-build orders.

See [what changed in alpha.20.6](docs/ALPHA20-6.md) for service protection,
regional comparisons, automation, commercial strategy and company endings.
The [alpha.20 expansion guide](docs/ALPHA20.md) covers the underlying markets,
industry, world projects and space program.

The [desktop strategy guide and campaign results](docs/CONSOLIDATION_AUDIT.md) cover
the five offer views, company objectives, product migrations, competitor behavior and
the Conservative, Balanced and Growth operating presets.

Expansion 1.1 adds a Fleet workspace for evaluated models that assist with research, data,
customer support, and monitoring. The Company workspace tracks public trust, incident responses,
loans, equity, and dividends. The guided Company chapter opens after the first paid customer.

Expansion 1.2 opens Industrial AI and General Intelligence in Discoveries. Earn Frontier reports
on exact model versions, prove experimental technologies in paid trials, and file or license patents.
The Industrial intelligence milestone also needs a single site with 64 owned CU behind fast fabric.

Expansion 1.3 adds Industry. Design native FP8 or INT4 silicon, compare exact model fit, and
fabricate racks at owned sites. Track energy and maintenance, qualify models for factory
automation, and earn revenue from chip licences and spare compute.

Use **Archive dataset** to move older editions to the Archived library. Their source history
stays visible, and restoring an edition makes it available for new training again.
An active dataset is marked **Outdated** when that exact revision has a prepared successor
from the same sources. Open the suggested comparison to review its quality and skill coverage
before archiving. **Archive candidates** also includes unprepared data.

Guided and Custom training show the MU needed in one compatible GPU pool and how much
memory is available under the current workload. **Free or add memory** can quote a compatible cloud
rental or preview how a GPU rack would fit the draft after installation. When the draft
supports **Recompute activations**, preview the memory saved and extra training work before
switching the workspace. Use **Review staff and compute** to adjust existing allocations.

Rack purchases and chip production show a **Purchase preview** for the exact destination.
Review delivery, installation, usable capacity and fit for current workloads before ordering.
**Projects → Work queue** puts blocked jobs beside ready or running work and links to the
controls that can address the recorded blocker. **Cancel change** removes an unapplied
order or action without charging it. Use **Cancel job** on eligible work already in progress.
It stops at the next weekly boundary and keeps paid work visible in **History**.

In **Sandboxes & trials**, compare the proof and costs of each trial method and see what a
qualified sandbox run can unlock or export. **Sites & regions** and **Racks & facilities**
show used and free memory for each connected hardware pool at the selected site.

Expansion 1.4 opens the **World** workspace after Act III. Certify serving models under local AI
law, bid on government programmes, and join a consortium to match paid research. In **Safety &
containment**, track runtime corruption, assign a defender, restore audited models, and negotiate
faction accords. Certification reads the paid Character audit and Workload slices for the exact
model. In **Market**, commission rival intelligence on fleets, compliance, roadmaps or open bids.

## Run it

You need Node.js 22.13 or later.

```sh
npm run install:ci   # install the locked dependencies (runs scripts/install-ci.mjs)
npm run dev          # start the development server, then open the address it prints
```

On a normal machine `npm run dev` starts the vinext development server on port 5173
(`scripts/run-framework.mjs`). Stop it with Ctrl+C.

For a production preview:

```sh
npm run build        # build the deployable worker into dist/
npm start            # serve dist/ locally with wrangler
```

To make a copy that runs with no server and no install:

```sh
npm run build:standalone   # writes dist/standalone/frontier-lab.html
```

That one file holds the whole game (script, styles and artwork). Open it in a browser to play;
it makes no network requests. Its saves belong to the browser it is opened in, so use
Save > Download save to move a lab between browsers or computers.

Build again after changing the source. The game saves in the browser. Use the Save menu to
load a 1.0 alpha save or download a copy. Alpha.11 imports existing research assistants as Fleet
assignments and preserves their measurements and queued changes.

## Test and check

| Command | What it does |
| --- | --- |
| `npm test` | Engine suites, then UI tests. Run before you push. |
| `npm run test:fast` | The quick loop: engine suites minus the slow ones, then UI tests |
| `npm run test:engine` | All engine suites (`tests/*.test.ts`) through `scripts/test-wave0.mjs` |
| `npm run test:engine -- cash-crisis` | One or more named engine suites (file name without `.test.ts`) |
| `npm run test:ui` | UI tests (`tests/*.test.tsx` and `src/ui/*.test.tsx`) with `node --test` and tsx |
| `npm run typecheck` | `tsc --noEmit`. The engine runner only transpiles, so run this too. |
| `npm run lint` | ESLint over the repository (`docs/` is ignored) |
| `npm run bench` | Times validate, preview, submit, save and a week on a late-game save (`scripts/bench-engine.ts`) |

The engine runner transpiles the engine sources (`src/` without `src/ui/`), the fixtures and the
selected suites to CommonJS in a temporary folder and runs
`node --test` with `FRONTIER_ENGINE_STRICT=1`, which keeps every validation pass on. The list of
slow suites left out of `test:fast` is in `scripts/test-groups.json`.

## Repository layout

Top level:

| Path | Contents |
| --- | --- |
| `app/` | Next.js-style app shell: `page.tsx` renders the game, `layout.tsx` loads the stylesheets, one CSS file per workspace |
| `docs/` | Current documentation, the expansion design, evidence files and the pre-1.0 archive |
| `lib/` | Hosting connector helpers used by the worker |
| `public/` | Favicon and the studio artwork (`public/studio/`) |
| `scripts/` | Install, dev/build wrappers, the engine test runner, test groups, the benchmark, and older one-off UI check scripts |
| `src/` | The game: engine, content, modules, persistence and interface (below) |
| `tests/` | Engine suites (`*.test.ts`), UI tests (`*.test.tsx`), save fixtures and scripted players (`tests/fixtures/`) |
| `worker/` | Cloudflare worker entry point (`index.ts`) that serves the built app |

Inside `src/`:

| Path | Contents |
| --- | --- |
| `src/contracts/` | Types only: `GameState`, commands, slices, modules, and one contract file per system |
| `src/content/` | Balance tables and authored content; `catalog.ts` holds `CONTENT` and the version |
| `src/core/` | The engine (`engine.ts`), validation, resources, save format, cash crisis, selectors and UI-facing views |
| `src/modules/` | Game systems. Eight top-level modules each own a state slice; the other files are systems they compose |
| `src/persistence/` | Browser storage, portable save files, recovery copies and Results flags |
| `src/ui/` | React components: the root `FrontierLab.tsx`, the studio shell and one panel per system |

Configuration files at the root: `package.json`, `tsconfig.json`, `eslint.config.mjs`,
`next.config.ts`, `vite.config.ts`, `postcss.config.mjs`, `cloudflare-env.d.ts`.

## Read next

1. [START_HERE.md](START_HERE.md): how the engine works, with file pointers, and the invariants
   you must not break.
2. [docs/ADDING_A_SYSTEM.md](docs/ADDING_A_SYSTEM.md): a checklist for adding a game system end
   to end.
3. [docs/EXPANSION_DESIGN.md](docs/EXPANSION_DESIGN.md): where the game is going, and the rule
   that every system connects to model development.
4. [docs/README.md](docs/README.md): index of the other documents, including the player wording
   guide and the pre-1.0 archive.
