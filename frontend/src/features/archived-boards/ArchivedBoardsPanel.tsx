import { useState } from 'react';
import type { Board } from '@/domain/types';
import { ProjectLabel } from '@/features/projects/ProjectLabel';
import { Badge, Button, EmptyState, Input, Panel } from '@/ui';

export function ArchivedBoardsPanel({
  boards,
  storiesCountByBoard,
  onView,
  onRestore,
  onClose,
}: {
  boards: Board[];
  storiesCountByBoard: Map<string, number>;
  onView: (id: string) => void;
  onRestore: (id: string) => void;
  onClose: () => void;
}) {
  const [query, setQuery] = useState('');
  const normalized = query.trim().toLowerCase();
  const filtered = normalized ? boards.filter((board) => board.name.toLowerCase().includes(normalized)) : boards;

  return (
    <Panel padding="md" className="space-y-3" aria-label="Archived boards">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <h3 className="text-style-subheading">Archived Boards</h3>
          <Badge tone="quiet">{boards.length}</Badge>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Input
            aria-label="Filter archived boards"
            placeholder="Filter archived boards…"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            className="w-52"
          />
          <Button size="sm" variant="ghost" onClick={onClose}>
            Close
          </Button>
        </div>
      </div>

      {filtered.length === 0 ? (
        <EmptyState>{boards.length === 0 ? 'No archived boards.' : 'No archived boards match your filter.'}</EmptyState>
      ) : (
        <ul className="max-h-56 divide-y divide-divider overflow-y-auto border rounded-panel border-border">
          {filtered.map((board) => (
            <li key={board.id} className="flex flex-wrap items-center justify-between gap-3 px-3 py-2">
              <div className="flex min-w-0 items-center gap-2.5">
                <span className="text-style-label truncate">{board.name}</span>
                <ProjectLabel projectId={board.projectId} />
                <span className="text-style-caption">{storiesCountByBoard.get(board.id) ?? 0} stories</span>
              </div>
              <div className="flex items-center gap-1.5">
                <Button size="sm" variant="ghost" onClick={() => onView(board.id)}>
                  View
                </Button>
                <Button size="sm" variant="secondary" onClick={() => onRestore(board.id)}>
                  Restore
                </Button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </Panel>
  );
}
