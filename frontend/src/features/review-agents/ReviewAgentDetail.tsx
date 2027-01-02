import { AgentEditor } from '@/features/stage-steps/StageStepList';
import { StepConditionFields } from '@/features/step-conditions/StepConditions';
import { LimitsEditor } from '@/features/stage-config/LimitsEditor';
import { useStageUsage } from '@/features/stage-config/stageUsage';
import type { StageDefinition, StageStepConfig } from '@/features/stage-config/stageData';
import { Statistics } from '@/features/statistics/Statistics';
import { Badge, Panel } from '@/ui';
import { withStep, type ReviewAgentPlace } from './reviewAgentPlace';

export function ReviewAgentDetail({
  place,
  profile,
  update,
}: {
  place: ReviewAgentPlace;
  profile: string;
  update: (next: StageDefinition) => void;
}) {
  const { step, stage, shown } = place;
  const usage = useStageUsage({ stage: stage.id, name: step.name, reviewer: step.id });
  const onChange = (next: StageStepConfig) => update(withStep(place, next));
  return (
    <>
      <Panel padding="md" className="space-y-5">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-style-title">{step.name}</h1>
            <Badge tone="quiet">Profile: {profile}</Badge>
            <Badge tone="quiet">{stage.name}</Badge>
            <Badge tone="quiet">{shown === stage.main ? `v${String(shown)} (main)` : `v${String(shown)}`}</Badge>
          </div>
          <p className="text-style-caption text-text-secondary">{step.description}</p>
        </div>
        <div className="space-y-3 border-t border-divider pt-4">
          <AgentEditor name={step.name} step={step} onChange={onChange} />
          <StepConditionFields step={step} onChange={onChange} />
        </div>
        <div className="space-y-2 border-t border-divider pt-4">
          <h2 className="text-style-heading">Limits</h2>
          <p className="text-style-caption text-text-muted">
            Empty fields mean that only the limits of the run count. What this agent uses counts for the run too. At a limit of its own only
            this agent stops: the run agent gets what it found so far, and the run says that the review was cut off.
          </p>
          <LimitsEditor
            labelPrefix={step.name}
            limits={step.limits}
            fields={['maxRounds', 'maxTokens', 'maxMinutes']}
            onChange={(limits) => onChange({ ...step, limits })}
          />
        </div>
      </Panel>
      <section aria-label="Statistics" className="space-y-3">
        <h2 className="text-style-heading">Performance for {step.name}</h2>
        <Statistics key={step.id} name={step.name} overrideUsage={usage} />
      </section>
    </>
  );
}
