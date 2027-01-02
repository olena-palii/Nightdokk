import { useCallback, useEffect, useRef, useState } from 'react';
import { keepFresh, type FreshData } from './keepFresh';

interface Shown<T> {
  of: string | null;
  data: T | null;
  answered: boolean;
  problem: unknown;
}

interface Options<T> {
  of?: string | null;
  everyMs?: number | null;
  paused?: boolean;
  isFinal?: (data: T) => boolean;
}

const empty = (of: string | null) => ({ of, data: null, answered: false, problem: null });

export function useLiveData<T>(
  read: (signal: AbortSignal, of: string) => Promise<T>,
  { of = '', everyMs = 5_000, paused = false, isFinal }: Options<T> = {},
) {
  const [shown, setShown] = useState<Shown<T>>(empty(of));
  const source = useRef<FreshData | null>(null);

  useEffect(() => {
    if (of === null || paused) return undefined;
    const fresh = keepFresh({
      read: (signal) => read(signal, of),
      everyMs,
      isFinal,
      onData: (data) => setShown({ of, data, answered: true, problem: null }),
      onProblem: (problem) => setShown((previous) => ({ ...(previous.of === of ? previous : empty(of)), problem })),
    });
    source.current = fresh;
    return () => fresh.stop();
  }, [read, of, everyMs, paused, isFinal]);

  const readAgain = useCallback(() => source.current?.readAgain(), []);

  const refresh = useCallback(async () => {
    readAgain();
    await source.current?.nextAnswer();
  }, [readAgain]);

  const change = useCallback(
    (update: (data: T | null) => T | null) => {
      setShown((previous) => (previous.of === of ? { ...previous, data: update(previous.data) } : previous));
      readAgain();
    },
    [of, readAgain],
  );

  return { ...(shown.of === of ? shown : empty(of)), change, readAgain, refresh };
}
