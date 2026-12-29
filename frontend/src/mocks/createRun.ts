import type { Run } from "@/domain/types";
import { RUN_REPORT_SEEDS, fallbackReport } from "./runReports";

type RunSeed = Pick<
  Run,
  "id" | "projectId" | "title" | "model" | "effort" | "status" | "stage" | "now" | "branch"
> &
  Partial<Run>;

export function createRun(seed: RunSeed): Run {
  return {
    kind: "orchestrator",
    workflow: "feature-slice.yaml",
    modelVersion: null,
    skippedStages: [],
    question: null,
    base: "main",
    worktree: `~/Projects/worktrees/${seed.projectId}/${seed.branch.replace("/", "-")}`,
    head: "0f75ce6",
    steps: [],
    loops: [],
    events: [],
    maxRounds: 7,
    budget: null,
    proof: { reproduce: null, verify: null },
    worktreeRemoved: false,
    diffTruncated: false,
    pr: null,
    tags: [],
    updatedMinAgo: 0,
    elapsedSec: 0,
    contextPercent: null,
    stream: [],
    findings: [],
    commits: [],
    files: [],
    artifacts: [],
    review: { summary: seed.now, criteria: [], blocks: [] },
    ...(RUN_REPORT_SEEDS[seed.id] ?? fallbackReport(seed)),
    ...seed,
  };
}
