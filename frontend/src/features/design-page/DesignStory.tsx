import type { ReactNode } from 'react';
import { storyOfDesign } from '@/domain/designStories';
import type { Design } from '@/domain/designs';
import { ManagerLink } from '@/features/design-parts/ManagerLink';
import { useDesignManager } from '@/features/design-parts/useDesignManager';
import { RecordLink } from '@/features/linked-text/RecordLink';
import { useBoardsStore } from '@/store/boards';

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <span className="wrap-anywhere">
      {label}: {children}
    </span>
  );
}

export function DesignStory({ design, hidden }: { design: Design; hidden: boolean }) {
  const { boards, tickets } = useBoardsStore();
  const manager = useDesignManager()(design);
  const story = storyOfDesign(design, tickets);
  const board = boards.find(({ id }) => id === story?.boardId);
  if (hidden) return null;
  return (
    <div role="group" aria-label="Story of the design" className="flex flex-wrap items-center gap-x-4 gap-y-1 text-style-caption">
      {story ? (
        <Fact label="Story">
          <RecordLink to={{ page: 'task', taskId: story.id }}>
            {story.key} {story.title}
          </RecordLink>
        </Fact>
      ) : (
        <span>No story yet</span>
      )}
      {board ? (
        <Fact label="Board">
          <RecordLink to={{ page: 'boards', boardId: board.id }}>
            {board.key} {board.name}
          </RecordLink>
        </Fact>
      ) : null}
      {board ? <Fact label="Manager">{manager ? <ManagerLink name={manager.name} /> : 'none'}</Fact> : null}
    </div>
  );
}
