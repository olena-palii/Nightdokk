import { useCallback, useLayoutEffect, useRef, useState } from 'react';

const STORAGE_KEY = 'nightdokk:view';

export function useKeptScroll(key: string, skip = false) {
  const area = useRef<HTMLDivElement>(null);
  const address = `${STORAGE_KEY}:scroll:${key}`;
  useLayoutEffect(() => {
    const kept = sessionStorage.getItem(address);
    if (area.current && kept !== null && !skip) area.current.scrollTop = Number(kept);
  }, [address, skip]);
  const onScroll = useCallback(() => {
    if (area.current) sessionStorage.setItem(address, String(area.current.scrollTop));
  }, [address]);
  return { ref: area, onScroll };
}

export function useKeptChoice<T extends string>(key: string, options: readonly T[]) {
  const address = `${STORAGE_KEY}:choice:${key}`;
  const [choice, setChoice] = useState<T | null>(() => options.find((option) => option === sessionStorage.getItem(address)) ?? null);
  const toggle = (option: T) => {
    const next = option === choice ? null : option;
    setChoice(next);
    sessionStorage.setItem(address, next ?? '');
  };
  return [choice, toggle] as const;
}
