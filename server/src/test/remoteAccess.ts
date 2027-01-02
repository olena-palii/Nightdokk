import { existsSync, mkdirSync, readdirSync, symlinkSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { onTestFinished, vi } from 'vitest';
import { createApi } from '../api/app.ts';
import { healthRoutes } from '../api/health.ts';
import { listen } from '../api/listen.ts';
import { ExpectedError } from '../core/errors.ts';
import { HomeNetworkSite } from '../features/network-site/site.ts';
import { installRemoteAccess } from '../features/remote-access/feature.ts';
import type { Pause } from '../features/remote-access/service.ts';
import { type Ask, askAt, IPAD, newLog, open, pretendClock } from './devices.ts';
import { emptyDatabase } from './storedSession.ts';

export const API = '/api/remote-access';
const HOUR_MS = 3_600_000;

function arrivals<T>() {
  const arrived: T[] = [];
  const waiting: ((value: T) => void)[] = [];
  return {
    push: (value: T): void => {
      const next = waiting.shift();
      if (next === undefined) arrived.push(value);
      else next(value);
    },
    next: (): Promise<T> => {
      const value = arrived.shift();
      return value === undefined ? new Promise((resolve) => waiting.push(resolve)) : Promise.resolve(value);
    },
  };
}

const originalOpen = Reflect.get(HomeNetworkSite.prototype, 'open');

function watchOpenings() {
  const ended = arrivals<true>();
  let tries = 0;
  const running = new Set<Promise<void>>();
  vi.spyOn(HomeNetworkSite.prototype, 'open').mockImplementation(async function (this: HomeNetworkSite, ...args) {
    tries += 1;
    const opening = originalOpen.apply(this, args);
    running.add(opening);
    try {
      await opening;
    } finally {
      running.delete(opening);
      ended.push(true);
    }
  });
  return { ended, running, count: () => tries };
}

function pretendPause() {
  const retries = arrivals<number>();
  const cleanups = arrivals<true>();
  const waiting = { retry: new Set<() => void>(), cleanup: new Set<() => void>() };
  const pause: Pause = (milliseconds, stopped) =>
    new Promise((resolve) => {
      const kind = milliseconds === HOUR_MS ? 'cleanup' : 'retry';
      stopped.addEventListener('abort', () => resolve(false));
      waiting[kind].add(() => resolve(!stopped.aborted));
      if (kind === 'cleanup') cleanups.push(true);
      else retries.push(milliseconds);
    });
  const pass = (kind: keyof typeof waiting): void => {
    const passed = [...waiting[kind]];
    waiting[kind].clear();
    for (const end of passed) end();
  };
  return { pause, retries, cleanups, pass };
}

export interface State {
  readonly enabled: boolean;
  readonly available: boolean;
  readonly problem: string | null;
  readonly unused_link: string | null;
  readonly on_this_computer: boolean;
  readonly devices: readonly { id: string; name: string; last_seen_at: string; this_device: boolean }[];
}

export interface Link {
  readonly device_id: string;
  readonly url: string;
}

export interface World {
  network: string | null;
  networkAfterBuild: string | null;
  buildProblem: string | null;
  building: Promise<void> | null;
  newerPages: string | null;
  builtSite: string | null;
  usualPort: number;
  passedMs: number;
}

const USUAL: World = {
  network: '127.0.0.1',
  networkAfterBuild: null,
  buildProblem: null,
  building: null,
  newerPages: null,
  builtSite: null,
  usualPort: 0,
  passedMs: 0,
};

export function writePages(folder: string, pages: Readonly<Record<string, string>>): string {
  mkdirSync(folder, { recursive: true });
  for (const [name, text] of Object.entries(pages)) writeFileSync(path.join(folder, name), text);
  return folder;
}

export const linkPage = (file: string, target: string): void => symlinkSync(target, file);

const aStream = (): Response =>
  new Response(new ReadableStream({ start: (controller) => controller.enqueue(new TextEncoder().encode('data: first\n\n')) }));

function thisComputer(port: number) {
  const ask = (method: string, where = '', { body, headers }: { body?: unknown; headers?: Ask['headers'] } = {}) =>
    askAt(port, `${API}${where}`, {
      method,
      headers: { 'Content-Type': 'application/json', ...headers },
      ...(body !== undefined && { body: JSON.stringify(body) }),
    });
  const state = async (): Promise<State> => JSON.parse((await ask('GET')).text) as State;
  const change = (enabled: boolean) => ask('PUT', '', { body: { enabled } });
  const newLink = async (): Promise<Link> => JSON.parse((await ask('POST', '/links')).text) as Link;
  const turnOn = async (): Promise<State> => {
    const { status, text } = await change(true);
    if (status !== 200) throw new Error(text);
    return JSON.parse(text) as State;
  };
  const connect = async (): Promise<ConnectedTablet> => {
    const visitor = visitorAt((await newLink()).url);
    const { status, headers } = await visitor.ask('POST', visitor.link);
    if (status !== 303) throw new Error(`The link answered ${String(status)}`);
    return visitorAt(visitor.url, (headers['set-cookie']?.[0] ?? '').split(';')[0]);
  };
  return { port, ask, state, change, newLink, turnOn, connect };
}

export async function startComputer(given: Partial<World> = {}, database = emptyDatabase()) {
  const world = { ...USUAL, ...given };
  const clock = pretendClock();
  clock.passedMs = world.passedMs;
  const log = newLog();
  const builds: string[] = [];
  const started = arrivals<true>();
  const openings = watchOpenings();
  const { pause, retries, cleanups, pass } = pretendPause();
  const slow = { asked: Promise.withResolvers<undefined>(), answer: Promise.withResolvers<undefined>() };
  const remote = installRemoteAccess({
    database,
    clock,
    log,
    pause,
    usualPort: world.usualPort,
    builtSite: world.builtSite,
    newerPages: () => world.newerPages,
    homeAddress: () => {
      if (world.network === null) throw new ExpectedError('no network');
      return world.network;
    },
    buildSite: async (folder) => {
      builds.push(folder);
      started.push(true);
      world.network = world.networkAfterBuild ?? world.network;
      writePages(folder, { 'index.html': 'the product', 'prototype.html': 'the prototype', 'own.js': 'own' });
      await world.building;
      return world.buildProblem;
    },
    api: () => ({
      fetch: async (request, env) => {
        const { pathname } = new URL(request.url);
        if (pathname === '/api/stream') return aStream();
        if (pathname !== '/api/slow') return app.fetch(request, env);
        slow.asked.resolve(undefined);
        await slow.answer.promise;
        return new Response('answered');
      },
    }),
  });
  const app = createApi({
    startId: 'this start',
    log,
    routes: [healthRoutes({ version: '1.2.3', flags: {} }), ...(remote.routes === null ? [] : [remote.routes])],
  });
  const local = await listen(app, 0);
  const jobs = new AbortController();
  let isRunning = true;
  const stop = async (waitMs = 0): Promise<void> => {
    if (!isRunning) return;
    isRunning = false;
    jobs.abort();
    await remote.stop(waitMs);
    await local.close(0);
  };
  onTestFinished(() => stop());
  remote.start();
  for (const job of remote.jobs) void job.run(jobs.signal);

  const here = thisComputer(local.port);
  const untilOpen = async (): Promise<State> => {
    pass('retry');
    for (;;) {
      const state = await here.state();
      if (state.available) return state;
      await openings.ended.next();
    }
  };
  const untilQuiet = async (): Promise<State> => {
    await here.state();
    await Promise.allSettled(openings.running);
    return here.state();
  };
  const untilBuilds = async (count: number): Promise<void> => {
    while (builds.length < count) await started.next();
  };
  const untilItFails = async (): Promise<State & { retryMs: number }> => {
    const retryMs = await retries.next();
    return { ...(await here.state()), retryMs };
  };
  return {
    world,
    clock,
    log,
    builds,
    pagesLeft: () => (world.builtSite === null ? [] : readdirSync(world.builtSite)),
    buildsLeft: () => builds.filter((folder) => existsSync(folder)),
    database,
    slow,
    cleanups,
    openings,
    pass,
    ...here,
    untilOpen,
    untilItFails,
    untilQuiet,
    untilBuilds,
    stop,
  };
}

export type Computer = Awaited<ReturnType<typeof startComputer>>;

export function visitorAt(url: string, cookie = '') {
  const { origin, port, pathname } = new URL(url);
  const headers = { Origin: origin, 'User-Agent': IPAD, ...(cookie !== '' && { Cookie: cookie }) };
  const send = (method: string, where: string) => askAt(Number(port), where, { method, headers });
  return {
    url,
    cookie,
    link: pathname,
    port: Number(port),
    ask: send,
    get: (where: string) => send('GET', where),
    open: (where: string) => open(Number(port), where, { headers }),
  };
}

export type ConnectedTablet = ReturnType<typeof visitorAt>;
