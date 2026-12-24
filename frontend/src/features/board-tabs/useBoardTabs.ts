import { useLayoutEffect, useState, type KeyboardEvent, type RefObject } from 'react';
import { parseStoredList } from '@/domain/storedList';
import type { Board } from '@/domain/types';
import { nextTabIndex } from '@/ui';

const PINNED_BOARDS_KEY = 'nightdokk:pinned-boards';

function readPinnedIds(): string[] {
  return parseStoredList(sessionStorage.getItem(PINNED_BOARDS_KEY), 'pinned boards');
}

export function usePinnedBoards() {
  const [pinnedIds, setPinnedIds] = useState<string[]>(readPinnedIds);

  function togglePin(id: string) {
    const next = pinnedIds.includes(id) ? pinnedIds.filter((item) => item !== id) : [...pinnedIds, id];
    sessionStorage.setItem(PINNED_BOARDS_KEY, JSON.stringify(next));
    setPinnedIds(next);
  }

  return { pinnedIds, togglePin };
}

export function useTabOverflow(tabList: RefObject<HTMLDivElement | null>, boards: Board[]) {
  const [overflow, setOverflow] = useState(false);
  const [atStart, setAtStart] = useState(true);
  const [atEnd, setAtEnd] = useState(false);

  function updateEdges(list: HTMLDivElement) {
    setAtStart(list.scrollLeft <= 1);
    setAtEnd(list.scrollLeft + list.clientWidth >= list.scrollWidth - 1);
  }

  useLayoutEffect(() => {
    const list = tabList.current;
    if (!list) return;
    const measure = () => {
      const available = Math.max(list.clientWidth, list.parentElement?.clientWidth ?? 0);
      setOverflow(list.scrollWidth > available);
      updateEdges(list);
    };
    const observer = new ResizeObserver(measure);
    observer.observe(list);
    if (list.parentElement) observer.observe(list.parentElement);
    for (const child of list.children) observer.observe(child);
    measure();
    return () => observer.disconnect();
  }, [tabList, boards]);

  function scrollTabs(direction: -1 | 1) {
    const list = tabList.current;
    if (!list) return;
    list.scrollLeft += direction * Math.max(list.clientWidth * 0.8, 100);
    updateEdges(list);
  }

  return { overflow, atStart, atEnd, updateEdges, scrollTabs };
}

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
  useLayoutEffect(() => {
    const list = tabList.current;
    const selected = list?.querySelector<HTMLElement>('[role="tab"][aria-selected="true"]');
    if (!list || !selected) return;
    const bounds = list.getBoundingClientRect();
    const tabBounds = selected.getBoundingClientRect();
    if (tabBounds.left < bounds.left) list.scrollLeft += tabBounds.left - bounds.left;
    if (tabBounds.right > bounds.right) list.scrollLeft += tabBounds.right - bounds.right;
  }, [tabList, activeBoardId, boards, overflow, pinnedIds]);
}

export function navigateTabs(event: KeyboardEvent<HTMLDivElement>, index: number, length: number) {
  if (event.altKey || event.ctrlKey || event.metaKey) return;
  const nextIndex = nextTabIndex(event.key, index, length);
  if (nextIndex === undefined) return;
  event.preventDefault();
  const tab = event.currentTarget.querySelectorAll<HTMLButtonElement>('[role="tab"]')[nextIndex];
  tab?.focus();
  tab?.click();
}
