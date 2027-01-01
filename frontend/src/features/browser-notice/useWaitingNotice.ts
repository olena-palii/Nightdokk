import { useEffect, useRef } from 'react';
import { tabTitle, type WaitingItem } from '@/domain/waitingItems';
import { showNotice } from './browserNotice';

export function useWaitingNotice(items: readonly WaitingItem[] | null) {
  const known = useRef<Set<string> | null>(null);
  const waiting = items?.length ?? 0;
  useEffect(() => {
    document.title = tabTitle(waiting);
  }, [waiting]);
  useEffect(() => {
    if (items === null) return;
    const before = known.current;
    known.current = new Set([...(before ?? []), ...items.map(({ key }) => key)]);
    if (before === null) return;
    for (const item of items) if (!before.has(item.key)) showNotice(item);
  }, [items]);
}
