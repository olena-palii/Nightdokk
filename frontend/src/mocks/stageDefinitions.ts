import type { EffortLevel } from "@/domain/effort";
import type { ModelChoice } from "@/domain/models";
import type { ProjectArea } from "@/domain/projectAreas";
import type {
  StageDefinition,
  StageLimits,
  StageStepConfig,
  StageVersionEntry,
} from "@/features/stage-config/stageData";

function step(
  id: string,
  name: string,
  description: string,
  config: { model: ModelChoice; effort: EffortLevel; agent: string; skills: string[]; enabled?: boolean; limits?: StageLimits; areas?: ProjectArea[] },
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

const WORK_NAME = "Run agent";
const WORK_SUMMARY = "Makes the task clear, changes the code, answers the review and writes the report.";
const WORK_SKILLS = ["reproduce", "implement", "refactor"];

const workStep = (model: ModelChoice, effort: EffortLevel) =>
  step("work-agent", WORK_NAME, WORK_SUMMARY, { model, effort, agent: "coder", skills: WORK_SKILLS });

export const INITIAL_STAGE_DEFINITIONS: StageDefinition[] = [
  {
    id: "work",
    name: WORK_NAME,
    kind: "work",
    summary: WORK_SUMMARY,
    enabled: true,
    main: 2,
    versions: versioned(
      "Check that the task has enough input and ask the owner when it does not. Write a short plan. Change the code, then fix each finding of the review or write why not. Write the report.",
      "For a bug, write a failing test first. Ask only what you cannot find out yourself.",
      { maxRounds: 7, maxMinutes: 90, maxTokens: 500_000 },
      { v1: [workStep("claude-sonnet", "medium")], v2: [workStep("default", "medium")] },
    ),
  },
  {
    id: "review",
    name: "Agent review",
    kind: "stage",
    summary: "Reviewers read the change and report issues. They change nothing.",
    enabled: true,
    main: 2,
    versions: versioned(
      "Read the whole diff and the list of decided issues. Report each issue with its place and its reason. Change no file.",
      "Report only what the run agent can act on.",
      { maxRounds: 2, maxMinutes: 30, maxTokens: 120_000 },
      {
        v1: [
          step("rev-diff", "Diff & risk summary", "Read the diff and name the risky layers.", { model: "claude-opus", effort: "high", agent: "reviewer", skills: ["code-review"], limits: { maxStarts: 3, maxMinutes: 15, maxTokens: 60_000 } }),
        ],
        v2: [
          step("rev-diff", "Diff & risk summary", "Read the diff and name the risky layers.", { model: "default", effort: "high", agent: "reviewer", skills: ["code-review"], limits: { maxStarts: 3, maxMinutes: 15, maxTokens: 60_000 } }),
          step("rev-design", "Visual & UX review pass", "Check the look and the theme of changed screens.", { model: "claude-sonnet", effort: "medium", agent: "reviewer", skills: ["design-review"], limits: { maxStarts: 2, maxMinutes: 10, maxTokens: 30_000 }, areas: ["ui"] }),
          step("rev-criteria", "Acceptance criteria check", "Compare the result with the plan and name what is missing.", { model: "gpt-sol", effort: "medium", agent: "verifier", skills: ["test-suite"], limits: { maxStarts: 1, maxMinutes: 10, maxTokens: 30_000 } }),
        ],
      },
    ),
  },
];
