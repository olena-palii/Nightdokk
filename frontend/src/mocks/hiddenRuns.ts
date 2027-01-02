import type { Run } from "@/domain/types";
import { createRun } from "./createRun";

export const MANAGER_BOT_RUNS: Run[] = [
  createRun({
    id: "mgr-boards",
    kind: "job",
    category: "manager",
    workflow: null,
    origin: "nightdokk",
    projectId: "grand-capital",
    title: "Boards Manager bot",
    model: "claude-sonnet", modelVersion: "5.6", effort: "medium",
    status: { state: "completed" },
    stage: "review",
    now: "Grouped 2 rounding issues under CSV import story",
    branch: "main",
    worktree: "~/Projects/worktrees/grand-capital/mgr-boards",
    updatedMinAgo: 26,
    elapsedSec: 210,
    contextPercent: 12,
  }),
];
