import { useCallback, useSyncExternalStore } from 'react';
import { dropUnsentKey, forgetSent, keyOfUnsent, onUnsent, readUnsent, writeUnsent } from './unsentText';

export function useUnsentText(place: string) {
  const text = useSyncExternalStore(onUnsent, () => readUnsent(place));
  const write = useCallback((next: string) => writeUnsent(place, next), [place]);
  const forget = useCallback((sent: string) => forgetSent(place, sent), [place]);
  const takeKey = useCallback(() => keyOfUnsent(place), [place]);
  const dropKey = useCallback((key: string) => dropUnsentKey(place, key), [place]);
  return { text, write, forget, takeKey, dropKey };
}
