import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { Socket } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { freePort } from './ports.mjs';
import { commitOf, Supervisor } from './supervisor.mjs';
import { commit, projectWithRemote } from './updates/testing.mjs';

const FAKE_BACKEND = `
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
const [boss, port] = process.argv.slice(2);
const tell = async (event) => (await fetch(boss + '/' + event + '/' + process.pid)).text();
const child = "await fetch(process.argv[1] + '/child/' + process.pid); setInterval(() => {}, 1e6);";
process.on('SIGUSR1', async () => {
  const order = await tell('restarting');
  act(order === 'go on' ? 'exit 75' : order);
});
process.on('SIGTERM', async () => {
  const order = await tell('stopping');
  if (order !== 'ignore') act(order === 'go on' ? 'exit 0' : order);
});
const act = (order) => {
  if (order === 'start a child') spawn(process.execPath, ['--input-type=module', '-e', child, boss], { stdio: 'ignore' });
  if (order === 'die of SIGTERM') {
    process.removeAllListeners('SIGTERM');
    process.kill(process.pid, 'SIGTERM');
  }
  if (order.startsWith('exit ')) process.exit(Number(order.slice(5)));
};
act(await tell('booted'));
const headers = { 'x-nightdokk-start': process.env.NIGHTDOKK_START };
createServer((_, answer) => answer.writeHead(200, headers).end('ok', () => tell('answered'))).listen(Number(port), '127.0.0.1', async () => act(await tell('serving')));
`;

