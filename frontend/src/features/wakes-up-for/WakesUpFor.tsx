import { X } from 'lucide-react';
import type { ReactNode } from 'react';
import { followKey, type Follow } from '@/domain/follows';
import type { Manager } from '@/domain/managers';
import { agentsRoute } from '@/domain/route';
import { RecordLink } from '@/features/linked-text/RecordLink';
import { Part } from '@/features/page-part/Part';
import { useBoardsStore } from '@/store/boards';
import { useManagersStore } from '@/store/managers';
import { useProjectsStore } from '@/store/projects';
import { useRunsStore } from '@/store/runs';
import { Button } from '@/ui';

interface Row {
  key: string;
  name: string;
  content: ReactNode;
}

function useRows() {
  const { boards, tasks, stories } = useBoardsStore();
  const { runs } = useRunsStore();
  const { managers, leads } = useManagersStore();
  const { projects } = useProjectsStore();
  const boardRow = (boardId: string): Row | null => {
    const board = boards.find(({ id }) => id === boardId);
    if (!board) return null;
    const name = `Board ${board.key} ${board.name}`;
    return { key: boardId, name, content: <RecordLink to={{ page: 'boards', boardId }}>{name}</RecordLink> };
  };
  const addedRow = (follow: Follow): Row | null => {
    const key = followKey(follow);
    if (follow.kind === 'board') return boardRow(follow.boardId);
    if (follow.kind === 'time') return { key, name: key, content: key };
    if (follow.kind === 'manager') {
      const manager = [...managers, ...leads].find(({ id }) => id === follow.managerId);
      if (!manager) return null;
      return {
        key,
        name: manager.name,
        content: <RecordLink to={{ page: 'managers', managerId: manager.id, tab: 'overview' }}>{manager.name}</RecordLink>,
      };
    }
    if (follow.kind === 'run') {
      const run = runs.find(({ id }) => id === follow.runId);
      if (!run) return null;
      return {
        key,
        name: run.id,
        content: (
          <>
            <RecordLink to={{ page: 'run', runId: run.id, tab: null }}>{run.id}</RecordLink> {run.title}
          </>
        ),
      };
    }
    const ticket = [...tasks, ...stories].find((item) => item.key === follow.key);
    if (!ticket) return null;
    return {
      key,
      name: ticket.key,
      content: (
        <>
          <RecordLink to={{ page: 'task', taskId: ticket.id }}>{ticket.key}</RecordLink> {ticket.title}
        </>
      ),
    };
  };
  const fromStart = ({ lead, boardId, projectId }: Manager): Row[] => {
    if (!lead) {
      const own = boardId ? boardRow(boardId) : null;
      return own ? [own] : [];
    }
    const project = projects.find(({ id }) => id === projectId);
    return [
      {
        key: 'managers',
        name: 'managers',
        content: (
          <RecordLink to={{ page: 'managers', managerId: null, tab: 'overview' }}>Managers of {project?.name ?? projectId}</RecordLink>
        ),
      },
      {
        key: 'runs',
        name: 'runs',
        content: <RecordLink to={agentsRoute('orchestrators')}>Runs without a board manager</RecordLink>,
      },
    ];
  };
  return { fromStart, addedRow };
}

export function WakesUpFor({ manager }: { manager: Manager }) {
  const { stopFollowing } = useManagersStore();
  const { fromStart, addedRow } = useRows();
  const always = fromStart(manager);
  const added = (manager.follows ?? []).flatMap((follow) => addedRow(follow) ?? []);
  if (manager.archivedOn || always.length + added.length === 0) return null;
  return (
    <Part title="Wakes up for">
      <ul className="divide-y divide-divider">
        {always.map(({ key, content }) => (
          <li key={key} className="flex min-h-10 items-center justify-between gap-3 py-1.5 text-style-body">
            <span className="min-w-0">{content}</span>
            <span className="shrink-0 text-style-caption">always</span>
          </li>
        ))}
        {added.map(({ key, name, content }) => (
          <li key={key} className="flex min-h-10 items-center justify-between gap-3 py-1.5 text-style-body">
            <span className="min-w-0 [overflow-wrap:anywhere]">{content}</span>
            <Button
              variant="ghost"
              size="sm"
              className="shrink-0"
              aria-label={`Stop following ${name}`}
              title="Stop following"
              onClick={() => stopFollowing(manager.id, key, name)}>
              <X size={14} aria-hidden />
            </Button>
          </li>
        ))}
      </ul>
    </Part>
  );
}
