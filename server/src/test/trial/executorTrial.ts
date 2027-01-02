import { randomUUID } from 'node:crypto';
import { mkdirSync, rmSync } from 'node:fs';
import path from 'node:path';
import process, { env, kill } from 'node:process';
import { setTimeout as wait } from 'node:timers/promises';
import { parseArgs } from 'node:util';
import { SystemClock } from '../../app/systemClock.ts';
import { keepExecutor } from '../../executor/keptExecutor.ts';
import { startExecutor, type StartedExecutor } from '../../executor/startExecutor.ts';
import { WatchedExecutors } from '../connections.ts';
import { EXECUTOR_PROGRAM } from '../executorProgram.ts';
import { type Agent, Agents } from './agents.ts';
import { isRunning, ownFolder } from './ownFolder.ts';
import { freeMemoryMb, OwnPodman } from './ownPodman.ts';
import type { Work } from './pretendAgent.ts';
import { Report } from './report.ts';

const QUIET: Work = { lines: 600, seconds: 300, size: 100, exitCode: 0 };
const LOUD: Work = { lines: 6000, seconds: 300, size: 1000, exitCode: 3 };
const STUBBORN: Work = { ...QUIET, isStubborn: true };
const BURST: Work = { lines: 80_000, seconds: 0, size: 100, exitCode: 0 };
const FEWEST = 5;
const STARTING_AT_ONCE = 4;
const LEAST_FREE_MB = 1000;

function worksOf(agents: number): Work[] {
  if (!Number.isInteger(agents) || agents < FEWEST) throw new Error(`The trial needs at least ${String(FEWEST)} agents`);
  const loud = Array<Work>(Math.ceil(agents / 5)).fill(LOUD);
  const stubborn = Array<Work>(Math.ceil(agents / 7)).fill(STUBBORN);
  return [...loud, ...stubborn, ...Array<Work>(agents - loud.length - stubborn.length).fill(QUIET)];
}

const { values: options } = parseArgs({ options: { agents: { type: 'string', default: '10' } } });
const WORKS = worksOf(Number(options.agents));

class ExecutorTrial {
  readonly #report = new Report();
  readonly #folder = ownFolder();
  readonly #data = path.join(this.#folder, 'data');
  readonly #podman = new OwnPodman(this.#data);
  readonly #executors = new WatchedExecutors(() => true);
  readonly #ports = this.#executors.of(EXECUTOR_PROGRAM.node);
  readonly #agents = new Agents(this.#ports, this.#data, this.#report);
  readonly #started: StartedExecutor[] = [];
  readonly #stop = new AbortController();
  readonly #enough = new AbortController();
  #isComplete = false;
  #leastFree = Number.POSITIVE_INFINITY;
  readonly #broken = Promise.withResolvers<never>();

