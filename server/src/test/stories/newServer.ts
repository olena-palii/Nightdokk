import path from 'node:path';
import process from 'node:process';
import { setImmediate as nextTurn } from 'node:timers/promises';
import { Gzip } from 'node:zlib';
import { onTestFinished, vi } from 'vitest';
import { type Spawn, spawnWith } from '../../app/background.ts';
import { ServerStartGate } from '../../app/startGate.ts';
import type { Executor, Executors, ExecutorsForRecovery } from '../../core/executor.ts';
import { flagsFromEnv } from '../../core/flags.ts';
import type { Log } from '../../core/log.ts';
import type { Database } from '../../database/database.ts';
import { openDatabase } from '../../database/openDatabase.ts';
import { joinServer } from '../../start/server.ts';
import { PRETEND_COMMIT, pretendCodeIn } from '../pretendCode.ts';
import type { PretendParts, StoryServer } from './playStory.ts';
import type { PretendClock } from './pretendParts.ts';

const QUIET_TURNS = 5;
const LOOK_OF_A_STREAM_MS = 250;

class PretendPauses {
  readonly #clock: PretendClock;
  #waiting: { readonly until: number; readonly goOn: () => void }[] = [];

  constructor(clock: PretendClock) {
    this.#clock = clock;
  }

  readonly now = (): number => this.#clock.awakeSeconds() * 1000;

  readonly pause = (milliseconds: number): Promise<void> =>
    new Promise((goOn) => this.#waiting.push({ until: this.now() + milliseconds, goOn }));

  letGo(): void {
    const isOver = ({ until }: { until: number }): boolean => until <= this.now();
    const over = this.#waiting.filter(isOver);
    this.#waiting = this.#waiting.filter((each) => !isOver(each));
    for (const { goOn } of over) goOn();
  }
}

class MortalExecutor implements Executors, ExecutorsForRecovery {
  readonly #executor: Executor;
  #isDead = false;

  constructor(executor: Executor) {
    const dies = <Port extends object>(port: Port): Port =>
      new Proxy(port, {
        get: (target, name) => {
          const call: unknown = Reflect.get(target, name);
          if (typeof call !== 'function') return call;
          return (...given: unknown[]): unknown => (this.#isDead ? new Promise(() => undefined) : Reflect.apply(call, target, given));
        },
      });
    const ports = Object.entries(executor).map(([name, port]: [string, object]) => [name, dies(port)]);
    this.#executor = Object.fromEntries(ports) as Executor;
  }

  of(): Executor {
    return this.#executor;
  }

  beforeRecovery(): Executor {
    return this.#executor;
  }

  die(): void {
    this.#isDead = true;
  }
}

class WorkInTurn {
  readonly #waiting: (() => void)[] = [];
  readonly #log: Log;

  constructor(log: Log) {
    this.#log = log;
  }

  readonly spawn: Spawn = (work, failure) => void this.#waiting.push(() => spawnWith(this.#log)(work, failure));

  beginNext(): boolean {
    const next = this.#waiting.shift();
    next?.();
    return next !== undefined;
  }
}

interface JobOfRound {
  isBusy: boolean;
  readonly work: () => void | Promise<void>;
}

class JobsInTurn {
  readonly #jobs: readonly JobOfRound[];
  #waiting: JobOfRound[] = [];

  constructor(jobs: readonly JobOfRound['work'][]) {
    this.#jobs = jobs.map((work) => ({ isBusy: false, work }));
  }

  readonly startRound = (): void => {
    this.#waiting = this.#jobs.filter(({ isBusy }) => !isBusy);
  };

  beginNext(): boolean {
    const next = this.#waiting.shift();
    if (next === undefined) return false;
    next.isBusy = true;
    void Promise.resolve(next.work()).finally(() => (next.isBusy = false));
    return true;
  }
}

class WorkThatNodeDoesNotList {
  #underWay = 0;

