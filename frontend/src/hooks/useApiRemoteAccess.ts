import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { api, ApiError } from '@/api/client';
import type { RemoteAccessStore } from '@/store/remoteAccess';

const POLL_MS = 5000;

type State = Pick<RemoteAccessStore, 'status' | 'enabled' | 'onThisComputer' | 'devices'>;
type Saved = Awaited<ReturnType<typeof api.remoteAccess>>;

const stateOf = (saved: Saved): State => ({
  status: 'ready',
  enabled: saved.enabled,
  onThisComputer: saved.on_this_computer,
  devices: saved.devices,
});

const lostAccess = (error: unknown) => error instanceof ApiError && error.status === 403;

export function useApiRemoteAccess(): RemoteAccessStore {
  const [state, setState] = useState<State>({ status: 'loading', enabled: false, onThisComputer: false, devices: [] });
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
  const removeDevice = useCallback(
    async (id: string) => {
      const removesItself = state.devices.some((device) => device.id === id && device.this_device);
      try {
        show(await api.removeDevice(id));
      } finally {
        if (removesItself) window.location.reload();
      }
    },
    [show, state.devices],
  );

  return useMemo(() => ({ ...state, setEnabled, createLink: api.connectDevice, removeDevice }), [state, setEnabled, removeDevice]);
}
