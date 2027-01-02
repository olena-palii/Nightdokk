import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmodSync, cpSync, existsSync, mkdtempSync, readFileSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { holdLock } from './updates/store.mjs';
import { saveMigrations, write } from './updates/testing.mjs';

const SCRIPTS = import.meta.dirname;
const PRINTS = `
  import { appendFileSync } from 'node:fs';
  appendFileSync(process.env.CALLS, [import.meta.filename, ...process.argv.slice(2), process.env.NIGHTDOKK_DB_PATH].join(' ') + '\\n');
  process.exitCode = 3;
`;

const RUNS_ONCE = `${PRINTS}process.kill(process.ppid, 'SIGTERM');`;
const LOOKS_AT_OLD_LOCK = `
  import { DatabaseSync } from 'node:sqlite';
  import { appendFileSync } from 'node:fs';
  const lock = new DatabaseSync('../data/nightdokk.db.versions/supervisor.lock');
  try {
    lock.exec('BEGIN EXCLUSIVE');
    appendFileSync(process.env.CALLS, 'free\\n');
  } catch {
    appendFileSync(process.env.CALLS, 'held\\n');
  }
  process.kill(process.ppid, 'SIGTERM');
`;
const MARKER = 'data/nightdokk.db.versions/moved.json';

function world(context, { node = '>=24.12.0', installed = true, podman = 'exit 1', uv = 'exit 1', server = PRINTS } = {}) {
  const folder = realpathSync.native(mkdtempSync(path.join(tmpdir(), 'nightdokk-run-')));
  context.after(() => rmSync(folder, { recursive: true, force: true }));
  cpSync(SCRIPTS, path.join(folder, 'scripts'), { recursive: true });
  write(folder, {
    'server/package.json': JSON.stringify({ type: 'module', engines: { node } }),
    'server/src/start/main.ts': server,
    'data/keep': '',
    'bin/podman': '#!/bin/sh\necho "podman $*" >> "$CALLS"\n' + podman,
    'bin/uv': '#!/bin/sh\necho "uv $*" >> "$CALLS"\n' + uv,
    ...(installed && { 'server/node_modules/keep': '' }),
  });
  for (const name of ['podman', 'uv']) chmodSync(path.join(folder, 'bin', name), 0o755);
  const calls = path.join(folder, 'calls');
  const runWith = (own, ...args) => {
    rmSync(calls, { force: true });
    const inherited = Object.fromEntries(Object.entries(process.env).filter(([name]) => !name.startsWith('NIGHTDOKK_')));
    const env = { ...inherited, ...own, CALLS: calls, PATH: `${path.join(folder, 'bin')}${path.delimiter}${process.env.PATH}` };
    const { status, stderr } = spawnSync(process.execPath, ['scripts/run.mjs', ...args], { cwd: folder, encoding: 'utf8', env });
    return { status, stderr, calls: existsSync(calls) ? readFileSync(calls, 'utf8') : '' };
  };
  return { folder, run: (...args) => runWith({}, ...args), runWith };
}

test('nothing that uses the data starts before the data is moved, also not the code of the checkout', (context) => {
  const { folder, run } = world(context);
  saveMigrations(path.join(folder, 'data/nightdokk.db'), ['001_first.sql']);
  for (const args of [['start'], ['start', '--here'], ['backend'], ['update']]) {
    const { status, stderr, calls } = run(...args);
    assert.deepEqual([args, status, calls], [args, 1, '']);
    assert.match(
      stderr,
      /still that of the old server\. To move to the new one: npm run move-server\nTo go on with the old version .*: npm run move-server -- --old\n$/,
    );
  }
});

test('the state of an update can be read before the data is moved', (context) => {
  const { folder, run } = world(context);
  saveMigrations(path.join(folder, 'data/nightdokk.db'), ['001_first.sql']);
  assert.deepEqual(run('update', '--here', '--status'), { status: 0, stderr: '', calls: '' });
});

test('the doctor is the one of the new server, with its database', (context) => {
  const { folder, run } = world(context);
  const { status, calls } = run('doctor', '--json');
  const ports = '--backend-port 8000 --frontend-port 5173';
  assert.equal(calls, `${folder}/server/src/start/main.ts doctor ${ports} --json ${folder}/data/server/nightdokk.db\n`);
  assert.equal(status, 3);
});

test('a link to the prototype comes from the new server', (context) => {
  const { calls } = world(context).run('prototype:link');
  assert.match(calls, /server\/src\/start\/main\.ts prototype-link --links \S+\.sock /);
});

