import { expect, it } from 'vitest';
import { INITIAL_STAGE_DEFINITIONS } from '@/mocks/stageDefinitions';
import { managerSettings, profilePlan, type OrchestratorProfile } from './profiles';

const profile: OrchestratorProfile = { name: 'feature-slice.yaml', stages: INITIAL_STAGE_DEFINITIONS };

const without = (id: string, empty: 'steps' | 'scripts') =>
  INITIAL_STAGE_DEFINITIONS.map((stage) =>
    stage.id === id ? { ...stage, versions: stage.versions.map((version) => ({ ...version, [empty]: [] })) } : stage,
  );

it('skips a stage whose profile has no steps', () => {
  const plan = profilePlan({ ...profile, stages: without('refactor', 'steps') }, []);
  expect(plan.skippedStages).toContain('refactor');
  expect(plan.steps.some((step) => step.stage === 'refactor')).toBe(false);
});

it('plans no agent step for the checks and does not skip them', () => {
  const plan = profilePlan(profile, []);
  expect(plan.steps.some((step) => step.stage === 'verify' || step.stage === 'ci')).toBe(false);
  expect(plan.skippedStages).toEqual([]);
});

it('skips checks that have no script', () =>
  expect(profilePlan({ ...profile, stages: without('ci', 'scripts') }, []).skippedStages).toEqual(['ci']));

it("carries the manager's effort into the plan", () => expect(profilePlan(profile, []).effort).toBe(managerSettings(profile).effort));
