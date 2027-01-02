import { useCallback, useEffect, useMemo } from 'react';
import { api, ApiError, NoAnswerError } from '@/api/client';
import type { RemoteAccessStore } from '@/store/remoteAccess';
import { useLiveData } from './useLiveData';

type State = Pick<RemoteAccessStore, 'status' | 'enabled' | 'available' | 'problem' | 'unusedLink' | 'onThisComputer' | 'devices'>;
type Saved = Awaited<ReturnType<typeof api.remoteAccess>>;

const NOTHING_SAVED: Omit<State, 'status'> = {
  enabled: false,
  available: false,
  problem: null,
  unusedLink: null,
  onThisComputer: false,
  devices: [],
};

const stateOf = (saved: Saved): Omit<State, 'status'> => ({
  enabled: saved.enabled,
  available: saved.available,
  problem: saved.problem,
  unusedLink: saved.unused_link,
  onThisComputer: saved.on_this_computer,
  devices: saved.devices,
});

const lostAccess = (error: unknown) => error instanceof ApiError && error.status === 403;

function statusOf(saved: Saved | null, problem: unknown): State['status'] {
  if (saved === null && problem instanceof NoAnswerError) return 'loading';
  if (problem !== null && !lostAccess(problem)) return 'unavailable';
  return saved === null ? 'loading' : 'ready';
}

export function useApiRemoteAccess(): RemoteAccessStore {
  const { data, problem, change } = useLiveData(api.remoteAccess);
  const state = useMemo(() => ({ ...(data === null ? NOTHING_SAVED : stateOf(data)), status: statusOf(data, problem) }), [data, problem]);

  useEffect(() => {
    if (lostAccess(problem)) window.location.reload();
  }, [problem]);

  const show = useCallback((saved: Saved) => change(() => saved), [change]);
  const setEnabled = useCallback(async (enabled: boolean) => show(await api.changeRemoteAccess({ enabled })), [show]);
  const createLink = useCallback(async () => {
    const link = await api.connectDevice();
    change((saved) => (saved === null ? null : { ...saved, available: true, problem: null, unused_link: link.device_id }));
    return link;
  }, [change]);
  const removeAllDevices = useCallback(async () => {
    try {
      show(await api.removeAllDevices());
    } finally {
      if (!state.onThisComputer) window.location.reload();
    }
  }, [show, state.onThisComputer]);

  const disconnectThisDevice = useCallback(async () => {
    try {
      await api.disconnectThisDevice();
    } finally {
      window.location.reload();
    }
  }, []);

  return useMemo(
    () => ({ ...state, setEnabled, createLink, removeAllDevices, disconnectThisDevice }),
    [state, setEnabled, createLink, removeAllDevices, disconnectThisDevice],
  );
}
