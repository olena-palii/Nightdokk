import type { ProfileMarks } from "@/domain/profileMarks";
import type { OrchestratorProfile } from "@/features/orchestrator-profiles/profiles";
import type { StageDefinition, StageStepConfig } from "@/features/stage-config/stageData";
import { INITIAL_STAGE_DEFINITIONS } from "./stageDefinitions";

export const DEFAULT_PROFILE = "Standard";
export const LOW_COST = "Low cost";
export const DOUBLE_REVIEW = "Double review";

function changeSteps(change: (stage: StageDefinition, steps: StageStepConfig[]) => StageStepConfig[]): StageDefinition[] {
  return INITIAL_STAGE_DEFINITIONS.map((stage) => ({
    ...stage,
    versions: stage.versions.map((version) => ({ ...version, steps: change(stage, version.steps) })),
  }));
}

const lowCostStages = changeSteps((stage, steps) =>
  steps.map((step): StageStepConfig =>
    stage.id === "review"
      ? { ...step, model: "claude-sonnet", effort: "medium" }
      : { ...step, model: "claude-haiku", effort: "low", skills: step.skills.filter((skill) => skill !== "refactor") },
  ),
);

const SECURITY_REVIEW: StageStepConfig = {
  id: "rev-security",
  name: "Security review",
  description: "Read the diff a second time for leaked secrets, missing checks and races.",
  enabled: true,
  model: "claude-sonnet",
  effort: "medium",
  agent: "security-audit",
  skills: ["code-review"],
  limits: { maxStarts: 1, maxMinutes: 10, maxTokens: 40_000 },
  sizes: ["m", "l", "xl"],
};

const doubleReviewStages = changeSteps((stage, steps) => {
  if (stage.id === "work")
    return steps.map((step): StageStepConfig => ({ ...step, model: "claude-opus", effort: "high", fallback: { model: "gemini-neon", effort: "high" } }));
  return stage.id === "review" ? [...steps, SECURITY_REVIEW] : steps;
});

export const INITIAL_PROFILES: OrchestratorProfile[] = [
  { name: DEFAULT_PROFILE, stages: INITIAL_STAGE_DEFINITIONS },
  { name: LOW_COST, stages: lowCostStages },
  { name: DOUBLE_REVIEW, stages: doubleReviewStages },
];

export const INITIAL_MARKS: ProfileMarks = { default: DEFAULT_PROFILE, projectDefaults: {}, projects: {}, deprecated: [] };
