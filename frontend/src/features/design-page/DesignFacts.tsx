import type { ReactNode } from 'react';
import type { Design } from '@/domain/designs';
import { DesignStateBadge } from '@/features/design-parts/DesignStateBadge';
import { useDesignState } from '@/features/design-parts/useDesignState';
import { ItemKey } from '@/features/item-keys/ItemKey';
import { ProjectLabel } from '@/features/projects/ProjectLabel';
import { useBoardsStore } from '@/store/boards';
import { TagList } from '@/ui';

interface DesignFactsProps {
  design: Design;
  onStoryPage: boolean;
  actions: ReactNode;
}

export function DesignFacts({ design, onStoryPage, actions }: DesignFactsProps) {
  const state = useDesignState()(design);
  const { tickets } = useBoardsStore();
  const ownTitle = onStoryPage && tickets.find(({ id }) => id === design.storyId)?.title !== design.title;
  return (
    <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
      <div className="flex min-w-0 flex-wrap items-center gap-x-4 gap-y-2 text-style-caption">
        <ItemKey value={design.id} />
        {ownTitle ? <span className="text-style-subheading wrap-anywhere">{design.title}</span> : null}
        <DesignStateBadge state={state} />
        <ProjectLabel projectId={design.projectId} />
        <TagList tags={design.tags} />
      </div>
      {actions}
    </div>
  );
}
