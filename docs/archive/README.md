# Archive: documents from before 1.0

Everything in this folder describes a release of Frontier Lab from before version 1.0.0-alpha.1:
per-wave handoffs and architecture notes, release notes, design QA reports, debug reports and
reviews. They are kept for reference only.

Do not use them as a description of the current game. Since 1.0:

- saves from before 1.0 are not opened or converted, and the migration code they mention is gone;
- per-version rule branches, legacy validators and the test fixtures they cite were deleted;
- version numbers, save schema numbers, test counts and file paths in these documents are out of date.

Some links in these documents point to files that no longer exist (for example
`src/core/migration.ts` and the `*-compatibility` and `*-expected` test files). They were left as
they were written.

| Folder | What it holds |
| --- | --- |
| `./` | Per-wave and per-release documents that used to live in `docs/` |
| `root/` | Documents that used to live in the repository root, including the 0.38.5 README and START_HERE |
| `releases/` | Release notes for 0.39.0 to 0.40.4 (their evidence folders are still in `docs/releases/`) |
| `reviews/` | Diagnostic reviews written for 0.40.3 |

Evidence files, screenshots and images that these documents link to were not moved; they are still
in `docs/evidence/`, `docs/images/`, `docs/screenshots/` and `docs/releases/`.

For the current project, start with the [README](../../README.md) and
[START_HERE](../../START_HERE.md).
