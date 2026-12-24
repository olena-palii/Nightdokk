import { formatMinutes, formatTokens } from '@/domain/format';
import type { RunStep } from '@/domain/types';
import { DefinitionLink } from '@/features/definition-link/DefinitionLink';
import { useUsage } from '@/features/usage-comparison/usage';

import { useInsightsStore } from '@/store/insights';

export function StepAgent({ runId, name }: { runId: string; name: string }) {
  const record = useUsage().find((row) => row.runId === runId && row.name === name);
  return <DefinitionLink name={name} version={record?.version} />;
}

export function StepSkills({ runId, step }: { runId: string; step: RunStep }) {
  const { skillInvocations } = useInsightsStore();
  const items = skillInvocations[runId]?.[step.id] ?? [];
  return (
    <details className="text-style-caption">
      <summary className="cursor-pointer hover:text-heading" aria-label={`Skills for ${step.label}`}>
        Skills · {items.length}
      </summary>
      {!items.length && <p className="pl-4">No skills used.</p>}
      {items.map(({ name, version, minutes, tokens }) => (
        <div key={name} className="mt-1 flex flex-wrap justify-between gap-2 pl-4">
          <DefinitionLink name={name} version={version} />
          <span className="tabular-nums">
            {formatMinutes(minutes)} · {formatTokens(tokens)} tokens
          </span>
        </div>
      ))}
    </details>
  );
}
