import type { ManagerProfile, RunAdvice } from "@/domain/managers";

export const DEFAULT_MANAGER_PROFILE = "Feature lead";

export const MANAGER_PROFILES: readonly ManagerProfile[] = [
  { name: DEFAULT_MANAGER_PROFILE, effort: "medium", maxRuns: 5, routingSkill: "run-routing", opensOn: ["Its own board"] },
  { name: "Documentation", effort: "medium", maxRuns: 1, routingSkill: "run-routing", opensOn: ["Notes"] },
  { name: "Prevention", effort: "medium", maxRuns: 1, routingSkill: "run-routing", opensOn: ["Prevention", "Experiments"] },
];

export const RUN_ADVICE: Readonly<Record<string, RunAdvice>> = {
  "run-105": {
    managerId: "statement-import",
    option: "B",
    reason: "The direction is done when totals match the bank's to the cent. Only B gives that.",
  },
};
