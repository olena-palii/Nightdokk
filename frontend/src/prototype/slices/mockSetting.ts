import { useCallback, useState } from 'react';
import type { SavedSetting } from '@/store/savedSetting';

export function useMockSetting<T>(initial: T | (() => T)) {
  const [value, setValue] = useState(initial);
  const setting: SavedSetting<T> = { status: 'ready', value };
  const save = useCallback((next: T) => {
    setValue(() => next);
    return Promise.resolve();
  }, []);
  return [setting, save] as const;
}
