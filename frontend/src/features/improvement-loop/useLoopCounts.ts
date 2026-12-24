import { useExperimentJudge } from '@/features/experiment-verdict/useExperimentVerdict';
import { countTags, preventionReport } from '@/features/prevention-report/preventionReport';
import { useExperimentsStore } from '@/store/experiments';
import { useIssuesStore } from '@/store/issues';
import { useProjectsStore } from '@/store/projects';
import { useRunsStore } from '@/store/runs';

export interface LoopCounts {
  issues: number;
  openIssues: number;
  tags: number;
  cameBack: number;
  uncovered: number;
  measuring: number;
  helped: number;
  worse: number;
}

export function useLoopCounts(): LoopCounts {
  const { issues } = useIssuesStore();
  const { runs } = useRunsStore();
  const { experiments } = useExperimentsStore();
  const { isProjectVisible } = useProjectsStore();
  const judge = useExperimentJudge();

  const visibleIssues = issues.filter((issue) => isProjectVisible(issue.projectId));
  const sources = { visibleIssues, runs, experiments, isProjectVisible };
  const reports = countTags(visibleIssues).map((row) => preventionReport(row.tag, sources));
  const verdicts = experiments
    .filter((exp) => exp.projectIds.length === 0 || exp.projectIds.some((id) => isProjectVisible(id)))
    .map((exp) => ({ status: exp.status, kind: judge(exp).verdict.kind }));

  return {
    issues: visibleIssues.length,
    openIssues: visibleIssues.filter((issue) => issue.state === 'open').length,
    tags: reports.length,
    cameBack: reports.filter((report) => report.recurrenceCount > 0).length,
    uncovered: reports.filter((report) => report.experiments.length === 0).length,
    measuring: verdicts.filter((item) => item.status === 'active').length,
    helped: verdicts.filter((item) => item.kind === 'helped').length,
    worse: verdicts.filter((item) => item.kind === 'worse' || item.kind === 'mixed').length,
  };
}
