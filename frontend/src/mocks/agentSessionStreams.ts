import type { StageId, StreamEvent } from "@/domain/types";

interface WrittenSession {
  task: string;
  stream: StreamEvent[];
}

const at = (stage: StageId, time: string) => ({ stage, minutesAgo: 20, at: time });
const coordinator = (stage: StageId, time: string, text: string): StreamEvent => ({
  ...at(stage, time),
  kind: "message",
  from: "Coordinator",
  text,
  files: [],
  delivery: "sent",
});

export const WRITTEN_SESSIONS: Record<string, Record<string, WrittenSession>> = {
  "run-064": {
    coder: {
      task: "Store every amount in minor units and convert the old exports only if you are told to.",
      stream: [
        { ...at("implement", "11:12:00"), kind: "read", text: "src/money/amount.ts", call: { id: "call-064-c1", status: "done", output: "142 lines", seconds: 1 } },
        { ...at("implement", "11:41:20"), kind: "done", text: "Amounts are integers in minor units, with one formatter for every screen." },
        coordinator("refactor", "11:43:00", "You answered: leave the old exports as they are. Move the formatter out of the store."),
        { ...at("refactor", "11:49:35"), kind: "bash", text: "npm run test -- money", call: { id: "call-064-c2", status: "done", output: "38 passed", seconds: 6 } },
        { ...at("refactor", "11:51:02"), kind: "done", text: "The formatter has its own module now, and the old exports are untouched." },
      ],
    },
    reviewer: {
      task: "Review the diff that stores amounts in minor units.",
      stream: [
        { ...at("review", "11:52:10"), kind: "read", text: "src/money/amount.ts", call: { id: "call-064-r1", status: "done", output: "171 lines", seconds: 1 } },
        { ...at("review", "11:56:48"), kind: "done", text: "No findings. Every conversion rounds once, at the edge of the screen." },
      ],
    },
  },
  "run-103": {
    tester: {
      task: "Write failing tests for a CSV file that mixes currencies. Commit them before any fix.",
      stream: [
        { ...at("reproduce", "01:31:04"), kind: "read", text: "src/csv/validate.ts", call: { id: "call-103-t1", status: "done", output: "96 lines", seconds: 1 } },
        { ...at("reproduce", "01:36:40"), kind: "edit", text: "tests/csv/validate.test.ts" },
        { ...at("reproduce", "01:39:12"), kind: "bash", text: "npm run test -- csv-import", call: { id: "call-103-t2", status: "error", output: "✕ rejects a file with USD and EUR rows\n  Expected: rejected\n  Received: 2 rows imported" } },
        { ...at("reproduce", "01:45:00"), kind: "done", text: "The new test fails for the expected reason: the importer accepts both currencies. Committed as 4fd0a37." },
      ],
    },
    coder: {
      task: "Make the importer reject mixed currencies before it saves a row, and keep the new tests green.",
      stream: [
        { ...at("implement", "01:46:10"), kind: "text", text: "I add a guard that reads the currency of every row before the database transaction opens." },
        { ...at("implement", "01:58:33"), kind: "edit", text: "src/csv/validate.ts" },
        { ...at("implement", "02:00:02"), kind: "done", text: "The guard is in place and the mixed-currency test passes." },
        coordinator("implement", "02:01:15", "The verify step failed: two parser tests break on empty rows. Please fix that."),
        { ...at("implement", "02:03:48"), kind: "text", text: "Empty rows had no currency, so the guard counted them as a second one. I skip them now." },
        { ...at("implement", "02:06:20"), kind: "bash", text: "npm run test -- csv-import", call: { id: "call-103-c1", status: "done", output: "14 passed", seconds: 8 } },
        coordinator("implement", "02:09:30", "The reviewer asks for clearer errors on a malformed currency code."),
        { ...at("implement", "02:11:05"), kind: "done", text: "The error now names the row and the code it found. Committed as 9b12e08." },
      ],
    },
    verifier: {
      task: "Run the whole suite on the branch and report what fails.",
      stream: [
        { ...at("verify", "02:00:40"), kind: "bash", text: "npm test", call: { id: "call-103-v1", status: "error", output: "✕ skips a trailing empty row\n✕ accepts a header-only file", seconds: 31 } },
        { ...at("verify", "02:07:12"), kind: "done", text: "All 14 parser tests and the rest of the suite pass." },
      ],
    },
    reviewer: {
      task: "Review the diff of fix/csv-currency-validation against main.",
      stream: [
        { ...at("review", "02:07:50"), kind: "read", text: "src/csv/validate.ts", call: { id: "call-103-r1", status: "done", output: "134 lines", seconds: 1 } },
        { ...at("review", "02:08:55"), kind: "text", text: "A code such as `US$` fails with a generic error. P1: name the row and the code in the message." },
        { ...at("review", "02:12:30"), kind: "done", text: "The message is clear now. One P2 remains: the row number in the summary line." },
      ],
    },
  },
  "run-104": {
    coder: {
      task: "Move the palette, the shared primitives and the feature flags into their own modules.",
      stream: [
        { ...at("implement", "01:35:00"), kind: "text", text: "I start with the palette, because the shared components read their colors from it." },
        { ...at("implement", "01:56:12"), kind: "done", text: "One palette file holds every color. Committed as 7c21e0d." },
        coordinator("implement", "01:57:00", "Now build the shared Button, Badge, Tabs and Meter."),
        { ...at("implement", "02:26:44"), kind: "done", text: "The four components are in frontend/src/ui. Committed as a4c91f2." },
        coordinator("refactor", "02:27:30", "Wire the feature flags and the component gallery."),
        { ...at("refactor", "02:36:12"), kind: "text", text: "The flags work. I need to know where the gallery opens, so I stop here." },
      ],
    },
  },
  "run-105": {
    tester: {
      task: "Reproduce the $0.01 difference between the export and the bank PDF in a test.",
      stream: [
        { ...at("reproduce", "09:04:30"), kind: "text", text: "I compare the exported rows with the statement, starting with the accounts that mix EUR and USD." },
        { ...at("reproduce", "09:11:58"), kind: "edit", text: "tests/export/currency.test.ts" },
        { ...at("reproduce", "09:12:14"), kind: "done", text: "The test fails as expected: the subtotal of the rows is $0.01 below the bank total." },
      ],
    },
    coder: {
      task: "Make the export totals match the bank PDF.",
      stream: [
        { ...at("implement", "09:13:40"), kind: "read", text: "src/export/currency.ts", call: { id: "call-105-c1", status: "done", output: "88 lines", seconds: 1 } },
        { ...at("implement", "09:15:10"), kind: "text", text: "There are three ways to round, and they change different files. The choice is not mine, so I hand it to the coordinator." },
      ],
    },
  },
};
