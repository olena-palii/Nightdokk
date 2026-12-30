import type { ManagerProfile, RunAdvice } from "@/domain/managers";

export const DEFAULT_MANAGER_PROFILE = "Feature lead";

export const MANAGER_PROFILES: readonly ManagerProfile[] = [
  {
    name: DEFAULT_MANAGER_PROFILE,
    about: "One piece of work with a goal and an end. You create such a manager yourself, and it gets a board of its own.",
    model: "claude-opus", effort: "medium", whenRunAsks: "answer", maxRuns: 5,
    agent: "feature-lead", skills: ["repo-search", "manager-records"], routingSkill: "run-routing",
    actions: [
      { what: "Create tasks", rule: "itself" },
      { what: "Change the status of a task", rule: "itself" },
      { what: "Start a wave of runs", rule: "itself" },
      { what: "Send a run back", rule: "itself" },
    ],
    wakes: "You write, a run asks a question, or a run ends",
    opensOn: [],
  },
  {
    name: "Documentation",
    about: "Keeping the docs right in every project. One permanent manager.",
    model: "claude-sonnet", effort: "medium", whenRunAsks: "answer", maxRuns: 1,
    agent: "docs-keeper", skills: ["repo-search", "manager-records"], routingSkill: "run-routing",
    actions: [{ what: "Start a run that fixes the docs", rule: "itself" }],
    wakes: "A pull request merges, and every Friday",
    opensOn: [],
  },
  {
    name: "Prevention",
    about: "Problems that come back in any project. One permanent manager.",
    model: "claude-opus", effort: "medium", whenRunAsks: "leave", maxRuns: 1,
    agent: "prevention-lead", skills: ["manager-records"], routingSkill: "run-routing",
    actions: [{ what: "Start an experiment", rule: "asks" }],
    wakes: "Every Monday",
    opensOn: ["Prevention", "Experiments"],
  },
];

export const RUN_ADVICE: Readonly<Record<string, RunAdvice>> = {
  "run-105": {
    managerId: "statement-import",
    option: "B",
    reason: "The direction is done when totals match the bank's to the cent. Only B gives that.",
  },
};
