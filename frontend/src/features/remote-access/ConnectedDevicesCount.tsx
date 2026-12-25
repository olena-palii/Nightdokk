import { devicesNoun } from '@/domain/remoteAccess';
import { useRemoteAccessStore } from '@/store/remoteAccess';

export function ConnectedDevicesCount({ onOpen }: { onOpen: () => void }) {
  const { devices } = useRemoteAccessStore();
  if (devices.length === 0) return null;
  return (
    <button
      type="button"
      title="Remote access settings"
      aria-label={`${String(devices.length)} connected ${devicesNoun(devices.length)}`}
      onClick={onOpen}>
      {devices.length} <span className="mast-connected">connected </span>
      {devicesNoun(devices.length)}
    </button>
  );
}
