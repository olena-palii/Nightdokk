import { runTab } from '@/domain/attention';
import { useProjectsStore } from './projects';
import { useRunsStore } from './runs';

export function useAttention() {
  const { isProjectVisible } = useProjectsStore();
  const { runs } = useRunsStore();
  const visibleRuns = runs.filter((run) => isProjectVisible(run.projectId));
  const requests = visibleRuns.filter((run) => runTab(run) === 'requests');
  const ready = visibleRuns.filter((run) => runTab(run) === 'ready');
  return {
    requests,
    ready,
    waiting: requests.length + ready.length,
  };
}
