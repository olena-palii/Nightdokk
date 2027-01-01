import { useCallback, useEffect, useRef, useState } from 'react';
import { NoAnswerError } from '@/api/client';
import type { SavedSetting } from '@/store/savedSetting';
import { keepFresh, type FreshData } from './keepFresh';

export function useApiSetting<T>(load: (signal: AbortSignal) => Promise<T>) {
  const [setting, setSetting] = useState<SavedSetting<T>>({ status: 'loading' });
  const reading = useRef<FreshData | null>(null);

  useEffect(() => {
    const fresh = keepFresh({
      read: load,
      everyMs: null,
      onData: (value) => setSetting({ status: 'ready', value }),
      onProblem: (error) => {
        if (error instanceof NoAnswerError) return;
        setSetting({ status: 'unavailable', reason: error instanceof Error ? error.message : String(error) });
      },
    });
    reading.current = fresh;
    return fresh.stop;
  }, [load]);

  const changed = useCallback((value: T) => {
    setSetting({ status: 'ready', value });
    reading.current?.readAgain();
  }, []);
  return [setting, changed] as const;
}
