import type { Board } from '@/domain/types';
import { useProjectsStore } from '@/store/projects';
import { useBoardLists } from './useBoardLists';

export function useBoardName(): (board: Board) => string {
  const { projects } = useProjectsStore();
  const { displayedBoards } = useBoardLists();
  const severalSmall = displayedBoards.filter((board) => board.small).length > 1;
  return (board) => {
    const project = board.small && severalSmall ? projects.find(({ id }) => id === board.projectId) : undefined;
    return project ? `${board.name} · ${project.name}` : board.name;
  };
}
