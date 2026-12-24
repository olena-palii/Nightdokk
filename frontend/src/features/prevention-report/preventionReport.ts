import type { ExperimentRecord, IssueRecord, Run } from '@/domain/types';
import type { PreventionReportSubject } from './PreventionReportView';
import { sinceText } from '@/features/experiment-verdict/experimentVerdict';
import { experimentRecurrences } from '@/features/week-bars/WeekBars';

export interface TagRow {
  tag: string;
  count: number;
}

export function countTags(issues: readonly IssueRecord[]): TagRow[] {
  const counts = new Map<string, number>();
  for (const issue of issues) {
    for (const tag of issue.tags) {
      counts.set(tag, (counts.get(tag) ?? 0) + 1);
    }
  }
  return Array.from(counts.entries())
    .map(([tag, count]) => ({ tag, count }))
    .sort((a, b) => b.count - a.count || a.tag.localeCompare(b.tag));
}

export interface PreventionSources {
  visibleIssues: readonly IssueRecord[];
  runs: readonly Run[];
  experiments: readonly ExperimentRecord[];
  isProjectVisible: (projectId: string) => boolean;
}

function appliedExperiments(tag: string, { experiments, isProjectVisible }: PreventionSources) {
  return experiments
    .filter(
      (exp) =>
        exp.status !== 'scheduled' &&
        exp.issueTags.includes(tag) &&
        (exp.projectIds.length === 0 || exp.projectIds.some((id) => isProjectVisible(id))),
    )
    .sort((a, b) => b.startAt.localeCompare(a.startAt));
}

export function preventionReport(tag: string, sources: PreventionSources): PreventionReportSubject {
  const tagIssues = sources.visibleIssues.filter((issue) => issue.tags.includes(tag));
  const tagRuns = sources.runs.filter((run) => sources.isProjectVisible(run.projectId) && run.tags.includes(tag));
  const tagExperiments = appliedExperiments(tag, sources);
  const newestExperiment = tagExperiments[0];
  const totalRecurrences = newestExperiment ? experimentRecurrences(newestExperiment, tagIssues).length : 0;

  return {
    tag,
    recurrenceCount: totalRecurrences,
    since: newestExperiment ? sinceText(newestExperiment, totalRecurrences) : { text: 'No measure yet', alert: false },
    experiments: tagExperiments,
    issues: tagIssues,
    runs: tagRuns,
  };
}
