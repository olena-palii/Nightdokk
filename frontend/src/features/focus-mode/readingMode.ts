import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { shownElement } from '@/ui';

export interface ReadingMode {
  reading: boolean;
  setReading: (on: boolean) => void;
}

const STORAGE_KEY = 'nightdokk:reading-page';

const ReadingModeContext = createContext<ReadingMode>({ reading: false, setReading: () => undefined });

export const ReadingModeProvider = ReadingModeContext;

export function useReadingMode(): ReadingMode {
  return useContext(ReadingModeContext);
}

function readStoredPage(): string | null {
  try {
    return window.sessionStorage.getItem(STORAGE_KEY);
  } catch {
    return null;
  }
}

function writeStoredPage(page: string | null): void {
  try {
    if (page === null) window.sessionStorage.removeItem(STORAGE_KEY);
    else window.sessionStorage.setItem(STORAGE_KEY, page);
  } catch {
    return;
  }
}

function overlayOwnsEscape(event: KeyboardEvent): boolean {
  const editing = event.target instanceof Element && event.target.closest('input, textarea, select, [contenteditable]') !== null;
  return event.defaultPrevented || editing || shownElement('[role="dialog"], [aria-modal="true"]') !== null;
}

export function useReadingModeState(pageKey: string): ReadingMode & { moved: boolean } {
  const [readingPage, setReadingPage] = useState<string | null>(() => (readStoredPage() === pageKey ? pageKey : null));
  const [moved, setMoved] = useState(false);
  const [seenKey, setSeenKey] = useState(pageKey);
  if (seenKey !== pageKey) {
    setSeenKey(pageKey);
    setReadingPage(null);
    setMoved(false);
  }
  const reading = readingPage === pageKey;

  useEffect(() => writeStoredPage(readingPage), [readingPage]);

  const setReading = useCallback(
    (on: boolean) => {
      setReadingPage(on ? pageKey : null);
      setMoved(true);
    },
    [pageKey],
  );

  useEffect(() => {
    if (!reading) return undefined;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || overlayOwnsEscape(event)) return;
      setReading(false);
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [reading, setReading]);

  return useMemo(() => ({ reading, setReading, moved }), [reading, setReading, moved]);
}
