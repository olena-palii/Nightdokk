import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync } from 'node:fs';
import path from 'node:path';
import process, { env } from 'node:process';
import { setTimeout as wait } from 'node:timers/promises';
import { parseArgs } from 'node:util';
import { gunzipSync } from 'node:zlib';
import type { Session } from '../../core/session.ts';
import { TERMINAL_STATES } from '../../core/stateMachine.ts';
import { onPath } from '../onPath.ts';
import { GuardedPodman } from './guardedPodman.ts';
import { ownFolder } from './ownFolder.ts';
import { freeMemoryMb, OwnPodman } from './ownPodman.ts';
import { numberIn, type Work } from './pretendAgent.ts';
import { Report } from './report.ts';
import { ServerProcess } from './trialProcess.ts';
import { promptOf } from './trialProvider.ts';

const QUIET: Work = { lines: 600, seconds: 300, size: 100, exitCode: 0 };
const LOUD: Work = { lines: 6000, seconds: 300, size: 1000, exitCode: 0 };
const STUBBORN: Work = { ...QUIET, isStubborn: true };
const STARTING_AT_ONCE = 4;
const LEAST_FREE_MB = 1000;
const STOP_SECONDS = 20;
const GRACE_SECONDS = 5;

const { values: options } = parseArgs({ options: { agents: { type: 'string', default: '10' } } });

function processesWith(folder: string): string[] {
  const all = execFileSync('/bin/ps', ['-axo', 'pid=,command='], { encoding: 'utf8' }).split('\n');
  return all.filter((line) => line.includes(folder)).map((line) => line.trim().slice(0, 150));
}

interface Started {
  readonly id: string;
  readonly work: Work;
}

