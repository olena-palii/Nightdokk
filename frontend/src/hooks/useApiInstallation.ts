import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { api, ApiError, NoAnswerError } from '@/api/client';
import {
  afterAnswer,
  afterLeaving,
  afterPress,
  afterPressAnswer,
  afterRefusal,
  afterSilence,
  isStarting,
  isUnderWay,
  needsReload,
  NOTHING_READ,
  viewOf,
  type Installation,
} from '@/domain/installation';
import { isSameOrUnknown } from '@/domain/updates';
import type { InstallationStore } from '@/store/installation';
import type { UpdatesStore } from '@/store/updates';
import { keepFresh, type FreshData } from './keepFresh';

const POLL_MS = 2_000;
const START_MS = 65_000;
const REFUSED = 409;

async function problemOfStart(): Promise<string | null> {
  try {
    await api.startUpdate(AbortSignal.timeout(START_MS));
    return null;
  } catch (error) {
    const refused = error instanceof ApiError && error.status === REFUSED;
    const reason = error instanceof Error ? error.message : String(error);
    return `${refused ? 'The update was not started' : 'It is not known whether the update started'}: ${reason}`;
  }
}

export function useApiInstallation(shown: boolean, version: UpdatesStore['version']): InstallationStore {
  const firstCommit = useRef<string | null>(null);
  const [reading, setReading] = useState(NOTHING_READ);
  const [lastRead, setLastRead] = useState<Installation | null>(null);
  const source = useRef<FreshData | null>(null);
  const presses = useRef(0);
  const [otherRuns, setOtherRuns] = useState(false);
  const goesOn = isStarting(reading) || (reading.last !== null && isUnderWay(reading.last));
  const watched = shown || goesOn || otherRuns;

  useEffect(() => {
    if (version.status !== 'ready') return;
    const { commit } = version.value;
    firstCommit.current ??= commit;
    setOtherRuns(!isSameOrUnknown(firstCommit.current, commit));
  }, [version]);

  const show = useCallback((installation: Installation) => {
    firstCommit.current ??= installation.running_commit;
    if (isSameOrUnknown(firstCommit.current, installation.running_commit)) setLastRead(installation);
    if (needsReload(firstCommit.current, installation)) window.location.reload();
    else setReading((reading) => afterAnswer(reading, installation));
  }, []);

  useEffect(() => {
    if (!watched) return undefined;
    const fresh = keepFresh({
      read: api.installation,
      everyMs: POLL_MS,
      onData: show,
      onProblem: (error) => {
        const reason = error instanceof Error ? error.message : String(error);
        setReading((last) => (error instanceof NoAnswerError ? afterSilence(last, reason) : afterRefusal(last, reason)));
      },
    });
    source.current = fresh;
    return () => {
      fresh.stop();
      source.current = null;
      setReading(afterLeaving);
    };
  }, [watched, show]);

  const startUpdate = useCallback(async () => {
    const press = ++presses.current;
    setReading(afterPress);
    const problem = await problemOfStart();
    if (press !== presses.current) return;
    setReading((reading) => afterPressAnswer(reading, problem));
    source.current?.readAgain();
  }, []);

  return useMemo(
    () => ({
      installation: viewOf(reading),
      lastRead,
      starting: isStarting(reading),
      startProblem: reading.press?.problem ?? null,
      startUpdate: () => void startUpdate(),
    }),
    [reading, lastRead, startUpdate],
  );
}
