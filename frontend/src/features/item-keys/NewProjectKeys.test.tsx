import { act, fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CLONE_DELAY_MS } from '@/mocks/cloneRemote';
import { PrototypeStoreProvider } from '@/prototype/store';
import { useBoardsStore } from '@/store/boards';
import { useProjectsStore } from '@/store/projects';

function Harness() {
  const { boards, stories, tasks, addBoard, addStory, addTask } = useBoardsStore();
  const { cloneProject } = useProjectsStore();
  const [boardId, setBoardId] = useState<string | null>(null);
  const [parentId, setStoryId] = useState<string | null>(null);
  const keys = [
    ...boards.filter((board) => board.id === boardId),
    ...stories.filter((story) => story.id === parentId),
    ...tasks.filter((task) => task.parentId === parentId),
  ].map((item) => item.key);
  return (
    <>
      <button
        type="button"
        onClick={() => cloneProject({ remote: 'git@github.com:you/my-api.git', folder: 'my-api', key: 'MA', paletteId: null })}>
        Clone
      </button>
      <button type="button" onClick={() => setBoardId(addBoard('my-api', 'Launch'))}>
        Board
      </button>
      <button
        type="button"
        onClick={() => {
          if (boardId) setStoryId(addStory(boardId, 'Sign-in'));
        }}>
        Story
      </button>
      <button
        type="button"
        onClick={() => {
          if (parentId) addTask(parentId, 'Add login form');
        }}>
        Task
      </button>
      <output aria-label="Keys">{keys.join(' ')}</output>
    </>
  );
}

describe('keys of a new project', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('start at 1 with the prefix chosen when the project was cloned', () => {
    render(
      <PrototypeStoreProvider>
        <Harness />
      </PrototypeStoreProvider>,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Clone' }));
    act(() => {
      vi.advanceTimersByTime(CLONE_DELAY_MS);
    });
    for (const name of ['Board', 'Story', 'Task', 'Task']) fireEvent.click(screen.getByRole('button', { name }));
    expect(screen.getByRole('status', { name: 'Keys' })).toHaveTextContent('MA-1 MA-2 MA-3 MA-4');
  });
});