for (const [name, options, reason] of [
  ['an old Node', { node: '>=99.1' }, /needs Node 99\.1 or newer/],
  ['missing packages', { installed: false }, /packages of the server are not installed\. Run `npm run setup` first/],
]) {
  test(`${name} is named before anything starts`, (context) => {
    const { run } = world(context, options);
    for (const command of ['start', 'backend', 'demo', 'doctor', 'prototype:link']) {
      const { status, stderr, calls } = run(command);
      assert.deepEqual([command, status, calls], [command, 1, '']);
      assert.match(stderr, reason);
    }
  });
}

test('setup names an old Node before it installs anything', (context) => {
  const { status, stderr, calls } = world(context, { node: '>=99.1' }).run('setup');
  assert.deepEqual([status, calls], [1, '']);
  assert.match(stderr, /needs Node 99\.1 or newer/);
});

function movedWorld(context, podman = 'exit 0') {
  const found = world(context, { podman, uv: 'echo /own/python', server: RUNS_ONCE });
  saveMigrations(path.join(found.folder, 'data/nightdokk.db'), ['001_first.sql']);
  write(found.folder, { [MARKER]: '{"copy": "a copy"}' });
  return found;
}

test('the server starts its executor with the Python that uv names', (context) => {
  const { calls } = movedWorld(context).run('backend');
  assert.match(calls, /main\.ts --host 127\.0\.0\.1 --port \d+ --stop-seconds 60 --python \/own\/python /);
});

test('a start that waits while the move is taken back does not go on', (context) => {
  const { status, stderr, calls } = movedWorld(context, `rm -f ${MARKER}`).run('backend');
  assert.equal(status, 1);
  assert.match(stderr, /still that of the old server/);
  assert.doesNotMatch(calls, /main\.ts/);
});

test('the new server does not start while the old one runs', (context) => {
  const { folder, run } = movedWorld(context);
  const old = holdLock(path.join(folder, 'data/nightdokk.db.versions'), 'supervisor');
  const { status, stderr, calls } = run('backend');
  assert.equal(status, 1);
  assert.match(stderr, /The old version still runs with .*data\/nightdokk\.db\. Stop it first/);
  assert.doesNotMatch(calls, /main\.ts/);
  old.release();
  assert.match(run('backend').calls, /main\.ts/);
});

test('the new server keeps the old one from starting also before there is any old data', (context) => {
  const { run } = world(context, { podman: 'exit 0', uv: 'echo /own/python', server: LOOKS_AT_OLD_LOCK });
  assert.match(run('backend').calls, /\nheld\n/);
});

test('old data that appears while the new server starts stops it', (context) => {
  const found = world(context, { podman: 'cp old.db data/nightdokk.db', uv: 'echo /own/python', server: RUNS_ONCE });
  saveMigrations(path.join(found.folder, 'old.db'), ['001_first.sql']);
  const { status, stderr, calls } = found.run('backend');
  assert.equal(status, 1);
  assert.match(stderr, /still that of the old server/);
  assert.doesNotMatch(calls, /main\.ts/);
});

test('the new server keeps the old one from starting as long as it runs', (context) => {
  const { folder, run } = movedWorld(context);
  write(folder, { 'server/src/start/main.ts': LOOKS_AT_OLD_LOCK });
  assert.match(run('backend').calls, /\nheld\n/);
});

test('a sign-in is marked where the version that runs looks for it', (context) => {
  const { folder, run } = movedWorld(context);
  const marks = () => ['data', 'data/server'].map((data) => existsSync(path.join(folder, data, 'sign-ins/claude')));
  rmSync(path.join(folder, MARKER));
  assert.equal(run('auth', 'claude').status, 0);
  assert.deepEqual(marks(), [true, false]);
  rmSync(path.join(folder, 'data/sign-ins'), { recursive: true });
  write(folder, { [MARKER]: '{"copy": "a copy"}' });
  assert.equal(run('auth', 'claude').status, 0);
  assert.deepEqual(marks(), [false, true]);
});

test('a database of the old server is refused under any path', (context) => {
  const { folder, runWith } = world(context);
  const databasePath = path.join(folder, 'other/mine.db');
  write(folder, { 'other/keep': '' });
  saveMigrations(databasePath, ['001_first.sql']);
  for (const command of ['start', 'backend', 'update']) {
    const { status, stderr, calls } = runWith({ NIGHTDOKK_DB_PATH: databasePath }, command);
    assert.deepEqual([command, status, calls], [command, 1, '']);
    assert.match(stderr, /other\/mine\.db holds data of the old server\. .* npm run move-server cannot move it.*: docs\/development\.md/);
    assert.doesNotMatch(stderr, /empty|[Rr]emove/);
  }
});
