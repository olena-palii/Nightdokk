import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { api } from '@/api/client';
import { reloadPage, servedPageIsNewer } from '@/api/page';
import { afterAnswer, afterSilence, nextLook, NOTHING_KNOWN, type RunningVersion } from '@/domain/updates';
import type { UpdatesStore } from '@/store/updates';

const ANSWER_MS = 8_000;

async function ask(): Promise<RunningVersion> {
  const request = new AbortController();
  const limit = window.setTimeout(() => request.abort(new Error('Nightdokk does not answer')), ANSWER_MS);
  try {
    return await api.updates(request.signal);
  } finally {
    window.clearTimeout(limit);
  }
}

const messageOf = (error: unknown) => (error instanceof Error ? error.message : String(error));

export function useApiUpdates(): UpdatesStore {
  const [followed, setFollowed] = useState(NOTHING_KNOWN);
  const known = useRef(NOTHING_KNOWN);
  const lookAgain = useRef<() => void>(() => undefined);
  const presses = useRef(0);

  const show = useCallback((next: typeof NOTHING_KNOWN) => {
    known.current = next;
    setFollowed(next);
  }, []);

  useEffect(() => {
    let left = false;
    let timer = 0;
    let loadedWith: string | null | undefined;

    const isOutdated = async ({ commit }: RunningVersion) => {
      if (loadedWith !== undefined) return commit !== loadedWith;
      const outdated = await servedPageIsNewer();
      loadedWith = commit;
      return outdated;
    };
    const look = async () => {
      const asked = presses.current;
      try {
        const value = await ask();
        if (left) return;
        if (await isOutdated(value).catch(() => false)) {
          left = true;
          reloadPage();
          return;
        }
        if (asked === presses.current) show(afterAnswer(value));
      } catch (error) {
        if (!left && asked === presses.current) show(afterSilence(known.current, messageOf(error), Date.now()));
      }
      schedule();
    };
    const schedule = () => {
      window.clearTimeout(timer);
      if (!left) timer = window.setTimeout(() => void look(), nextLook(known.current));
    };
    lookAgain.current = schedule;
    void look();
    return () => {
      left = true;
      window.clearTimeout(timer);
    };
  }, [show]);

  const install = useCallback(async () => {
    const started = await api.installUpdate();
    presses.current += 1;
    show(afterAnswer(started));
    lookAgain.current();
  }, [show]);

  return useMemo(() => ({ ...followed, install }), [followed, install]);
}
