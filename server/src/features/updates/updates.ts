import { type BackgroundJob, endsSoonAfter, repeat } from '../../app/background.ts';
import { ExpectedError } from '../../core/errors.ts';
import { Lock } from '../../core/lock.ts';
import type { Log } from '../../core/log.ts';
import type { ClockPort } from '../../core/providers.ts';
import { later, type Time } from '../../core/time.ts';
import type { CodeRepository, FileIds, MainComparison, PageVersionReader, RunningCode } from '../../core/updates.ts';
import { type ChangeKind, kindsOf, listed, shortCommit, type UpdateState, type UpdateStatus } from './models.ts';

const CHECK_INTERVAL_MS = 30 * 60_000;
const RETRY_INTERVAL_MS = 5 * 60_000;
const TICK_MS = 10_000;
const LISTED_COMMITS = 100;

export interface UpdateParts {
  readonly code: CodeRepository | null;
  readonly ready: Promise<unknown>;
  readonly clock: ClockPort;
  readonly log: Log;
  readonly startScripts: FileIds | null;
  readonly pageVersion: PageVersionReader | null;
  readonly stopping: AbortSignal;
}

export class CheckStoppedError extends ExpectedError {
  override readonly name = 'CheckStoppedError';
  constructor() {
    super('Nightdokk is stopping');
  }
}

export async function kindsSince(code: CodeRepository, before: string): Promise<ChangeKind[]> {
  const { commit: latest } = await code.runningCode();
  return kindsOf((await code.compareWithMain({ commit: before, latest, limit: 0 })).changed_files);
}

function stateOf({ ahead, behind }: MainComparison, isChanged: boolean): UpdateState {
  if (ahead > 0) return 'diverged';
  if (behind > 0) return 'behind';
  return isChanged ? 'local_changes' : 'up_to_date';
}

const aborted = (signal: AbortSignal): Promise<void> =>
  new Promise((resolve) => {
    if (signal.aborted) resolve();
    else signal.addEventListener('abort', () => resolve(), { once: true });
  });

const atStartup = (running: RunningCode | null): UpdateStatus => ({
  state: running === null ? 'unknown_version' : 'checking',
  commit: running?.commit ?? null,
  short_commit: running === null ? null : shortCommit(running.commit),
  has_local_changes: running?.changed ?? false,
  ahead: 0,
  behind: 0,
  missing: [],
  brings: [],
  keeps_running: false,
  checked_at: null,
});

export class Updates implements BackgroundJob {
  readonly #parts: UpdateParts;
  readonly versionRead: Promise<void>;
  readonly #checking = new Lock('other');
  #startup = atStartup(null);
  #status: UpdateStatus = this.#startup;
  #nextCheck: Time | null = null;

  constructor(parts: UpdateParts) {
    this.#parts = parts;
    this.versionRead = this.#readVersion();
  }

  get backendCommit(): string | null {
    return this.#startup.commit;
  }

  status(): UpdateStatus {
    const known = this.#status;
    const shown = this.#notCompared();
    return known.commit === shown.commit ? known : shown;
  }

  async run(stopped: AbortSignal): Promise<void> {
    await endsSoonAfter(stopped, this.versionRead);
    const look = (): Promise<void> => endsSoonAfter(stopped, this.checkIfDue());
    if (stopped.aborted) return;
    await look();
    await repeat(TICK_MS, stopped, look);
  }

  checkIfDue(): Promise<void> {
    return this.#checking.hold(() => this.#checkMain({ onlyIfDue: true }));
  }

  checkNow(): Promise<UpdateStatus> {
    return this.#checking.hold(async () => {
      await this.#checkMain({ onlyIfDue: false });
      if (this.#parts.stopping.aborted) throw new CheckStoppedError();
      return this.status();
    });
  }

  async #readVersion(): Promise<void> {
    const { code, ready, log } = this.#parts;
    if (code === null) return;
    await Promise.race([ready, aborted(this.#parts.stopping)]);
    if (this.#parts.stopping.aborted) return;
    try {
      this.#startup = atStartup(await code.runningCode());
      this.#status = this.#startup;
    } catch (error) {
      log.warning(`The running version of Nightdokk is unknown: ${(error as Error).message}`);
    }
  }

  async #checkMain({ onlyIfDue }: { onlyIfDue: boolean }): Promise<void> {
    const { code, clock } = this.#parts;
    const shown = this.#notCompared();
    if (code === null || shown.commit === null) return;
    if (this.#status.commit !== shown.commit) {
      this.#status = shown;
      this.#nextCheck = null;
    }
    const isDue = this.#nextCheck === null || clock.now() >= this.#nextCheck;
    if (onlyIfDue && !isDue) return;
    const hasSucceeded = await this.#check(code, shown.commit);
    this.#nextCheck = later(clock.now(), hasSucceeded ? CHECK_INTERVAL_MS : RETRY_INTERVAL_MS);
  }

  #notCompared(): UpdateStatus {
    const page = this.#parts.pageVersion?.() ?? null;
    if (page === null) return this.#startup;
    return { ...this.#startup, commit: page.commit, short_commit: shortCommit(page.commit), has_local_changes: false };
  }

  async #check(code: CodeRepository, commit: string): Promise<boolean> {
    try {
      if (!(await code.hasRemote())) {
        this.#status = { ...this.#status, state: 'no_remote' };
        return true;
      }
      if (this.#parts.stopping.aborted) return false;
      const latest = await code.fetchMain(this.#parts.stopping);
      const comparison = await code.compareWithMain({ commit, latest, limit: LISTED_COMMITS });
      const brings = comparison.behind > 0 ? await this.#kinds(code, latest, comparison) : [];
      this.#status = this.#compared(comparison, brings);
      return true;
    } catch (error) {
      this.#fail(error as Error);
      return false;
    }
  }

  async #kinds(code: CodeRepository, latest: string, { changed_files }: MainComparison): Promise<ChangeKind[]> {
    const loaded = this.#parts.startScripts;
    const startsAgain = loaded === null || !(await code.hasFiles(latest, loaded));
    return kindsOf(changed_files, { startScripts: Object.keys(loaded ?? {}), startsAgain });
  }

  #keepsRunning({ behind, changed_files }: MainComparison): boolean {
    const isOnlyPage = kindsOf(changed_files).join() === 'page';
    return behind > 0 && isOnlyPage && this.#parts.pageVersion !== null;
  }

  #fail(error: Error): void {
    if (!this.#parts.stopping.aborted && this.#status.state !== 'check_failed') {
      this.#parts.log.warning(`Nightdokk could not check for updates: ${error.message}`);
    }
    this.#status = { ...this.#status, state: 'check_failed' };
  }

  #compared(comparison: MainComparison, brings: readonly ChangeKind[]): UpdateStatus {
    return {
      ...this.#status,
      state: stateOf(comparison, this.#status.has_local_changes),
      ahead: comparison.ahead,
      behind: comparison.behind,
      missing: listed(comparison.missing),
      brings,
      keeps_running: this.#keepsRunning(comparison),
      checked_at: this.#parts.clock.now(),
    };
  }
}
