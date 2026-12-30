import { ArrowUpRight, Link2, X } from 'lucide-react';
import { useState } from 'react';
import { formatRoute } from '@/domain/route';

import { boardColumn } from '@/domain/tasks';
import type { Run } from '@/domain/types';
import { Dialog, Input, cx, focusRing } from '@/ui';
import { useBoardLists } from '@/features/board-lists/useBoardLists';
import { useBoardsStore } from '@/store/boards';
import { useRunsStore } from '@/store/runs';

function TaskPicker({ run, onClose }: { run: Run; onClose: () => void }) {
  const { stories, tasks, setRunTask } = useBoardsStore();
  const { runs } = useRunsStore();
  const { displayedBoards } = useBoardLists();
  const [query, setQuery] = useState('');
  function link(taskId: string) {
    setRunTask(run.id, taskId);
    onClose();
  }

  const term = query.trim().toLowerCase();
  const tasksById = new Map(tasks.map((task) => [task.id, task]));
  const runsById = new Map(runs.map((item) => [item.id, item]));
  const options = tasks.flatMap((task) => {
    if (task.work.kind === 'agent' || boardColumn(task, tasksById, runsById) === 'backlog') return [];
    const story = stories.find((item) => item.id === task.parentId);
    const board = displayedBoards.find((item) => item.id === task.boardId);
    if (board?.projectId !== run.projectId) return [];
    const fields = [task.id, task.title, story?.title ?? '', board.name];
    if (!fields.some((field) => field.toLowerCase().includes(term))) return [];
    return [{ task, board, story }];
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
      <p className="my-2 text-style-caption text-text-muted">Showing tasks in this project that have no agent and wait for nothing.</p>
      {options.length ? (
        <ul className="max-h-[calc(var(--visible-height,100vh)*0.45)] divide-y divide-divider overflow-y-auto">
          {options.map(({ task, board, story }) => (
            <li key={task.id}>
              <button
                type="button"
                className="block w-full cursor-pointer rounded-control px-2 py-2 text-left hover:bg-hover focus-visible:bg-surface-subtle"
                onClick={() => link(task.id)}>
                <span className="block text-style-label text-heading wrap-anywhere">{task.title}</span>
                <span className="text-style-caption text-text-muted">
                  {task.id} · {[board.name, ...(story ? [story.title] : [])].join(' / ')}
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
  const { tasks, setRunTask } = useBoardsStore();
  const { displayedBoards, archivedBoards } = useBoardLists();
  const [picking, setPicking] = useState(false);
  const task = tasks.find(({ work }) => work.kind === 'agent' && work.runId === run.id);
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
