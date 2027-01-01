import { NodeUnavailableError } from '../core/errors.ts';
import { Locks } from '../core/lock.ts';

const LAUNCH_WAIT_MS = 60_000;

export type Turn = 'change' | 'end';
export type Outlasts = 'nothing' | 'an_end' | 'anything';
type Work<T> = (isFree: boolean) => T | Promise<T>;

interface Wanted {
  readonly sessionId: string;
  readonly turn: Turn;
  readonly outlasts: Outlasts;
  readonly mustLetPass?: () => boolean;
}

interface Waiter {
  readonly sessionId: string;
  readonly giveUp: AbortController;
}

class CancelAskedError extends Error {
  override readonly name = 'CancelAskedError';
}

export class SessionTurns {
  readonly #locks = new Locks('session');
  readonly #holders = new Map<string, Turn>();
  readonly #cancels = new Set<string>();
  readonly #reports = new Set<{ readonly sessionId: string }>();
  readonly #waiters = new Set<Waiter>();

  async turnIfFree<T>(sessionId: string, work: Work<T>): Promise<T> {
    if (this.#cancels.has(sessionId)) return work(false);
    const turn = this.#locks.holdIfFree(sessionId, () => this.#holding(sessionId, 'change', () => work(true)));
    return turn ?? work(false);
  }

  turn<T>(sessionId: string, wanted: { turn: Turn; outlasts: Outlasts }, work: Work<T>): Promise<T> {
    return this.#turnUnlessCancelled({ sessionId, ...wanted }, work);
  }

  async turnOfAReport<T>(sessionId: string, work: Work<T>): Promise<T> {
    const report = { sessionId };
    this.#reports.add(report);
    const reported = async (isFree: boolean): Promise<T> => {
      try {
        return await work(isFree);
      } finally {
        this.#reports.delete(report);
      }
    };
    try {
      return await this.turn(sessionId, { turn: 'end', outlasts: 'anything' }, reported);
    } finally {
      this.#reports.delete(report);
    }
  }

  turnOfAStop<T>(sessionId: string, work: Work<T>): Promise<T> {
    const mustLetPass = (): boolean => [...this.#reports].some((report) => report.sessionId === sessionId);
    return this.#turnUnlessCancelled({ sessionId, turn: 'end', outlasts: 'an_end', mustLetPass }, work);
  }

  askToCancel(sessionId: string): void {
    this.#cancels.add(sessionId);
    for (const waiter of this.#waiters) {
      if (waiter.sessionId === sessionId) waiter.giveUp.abort(new CancelAskedError());
    }
  }

  cancelIsOver(sessionId: string): void {
    this.#cancels.delete(sessionId);
  }

  turnOfACancel<T>(sessionId: string, work: () => T | Promise<T>): Promise<T> {
    return this.#locks.hold(sessionId, () => this.#holding(sessionId, 'end', work));
  }

  async #turnUnlessCancelled<T>(wanted: Wanted, work: Work<T>): Promise<T> {
    if (this.#cancels.has(wanted.sessionId)) return work(false);
    const giveUp = new AbortController();
    const stopWaiting = this.#startWaiting(wanted, giveUp);
    const enter = async (): Promise<{ readonly result: T } | null> => {
      if (wanted.mustLetPass?.()) return null;
      stopWaiting();
      return { result: await this.#holding(wanted.sessionId, wanted.turn, () => work(true)) };
    };
    try {
      for (;;) {
        const done = await this.#locks.hold(wanted.sessionId, enter, { signal: giveUp.signal });
        if (done !== null) return done.result;
      }
    } catch (error) {
      if (!(error instanceof CancelAskedError)) throw error;
    } finally {
      stopWaiting();
    }
    return work(false);
  }

  #startWaiting({ sessionId, outlasts }: Wanted, giveUp: AbortController): () => void {
    const waiter = { sessionId, giveUp };
    this.#waiters.add(waiter);
    const look = setInterval(() => {
      if (!this.#mayWaitOn(sessionId, outlasts)) giveUp.abort(new NodeUnavailableError());
    }, LAUNCH_WAIT_MS);
    return () => {
      clearInterval(look);
      this.#waiters.delete(waiter);
    };
  }

  #mayWaitOn(sessionId: string, outlasts: Outlasts): boolean {
    if (outlasts === 'an_end') return this.#holders.get(sessionId) === 'end';
    return outlasts === 'anything';
  }

  async #holding<T>(sessionId: string, turn: Turn, work: () => T | Promise<T>): Promise<T> {
    this.#holders.set(sessionId, turn);
    try {
      return await work();
    } finally {
      this.#holders.delete(sessionId);
    }
  }
}
