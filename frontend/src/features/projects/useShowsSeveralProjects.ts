import { useProjectsStore } from '@/store/projects';

export function useShowsSeveralProjects(): boolean {
  const { projects, isProjectVisible } = useProjectsStore();
  return projects.filter(({ id }) => isProjectVisible(id)).length > 1;
}
