import type { Usage } from '@/domain/usage';

export const usageMetrics = ['tokens', 'events', 'errors', 'reviewRejections'] as const;
export type UsageMetric = (typeof usageMetrics)[number];
export const metricLabels: Record<UsageMetric, string> = {
  tokens: 'Tokens',
  events: 'Events',
  errors: 'Errors',
  reviewRejections: 'Sent back by Agent review',
};
export type UsageTotals = Record<UsageMetric, number> & { runs: number };
export interface DefinitionUsage {
  name: string;
  totals: UsageTotals;
  versions: { version: number; totals: UsageTotals }[];
}

export function uniqueRuns(rows: readonly Usage[]): Usage[] {
  return [...new Map(rows.map((row) => [row.runId, row])).values()];
}

export function summarizeUsage(name: string, rows: Usage[]): DefinitionUsage {
  function totals(entries: Usage[]): UsageTotals {
    return entries.reduce<UsageTotals>(
      (sum, row) => ({
        runs: sum.runs,
        tokens: sum.tokens + row.tokens,
        events: sum.events + row.events,
        errors: sum.errors + row.errors,
        reviewRejections: sum.reviewRejections + row.reviewRejections,
      }),
      { runs: uniqueRuns(entries).length, tokens: 0, events: 0, errors: 0, reviewRejections: 0 },
    );
  }
  const versions = [...new Set(rows.map((row) => row.version))].sort((a, b) => b - a);
  return {
    name,
    totals: totals(rows),
    versions: versions.map((version) => ({
      version,
      totals: totals(rows.filter((row) => row.version === version)),
    })),
  };
}

export const count = (value: number, noun: string) => `${value.toLocaleString()} ${noun}${value === 1 ? '' : 's'}`;
export const formatRate = (value: number) => value.toLocaleString(undefined, { style: 'percent', maximumFractionDigits: 1 });
export const formatAverage = (value: number) => value.toLocaleString(undefined, { maximumFractionDigits: 1 });
export const formatPerRun = (metric: UsageMetric, totals: UsageTotals) =>
  `${metric === 'tokens' ? Math.round(totals.tokens / totals.runs).toLocaleString() : formatAverage(totals[metric] / totals.runs)} per run`;

export interface IssueAssociation {
  tag: string;
  included: { runs: number; affected: number; rate: number };
  excluded: { runs: number; affected: number; rate: number };
}

export function issueAssociations(allRuns: Usage[], includedIds: Set<string>, tag?: string): IssueAssociation[] {
  const withDefinition = allRuns.filter((run) => includedIds.has(run.runId));
  const withoutDefinition = allRuns.filter((run) => !includedIds.has(run.runId));
  if (!withDefinition.length || !withoutDefinition.length) return [];

  const tags = tag ? [tag] : [...new Set(allRuns.flatMap((run) => run.issues.flatMap((issue) => issue.tags)))];
  function cohort(runs: Usage[], issueTag: string) {
    const affected = runs.filter((run) => run.issues.some((issue) => issue.tags.includes(issueTag))).length;
    return { runs: runs.length, affected, rate: affected / runs.length };
  }
  return tags.map((issueTag) => ({
    tag: issueTag,
    included: cohort(withDefinition, issueTag),
    excluded: cohort(withoutDefinition, issueTag),
  }));
}

export function rateDifference({ included, excluded }: IssueAssociation): number {
  return Math.abs(included.rate - excluded.rate);
}

export function strongestAssociation(associations: IssueAssociation[]): IssueAssociation | undefined {
  return associations.filter((entry) => rateDifference(entry) > 0).sort((a, b) => rateDifference(b) - rateDifference(a))[0];
}
