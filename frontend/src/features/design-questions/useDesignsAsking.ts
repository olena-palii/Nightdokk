import { openQuestions, type Design } from '@/domain/designs';
import type { Manager } from '@/domain/managers';
import { useDesignManager } from '@/features/design-parts/useDesignManager';
import { useDesignsStore } from '@/store/designs';

export function useDesignsAsking({ id, lead, projectId }: Manager): readonly Design[] {
  const { designs } = useDesignsStore();
  const managerOf = useDesignManager();
  return designs.filter((design) => {
    if (openQuestions(design).length === 0) return false;
    const manager = managerOf(design);
    return manager ? manager.id === id : Boolean(lead) && design.projectId === projectId;
  });
}
