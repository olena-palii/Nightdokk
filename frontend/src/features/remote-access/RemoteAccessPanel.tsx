import { useEffect, useId, useState } from 'react';
import { formatAgo } from '@/domain/format';
import { hasNewDevice, minutesSince } from '@/domain/remoteAccess';
import { CopyButton } from '@/features/agents/CopyButton';
import { useRemoteAccessStore, type ConnectedDevice, type DeviceLink } from '@/store/remoteAccess';
import { Badge, Button, Input, Panel, Switch } from '@/ui';

const messageOf = (error: unknown) => (error instanceof Error ? error.message : String(error));

function useNow(everyMs: number): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), everyMs);
    return () => window.clearInterval(timer);
  }, [everyMs]);
  return now;
}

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

function LinkToOpen({ link }: { link: DeviceLink }) {
  const minutesLeft = Math.max(1, Math.ceil((Date.parse(link.expires_at) - useNow(1000)) / 60_000));
  return (
    <div className="w-full space-y-1">
      <div className="flex items-center gap-2">
        <Input readOnly value={link.url} aria-label="One-time link" className="w-full" onFocus={(event) => event.currentTarget.select()} />
        <CopyButton label="Copy link" getText={() => link.url} />
      </div>
      <p className="text-style-caption">Open it on the other device and press Connect. It works once and expires in {minutesLeft} min.</p>
    </div>
  );
}

function ConnectDevice() {
  const { devices, createLink } = useRemoteAccessStore();
  const { busy, failure, run } = useAction();
  const now = useNow(1000);
  const [made, setMade] = useState<{ link: DeviceLink; before: string[] } | null>(null);
  const ids = devices.map((device) => device.id);
  const open = made && Date.parse(made.link.expires_at) > now && !hasNewDevice(made.before, ids) ? made.link : null;
  return (
    <li className="space-y-3 px-4 py-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-style-caption min-w-0">A link lets one device in, for 30 days at most or until Nightdokk stops.</p>
        <Button variant="primary" disabled={busy} onClick={() => void run(async () => setMade({ link: await createLink(), before: ids }))}>
          Connect device
        </Button>
      </div>
      {open ? <LinkToOpen link={open} /> : null}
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
  const { removeDevice } = useRemoteAccessStore();
  const { busy, failure, run } = useAction();
  return (
    <li className="space-y-2 px-4 py-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <p className="text-style-subheading flex flex-wrap items-center gap-2">
            {device.name}
            {device.this_device ? <Badge>This device</Badge> : null}
          </p>
          <p className="text-style-caption">
            Connected {formatAgo(minutesSince(device.connected_at, now))}, last used {formatAgo(minutesSince(device.last_seen_at, now))}
          </p>
        </div>
        <Button size="sm" disabled={busy} aria-label={`Remove ${device.name}`} onClick={() => void run(() => removeDevice(device.id))}>
          Remove
        </Button>
      </div>
      {failure ? <Failure>The device was not removed: {failure}</Failure> : null}
    </li>
  );
}

function AccessSwitch() {
  const { status, enabled, onThisComputer, setEnabled } = useRemoteAccessStore();
  const { busy, failure, run } = useAction();
  const hintId = useId();
  return (
    <li className="space-y-2 px-4 py-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0 flex-1">
          <p className="text-style-subheading">Devices on your home network</p>
          <p id={hintId} className="text-style-caption">
            Opens Nightdokk to the devices you connect. The connection is not encrypted, so turn it on only in a home network you trust.
            Turning it off disconnects every device.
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
      {busy && !enabled ? (
        <p role="status" className="text-style-caption">
          Preparing the site for other devices…
        </p>
      ) : null}
      {status === 'unavailable' ? <Failure>Remote access settings are unavailable: there is no live connection.</Failure> : null}
      {failure ? <Failure>The change was not saved: {failure}</Failure> : null}
    </li>
  );
}

function DeviceList() {
  const { devices } = useRemoteAccessStore();
  const now = useNow(10_000);
  const headingId = useId();
  return (
    <section aria-labelledby={headingId}>
      <Panel>
        <h2 id={headingId} className="text-style-heading border-b border-border px-4 py-3">
          Connected devices
        </h2>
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
            Remote access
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
