import { mkdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { describe, expect, it } from 'vitest';
import { ServerPlace } from '../test/serverProcess.ts';

it('serves the pages from an empty database and knows its own project', async () => {
  const place = new ServerPlace();
  const server = await place.start({ NIGHTDOKK_START: 'this start' });

  const health = await server.fetch('/api/health');
  expect(health.headers.get('x-nightdokk-start')).toBe('this start');
  expect(await health.json()).toMatchObject({ status: 'ok' });
  const [node] = (await (await server.fetch('/api/nodes')).json()) as { status: string }[];
  expect(node?.status).toBe('online');
  expect(server.said('Podman does not answer')).toBe(false);
  for (const page of ['sessions', 'runs', 'limits']) expect(await (await server.fetch(`/api/${page}`)).json(), page).toEqual([]);
  const projects = await (await server.fetch('/api/projects')).json();
  expect(projects).toMatchObject([{ name: 'Nightdokk', repo_path: place.home }]);
}, 30_000);

it.each([
  [{}, true],
  [{ NIGHTDOKK_REQUEST_LOG: 'on' }, true],
  [{ NIGHTDOKK_REQUEST_LOG: 'off' }, false],
] as const)(
  'logs the requests with %o: %s',
  async (env, isShown) => {
    const server = await new ServerPlace().start(env);
    await server.fetch('/api/health?from=test');
    server.child.kill('SIGTERM');
    await server.ended();
    expect(server.said('GET /api/health?from=test 200')).toBe(isShown);
  },
  30_000,
);

describe('a stop', () => {
  it.each(['SIGTERM', 'SIGINT'] as const)(
    'by %s waits for a session that is being prepared',
    async (signal) => {
      const place = new ServerPlace();
      const server = await place.start();
      const { answer } = await place.startSession(server);

      server.child.kill(signal);
      await server.untilSaid('Nightdokk stops');
      expect(server.isRunning).toBe(true);
      place.mark('release');

      const response = await answer;
      expect([response.status, await response.json()]).toMatchObject([201, { state: 'running' }]);
      expect(await server.ended()).toBe(signal);
      expect(place.states()).toEqual(['running']);
      expect(server.said('ERROR'), server.lines.join('\n')).toBe(false);
    },
    30_000,
  );

  it('gives up at its deadline on a session that is still being prepared', async () => {
    const place = new ServerPlace();
    const server = await place.start({}, 1);
    const { answer } = await place.startSession(server);
    const lost = expect(answer).rejects.toThrow();

    server.child.kill('SIGTERM');

    await server.untilSaid('still being prepared when the stop deadline passed');
    expect(await server.ended()).toBe('SIGTERM');
    await lost;
    expect(place.states()).toEqual(['provisioning']);
  }, 30_000);

  it('for a restart waits too and asks to be started again', async () => {
    const place = new ServerPlace();
    const server = await place.start();
    const { answer } = await place.startSession(server);

    server.child.kill('SIGUSR1');
    await server.untilSaid('Nightdokk starts again');
    expect(server.isRunning).toBe(true);
    place.mark('release');

    expect((await answer).status).toBe(201);
    expect(await server.ended()).toBe(75);
    expect(place.states()).toEqual(['running']);
  }, 30_000);

  it.each(['SIGTERM', 'SIGINT'] as const)(
    'by %s during a restart waits and does not ask to be started again',
    async (signal) => {
      const place = new ServerPlace();
      const server = await place.start();
      const { answer } = await place.startSession(server);

      server.child.kill('SIGUSR1');
      await server.untilSaid('Nightdokk starts again');
      server.child.kill(signal);
      await server.untilSaid('Nightdokk stops');
      expect(server.isRunning).toBe(true);
      place.mark('release');

      expect((await answer).status).toBe(201);
      expect(await server.ended()).toBe(signal);
      expect(place.states()).toEqual(['running']);
    },
    30_000,
  );

  it('is not waited for after a second Ctrl+C', async () => {
    const place = new ServerPlace();
    const server = await place.start();
    const { answer } = await place.startSession(server);
    const lost = expect(answer).rejects.toThrow();

    server.child.kill('SIGINT');
    await server.untilSaid('Nightdokk stops');
    expect(server.isRunning).toBe(true);
    server.child.kill('SIGINT');

    expect(await server.ended()).toBe('SIGINT');
    await lost;
    expect(place.states()).toEqual(['provisioning']);
  }, 30_000);

  it('ends the live streams, which go on after the restart', async () => {
    const place = new ServerPlace();
    const server = await place.start();
    const { answer } = await place.startSession(server);
    const [session] = (await (await server.fetch('/api/sessions')).json()) as { id: string }[];
    const address = `/api/sessions/${session?.id ?? ''}/events/stream`;
    const stream = await server.fetch(address);

    server.child.kill('SIGUSR1');
    const before = idsIn(await stream.text());
    expect(before).not.toEqual([]);
    expect(server.isRunning).toBe(true);
    place.mark('release');
    expect((await answer).status).toBe(201);
    expect(await server.ended()).toBe(75);

    const stored = place.eventIds();
    expect(stored.slice(0, before.length)).toEqual(before);
    expect(stored.length).toBeGreaterThan(before.length);
    const restarted = await place.start();
    const rest = await restarted.fetch(address, { headers: { 'last-event-id': String(before.at(-1)) } });
    const reader = rest.body?.pipeThrough(new TextDecoderStream()).getReader();
    let text = '';
    while (idsIn(text).length < stored.length - before.length) text += (await reader?.read())?.value ?? '';
    expect([...before, ...idsIn(text)].slice(0, stored.length)).toEqual(stored);
  }, 30_000);

  it('during the start does not wait for a Podman that hangs', async () => {
    const place = new ServerPlace();
    place.hangPodman();
    const server = place.launch();
    await place.untilPodmanMarks('asked');
    const asked = performance.now();
    server.child.kill('SIGTERM');
    await server.untilSaid('serves on');
    expect(performance.now() - asked).toBeLessThan(5000);
    expect(await server.ended()).toBe('SIGTERM');
    expect(server.said('Background work was still running')).toBe(false);
  }, 30_000);
});

const idsIn = (text: string): number[] => [...text.matchAll(/^id: (\d+)$/gm)].map(([, id]) => Number(id));

describe('a start', () => {
  it('serves without Podman and says so once', async () => {
    const place = new ServerPlace();
    place.mark('down');
    const server = await place.start();
    const [node] = (await (await server.fetch('/api/nodes')).json()) as { status: string }[];
    expect(node?.status).toBe('offline');
    expect(server.lines.filter((line) => line.includes('Podman does not answer'))).toHaveLength(1);
  }, 30_000);

  it('is refused while another Nightdokk uses the database', async () => {
    const place = new ServerPlace();
    await place.start();
    const second = place.launch();
    expect(await second.refused()).toEqual([`Another Nightdokk is already using ${place.database}`]);
  }, 30_000);

  it('on a port that is taken ends with an error and frees the database', async () => {
    const place = new ServerPlace();
    const other = await new ServerPlace().start();
    const refused = place.launch({}, ['--host', '127.0.0.1', '--port', String(other.port)]);
    expect((await refused.refused()).at(-1)).toContain('EADDRINUSE');
    expect((await place.start()).port).toBeGreaterThan(0);
  }, 30_000);

  it('changes nothing in a database that it does not know', async () => {
    const place = new ServerPlace();
    mkdirSync(path.dirname(place.database), { recursive: true });
    const foreign = new DatabaseSync(place.database);
    foreign.exec('CREATE TABLE recipes (name TEXT)');
    foreign.close();
    const before = readFileSync(place.database);
    const server = place.launch();
    const lines = await server.refused();
    expect(lines).toHaveLength(1);
    expect(lines[0]).toContain(place.database);
    expect(readFileSync(place.database).equals(before)).toBe(true);
  }, 30_000);

  it.each([
    [{ NIGHTDOKK_PROJECT_DIR: 'relative' }, 'NIGHTDOKK_PROJECT_DIR must be an existing absolute folder: relative'],
    [{ NIGHTDOKK_SESSION_IMAGE: '' }, 'NIGHTDOKK_SESSION_IMAGE environment variable must be set'],
    [{ NIGHTDOKK_SESSION_CPUS: 'many' }, "NIGHTDOKK_SESSION_CPUS must be a whole number, got 'many'"],
  ])(
    'with a wrong setting is refused before a database is made: %o',
    async (env, reason) => {
      const place = new ServerPlace();
      const server = place.launch(env);
      expect(await server.ended()).toBe(1);
      expect(server.lines).toEqual([reason]);
      expect(place.hasDatabase).toBe(false);
    },
    30_000,
  );
});
