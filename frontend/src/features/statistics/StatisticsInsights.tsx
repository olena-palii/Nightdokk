import { Lightbulb } from 'lucide-react';
import { Panel } from '@/ui';
import type { Usage } from '@/domain/usage';
import { IssueAssociations } from '@/features/issue-statistics/IssueAssociations';
import { VersionInsight } from '@/features/usage-comparison/VersionInsight';
import type { DefinitionUsage } from '@/domain/usageMetrics';

export function StatisticsInsights({
  usage,
  rows,
  definitions,
  together,
}: {
  usage: Usage[];
  rows: Usage[];
  definitions: DefinitionUsage[];
  together: boolean;
}) {
  const [definition] = definitions;
  const compare = definitions.length === 1 && definition && definition.versions.length > 1;
  return (
    <Panel padding="md" className="space-y-3">
      <h3 className="flex items-center gap-2 text-style-heading">
        <span className="grid size-7 rounded-control place-items-center bg-accent-soft text-heading">
          <Lightbulb size={15} aria-hidden="true" />
        </span>
        What stands out about these definitions?
      </h3>
      <div className="space-y-4">
        {compare && <VersionInsight definition={definition} rows={rows} />}
        <IssueAssociations usage={usage} rows={rows} definitions={definitions} together={together} />
      </div>
    </Panel>
  );
}
