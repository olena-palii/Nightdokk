import { useCallback, useEffect, useRef, useState } from 'react';
import { keepFresh, type FreshData } from './keepFresh';

interface Shown<T> {
  data: T | null;
  problem: unknown;
}

export function useLiveData<T>(read: (signal: AbortSignal) => Promise<T>, everyMs = 5_000) {
  const [shown, setShown] = useState<Shown<T>>({ data: null, problem: null });
  const source = useRef<FreshData | null>(null);

  useEffect(() => {
    const fresh = keepFresh({
      read,
      everyMs,
      onData: (data) => setShown({ data, problem: null }),
      onProblem: (problem) => setShown((previous) => ({ ...previous, problem })),
    });
    source.current = fresh;
    return () => fresh.stop();
  }, [read, everyMs]);

  const change = useCallback((update: (data: T) => T) => {
    setShown((previous) => (previous.data === null ? previous : { ...previous, data: update(previous.data) }));
    source.current?.readAgain();
  }, []);

  return { ...shown, change };
}
