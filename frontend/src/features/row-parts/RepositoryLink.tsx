import { useProjectsStore } from '@/store/projects';
import { cx, focusRing } from '@/ui';

export function RepositoryLink({ projectId }: { projectId: string }) {
  const project = useProjectsStore().projects.find(({ id }) => id === projectId);
  return (
    <a
      href={`https://github.com/nightdokk-demo/${projectId}`}
      target="_blank"
      rel="noreferrer"
      className={cx('block truncate text-style-caption text-accent-text! hover:underline', focusRing)}
      onClick={(event) => event.stopPropagation()}>
      {project?.name ?? projectId}
    </a>
  );
}

export function useShowsSeveralProjects(): boolean {
  const { projects, isProjectVisible } = useProjectsStore();
  return projects.filter(({ id }) => isProjectVisible(id)).length > 1;
}
