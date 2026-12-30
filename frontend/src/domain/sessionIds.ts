const SESSION_ID = /^session-(\d+)$/;

export function sessionId(number: number): string {
  return `session-${String(number)}`;
}

export function lastSessionNumber(ids: readonly string[]): number {
  return Math.max(0, ...ids.map((id) => Number(SESSION_ID.exec(id)?.[1] ?? 0)));
}
