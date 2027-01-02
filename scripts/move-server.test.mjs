import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { instanceOf, isMoveOpen, placesOf, runMove } from './move-server.mjs';
import { holdLock, UpdateStore, versionsFolder } from './updates/store.mjs';
import { projectWithRemote, saveMigrations, write } from './updates/testing.mjs';

const TABLES = `
  CREATE TABLE sessions (title TEXT, state TEXT, orchestrator_run_id TEXT, archived_at TEXT, created_at TEXT);
  CREATE TABLE orchestrator_runs (name TEXT, state TEXT, created_at TEXT);
  INSERT INTO sessions VALUES ('Finished', 'completed', NULL, NULL, '1'), ('Put away', 'paused_user', NULL, '1', '1');
  INSERT INTO orchestrator_runs VALUES ('Finished run', 'failed', '1');
`;

function change(databasePath, sql) {
  const database = new DatabaseSync(databasePath);
  database.exec(sql);
  database.close();
}

function world(context, tools = {}) {
  const { project, databasePath } = projectWithRemote(context);
  write(project, { 'server/package.json': '{"engines": {"node": ">=24.12.0"}}', 'server/src/start/main.ts': '' });
  const sign = path.join(project, 'backend/src/nightdokk/adapters/sqlite/known_database.py');
  context.mock.method(console, 'log', () => {});
  const said = [];
  context.mock.method(console, 'error', (line) => said.push(line));
  const steps = [];
  const pretend = {
    podman: (args) => {
      steps.push(args.join(' '));
      return { status: 0, stdout: '' };
    },
    install: () => steps.push('install'),
    start: async (folder, args, env) => {
      steps.push([folder, ...args, env.NIGHTDOKK_DB_PATH].join(' '));
      return 0;
    },
    node: '24.12.0',
    ...tools,
  };
  saveMigrations(databasePath, ['001_first.sql']);
  change(databasePath, TABLES);
  const places = placesOf({}, project);
  const run = (...args) => runMove(places, args, pretend);
  return { project, databasePath, places, steps, said, run, sign, pretend };
}

function withNewServer(context, tools) {
  const found = world(context, tools);
  rmSync(found.sign);
  return found;
}

const isUntouched = ({ places, steps, project }) => {
  assert.ok(isMoveOpen(places));
  assert.ok(!existsSync(path.join(project, 'data/server')) && !existsSync(places.backups));
  assert.ok(!steps.some((step) => step.includes('start')));
};

test('the move copies the old data, leaves it in place and starts the new server with a new database', async (context) => {
  const { project, databasePath, places, steps, run } = withNewServer(context);
  const before = readFileSync(databasePath);
  assert.equal(await run(), 0);

  const label = `label=nightdokk.instance_id=${instanceOf(databasePath)}`;
  const start = `${project} start --here ${path.join(project, 'data/server/nightdokk.db')}`;
  assert.deepEqual(steps, [`ps --quiet --filter ${label}`, 'install', start]);
  assert.deepEqual(readFileSync(databasePath), before);
  const copy = path.join(project, 'data/backups/before-the-new-server.db');
  assert.deepEqual(readdirSync(path.dirname(copy)), [path.basename(copy)]);
  assert.equal(statSync(copy).mode & 0o777, 0o600);
  const copied = new DatabaseSync(copy, { readOnly: true });
  assert.equal(copied.prepare('SELECT count(*) AS count FROM sessions').get().count, 2);
  copied.close();
  assert.ok(!isMoveOpen(places));

  assert.equal(await run(), 0);
  assert.deepEqual(steps.slice(3), [start]);
});

test('changes that are only in the write-ahead log are in the copy too', async (context) => {
  const { databasePath, places, run } = withNewServer(context);
  const open = new DatabaseSync(databasePath);
  context.after(() => open.close());
  open.exec("PRAGMA journal_mode = WAL; PRAGMA wal_autocheckpoint = 0; INSERT INTO sessions (title, state) VALUES ('Late', 'completed')");
  assert.equal(await run(), 0);
  const copied = new DatabaseSync(path.join(places.backups, 'before-the-new-server.db'), { readOnly: true });
  assert.ok(copied.prepare("SELECT 1 FROM sessions WHERE title = 'Late'").get());
  copied.close();
});

for (const [name, prepare, reason] of [
  [
    'a session waits',
    ({ databasePath }) => change(databasePath, "INSERT INTO sessions (title, state) VALUES ('Mine', 'paused_user')"),
    /\n- Mine\n/,
  ],
  [
    'a run waits',
    ({ databasePath }) => change(databasePath, "INSERT INTO orchestrator_runs VALUES ('My run', 'paused_limit', '2')"),
    /\n- My run\n/,
  ],
  ['a container runs', ({ pretend }) => (pretend.podman = () => ({ status: 0, stdout: 'a1\nb2\n' })), /2 running container/],
  ['Podman does not answer', ({ pretend }) => (pretend.podman = () => ({ status: 125, stdout: '' })), /Podman does not answer/],
  ['Podman is missing', ({ pretend }) => (pretend.podman = () => ({ status: null, stdout: null })), /Podman does not answer/],
  ['Node is too old', ({ pretend }) => (pretend.node = '24.9.1'), /needs Node 24\.12\.0 or newer, and this is 24\.9\.1/],
  ['Node is a version behind', ({ pretend }) => (pretend.node = '22.13.0'), /needs Node 24\.12\.0/],
]) {
  test(`nothing is moved when ${name}`, async (context) => {
    const found = withNewServer(context);
    prepare(found);
    assert.equal(await found.run(), 1);
    assert.match(found.said.join('\n'), reason);
    assert.match(found.said.join('\n'), /\nTo go on with the old version until then: npm run move-server -- --old$/);
    assert.ok(!found.steps.includes('install'));
    isUntouched(found);
  });
}

