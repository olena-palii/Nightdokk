import type { Priority } from '@/domain/priority';
import type { Board, BoardColumn, BoardTask, Story, TaskAssignee, TaskCommentKind, TicketType } from '@/domain/types';
import { createSlice } from './createSlice';

export type ParentRun = 'move' | 'cancel';

export interface BoardsStore {
  boards: Board[];
  tickets: BoardTask[];
  stories: Story[];
  tasks: BoardTask[];
  addBoard: (projectId: string, name: string) => string;
  archiveBoard: (boardId: string) => void;
  unarchiveBoard: (boardId: string) => void;
  addStory: (boardId: string, title: string, firstTask?: string) => string;
  addIdeaStory: (projectId: string, title: string) => string;
  moveTask: (taskId: string, column: BoardColumn) => void;
  closeAsWontDo: (id: string) => void;
  allowRun: (id: string) => void;
  addTask: (parentId: string, title: string, parentRun?: ParentRun) => string | null;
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
  putInside: (key: string, parentKey: string, parentRun?: ParentRun) => string | null;
  takeOut: (id: string) => void;
  setRunTask: (runId: string, taskId: string | null) => void;
  assignTask: (taskId: string, assignee: TaskAssignee) => void;
}

export const [useBoardsStore, provideBoards] = createSlice<BoardsStore>('boards');
