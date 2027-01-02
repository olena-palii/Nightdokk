import { useLayoutEffect, useRef, type RefObject } from 'react';
import type { Board } from '@/domain/types';

export function useSelectedTabInView(
  tabList: RefObject<HTMLDivElement | null>,
  {
    activeBoardId,
    boards,
    overflow,
    pinnedIds,
  }: {
    activeBoardId: string | null;
    boards: Board[];
    overflow: boolean;
    pinnedIds: string[];
  },
) {
  const broughtInView = useRef('');
  useLayoutEffect(() => {
    const list = tabList.current;
    const selected = list?.querySelector<HTMLElement>('[role="tab"][aria-selected="true"]');
    if (!list || !selected) return;
    const what = JSON.stringify([activeBoardId, boards.map(({ id, name }) => [id, name]), overflow, pinnedIds]);
    if (what === broughtInView.current) return;
    broughtInView.current = what;
    const bounds = list.getBoundingClientRect();
    const tabBounds = selected.getBoundingClientRect();
    if (tabBounds.left < bounds.left) list.scrollLeft += tabBounds.left - bounds.left;
    if (tabBounds.right > bounds.right) list.scrollLeft += tabBounds.right - bounds.right;
  }, [tabList, activeBoardId, boards, overflow, pinnedIds]);
}
