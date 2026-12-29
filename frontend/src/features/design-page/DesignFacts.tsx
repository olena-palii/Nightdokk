import type { ReactNode } from 'react';
import { mentionedIn, type Design } from '@/domain/designs';
import { DesignLink } from '@/features/design-parts/DesignLinks';
import { DesignStatusBadge } from '@/features/design-parts/DesignStatusBadge';
import { ManagerLink } from '@/features/design-parts/ManagerLink';
import { ItemKey } from '@/features/item-keys/ItemKey';
import { ProjectLabel } from '@/features/projects/ProjectLabel';
import { useDesignsStore } from '@/store/designs';
import { TagList } from '@/ui';

function Relation({ label, designs }: { label: string; designs: readonly Design[] }): ReactNode {
  if (designs.length === 0) return null;
  return (
    <span className="inline-flex flex-wrap items-center gap-x-1.5">
      {label}
      {designs.map((design) => (
        <DesignLink key={design.id} design={design} />
      ))}
    </span>
  );
}

export function DesignFacts({ design }: { design: Design }) {
  const { designs } = useDesignsStore();
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-style-caption">
      <ItemKey value={design.id} />
      <DesignStatusBadge status={design.status} />
      <ProjectLabel projectId={design.projectId} />
      {design.manager ? (
        <span>
          Manager: <ManagerLink name={design.manager} />
        </span>
      ) : (
        <span>No manager</span>
      )}
      <Relation label="Mentioned in" designs={mentionedIn(designs, design.id)} />
      <TagList tags={design.tags} />
    </div>
  );
}
