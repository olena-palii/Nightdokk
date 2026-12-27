import { devicesNoun, isNewDevice } from '@/domain/remoteAccess';
import { useRemoteAccessStore } from '@/store/remoteAccess';
import { NewLabel } from './NewLabel';
import { useNow } from './useNow';

export function ConnectedDevicesCount({ onOpen }: { onOpen: () => void }) {
  const { devices } = useRemoteAccessStore();
  const now = useNow();
  if (devices.length === 0) return null;
  const newCount = devices.filter((device) => isNewDevice(device.connected_at, now)).length;
  return (
    <button
      type="button"
      title="Remote access settings"
      aria-label={`${String(devices.length)} connected ${devicesNoun(devices.length)}${newCount > 0 ? `, ${String(newCount)} new` : ''}`}
      onClick={onOpen}>
      {devices.length} <span className="mast-connected">connected </span>
      {devicesNoun(devices.length)}
      {newCount > 0 ? (
        <>
          {' '}
          <NewLabel />
        </>
      ) : null}
    </button>
  );
}
