import type { Priority } from '@/domain/priority';
import type { Board, BoardColumn, BoardTask, Story, TaskAssignee, TaskCommentKind, TicketType } from '@/domain/types';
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
  setTaskPriority: (taskId: string, priority: Priority | null) => void;
  addTaskDependency: (taskId: string, dependencyKey: string) => string | null;
  removeTaskDependency: (taskId: string, dependencyId: string) => void;
  renameTicket: (id: string, title: string) => void;
  describeTicket: (id: string, description: string) => void;
  setTicketFiles: (id: string, files: readonly File[]) => void;
  addTicketComment: (id: string, kind: TaskCommentKind, text: string) => void;
  setCommentChecked: (id: string, commentId: string, checked: boolean) => void;
  removeTicketComment: (id: string, commentId: string) => void;
  relateTicket: (id: string, otherKey: string) => string | null;
  unrelateTicket: (id: string, otherId: string) => void;
  setTicketType: (id: string, type: TicketType) => void;
  putInStory: (taskKey: string, storyKey: string) => string | null;
  takeOutOfStory: (taskId: string) => void;
  setRunTask: (runId: string, taskId: string | null) => void;
  assignTask: (taskId: string, assignee: TaskAssignee) => void;
  startPlanning: (taskId: string) => string;
}

export const [useBoardsStore, provideBoards] = createSlice<BoardsStore>('boards');
