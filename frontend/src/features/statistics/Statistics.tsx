import { useState } from 'react';
import { EmptyState, Panel } from '@/ui';
import type { Usage } from '@/domain/usage';
import { useUsage } from '@/features/usage-comparison/usage';
import { DefinitionSpotlight } from '@/features/definition-spotlight/DefinitionSpotlight';
import { DefinitionFilter } from '@/features/definition-filter/DefinitionFilter';
import { IssueTrend } from '@/features/issue-statistics/IssueTrend';
import { summarizeUsage, uniqueRuns } from '@/domain/usageMetrics';
import { DefinitionVerdict } from '@/features/definition-verdict/DefinitionVerdict';
import { VersionInsight } from '@/features/usage-comparison/VersionInsight';
import { IssueAssociations } from '@/features/issue-statistics/IssueAssociations';
import { UsageByDefinition, UsageSummary, VersionComparison } from '@/features/usage-comparison/UsageComparison';

function useSelectedUsage(name: string | null, overrideUsage?: Usage[]) {
  const defaultUsage = useUsage();
  const usage = overrideUsage ?? defaultUsage;
  const [chosen, setChosen] = useState<string[]>([]);
  const [together, setTogether] = useState(false);
  const names = [...new Set(usage.map((row) => row.name))].sort();
  const selected = name ? [name] : chosen.length ? chosen : names;
  const requireAll = !name && together && chosen.length > 1;
  const rows = usage.filter(
    (row) =>
      selected.includes(row.name) &&
      (!requireAll || selected.every((item) => usage.some((other) => other.runId === row.runId && other.name === item))),
  );
  const definitions = selected
    .map((item) =>
      summarizeUsage(
        item,
        rows.filter((row) => row.name === item),
      ),
    )
    .sort((a, b) => b.totals.runs - a.totals.runs || a.name.localeCompare(b.name));
  const runs = uniqueRuns(rows);
  const only = definitions.length === 1 ? definitions[0] : undefined;
  return { usage, only, names, chosen, setChosen, together, setTogether, requireAll, rows, definitions, runs };
}

export function Statistics({ name, overrideUsage }: { name: string | null; overrideUsage?: Usage[] }) {
  const { usage, only, names, chosen, setChosen, together, setTogether, requireAll, rows, definitions, runs } = useSelectedUsage(
    name,
    overrideUsage,
  );
  const [definition] = definitions;

  return (
    <div className="min-w-0 space-y-4">
      {!name && (
        <Panel padding="md">
          <DefinitionFilter options={names} selected={chosen} onChange={setChosen} together={together} onTogetherChange={setTogether} />
        </Panel>
      )}
      {runs.length > 0 ? (
        <>
          {name && definition ? (
            <UsageSummary totals={definition.totals} sinceDate={runs.map((r) => r.day).sort()[0]} />
          ) : (
            <>
              <DefinitionSpotlight definitions={definitions} />
              <UsageByDefinition definitions={definitions} />
            </>
          )}
          {name && definition ? <DefinitionVerdict definition={definition} usage={usage} /> : null}
          {only && <VersionInsight definition={only} rows={rows} />}
          <IssueAssociations usage={usage} rows={rows} definitions={definitions} together={requireAll} />
          {only && <VersionComparison definition={only} ownPage={Boolean(overrideUsage)} />}
          <IssueTrend runs={runs} />
        </>
      ) : (
        <Panel>
          <EmptyState>{name ? 'No runs for this definition yet.' : 'No runs match the selected definitions.'}</EmptyState>
        </Panel>
      )}
    </div>
  );
}
