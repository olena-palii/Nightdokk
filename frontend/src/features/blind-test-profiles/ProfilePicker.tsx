import { runModels } from '@/domain/types';
import { mainVersion, managerSettings, type OrchestratorProfile } from '@/features/orchestrator-profiles/profiles';
import { formatStageLimits } from '@/features/stage-config/stageData';

export function ProfileSummary({ profile, showManager = false }: { profile: OrchestratorProfile; showManager?: boolean }) {
  const manager = showManager ? managerSettings(profile) : null;
  return (
    <details className="min-w-0 space-y-2 text-style-caption [overflow-wrap:anywhere]">
      <summary className="cursor-pointer text-style-label text-heading">
        {manager ? (
          <>
            {profile.name} · {runModels[manager.model].name} · {manager.agent}
          </>
        ) : (
          'Profile details'
        )}
      </summary>
      <ol className="divide-y divide-divider">
        {profile.stages.map((stage) => {
          const entry = mainVersion(stage);
          const steps = entry.steps.filter((step) => stage.enabled && step.enabled);
          const scripts = (entry.scripts ?? []).filter((script) => stage.enabled && script.enabled);
          return (
            <li key={stage.id} className="space-y-1 py-2">
              <span className="font-medium text-heading">
                {stage.name} v{stage.main}
              </span>
              <span> · {formatStageLimits(entry.limits) ?? 'No limits'}</span>
              {steps.length + scripts.length === 0 ? <p>Skipped</p> : null}
              {scripts.length > 0 ? <p>{scripts.map((script) => script.name).join(' · ')}</p> : null}
              {steps.map((step) => (
                <p key={step.id}>
                  {[step.name, runModels[step.model].name, step.agent, ...step.skills, formatStageLimits(step.limits)]
                    .filter(Boolean)
                    .join(' · ')}
                </p>
              ))}
              {stage.kind === 'orchestrator' ? <p>{entry.instructions}</p> : null}
            </li>
          );
        })}
      </ol>
    </details>
  );
}
