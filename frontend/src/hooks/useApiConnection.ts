import { useEffect, useMemo, useState } from 'react';
import { onConnection } from '@/api/answers';
import { api } from '@/api/client';
import type { ConnectionStore } from '@/store/connection';
import { keepFresh, readAllAgain } from './keepFresh';

const POLL_MS = 5_000;
const SILENT_POLL_MS = 2_000;
const REREAD_MS = 5_000;

export function useApiConnection(): ConnectionStore {
  const [silentSince, setSilentSince] = useState<number | null>(null);
  const isSilent = silentSince !== null;

  useEffect(() => {
    let wasSilent = false;
    let rereadAt = 0;
    let waiting: ReturnType<typeof setTimeout> | undefined;
    const readAgainSoon = () => {
      clearTimeout(waiting);
      waiting = setTimeout(
        () => {
          rereadAt = Date.now();
          readAllAgain();
        },
        Math.max(0, rereadAt + REREAD_MS - Date.now()),
      );
    };
    const stopListening = onConnection((silent) => {
      if (wasSilent && !silent) readAgainSoon();
      wasSilent = silent;
      setSilentSince((since) => (silent ? (since ?? Date.now()) : null));
    });
    return () => {
      clearTimeout(waiting);
      stopListening();
    };
  }, []);

  useEffect(() => {
    const everyMs = isSilent ? SILENT_POLL_MS : POLL_MS;
    const limit = isSilent ? { answerMs: SILENT_POLL_MS } : {};
    const fresh = keepFresh({
      read: api.health,
      everyMs,
      ...limit,
      readsAgainWithAll: false,
      onData: () => undefined,
      onProblem: () => undefined,
    });
    return fresh.stop;
  }, [isSilent]);

  return useMemo(() => ({ silentSince }), [silentSince]);
}