  async run(): Promise<boolean> {
    const others = this.#podman.othersRunning();
    this.#clearEarlier();
    process.once('SIGINT', () => this.#broken.reject(new Error('You stopped it')));
    const kept = this.#keep();
    try {
      await this.#executors.connected(1);
      const looking = this.#lookAllTheTime();
      await Promise.race([this.#scenes(), this.#broken.promise]);
      this.#isComplete = true;
      this.#enough.abort();
      await looking;
    } catch (error) {
      this.#report.check(false, '', `the trial could not go on: ${String(error)}`);
      console.error(error);
    } finally {
      this.#enough.abort();
      await this.#end(kept);
    }
    const now = new Set(this.#podman.othersRunning());
    this.#report.say(
      `${String(others.filter((id) => now.has(id)).length)} of ${String(others.length)} containers of others are still there`,
    );
    return this.#report.end();
  }

  #clearEarlier(): void {
    const left = [...this.#podman.containers(), ...this.#podman.networks()];
    if (left.length > 0) this.#report.say(`An earlier trial was cut off. Removing its ${String(left.length)} containers and networks`);
    this.#podman.remove();
    rmSync(this.#data, { recursive: true, force: true });
    mkdirSync(this.#data);
  }

  #keep(): Promise<void> {
    const say = (text: string): void => this.#report.say(`(server) ${text}`);
    const log = { info: say, warning: say, error: (text: string) => say(text) };
    const start = async (signal: AbortSignal): Promise<StartedExecutor> => {
      const executor = await startExecutor({ ...EXECUTOR_PROGRAM, data: this.#data }, signal);
      this.#started.push(executor);
      return executor;
    };
    const node = { id: EXECUTOR_PROGRAM.node, start, folders: () => [], executors: this.#executors, clock: new SystemClock(), log };
    return keepExecutor(node, this.#stop.signal);
  }

  async #lookAllTheTime(): Promise<void> {
    const { signal } = this.#enough;
    const { containers, projects } = this.#ports;
    const often = async (kind: string, pause: number, ask: () => Promise<unknown>): Promise<void> => {
      while (!signal.aborted) {
        await this.#report.timed(kind, ask).catch(() => undefined);
        await wait(pause);
      }
    };
    await Promise.all([
      often('look at a folder', 200, () => projects.lookAt(this.#data)),
      often('list the containers', 2000, () => containers.list()),
      often('measure the load', 10_000, () => containers.load()),
      this.#guardMemory(),
    ]);
  }

  async #guardMemory(): Promise<void> {
    while (!this.#enough.signal.aborted) {
      const free = await freeMemoryMb();
      this.#leastFree = Math.min(this.#leastFree, free);
      if (free < LEAST_FREE_MB) this.#broken.reject(new Error(`only ${String(free)} MB of memory are free for containers`));
      await wait(1000);
    }
  }

  async #begin(works: readonly Work[]): Promise<Agent[]> {
    const agents: Agent[] = [];
    for (let from = 0; from < works.length; from += STARTING_AT_ONCE) {
      const wave = works.slice(from, from + STARTING_AT_ONCE);
      agents.push(...(await Promise.all(wave.map((work) => this.#agents.begin(work)))));
    }
    return agents;
  }

  async #scenes(): Promise<void> {
    const report = this.#report;
    report.say(`Starting ${String(WORKS.length)} agents, ${String(STARTING_AT_ONCE)} at a time`);
    const agents = await this.#begin(WORKS);
    await this.#checkRunning(agents, 'after the start');
    const cancels = agents.map(() => new AbortController());
    const reading = agents.map((agent, index) =>
      this.#agents.follow(agent, AbortSignal.any([this.#enough.signal, ...(cancels[index] ? [cancels[index].signal] : [])])),
    );
    await wait(5000);
    const cancelled = [LOUD, STUBBORN, QUIET]
      .map((work) => WORKS.indexOf(work))
      .map((index) => ({ agent: agents[index], cancel: cancels[index] }));
    await this.#cancelWhileWorking(cancelled);
    const left = agents.filter((agent) => cancelled.every((each) => each.agent !== agent));
    await this.#cancelWhileStarting();
    await this.#killExecutor(left);
    await this.#freezeExecutor(left);
    report.say('Waiting until the agents have finished');
    await Promise.all(reading);
    await this.#checkFinished(left);
    for (const { container } of left) await report.timed('discard a container', () => this.#agents.containers.discard(container));
    await this.#printMuchAtOnce();
    await this.#agents.containers.removeAbandonedNetworks();
    const listed = await this.#agents.containers.list();
    report.check(
      listed.length === 0,
      'the executor lists no container any more',
      `the executor still lists ${String(listed.length)} containers`,
    );
  }

  async #checkRunning(agents: readonly Agent[], when: string): Promise<void> {
    const found = new Map((await this.#agents.containers.list()).map((each) => [each.id, each]));
    const gone = agents.filter(({ container }) => found.get(container)?.running !== true);
    const lost = agents.filter(({ container }) => found.get(container)?.network_open !== true);
    this.#report.check(
      gone.length === 0,
      `all ${String(agents.length)} agents work ${when}`,
      `${String(gone.length)} agents do not work ${when}`,
    );
    this.#report.check(lost.length === 0, `each has its network ${when}`, `${String(lost.length)} agents have no network ${when}`);
  }

  async #printMuchAtOnce(): Promise<void> {
    this.#report.say('One agent prints 80,000 lines at once, next to a quiet one');
    const short: Work = { ...QUIET, lines: 20, seconds: 20 };
    const agents = await this.#begin([short, BURST]);
    const signal = AbortSignal.any([this.#enough.signal, AbortSignal.timeout(60_000)]);
    const isOver = await Promise.all(agents.map((agent) => this.#agents.follow(agent, signal).then(() => !signal.aborted)));
    if (this.#enough.signal.aborted) return;
    const endless = isOver.filter((each) => !each).length;
    this.#report.check(endless === 0, 'the reading of both ended', `${String(endless)} readings did not end within a minute`);
    const lost = agents.filter(({ work, seen, mistakes }) => seen !== work.lines || mistakes.length > 0);
    const arrived = agents.map(({ work, arrived: lines }) => `${String(lines)} of ${String(work.lines)}`).join(' and ');
    this.#report.check(lost.length === 0, 'all lines of both arrived', `lines were lost: ${arrived} arrived`);
    for (const { container } of agents) await this.#agents.containers.discard(container);
  }

  async #cancelWhileWorking(cancelled: readonly { agent: Agent | undefined; cancel: AbortController | undefined }[]): Promise<void> {
    this.#report.say('Cancelling a loud, a stubborn and a quiet agent while they work');
    const { containers } = this.#agents;
    await Promise.all(
      cancelled.map(async ({ agent, cancel }) => {
        if (agent === undefined) throw new Error('There is no such agent');
        cancel?.abort();
        await this.#report.timed('stop a container', () => containers.stop(agent.container));
        await this.#report.timed('discard a container', () => containers.discard(agent.container));
      }),
    );
    const listed = new Set((await containers.list()).map(({ id }) => id));
    const left = cancelled.filter(({ agent }) => agent !== undefined && listed.has(agent.container));
    this.#report.check(left.length === 0, 'the cancelled agents are gone', `${String(left.length)} cancelled agents are still there`);
  }

  async #cancelWhileStarting(): Promise<void> {
    this.#report.say('Cancelling four agents in the middle of their start');
    const { containers } = this.#agents;
    const cancelled = await Promise.all(
      [0, 50, 150, 400].map(async (pause) => {
        const container = await this.#agents.create(QUIET);
        const starting = containers.start(container).catch(() => undefined);
        await wait(pause);
        await containers.discard(container).catch((error: unknown) => this.#report.say(`(a first discard failed: ${String(error)})`));
        await starting;
        await containers.discard(container);
        return container;
      }),
    );
    const listed = new Set((await containers.list()).map(({ id }) => id));
    const left = cancelled.filter((container) => listed.has(container));
    this.#report.check(
      left.length === 0,
      'no cancelled start left a container',
      `${String(left.length)} cancelled starts left a container`,
    );
  }

  async #killExecutor(agents: readonly Agent[]): Promise<void> {
    this.#report.say('Killing the executor while it makes four containers');
    const attempts = [0, 300, 800, 1500].map((pause) => ({ pause, attempt: randomUUID() }));
    const making = attempts.map(async ({ pause, attempt }) => {
      await wait(1500 - pause);
      await this.#agents.create(QUIET, attempt).catch(() => undefined);
    });
    await wait(1600);
    await this.#restart('SIGKILL', 'a kill of the executor');
    await Promise.all(making);
    const { containers } = this.#agents;
    await containers.removeAbandonedNetworks();
    const mine = new Set<string | null>(attempts.map(({ attempt }) => attempt));
    const found = (await containers.list()).filter(({ attempt }) => mine.has(attempt));
    this.#report.say(`${String(found.length)} of the four containers were made. Discarding them`);
    const started = found.filter((each) => each.started);
    this.#report.check(started.length === 0, 'none of them was started', `${String(started.length)} containers started without an order`);
    for (const { id } of found) await containers.discard(id);
    await this.#checkRunning(agents, 'after a kill of the executor');
  }

  async #freezeExecutor(agents: readonly Agent[]): Promise<void> {
    this.#report.say('Freezing the executor. The server should notice after about a minute and end it half a minute later');
    await this.#restart('SIGSTOP', 'a freeze of the executor');
    await this.#checkRunning(agents, 'after a freeze of the executor');
  }

  async #restart(signal: NodeJS.Signals, what: string): Promise<void> {
    const before = this.#executors.count;
    const pid = this.#started.at(-1)?.pid;
    if (pid === undefined) throw new Error('The executor has no process');
    kill(pid, signal);
    await this.#report.timed(`work again after ${what}`, () => this.#executors.connected(before + 1));
    this.#report.check(!isRunning(pid), 'the old executor has ended', `the old executor ${String(pid)} still runs`);
  }

  async #checkFinished(agents: readonly Agent[]): Promise<void> {
    const { containers } = this.#agents;
    const wrong: string[] = [];
    for (const { container, work, seen, mistakes } of agents) {
      const { running, exit_code: code } = await containers.inspect(container);
      const name = container.slice(0, 12);
      if (running || code !== work.exitCode) wrong.push(`${name} ended with ${String(code)}, not ${String(work.exitCode)}`);
      if (seen !== work.lines) wrong.push(`${name} wrote ${String(work.lines)} lines, and ${String(seen)} arrived`);
      if (mistakes.length > 0) wrong.push(`${name}: ${String(mistakes.length)} wrong lines, first ${mistakes[0] ?? ''}`);
      await this.#report.timed('release a network', () => containers.releaseNetwork(container));
    }
    const lines = agents.reduce((sum, { seen }) => sum + seen, 0);
    const resumed = agents.reduce((sum, agent) => sum + agent.resumed, 0);
    this.#report.check(
      wrong.length === 0,
      `all ${String(lines)} lines arrived once and in order, although the reading broke off ${String(resumed)} times`,
      wrong.join('; '),
    );
  }

  async #end(kept: Promise<void>): Promise<void> {
    this.#report.say('Stopping the executor');
    this.#stop.abort();
    await this.#report.timed('stop the executor', () => kept);
    const running = this.#started.filter(({ pid }) => isRunning(pid));
    this.#report.check(running.length === 0, 'no executor runs any more', `${String(running.length)} executors still run`);
    const left = [...this.#podman.containers(), ...this.#podman.networks()];
    if (this.#isComplete) this.#report.check(left.length === 0, 'no container and no network is left', `left over: ${left.join(', ')}`);
    else this.#report.say(`Removing the ${String(left.length)} containers and networks of the broken trial`);
    this.#report.say(`At least ${String(this.#leastFree)} MB of memory were free for containers`);
    this.#podman.remove();
    rmSync(this.#folder, { recursive: true, force: true });
  }
}

env.NIGHTDOKK_SESSION_CPUS = '1';
env.NIGHTDOKK_SESSION_MEMORY_MB = '512';
process.exitCode = (await new ExecutorTrial().run()) ? 0 : 1;
