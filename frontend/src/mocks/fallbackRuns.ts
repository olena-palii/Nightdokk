import type { Run } from "@/domain/types";
import { createRun } from "./createRun";

export const FALLBACK_RUNS: Run[] = [
  createRun({
    id: "run-126",
    projectId: "nightdokk",
    title: "Keep the run filter after a reload",
    model: "claude-sonnet", modelVersion: "5.6", effort: "medium",
    status: { state: "running" },
    stage: "work",
    now: "Claude has no limit left until 19:40, so GPT Sol goes on with the step",
    branch: "fix/run-filter-reload",
    budget: { unit: "usd", max: 5 },
    updatedMinAgo: 3,
    elapsedSec: 1260,
    events: [{ atMin: 14, kind: "limit", label: "Claude 5h limit reached, resets 19:40. GPT Sol takes over" }],
    stream: [
      { stage: "work", minutesAgo: 7, at: "14:21:05", kind: "warn", text: "Claude 5h limit reached, resets 19:40" },
      { stage: "work", minutesAgo: 6, at: "14:21:40", kind: "text", text: "Starting the step again without the earlier conversation. I read the changed files, the plan and the findings of the run." },
    ],
    files: [{ path: "src/runs/filter.ts", added: 24, removed: 3, uncommitted: true }],
    steps: [
      { id: "s1", stage: "work", label: "Change the code, stopped at the limit", model: "claude-sonnet", modelVersion: "5.6", effort: "medium", agent: "coder", state: "done", attempts: 1, minutes: 14, tokens: 210_000, costUsd: 1.2 },
      { id: "s2", stage: "work", label: "Start the step again from the changed files", model: "gpt-sol", modelVersion: "6.2", effort: "high", agent: "coder", state: "running", attempts: 1, minutes: 7, tokens: 64_000, costUsd: null, fallbackFor: "claude-sonnet" },
    ],
  }),
  createRun({
    id: "run-127",
    projectId: "grand-capital",
    title: "Round statement totals the way the bank does",
    model: "claude-sonnet", modelVersion: "5.6", effort: "medium",
    status: { state: "paused_limit", resumeAt: "14:45" },
    stage: "work",
    now: "Waits for Claude until 14:45, less than 30 minutes, then Sonnet goes on in the same conversation. The wait is not working time.",
    branch: "fix/statement-rounding-totals",
    budget: { unit: "usd", max: 5 },
    updatedMinAgo: 5,
    elapsedSec: 960,
    events: [{ atMin: 16, kind: "limit", label: "Claude 5h limit reached, resets 14:45" }],
    steps: [
      { id: "s1", stage: "work", label: "Round the totals", model: "claude-sonnet", modelVersion: "5.6", effort: "medium", agent: "coder", state: "waiting", attempts: 1, minutes: 16, tokens: 180_000, costUsd: 1 },
    ],
  }),
  createRun({
    id: "run-128",
    projectId: "nightdokk",
    title: "Keep the preview of a note while you scroll",
    model: "claude-opus", modelVersion: "5.6", effort: "high",
    status: { state: "paused_limit", resumeAt: "17:10" },
    stage: "work",
    now: "Claude and Codex have no limit left. Codex is full first, at 17:10, so GPT Sol goes on then. The wait is not working time.",
    branch: "fix/note-preview",
    budget: { unit: "usd", max: 5 },
    updatedMinAgo: 12,
    elapsedSec: 1500,
    events: [{ atMin: 25, kind: "limit", label: "Claude and Codex limits reached. Waits for Codex, which resets first at 17:10" }],
    steps: [
      { id: "s1", stage: "work", label: "Keep the preview in view", model: "claude-opus", modelVersion: "5.6", effort: "high", agent: "coder", state: "waiting", attempts: 1, minutes: 25, tokens: 320_000, costUsd: 2.4 },
    ],
  }),
];
