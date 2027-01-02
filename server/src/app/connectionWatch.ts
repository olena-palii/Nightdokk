import type { Log } from '../core/log.ts';
import type { AwakeClockPort, ConnectionPort, ConnectionsPort, Providers } from '../core/providers.ts';
import type { SessionRepositoryPort } from '../core/repositories.ts';
import { millisecondsBetween, type Time } from '../core/time.ts';
import { type BackgroundJob, guarded, repeat, type Spawn } from './background.ts';

const LOOK_MS = 1000;
const CHECK_EVERY_MS = 10_000;
const MUST_HOLD_MS = 60_000;
const MISSED_CHECK_MS = 25_000;
const ASLEEP_MS = 1000;

interface Moment {
  readonly time: Time;
  readonly awakeSeconds: number;
}

interface Seen {
  readonly checked: Moment;
  readonly holdsSince: Time | null;
  readonly brokeAt: Time | null;
}

function wasWatched(before: Moment, now: Moment): boolean {
  const awake = (now.awakeSeconds - before.awakeSeconds) * 1000;
  return awake < MISSED_CHECK_MS && millisecondsBetween(before.time, now.time) - awake < ASLEEP_MS;
}

function afterAnswer(before: Seen | undefined, isReached: boolean, now: Moment): Seen {
  if (!isReached) return { checked: now, holdsSince: null, brokeAt: now.time };
  if (before !== undefined && wasWatched(before.checked, now)) {
    return { ...before, checked: now, holdsSince: before.holdsSince ?? now.time };
  }
  return { checked: now, holdsSince: now.time, brokeAt: now.time };
}

interface WatchParts {
  readonly connection: ConnectionPort;
  readonly providers: Providers;
  readonly clock: AwakeClockPort;
  readonly spawn: Spawn;
  readonly log: Log;
}

export class ConnectionWatch implements ConnectionsPort {
  readonly #parts: WatchParts;
  readonly #seen = new Map<string, Seen>();
  readonly #askedAt = new Map<string, Time>();
  readonly #underWay = new Set<string>();

  constructor(parts: WatchParts) {
    this.#parts = parts;
  }

  noteStart(provider: string): void {
    const seen = this.#seen.get(provider);
    const now = this.#moment();
    if (seen === undefined) this.#seen.set(provider, { checked: now, holdsSince: null, brokeAt: null });
    else if (!wasWatched(seen.checked, now)) this.#seen.set(provider, { checked: now, holdsSince: null, brokeAt: now.time });
  }

  check(providers: Iterable<string>): void {
    const { clock, spawn } = this.#parts;
    const now = clock.now();
    for (const provider of [...new Set(providers)].sort()) {
      if (!this.#parts.providers.has(provider) || this.#underWay.has(provider) || this.#wasAskedJustBefore(provider, now)) continue;
      this.#begin(provider, now);
      spawn(() => this.#ask(provider), `The connection of ${provider} could not be checked`);
    }
  }

  async checkNow(provider: string): Promise<boolean> {
    if (this.#underWay.has(provider)) return false;
    this.#begin(provider, this.#parts.clock.now());
    await this.#ask(provider);
    return true;
  }

  holds(provider: string): boolean {
    const seen = this.#seen.get(provider);
    if (seen === undefined || seen.holdsSince === null || this.#underWay.has(provider)) return false;
    const held = millisecondsBetween(seen.holdsSince, seen.checked.time);
    return held >= MUST_HOLD_MS && wasWatched(seen.checked, this.#moment());
  }

  brokeSince(provider: string, moment: Time): boolean {
    const brokeAt = this.#seen.get(provider)?.brokeAt ?? null;
    return brokeAt !== null && brokeAt > moment;
  }

  #wasAskedJustBefore(provider: string, now: Time): boolean {
    const asked = this.#askedAt.get(provider);
    if (asked === undefined) return false;
    const passed = millisecondsBetween(asked, now);
    return passed >= 0 && passed < CHECK_EVERY_MS;
  }

  #begin(provider: string, now: Time): void {
    this.#askedAt.set(provider, now);
    this.#underWay.add(provider);
  }

  #moment(): Moment {
    const { clock } = this.#parts;
    return { time: clock.now(), awakeSeconds: clock.awakeSeconds() };
  }

  async #ask(provider: string): Promise<void> {
    const isReached = await this.#reaches(provider);
    this.#seen.set(provider, afterAnswer(this.#seen.get(provider), isReached, this.#moment()));
    this.#underWay.delete(provider);
  }

  async #reaches(provider: string): Promise<boolean> {
    const { connection, providers, log } = this.#parts;
    try {
      const host = providers.get(provider)?.aiHost;
      if (host === undefined) throw new Error(`No provider is configured as '${provider}'`);
      return await connection.reaches(host);
    } catch (error) {
      log.error(`The check of the connection of ${provider} failed`, error);
      return false;
    }
  }
}

interface KeepCheckingParts {
  readonly sessions: Pick<SessionRepositoryPort, 'listSessions' | 'listResumableSessions'>;
  readonly connections: Pick<ConnectionsPort, 'check'>;
  readonly log: Log;
}

export class KeepChecking implements BackgroundJob {
  readonly #parts: KeepCheckingParts;

  constructor(parts: KeepCheckingParts) {
    this.#parts = parts;
  }

  tick(): void {
    const { sessions, connections } = this.#parts;
    const open = [...sessions.listSessions({ state: 'running' }), ...sessions.listResumableSessions()];
    connections.check(new Set(open.map(({ provider }) => provider)));
  }

  async run(stopped: AbortSignal): Promise<void> {
    await repeat(LOOK_MS, stopped, () => guarded(this.#parts.log, () => this.tick(), 'The connections could not be checked'));
  }
}
