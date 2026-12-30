import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { blockedTaskCount } from '@/domain/dependencies';
import type { BoardTask } from '@/domain/types';
import { BottleneckBadge } from './BottleneckBadge';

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

describe('task-bottlenecks', () => {
  it('counts direct and transitive blocked tasks', () => {
    const tasks = [makeTask('1'), makeTask('2', ['1']), makeTask('3', ['2']), makeTask('4', ['1'])];
    expect(blockedTaskCount('1', tasks, () => false)).toBe(3);
    expect(blockedTaskCount('2', tasks, () => false)).toBe(1);
    expect(blockedTaskCount('3', tasks, () => false)).toBe(0);
  });

  it('renders badge only when blocking downstream tasks', () => {
    const { rerender } = render(<BottleneckBadge count={0} />);
    expect(screen.queryByText(/Blocks/)).toBeNull();
    rerender(<BottleneckBadge count={2} />);
    expect(screen.getByText('Blocks 2 tasks')).toBeVisible();
  });
});
