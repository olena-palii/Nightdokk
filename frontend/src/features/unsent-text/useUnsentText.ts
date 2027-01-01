import { useCallback, useSyncExternalStore } from 'react';
import { forgetSent, onUnsent, readUnsent, writeUnsent } from './unsentText';

export function useUnsentText(place: string) {
  const text = useSyncExternalStore(onUnsent, () => readUnsent(place));
  const write = useCallback((next: string) => writeUnsent(place, next), [place]);
  const forget = useCallback((sent: string) => forgetSent(place, sent), [place]);
  return { text, write, forget };
}
