import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { api, ApiError } from '@/api/client';
import type { RemoteAccessStore } from '@/store/remoteAccess';

const POLL_MS = 5000;

type State = Pick<RemoteAccessStore, 'status' | 'enabled' | 'available' | 'problem' | 'onThisComputer' | 'devices'>;
type Saved = Awaited<ReturnType<typeof api.remoteAccess>>;

const stateOf = (saved: Saved): State => ({
  status: 'ready',
  enabled: saved.enabled,
  available: saved.available,
  problem: saved.problem,
  onThisComputer: saved.on_this_computer,
  devices: saved.devices,
});

const lostAccess = (error: unknown) => error instanceof ApiError && error.status === 403;

export function useApiRemoteAccess(): RemoteAccessStore {
  const [state, setState] = useState<State>({
    status: 'loading',
    enabled: false,
    available: false,
    problem: null,
    onThisComputer: false,
    devices: [],
  });
  const version = useRef(0);

  const show = useCallback((saved: Saved) => {
    version.current += 1;
    setState(stateOf(saved));
  }, []);

  useEffect(() => {
    let left = false;
    const load = async () => {
      const asked = version.current;
      try {
        const saved = await api.remoteAccess();
        if (!left && asked === version.current) setState(stateOf(saved));
      } catch (error) {
        if (left) return;
        if (lostAccess(error)) window.location.reload();
        else setState((previous) => ({ ...previous, status: 'unavailable' }));
      }
    };
    void load();
    const timer = window.setInterval(() => void load(), POLL_MS);
    return () => {
      left = true;
      window.clearInterval(timer);
    };
  }, []);

  const setEnabled = useCallback(async (enabled: boolean) => show(await api.changeRemoteAccess({ enabled })), [show]);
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
    () => ({ ...state, setEnabled, createLink: api.connectDevice, removeAllDevices, disconnectThisDevice }),
    [state, setEnabled, removeAllDevices, disconnectThisDevice],
  );
}
