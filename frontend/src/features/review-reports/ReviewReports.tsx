import { workingRuns } from '@/domain/runCounts';
import { useProjectsStore } from '@/store/projects';
import { useRunsStore } from '@/store/runs';
import { ChangeSizeChart } from './ChangeSizeChart';
import { IssueHeatTable } from './IssueHeatTable';
import { ProfileIssues } from './ProfileIssues';

export function ReviewReports() {
  const { runs } = useRunsStore();
  const { isProjectVisible } = useProjectsStore();
  const visible = workingRuns(runs.filter((run) => isProjectVisible(run.projectId)));
  return (
    <div className="grid min-w-0 grid-cols-1 gap-4">
      <ProfileIssues runs={visible} />
      <IssueHeatTable runs={visible} />
      <ChangeSizeChart runs={visible} />
    </div>
  );
}
