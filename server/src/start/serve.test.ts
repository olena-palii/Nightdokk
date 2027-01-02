import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { describe, expect, it, onTestFinished } from 'vitest';
import { lockDatabase, readOnce } from '../database/database.ts';
import { openDatabase } from '../database/openDatabase.ts';
import { sql } from '../database/sql.ts';
import { repository } from '../test/realExecutor.ts';
import { ServerPlace, type ServerProcess, type Visitor } from '../test/serverProcess.ts';

const LOCAL = ['--host', '127.0.0.1', '--port', '0'];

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

it('makes its first backup also where the old server has already made one today', async () => {
  const place = new ServerPlace();
  const copies = path.join(place.folder, 'copies');
  const today = `daily-${new Date().toISOString().slice(0, 10)}.db`;
  mkdirSync(copies);
  writeFileSync(path.join(copies, today), 'the old data');
  const server = await place.start({ NIGHTDOKK_BACKUP_DIR: copies });
  const body = JSON.stringify({ auto_backup: true });
  const answer = await server.fetch('/api/settings/backup', { method: 'PUT', headers: { 'content-type': 'application/json' }, body });

  expect([answer.status, await answer.json()]).toEqual([200, { auto_backup: true, failure: null }]);
  expect(readFileSync(path.join(copies, today), 'utf8')).toBe('the old data');
  const made = readdirSync(path.join(copies, 'server')).filter((name) => name.startsWith('daily-'));
  const restored = openDatabase(path.join(copies, 'server', made.at(-1) ?? 'none'));
  onTestFinished(() => restored.close());
  expect(restored.database.get(sql`SELECT name FROM projects`)).toEqual({ name: 'Nightdokk' });
}, 30_000);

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
      server.child.kill('SIGUSR1');
      place.mark('release');

      const response = await answer;
      expect([response.status, await response.json()]).toMatchObject([201, { state: 'running' }]);
      expect(await server.ended()).toBe(signal);
      expect(place.states()).toEqual(['running']);
      expect(server.said('ERROR'), server.lines.join('\n')).toBe(false);
      expect(server.said('starts again')).toBe(false);
    },
    30_000,
  );

  it('waits for a session that a device starts', async () => {
    const place = new ServerPlace();
    const server = await place.start();
    const device = await server.connectDevice();
    expect((await device.fetch('/api/health?from=device')).status).toBe(200);
    const { answer } = await place.startSession(device);

    server.child.kill('SIGTERM');
    await server.untilSaid('Nightdokk stops');
    expect(server.isRunning).toBe(true);
    place.mark('release');

    const response = await answer;
    expect([response.status, await response.json()]).toMatchObject([201, { state: 'running' }]);
    expect(await server.ended()).toBe('SIGTERM');
    expect(place.states()).toEqual(['running']);
    expect(server.said('ERROR'), server.lines.join('\n')).toBe(false);
    expect([server.said('PUT /api/remote-access 200'), server.said('from=device')]).toEqual([true, false]);
  }, 30_000);

  async function stopsTheBuild(place: ServerPlace, ask: (server: ServerProcess) => Promise<Response> | null) {
    const { begun } = await place.holdBuilds();
    const server = await place.start();
    const answer = ask(server);
    const { folder, ended } = await begun;
    expect(existsSync(path.join(folder, 'index.html'))).toBe(true);

    server.child.kill('SIGTERM');

    expect(await server.ended()).toBe('SIGTERM');
    await ended;
    expect(existsSync(folder)).toBe(false);
    expect(server.said('ERROR'), server.lines.join('\n')).toBe(false);
    place.unmark('build-holds');
    return answer;
  }

  it('ends the build of the pages that a request waits for, with its child processes', async () => {
    const answer = await stopsTheBuild(new ServerPlace(), (server) => server.send('PUT', '/api/remote-access', { enabled: true }));
    expect(answer?.status).toBe(503);
  }, 30_000);

  it('ends the build of the pages that the start began, and the device still gets in after the next one', async () => {
    const place = new ServerPlace();
    const first = await place.start();
    const device = await first.connectDevice();
    first.child.kill('SIGTERM');
    await first.ended();
    await stopsTheBuild(place, () => null);

    await (await place.start()).openToDevices();
    const page = await device.fetch('/');
    expect([page.status, await page.text()]).toEqual([200, 'the product\n']);
  }, 60_000);

  it('gives up at its deadline on a session that is still being prepared', async () => {
    const place = new ServerPlace();
    const server = await place.start({}, 1);
    const { answer } = await place.startSession(server);
    const lost = expect(answer).rejects.toThrow();

    server.child.kill('SIGTERM');

    await server.untilSaid('still being prepared or stopped when the stop deadline passed');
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

  it.each([
    ['SIGTERM', 'SIGTERM'],
    ['SIGUSR1', 75],
  ] as const)(
    'by %s ends the live streams, also of a device, and they go on after the restart',
    async (signal, code) => {
      const place = new ServerPlace();
      const server = await place.start();
      const device = await server.connectDevice();
      const { answer } = await place.startSession(server);
      const [session] = (await (await server.fetch('/api/sessions')).json()) as { id: string }[];
      const address = `/api/sessions/${session?.id ?? ''}/events/stream`;
      const streams = [await server.fetch(address), await device.fetch(address)];

      server.child.kill(signal);
      const before = await Promise.all(streams.map(async (stream) => idsIn(await stream.text())));
      for (const ids of before) expect(ids).not.toEqual([]);
      const after = (ids: readonly number[] = []) => ({ headers: { 'last-event-id': String(ids.at(-1)) } });
      expect(idsIn(await (await device.fetch(address, after(before[1]))).text())).toEqual([]);
      expect(server.isRunning).toBe(true);
      place.mark('release');
      expect((await answer).status).toBe(201);
      expect(await server.ended()).toBe(code);

      const stored = place.eventIds();
      const restarted = await place.start();
      await restarted.openToDevices();
      const goesOn = async (visitor: Visitor, ids: readonly number[] = []): Promise<void> => {
        expect(stored.slice(0, ids.length)).toEqual(ids);
        expect(stored.length).toBeGreaterThan(ids.length);
        const rest = await visitor.fetch(address, after(ids));
        const reader = rest.body?.pipeThrough(new TextDecoderStream()).getReader();
        let text = '';
        while (idsIn(text).length < stored.length - ids.length) text += (await reader?.read())?.value ?? '';
        expect([...ids, ...idsIn(text)].slice(0, stored.length)).toEqual(stored);
      };
      await goesOn(restarted, before[0]);
      await goesOn(device, before[1]);
    },
    30_000,
  );

  it('during the start does not wait for a Podman that hangs', async () => {
    const place = new ServerPlace();
    place.mark('hangs');
    const server = place.launch({}, [...LOCAL, '--stop-seconds', '1']);
    await place.untilMarked('asked');
    const asked = performance.now();
    server.child.kill('SIGTERM');
    expect(await server.ended()).toBe('SIGTERM');
    expect(performance.now() - asked).toBeLessThan(9000);
  }, 30_000);

  it('during the start does not wait for an executor that says nothing', async () => {
    const place = new ServerPlace();
    place.silenceExecutor();
    const server = place.launch();
    await place.untilMarked('executor-asked');
    const asked = performance.now();
    server.child.kill('SIGTERM');
    expect(await server.ended()).toBe('SIGTERM');
    expect(performance.now() - asked).toBeLessThan(5000);
  }, 30_000);

  it('starts the executor with the Python that it is given', async () => {
    const place = new ServerPlace();
    place.launch({}, [...LOCAL, '--python', place.ownPython()]);
    await place.untilMarked('executor-asked');
  }, 30_000);

  it('during the start opens no port for devices, so those of the last address stay', async () => {
    const place = new ServerPlace();
    const env = place.installPages();
    const before = openDatabase(place.database);
    before.database.run(sql`INSERT INTO remote_access (id, address, port) VALUES (1, '192.168.1.9', 5180)`);
    before.close();
    place.mark('git-waits');
    const server = place.launch(env);
    await place.untilMarked('git-asked');
    server.child.kill('SIGTERM');
    await server.untilSaid('serves on');
    place.mark('git-goes-on');
    expect(await server.ended()).toBe('SIGTERM');
    expect(place.addressForDevices()).toBe('192.168.1.9');
  }, 30_000);

  it('waits for a background job that is at work', async () => {
    const place = new ServerPlace();
    place.mark('git-waits');
    const server = place.launch();
    await place.untilMarked('git-asked');
    server.child.kill('SIGTERM');
    await server.untilSaid('serves on');
    place.mark('git-goes-on');
    expect(await server.ended()).toBe('SIGTERM');
    expect(place.projects()).toEqual(['Nightdokk']);
  }, 30_000);

  it('waits for the measurement of the agents', async () => {
    const place = new ServerPlace();
    place.mark('release');
    const server = await place.start();
    const { answer } = await place.startSession(server);
    expect((await answer).status).toBe(201);
    await place.untilMarked('measuring');
    server.child.kill('SIGTERM');
    await server.untilSaid('Nightdokk stops');
    expect(place.memoryPeaks()).toEqual([]);
    place.mark('measured');
    expect(await server.ended()).toBe('SIGTERM');
    expect(place.memoryPeaks()).toEqual([4096]);
  }, 60_000);

  it.each([
    ['SIGTERM', 'SIGTERM'],
    ['SIGUSR1', 75],
  ] as const)(
    'by %s ends the fetch that a request waits for',
    async (signal, ended) => {
      const place = new ServerPlace();
      place.makeCodeACheckout();
      const server = await place.start({}, 60);
      const failed = await server.post('/api/updates/check', {});
      expect(await failed.json()).toMatchObject({ state: 'check_failed', checked_at: null });
      place.mark('fetch-hangs');
      const answer = server.post('/api/updates/check', {});
      await place.untilMarked('fetching');

      const asked = performance.now();
      server.child.kill(signal);

      const response = await answer;
      expect([response.status, await response.json()]).toEqual([503, { detail: 'Nightdokk is stopping' }]);
      expect(await server.ended()).toBe(ended);
      expect(performance.now() - asked).toBeLessThan(9000);
      expect(server.said('deadline')).toBe(false);
    },
    30_000,
  );

  it('waits for a request whose page is already closed', async () => {
    const place = new ServerPlace();
    const server = await place.start();
    const leaves = new AbortController();
    place.mark('git-waits');
    const body = JSON.stringify({ name: 'Other', repo_path: repository(path.join(place.folder, 'other')) });
    const request = { method: 'POST', headers: { 'content-type': 'application/json' }, body, signal: leaves.signal };
    const answer = expect(server.fetch('/api/projects', request)).rejects.toThrow();
    await place.untilMarked('git-asked');
    leaves.abort();
    await answer;
    server.child.kill('SIGTERM');
    await server.untilSaid('Nightdokk stops');
    place.mark('git-goes-on');
    expect(await server.ended()).toBe('SIGTERM');
    expect(place.projects()).toEqual(['Nightdokk', 'Other']);
  }, 30_000);
});