  constructor(database: Database) {
    const copy = database.backupTo.bind(database);
    vi.spyOn(database, 'backupTo').mockImplementation(async (file) => {
      this.#underWay += 1;
      await copy(file).finally(() => (this.#underWay -= 1));
    });
    const begin = (): void => void (this.#underWay += 1);
    const end = (): void => void (this.#underWay -= 1);
    const compress = Reflect.get(Gzip.prototype, '_transform');
    Gzip.prototype._transform = function (chunk, encoding, done) {
      begin();
      compress.call(this, chunk, encoding, (...result) => {
        end();
        done(...result);
      });
    };
    onTestFinished(() => void (Gzip.prototype._transform = compress));
  }

  get isUnderWay(): boolean {
    return this.#underWay > 0;
  }
}

const worksOnFiles = (): boolean => process.getActiveResourcesInfo().some((name) => /^(FS|CloseReq)/i.test(name));

async function untilNothingHappens(unlisted: WorkThatNodeDoesNotList): Promise<void> {
  for (let quiet = 0; quiet < QUIET_TURNS; quiet = unlisted.isUnderWay || worksOnFiles() ? 0 : quiet + 1) await nextTurn();
}

function partsOf({ folder, home, clock, connection, providers }: PretendParts, executors: MortalExecutor, pauses: PretendPauses) {
  const log = { info: vi.fn(), warning: vi.fn(), error: vi.fn(), beQuiet: vi.fn() };
  return {
    open: openDatabase(path.join(folder, 'story.db')),
    backups: path.join(folder, 'backups'),
    data: folder,
    home,
    code: folder,
    commit: PRETEND_COMMIT,
    stopping: new AbortController().signal,
    network: { homeAddress: () => Promise.reject(new Error('A story has no home network')) },
    flags: flagsFromEnv({}),
    image: 'story-image',
    startId: '',
    logsRequests: false,
    holdAwake: () => undefined,
    environment: {},
    clock,
    connection,
    providers,
    starts: new ServerStartGate(),
    agentPauses: pauses,
    readerPause: pauses.pause,
    keepExecutor: () => ({ executors, codeIn: pretendCodeIn, keep: () => Promise.resolve(), ready: Promise.resolve() }),
    log,
  };
}

export const serverPartsOf = (given: PretendParts) =>
  partsOf(given, new MortalExecutor(given.executor.of()), new PretendPauses(given.clock));

export async function startNewServer(given: PretendParts, environment: Readonly<Record<string, string>> = {}) {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  onTestFinished(() => void vi.useRealTimers());
  const pauses = new PretendPauses(given.clock);
  const executors = new MortalExecutor(given.executor.of());
  const ownList = { NIGHTDOKK_FORBIDDEN_PHRASES: path.join(given.folder, 'no-phrases.txt') };
  const parts = { ...partsOf(given, executors, pauses), environment: { ...ownList, ...environment } };
  parts.open.database.runScript('PRAGMA synchronous = OFF');
  const work = new WorkInTurn(parts.log);
  const unlisted = new WorkThatNodeDoesNotList(parts.open.database);
  const going = new AbortController().signal;
  const { api, loop, homeProject, beside, github } = joinServer({ ...parts, spawn: work.spawn, stopping: going });
  const afterFirstLook = new AbortController();
  const round = new JobsInTurn([
    () => loop.runDue(going),
    ...github.map((job) => () => job.tick(going)),
    () => beside.resourceUsage.sample(),
    () => beside.keepAwake.tick(),
    () => beside.keepChecking.tick(),
    () => beside.limitReader.tick(going),
  ]);
  const becomeQuiet = async (): Promise<void> => {
    pauses.letGo();
    const settle = async (): Promise<void> => {
      do await untilNothingHappens(unlisted);
      while (round.beginNext() || work.beginNext());
    };
    await settle();
    vi.advanceTimersByTime(LOOK_OF_A_STREAM_MS);
    await settle();
  };
  void homeProject.run(going);
  void loop.run(afterFirstLook.signal);
  await loop.firstLook;
  afterFirstLook.abort();
  await becomeQuiet();
  const server: StoryServer = {
    call: async (method, address, body) => {
      const isForm = body instanceof FormData;
      const headers: Record<string, string> = body === undefined || body === null || isForm ? {} : { 'content-type': 'application/json' };
      const sent = body === undefined || body === null ? null : isForm ? body : JSON.stringify(body);
      return await api.fetch(new Request(`http://127.0.0.1${address}`, { method, headers, body: sent }));
    },
    startRound: round.startRound,
    becomeQuiet,
    kill: () => {
      executors.die();
      parts.open.close();
      return Promise.resolve();
    },
  };
  return { ...server, api, starts: parts.starts, database: parts.open.database, log: parts.log };
}
