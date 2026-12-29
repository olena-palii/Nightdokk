import type { Manager } from '@/domain/managers';
import { useManagersStore } from '@/store/managers';
import { useProjectsStore } from '@/store/projects';

export function useShownManagers(): Manager[] {
  const { managers } = useManagersStore();
  const { projects, isProjectVisible } = useProjectsStore();
  const everyProject = projects.every(({ id }) => isProjectVisible(id));
  return managers.filter(({ projectId }) => (projectId === null ? everyProject : isProjectVisible(projectId)));
}
