import type { Priority } from '@/domain/priority';
import type { Board, BoardColumn, BoardTask, Story } from '@/domain/types';
import { createSlice } from './createSlice';

export interface BoardsStore {
  boards: Board[];
  stories: Story[];
  tasks: BoardTask[];
  addBoard: (projectId: string, name: string) => string;
  archiveBoard: (boardId: string) => void;
  unarchiveBoard: (boardId: string) => void;
  addStory: (boardId: string, title: string) => string;
  moveTask: (taskId: string, column: BoardColumn) => void;
  addTask: (storyId: string, title: string) => void;
  renameTask: (taskId: string, title: string) => void;
  setTaskPriority: (taskId: string, priority: Priority | null) => void;
  addTaskDependency: (taskId: string, dependencyKey: string) => string | null;
  removeTaskDependency: (taskId: string, dependencyId: string) => void;
  setRunTask: (runId: string, taskId: string | null) => void;
  delegateTask: (taskId: string) => void;
  startPlanning: (taskId: string) => void;
  answerPlanQuestion: (taskId: string, answer: string) => void;
  requestPlanChange: (taskId: string) => void;
  startAgent: (taskId: string) => void;
}

export const [useBoardsStore, provideBoards] = createSlice<BoardsStore>('boards');
