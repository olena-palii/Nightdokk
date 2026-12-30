import type { Design } from "@/domain/designs";
import { STATEMENT_PROOFS } from "./managerProofs";

const FIRST = `## Goal

A statement in euros, dollars or crowns imports without manual fixes.

## Design

My bank puts euros, dollars and crowns into one file. Now I fix them by hand.

- I drop a file on the page and see how many rows it has.
- Rows with a problem are at the top, each with its row number and the reason.
- Every row shows the amount in its own currency.
- Transfers show the names of both accounts.
- The page saves nothing until I press Import.
- After the import I see how many rows are new, how many were already there and how many were rejected.
- Files with more than 1,000 rows show their progress.

### How it works

- Work goes in this order: checks, rounding, duplicates, account names.
- The import runs in a worker, so the page stays quick.
- Rows that were already there are found like in note-23.

## Guarantees

- An import saves all rows of a file or none.
- An amount keeps the currency from the file.
- Nightdokk never changes the file.

## Out of scope

- PDF statements
- Automatic categories
- Changes to old imports

## Accepted limits

- A file with more than 50,000 rows is rejected.

## Acceptance criteria

- A row with two currencies is rejected with its row number
- Totals match the bank's totals to the cent
- A second import of the same file adds no rows
- Transfers show the names of both accounts
- A file with 10,000 rows does not freeze the page
- The page works on a phone`;

const REJECTED = "how many were rejected.";
const WITH_COPY = FIRST.replace(REJECTED, `${REJECTED}\n- A rejected row can be copied to the clipboard.`);
const FIVE = WITH_COPY.replace("in euros, dollars or crowns imports", "in any of five currencies imports");
const ORDER = FIVE.replace("checks, rounding, duplicates,", "checks, duplicates, rounding,");
const PARTS = ORDER.replace("runs in a worker, so the page stays quick.", "runs in a worker and reads the file in parts of 500 rows.");
const NO_PROGRESS = PARTS.replace("\n- Files with more than 1,000 rows show their progress.", "");
const NAMES = "Transfers show the names of both accounts, or the IBAN when there is no name";
const IBAN = NO_PROGRESS.replace("Transfers show the names of both accounts\n- A file", `${NAMES}\n- A file`);
const RATES = IBAN.replace("from the file.\n", "from the file.\n- A rate from another day is never used for a row.\n");

const CRITERIA: Readonly<Record<string, string>> = {
  "proof-1": NAMES,
  "proof-3": "A file with 10,000 rows does not freeze the page",
  "proof-4": "Totals match the bank's totals to the cent",
  "proof-5": "A row with two currencies is rejected with its row number",
};

function fromFirst(...starts: string[]) {
  const lines = FIRST.split("\n");
  return { version: 1, lines: starts.map((start) => (lines.indexOf(start) >= 0 ? lines.indexOf(start) : lines.findIndex((line) => line.startsWith(start))) + 1) };
}

export const MULTI_CURRENCY: Design = {
  id: "note-28", title: "Import statements in several currencies", status: "in_progress", place: { kind: "ticket", id: "st-2" }, projectId: "grand-capital", manager: "Statement import",
  tags: ["area/data", "area/ui", "feature/statements"], createdAt: "2026-12-01 09:00", workedAt: "2026-12-13 12:00", images: [], pictures: {}, closing: null, history: [],
  versions: [
    { text: FIRST, author: "Statement import", reason: "The first text", at: "2026-12-01 09:00" },
    { text: WITH_COPY, author: "Statement import", reason: "You asked in the chat to copy a rejected row.", at: "2026-12-02 10:15" },
    { text: FIVE, author: "Statement import", reason: "The new test file has pounds and francs too.", at: "2026-12-12 18:20" },
    { text: ORDER, author: "Statement import", reason: "Rounding waits for your answer, duplicates can start now.", at: "2026-12-12 18:52", small: true },
    { text: PARTS, author: "run-103", reason: "A file with 10,000 rows took too much memory at once.", at: "2026-12-13 09:05", small: true },
    { text: NO_PROGRESS, author: "run-103", reason: "10,000 rows now take two seconds, so nobody sees the progress.", at: "2026-12-13 09:20" },
    { text: IBAN, author: "run-115", reason: "Three transfers in the test file have no name.", at: "2026-12-13 10:40", small: true },
    { text: RATES, author: "run-105", reason: "The rounding differences came from yesterday's rate.", at: "2026-12-13 11:30" },
  ],
  approvals: [{ version: 1, at: "2026-12-01 20:00" }, { version: 2, at: "2026-12-02 10:20" }],
  proofs: STATEMENT_PROOFS.flatMap((proof) => {
    const criterion = CRITERIA[proof.id];
    return criterion ? [{ ...proof, criterion }] : [];
  }),
  waves: [{ from: "12 Dec, 18:40", tasks: [
    { ticket: "GC-5", source: fromFirst("- Rows with a problem", "- A row with two currencies") },
    { ticket: "GC-6", runId: "run-105", source: fromFirst("- Totals match") },
    { ticket: "GC-7", source: fromFirst("- Rows that were already there", "- A second import") },
    { ticket: "GC-8", source: fromFirst("- Transfers show the names of both accounts.", "- Transfers show the names of both accounts") },
  ] }],
};