function isRunning(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

async function world(
  context,
  { orders = {}, limits = {}, command = null, buildPages, open, versions, folder = '/code', commitOf, onRestart = () => {} } = {},
) {
  const root = mkdtempSync(path.join(tmpdir(), 'nightdokk-supervisor-'));
  const script = path.join(root, 'backend.mjs');
  writeFileSync(script, FAKE_BACKEND);
  const waiting = new Map();
  const seen = { pids: [], children: [], restartedAfter: [], folders: [], events: [], aliveAtBoot: [], healthy: 0 };

  const happens = (event) => {
    if (!waiting.has(event)) waiting.set(event, Promise.withResolvers());
    return waiting.get(event);
  };
  const secret = randomUUID();
  const boss = createServer(async (request, response) => {
    const [, sender, event, pid] = request.url.split('/');
    if (sender !== secret) return void response.writeHead(403).end();
    if (event === 'child') seen.children.push(Number(pid));
    if (event === 'booted') {
      seen.aliveAtBoot.push([...seen.pids, ...seen.children].filter(isRunning).length);
      seen.pids.push(Number(pid));
    }
    const name = `${event} ${seen.pids.indexOf(Number(pid)) + 1}`;
    seen.events.push(name);
    happens(name).resolve(name);
    response.end(String((await orders[name]) ?? 'go on'));
  });
  boss.listen(0, '127.0.0.1');
  await once(boss, 'listening');

  const port = await freePort();
  const bossUrl = `http://127.0.0.1:${boss.address().port}/${secret}`;
  const fake = [process.execPath, [script, bossUrl, String(port)], { stdio: 'inherit' }];
  const supervisor = new Supervisor({
    backendCommand: (folder, output) => {
      seen.folders.push(folder);
      return command ? command({ fake, output, bossUrl }) : fake;
    },
    healthUrl: `http://127.0.0.1:${port}/api/health`,
    buildPages,
    commitOf: commitOf ?? (folder === '/code' ? () => 'one' : undefined),
    limits,
  });
  context.after(() => {
    for (const pid of [...seen.pids, ...seen.children].filter(isRunning)) process.kill(pid, 'SIGKILL');
    boss.closeAllConnections();
    boss.close();
    rmSync(root, { recursive: true, force: true });
  });
  const run = () =>
    supervisor.run(folder, {
      versions,
      open,
      onHealthy: (pages) => happens(`healthy ${++seen.healthy}`).resolve(pages),
      onRestart: () => {
        seen.restartedAfter.push(seen.pids.length);
        onRestart();
      },
    });
  return { supervisor, seen, run, port, bossUrl, happens: (event) => happens(event).promise };
}

test('a backend that asks for it is started again, after the old one ended', async (context) => {
  const again = Promise.withResolvers();
  const { supervisor, seen, run, happens } = await world(context, { orders: { 'serving 1': again.promise } });
  const ended = run();
  await happens('healthy 1');
  again.resolve('exit 75');
  await happens('healthy 2');
  assert.deepEqual(seen.aliveAtBoot, [0, 0]);
  assert.deepEqual(seen.folders, ['/code', '/code']);

  supervisor.stop();
  assert.equal(await ended, 0);
  assert.equal(seen.pids.length, 2);
  assert.deepEqual(seen.pids.filter(isRunning), []);
});

test('a backend that ends with 0 is not started again', async (context) => {
  const end = Promise.withResolvers();
  const { seen, run, happens } = await world(context, { orders: { 'serving 1': end.promise } });
  const ended = run();
  await happens('healthy 1');
  end.resolve('exit 0');
  assert.equal(await ended, 0);
  assert.equal(seen.pids.length, 1);
});

for (const [signal, starts] of [
  ['SIGTERM', 1],
  ['SIGKILL', 2],
]) {
  test(`a backend that ends by ${signal} is started ${starts === 1 ? 'only once' : 'again'}`, async (context) => {
    const { supervisor, seen, run, happens } = await world(context, {
      orders: { 'stopping 1': 'die of SIGTERM' },
      limits: { crashPausesMs: [1] },
    });
    const ended = run();
    await happens('healthy 1');
    process.kill(seen.pids[0], signal);
    if (starts === 2) {
      await happens('healthy 2');
      supervisor.stop();
    }
    assert.equal(await ended, starts === 1 ? 1 : 0);
    assert.equal(seen.pids.length, starts);
  });
}

for (const moment of ['booted 2', 'answered 2']) {
  test(`a signal to the backend at "${moment}" of a new start is a stop that was asked for`, async (context) => {
    let builds = 0;
    const again = Promise.withResolvers();
    const { seen, run, happens } = await world(context, {
      orders: { 'serving 1': again.promise, 'stopping 2': 'die of SIGTERM' },
      limits: { crashPausesMs: [1, 1] },
      buildPages: async () => {
        builds += 1;
        if (builds === 2) await happens('stopping 2');
        return new Map();
      },
    });
    const ended = run();
    await happens('healthy 1');
    again.resolve('exit 3');
    await happens(moment);
    process.kill(seen.pids[1], 'SIGTERM');
    assert.equal(await ended, 1);
    assert.equal(seen.pids.length, 2);
  });
}

test('a new start that is ended because the site cannot be built counts as a crash', async (context) => {
  let builds = 0;
  const again = Promise.withResolvers();
  const { supervisor, seen, run, happens } = await world(context, {
    orders: { 'serving 1': again.promise },
    limits: { crashPausesMs: [1] },
    buildPages: async () => {
      builds += 1;
      if (builds === 2) throw new Error('no space left');
      return new Map();
    },
  });
  const ended = run();
  await happens('healthy 1');
  again.resolve('exit 75');
  await happens('healthy 2');
  assert.equal(seen.pids.length, 3);
  supervisor.stop();
  assert.equal(await ended, 0);
});

test('a crash after the start is healthy starts the same version again, a few times', async (context) => {
  const crashes = [1, 2].map(() => Promise.withResolvers());
  const orders = { 'serving 1': crashes[0].promise, 'booted 2': 'exit 4', 'serving 3': crashes[1].promise };
  const { seen, run, happens } = await world(context, { orders, limits: { crashPausesMs: [1, 1] } });
  const ended = run();
  await happens('healthy 1');
  crashes[0].resolve('exit 3');
  await happens('healthy 2');
  assert.deepEqual(seen.folders, ['/code', '/code', '/code']);
  assert.deepEqual(seen.aliveAtBoot, [0, 0, 0]);
  assert.deepEqual(seen.restartedAfter, [1, 2]);
  crashes[1].resolve('exit 5');
  assert.equal(await ended, 5);
  assert.equal(seen.pids.length, 3);
});

test('the count of crashes starts again after a long healthy time', async (context) => {
  const crashes = [1, 2].map(() => Promise.withResolvers());
  const orders = { 'serving 1': crashes[0].promise, 'serving 2': crashes[1].promise };
  const { supervisor, run, happens } = await world(context, { orders, limits: { crashPausesMs: [1], stableMs: 0 } });
  const ended = run();
  for (const [index, { resolve }] of crashes.entries()) {
    await happens(`healthy ${index + 1}`);
    resolve('exit 3');
  }
  await happens('healthy 3');
  supervisor.stop();
  assert.equal(await ended, 0);
});

test('a crash soon after a new start counts, however long the start before it was healthy', async (context) => {
  const crashes = [1, 2].map(() => Promise.withResolvers());
  const orders = { 'serving 1': crashes[0].promise, 'serving 2': crashes[1].promise };
  const { seen, run, happens } = await world(context, { orders, limits: { crashPausesMs: [1], stableMs: 3_600_000 } });
  const now = Date.now;
  let passed = 0;
  context.mock.method(Date, 'now', () => now() + passed);
  const ended = run();
  await happens('healthy 1');
  passed = 7_200_000;
  crashes[0].resolve('exit 3');
  await happens('healthy 2');
  crashes[1].resolve('exit 5');
  assert.equal(await ended, 5);
  assert.equal(seen.pids.length, 2);
});

test('the start after a crash waits for the pause', async (context) => {
  const crash = Promise.withResolvers();
  let pausedAt = null;
  const { supervisor, run, happens } = await world(context, {
    orders: { 'serving 1': crash.promise },
    limits: { crashPausesMs: [500] },
    onRestart: () => (pausedAt = performance.now()),
  });
  const ended = run();
  await happens('healthy 1');
  crash.resolve('exit 3');
  await happens('booted 2');
  assert.ok(performance.now() - pausedAt >= 490);
  supervisor.stop();
  assert.equal(await ended, 0);
});

for (const [other, isOther] of [
  ['another folder', { folders: ['/old', '/new', '/new'] }],
  ['another commit in the same folder', { pulls: true }],
]) {
  test(`crashes of the version before do not count for ${other}`, async (context) => {
    const { project } = projectWithRemote(context);
    const crashes = [1, 2, 3].map(() => Promise.withResolvers());
    const orders = Object.fromEntries(crashes.map(({ promise }, index) => [`serving ${index + 1}`, promise]));
    const folders = isOther.folders ?? [project, project, project, project];
    const { supervisor, seen, run, happens } = await world(context, {
      orders,
      limits: { crashPausesMs: [1] },
      versions: { next: () => folders.shift(), accept: () => {}, failed: () => false },
      ...(isOther.pulls && { folder: project }),
    });
    const ended = run();
    await happens('healthy 1');
    crashes[0].resolve('exit 3');
    await happens('healthy 2');
    let last = 2;
    if (isOther.pulls) {
      commit(project, { 'version.txt': 'pulled' });
      crashes[1].resolve('exit 75');
      await happens('healthy 3');
      last = 3;
    }
    crashes[last - 1].resolve('exit 3');
    await happens(`healthy ${last + 1}`);
    assert.equal(seen.pids.length, last + 1);
    supervisor.stop();
    assert.equal(await ended, 0);
  });
}

test('a crash does not start other code that came into the folder', async (context) => {
  const { project } = projectWithRemote(context);
  const crash = Promise.withResolvers();
  const { seen, run, happens } = await world(context, {
    orders: { 'serving 1': crash.promise },
    limits: { crashPausesMs: [1] },
    folder: project,
  });
  const ended = run();
  await happens('healthy 1');
  commit(project, { 'version.txt': 'pulled' });
  crash.resolve('exit 3');
  assert.equal(await ended, 3);
  assert.equal(seen.pids.length, 1);
});

test('code that changes before the next start is not even prepared after a crash', async (context) => {
  const { project } = projectWithRemote(context);
  const crash = Promise.withResolvers();
  const { seen, run, happens } = await world(context, {
    orders: { 'serving 1': crash.promise },
    limits: { crashPausesMs: [1] },
    folder: project,
    versions: {
      next: (folder) => {
        if (seen.healthy === 1) commit(project, { 'version.txt': 'pulled' });
        return folder;
      },
      accept: () => {},
      failed: () => false,
    },
  });
  const ended = run();
  await happens('healthy 1');
  crash.resolve('exit 3');
  assert.equal(await ended, 3);
  assert.deepEqual(seen.folders, [project]);
});

for (const isPrepared of [true, false]) {
  test(`code that changes during a preparation that ${isPrepared ? 'works' : 'fails'} is not started after a crash`, async (context) => {
    const { project } = projectWithRemote(context);
    const crash = Promise.withResolvers();
    const { seen, run, happens } = await world(context, {
      orders: { 'serving 1': crash.promise },
      limits: { crashPausesMs: [1, 1] },
      folder: project,
      command: ({ fake }) => {
        if (seen.folders.length === 1) return fake;
        commit(project, { 'version.txt': `pulled ${seen.folders.length}` });
        return isPrepared ? fake : null;
      },
    });
    const ended = run();
    await happens('healthy 1');
    crash.resolve('exit 3');
    assert.equal(await ended, 3);
    assert.deepEqual([seen.pids.length, seen.folders.length], [1, 2]);
  });
}

test('the commit of a repository around the folder is not the commit of the folder', (context) => {
  const { project } = projectWithRemote(context);
  const inner = path.join(project, 'inner');
  mkdirSync(inner);
  assert.match(commitOf(project), /^[0-9a-f]{40}$/);
  assert.equal(commitOf(inner), null);
});

test('a crash starts nothing when Git cannot name the commit', async (context) => {
  const crash = Promise.withResolvers();
  const { seen, run, happens } = await world(context, {
    orders: { 'serving 1': crash.promise },
    limits: { crashPausesMs: [1] },
    commitOf: () => null,
  });
  const ended = run();
  await happens('healthy 1');
  crash.resolve('exit 3');
  assert.equal(await ended, 3);
  assert.equal(seen.pids.length, 1);
});

test('another program that took the port during the pause is not shown as this backend', async (context) => {
  const crash = Promise.withResolvers();
  const other = createServer((_request, response) => response.writeHead(200, { 'x-nightdokk-start': 'another' }).end());
  context.after(() => other.close());
  const { seen, run, port, happens } = await world(context, {
    orders: { 'serving 1': crash.promise },
    limits: { crashPausesMs: [1], healthMs: 1_000 },
    versions: {
      next: async (folder) => {
        if (seen.healthy === 0) return folder;
        if (!other.listening) await once(other.listen(port, '127.0.0.1'), 'listening');
        return folder;
      },
      accept: () => {},
      failed: () => false,
    },
  });
  const ended = run();
  await happens('healthy 1');
  crash.resolve('exit 3');
  assert.equal(await ended, 1);
  assert.deepEqual([seen.pids.length, seen.healthy], [2, 1]);
});

test('new code that a restart loads on purpose may fail once and is tried again', async (context) => {
  const { project } = projectWithRemote(context);
  const again = Promise.withResolvers();
  const { supervisor, seen, run, happens } = await world(context, {
    orders: { 'serving 1': again.promise, 'booted 2': 'exit 4' },
    limits: { crashPausesMs: [1] },
    folder: project,
  });
  const ended = run();
  await happens('healthy 1');
  commit(project, { 'version.txt': 'pulled' });
  again.resolve('exit 75');
  await happens('healthy 2');
  assert.equal(seen.pids.length, 3);
  supervisor.stop();
  assert.equal(await ended, 0);
});

test('a stop during the pause after a crash starts nothing', { timeout: 10_000 }, async (context) => {
  const crash = Promise.withResolvers();
  const { supervisor, seen, run, happens } = await world(context, {
    orders: { 'serving 1': crash.promise },
    limits: { crashPausesMs: [60_000] },
    onRestart: () => supervisor.stop(),
  });
  const ended = run();
  await happens('healthy 1');
  crash.resolve('exit 3');
  assert.equal(await ended, 0);
  assert.equal(seen.pids.length, 1);
});

for (const [order, code] of [
  ['exit 4', 4],
  ['exit 0', 1],
  ['exit 75', 1],
]) {
  test(`a backend that ends with "${order}" before it answers is a failed start`, async (context) => {
    const { seen, run } = await world(context, { orders: { 'booted 1': order } });
    assert.equal(await run(), code);
    assert.equal(seen.pids.length, 1);
    assert.equal(seen.healthy, 0);
  });
}

test('a failed start after a restart counts as a crash', async (context) => {
  const again = Promise.withResolvers();
  const orders = { 'serving 1': again.promise, 'booted 2': 'exit 4', 'booted 3': 'exit 4' };
  const { seen, run, happens } = await world(context, { orders, limits: { crashPausesMs: [1] } });
  const ended = run();
  await happens('healthy 1');
  again.resolve('exit 75');
  assert.equal(await ended, 4);
  assert.equal(seen.pids.length, 3);
});

test('a backend that never answers is ended', async (context) => {
  const orders = { 'booted 1': new Promise(() => {}) };
  const { seen, run } = await world(context, { orders, limits: { healthMs: 1_000 } });
  assert.equal(await run(), 1);
  assert.equal(seen.healthy, 0);
  assert.deepEqual(seen.pids.filter(isRunning), []);
});

test('a socket that refuses its type of service, which fetch on macOS throws past every catch, does not end the supervisor', async (context) => {
  const { setTypeOfService } = Socket.prototype;
  Socket.prototype.setTypeOfService = () => {
    throw new Error('setTypeOfService EINVAL');
  };
  context.after(() => (Socket.prototype.setTypeOfService = setTypeOfService));
  const { supervisor, run, happens } = await world(context);
  const ended = run();
  await happens('healthy 1');
  supervisor.stop();
  assert.equal(await ended, 0);
});

test('a backend that ignores SIGTERM is killed', async (context) => {
  const { supervisor, seen, run, happens } = await world(context, {
    orders: { 'stopping 1': 'ignore' },
    limits: { stopMs: 300 },
  });
  const ended = run();
  await happens('healthy 1');
  supervisor.stop();
  assert.equal(await ended, 0);
  assert.equal(seen.pids.length, 1);
  assert.deepEqual(seen.pids.filter(isRunning), []);
});

test('a backend that keeps asking for a restart is not started for ever', async (context) => {
  const pending = [1, 2, 3, 4].map(() => Promise.withResolvers());
  const orders = Object.fromEntries(pending.map(({ promise }, index) => [`serving ${index + 1}`, promise]));
  const { seen, run, happens } = await world(context, { orders, limits: { restarts: 2 } });
  const ended = run();
  for (const [index, { resolve }] of pending.slice(0, 3).entries()) {
    await happens(`healthy ${index + 1}`);
    resolve('exit 75');
  }
  assert.equal(await ended, 1);
  assert.equal(seen.pids.length, 3);
});

for (const moment of ['booted 2', 'serving 2', 'healthy 2']) {
  test(`a stop at "${moment}" of a restart leaves no process behind`, async (context) => {
    const again = Promise.withResolvers();
    const { supervisor, seen, run, happens } = await world(context, { orders: { 'serving 1': again.promise } });
    const ended = run();
    await happens('healthy 1');
    again.resolve('exit 75');
    await happens(moment);
    supervisor.stop();
    assert.equal(await ended, 0);
    assert.equal(seen.pids.length, 2);
    assert.deepEqual(seen.pids.filter(isRunning), []);
  });
}

function twoVersions() {
  const chosen = ['/code', '/new', '/code'];
  const said = { accepted: [], problems: [] };
  return {
    said,
    next: () => chosen.shift() ?? null,
    accept: (folder) => said.accepted.push(folder),
    failed: (problem) => said.accepted.length < 3 && Boolean(said.problems.push(problem)),
  };
}

test('a restart that was asked for changes the version, however the old backend ends', async (context) => {
  const versions = twoVersions();
  const { supervisor, seen, run, happens } = await world(context, { versions, orders: { 'restarting 1': 'exit 3' } });
  const ended = run();
  await happens('healthy 1');
  supervisor.restart();
  supervisor.restart();
  await happens('healthy 2');
  assert.equal(seen.events.filter((event) => event === 'restarting 1').length, 1);
  assert.deepEqual(seen.folders, ['/code', '/new']);
  assert.deepEqual(versions.said.accepted, ['/code', '/new']);
  assert.deepEqual(seen.aliveAtBoot, [0, 0]);
  assert.deepEqual(seen.restartedAfter, [1]);
  supervisor.stop();
  assert.equal(await ended, 0);
});

test('a new version that crashes gives way to the one before it, and is never shown', async (context) => {
  const versions = twoVersions();
  const { supervisor, seen, run, happens } = await world(context, { versions, orders: { 'booted 2': 'exit 4' } });
  const ended = run();
  await happens('healthy 1');
  supervisor.restart();
  await happens('healthy 2');
  assert.deepEqual(seen.folders, ['/code', '/new', '/code']);
  assert.deepEqual(versions.said.accepted, ['/code', '/code']);
  assert.deepEqual(seen.aliveAtBoot, [0, 0, 0]);
  assert.equal(versions.said.problems.length, 1);
  supervisor.stop();
  assert.equal(await ended, 0);
});

test('a start whose site cannot be opened gives way to the version before, and is never shown or accepted', async (context) => {
  const accepted = [];
  const folders = ['/new', '/old'];
  const versions = {
    next: () => folders.shift() ?? null,
    accept: (folder) => accepted.push(folder),
    failed: (problem) => problem === 'The site cannot be opened: no port',
  };
  const opens = [() => Promise.reject(new Error('no port')), () => Promise.resolve()];
  const { supervisor, seen, run, happens } = await world(context, { versions, open: () => opens.shift()() });
  const ended = run();
  await happens('healthy 1');
  assert.deepEqual([accepted, seen.folders, seen.healthy], [['/old'], ['/new', '/old'], 1]);
  supervisor.stop();
  assert.equal(await ended, 0);
});

test('a stop ends a pause between two starts at once', { timeout: 10_000 }, async (context) => {
  const pausing = Promise.withResolvers();
  const next = async (_folder, { pause }) => {
    pausing.resolve();
    await pause(60_000);
    return '/new';
  };
  const { supervisor, seen, run } = await world(context, { versions: { next, accept: () => {}, failed: () => false } });
  const ended = run();
  await pausing.promise;
  supervisor.stop();
  assert.equal(await ended, 0);
  assert.deepEqual(seen.pids, []);
});

test('without a version to start everything ends', async (context) => {
  const { seen, run } = await world(context, { versions: { next: () => null, accept: () => {}, failed: () => false } });
  assert.equal(await run(), 1);
  assert.deepEqual(seen.pids, []);
});

test('a backend that asks for a restart after a stop is not started again', async (context) => {
  const { supervisor, seen, run, happens } = await world(context, { orders: { 'stopping 1': 'exit 75' } });
  const ended = run();
  await happens('healthy 1');
  supervisor.stop();
  assert.equal(await ended, 0);
  assert.ok(seen.events.includes('stopping 1'));
  assert.equal(seen.pids.length, 1);
});

test('a stop while the next start is prepared ends the preparation and starts no backend', async (context) => {
  const prepare = `await fetch(process.argv[1] + '/preparing/' + process.pid); setInterval(() => {}, 1e6);`;
  const { supervisor, seen, run, happens } = await world(context, {
    command: async ({ fake, output, bossUrl }) => {
      const found = await output(process.execPath, ['--input-type=module', '-e', prepare, bossUrl], {});
      return found === null ? null : fake;
    },
  });
  const ended = run();
  await happens('preparing 0');
  supervisor.stop();
  assert.equal(await ended, 0);
  assert.deepEqual(seen.pids, []);
});

test('a preparation that never ends is ended at the deadline', async (context) => {
  const { seen, run } = await world(context, {
    command: ({ output }) => output(process.execPath, ['-e', 'setInterval(() => {}, 1e6)'], {}),
    limits: { healthMs: 300 },
  });
  assert.equal(await run(), 1);
  assert.deepEqual(seen.pids, []);
});

test('a child that a preparation leaves behind does not hold up the start', async (context) => {
  const parent = `
    const { spawn } = require('node:child_process');
    spawn(process.execPath, ['-e', 'setInterval(() => {}, 1e6)'], { stdio: 'inherit' });
    process.exit(0);
  `;
  const { supervisor, run, happens } = await world(context, {
    command: async ({ fake, output }) => {
      assert.equal(await output(process.execPath, ['-e', parent], {}), '');
      return fake;
    },
  });
  const ended = run();
  await happens('healthy 1');
  supervisor.stop();
  assert.equal(await ended, 0);
});

test('a child that cannot be ended fails the start, also when it holds the output', async (context) => {
  const parent = `
    const { spawn } = require('node:child_process');
    const child = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1e6)'], { stdio: 'inherit' });
    process.stdout.write(String(child.pid), () => process.exit(0));
  `;
  const kill = process.kill.bind(process);
  const groups = new Set();
  const { seen, run } = await world(context, {
    command: async ({ fake, output }) => ((await output(process.execPath, ['-e', parent], {})) === null ? null : fake),
    limits: { groupMs: 50 },
  });
  context.after(() => groups.forEach((group) => kill(group, 'SIGKILL')));
  context.mock.method(process, 'kill', (pid, signal) => (pid < 0 ? Boolean(groups.add(pid)) : kill(pid, signal)));
  assert.equal(await run(), 1);
  assert.equal(groups.size, 1);
  assert.deepEqual(seen.pids, []);
});

test('no backend starts after the deadline of the preparation', async (context) => {
  const patient = `process.on('SIGTERM', () => process.exit(0)); setInterval(() => {}, 1e6);`;
  let launched = false;
  const { run } = await world(context, {
    command: async ({ fake, output }) => {
      await output(process.execPath, ['-e', patient], {});
      return {
        *[Symbol.iterator]() {
          launched = true;
          yield* fake;
        },
      };
    },
    limits: { healthMs: 1_000 },
  });
  assert.equal(await run(), 1);
  assert.equal(launched, false);
});

test('what a backend started has ended before the next backend starts', async (context) => {
  const again = Promise.withResolvers();
  const orders = { 'booted 1': 'start a child', 'serving 1': again.promise };
  const { supervisor, seen, run, happens } = await world(context, { orders });
  const ended = run();
  await Promise.all([happens('healthy 1'), happens('child 0')]);
  assert.equal(seen.children.filter(isRunning).length, 1);
  again.resolve('exit 75');
  await happens('healthy 2');
  assert.deepEqual(seen.aliveAtBoot, [0, 0]);
  supervisor.stop();
  assert.equal(await ended, 0);
});

test('a backend that takes long to stop can be hurried', async (context) => {
  const { supervisor, seen, run, happens } = await world(context, { orders: { 'stopping 1': 'ignore' } });
  const ended = run();
  await happens('healthy 1');
  supervisor.stop();
  await happens('stopping 1');
  supervisor.hurry();
  assert.equal(await ended, 0);
  assert.deepEqual(seen.pids.filter(isRunning), []);
});

test('a stop right before the launch starts no backend', async (context) => {
  const asked = Promise.withResolvers();
  const prepared = Promise.withResolvers();
  const { supervisor, seen, run } = await world(context, {
    command: ({ fake }) => {
      asked.resolve();
      return prepared.promise.then(() => fake);
    },
  });
  const ended = run();
  await asked.promise;
  supervisor.stop();
  prepared.resolve();
  assert.equal(await ended, 0);
  assert.deepEqual(seen.pids, []);
});

test('a start whose program is missing fails', async (context) => {
  const { run } = await world(context, {
    command: ({ output }) => output('nightdokk-no-such-program', [], {}),
  });
  assert.equal(await run(), 1);
});

test('every start builds the pages again and waits for them', async (context) => {
  const again = Promise.withResolvers();
  const slow = Promise.withResolvers();
  const builds = [Promise.resolve('pages 1'), slow.promise];
  const { supervisor, seen, run, happens } = await world(context, {
    orders: { 'serving 1': again.promise },
    buildPages: () => builds.shift(),
  });
  const ended = run();
  assert.equal(await happens('healthy 1'), 'pages 1');
  again.resolve('exit 75');
  await happens('serving 2');
  assert.equal(seen.healthy, 1);
  slow.resolve('pages 2');
  assert.equal(await happens('healthy 2'), 'pages 2');
  assert.deepEqual(seen.restartedAfter, [1]);
  supervisor.stop();
  assert.equal(await ended, 0);
});

for (const [problem, buildPages] of [
  ['fails', async () => null],
  ['throws', async () => Promise.reject(new Error('no space left'))],
]) {
  test(`a build that ${problem} ends the backend`, async (context) => {
    const { seen, run } = await world(context, { buildPages });
    assert.equal(await run(), 1);
    assert.equal(seen.healthy, 0);
    assert.deepEqual(seen.pids.filter(isRunning), []);
  });
}

const ENDLESS_BUILD = `await fetch(process.argv[1] + '/building/' + process.pid); setInterval(() => {}, 1e6);`;
const buildForEver = (output, bossUrl) => output(process.execPath, ['--input-type=module', '-e', ENDLESS_BUILD, bossUrl], {});

for (const cause of ['a stop', 'a crash of the backend']) {
  test(`${cause} during the build ends the build too`, async (context) => {
    const builder = Promise.withResolvers();
    const started = await world(context, {
      orders: { 'serving 1': builder.promise },
      buildPages: (_, output) => buildForEver(output, started.bossUrl),
    });
    const { supervisor, seen, run, happens } = started;
    const ended = run();
    await Promise.all([happens('building 0'), happens('serving 1')]);
    if (cause === 'a stop') supervisor.stop();
    builder.resolve(cause === 'a stop' ? 'go on' : 'exit 6');
    assert.equal(await ended, cause === 'a stop' ? 0 : 6);
    assert.equal(seen.healthy, 0);
  });
}

test('a build that never ends is ended at its deadline', async (context) => {
  const started = await world(context, {
    buildPages: (_, output) => buildForEver(output, started.bossUrl),
    limits: { pagesMs: 1_000 },
  });
  assert.equal(await started.run(), 1);
  assert.equal(started.seen.healthy, 0);
  assert.deepEqual(started.seen.pids.filter(isRunning), []);
});

test('a restart during the build builds the pages again', async (context) => {
  const again = Promise.withResolvers();
  const builds = [(output) => buildForEver(output, started.bossUrl), async () => 'pages 2'];
  const started = await world(context, {
    orders: { 'serving 1': again.promise },
    buildPages: (_, output) => builds.shift()(output),
  });
  const { supervisor, seen, run, happens } = started;
  const ended = run();
  await Promise.all([happens('answered 1'), happens('building 0')]);
  again.resolve('exit 75');
  assert.equal(await happens('healthy 1'), 'pages 2');
  assert.equal(seen.pids.length, 2);
  supervisor.stop();
  assert.equal(await ended, 0);
});
