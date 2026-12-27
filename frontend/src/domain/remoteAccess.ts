const SECOND_MS = 1000;
const MINUTE_MS = 60_000;
const NEW_DEVICE_MS = 24 * 60 * MINUTE_MS;

export function devicesNoun(count: number): string {
  return count === 1 ? 'device' : 'devices';
}

export function minutesSince(moment: string, now: number): number {
  return Math.max(0, Math.floor((now - Date.parse(moment)) / MINUTE_MS));
}

export function isNewDevice(connectedAt: string, now: number): boolean {
  return now - Date.parse(connectedAt) < NEW_DEVICE_MS;
}

export function secondsUntil(moment: string, now: number): number {
  return Math.max(0, Math.ceil((Date.parse(moment) - now) / SECOND_MS));
}

export function formatCountdown(seconds: number): string {
  const twoDigits = (value: number) => String(value).padStart(2, '0');
  return `${twoDigits(Math.floor(seconds / 60))}:${twoDigits(seconds % 60)}`;
}
