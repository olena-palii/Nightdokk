import type { ProjectDocs } from "@/domain/projectDocs";

const NIGHTDOKK_README = `# Nightdokk

Nightdokk runs coding agents on your own computer and shows you only the work that needs you.

- [Architecture](docs/architecture.md): the parts and how they talk to each other
- [Runs](docs/runs.md): the stages of a run and its limits
- [Backups](docs/backups.md): what is saved and how to restore it
- [Decisions](docs/decisions/sqlite.md): why we chose what we chose`;

const NIGHTDOKK_BACKUPS = `# Backups

Nightdokk copies its database before every update and once a day.

## What is kept

- The last 3 copies before an update
- The last 7 daily copies

## Restore a copy

1. Stop Nightdokk.
2. Put the copy in place of the database.
3. Start Nightdokk again.`;

const GRAND_CAPITAL_IMPORT = `# Statement import

A statement goes through four steps. Nothing is saved until you press Import.

\`\`\`mermaid
flowchart LR
  File --> Read --> Check --> Match --> Import
\`\`\`

## Checks

- A row with two currencies is rejected with its row number.
- A row without a date is rejected.

## Amounts

- Every line is rounded to 2 decimals.
- The total is the sum of the rounded lines.

See [currencies](currencies.md) for the rates.`;

const GRAND_CAPITAL_CURRENCIES = `# Currencies

| Currency | Rate from |
| --- | --- |
| EUR | The bank file |
| USD | The bank file |
| CZK | The bank file |

A rate from another day is never used for a row.`;

export const PROJECT_DOCS: readonly ProjectDocs[] = [
  {
    projectId: "nightdokk",
    main: {
      "README.md": NIGHTDOKK_README,
      "docs/architecture.md": `# Architecture

Nightdokk is one program with two parts.

- The backend starts agents, reads their output and keeps the records.
- The frontend shows the records and sends your answers.

Every run works in its own worktree and container, so runs never touch each other's files. The stages are in [runs](runs.md).`,
      "docs/runs.md": `# Runs

A run goes through four stages: Work, Checks, Agent review and your review.

## Limits

- A run goes back to Work at most 7 times.
- A turn without output for 20 minutes counts as stalled.`,
      "docs/backups.md": NIGHTDOKK_BACKUPS,
      "docs/decisions/sqlite.md": `# SQLite instead of a server

One person uses Nightdokk on one computer. A single file is easy to copy and to restore, and there is no server to look after.`,
    },
    branches: [
      {
        name: "feat/last-backup-time", runId: "run-119",
        changes: {
          "docs/backups.md": NIGHTDOKK_BACKUPS.replace("once a day.", "once a day. Settings show when the last copy was made."),
        },
      },
    ],
  },
  {
    projectId: "grand-capital",
    main: {
      "README.md": `# GrandCapital

GrandCapital reads bank statements and shows where the money goes.

- [Statement import](docs/import.md)
- [Currencies](docs/currencies.md)`,
      "docs/import.md": GRAND_CAPITAL_IMPORT,
      "docs/currencies.md": GRAND_CAPITAL_CURRENCIES,
      "docs/manual-fixes.md": `# Manual fixes

How to correct a rounding difference by hand after an import.`,
    },
    branches: [
      {
        name: "fix/statement-rounding", runId: "run-105",
        changes: {
          "docs/import.md": GRAND_CAPITAL_IMPORT.replace(
            "- Every line is rounded to 2 decimals.\n- The total is the sum of the rounded lines.",
            "- Every line keeps 6 decimals.\n- Only the total is rounded, to match the total of the bank.",
          ),
          "docs/rounding.md": `# Rounding

The bank rounds the total, not the lines. We do the same, so a total never differs by a cent.`,
          "docs/manual-fixes.md": null,
        },
      },
      {
        name: "fix/split-transfers", runId: "run-117",
        changes: {
          "docs/import.md": GRAND_CAPITAL_IMPORT.replace(
            "- A row without a date is rejected.",
            "- A row without a date is rejected.\n- The parts of a split transfer are matched together.",
          ),
        },
      },
    ],
  },
  {
    projectId: "orbit-audio",
    main: {
      "README.md": `# OrbitAudio

OrbitAudio plays short sounds for the apps on your computer. Many notifications at once play one chime.`,
    },
    branches: [],
  },
];
