import { useProjectsStore } from './projects';
import { useRunsStore } from './runs';

export function useVisibleRuns() {
  const { runs, startRun } = useRunsStore();
  const { isProjectVisible } = useProjectsStore();
  return { visibleRuns: runs.filter((run) => isProjectVisible(run.projectId)), startRun };
}
