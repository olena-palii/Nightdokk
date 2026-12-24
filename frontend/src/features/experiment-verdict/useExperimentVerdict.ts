import type { ExperimentRecord, IssueRecord, Run } from '@/domain/types';
import { computeExperimentImpact, type ExperimentImpact } from '@/features/experiment-impact/experimentImpact';
import { experimentRecurrences } from '@/features/week-bars/WeekBars';
import { useInsightsStore } from '@/store/insights';
import { useIssuesStore } from '@/store/issues';
import { useRunsStore } from '@/store/runs';
import { runMatchesExperiment } from './experimentMatch';
import { experimentVerdict, type ExperimentVerdict } from './experimentVerdict';

function inProjects(exp: ExperimentRecord, projectId: string): boolean {
  return exp.projectIds.length === 0 || exp.projectIds.includes(projectId);
}

export interface JudgedExperiment {
  exp: ExperimentRecord;
  impact: ExperimentImpact;
  verdict: ExperimentVerdict;
}

export function useExperimentJudge(): (
  exp: ExperimentRecord,
  scope?: { runs?: readonly Run[]; issues?: readonly IssueRecord[]; cameBack?: number },
) => JudgedExperiment {
  const { issues } = useIssuesStore();
  const { runs } = useRunsStore();
  const { history, agentTelemetry, skillInvocations } = useInsightsStore();
  return (exp, scope) => {
    const expIssues =
      scope?.issues ?? issues.filter((issue) => inProjects(exp, issue.projectId) && issue.tags.some((tag) => exp.issueTags.includes(tag)));
    const expRuns = scope?.runs ?? runs.filter((run) => inProjects(exp, run.projectId) && runMatchesExperiment(run, exp));
    const impact = computeExperimentImpact({ exp, runs: expRuns, issues: expIssues, history, agentTelemetry, skillInvocations });
    const cameBack = scope?.cameBack ?? experimentRecurrences(exp, expIssues).length;
    return { exp, impact, verdict: experimentVerdict(exp, impact, cameBack) };
  };
}
