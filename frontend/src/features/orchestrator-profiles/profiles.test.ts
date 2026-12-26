import { expect, it } from 'vitest';
import { INITIAL_STAGE_DEFINITIONS } from '@/mocks/stageDefinitions';
import { managerSettings, profilePlan, type OrchestratorProfile } from './profiles';

const profile: OrchestratorProfile = { name: 'feature-slice.yaml', stages: INITIAL_STAGE_DEFINITIONS };

const withoutRefactor = INITIAL_STAGE_DEFINITIONS.map((stage) =>
  stage.id === 'refactor' ? { ...stage, versions: stage.versions.map((version) => ({ ...version, steps: [] })) } : stage,
);

it('skips a stage whose profile has no steps', () => {
  const plan = profilePlan({ ...profile, stages: withoutRefactor }, []);
  expect(plan.skippedStages).toContain('refactor');
  expect(plan.steps.some((step) => step.stage === 'refactor')).toBe(false);
});

it('plans no agent step for the checks and does not skip them', () => {
  const plan = profilePlan(profile, []);
  expect(plan.steps.some((step) => step.stage === 'verify' || step.stage === 'ci')).toBe(false);
  expect(plan.skippedStages).toEqual([]);
});

it("carries the manager's effort into the plan", () => expect(profilePlan(profile, []).effort).toBe(managerSettings(profile).effort));
