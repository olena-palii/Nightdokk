import { hasOneAgent, type StageDefinition } from '@/features/stage-config/stageData';
import { ReviewAgents } from './ReviewAgents';

export function ReviewAgentsOfStage({
  stage,
  update,
  onEdit,
}: {
  stage: StageDefinition;
  update: (next: StageDefinition) => void;
  onEdit: (stepId: string) => void;
}) {
  const entry = stage.versions[stage.main - 1];
  if (!entry || hasOneAgent(stage.kind)) return null;
  return (
    <ReviewAgents
      steps={entry.steps}
      onEdit={onEdit}
      onChange={(steps) => update({ ...stage, versions: stage.versions.map((item) => (item === entry ? { ...item, steps } : item)) })}
    />
  );
}
