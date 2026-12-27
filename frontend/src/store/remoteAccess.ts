import { createSlice } from './createSlice';

export interface ConnectedDevice {
  id: string;
  name: string;
  connected_at: string;
  last_seen_at: string;
  this_device: boolean;
}

export interface DeviceLink {
  device_id: string;
  url: string;
  expires_at: string;
}

export interface RemoteAccessStore {
  status: 'loading' | 'ready' | 'unavailable';
  enabled: boolean;
  available: boolean;
  problem: string | null;
  unusedLink: string | null;
  onThisComputer: boolean;
  devices: readonly ConnectedDevice[];
  setEnabled: (enabled: boolean) => Promise<void>;
  createLink: () => Promise<DeviceLink>;
  removeAllDevices: () => Promise<void>;
  disconnectThisDevice: () => Promise<void>;
}

export const [useRemoteAccessStore, provideRemoteAccess] = createSlice<RemoteAccessStore>('remote access');
