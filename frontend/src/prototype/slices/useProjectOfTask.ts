import { useCallback } from 'react';
import { taskProjectId } from '@/domain/tasks';
import type { Board, BoardTask, Story } from '@/domain/types';

export function useProjectOfTask(stories: readonly Story[], boards: readonly Board[]) {
  return useCallback((task: BoardTask) => taskProjectId(task, stories, boards), [boards, stories]);
}
