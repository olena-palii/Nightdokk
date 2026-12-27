import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { api, ApiError } from '@/api/client';
import {
  afterAnswer,
  afterLeaving,
  afterRefusal,
  afterSilence,
  needsReload,
  NOTHING_READ,
  viewOf,
  type Installation,
} from '@/domain/installation';
import type { InstallationStore } from '@/store/installation';
import type { UpdatesStore } from '@/store/updates';
import { keepFresh, type FreshData } from './keepFresh';

const POLL_MS = 2_000;
const START_MS = 65_000;
const REFUSED = 409;

function useFirstCommit(version: UpdatesStore['version']): string | null {
  const commit = version.status === 'ready' ? version.value.commit : null;
  const [first, setFirst] = useState(commit);
  if (first === null && commit !== null) setFirst(commit);
  return first;
}

export function useApiInstallation(shown: boolean, version: UpdatesStore['version']): InstallationStore {
  const firstCommit = useFirstCommit(version);
  const [reading, setReading] = useState(NOTHING_READ);
  const source = useRef<FreshData | null>(null);

  const show = useCallback(
    (installation: Installation) => {
      if (needsReload(firstCommit, installation)) window.location.reload();
      else setReading(afterAnswer(installation));
    },
    [firstCommit],
  );

  useEffect(() => {
    if (!shown) return undefined;
    const fresh = keepFresh({
      read: api.installation,
      everyMs: POLL_MS,
      onData: show,
      onProblem: (error) => {
        const reason = error instanceof Error ? error.message : String(error);
        setReading((last) => (error instanceof ApiError ? afterRefusal(last, reason) : afterSilence(last, reason, Date.now())));
      },
    });
    source.current = fresh;
    return () => {
      fresh.stop();
      setReading(afterLeaving);
    };
  }, [shown, show]);

  const startUpdate = useCallback(async () => {
    try {
      show(await api.startUpdate(AbortSignal.timeout(START_MS)));
      source.current?.readAgain();
    } catch (error) {
      const refused = error instanceof ApiError && error.status === REFUSED;
      const reason = error instanceof Error ? error.message : String(error);
      throw new Error(`${refused ? 'The update was not started' : 'It is not known whether the update started'}: ${reason}`, {
        cause: error,
      });
    }
  }, [show]);

  return useMemo(() => ({ installation: viewOf(reading), startUpdate }), [reading, startUpdate]);
}