class ServerTrial {
  readonly #report = new Report();
  readonly #folder = ownFolder();
  readonly #data = path.join(this.#folder, 'server-data');
  readonly #home = path.join(this.#folder, 'project');
  readonly #logFile = path.join(this.#folder, 'server.log');
  readonly #own = new OwnPodman(this.#data);
  readonly #podman = new GuardedPodman(this.#folder);
  readonly #server = new ServerProcess({
    data: this.#data,
    home: this.#home,
    logFile: this.#logFile,
    stopSeconds: STOP_SECONDS,
    podman: this.#podman,
  });
  readonly #enough = new AbortController();
  readonly #broken = Promise.withResolvers<never>();
  readonly #others = this.#own.othersRunning();
  #project = '';
  #looked = '';
  #unanswered = 0;
  #leastFree = Number.POSITIVE_INFINITY;
  #isComplete = false;

  async run(): Promise<boolean> {
    this.#prepare();
    process.once('SIGINT', () => this.#broken.reject(new Error('You stopped it')));
    const looking = this.#lookAllTheTime();
    try {
      await Promise.race([this.#scenes(), this.#broken.promise]);
      this.#isComplete = true;
    } catch (error) {
      this.#report.check(false, '', `the trial could not go on: ${String(error)}`);
    } finally {
      this.#enough.abort();
      await looking;
      await this.#end();
    }
    return this.#report.end();
  }

  #prepare(): void {
    this.#own.remove();
    for (const old of [this.#data, this.#home, this.#logFile]) rmSync(old, { recursive: true, force: true });
    mkdirSync(this.#data);
    mkdirSync(this.#home);
    const git = (...args: string[]): void =>
      void execFileSync(onPath('git'), ['-c', 'user.name=Trial', '-c', 'user.email=trial@example.invalid', ...args], {
        cwd: this.#home,
        stdio: 'pipe',
      });
    git('init', '--initial-branch=main');
    git('commit', '--allow-empty', '--message=Start');
  }

  async #scenes(): Promise<void> {
    await this.#server.start();
    await this.#until('the project is known', 20, async () => {
      this.#project = (await this.#server.ask<{ id: string }[]>('GET', '/api/projects'))[0]?.id ?? '';
      return this.#project !== '';
    });
    const count = Number(options.agents);
    const loud = Array<Work>(Math.ceil(count / 5)).fill(LOUD);
    const working = await this.#begin([...loud, ...Array<Work>(count - loud.length).fill(QUIET)]);
    await this.#cancelWhileStarting();
    await this.#killServer(working);
    await this.#killDuringCancel(working);
    await this.#stopInOrder(working);
    await this.#stopWhilePodmanHangs(working);
    await this.#finish(working);
  }

  async #begin(works: readonly Work[]): Promise<Started[]> {
    this.#report.say(`Starting ${String(works.length)} sessions, ${String(STARTING_AT_ONCE)} at a time`);
    const all: Started[] = [];
    for (let from = 0; from < works.length; from += STARTING_AT_ONCE) {
      const wave = await Promise.all(works.slice(from, from + STARTING_AT_ONCE).map((work) => this.#create(work)));
      all.push(...wave);
      const isStarted = async (): Promise<boolean> =>
        (await this.#statesOf(wave)).every((state) => state !== 'queued' && state !== 'provisioning');
      await this.#until('the sessions work', 120, isStarted);
    }
    this.#looked = all[0]?.id ?? '';
    await this.#checkWorking(all, 'after the start');
    return all;
  }

  async #create(work: Work): Promise<Started> {
    const wanted = { project_id: this.#project, title: 'Trial', provider: 'codex', agent: 'coder', prompt: promptOf(work) };
    const { id } = await this.#report.timed('create a session', () => this.#server.ask<Session>('POST', '/api/sessions', wanted));
    return { id, work };
  }

  async #cancelWhileStarting(): Promise<void> {
    this.#report.say('Cancelling four sessions in the middle of their start');
    const cancelled = await Promise.all(
      [0, 500, 1500, 4000].map(async (pause) => {
        const session = await this.#create(QUIET);
        await wait(pause);
        await this.#cancel(session);
        return session;
      }),
    );
    await this.#checkCancelled(cancelled, 'the sessions cancelled during their start are over, and no agent of them is left');
  }

  async #killServer(working: readonly Started[]): Promise<void> {
    this.#report.say('Killing the server while the agents work, and starting it again');
    await this.#server.kill('SIGKILL');
    await wait(3000);
    await this.#report.timed('start the server again', () => this.#server.start());
    await this.#checkWorking(working, 'after a kill of the server');
  }

  async #killDuringCancel(working: readonly Started[]): Promise<void> {
    const stubborn = await this.#begin(Array<Work>(3).fill(STUBBORN));
    this.#report.say('Cancelling three agents that ignore the stop, and killing the server one second later');
    await Promise.all(stubborn.map((session) => this.#cancel(session)));
    await wait(1000);
    await this.#server.kill('SIGKILL');
    await wait(500);
    const left = this.#agentsOf(stubborn);
    this.#report.say(`${String(left)} of the three agents still worked when the server was dead`);
    await this.#server.start();
    await this.#checkCancelled(stubborn, 'after the restart the cancelled agents were ended');
    await this.#checkWorking(working, 'after a kill during a cancel');
  }

  async #stopInOrder(working: readonly Started[]): Promise<void> {
    this.#report.say('Stopping the server in order while the agents work');
    await this.#stop('a stop while agents work');
    await this.#server.start();
    await this.#checkWorking(working, 'after a stop in order');
  }

  async #stopWhilePodmanHangs(working: readonly Started[]): Promise<void> {
    const [session] = await this.#begin([QUIET]);
    if (session === undefined) throw new Error('There is no session');
    this.#report.say('Podman hangs. Cancelling a session and stopping the server meanwhile');
    this.#podman.hang();
    await this.#cancel(session);
    await wait(1000);
    await this.#stop('a stop while Podman hangs');
    await this.#server.start();
    this.#report.say('The server runs again, and Podman still hangs');
    await wait(5000);
    await this.#report.timed('list the sessions, Podman hangs', () => this.#server.ask('GET', '/api/sessions'));
    this.#podman.goOn();
    await this.#checkCancelled([session], 'when Podman answers again, the cancelled agent is ended');
    await this.#checkWorking(working, 'after Podman hung');
  }

  async #finish(working: readonly Started[]): Promise<void> {
    this.#report.say('Waiting until the agents have finished');
    const isOver = async (): Promise<boolean> => (await this.#statesOf(working)).every((state) => TERMINAL_STATES.has(state));
    await this.#until('the sessions are over', 420, isOver);
    const states = await this.#statesOf(working);
    const other = states.filter((state) => state !== 'completed');
    this.#report.check(other.length === 0, `all ${String(states.length)} sessions are completed`, `other endings: ${other.join(', ')}`);
    await wait(5000);
    const wrong = working.flatMap(({ id, work }) => {
      const lines = this.#savedLines(id);
      const isRight = lines.length === work.lines && lines.every((line, index) => line === index + 1);
      return isRight ? [] : [`${String(lines.length)} of ${String(work.lines)}`];
    });
    const all = working.reduce((sum, { work }) => sum + work.lines, 0);
    this.#report.check(wrong.length === 0, `all ${String(all)} lines are saved once and in order`, `wrong saved logs: ${wrong.join(', ')}`);
  }

  async #stop(kind: string): Promise<void> {
    const from = performance.now();
    const code = await this.#server.kill('SIGTERM');
    const seconds = (performance.now() - from) / 1000;
    const limit = STOP_SECONDS + GRACE_SECONDS + 1;
    this.#report.check(
      seconds <= limit,
      `${kind} took ${seconds.toFixed(1)} s of at most ${String(limit)} s, exit code ${String(code)}`,
      `${kind} took ${seconds.toFixed(1)} s, more than ${String(limit)} s`,
    );
  }

  async #cancel({ id }: Started): Promise<void> {
    await this.#report.timed('cancel a session', () => this.#server.ask('POST', `/api/sessions/${id}/cancel`));
  }

  #agentsOf(sessions: readonly Started[]): number {
    return sessions.reduce((sum, { id }) => sum + this.#own.containersOf(id).length, 0);
  }

  async #checkCancelled(sessions: readonly Started[], right: string): Promise<void> {
    const isOver = async (): Promise<boolean> =>
      (await this.#statesOf(sessions)).every((state) => state === 'cancelled') && this.#agentsOf(sessions) === 0;
    const from = performance.now();
    const ended = await this.#until('', 90, isOver).then(
      () => true,
      () => false,
    );
    const states = await this.#statesOf(sessions);
    const seconds = ((performance.now() - from) / 1000).toFixed(0);
    this.#report.check(
      ended,
      `${right} (${seconds} s)`,
      `not ended after 90 s: ${states.join(', ')}, ${String(this.#agentsOf(sessions))} agents`,
    );
  }

  async #checkWorking(sessions: readonly Started[], when: string): Promise<void> {
    const states = await this.#statesOf(sessions);
    const other = states.filter((state) => state !== 'running' && state !== 'completed');
    this.#report.check(
      other.length === 0,
      `all ${String(states.length)} sessions go on ${when}`,
      `other states ${when}: ${other.join(', ')}`,
    );
  }

  async #statesOf(sessions: readonly Started[]): Promise<Session['state'][]> {
    const found = new Map((await this.#server.ask<Session[]>('GET', '/api/sessions')).map((each) => [each.id, each.state]));
    return sessions.map(({ id }) => found.get(id) ?? 'failed');
  }

  #savedLines(session: string): number[] {
    const file = path.join(this.#data, 'logs', session, 'stream.jsonl');
    const text = existsSync(file) ? readFileSync(file, 'utf8') : gunzipSync(readFileSync(`${file}.gz`)).toString();
    return text
      .split('\n')
      .map((line) => numberIn(`${line}\n`))
      .filter((number) => !Number.isNaN(number));
  }

  async #until(what: string, seconds: number, isSo: () => Promise<boolean>): Promise<void> {
    const end = performance.now() + seconds * 1000;
    while (!(await isSo())) {
      if (performance.now() > end) throw new Error(`Not within ${String(seconds)} s: ${what}`);
      await wait(250);
    }
  }

  async #lookAllTheTime(): Promise<void> {
    const { signal } = this.#enough;
    const often = async (kind: string, pause: number, url: () => string): Promise<void> => {
      while (!signal.aborted) {
        await wait(pause);
        if (!this.#server.isUp) continue;
        await this.#report
          .timed(kind, () => this.#server.ask('GET', url()))
          .catch(() => {
            if (this.#server.isUp) this.#unanswered += 1;
          });
      }
    };
    const guard = async (): Promise<void> => {
      while (!signal.aborted) {
        await wait(1000);
        const free = await freeMemoryMb();
        this.#leastFree = Math.min(this.#leastFree, free);
        if (free < LEAST_FREE_MB) this.#broken.reject(new Error(`only ${String(free)} MB of memory are free for containers`));
      }
    };
    await Promise.all([
      often('page: sessions', 200, () => '/api/sessions'),
      often('page: runs', 500, () => '/api/runs'),
      often('page: one session', 300, () => (this.#looked === '' ? '/api/health' : `/api/sessions/${this.#looked}`)),
      guard(),
    ]);
  }

  async #end(): Promise<void> {
    this.#podman.goOn();
    await this.#server.kill('SIGKILL');
    await wait(5000);
    const all = this.#own.containers();
    const running = all.filter((each) => each.endsWith('(running)'));
    if (this.#isComplete) {
      this.#report.check(running.length === 0, 'no container runs any more', `still running: ${running.join(', ')}`);
      this.#report.say(`${String(all.length)} stopped containers waited for the regular clean-up. Removing them`);
    } else this.#report.say(`Removing the ${String(all.length)} containers of the broken trial`);
    const processes = processesWith(this.#folder);
    this.#report.check(processes.length === 0, 'no process of the trial is left', `left processes: ${processes.join('; ')}`);
    this.#own.remove();
    this.#report.check(this.#unanswered === 0, 'the server answered every page', `${String(this.#unanswered)} requests had no good answer`);
    const now = new Set(this.#own.othersRunning());
    const same = this.#others.filter((id) => now.has(id)).length;
    this.#report.say(`${String(same)} of ${String(this.#others.length)} containers of others are still there`);
    this.#report.say(`At least ${String(this.#leastFree)} MB of memory were free for containers`);
    for (const complaint of this.#server.complaints) this.#report.say(`The server logged ${complaint.slice(0, 250)}`);
    if (this.#isComplete) rmSync(this.#folder, { recursive: true, force: true });
    else this.#report.say(`The server's log stays in ${this.#logFile}`);
  }
}

env['NIGHTDOKK_SESSION_CPUS'] = '1';
env['NIGHTDOKK_SESSION_MEMORY_MB'] = '512';
process.exitCode = (await new ServerTrial().run()) ? 0 : 1;
