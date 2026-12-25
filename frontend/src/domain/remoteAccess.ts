const MINUTE_MS = 60_000;

export function devicesNoun(count: number): string {
  return count === 1 ? 'device' : 'devices';
}

export function minutesSince(moment: string, now: number): number {
  return Math.max(0, Math.floor((now - Date.parse(moment)) / MINUTE_MS));
}