it('each copy looks only for its own containers, also after a restart from another folder', async () => {
  const [first, second] = [new ServerPlace(), new ServerPlace()];
  const projects: unknown[] = [];
  const askedBy = async (place: ServerPlace): Promise<string[]> => {
    const server = await place.start();
    projects.push(await (await server.fetch('/api/projects')).json());
    server.child.kill('SIGTERM');
    await server.ended();
    return place.takeAsked().filter((command) => command !== 'ps --quiet --last 1');
  };
  const asked = await askedBy(first);
  expect(new Set(asked.map((command) => command.split(' ')[0]))).toEqual(new Set(['ps', 'network']));
  const other = await askedBy(second);
  for (const command of [...asked, ...other]) expect(command).toContain('label=nightdokk.instance_id=');
  expect(asked.filter((command) => other.includes(command))).toEqual([]);
  first.moveCode();
  expect(await askedBy(first)).toEqual(asked);
  expect(projects[0]).toMatchObject([{ name: 'Nightdokk', repo_path: first.home }]);
  expect(projects[2]).toEqual(projects[0]);
}, 60_000);

describe('a cancel', () => {
  async function aWorkingAgent(stopSeconds: number) {
    const place = new ServerPlace();
    place.mark('release');
    const server = await place.start({}, stopSeconds);
    const { answer } = await place.startSession(server);
    const { id, state } = (await (await answer).json()) as { id: string; state: string };
    expect(state).toBe('running');
    return { place, server, address: `/api/sessions/${id}` };
  }

  it('that the deadline of the stop cuts off is carried out after the next start', async () => {
    const { place, server, address } = await aWorkingAgent(1);
    place.mark('hangs');
    expect(await (await server.post(`${address}/cancel`, {})).json()).toMatchObject({ state: 'running', cancelling: true });
    server.child.kill('SIGTERM');
    expect(await server.ended()).toBe('SIGTERM');
    expect(place.states()).toEqual(['running']);

    place.unmark('hangs');
    const next = await place.start();
    expect(await (await next.fetch(`${address}/events/stream`)).text()).toContain('event: over');
    expect(place.states()).toEqual(['cancelled']);
  }, 60_000);

  it.each(['down', 'hangs'] as const)(
    'while Podman is missing (%s) is carried out as soon as it answers',
    async (outage) => {
      const { place, server, address } = await aWorkingAgent(1);
      server.child.kill('SIGKILL');
      await server.ended();
      place.mark(outage);
      const next = await place.start();
      const waits = { state: 'running', reason: { kind: 'node_unavailable' } };
      expect(await (await next.fetch('/api/runs')).json()).toMatchObject([waits]);
      expect((await next.post(`${address}/cancel`, {})).status).toBe(200);
      expect(place.states()).toEqual(['running']);

      place.unmark(outage);
      expect(await (await next.fetch(`${address}/events/stream`)).text()).toContain('event: over');
      expect(place.states()).toEqual(['cancelled']);
    },
    60_000,
  );
});

