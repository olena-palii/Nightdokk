import { formatMinutes, formatTokens } from '@/domain/format';
import { needsLook, type SkillOutcome } from '@/domain/skillExpectation';
import type { Run, RunStep } from '@/domain/types';
import { DefinitionLink } from '@/features/definition-link/DefinitionLink';
import { OUTCOMES } from '@/features/skill-expectation/outcomes';
import { useStepOutcomes } from '@/features/skill-expectation/useSkillChecks';
import { useUsage } from '@/features/usage-comparison/usage';
import { useInsightsStore } from '@/store/insights';
import { Badge } from '@/ui';

export function StepAgent({ runId, name }: { runId: string; name: string }) {
  const record = useUsage().find((row) => row.runId === runId && row.name === name);
  return <DefinitionLink name={name} version={record?.version} />;
}

function UseMark({ outcome }: { outcome: SkillOutcome | undefined }) {
  if (!outcome || !needsLook({ outcome })) return null;
  return <Badge tone={OUTCOMES[outcome].tone}>{OUTCOMES[outcome].label}</Badge>;
}

export function StepSkills({ run, step }: { run: Run; step: RunStep }) {
  const { skillInvocations } = useInsightsStore();
  const outcomes = useStepOutcomes(run, step);
  const items = skillInvocations[run.id]?.[step.id] ?? [];
  const missed = [...outcomes].filter(([, outcome]) => outcome === 'missed').map(([name]) => name);
  const toCheck = [...outcomes.values()].filter((outcome) => needsLook({ outcome })).length;
  return (
    <details className="text-style-caption">
      <summary
        className="cursor-pointer hover:text-heading"
        aria-label={`Skills for ${step.label}${toCheck > 0 ? `, ${String(toCheck)} to check` : ''}`}>
        Skills · {items.length}
        {toCheck > 0 && (
          <Badge tone="attention" className="ml-2">
            {toCheck} to check
          </Badge>
        )}
      </summary>
      {!items.length && <p className="pl-4">No skills used.</p>}
      {items.map(({ name, version, minutes, tokens }) => (
        <div key={name} className="mt-1 flex flex-wrap justify-between gap-2 pl-4">
          <span className="flex flex-wrap items-center gap-2">
            <DefinitionLink name={name} version={version} />
            <UseMark outcome={outcomes.get(name)} />
          </span>
          <span className="tabular-nums">
            {formatMinutes(minutes)} · {formatTokens(tokens)} tokens
          </span>
        </div>
      ))}
      {missed.map((name) => (
        <div key={name} className="mt-1 flex flex-wrap items-center gap-2 pl-4">
          <DefinitionLink name={name} />
          <UseMark outcome="missed" />
        </div>
      ))}
    </details>
  );
}
