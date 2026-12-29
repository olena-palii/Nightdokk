import type { Manager } from '@/domain/managers';
import { RecordLink } from '@/features/linked-text/LinkedText';
import { ProjectLabel } from '@/features/projects/ProjectLabel';
import { useBoardsStore } from '@/store/boards';
import { Button, Panel, Portrait, SPLIT_ROOM, useMediaQuery } from '@/ui';
import { ManagerOverview } from './ManagerOverview';

export function ManagerDetails({ manager, onClose }: { manager: Manager; onClose: () => void }) {
  const { boards } = useBoardsStore();
  const board = boards.find((item) => item.id === manager.boardId);
  const Title = useMediaQuery(SPLIT_ROOM) ? 'h2' : 'h1';
  return (
    <Panel as="section" aria-label={manager.name} className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
      <header className="space-y-0.5 px-5 pt-4 pb-2">
        <div className="flex items-start justify-between gap-3">
          <div className="flex min-w-0 items-center gap-2.5">
            <Portrait emoji={manager.emoji} />
            <Title className="text-style-title">{manager.name}</Title>
          </div>
          <Button variant="ghost" size="sm" className="no-split:hidden" onClick={onClose} aria-label="Close manager details">
            Close
          </Button>
        </div>
        <p className="run-meta">
          {manager.projectId ? <ProjectLabel projectId={manager.projectId} /> : <span>All projects</span>}
          {board ? (
            <RecordLink to={{ page: 'boards', boardId: board.id }}>
              Board {board.key} {board.name}
            </RecordLink>
          ) : null}
        </p>
      </header>
      <div className="relative min-h-0 flex-1 overflow-y-auto border-t border-divider px-5 py-5">
        <ManagerOverview manager={manager} />
      </div>
    </Panel>
  );
}