const idsIn = (text: string): number[] => [...text.matchAll(/^id: (\d+)$/gm)].map(([, id]) => Number(id));

describe('a start', () => {
  it('serves without Podman and says so', async () => {
    const place = new ServerPlace();
    place.mark('down');
    const server = await place.start();
    const [node] = (await (await server.fetch('/api/nodes')).json()) as { status: string }[];
    expect(node?.status).toBe('offline');
    expect(server.lines.filter((line) => line.includes('Podman does not answer'))).toHaveLength(1);
  }, 30_000);

  it('is refused while another Nightdokk uses the database', async () => {
    const place = new ServerPlace();
    mkdirSync(path.dirname(place.database), { recursive: true });
    const lock = lockDatabase(place.database);
    onTestFinished(() => lock.release());
    const second = place.launch();
    expect(await second.refused()).toEqual([`Another Nightdokk is already using ${place.database}`]);
    expect(place.hasAskedPodman).toBe(false);
  }, 30_000);

  it('on a port that is taken ends with an error and frees the database', async () => {
    const place = new ServerPlace();
    const other = await new ServerPlace().start();
    const refused = place.launch({}, ['--host', '127.0.0.1', '--port', String(other.port)]);
    expect((await refused.refused()).at(-1)).toMatch(/^listen EADDRINUSE/);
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

  it('changes nothing in a database of a newer Nightdokk', async () => {
    const place = new ServerPlace();
    openDatabase(place.database).close();
    const newer = new DatabaseSync(place.database);
    newer.exec("INSERT INTO schema_migrations VALUES ('299901010000_newer.sql', '2999-01-01', '299901010000_newer.sql')");
    const applied = () => readOnce(place.database, sql`SELECT name, needs, applied_at FROM schema_migrations`);
    newer.close();
    const before = applied();
    const lines = await place.launch().refused();
    expect(lines).toEqual([expect.stringContaining('does not know 299901010000_newer.sql')]);
    expect(applied()).toEqual(before);
  }, 30_000);

  it('on localhost listens on this computer, whatever the name means here', async () => {
    const server = new ServerPlace().launch({}, ['--host', 'localhost', '--port', '0']);
    await server.untilSaid('serves on http://127.0.0.1:');
  }, 30_000);

  it('without Git is refused before a database is made', async () => {
    const place = new ServerPlace();
    const env = place.withoutGit();
    mkdirSync(path.join(env.PATH, 'git'));
    expect(await place.launch(env).refused()).toEqual(['git binary not found on PATH']);
    expect(place.hasDatabase).toBe(false);
  }, 30_000);

  it.each([
    [['--host', '0.0.0.0', '--port', '0'], '--host must be an address of this computer (127.0.0.1, ::1, localhost), got 0.0.0.0'],
    [['--host', '127.0.0.1', '--port', '99999'], '--port needs the number of a port, got 99999'],
    [['--port', '0', '--host'], /^Option '--host <value>' argument missing/],
    [[...LOCAL, 'more'], /^Unexpected argument 'more'/],
  ])(
    'with the wrong arguments %j is refused before a database is made',
    async (args, reason) => {
      const place = new ServerPlace();
      const [line] = await place.launch({}, args).refused();
      expect(line).toMatch(reason);
      expect(place.hasDatabase).toBe(false);
    },
    30_000,
  );

  it.each([
    [{ NIGHTDOKK_START_SCRIPTS: 'none' }, /JSON/],
    [{ NIGHTDOKK_PROJECT_DIR: 'relative' }, 'NIGHTDOKK_PROJECT_DIR must be an existing absolute folder: relative'],
    [{ NIGHTDOKK_SESSION_IMAGE: '' }, 'NIGHTDOKK_SESSION_IMAGE environment variable must be set'],
    [{ NIGHTDOKK_SESSION_CPUS: 'many' }, "NIGHTDOKK_SESSION_CPUS must be a whole number, got 'many'"],
  ])(
    'with a wrong setting is refused before a database is made: %o',
    async (env, reason) => {
      const place = new ServerPlace();
      const server = place.launch(env);
      const [line] = await server.refused();
      expect(line).toMatch(reason);
      expect(place.hasDatabase).toBe(false);
    },
    30_000,
  );
});

it.each([
  ['on', { image_command: 'npm run image:build' }],
  ['off', { image_command: null }],
])(
  'installs updates only when npm start says so: %s',
  async (updates, shown) => {
    const place = new ServerPlace();
    place.makeCodeACheckout();
    const server = await place.start({ NIGHTDOKK_UPDATES: updates });
    const page = (await (await server.fetch('/api/updates/installation')).json()) as { blocked: string | null };
    expect(page).toMatchObject(shown);
    expect(page.blocked?.includes('run npm start') ?? false).toBe(updates === 'off');
  },
  30_000,
);
