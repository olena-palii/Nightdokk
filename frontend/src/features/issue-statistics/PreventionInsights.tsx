import { Panel } from '@/ui';
import { DefinitionLink } from '@/features/definition-link/DefinitionLink';
import { useUsage } from '@/features/usage-comparison/usage';
import { IssueRateComparison } from './IssueRateComparison';
import { issueAssociations, rateDifference, strongestAssociation, uniqueRuns } from '@/domain/usageMetrics';

export function PreventionInsights({ tag }: { tag: string }) {
  const usage = useUsage();

  const names = [...new Set(usage.map((row) => row.name))];
  const runs = uniqueRuns(usage);
  const issues = runs.flatMap((run) => run.issues).filter((issue) => issue.tags.includes(tag));
  const agent = issues.filter((issue) => issue.source === 'agent').length;
  const ranked = names
    .flatMap((name) => {
      const included = new Set(usage.filter((row) => row.name === name).map((row) => row.runId));
      const association = strongestAssociation(issueAssociations(runs, included, tag));
      return association ? [{ name, association }] : [];
    })
    .sort((a, b) => rateDifference(b.association) - rateDifference(a.association));

  return (
    <Panel padding="md">
      <h3 className="text-style-heading">Definition associations</h3>
      <p className="mt-0.5 text-style-caption">
        Linked issues · {agent} agent · {issues.length - agent} my review
      </p>
      {ranked.length ? (
        <>
          <ul className="mt-3 grid gap-2 sm:grid-cols-3">
            {ranked.slice(0, 3).map(({ name, association }) => (
              <li key={name} className="space-y-2 border rounded-panel border-border bg-surface-muted p-panel-sm">
                <h4 className="text-style-subheading">
                  <DefinitionLink name={name} />
                </h4>
                <IssueRateComparison association={association} name={name} />
              </li>
            ))}
          </ul>
          <p className="mt-2 text-style-caption">Share of runs with the {tag} issue tag.</p>
        </>
      ) : (
        <p className="mt-3 text-style-body">No difference in issue rates could be identified in recorded runs.</p>
      )}
    </Panel>
  );
}
