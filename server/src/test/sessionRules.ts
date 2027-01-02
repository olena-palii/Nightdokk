import { expect, vi } from 'vitest';
import { UNFINISHED } from '../app/recovery.ts';
import { SessionArchivedError } from '../app/stops.ts';
import {
  ContainerNotStoppedError,
  ExpectedError,
  InvalidTransitionError,
  NodeUnavailableError,
  StoppingError,
  UnsavedFailedStartError,
} from '../core/errors.ts';
import { create } from '../core/model.ts';
import { changeSession, Recovery } from '../core/session.ts';
import type { SessionState } from '../core/stateMachine.ts';
import type { Database } from '../database/database.ts';
import { HOUR, MINUTE } from './limitWorld.ts';
import { FINISHED, type Output, RulesWorld } from './rulesWorld.ts';
import { type Failure, type Plan, type TimedWait, Turns, type Worker, DatabaseIsLockedError } from './turns.ts';

const ENDED: readonly (SessionState | null)[] = ['completed', 'failed', 'cancelled'];
const FROM_A_PAUSE: readonly (SessionState | null)[] = ['running', 'failed', 'cancelled'];
const MOVES = new Map<SessionState | null, readonly (SessionState | null)[]>([
  [null, ['provisioning']],
  ['provisioning', FROM_A_PAUSE],
  ['running', ['waiting_input', 'paused_limit', ...ENDED]],
  ['waiting_input', FROM_A_PAUSE],
  ['paused_limit', FROM_A_PAUSE],
]);

type Act = (world: RulesWorld) => Promise<unknown>;

const start: Act = (world) => world.limits.start();

const ACTIONS = {
  start,
  reply: (world) => world.inner.requests.reply(world.id, world.session?.question_id ?? 1, 'this file', []),
  cancel: async (world) => {
    await Promise.resolve();
    const answer = world.inner.requests.cancel(world.id);
    const isKept = answer.cancelling || answer.archiving || answer.archived_at !== null || answer.state === 'cancelled';
    expect(isKept, 'a cancel was answered and forgotten').toBe(true);
  },
  archive: async (world) => {
    await Promise.resolve();
    const answer = world.inner.requests.archive(world.id);
    expect(answer.archiving || answer.archived_at !== null, 'an archive was answered and forgotten').toBe(true);
  },
  'read log': (world) => world.runJobs(),
  'background work': (world) => world.workInBackground(),
} as const satisfies Record<string, Act>;
export type Action = keyof typeof ACTIONS;

const startAndRead = async (world: RulesWorld, ...lines: string[]): Promise<void> => {
  world.outputs.unshift({ lines, exitCode: 0 });
  await start(world);
  await world.runJobs();
};

const pause = async (world: RulesWorld): Promise<void> => {
  await startAndRead(world, 'id', 'quota');
  world.pass(10 * MINUTE);
};

const CLOSING: readonly Action[] = ['cancel', 'archive'];
const REPEATED: readonly Action[] = ['reply', ...CLOSING];

interface Situation {
  readonly prepare: (world: RulesWorld) => Promise<unknown>;
  readonly state: SessionState | null;
  readonly actions: readonly Action[];
}

const SITUATIONS = {
  new: { prepare: () => Promise.resolve(), state: null, actions: ['start', 'background work', ...CLOSING] },
  running: { prepare: start, state: 'running', actions: ['read log', 'background work', 'reply', ...CLOSING] },
  stalled: {
    prepare: async (world) => {
      await start(world);
      for (let minute = 0; minute < 20; minute += 1) {
        await world.limits.scheduler.tick();
        world.pass(MINUTE);
      }
    },
    state: 'running',
    actions: ['background work', 'read log', ...CLOSING],
  },
  waiting: {
    prepare: (world) => startAndRead(world, 'id', 'wait'),
    state: 'waiting_input',
    actions: ['reply', 'background work', ...CLOSING],
  },
  paused: { prepare: pause, state: 'paused_limit', actions: ['background work', ...CLOSING] },
  'on the last try': {
    prepare: async (world) => {
      await pause(world);
      const recovery = create(Recovery, { failed_resumes: 6 });
      world.inner.records.sessions.updateSession(changeSession(world.inner.session, { recovery }));
    },
    state: 'paused_limit',
    actions: ['background work', ...CLOSING],
  },
  done: { prepare: (world) => startAndRead(world, ...FINISHED.lines), state: 'completed', actions: ['background work', 'archive'] },
} as const satisfies Record<string, Situation>;
export type SituationName = keyof typeof SITUATIONS;

export const SITUATION_NAMES = Object.keys(SITUATIONS) as SituationName[];
export const actionsIn = (name: SituationName): readonly Action[] => SITUATIONS[name].actions;
export const mayRepeat = (action: Action): boolean => REPEATED.includes(action);

export interface Case extends Plan {
  readonly situation: SituationName;
  readonly actions: readonly Action[];
  readonly output?: Output;
  readonly failures?: readonly Failure[];
  readonly agentsFinishMeanwhile?: boolean;
  readonly isQuickRound?: boolean;
}

