import { ArrowUpRight, Link2, X } from 'lucide-react';
import { useState } from 'react';
import { parentsOf } from '@/domain/tickets';
import { runIdsOf } from '@/domain/tasks';
import { formatRoute } from '@/domain/route';

import type { Run } from '@/domain/types';
import { Dialog, Input, cx, focusRing } from '@/ui';
import { useBoardLists } from '@/features/board-lists/useBoardLists';
import { useBoardName } from '@/features/board-lists/useBoardName';
import { useBoardsStore } from '@/store/boards';
import { useTicketBook } from '@/features/ticket-book/useTicketBook';

function TaskPicker({ run, onClose }: { run: Run; onClose: () => void }) {
  const { tickets, setRunTask } = useBoardsStore();
  const { columnOf, canTakeRun } = useTicketBook();
  const { displayedBoards } = useBoardLists();
  const nameOf = useBoardName();
  const [query, setQuery] = useState('');
  function link(taskId: string) {
    setRunTask(run.id, taskId);
    onClose();
  }

  const term = query.trim().toLowerCase();
  const ticketsById = new Map(tickets.map((ticket) => [ticket.id, ticket]));
  const options = tickets.flatMap((task) => {
    if (!canTakeRun(task) || columnOf(task) === 'backlog') return [];
    const above = parentsOf(task, ticketsById);
    const board = displayedBoards.find((item) => item.id === task.boardId);
    if (board?.projectId !== run.projectId) return [];
    const fields = [task.id, task.title, ...above.map(({ title }) => title), board.name];
    if (!fields.some((field) => field.toLowerCase().includes(term))) return [];
    return [{ task, board, parent: above[0] }];
  });

  return (
    <Dialog open title="Link board task to agent" onClose={onClose}>
      <Input
        autoFocus
        type="search"
        className="w-full"
        aria-label="Search board tasks"
        placeholder="Search by task, ID, story, or board…"
        value={query}
        onChange={(event) => setQuery(event.target.value)}
        onKeyDown={(event) => {
          const [only] = options;
          if (event.key === 'Enter' && options.length === 1 && only) {
            link(only.task.id);
          }
        }}
      />
      <p className="my-2 text-style-caption text-text-muted">Showing open tasks in this project that have no agent and wait for nothing.</p>
      {options.length ? (
        <ul className="max-h-[calc(var(--visible-height,100vh)*0.45)] divide-y divide-divider overflow-y-auto">
          {options.map(({ task, board, parent }) => (
            <li key={task.id}>
              <button
                type="button"
                className="block w-full cursor-pointer rounded-control px-2 py-2 text-left hover:bg-hover focus-visible:bg-surface-subtle"
                onClick={() => link(task.id)}>
                <span className="block text-style-label text-heading wrap-anywhere">{task.title}</span>
                <span className="text-style-caption text-text-muted">
                  {task.id} · {[nameOf(board), ...(parent ? [parent.title] : [])].join(' / ')}
                </span>
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p role="status" className="py-4 text-center text-style-body text-text-muted">
          {term ? 'No matching tasks.' : 'No available tasks in this project.'}
        </p>
      )}
    </Dialog>
  );
}

export function BoardTaskField({ run }: { run: Run }) {
  const { tickets, setRunTask } = useBoardsStore();
  const { displayedBoards, archivedBoards } = useBoardLists();
  const [picking, setPicking] = useState(false);
  const task = tickets.find((item) => runIdsOf(item).includes(run.id));
  if (!task) {
    return (
      <>
        <button
          type="button"
          aria-haspopup="dialog"
          title="Link board task"
          className={cx('inline-flex cursor-pointer items-center gap-1.5 text-text-muted hover:text-heading', focusRing)}
          onClick={() => setPicking(true)}>
          <Link2 size={14} aria-hidden />
          No task
        </button>
        {picking && <TaskPicker run={run} onClose={() => setPicking(false)} />}
      </>
    );
  }

  const board = [...displayedBoards, ...archivedBoards].find(({ id }) => id === task.boardId);
  return (
    <div className="flex items-center gap-1">
      {board ? (
        <a
          href={formatRoute({ page: 'boards', boardId: board.id, taskId: task.id })}
          className="inline-flex items-center gap-1 text-accent-text underline-offset-2 hover:underline">
          {task.title}
          <ArrowUpRight size={14} className="shrink-0" aria-hidden />
        </a>
      ) : (
        <span className="text-text-muted">{task.title}</span>
      )}
      <button
        type="button"
        title="Unlink board task"
        aria-label="Unlink board task"
        className={cx(
          'grid size-6 shrink-0 rounded-control cursor-pointer place-items-center text-text-muted hover:bg-hover hover:text-heading',
          focusRing,
        )}
        onClick={() => setRunTask(run.id, null)}>
        <X size={14} aria-hidden />
      </button>
    </div>
  );
}
