import { useMemo, useState } from 'react';
import { newId } from '@/domain/newId';
import type { ConnectedDevice, RemoteAccessStore } from '@/store/remoteAccess';

const ago = (minutes: number) => new Date(Date.now() - minutes * 60_000).toISOString();

const DEVICES: readonly ConnectedDevice[] = [
  { id: 'tablet', name: 'iPad or Mac, Safari', connected_at: ago(3 * 1440), last_seen_at: ago(0), this_device: true },
  { id: 'phone', name: 'Android device, Samsung Internet', connected_at: ago(95), last_seen_at: ago(42), this_device: false },
];

const LINK_START = 'http://192.168.1.20:5180/connect/Zk3vQ8sT1yLw6RbN0pXe4HcJ';

export function useMockRemoteAccess() {
  const [enabled, setEnabled] = useState(true);
  const [devices, setDevices] = useState(DEVICES);
  const [unusedLink, setUnusedLink] = useState<string | null>(null);
  const store = useMemo<RemoteAccessStore>(
    () => ({
      status: 'ready',
      enabled,
      available: enabled,
      problem: null,
      unusedLink,
      onThisComputer: true,
      devices,
      setEnabled: (next) => {
        setEnabled(next);
        if (!next) setDevices([]);
        return Promise.resolve();
      },
      createLink: () => {
        const id = newId();
        setUnusedLink(id);
        return Promise.resolve({ device_id: id, url: `${LINK_START}${id}`, expires_at: ago(-10) });
      },
      removeAllDevices: () => {
        setDevices([]);
        return Promise.resolve();
      },
      disconnectThisDevice: () => {
        setDevices((all) => all.filter((device) => !device.this_device));
        return Promise.resolve();
      },
    }),
    [enabled, devices, unusedLink],
  );
  return { store };
}