const isRefused = (error: unknown): boolean =>
  [NodeUnavailableError, ContainerNotStoppedError, DatabaseIsLockedError].some((kind) => error instanceof kind);

const isExpected = (error: unknown): boolean =>
  [ExpectedError, StoppingError, UnsavedFailedStartError, DatabaseIsLockedError].some((kind) => error instanceof kind);

class Trial {
  readonly turns: Turns;
  readonly world: RulesWorld;
  readonly #case: Case;
  #state: SessionState | null = null;
  #isClosingWaiting = false;
  #isArchived = false;
  #workers: Worker[] = [];

  constructor(tried: Case, database: Database) {
    this.#case = tried;
    this.turns = new Turns(tried);
    this.world = new RulesWorld(database, this.turns);
  }

  async run(): Promise<void> {
    const { world, turns } = this;
    const { situation, actions, output = FINISHED, isQuickRound = false } = this.#case;
    const { prepare, state }: Situation = SITUATIONS[situation];
    world.outputs.push(output);
    const untilAllIsDue = isQuickRound ? 0 : HOUR;
    world.pass(-untilAllIsDue);
    await world.workInBackground();
    world.pass(untilAllIsDue);
    await prepare(world);
    this.#state = world.state;
    expect(this.#state).toBe(state);
    world.keepLogsToRead();
    this.#workers = actions.map((name) => turns.add(name, () => this.#act(name)));
    await turns.run(() => {
      world.addJobs();
      this.#check();
    });
    if (turns.hasStopped) await this.#restart(((this.#case.stopAt ?? 1) - 1) % 6);
    for (const worker of this.#workers) this.#checkAnswer(worker);
    await this.#checkNothingWaitsForEver();
  }

  async #act(name: Action): Promise<void> {
    const isOver = (): boolean => this.#workers.every((worker) => worker.name !== 'start' || worker.isDone);
    if (name !== 'start') {
      await this.turns.pause('waits for the session', () => this.#state !== null || isOver());
      if (this.#state === null) return;
    }
    await ACTIONS[name](this.world);
  }

  #check(): void {
    const { world } = this;
    const before = this.#state;
    const state = world.state;
    this.#state = state;
    if (world.launched === 0) this.#checkItNeverRan();
    expect([before, ...(MOVES.get(before) ?? [])], `moved from ${String(before)}`).toContain(state);
    expect(world.wasStartedTooLate, 'a start was sent after a cancel or an archive was saved').toBe(false);
    expect(world.running.length, 'two containers of one session run at once').toBeLessThan(2);
    if (state === 'cancelled') expect(world.running, 'a cancelled session still runs').toEqual([]);
    const [cancels, archives] = [world.saved('cancel'), world.saved('archive')];
    if (ENDED.includes(state)) expect(cancels, 'a session ended while its cancel waits').not.toContain('waiting');
    if (this.#isClosingWaiting) expect([before, 'cancelled'], 'moved on while a cancel or an archive waited').toContain(state);
    this.#isClosingWaiting = [...cancels, ...archives].includes('waiting');
    expect(cancels.length, 'a second cancel was saved').toBeLessThan(2);
    expect(archives.length, 'a second archive was saved').toBeLessThan(2);
    if (world.isEndWaiting) expect(state, 'an end waits').toBe('running');
    this.#checkTheCancel([...cancels, ...archives], cancels);
    this.#checkTheArchive(before, archives);
  }

  #checkItNeverRan(): void {
    expect(this.#state, 'a session completed that never ran').not.toBe('completed');
    if (this.#state !== 'failed') return;
    expect(this.world.session?.error_message, 'a session that never ran stopped at work').not.toBe(UNFINISHED);
  }

  #checkTheCancel(closings: readonly string[], cancels: readonly string[]): void {
    if (cancels.includes('carried_out')) expect(this.#state, 'a cancel is half saved').toBe('cancelled');
    if (this.#state === 'cancelled') expect(closings, 'a session was cancelled by nobody').toContain('carried_out');
  }

  #checkTheArchive(before: SessionState | null, archives: readonly string[]): void {
    const wasArchived = this.#isArchived;
    this.#isArchived = this.world.session !== null && this.world.session.archived_at !== null;
    expect(this.#isArchived, 'an archive is half saved').toBe(archives.includes('carried_out'));
    expect(archives, 'an archive was replaced').not.toContain('replaced');
    if (wasArchived) expect([this.#isArchived, this.#state], 'an archived session changed').toEqual([true, before]);
    if (!this.#isArchived) return;
    expect(this.world.running, 'an archived session still works').toEqual([]);
    expect(['provisioning', 'running'], 'an archived session still works').not.toContain(this.#state);
  }

  async #restart(answers: number): Promise<void> {
    const { world } = this;
    const [before, kept] = [this.#state, world.kept];
    if (this.#case.agentsFinishMeanwhile) world.finishFollowedAgents();
    world.answersLeft = answers;
    world.startNightdokk();
    await world.workInBackground();
    this.#check();
    if (answers === 0) {
      for (let minute = 0; minute < 3; minute += 1) {
        world.pass(MINUTE);
        await world.workInBackground();
        await world.runJobs();
      }
      expect([world.state, world.kept], 'changed before the recovery').toEqual([before, kept]);
    }
    world.answersLeft = Infinity;
  }

  #checkAnswer({ name, error, isDone, failures }: Worker): void {
    if (error !== null) expect(error, `${name} broke`).toSatisfy(isExpected);
    if (!CLOSING.includes(name as Action) || !isDone || this.#state === null) return;
    if (error === null) {
      expect([...this.world.saved('cancel'), ...this.world.saved('archive')], `an accepted ${name} was not saved`).not.toEqual([]);
    } else if (error instanceof SessionArchivedError) {
      expect([name, this.#isArchived], 'refused without an archive').toEqual(['cancel', true]);
    } else if (error instanceof InvalidTransitionError) {
      expect(name, 'an archive was refused').toBe('cancel');
      expect(ENDED, 'a cancel was refused').toContain(this.#state);
    } else {
      expect(error, `${name} was refused`).toSatisfy(isRefused);
      expect(failures, `${name} was refused although nothing failed`).toBeGreaterThan(0);
    }
  }

  async #checkNothingWaitsForEver(): Promise<void> {
    const { world } = this;
    for (let hour = 0; hour < 5; hour += 1) {
      world.pass(HOUR);
      world.limits.signIns.tryAgain('codex');
      await world.workInBackground();
      this.#check();
      await world.runJobs();
      this.#check();
    }
    if (!this.#isArchived) expect([null, 'waiting_input', ...ENDED], 'a session stays for ever').toContain(this.#state);
    expect(world.kept, 'a container is left').toEqual([]);
    expect(this.#isClosingWaiting, 'a cancel or an archive waits for ever').toBe(false);
    expect(world.isEndWaiting, 'an end waits for ever').toBe(false);
    const accepted = this.#workers.filter(({ name, isDone, error }) => name === 'reply' && isDone && error === null);
    expect(accepted.length, 'one question accepted two answers').toBeLessThanOrEqual(world.questions);
    this.#checkNothingIsLost();
    if (this.#isUndisturbed()) this.#checkTheWorkIsDone();
    if (this.#state !== 'waiting_input' || this.#isArchived) return;
    await ACTIONS.cancel(world);
    await world.runJobs();
    this.#check();
    expect(this.#state, 'a cancel ends a question').toBe('cancelled');
  }

  #isUndisturbed(): boolean {
    const { output = FINISHED, failures = [] } = this.#case;
    return output === FINISHED && failures.length === 0 && !this.turns.hasStopped;
  }

  #isClosed(): boolean {
    return this.#case.actions.some((name) => CLOSING.includes(name));
  }

  #checkNothingIsLost(): void {
    const { situation, failures = [] } = this.#case;
    if (this.#isClosed() || failures.some(({ call, outcome }) => call !== 'read a line' || outcome !== 'refused')) return;
    const { world } = this;
    expect(world.questions, 'a question of the agent was lost').toBe(world.printed.filter((line) => line === 'wait').length);
    if (!world.printed.includes('quota')) return;
    expect(world.wasPausedForALimit, 'a limit of the agent was lost').toBe(true);
    if (situation === 'new' || situation === 'running') expect(this.#state, 'work goes on after a limit').toBe('completed');
  }

  #checkTheWorkIsDone(): void {
    const { situation, actions } = this.#case;
    const launches = ['new', 'running', 'done'].includes(situation) ? 1 : 2;
    expect(this.world.launched, 'a task was started again').toBeLessThanOrEqual(launches);
    const isOnlyReply = situation === 'waiting' && actions.filter((name) => name === 'reply').length === 1 && !this.#isClosed();
    const accepted = isOnlyReply ? ['start', 'reply'] : ['start'];
    const refused = this.#workers.filter(({ name, error }) => accepted.includes(name) && error !== null);
    expect(
      refused.map(({ name }) => `${name} was refused`),
      'healthy work is accepted',
    ).toEqual([]);
    if (this.#isClosed()) return;
    if (situation === 'stalled') {
      if (!actions.includes('read log')) expect(this.#state, 'a stalled session is stopped').toBe('failed');
      return;
    }
    const isUnanswered = situation === 'waiting' && !actions.includes('reply');
    expect(this.#state, 'a healthy session ends well').toBe(isUnanswered ? 'waiting_input' : 'completed');
  }
}

export async function tryCase(tried: Case, newDatabase: () => Database): Promise<Turns> {
  const database = newDatabase();
  const trial = new Trial(tried, database);
  vi.stubGlobal('setInterval', (giveUp: () => void) => trial.turns.startWaiting(giveUp));
  vi.stubGlobal('clearInterval', (wait: TimedWait) => trial.turns.endWaiting(wait));
  try {
    await trial.run();
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    throw new Error(`${message}\n${JSON.stringify(tried)}\n${trial.turns.trace.join('\n')}`, { cause: error });
  } finally {
    vi.unstubAllGlobals();
    database.close();
  }
  return trial.turns;
}
