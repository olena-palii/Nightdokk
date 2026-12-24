import { ColorDot } from '@/ui';
import { projectColor } from '@/styles/theme';

import { useProjectsStore } from '@/store/projects';

export function ProjectLabel({ projectId }: { projectId: string }) {
  const project = useProjectsStore().projects.find(({ id }) => id === projectId);
  return (
    <span className="inline-flex items-center gap-1.5 whitespace-nowrap text-style-caption">
      <ColorDot color={projectColor(project?.paletteId)} />
      <span>{project?.name ?? projectId}</span>
    </span>
  );
}
