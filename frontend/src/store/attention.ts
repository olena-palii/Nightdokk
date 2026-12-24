import { runTab } from '@/domain/attention';
import { useInboxStore } from './inbox';
import { useProjectsStore } from './projects';
import { useRunsStore } from './runs';

export function useAttention() {
  const { isProjectVisible } = useProjectsStore();
  const { runs } = useRunsStore();
  const { inbox } = useInboxStore();
  const visibleRuns = runs.filter((run) => isProjectVisible(run.projectId));
  const requests = visibleRuns.filter((run) => runTab(run) === 'requests');
  const ready = visibleRuns.filter((run) => runTab(run) === 'ready');
  return {
    requests,
    ready,
    waiting: requests.length + ready.length,
    inbox: inbox.filter((item) => isProjectVisible(item.projectId)),
  };
}
