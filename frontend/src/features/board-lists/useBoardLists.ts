import { useBoardsStore } from '@/store/boards';
import { useProjectsStore } from '@/store/projects';

export function useBoardLists() {
  const { boards } = useBoardsStore();
  const { isProjectVisible } = useProjectsStore();
  const visibleBoards = boards.filter((board) => isProjectVisible(board.projectId));
  const displayedBoards = visibleBoards.filter((board) => !board.archived);
  const archivedBoards = visibleBoards.filter((board) => Boolean(board.archived));
  return { visibleBoards, displayedBoards, archivedBoards };
}
