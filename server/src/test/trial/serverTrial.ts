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
import { dataIn, endProcesses, newLogFile, ownFolder, processesWith } from './ownFolder.ts';
import { OwnPodman } from './ownPodman.ts';
import { lineOf, type Work } from './pretendAgent.ts';
import { Report } from './report.ts';
import { TrialEnd } from './trialEnd.ts';
import { ServerProcess } from './trialProcess.ts';
import { DONE, promptOf } from './trialProvider.ts';

const BUSY: Work = { lines: 231, seconds: 301, size: 1000, atOnce: 7, exitCode: 0 };
const STUBBORN: Work = { ...BUSY, isStubborn: true };
const STARTING_AT_ONCE = 4;
const STOP_SECONDS = 20;
const GRACE_SECONDS = 5;

const { values: options } = parseArgs({ options: { agents: { type: 'string', default: '10' } } });

const AGENTS = Number(options.agents);
if (!Number.isInteger(AGENTS) || AGENTS < 1) throw new Error('The trial needs at least one agent');

const wholeLog = (work: Work): string => Array.from({ length: work.lines }, (_, index) => lineOf(index + 1, work)).join('') + `${DONE}\n`;

interface Started {
  readonly id: string;
  readonly work: Work;
}

class ServerTrial {
  readonly #report = new Report();
  readonly #folder = ownFolder();
  readonly #data = dataIn(this.#folder, 'server');
  readonly #home = path.join(this.#folder, 'project');
  readonly #logFile = newLogFile();
  readonly #own = new OwnPodman(this.#data);
  readonly #podman = new GuardedPodman(this.#folder);
  readonly #server = new ServerProcess({
    data: this.#data,
    home: this.#home,
    logFile: this.#logFile,
    stopSeconds: STOP_SECONDS,
    podman: this.#podman,
  });
  readonly #trialEnd = new TrialEnd();
  readonly #others = this.#own.othersRunning();
  #project = '';
  #looked = '';
  readonly #unanswered: string[] = [];
  #isComplete = false;

  async run(): Promise<boolean> {
    this.#prepare();
    const looking = this.#lookAllTheTime();
    try {
      await this.#trialEnd.whole(this.#scenes());
      this.#isComplete = true;
    } catch (error) {
      this.#report.check(false, '', `the trial could not go on: ${String(error)}`);
    } finally {
      await this.#trialEnd.stopLooking(looking);
      await this.#end();
    }
    return this.#report.end();
  }

  #prepare(): void {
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
    const working = await this.#begin(Array<Work>(AGENTS).fill(BUSY));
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
        const session = await this.#create(BUSY);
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
    const left = await this.#agentsOf(stubborn);
    this.#report.check(
      left > 0,
      `${String(left)} of the three agents still worked when the server was dead`,
      'no agent worked any more when the server was killed',
    );
    await this.#server.start();
    await this.#checkCancelled(stubborn, 'after the restart the cancelled agents were ended');
    await this.#checkWorking(working, 'after a kill during a cancel');
  }

  async #stopInOrder(working: readonly Started[]): Promise<void> {
    this.#report.say('Stopping the server in order while the agents work');
    await this.#stop('a stop while agents work', [0]);
    await this.#server.start();
    await this.#checkWorking(working, 'after a stop in order');
  }

  async #stopWhilePodmanHangs(working: readonly Started[]): Promise<void> {
    const [session] = await this.#begin([BUSY]);
    if (session === undefined) throw new Error('There is no session');
    this.#report.say('Podman hangs. Cancelling a session and stopping the server meanwhile');
    this.#podman.hang();
    await this.#cancel(session);
    await wait(1000);
    await this.#stop('a stop while Podman hangs', [0, 3]);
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
      const saved = this.#savedLog(id);
      return saved === wholeLog(work) ? [] : [`${id} has ${String(saved.split('\n').length - 1)} lines for ${String(work.lines + 1)}`];
    });
    const all = working.reduce((sum, { work }) => sum + work.lines, 0);
    this.#report.check(wrong.length === 0, `all ${String(all)} lines are saved once and in order`, `wrong saved logs: ${wrong.join(', ')}`);
  }

  async #stop(kind: string, codes: readonly (number | null)[]): Promise<void> {
    const from = performance.now();
    const code = await this.#server.kill('SIGTERM');
    const seconds = (performance.now() - from) / 1000;
    const limit = STOP_SECONDS + GRACE_SECONDS + 1;
    this.#report.check(
      seconds <= limit && codes.includes(code),
      `${kind} took ${seconds.toFixed(1)} s of at most ${String(limit)} s, exit code ${String(code)}`,
      `${kind} took ${seconds.toFixed(1)} s of at most ${String(limit)} s, with the wrong exit code ${String(code)}, or too long`,
    );
  }

  async #cancel({ id }: Started): Promise<void> {
    await this.#report.timed('cancel a session', () => this.#server.ask('POST', `/api/sessions/${id}/cancel`));
  }

  async #agentsOf(sessions: readonly Started[]): Promise<number> {
    return (await Promise.all(sessions.map(({ id }) => this.#own.livingOf(id)))).flat().length;
  }

  async #checkCancelled(sessions: readonly Started[], right: string): Promise<void> {
    const isOver = async (): Promise<boolean> =>
      (await this.#statesOf(sessions)).every((state) => state === 'cancelled') && (await this.#agentsOf(sessions)) === 0;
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
      `not ended after 90 s: ${states.join(', ')}, ${String(await this.#agentsOf(sessions))} agents`,
    );
  }

  async #checkWorking(sessions: readonly Started[], when: string): Promise<void> {
    const states = await this.#statesOf(sessions);
    const other = states.filter((state) => state !== 'running');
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

  #savedLog(session: string): string {
    const file = path.join(this.#data, 'logs', session, 'stream.jsonl');
    return existsSync(file) ? readFileSync(file, 'utf8') : gunzipSync(readFileSync(`${file}.gz`)).toString();
  }

  async #until(what: string, seconds: number, isSo: () => Promise<boolean>): Promise<void> {
    const end = performance.now() + seconds * 1000;
    while (!(await isSo())) {
      if (performance.now() > end) throw new Error(`Not within ${String(seconds)} s: ${what}`);
      await wait(250);
    }
  }

  async #lookAllTheTime(): Promise<void> {
    const { signal } = this.#trialEnd;
    const often = async (kind: string, pause: number, url: () => string): Promise<void> => {
      while (!signal.aborted) {
        await wait(pause);
        if (!this.#server.isUp) continue;
        await this.#report
          .timed(kind, () => this.#server.ask('GET', url()))
          .catch((error: unknown) => {
            if (this.#server.isUp) this.#unanswered.push(this.#report.noAnswer(kind, error));
          });
      }
    };
    await Promise.all([
      often('page: sessions', 200, () => '/api/sessions'),
      often('page: runs', 500, () => '/api/runs'),
      often('page: one session', 300, () => (this.#looked === '' ? '/api/health' : `/api/sessions/${this.#looked}`)),
      this.#trialEnd.guardMemory(),
    ]);
  }

  async #end(): Promise<void> {
    this.#podman.goOn();
    await this.#server.close();
    const words = [`${this.#folder}/`, ...this.#own.ids()];
    const all = this.#own.containers();
    const living = this.#own.living();
    if (!this.#isComplete) this.#own.remove();
    const isLeft = (): Promise<boolean> => Promise.resolve(processesWith(words).length === 0);
    await this.#until('', 30, isLeft).catch(() => undefined);
    const processes = endProcesses(words).map(({ command }) => command);
    if (this.#isComplete) {
      this.#report.check(living.length === 0, 'no container runs any more', `still running: ${living.join(', ')}`);
      this.#report.say(`${String(all.length)} stopped containers waited for the regular clean-up. Removing them`);
      const networks = this.#own.networksWithoutContainer();
      this.#report.check(networks.length === 0, 'no network is left without its container', `left networks: ${networks.join(', ')}`);
    } else this.#report.say(`Removed the ${String(all.length)} containers of the broken trial`);
    this.#report.check(processes.length === 0, 'no process of the trial is left', `left processes: ${processes.join('; ')}`);
    this.#own.remove();
    this.#report.check(this.#unanswered.length === 0, 'the server answered every page', `no good answer: ${this.#unanswered.join('; ')}`);
    this.#report.others(this.#others, this.#own.othersRunning());
    this.#report.say(this.#trialEnd.leastFree);
    for (const complaint of this.#server.complaints) this.#report.say(`The server logged ${complaint.slice(0, 250)}`);
    const different = this.#server.complaints.filter((each) => each.includes('is not the same as what was read from it before'));
    this.#report.check(different.length === 0, 'no log differs from what was read live', different.join('; '));
    if (this.#isComplete) rmSync(this.#folder, { recursive: true, force: true });
    this.#report.say(`The server's log stays in ${this.#logFile}`);
  }
}

env['NIGHTDOKK_SESSION_CPUS'] = '1';
env['NIGHTDOKK_SESSION_MEMORY_MB'] = '512';
process.exitCode = (await new ServerTrial().run()) ? 0 : 1;
