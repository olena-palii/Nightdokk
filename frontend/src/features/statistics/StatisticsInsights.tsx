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
      <h3 className="text-style-heading">What stands out about these definitions?</h3>
      <div className="space-y-4">
        {compare && <VersionInsight definition={definition} rows={rows} />}
        <IssueAssociations usage={usage} rows={rows} definitions={definitions} together={together} />
      </div>
    </Panel>
  );
}
