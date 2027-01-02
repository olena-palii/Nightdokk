import { expect, it } from 'vitest';
import { INITIAL_STAGE_DEFINITIONS } from '@/mocks/stageDefinitions';
import { frozenProfile, workSettings, profilePlan, type OrchestratorProfile } from './profiles';

const profile: OrchestratorProfile = { name: 'feature-slice.yaml', stages: INITIAL_STAGE_DEFINITIONS };

const withoutReview = INITIAL_STAGE_DEFINITIONS.map((stage) =>
  stage.id === 'review' ? { ...stage, versions: stage.versions.map((version) => ({ ...version, steps: [] })) } : stage,
);

it('skips a stage whose profile has no steps', () => {
  const plan = profilePlan({ ...profile, stages: withoutReview }, [], 'claude-opus');
  expect(plan.skippedStages).toContain('review');
  expect(plan.steps.some((step) => step.stage === 'review')).toBe(false);
});

it('plans no agent step for the checks and does not skip them', () => {
  const plan = profilePlan(profile, [], 'claude-opus');
  expect(plan.steps.some((step) => step.stage === 'verify' || step.stage === 'ci')).toBe(false);
  expect(plan.skippedStages).toEqual([]);
});

it("carries the run agent's effort into the plan", () =>
  expect(profilePlan(profile, [], 'claude-opus').effort).toBe(workSettings(profile).effort));

it('freezes a Default step on an effort that the default model has', () => {
  const stages = INITIAL_STAGE_DEFINITIONS.map((stage) => ({
    ...stage,
    versions: stage.versions.map((version) => ({
      ...version,
      steps: version.steps.map((step) => ({ ...step, model: 'default' as const, effort: 'max' as const })),
    })),
  }));
  expect(workSettings(frozenProfile({ ...profile, stages }, 'gpt-astra'))).toMatchObject({ model: 'gpt-astra', effort: 'xhigh' });
});
