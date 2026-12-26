import type { Run } from "@/domain/types";
import { createRun } from "./createRun";

export const EXTERNAL_SESSIONS: Run[] = [
  createRun({
    id: "desk-7f3a",
    kind: "job",
    workflow: null,
    origin: "claude-desktop",
    projectId: "nightdokk",
    title: "Tidy the release notes script",
    model: "claude-sonnet", modelVersion: "5.6", effort: "medium",
    status: { state: "running" },
    stage: "implement",
    now: "Waiting for a permission in Claude Desktop",
    branch: "claude/release-notes",
    worktree: "~/Projects/nightdokk/.claude/worktrees/release-notes",
    files: [{ path: "scripts/release-notes.mjs", added: 18, removed: 9, uncommitted: true }],
    stream: [
      { stage: "implement", minutesAgo: 4, at: "10:39:02", kind: "text", text: "I shortened the script and moved the date format into one place." },
      { stage: "implement", minutesAgo: 3, at: "10:40:11", kind: "bash", text: "node scripts/release-notes.mjs --dry-run", call: { id: "desk-7f3a-1", status: "done", output: "3 entries, 0 warnings", seconds: 2 } },
      { stage: "implement", minutesAgo: 2, at: "10:41:30", kind: "bash", text: "rm -rf dist/notes", call: { id: "desk-7f3a-2", status: "awaiting_approval" } },
    ],
    updatedMinAgo: 2,
    elapsedSec: 840,
    contextPercent: 23,
  }),
  createRun({
    id: "term-91c2",
    kind: "job",
    workflow: null,
    origin: "terminal",
    projectId: "grand-capital",
    title: "Explain why the statement parser is slow",
    model: "claude-sonnet", modelVersion: "5.6", effort: "medium",
    status: { state: "completed" },
    stage: "review",
    now: "Answered in the terminal",
    branch: "main",
    worktree: "~/Projects/grand-capital",
    stream: [
      { stage: "review", minutesAgo: 40, at: "10:02:44", kind: "read", text: "src/import/parser.ts", call: { id: "term-91c2-1", status: "done", output: "412 lines", seconds: 1 } },
      { stage: "review", minutesAgo: 39, at: "10:03:30", kind: "done", text: "Most time goes into a regular expression run once per **character**. Splitting by line first would be about 20× faster." },
    ],
    updatedMinAgo: 39,
    elapsedSec: 120,
    contextPercent: 9,
  }),
];
