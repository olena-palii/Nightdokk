import { useCallback, useEffect, useRef, useState } from 'react';
import { NoAnswerError } from '@/api/client';
import type { SavedSetting } from '@/store/savedSetting';
import { keepFresh, type FreshData } from './keepFresh';

const TRY_AGAIN_MS = 5_000;
const isRead = () => true;

export function useApiSetting<T>(load: (signal: AbortSignal) => Promise<T>) {
  const [setting, setSetting] = useState<SavedSetting<T>>({ status: 'loading' });
  const last = useRef<SavedSetting<T>>({ status: 'loading' });
  const reading = useRef<FreshData | null>(null);

  const show = useCallback((value: T) => {
    last.current = { status: 'ready', value };
    setSetting(last.current);
  }, []);

  useEffect(() => {
    const fresh = keepFresh({
      read: load,
      everyMs: TRY_AGAIN_MS,
      isFinal: isRead,
      onData: show,
      onProblem: (error) => {
        if (error instanceof NoAnswerError) setSetting(last.current);
        else setSetting({ status: 'unavailable', reason: error instanceof Error ? error.message : String(error) });
      },
    });
    reading.current = fresh;
    return fresh.stop;
  }, [load, show]);

  const changed = useCallback(
    (value: T) => {
      show(value);
      reading.current?.readAgain();
    },
    [show],
  );
  return [setting, changed] as const;
}
