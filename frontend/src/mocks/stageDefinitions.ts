import type { EffortLevel } from "@/domain/effort";
import type { ProjectArea } from "@/domain/projectAreas";
import type {
  StageDefinition,
  StageLimits,
  StageModelId,
  StageStepConfig,
  StageVersionEntry,
} from "@/features/stage-config/stageData";

function step(
  id: string,
  name: string,
  description: string,
  config: { model: StageModelId; effort: EffortLevel; agent: string; skills: string[]; enabled?: boolean; limits?: StageLimits; areas?: ProjectArea[] },
): StageStepConfig {
  return {
    id,
    name,
    description,
    enabled: config.enabled ?? true,
    model: config.model,
    effort: config.effort,
    agent: config.agent,
    skills: config.skills,
    limits: config.limits,
    areas: config.areas,
  };
}

function versioned(
  base: string,
  extra: string,
  limits: StageLimits,
  pair: { v1: StageStepConfig[]; v2: StageStepConfig[] },
): StageVersionEntry[] {
  return [
    { instructions: base, limits, steps: pair.v1 },
    { instructions: `${base} ${extra}`, limits, steps: pair.v2 },
  ];
}

type AgentConfig = Pick<StageStepConfig, "model" | "effort" | "agent" | "skills">;

function workRole(
  role: { id: "reproduce" | "implement" | "refactor"; name: string; summary: string; limits: StageLimits },
  text: { base: string; extra: string },
  pair: { v1: AgentConfig; v2: AgentConfig },
): StageDefinition {
  const { id, name, summary, limits } = role;
  const agent = (config: AgentConfig) => [step(id, name, summary, config)];
  return {
    id,
    name,
    kind: "work",
    summary,
    enabled: true,
    main: 2,
    versions: versioned(text.base, text.extra, limits, { v1: agent(pair.v1), v2: agent(pair.v2) }),
  };
}

export const INITIAL_STAGE_DEFINITIONS: StageDefinition[] = [
  {
    id: "orchestrator",
    name: "Coordinator",
    kind: "orchestrator",
    summary: "Leads one run: asks for missing input, chooses the route through Work, decides every issue and writes the report.",
    enabled: true,
    main: 2,
    versions: versioned(
      "Check that the task has enough input and ask the owner when it does not. Choose which agents work and in what order. Decide what to do with everything the checks and the reviewers return.",
      "Record every decision with its reason, and ask the owner only when you cannot decide.",
      { maxRounds: 7, maxMinutes: 90, maxTokens: 500_000 },
      {
        v1: [
          step("orch-main", "Coordinator", "Leads one run from the task to the report.", { model: "claude-sonnet-5-5", effort: "medium", agent: "autonomous", skills: ["repo-search"] }),
        ],
        v2: [
          step("orch-main", "Coordinator", "Leads one run from the task to the report.", { model: "claude-opus-5-5", effort: "high", agent: "autonomous", skills: ["repo-search", "code-review"] }),
        ],
      },
    ),
  },
  workRole(
    {
      id: "reproduce",
      name: "Reproduce",
      summary: "Confirm the reported bug or baseline behavior with a focused failing test before editing code.",
      limits: { maxRounds: 2, maxMinutes: 20, maxTokens: 80_000 },
    },
    {
      base: "Create a minimal failing test or command that reproduces the issue before touching production code.",
      extra: "Attach command output and expected vs actual diff to RunProof.",
    },
    {
      v1: { model: "claude-sonnet-5-5", effort: "medium", agent: "tester", skills: ["test-suite"] },
      v2: { model: "claude-sonnet-5-5", effort: "medium", agent: "tester", skills: ["repo-search", "test-suite"] },
    },
  ),
  workRole(
    {
      id: "implement",
      name: "Implement",
      summary: "Write the agreed change within architectural boundaries and project conventions.",
      limits: { maxRounds: 3, maxMinutes: 45, maxTokens: 250_000 },
    },
    {
      base: "Implement the approved plan cleanly without speculative fallbacks or out-of-scope edits.",
      extra: "Keep feature folders under 400 lines and run targeted tests before handoff.",
    },
    {
      v1: { model: "claude-sonnet-5-5", effort: "medium", agent: "coder", skills: ["repo-search"] },
      v2: { model: "claude-sonnet-5-5", effort: "medium", agent: "coder", skills: ["repo-search", "test-suite"] },
    },
  ),
  workRole(
    {
      id: "refactor",
      name: "Refactor",
      summary: "Tighten structure, remove duplication, and verify complexity/file limits after green tests.",
      limits: { maxRounds: 2, maxMinutes: 20, maxTokens: 90_000 },
    },
    {
      base: "Simplify helpers, remove dead code, and verify complexity limits without altering behavior.",
      extra: "Ensure no circular imports or unused exports remain.",
    },
    {
      v1: { model: "gpt-6.2-sol", effort: "medium", agent: "coder", skills: ["code-review"] },
      v2: { model: "gpt-6.2-sol", effort: "medium", agent: "coder", skills: ["code-review", "repo-search"] },
    },
  ),
  {
    id: "review",
    name: "Agent review",
    kind: "stage",
    summary: "Reviewers read the change and report issues. They change nothing.",
    enabled: true,
    main: 2,
    versions: versioned(
      "Read the whole diff and the list of decided issues. Report each issue with its place and its reason. Change no file.",
      "Report only what the coordinator can act on.",
      { maxRounds: 2, maxMinutes: 30, maxTokens: 120_000 },
      {
        v1: [
          step("rev-diff", "Diff & risk summary", "Read the diff and name the risky layers.", { model: "claude-opus-5-5", effort: "high", agent: "reviewer", skills: ["code-review"], limits: { maxStarts: 3, maxMinutes: 15, maxTokens: 60_000 } }),
        ],
        v2: [
          step("rev-diff", "Diff & risk summary", "Read the diff and name the risky layers.", { model: "claude-opus-5-5", effort: "high", agent: "reviewer", skills: ["code-review"], limits: { maxStarts: 3, maxMinutes: 15, maxTokens: 60_000 } }),
          step("rev-design", "Visual & UX review pass", "Check the look and the theme of changed screens.", { model: "claude-sonnet-5-5", effort: "medium", agent: "reviewer", skills: ["design-review"], limits: { maxStarts: 2, maxMinutes: 10, maxTokens: 30_000 }, areas: ["ui"] }),
          step("rev-criteria", "Acceptance criteria check", "Compare the result with the plan and name what is missing.", { model: "gpt-6.2-sol", effort: "medium", agent: "verifier", skills: ["test-suite"], limits: { maxStarts: 1, maxMinutes: 10, maxTokens: 30_000 } }),
        ],
      },
    ),
  },
];
