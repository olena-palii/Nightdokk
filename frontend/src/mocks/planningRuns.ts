import { questionTitle, withPlan } from "@/domain/planning";
import type { Run, TaskPlan } from "@/domain/types";
import { createRun } from "./createRun";
import { nextPlan } from "./planner";

const PLANNED: readonly { id: string; title: string; branch: string; minutesAgo: number; plan: TaskPlan }[] = [
  { id: "run-121", title: "Fade out long chimes", branch: "task/tsk-24", minutesAgo: 1, plan: { state: "thinking", answers: [] } },
  { id: "run-122", title: "Fix chime playing twice on wake", branch: "task/tsk-25", minutesAgo: 6, plan: nextPlan([]) },
  {
    id: "run-123", title: "Mute chimes during screen sharing", branch: "task/tsk-26", minutesAgo: 14,
    plan: nextPlan([
      { question: "What kind of task is this?", answer: "B) Feature: there is nothing to reproduce" },
      { question: "How should the result be checked before your review?", answer: "B) Automated tests and screenshots" },
    ]),
  },
];

export const PLANNING_RUNS: Run[] = PLANNED.map(({ id, title, branch, minutesAgo, plan }) => ({
  ...withPlan(
    {
      ...createRun({
      id, title, branch,
      projectId: "orbit-audio",
      model: "claude-sonnet", modelVersion: "5.6", effort: "medium",
      status: { state: "running" },
      stage: "reproduce",
      now: "Preparing the plan",
      review: { summary: "I ask until the task is clear, then write the plan for you to approve.", criteria: [], blocks: [] },
        elapsedSec: 120,
      }),
      events: plan.answers.flatMap(({ question, answer }, index) => [
        { atMin: index, kind: "ask" as const, label: questionTitle(question) },
        { atMin: index + 1, kind: "reply" as const, label: `You replied: ${answer}` },
      ]),
    },
    plan,
    "10:30:00",
  ),
  updatedMinAgo: minutesAgo,
}));
