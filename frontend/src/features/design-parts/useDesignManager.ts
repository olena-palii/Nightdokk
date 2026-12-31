import { managerOfDesign } from '@/domain/designStories';
import type { Design } from '@/domain/designs';
import type { Manager } from '@/domain/managers';
import { useBoardsStore } from '@/store/boards';
import { useManagersStore } from '@/store/managers';

export function useDesignManager(): (design: Design) => Manager | null {
  const { tickets } = useBoardsStore();
  const { managers } = useManagersStore();
  return (design) => managerOfDesign(design, { managers, tickets });
}
