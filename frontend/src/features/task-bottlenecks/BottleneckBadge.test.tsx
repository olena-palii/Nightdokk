import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { blockedTaskCount } from '@/domain/dependencies';
import type { BoardTask } from '@/domain/types';
import { PrototypeStoreProvider } from '@/prototype/store';
import { useBoardsStore } from '@/store/boards';
import { BottleneckBadge, RunBottleneckBadge } from './BottleneckBadge';

function makeTask(id: string, waitsFor: string[] = []): BoardTask {
  return {
    id,
    key: `AI-${id}`,
    boardId: 'brd-1',
    parentId: 'st-1',
    title: `Task ${id}`,
    work: { kind: 'human', column: 'backlog' },
    priority: null,
    waitsFor,
  };
}

function CancelledRun() {
  const { addTaskDependency, closeAsWontDo } = useBoardsStore();
  return (
    <>
      <button onClick={() => addTaskDependency('tsk-29', 'GC-16')}>Wait</button>
      <button onClick={() => closeAsWontDo('tsk-120')}>Won't do</button>
      <RunBottleneckBadge runId="run-120" />
    </>
  );
}

describe('task-bottlenecks', () => {
  it('still says on the run what a ticket that you will not do blocks', () => {
    render(<CancelledRun />, { wrapper: PrototypeStoreProvider });
    expect(screen.queryByText(/^Blocks/)).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Wait' }));
    const blocked = screen.getByText(/^Blocks/).textContent;
    fireEvent.click(screen.getByRole('button', { name: "Won't do" }));
    expect(screen.getByText(/^Blocks/)).toHaveTextContent(blocked);
  });

  it('counts direct and transitive blocked tasks', () => {
    const tasks = [makeTask('1'), makeTask('2', ['1']), makeTask('3', ['2']), makeTask('4', ['1'])];
    expect(blockedTaskCount('1', tasks, () => false)).toBe(3);
    expect(blockedTaskCount('2', tasks, () => false)).toBe(1);
    expect(blockedTaskCount('3', tasks, () => false)).toBe(0);
  });

  it('counts the tickets held through a story, and not a story with parts', () => {
    const story = (id: string, waitsFor: string[] = []): BoardTask => ({ ...makeTask(id, waitsFor), parentId: null, type: 'story' });
    const tickets = [
      story('st-1'),
      makeTask('1'),
      story('st-2', ['st-1']),
      ...['2', '3'].map((id) => ({ ...makeTask(id), parentId: 'st-2' })),
    ];
    expect(blockedTaskCount('1', tickets, () => false)).toBe(2);
    expect(blockedTaskCount('st-1', tickets, () => false)).toBe(2);
    expect(blockedTaskCount('1', tickets, ({ id }) => id === '2')).toBe(1);
    expect(blockedTaskCount('2', tickets, () => false)).toBe(0);
    expect(blockedTaskCount('1', tickets, ({ id }) => id === '2' || id === '3')).toBe(0);
    expect(blockedTaskCount('1', [...tickets, story('st-3', ['1'])], () => false)).toBe(3);
  });

  it('renders badge only when blocking downstream tasks', () => {
    const { rerender } = render(<BottleneckBadge count={0} />);
    expect(screen.queryByText(/Blocks/)).toBeNull();
    rerender(<BottleneckBadge count={2} />);
    expect(screen.getByText('Blocks 2 tasks')).toBeVisible();
  });
});
