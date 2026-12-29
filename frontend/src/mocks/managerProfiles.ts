import type { ManagerProfile } from "@/domain/managers";

export const DEFAULT_MANAGER_PROFILE = "Feature lead";

export const MANAGER_PROFILES: readonly ManagerProfile[] = [
  {
    name: DEFAULT_MANAGER_PROFILE,
    about: "One piece of work with a goal and an end. You create such a manager yourself, and it gets a board of its own.",
    model: "claude-opus", effort: "medium", whenRunAsks: "answer", maxRuns: 5,
  },
  {
    name: "Documentation",
    about: "Keeping the docs right in every project. One permanent manager.",
    model: "claude-sonnet", effort: "medium", whenRunAsks: "answer", maxRuns: 1,
  },
  {
    name: "Prevention",
    about: "Problems that come back in any project. One permanent manager.",
    model: "claude-opus", effort: "medium", whenRunAsks: "leave", maxRuns: 1,
  },
];
