import type { Design } from '@/domain/designs';
import { DesignStatusBadge } from '@/features/design-parts/DesignStatusBadge';
import { ItemKey } from '@/features/item-keys/ItemKey';
import { ProjectLabel } from '@/features/projects/ProjectLabel';
import { TagList } from '@/ui';

export function DesignFacts({ design }: { design: Design }) {
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-style-caption">
      <ItemKey value={design.id} />
      <DesignStatusBadge status={design.status} />
      <ProjectLabel projectId={design.projectId} />
      <span>{design.manager ? `Manager: ${design.manager}` : 'No manager'}</span>
      <TagList tags={design.tags} />
    </div>
  );
}
