# Expansion release specifications

Build specifications for the seven expansion releases described in
[../EXPANSION_DESIGN.md](../EXPANSION_DESIGN.md). Each folder holds a `SPEC.md` and a `content/`
folder of proposed content tables. They are drafts for review: none of this is built, and the
content tables are not compiled with the game (this folder is excluded from the type check).

Each spec was written against the 1.0 code by reading it, cites the files it depends on, and ends
with open questions for the author and a list of places where it disagrees with the design
document. Read those two sections first.

| Release | Covers | Spec |
| --- | --- | --- |
| 1.1 | Model slots, the Fleet view, loans, equity and dividends, public trust and incidents, rivals under the cash-crisis rules | [release-1.1/SPEC.md](release-1.1/SPEC.md) |
| 1.2 | Research eras, trials, patents and licensing; all 250 Standalone technologies mapped onto the existing discoveries | [release-1.2/SPEC.md](release-1.2/SPEC.md) |
| 1.3 | Owned fabs, chip and model fit, the energy market, hardware reliability, regions, cloud sales, robots | [release-1.3/SPEC.md](release-1.3/SPEC.md) |
| 1.4 | Governments and AI law, certification, tenders, consortiums, containment, factions, collective defence, rival intelligence | [release-1.4/SPEC.md](release-1.4/SPEC.md) |
| 1.5 | Extraction, refining, freight, suppliers and ownership, the planetary network and megaprojects | [release-1.5/SPEC.md](release-1.5/SPEC.md) |
| 1.6 | World crises and the Machine War branch | [release-1.6/SPEC.md](release-1.6/SPEC.md) |
| 1.7 | Space and the singularity endings | [release-1.7/SPEC.md](release-1.7/SPEC.md) |

Release 1.2 also holds `content/technologies.json` (the 250 technologies, dumped from the Standalone
engine by `tools/dump-standalone.cjs`) and `content/mapping.csv` (one row per technology: keep,
merge into an existing discovery, cut, or defer to a later release).

## Decisions needed before building

These are the questions the specs most need answered. Each spec gives a recommendation.

**1.1**
1. Incidents: a seeded weekly draw with the expected rate shown (recommended), or the Standalone's
   predictable build-up.
2. Slot work: tagged as "operations" inside serving compute (recommended), or a fourth compute
   category as the design document says.
3. Whether 1.1 may assume no 1.0 saves need converting.

**1.2**
1. Fold the Standalone's era-1 technologies into the existing 68 discoveries and add no new era-1
   nodes (recommended).
2. The era-3 gate threshold (proposed 4,000 basis points on the frontier report).
3. Whether rivals can meet the era-3 hardware tier at all; if they cannot, they never reach era 3.

**1.3**
1. Chip and model fit for custom chips only (recommended), or for rented and catalogue hardware too.
2. What switches on wear and energy pricing.
3. Whether rival fabs wait for a later release.

**1.4**
1. Whether corruption is stored with the world state or with the fleet.
2. Whether certification gates hosting at regional sites.
3. Price levels at Act IV revenue.

**1.5**
1. The money scale for megaprojects.
2. Moving research eras 4–6 out of this release.
3. Whether construction waits for materials or refuses to start.

**1.6**
1. Whether the player may command a rogue model that was their own.
2. Whether a defecting commander flips a whole theatre.
3. Whether rivals ever advance.

**1.7**
1. Whether Act III opens on any one company goal.
2. The pace of the endings (proposed 12–22 weeks).
3. Space prices relative to planetary prices.

## Known disagreements between the specs

The specs were written in parallel and reconciled only partly. Before building, settle:

- **Money conversion.** 1.1, 1.3 and 1.5 convert Standalone dollars to cents at different rates, so
  late-game prices do not line up (space in 1.7 is priced well below planetary work in 1.5).
- **Slot schema.** 1.3 and 1.4 found that the design document's slot schema lacks a planning
  dimension and a sandbox gate; each records the adapter it assumed.
- **Sandboxes.** No release in the design document's order owns the sandbox mechanism; 1.3 defines
  one because it needs it first.
- **Rival behaviour.** Only the markets module may propose rival commands, and rival research
  follows fixed lists; every spec that gives rivals new behaviour has to extend that planner.

## Engine work the specs found necessary

- The list of state slices is written out in two places and must become extensible.
- Evaluation suites and research evidence gates are hard-coded per id; new suites and gates need
  them to be data.
- Content validation checks an exact set and count of research ids, and caps racks and sites.
- The decision clock is one function; it needs a registry so each system can add stop rules.
- Automation needs an engine hook that queues ordinary, withdrawable commands for the player.
