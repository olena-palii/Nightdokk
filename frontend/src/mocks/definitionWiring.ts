import { ANY, type SkillExpectations } from "@/domain/skillExpectation";

export const DEFINITION_SCOPES: Record<string, readonly string[]> = {
  planner: ["manager:boards"],
  triage: ["general"],
  "security-audit": ["stage:verify"],
  "worktree-sync": ["session"],
  "local-runner": ["session"],
  architect: ["stage:work"],
  autonomous: ["general"],
  coder: ["stage:work"],
  researcher: ["general"],
  reviewer: ["stage:review"],
  tester: ["stage:work"],
  verifier: ["stage:verify"],
  "design-review": ["stage:work", "stage:review"],
  "test-suite": ["stage:work", "stage:verify"],
  reproduce: ["stage:work"],
  implement: ["stage:work"],
  refactor: ["stage:work"],
  "code-review": ["stage:verify", "stage:review"],
  "repo-search": ["general"],
  "feature-lead": ["manager:every"],
  "docs-keeper": ["manager:every"],
  "prevention-lead": ["manager:every"],
  "run-routing": ["manager:every"],
  "manager-records": ["manager:every"],
  "task-planning": ["manager:boards"],
  "run-follow-up": ["manager:every"],
  "issue-patterns": ["manager:every"],
  "note-linking": ["manager:every"],
};

export const AGENT_SKILLS: Record<string, readonly string[]> = {
  coder: ["reproduce", "implement", "refactor", "repo-search", "code-review", "design-review"],
  reviewer: ["code-review", "design-review"],
  verifier: ["test-suite", "code-review"],
  tester: ["test-suite", "repo-search"],
  architect: ["repo-search"],
  "security-audit": ["code-review", "repo-search"],
  planner: ["repo-search"],
  "feature-lead": ["repo-search", "manager-records", "run-routing"],
  "docs-keeper": ["repo-search", "manager-records", "run-routing"],
  "prevention-lead": ["manager-records", "run-routing"],
};

export const SKILL_EXPECTATIONS: SkillExpectations = {
  "design-review": {
    agents: { expected: ["coder"], notExpected: [] },
    tags: { expected: ["ui"], notExpected: [] },
    areas: { expected: ["ui"], notExpected: [] },
    elsewhere: "suspicious",
  },
  "test-suite": { agents: { expected: ["tester", "verifier"], notExpected: [] }, tags: ANY, areas: ANY, elsewhere: "fine" },
  "code-review": { agents: { expected: ["reviewer"], notExpected: ["coder"] }, tags: ANY, areas: ANY, elsewhere: "fine" },
};
