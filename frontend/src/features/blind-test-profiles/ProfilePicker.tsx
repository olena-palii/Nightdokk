import type { RunModelId } from '@/domain/types';
import { useModelChoices } from '@/features/model-options/useModelOptions';
import { mainVersion, workSettings, type OrchestratorProfile } from '@/features/orchestrator-profiles/profiles';
import { formatStageLimits } from '@/features/stage-config/stageData';

export function ProfileSummary({
  profile,
  showManager = false,
  versions = {},
  projectId,
}: {
  profile: OrchestratorProfile;
  showManager?: boolean;
  versions?: Readonly<Partial<Record<RunModelId, string>>>;
  projectId?: string | undefined;
}) {
  const { label } = useModelChoices('runs', projectId);
  const manager = showManager ? workSettings(profile) : null;
  return (
    <details className="min-w-0 space-y-2 text-style-caption [overflow-wrap:anywhere]">
      <summary className="cursor-pointer text-style-label text-heading">
        {manager ? (
          <>
            {profile.name} · {label(manager.model, versions)} · {manager.agent}
          </>
        ) : (
          'Profile details'
        )}
      </summary>
      <ol className="divide-y divide-divider">
        {profile.stages.map((stage) => {
          const entry = mainVersion(stage);
          const steps = entry.steps.filter((step) => stage.enabled && step.enabled);
          return (
            <li key={stage.id} className="space-y-1 py-2">
              <span className="font-medium text-heading">
                {stage.name} v{stage.main}
              </span>
              <span> · {formatStageLimits(entry.limits) ?? 'No limits'}</span>
              {steps.length === 0 ? <p>Skipped</p> : null}
              {steps.map((step) => (
                <p key={step.id}>
                  {[step.name, label(step.model, versions), step.agent, ...step.skills, formatStageLimits(step.limits)]
                    .filter(Boolean)
                    .join(' · ')}
                </p>
              ))}
              {stage.kind === 'work' ? <p>{entry.instructions}</p> : null}
            </li>
          );
        })}
      </ol>
    </details>
  );
}
