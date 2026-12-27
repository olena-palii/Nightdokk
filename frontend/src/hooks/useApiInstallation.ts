import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { api, ApiError } from '@/api/client';
import {
  afterAnswer,
  afterRefusal,
  afterSilence,
  needsReload,
  NOTHING_READ,
  untilNextRead,
  viewOf,
  type Installation,
} from '@/domain/installation';
import type { InstallationStore } from '@/store/installation';
import type { UpdatesStore } from '@/store/updates';
import { keepFresh, type FreshData } from './keepFresh';

const POLL_MS = 2_000;
const START_MS = 65_000;
const REFUSED = 409;

export function useApiInstallation(shown: boolean, version: UpdatesStore['version']): InstallationStore {
  const firstCommit = useRef<string | null>(null);
  const [reading, setReading] = useState(NOTHING_READ);
  const source = useRef<FreshData | null>(null);

  useEffect(() => {
    if (version.status === 'ready') firstCommit.current ??= version.value.commit;
  }, [version]);

  const show = useCallback((installation: Installation) => {
    firstCommit.current ??= installation.running_commit;
    if (needsReload(firstCommit.current, installation)) window.location.reload();
    else setReading(afterAnswer(installation));
  }, []);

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
      source.current = null;
      setReading(untilNextRead);
    };
  }, [shown, show]);

  const startUpdate = useCallback(async () => {
    try {
      await api.startUpdate(AbortSignal.timeout(START_MS));
    } catch (error) {
      const refused = error instanceof ApiError && error.status === REFUSED;
      const reason = error instanceof Error ? error.message : String(error);
      throw new Error(`${refused ? 'The update was not started' : 'It is not known whether the update started'}: ${reason}`, {
        cause: error,
      });
    } finally {
      setReading(untilNextRead);
      source.current?.readAgain();
    }
  }, []);

  return useMemo(() => ({ installation: viewOf(reading), startUpdate }), [reading, startUpdate]);
}
