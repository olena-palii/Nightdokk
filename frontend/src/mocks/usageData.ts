import type { AgentTelemetry, SkillInvocation, SkillInvocations } from "@/domain/types";
import type { skills } from "@/features/definition-link/definitions";
import { PAST_TELEMETRY } from "./pastRuns";

type Usage = readonly [minutes: number, tokens: number, events: number, errors?: number];

function skill(version: number, name: keyof typeof skills, [minutes, tokens, events, errors = 0]: Usage): SkillInvocation {
  return { version, name, minutes, tokens, events, errors };
}

export const SKILL_INVOCATIONS: SkillInvocations = {
  "run-085": { s1: [skill(1, "test-suite", [8, 3200, 7, 1])] },
  "run-088": { s1: [skill(1, "design-review", [5, 7200, 5])] },
  "run-091": { s1: [skill(1, "repo-search", [3, 2100, 4])] },
  "run-093": { s1: [skill(1, "test-suite", [14, 18000, 13, 3])] },
  "run-094": { s1: [skill(1, "code-review", [8, 12000, 9])] },
  "run-096": { s1: [skill(1, "test-suite", [6, 7100, 5])] },
  "run-098": { s1: [skill(1, "code-review", [7, 8500, 6])] },
  "session-41": { s1: [skill(1, "repo-search", [8, 6400, 12, 2])] },
  "session-57": { s1: [skill(2, "test-suite", [4, 8100, 6, 1])] },
  "run-103": { s1: [skill(2, "test-suite", [6, 9400, 7])], s2: [skill(2, "repo-search", [3, 3200, 4])], s3: [skill(2, "code-review", [5, 8100, 4])] },
  "run-104": { s1: [skill(1, "design-review", [7, 9200, 9])], s2: [skill(1, "repo-search", [3, 4800, 6]), skill(1, "design-review", [8, 14100, 12, 2])], s3: [skill(1, "test-suite", [6, 7500, 7])] },
  "run-105": { s1: [skill(2, "test-suite", [6, 6100, 4])], s2: [skill(2, "repo-search", [2, 1900, 2])] },
  "run-106": { s1: [skill(2, "repo-search", [4, 5400, 5])], s2: [] },
  "run-107": { s1: [skill(2, "code-review", [14, 16800, 14])] },
  "run-108": { s1: [skill(2, "test-suite", [12, 9600, 14, 2])] },
  "run-110": { s1: [skill(2, "design-review", [6, 9800, 8])] },
  "run-111": { s1: [skill(2, "design-review", [15, 22500, 16, 1])] },
  "run-112": { s1: [skill(2, "code-review", [8, 13400, 9])] },
  "run-113": { s1: [skill(2, "design-review", [12, 16400, 10])] },
  "run-114": { s1: [skill(2, "test-suite", [7, 8600, 7])], s2: [skill(2, "repo-search", [10, 12400, 8])] },
  "run-115": { s1: [skill(2, "repo-search", [4, 4900, 5])] },
  "run-116": { s1: [skill(2, "repo-search", [3, 3900, 4])] },
  "run-117": { s1: [skill(2, "test-suite", [5, 7800, 6])], s3: [skill(2, "test-suite", [9, 12400, 11, 2])] },
  "run-118": { s2: [skill(2, "code-review", [6, 9100, 7])] },
};

export const AGENT_TELEMETRY: AgentTelemetry = {
  "run-085": { coder: [1, 42, 2] },
  "run-088": { coder: [1, 14, 0] },
  "run-091": { coder: [1, 21, 0] },
  "run-093": { coder: [1, 98, 3], reviewer: [1, 34, 1] },
  "run-094": { coder: [1, 78, 0], architect: [1, 22, 0], reviewer: [1, 18, 0] },
  "run-096": { coder: [1, 47, 0], verifier: [1, 19, 0], reviewer: [1, 13, 0] },
  "run-098": { coder: [1, 31, 0], reviewer: [1, 15, 0] },
  "session-41": { coder: [1, 44, 2] },
  "session-57": { autonomous: [2, 27, 1] },
  "run-103": { tester: [1, 18, 0], coder: [2, 24, 0], reviewer: [2, 11, 0] },
  "run-104": { coder: [1, 65, 2] },
  "run-105": { tester: [2, 17, 0], coder: [2, 9, 0] },
  "run-106": { researcher: [2, 11, 0], coder: [2, 8, 0] },
  "run-107": { coder: [2, 32, 0] },
  "run-108": { coder: [2, 28, 2] },
  "run-110": { coder: [2, 19, 0] },
  "run-111": { coder: [2, 52, 1] },
  "run-112": { coder: [2, 24, 0] },
  "run-113": { coder: [2, 36, 0] },
  "run-204": { coder: [2, 48, 1], verifier: [1, 12, 0] },
  "run-205": { coder: [2, 40, 0] },
  "run-206": { coder: [2, 31, 0] },
  "run-207": { coder: [2, 29, 1] },
  "run-208": { coder: [2, 27, 0] },
  "run-209": { coder: [2, 22, 0] },
  "run-210": { coder: [1, 16, 0] },
  "run-211": { coder: [1, 21, 0] },
  "run-212": { coder: [1, 24, 0] },
  "run-213": { coder: [1, 19, 0] },
  "run-214": { coder: [1, 17, 0] },
  "run-215": { coder: [1, 23, 0] },
  "run-114": { tester: [2, 16, 0], coder: [2, 43, 1] },
  "run-115": { coder: [2, 22, 0] },
  "run-116": { coder: [2, 19, 0] },
  "run-117": { tester: [2, 14, 0], coder: [2, 61, 1], verifier: [2, 12, 0] },
  "run-118": { coder: [1, 38, 0], verifier: [1, 15, 0] },
  "run-119": { coder: [2, 21, 0] },
  "run-120": { coder: [2, 26, 0], verifier: [2, 6, 0] },
  ...PAST_TELEMETRY,
};
