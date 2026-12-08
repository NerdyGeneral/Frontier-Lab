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

Every decision the author must make before a release is built is in
[DECISIONS.md](DECISIONS.md): all open questions and design-doc disagreements from the seven specs,
and the places where the specs disagree with each other (106 in all; 54 adopted in the design doc
pending confirmation, 52 open). The ten to settle first:

1. **X-01** One money conversion (1 Standalone dollar = 100 cents) and a price ladder by act — adopted.
2. **X-02** One slot schema for every release — adopted.
3. **X-09** How saves cross releases: a migrations table, or the 1.0 fresh start — open.
4. **X-05** 1.4's governance statistics as the common model statistics; corruption stored in `world` — adopted.
5. **X-04** Who builds research eras 4 to 7 — closed: all seven eras are live in 1.2 as of alpha.16.
6. **X-03** Release 1.3 owns sandbox runs — adopted.
7. **X-07** What opens Act III: 13 profitable weeks (1.3) or any company goal (1.7) — open.
8. **R1-Q2** Incidents as a seeded weekly draw — open.
9. **X-06** Rival behaviour extended through an ordered list of plan steps — adopted.
10. **X-08** Energy priced or rationed for war production — open.

## Engine work the specs found necessary

- The list of state slices is written out in two places and must become extensible.
- Evaluation suites and research evidence gates are hard-coded per id; new suites and gates need
  them to be data.
- Content validation checks an exact set and count of research ids, and caps racks and sites.
- The decision clock is one function; it needs a registry so each system can add stop rules.
- Automation needs an engine hook that queues ordinary, withdrawable commands for the player.
