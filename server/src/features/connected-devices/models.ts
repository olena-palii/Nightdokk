import type { Time } from '../../core/time.ts';

export interface NetworkAddress {
  readonly host: string;
  readonly port: number;
}

export interface Device {
  readonly id: string;
  readonly name: string;
  readonly connected_at: Time;
  readonly last_seen_at: Time;
  readonly expires_at: Time;
  readonly seen_saved_at: Time;
}

type Names = readonly (readonly [mark: string, name: string])[];

const KINDS: Names = [
  ['iPad', 'iPad'],
  ['iPhone', 'iPhone'],
  ['Android', 'Android device'],
  ['Macintosh', 'iPad or Mac'],
  ['Windows', 'Windows computer'],
  ['CrOS', 'Chromebook'],
  ['Linux', 'Linux computer'],
];
const BROWSERS: Names = [
  ['Edg', 'Edge'],
  ['OPR/', 'Opera'],
  ['SamsungBrowser/', 'Samsung Internet'],
  ['FxiOS/', 'Firefox'],
  ['Firefox/', 'Firefox'],
  ['CriOS/', 'Chrome'],
  ['Chrome/', 'Chrome'],
  ['Safari/', 'Safari'],
];

const first = (userAgent: string, names: Names): string | null => names.find(([mark]) => userAgent.includes(mark))?.[1] ?? null;

export function deviceName(userAgent: string): string {
  const kind = first(userAgent, KINDS) ?? 'Unknown device';
  const browser = first(userAgent, BROWSERS);
  return browser === null ? kind : `${kind}, ${browser}`;
}
