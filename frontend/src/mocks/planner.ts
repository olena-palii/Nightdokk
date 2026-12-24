import type { PlanAnswer, StageId, TaskPlan } from "@/domain/types";

const PLANNING_QUESTIONS = [
  [
    "What kind of task is this?",
    "A) Bug: reproduce it with a failing test first",
    "B) Feature: there is nothing to reproduce",
  ].join("\n"),
  [
    "How should the result be checked before your review?",
    "A) Automated tests only",
    "B) Automated tests and screenshots",
  ].join("\n"),
] as const;

export const PLAN_CHANGE_QUESTION = "What should change in the plan?";

function isBug(answers: readonly PlanAnswer[]): boolean {
  return /^a\)|\bbug\b/i.test(answers[0]?.answer ?? "");
}

export function planSkippedStages(answers: readonly PlanAnswer[]): StageId[] {
  return isBug(answers) ? [] : ["reproduce"];
}

export function nextPlan(answers: readonly PlanAnswer[]): TaskPlan {
  const question = PLANNING_QUESTIONS[answers.length];
  if (question) return { state: "question", question, answers };
  return {
    state: "awaiting_approval",
    answers,
    steps: [
      ...(isBug(answers) ? ["Reproduce the bug with a failing test"] : []),
      "Implement the smallest change that solves the task",
      "Refactor the code the change touches",
      `Verify: ${(answers[1]?.answer ?? "").replace(/^[A-C]\)\s*/, "")}`,
      "Open a pull request and wait for checks",
      ...answers.slice(PLANNING_QUESTIONS.length).map(({ answer }) => `Adjusted: ${answer}`),
    ],
  };
}
