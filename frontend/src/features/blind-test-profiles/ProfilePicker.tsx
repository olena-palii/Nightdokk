import { modelName, type RunModelId } from '@/domain/types';
import { mainVersion, workSettings, type OrchestratorProfile } from '@/features/orchestrator-profiles/profiles';
import { formatStageLimits } from '@/features/stage-config/stageData';

export function ProfileSummary({
  profile,
  showManager = false,
  versions = {},
}: {
  profile: OrchestratorProfile;
  showManager?: boolean;
  versions?: Readonly<Partial<Record<RunModelId, string>>>;
}) {
  const manager = showManager ? workSettings(profile) : null;
  return (
    <details className="min-w-0 space-y-2 text-style-caption [overflow-wrap:anywhere]">
      <summary className="cursor-pointer text-style-label text-heading">
        {manager ? (
          <>
            {profile.name} · {modelName(manager.model, versions[manager.model])} · {manager.agent}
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
                  {[
                    step.name,
                    modelName(step.model, versions[step.model]),
                    step.fallback && `fallback ${modelName(step.fallback.model, versions[step.fallback.model])}`,
                    step.agent,
                    ...step.skills,
                    formatStageLimits(step.limits),
                  ]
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
