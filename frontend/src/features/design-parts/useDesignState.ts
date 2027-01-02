import { designState, type Design, type DesignState } from '@/domain/designs';
import { designFinished } from '@/domain/designStories';
import { useBoardsStore } from '@/store/boards';
import { useRunsStore } from '@/store/runs';

export function useDesignFinished(): (design: Design) => boolean {
  const { tickets } = useBoardsStore();
  const { runs } = useRunsStore();
  return (design) => designFinished(design, { tickets, runs });
}

export function useDesignState(): (design: Design) => DesignState {
  const finished = useDesignFinished();
  return (design) => designState(design, finished(design));
}
