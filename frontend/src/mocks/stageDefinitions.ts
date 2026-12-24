import type { EffortLevel } from "@/domain/effort";
import type {
  CheckScript,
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
  config: { model: StageModelId; effort: EffortLevel; agent: string; skills: string[]; enabled?: boolean; limits?: StageLimits },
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

function script(id: string, name: string, command: string, enabled = true): CheckScript {
  return { id, name, command, enabled };
}

function checks(id: "verify" | "ci", name: string, summary: string, pair: { v1: CheckScript[]; v2: CheckScript[] }): StageDefinition {
  const limits: StageLimits = { maxMinutes: 15 };
  return {
    id,
    name,
    kind: "checks",
    summary,
    enabled: true,
    main: 2,
    versions: [
      { instructions: "", limits, steps: [], scripts: pair.v1 },
      { instructions: "", limits, steps: [], scripts: pair.v2 },
    ],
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
      "Check that the task has enough input and ask the owner when it does not. Choose which helpers work and in what order. Decide what to do with everything the checks and the reviewers return.",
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
  {
    id: "reproduce",
    name: "Reproduce",
    kind: "stage",
    summary: "Confirm the reported bug or baseline behavior with a focused failing test before editing code.",
    enabled: true,
    main: 2,
    versions: versioned(
      "Create a minimal failing test or command that reproduces the issue before touching production code.",
      "Attach command output and expected vs actual diff to RunProof.",
      { maxRounds: 2, maxMinutes: 20, maxTokens: 80_000 },
      {
        v1: [
          step("rep-trace", "Trace failing path", "Locate root cause and affected modules.", { model: "gpt-6.2-sol", effort: "medium", agent: "researcher", skills: ["repo-search"], limits: { maxMinutes: 10, maxTokens: 40_000 } }),
          step("rep-test", "Write failing regression test", "Capture reproducible failure in the test suite.", { model: "claude-sonnet-5-5", effort: "medium", agent: "tester", skills: ["test-suite"], limits: { maxMinutes: 10, maxTokens: 40_000 } }),
        ],
        v2: [
          step("rep-trace", "Trace failing path", "Locate root cause and affected modules.", { model: "gpt-6.2-sol", effort: "medium", agent: "researcher", skills: ["repo-search"], limits: { maxMinutes: 10, maxTokens: 40_000 } }),
          step("rep-test", "Write failing regression test", "Capture reproducible failure in the test suite.", { model: "claude-sonnet-5-5", effort: "medium", agent: "tester", skills: ["test-suite"], limits: { maxMinutes: 10, maxTokens: 40_000 } }),
        ],
      },
    ),
  },
  {
    id: "implement",
    name: "Implement",
    kind: "stage",
    summary: "Write the agreed change within architectural boundaries and project conventions.",
    enabled: true,
    main: 2,
    versions: versioned(
      "Implement the approved plan cleanly without speculative fallbacks or out-of-scope edits.",
      "Keep feature folders under 400 lines and run targeted tests before handoff.",
      { maxRounds: 3, maxMinutes: 45, maxTokens: 250_000 },
      {
        v1: [
          step("imp-plan", "Architecture & boundary check", "Verify target layers and feature boundaries before editing.", { model: "claude-opus-5-5", effort: "high", agent: "architect", skills: ["repo-search"], limits: { maxMinutes: 10, maxTokens: 50_000 } }),
          step("imp-code", "Write implementation", "Apply scoped code changes and unit tests.", { model: "claude-sonnet-5-5", effort: "medium", agent: "coder", skills: ["repo-search", "test-suite"], limits: { maxMinutes: 30, maxTokens: 160_000 } }),
        ],
        v2: [
          step("imp-plan", "Architecture & boundary check", "Verify target layers and feature boundaries before editing.", { model: "claude-opus-5-5", effort: "high", agent: "architect", skills: ["repo-search"], limits: { maxMinutes: 10, maxTokens: 50_000 } }),
          step("imp-code", "Write implementation", "Apply scoped code changes and unit tests.", { model: "claude-sonnet-5-5", effort: "medium", agent: "coder", skills: ["repo-search", "test-suite"], limits: { maxMinutes: 30, maxTokens: 160_000 } }),
          step("imp-ui", "UI & token self-check", "Verify semantic tokens and responsive layout for UI changes.", { model: "claude-sonnet-5-5", effort: "medium", agent: "coder", skills: ["design-review"], enabled: false, limits: { maxMinutes: 10, maxTokens: 40_000 } }),
        ],
      },
    ),
  },
  {
    id: "refactor",
    name: "Refactor",
    kind: "stage",
    summary: "Tighten structure, remove duplication, and verify complexity/file limits after green tests.",
    enabled: true,
    main: 2,
    versions: versioned(
      "Simplify helpers, remove dead code, and verify complexity limits without altering behavior.",
      "Ensure no circular imports or unused exports remain.",
      { maxRounds: 2, maxMinutes: 20, maxTokens: 90_000 },
      {
        v1: [
          step("ref-clean", "Clean up structure & complexity", "Split oversized functions and remove duplication.", { model: "gpt-6.2-sol", effort: "medium", agent: "coder", skills: ["code-review"], limits: { maxMinutes: 15, maxTokens: 60_000 } }),
        ],
        v2: [
          step("ref-clean", "Clean up structure & complexity", "Split oversized functions and remove duplication.", { model: "gpt-6.2-sol", effort: "medium", agent: "coder", skills: ["code-review"], limits: { maxMinutes: 15, maxTokens: 60_000 } }),
          step("ref-sync", "Worktree & hygiene check", "Confirm clean git diff and zero stray files.", { model: "gpt-6.2-sol", effort: "medium", agent: "worktree-sync", skills: ["repo-search"], limits: { maxMinutes: 5, maxTokens: 20_000 } }),
        ],
      },
    ),
  },
  checks("verify", "Local checks", "Run in the run's container before the pull request.", {
    v1: [script("local-tests", "Unit tests", "npm test"), script("local-lint", "Linters", "npm run lint")],
    v2: [
      script("local-tests", "Unit tests", "npm test"),
      script("local-lint", "Linters", "npm run lint"),
      script("local-types", "Types", "npm run typecheck"),
      script("local-layout", "Layout tests", "npm run test:layout", false),
    ],
  }),
  checks("ci", "Hosted checks", "Run on the hosting service after the pull request.", {
    v1: [script("hosted-check", "Full check", "npm run check")],
    v2: [script("hosted-check", "Full check", "npm run check"), script("hosted-build", "Build", "npm run build")],
  }),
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
          step("rev-design", "Visual & UX review pass", "Check the look and the theme of changed screens.", { model: "claude-sonnet-5-5", effort: "medium", agent: "reviewer", skills: ["design-review"], limits: { maxStarts: 2, maxMinutes: 10, maxTokens: 30_000 } }),
          step("rev-criteria", "Acceptance criteria check", "Compare the result with the plan and name what is missing.", { model: "gpt-6.2-sol", effort: "medium", agent: "verifier", skills: ["test-suite"], limits: { maxStarts: 1, maxMinutes: 10, maxTokens: 30_000 } }),
        ],
      },
    ),
  },
];
