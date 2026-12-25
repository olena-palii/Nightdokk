import { useCallback, useEffect, useState } from 'react';
import type { SavedSetting } from '@/store/savedSetting';

export function useApiSetting<T>(load: () => Promise<T>) {
  const [setting, setSetting] = useState<SavedSetting<T>>({ status: 'loading' });

  useEffect(() => {
    let left = false;
    load().then(
      (value) => {
        if (!left) setSetting({ status: 'ready', value });
      },
      (error: unknown) => {
        if (!left) setSetting({ status: 'unavailable', reason: error instanceof Error ? error.message : String(error) });
      },
    );
    return () => {
      left = true;
    };
  }, [load]);

  const changed = useCallback((value: T) => setSetting({ status: 'ready', value }), []);
  return [setting, changed] as const;
}
