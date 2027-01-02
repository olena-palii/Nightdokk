import type { Executors } from '../core/executor.ts';
import type { Log } from '../core/log.ts';
import { create } from '../core/model.ts';
import type { ClockPort, LimitQuestion, LimitReading, ProviderPort, Providers } from '../core/providers.ts';
import type { LimitRepositoryPort, SessionRepositoryPort } from '../core/repositories.ts';
import { later, millisecondsBetween, type Time } from '../core/time.ts';
import { LimitWindow } from '../core/usage.ts';
import { type BackgroundJob, endsSoonAfter, guarded, repeat } from './background.ts';
import { refusedWithoutResetAt } from './recovery.ts';

const MINUTE = 60_000;
const LOOK_MS = 10_000;
const WHILE_WORKING = 5 * MINUTE;
const WHILE_IDLE = 30 * MINUTE;
const RESET_MARGIN = MINUTE;

interface LimitSource {
  readonly name: string;
  readonly provider: ProviderPort;
  readonly question: LimitQuestion;
}

interface LimitReaderParts {
  readonly sessions: Pick<SessionRepositoryPort, 'listRunningSessions' | 'listResumableSessions'>;
  readonly limits: LimitRepositoryPort;
  readonly executors: Executors;
  readonly nodeId: string;
  readonly providers: Providers;
  readonly image: string;
  readonly clock: ClockPort;
  readonly log: Log;
}

export class LimitReader implements BackgroundJob {
  readonly #parts: LimitReaderParts;
  readonly #sources: readonly LimitSource[];
  readonly #askedAt = new Map<string, Time>();
  #isUnderWay = false;

  constructor(parts: LimitReaderParts) {
    this.#parts = parts;
    this.#sources = [...parts.providers].flatMap(([name, provider]) => {
      const question = provider.limitQuestion();
      return question === null ? [] : [{ name, provider, question }];
    });
  }

  async run(stopped: AbortSignal): Promise<void> {
    await repeat(LOOK_MS, stopped, () =>
      guarded(this.#parts.log, () => endsSoonAfter(stopped, this.tick(stopped)), 'The usage limits could not be read'),
    );
  }

  async tick(stopped: AbortSignal): Promise<void> {
    if (this.#isUnderWay) return;
    const due = this.#due(this.#parts.clock.now());
    if (due.length === 0) return;
    this.#isUnderWay = true;
    await this.#askEach(due, stopped);
  }

  #due(now: Time): LimitSource[] {
    const { sessions, limits } = this.#parts;
    const working = new Set(sessions.listRunningSessions().map(({ provider }) => provider));
    const windows = limits.listLimits();
    const waiting = sessions.listResumableSessions();
    return this.#sources.filter(({ name }) => {
      const asked = this.#askedAt.get(name);
      if (asked === undefined || asked > now) return true;
      if (millisecondsBetween(asked, now) >= (working.has(name) ? WHILE_WORKING : WHILE_IDLE)) return true;
      const wasRefused = waiting.some(({ provider, recovery }) => {
        const refusedAt = refusedWithoutResetAt(recovery);
        return provider === name && refusedAt !== null && asked < refusedAt;
      });
      return wasRefused || windows.some((window) => window.provider === name && hasReset(window, asked, now));
    });
  }

  async #askEach(sources: readonly LimitSource[], stopped: AbortSignal): Promise<void> {
    try {
      if (!(await this.#parts.executors.of(this.#parts.nodeId).node.isAvailable())) return;
      for (const source of sources) if (!stopped.aborted) await this.#ask(source, stopped);
    } finally {
      this.#isUnderWay = false;
    }
  }

  async #ask(source: LimitSource, stopped: AbortSignal): Promise<void> {
    const { clock, limits, log } = this.#parts;
    const { name } = source;
    const asked = clock.now();
    this.#askedAt.set(name, asked);
    try {
      const readings = await this.#answerOf(source, stopped);
      if (new Set(readings.map(({ window_kind }) => window_kind)).size < readings.length) {
        throw new Error(`${name} named one window twice: ${JSON.stringify(readings)}`);
      }
      const common = { provider: name, account_id: 'default', source: 'provider_telemetry', updated_at: asked } as const;
      const windows = readings.map((reading) => create(LimitWindow, { ...common, ...reading }));
      limits.replaceTelemetry(name, asked, windows);
    } catch (error) {
      if (!stopped.aborted) log.error(`The usage limits of ${name} could not be read`, error);
    }
  }

  async #answerOf({ name, provider, question }: LimitSource, stopped: AbortSignal): Promise<readonly LimitReading[]> {
    const { executors, nodeId, image } = this.#parts;
    const { command, input_lines, readAnswer } = question;
    const request = { provider: name, image, hosts: [...provider.apiHosts], command, input_lines };
    for await (const line of executors.of(nodeId).node.askLimits(request, stopped)) {
      const readings = readAnswer(line);
      if (readings !== null) return readings;
    }
    throw new Error(`${name} ended without naming its usage limits`);
  }
}

function hasReset({ resets_at }: LimitWindow, asked: Time, now: Time): boolean {
  if (resets_at === null) return false;
  const known = later(resets_at, RESET_MARGIN);
  return asked < known && known <= now;
}
