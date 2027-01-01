import { useEffect, useId, useState } from 'react';
import { formatAgo } from '@/domain/format';
import { formatCountdown, isNewDevice, minutesSince, secondsUntil } from '@/domain/remoteAccess';
import { CopyButton } from '@/features/agents/CopyButton';
import { useIsSilent } from '@/store/connection';
import { useRemoteAccessStore, type ConnectedDevice, type DeviceLink } from '@/store/remoteAccess';
import { Badge, Button, cx, Dialog, Input, Panel, QrCode, Switch, useNow } from '@/ui';
import { NewLabel } from './NewLabel';

const messageOf = (error: unknown) => (error instanceof Error ? error.message : String(error));

function useAction() {
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  const run = async (action: () => Promise<void>) => {
    setBusy(true);
    setFailure(null);
    try {
      await action();
    } catch (error) {
      setFailure(messageOf(error));
    } finally {
      setBusy(false);
    }
  };
  return { busy, failure, run };
}

function useSecondsLeft(moment: string): number {
  const [left, setLeft] = useState(() => secondsUntil(moment, Date.now()));
  useEffect(() => {
    const timer = window.setInterval(() => setLeft(secondsUntil(moment, Date.now())), 250);
    return () => window.clearInterval(timer);
  }, [moment]);
  return left;
}

function LinkToOpen({ link }: { link: DeviceLink }) {
  const secondsLeft = useSecondsLeft(link.expires_at);
  const expired = secondsLeft === 0;
  return (
    <div className="flex flex-wrap items-center gap-4">
      <QrCode text={link.url} label="QR code of the one-time link" className={cx('w-48 shrink-0', expired && 'opacity-25')} />
      <div className="min-w-0 flex-1 basis-56 space-y-2">
        <p className="text-style-body">Scan the code with the camera of the device or open this link on it:</p>
        <div className="flex items-center gap-2">
          <Input
            readOnly
            value={link.url}
            aria-label="One-time link"
            className="w-full text-ellipsis"
            onFocus={(event) => event.currentTarget.select()}
          />
          <CopyButton label="Copy link" getText={() => link.url} disabled={expired} iconOnly="field" />
        </div>
        {expired ? (
          <p role="alert" className="text-style-body font-semibold text-danger-action">
            Link expired
          </p>
        ) : (
          <p className="text-style-body">
            Works once for{' '}
            <strong role="timer" className="font-bold tabular-nums">
              {formatCountdown(secondsLeft)}
            </strong>
          </p>
        )}
      </div>
    </div>
  );
}

function ConnectDevice() {
  const { available, unusedLink, createLink } = useRemoteAccessStore();
  const { busy, failure, run } = useAction();
  const [link, setLink] = useState<DeviceLink | null>(null);
  if (link && link.device_id !== unusedLink) setLink(null);
  const shown = available ? link : null;
  const makeLink = () => void run(async () => setLink(await createLink()));
  return (
    <li className="space-y-3 px-4 py-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-style-caption min-w-0">A link lets one device in for 30 days at most, or until you remove it.</p>
        {shown ? null : (
          <Button variant="primary" disabled={busy} onClick={makeLink}>
            Connect device
          </Button>
        )}
      </div>
      {shown ? (
        <>
          <LinkToOpen key={shown.url} link={shown} />
          <Button autoFocus disabled={busy} onClick={makeLink}>
            New link
          </Button>
          <p className="text-style-caption">
            The connection is not encrypted. Someone who can read the traffic of your network could take it over, so use it only at home.
          </p>
        </>
      ) : null}
      {failure ? <Failure>No link was made: {failure}</Failure> : null}
    </li>
  );
}

function Failure({ children }: { children: React.ReactNode }) {
  return (
    <p role="alert" className="text-style-caption font-semibold text-danger-text">
      {children}
    </p>
  );
}

