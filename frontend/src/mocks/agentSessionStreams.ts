import type { StageId, StreamEvent } from "@/domain/types";

interface WrittenSession {
  task: string;
  stream: StreamEvent[];
}

const at = (stage: StageId, time: string) => ({ stage, minutesAgo: 20, at: time });
export const WRITTEN_SESSIONS: Record<string, Record<string, WrittenSession>> = {
  "run-064": {
    reviewer: {
      task: "Review the diff that stores amounts in minor units.",
      stream: [
        { ...at("review", "11:52:10"), kind: "read", text: "src/money/amount.ts", call: { id: "call-064-r1", status: "done", output: "171 lines", seconds: 1 } },
        { ...at("review", "11:56:48"), kind: "done", text: "No findings. Every conversion rounds once, at the edge of the screen." },
      ],
    },
  },
  "run-103": {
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
};