for (const [lock, reason] of [
  ['supervisor', /Nightdokk is running/],
  ['update', /An update is running/],
]) {
  test(`nothing is moved while the old version holds the lock "${lock}"`, async (context) => {
    const found = withNewServer(context);
    const held = holdLock(versionsFolder(found.databasePath), lock);
    assert.equal(await found.run(), 1);
    assert.match(found.said.join('\n'), reason);
    isUntouched(found);
    held.release();
    assert.equal(await found.run(), 0);
  });
}

test('the old version cannot start while the move runs', async (context) => {
  const found = withNewServer(context);
  const locks = () => ['supervisor', 'update'].map((name) => holdLock(versionsFolder(found.databasePath), name));
  let during = null;
  found.pretend.install = () => (during = locks());
  assert.equal(await found.run(), 0);
  assert.deepEqual(during, [null, null]);
  for (const lock of locks()) lock.release();
});

test('a move that was cut goes on with the next call', async (context) => {
  const found = withNewServer(context);
  found.pretend.install = () => {
    throw new Error('cut');
  };
  await assert.rejects(found.run(), /cut/);
  isUntouched(found);
  write(found.project, { 'data/backups/before-the-new-server.db.pending': 'half a copy' });
  found.pretend.install = () => {};
  assert.equal(await found.run(), 0);
  assert.deepEqual(readdirSync(found.places.backups), ['before-the-new-server.db']);
});

test('a checkout with the old server cannot be moved', async (context) => {
  const found = world(context);
  assert.equal(await found.run(), 1);
  assert.match(found.said.join('\n'), /does not have the new server yet/);
  isUntouched(found);
});

test('without old data the new server only starts', async (context) => {
  const { places, steps, pretend } = withNewServer(context);
  const empty = { ...places, oldPath: path.join(places.project, 'data/none.db') };
  assert.equal(await runMove(empty, [], pretend), 0);
  assert.equal(steps.length, 1);
});

test('the old version starts again with the old data, and the move is open again', async (context) => {
  const found = withNewServer(context);
  const { project, databasePath, places, steps, said, run } = found;
  assert.equal(await run('--old'), 1);
  assert.match(said.join('\n'), /No installed version is left/);

  const versions = versionsFolder(databasePath);
  const folder = path.join(versions, 'old');
  write(folder, { 'version.txt': 'old' });
  const store = new UpdateStore(versions);
  store.change((state) => ({ ...state, project, current: { folder, commit: 'a1' } }));
  store.close();
  assert.equal(await run(), 0);

  const held = holdLock(versionsFolder(places.newPath), 'supervisor');
  assert.equal(await run('--old'), 1);
  assert.match(said.join('\n'), /Nightdokk is running/);
  assert.ok(!isMoveOpen(places));
  held.release();

  assert.equal(await run('--old'), 0);
  assert.equal(steps.at(-1), `${folder} start ${databasePath}`);
  assert.ok(isMoveOpen(places));
});

test('a new server that ends with an error names the way back', async (context) => {
  const { said, run } = withNewServer(context, { start: async () => 3 });
  assert.equal(await run(), 3);
  assert.match(said.join('\n'), /start the old version with your old data: npm run move-server -- --old$/);
});

test('with a database path of its own the old file has to be named', async (context) => {
  const found = withNewServer(context);
  const { project, databasePath, said, steps, pretend } = found;
  const same = placesOf({ NIGHTDOKK_DB_PATH: databasePath }, project);
  for (const args of [[], ['--old']]) assert.equal(await runMove(same, args, pretend), 1);
  assert.equal(said.filter((line) => line.includes('--from <old file>')).length, 2);
  isUntouched(found);

  const newPath = path.join(project, 'data/other/new.db');
  const moved = placesOf({ NIGHTDOKK_DB_PATH: newPath }, project, databasePath);
  assert.equal(moved.back, `npm run move-server -- --old --from ${databasePath}`);
  assert.equal(await runMove(moved, [], pretend), 0);
  assert.equal(steps.at(-1), `${project} start --here ${newPath}`);
  assert.equal(await runMove(placesOf({ NIGHTDOKK_DB_PATH: newPath }, project), [], pretend), 0);
});

test('the id of an installation is the one that the Python server gives its containers', () => {
  assert.equal(instanceOf('/projects/dock/data/nightdokk.db'), '13ee3d3c-4b6b-5df2-bc35-e188b34ce6ba');
  assert.equal(instanceOf('/Users/Ольга/my dock (1)~+/data/nightdokk.db'), 'c3dcc0e4-b565-5d96-9b56-ce6bf49f1955');
});