function DeviceRow({ device, now }: { device: ConnectedDevice; now: number }) {
  const { disconnectThisDevice } = useRemoteAccessStore();
  const { busy, failure, run } = useAction();
  const [confirming, setConfirming] = useState(false);
  const close = () => setConfirming(false);
  const disconnect = () => {
    close();
    void run(disconnectThisDevice);
  };
  return (
    <li className="space-y-1 px-4 py-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <p className="text-style-subheading flex flex-wrap items-center gap-2">
            {device.name}
            {device.this_device ? <Badge>This device</Badge> : null}
            {isNewDevice(device.connected_at, now) ? <NewLabel /> : null}
          </p>
          <p className="text-style-caption">
            Connected {formatAgo(minutesSince(device.connected_at, now), now)}, last used{' '}
            {formatAgo(minutesSince(device.last_seen_at, now), now)}
          </p>
        </div>
        {device.this_device ? (
          <Button variant="danger" disabled={busy} onClick={() => setConfirming(true)}>
            Disconnect
          </Button>
        ) : null}
      </div>
      {failure ? <Failure>This device was not disconnected: {failure}</Failure> : null}
      <Dialog
        open={confirming}
        title="Disconnect this device?"
        onClose={close}
        footer={
          <>
            <Button variant="ghost" onClick={close}>
              Cancel
            </Button>
            <Button variant="danger" onClick={disconnect}>
              Disconnect
            </Button>
          </>
        }>
        <p className="text-style-body">Nightdokk will stop opening on this device. To connect it again, you will need a new link.</p>
      </Dialog>
    </li>
  );
}

function AccessProblem() {
  const { enabled, available, problem } = useRemoteAccessStore();
  if (problem !== null) return <Failure>Your devices cannot open Nightdokk now: {problem}. Nightdokk keeps trying.</Failure>;
  return enabled && !available ? <Preparing /> : null;
}

function Preparing() {
  return (
    <p role="status" className="text-style-caption">
      Preparing the site for other devices…
    </p>
  );
}

function AccessSwitch() {
  const { status, enabled, onThisComputer, setEnabled } = useRemoteAccessStore();
  const isSilent = useIsSilent();
  const { busy, failure, run } = useAction();
  const hintId = useId();
  return (
    <li className="space-y-2 px-4 py-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0 flex-1">
          <p className="text-style-subheading">Devices on your home network</p>
          <p id={hintId} className="text-style-caption">
            Opens Nightdokk to the devices you connect. Turn it on only in a home network you trust. It stays on, also after a restart,
            until you turn it off, and that disconnects every device.
          </p>
        </div>
        <Switch
          checked={enabled}
          disabled={status !== 'ready' || !onThisComputer || busy}
          aria-label="Devices on your home network"
          aria-describedby={hintId}
          onCheckedChange={(next) => void run(() => setEnabled(next))}
        />
      </div>
      {busy && !enabled ? <Preparing /> : <AccessProblem />}
      {status === 'loading' ? <p className="text-style-caption">Loading…</p> : null}
      {status === 'unavailable' && !isSilent ? (
        <Failure>Remote access settings are unavailable: there is no live connection.</Failure>
      ) : null}
      {failure ? <Failure>The change was not saved: {failure}</Failure> : null}
    </li>
  );
}

function DeviceList() {
  const { devices, removeAllDevices } = useRemoteAccessStore();
  const { busy, failure, run } = useAction();
  const now = useNow();
  const headingId = useId();
  return (
    <section aria-labelledby={headingId}>
      <Panel>
        <div className="space-y-1 border-b border-border px-4 py-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 id={headingId} className="text-style-heading">
              Connected devices
            </h2>
            {devices.length > 0 ? (
              <Button variant="danger" disabled={busy} onClick={() => void run(removeAllDevices)}>
                Remove all devices
              </Button>
            ) : null}
          </div>
          {failure ? <Failure>The devices were not removed: {failure}</Failure> : null}
        </div>
        {devices.length === 0 ? (
          <p className="text-style-caption px-4 py-3">No device is connected.</p>
        ) : (
          <ul className="divide-y divide-border">
            {devices.map((device) => (
              <DeviceRow key={device.id} device={device} now={now} />
            ))}
          </ul>
        )}
      </Panel>
    </section>
  );
}

export function RemoteAccessPanel() {
  const { status, enabled, onThisComputer } = useRemoteAccessStore();
  const headingId = useId();
  return (
    <div className="space-y-4">
      <section aria-labelledby={headingId}>
        <Panel>
          <h2 id={headingId} className="text-style-heading border-b border-border px-4 py-3">
            Connect device
          </h2>
          <ul className="divide-y divide-border">
            <AccessSwitch />
            {enabled && onThisComputer ? <ConnectDevice /> : null}
            {status === 'ready' && !onThisComputer ? (
              <li className="text-style-caption px-4 py-3">Turn this on or off and connect devices on the computer that runs Nightdokk.</li>
            ) : null}
          </ul>
        </Panel>
      </section>
      {enabled ? <DeviceList /> : null}
    </div>
  );
}
