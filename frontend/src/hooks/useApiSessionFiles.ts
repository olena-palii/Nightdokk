import { useMemo } from 'react';
import { api } from '@/api/client';
import type { SessionFilesStore } from '@/store/sessionFiles';
import { keepFresh } from './keepFresh';

const EVERY_MS = 10_000;

export function useApiSessionFiles(shown: boolean): SessionFilesStore {
  return useMemo(
    () => ({
      watchPath: (sessionId, onPath, onProblem) => {
        if (!shown) return () => undefined;
        const read = (signal: AbortSignal) => api.sessionFiles(sessionId, signal);
        return keepFresh({ read, everyMs: EVERY_MS, onData: ({ path }) => onPath(path), onProblem }).stop;
      },
    }),
    [shown],
  );
}
