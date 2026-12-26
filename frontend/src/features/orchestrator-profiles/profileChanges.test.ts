import { expect, it } from 'vitest';
import { INITIAL_STAGE_DEFINITIONS } from '@/mocks/stageDefinitions';
import type { StageStepConfig } from '@/features/stage-config/stageData';
import { profileChanges } from './profileChanges';
import type { OrchestratorProfile } from './profiles';

const base: OrchestratorProfile = { name: 'steady', stages: INITIAL_STAGE_DEFINITIONS };

function withStep(stepId: string, change: (step: StageStepConfig) => StageStepConfig): OrchestratorProfile {
  return {
    name: 'edits',
    stages: base.stages.map((stage) => ({
      ...stage,
      versions: stage.versions.map((version) => ({
        ...version,
        steps: version.steps.map((step) => (step.id === stepId ? change(step) : step)),
      })),
    })),
  };
}

const implement = base.stages.find((stage) => stage.id === 'implement')?.versions.at(-1)?.steps[0];
if (!implement) throw new Error('Missing implement step');

it('lists nothing for a profile compared with itself', () => expect(profileChanges(base, base)).toEqual([]));

it('names a work role once when it is turned off', () => {
  expect(
    profileChanges(
      base,
      withStep(implement.id, (step) => ({ ...step, enabled: false })),
    ),
  ).toEqual(['Implement: turned off']);
});

it('shows only the setting of a step that changed', () => {
  const next = withStep(implement.id, (step) => ({ ...step, effort: step.effort === 'low' ? 'high' : 'low' }));
  expect(profileChanges(base, next)).toEqual([
    `Implement: ${implement.effort} effort → ${implement.effort === 'low' ? 'high' : 'low'} effort`,
  ]);
});

it('names the review step that was turned off', () => {
  const step = base.stages.find((stage) => stage.id === 'review')?.versions.at(-1)?.steps[1];
  if (!step) throw new Error('Missing review step');
  const next = withStep(step.id, (item) => ({ ...item, enabled: false }));
  expect(profileChanges(base, next)).toEqual(['Agent review › Visual & UX review pass: turned off']);
});

it('reports a changed run limit as the run limits of the profile', () => {
  const stages = base.stages.map((stage) =>
    stage.id === 'orchestrator'
      ? { ...stage, versions: stage.versions.map((version) => ({ ...version, limits: { maxRounds: 5 } })) }
      : stage,
  );
  expect(profileChanges(base, { name: 'edits', stages })).toEqual(['Run limits: 7 rounds · 90m · 500k tok → 5 rounds']);
});
