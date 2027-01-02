import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, symlinkSync } from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { instanceOf, placesOf, runMove, startProblem } from './move-server.mjs';
import { holdLock, UpdateStore, versionsFolder } from './updates/store.mjs';
import { leaveOldServer, projectWithRemote, write } from './updates/testing.mjs';

const SCRIPT = path.resolve(import.meta.dirname, 'move-server.mjs');
const PYTHON_SQLITE = path.resolve(import.meta.dirname, '../backend/src/nightdokk/adapters/sqlite');
const SCHEMA = readFileSync(path.join(PYTHON_SQLITE, 'schema.sql'), 'utf8');
const COPY = /^before-the-new-server-\d{4}-\d\d-\d\d-[0-9a-f]{8}\.db$/;

function copiesOf(project) {
  const backups = path.join(project, 'data/backups');
  const names = readdirSync(backups);
  for (const name of names) assert.match(name, COPY);
  return names.map((name) => path.join(backups, name));
}

const statesOf = (table) => {
  const definition = SCHEMA.slice(SCHEMA.indexOf(`CREATE TABLE ${table} (`));
  return [...definition.match(/state IN \(([^)]+)\)/)[1].matchAll(/'(\w+)'/g)].map(([, state]) => state);
};
const OVER = ['completed', 'failed', 'cancelled'];

function change(databasePath, work) {
  const database = new DatabaseSync(databasePath, { enableForeignKeyConstraints: false });
  try {
    return work(database);
  } finally {
    database.close();
  }
}

function addRow(databasePath, table, given) {
  change(databasePath, (database) => {
    const columns = database.prepare(`SELECT * FROM pragma_table_info('${table}')`).all();
    const needed = columns.filter((column) => column.notnull && column.dflt_value === null).map(({ name }) => [name, 'x']);
    const row = { ...Object.fromEntries(needed), id: crypto.randomUUID(), ...given };
    const names = Object.keys(row);
    database.prepare(`INSERT INTO ${table} (${names}) VALUES (${names.map(() => '?')})`).run(...Object.values(row));
  });
}

const addSession = (databasePath, given) => addRow(databasePath, 'sessions', { branch_fetch_json: '{}', ...given });
const addRun = (databasePath, given) => addRow(databasePath, 'orchestrator_runs', given);

function world(context) {
  const { project, databasePath } = projectWithRemote(context);
  write(project, { 'server/package.json': '{"engines": {"node": ">=24.12.0"}}', 'server/src/start/main.ts': '' });
  rmSync(path.join(project, 'backend/src/nightdokk/adapters/sqlite/known_database.py'));
  change(databasePath, (database) => database.exec(`${SCHEMA}; INSERT INTO schema_migrations VALUES ('001_first.sql', 'x')`));

  const said = [];
  context.mock.method(console, 'log', (line) => said.push(line));
  context.mock.method(console, 'error', (line) => said.push(line));
  const asked = [];
  const steps = [];
  const tools = {
    podman: (args) => {
      asked.push(args.join(' '));
      return { status: 0, stdout: '[{"State": "exited"}, {"State": "created"}]' };
    },
    python: (_, args) => spawnSync('python3', args, { encoding: 'utf8' }),
    install: (folder) => steps.push(`install ${folder}`),
    start: async (folder, args, env) => {
      steps.push([folder, ...args, env.NIGHTDOKK_DB_PATH].join(' '));
      assert.equal(env.NIGHTDOKK_PROJECT_DIR, project);
      return 0;
    },
    node: '24.12.0',
  };
  const env = {};
  return {
    ...{ project, databasePath, env, tools, asked, steps, said },
    newPath: path.join(project, 'data/server/nightdokk.db'),
    run: (...args) => runMove(env, project, args, tools),
    isOpen: () => !placesOf(env, project).isMoved,
    text: () => said.join('\n'),
  };
}

function installOldVersion({ project, databasePath }) {
  const versions = versionsFolder(databasePath);
  const folder = path.join(versions, 'old');
  write(folder, { 'version.txt': 'old' });
  const store = new UpdateStore(versions);
  store.change((state) => ({ ...state, project, current: { folder, commit: 'a1' } }));
  store.close();
  return folder;
}

const isUntouched = ({ isOpen, steps, project }) => {
  assert.ok(isOpen());
  assert.ok(!existsSync(path.join(project, 'data/server')) && !existsSync(path.join(project, 'data/backups')));
  assert.deepEqual(steps, []);
};

test('the move copies the old data, leaves it in place and starts the new server with a new database', async (context) => {
  const { project, databasePath, newPath, asked, steps, run, env } = world(context);
  addSession(databasePath, { title: 'Done', state: 'completed' });
  const before = readFileSync(databasePath);
  assert.match(
    startProblem(env, project),
    /To move to the new one: npm run move-server\nTo go on with the old version and your old data: npm run move-server -- --old$/,
  );
  assert.equal(await run(), 0);

  assert.deepEqual(asked, [`ps --all --filter label=nightdokk.instance_id=${instanceOf(databasePath)} --format json`]);
  assert.deepEqual(steps, [`install ${project}`, `${project} start ${newPath}`]);
  assert.deepEqual(readFileSync(databasePath), before);
  const [copy, ...more] = copiesOf(project);
  assert.deepEqual(more, []);
  assert.equal(statSync(copy).mode & 0o777, 0o600);
  assert.equal(
    change(copy, (database) => database.prepare('SELECT title FROM sessions').get().title),
    'Done',
  );
  assert.equal(startProblem(env, project), null);

  assert.equal(await run(), 0);
  assert.deepEqual(steps.slice(2), [`${project} start ${newPath}`]);
});

test('changes that are only in the write-ahead log are in the copy too', async (context) => {
  const { project, databasePath, run } = world(context);
  const open = new DatabaseSync(databasePath);
  context.after(() => open.close());
  open.exec("PRAGMA journal_mode = WAL; PRAGMA wal_autocheckpoint = 0; INSERT INTO schema_migrations VALUES ('late.sql', 'x')");
  assert.equal(await run(), 0);
  const isThere = change(copiesOf(project)[0], (copy) => copy.prepare("SELECT 1 FROM schema_migrations WHERE name = 'late.sql'").get());
  assert.ok(isThere);
});

for (const [kind, table, add] of [
  ['session', 'sessions', (found, state) => addSession(found.databasePath, { title: 'Mine', state })],
  ['run', 'orchestrator_runs', (found, state) => addRun(found.databasePath, { name: 'Mine', state })],
]) {
  for (const state of statesOf(table)) {
    test(`a ${kind} that is ${state} ${OVER.includes(state) ? 'does not stop' : 'stops'} the move`, async (context) => {
      const found = world(context);
      add(found, state);
      assert.equal(await found.run(), OVER.includes(state) ? 0 : 1);
      if (OVER.includes(state)) return;
      assert.match(found.text(), /are not finished.*\n- Mine\nFinish or cancel them first\n/);
      isUntouched(found);
    });
  }
}

test('work that is over but not fetched stops the move, and each thing is named once', async (context) => {
  const found = world(context);
  addRun(found.databasePath, { id: 'run', name: 'Run', state: 'running' });
  addSession(found.databasePath, { title: 'Of the run', state: 'running', orchestrator_run_id: 'run' });
  addSession(found.databasePath, { title: 'Put away', state: 'paused_user', archived_at: 'x' });
  for (let index = 0; index < 11; index += 1)
    addSession(found.databasePath, { title: `S${index}`, state: 'queued', created_at: `${index + 10}` });
  assert.equal(await found.run(), 1);
  const names = Array.from({ length: 9 }, (_, index) => `- S${index}`);
  assert.ok(found.text().includes(`:\n${['- Run', ...names, '- and 2 more'].join('\n')}\nFinish`));

  const other = world(context);
  addSession(other.databasePath, { title: 'Commits', state: 'cancelled', branch_fetch_json: null });
  assert.equal(await other.run(), 1);
  assert.match(other.text(), /commits of these sessions are not in your project yet:\n- Commits\nStart the old version, wait a minute/);
  isUntouched(other);
  addSession(other.databasePath, { title: 'Refused', state: 'completed', branch_fetch_json: '{"kind": "failed"}' });
  assert.equal(await other.run('--leave-commits'), 0);
  const folder = path.join(other.project, 'data/sessions');
  assert.ok(other.text().includes(`Their folders stay in ${folder}:\n- Commits\n- Refused`));
});

test('a database from before sessions could be put away can be moved', async (context) => {
  const { databasePath, run, isOpen } = world(context);
  addSession(databasePath, { title: 'Done', state: 'completed' });
  change(databasePath, (database) => database.exec('ALTER TABLE sessions DROP COLUMN archived_at'));
  assert.equal(await run(), 0);
  assert.ok(!isOpen());
});

for (const [name, prepare, reason] of [
  ...['running', 'paused', 'stopping'].map((state) => [
    `a container is ${state}`,
    ({ tools }) => (tools.podman = () => ({ status: 0, stdout: JSON.stringify([{ State: state }, { State: 'exited' }]) })),
    /1 running container/,
  ]),
  ['Podman does not answer', ({ tools }) => (tools.podman = () => ({ status: 125, stdout: '' })), /Podman does not answer/],
  ['Podman is missing', ({ tools }) => (tools.podman = () => ({ status: null, stdout: null })), /Podman does not answer/],
  [
    'Python does not answer',
    ({ tools }) => (tools.python = () => ({ status: null, stdout: null })),
    /Python did not answer, so nobody knows/,
  ],
  [
    'Python says something else',
    ({ tools }) => (tools.python = () => ({ status: 0, stdout: '' })),
    /Python did not answer, so nobody knows/,
  ],
  ['Node is too old', ({ tools }) => (tools.node = '24.9.1'), /needs Node 24\.12\.0 or newer, and this is 24\.9\.1/],
  ['Node is a version behind', ({ tools }) => (tools.node = '22.13.0'), /needs Node 24\.12\.0/],
  [
    'the new place holds something else',
    ({ project }) => {
      mkdirSync(path.join(project, 'data/other'));
      change(path.join(project, 'data/other/nightdokk.db'), (database) => database.exec('CREATE TABLE notes (text TEXT)'));
      symlinkSync(path.join(project, 'data/other'), path.join(project, 'data/server'));
    },
    /exists already and is not a database of the new server/,
  ],
]) {
  test(`nothing is moved when ${name}`, async (context) => {
    const found = world(context);
    installOldVersion(found);
    prepare(found);
    assert.equal(await found.run(), 1);
    assert.match(found.text(), reason);
    assert.match(found.text(), /\nTo go on with the old version and your old data: npm run move-server -- --old$/);
    assert.ok(found.isOpen());
    assert.ok(!existsSync(path.join(found.project, 'data/backups')));
    assert.deepEqual(found.steps, []);
  });
}

test('a newer Node is fine', async (context) => {
  const { tools, run } = world(context);
  tools.node = '26.0.0';
  assert.equal(await run(), 0);
});

test('with places of its own nothing is moved or started', async (context) => {
  const found = world(context);
  installOldVersion(found);
  for (const name of ['NIGHTDOKK_DB_PATH', 'NIGHTDOKK_BACKUP_DIR']) {
    found.env[name] = found.databasePath;
    for (const args of [[], ['--old']]) {
      found.said.length = 0;
      assert.equal(await found.run(...args), 1);
      assert.equal(found.text(), `npm run move-server works only with the normal folders. Remove ${name} from your settings first`);
      isUntouched(found);
    }
    found.env[name] = '';
  }
  assert.equal(await found.run('--to', 'x.db'), 1);
  assert.match(found.text(), /Unknown option '--to'/);
  isUntouched(found);
  assert.equal(await found.run(), 0);
  assert.equal(copiesOf(found.project).length, 1);
});

test('old data in another place is not moved, and no advice leads around it', async (context) => {
  const found = world(context);
  const other = path.join(found.project, 'other/mine.db');
  mkdirSync(path.dirname(other));
  renameSync(found.databasePath, other);
  found.env.NIGHTDOKK_DB_PATH = other;
  for (const args of [[], ['--old']]) {
    found.said.length = 0;
    assert.equal(await found.run(...args), 1);
    assert.match(found.text(), /other\/mine\.db holds data of the old server\. .* npm run move-server cannot move it/);
    assert.doesNotMatch(found.text(), /[Rr]emove/);
  }
  isUntouched(found);
});

test('a second move keeps the copy of the first one', async (context) => {
  const { project, databasePath, run } = world(context);
  assert.equal(await run(), 0);
  const [first] = copiesOf(project);
  const before = readFileSync(first);
  await run('--old');
  addSession(databasePath, { title: 'Later', state: 'completed' });
  assert.equal(await run(), 0);
  assert.equal(copiesOf(project).length, 2);
  assert.deepEqual(readFileSync(first), before);
});

test('a start that was cut before the new database had tables does not stop a later move', async (context) => {
  const { newPath, run, isOpen } = world(context);
  assert.equal(await run(), 0);
  change(newPath, (database) => database.exec('PRAGMA journal_mode = WAL'));
  await run('--old');
  assert.equal(await run(), 0);
  assert.ok(!isOpen());
});

test('the new server cannot start as long as the old one runs by --old', async (context) => {
  const found = world(context);
  installOldVersion(found);
  const locked = [];
  found.tools.start = async () => {
    locked.push(holdLock(versionsFolder(found.newPath), 'supervisor'));
    return 0;
  };
  assert.equal(await found.run('--old'), 0);
  assert.deepEqual(locked, [null]);
  holdLock(versionsFolder(found.newPath), 'supervisor').release();
});

test('nothing is moved while an old server still runs without its start scripts', async (context) => {
  const found = world(context);
  const server = await leaveOldServer(context, found.databasePath);
  assert.equal(await found.run(), 1);
  assert.match(found.text(), /An old Nightdokk still runs without its start scripts\. End it first/);
  assert.match(found.text(), new RegExp(`: kill ${server.pid}\\n|To find its process: ps ax`));
  isUntouched(found);
  await server.end();
  assert.equal(await found.run(), 0);
  assert.ok(!found.isOpen());
});

test('the move is not taken back while a new server still runs without its start scripts', async (context) => {
  const found = world(context);
  const folder = installOldVersion(found);
  assert.equal(await found.run(), 0);
  const server = holdLock(path.dirname(found.newPath), path.basename(found.newPath));
  assert.equal(await found.run('--old'), 1);
  assert.match(found.text(), /A new Nightdokk still runs without its start scripts\. End it first/);
  assert.ok(!found.isOpen());
  assert.ok(!found.steps.some((step) => step.startsWith(folder)));
  server.release();
  assert.equal(await found.run('--old'), 0);
  assert.ok(found.isOpen());
});

test('the move is not taken back while the old server runs already', async (context) => {
  const found = world(context);
  installOldVersion(found);
  assert.equal(await found.run(), 0);
  const held = holdLock(versionsFolder(found.databasePath), 'supervisor');
  assert.equal(await found.run('--old'), 1);
  assert.match(found.text(), /Nightdokk is running/);
  assert.ok(!found.isOpen());
  held.release();
});

for (const [lock, reason] of [
  ['supervisor', /Nightdokk is running/],
  ['update', /An update is running/],
  ['move', /move-server already runs/],
]) {
  test(`nothing is moved while the lock "${lock}" is held`, async (context) => {
    const found = world(context);
    const held = holdLock(versionsFolder(found.databasePath), lock);
    assert.equal(await found.run(), 1);
    assert.match(found.text(), reason);
    isUntouched(found);
    held.release();
    assert.equal(await found.run(), 0);
  });
}

test('the old version cannot start during the move, nor by --old while the new server runs', async (context) => {
  const found = world(context);
  installOldVersion(found);
  const { tools, run, isOpen, databasePath } = found;
  const during = [];
  tools.install = () => {
    for (const name of ['supervisor', 'update']) during.push(holdLock(versionsFolder(databasePath), name));
  };
  tools.start = async () => {
    during.push(await run('--old'), isOpen());
    return 0;
  };
  assert.equal(await run(), 0);
  assert.deepEqual(during, [null, null, 1, false]);
});

test('a move that fails or is cut names the way back and goes on with the next call', async (context) => {
  const found = world(context);
  const { project, tools, run, text } = found;
  write(project, { 'data/backups': 'a file in the way' });
  assert.equal(await run(), 1);
  assert.match(text(), /EEXIST.*\nHow to go on with the old version: docs\/development\.md/);
  assert.ok(found.isOpen());
  rmSync(path.join(project, 'data/backups'));

  found.steps.length = 0;
  const { install } = tools;
  tools.install = () => {
    throw new Error('cut');
  };
  assert.equal(await run(), 1);
  isUntouched(found);
  tools.install = install;
  write(project, { 'data/backups/before-the-new-server-2027-01-01-0123abcd.db.pending': 'half a copy' });
  assert.equal(await run(), 0);
  assert.equal(copiesOf(project).length, 1);
});

test('a damaged database is not taken for a good copy', async (context) => {
  const found = world(context);
  const database = new DatabaseSync(found.databasePath, { defensive: false });
  database.exec('CREATE TABLE notes (text TEXT); INSERT INTO notes VALUES (NULL)');
  database.exec(
    "PRAGMA writable_schema = ON; UPDATE sqlite_master SET sql = 'CREATE TABLE notes (text TEXT NOT NULL)' WHERE name = 'notes'",
  );
  database.close();
  assert.equal(await found.run(), 1);
  assert.match(found.text(), /The copy of the old data is damaged/);
  assert.deepEqual(copiesOf(found.project), []);
  assert.ok(found.isOpen());
});

test('a checkout with the old server cannot be moved', async (context) => {
  const found = world(context);
  write(found.project, { 'backend/src/nightdokk/adapters/sqlite/known_database.py': '' });
  assert.equal(await found.run(), 1);
  assert.match(found.text(), /does not have the new server yet/);
  isUntouched(found);
});

test('without old data the new server only starts', async (context) => {
  const { project, databasePath, newPath, steps, run, env } = world(context);
  rmSync(databasePath);
  assert.equal(startProblem(env, project), null);
  assert.equal(await run(), 0);
  assert.deepEqual(steps, [`${project} start ${newPath}`]);
});

test('the old version starts again with the old data, and the move is open again', async (context) => {
  const found = world(context);
  const { databasePath, newPath, steps, text, run, isOpen } = found;
  assert.equal(await run('--old'), 1);
  assert.match(text(), /No installed version is left to start\. What to do: docs/);
  assert.equal(await run(), 0);
  assert.equal(await run('--old'), 1);
  assert.ok(isOpen());

  const folder = installOldVersion(found);
  assert.equal(await run('--old'), 0);
  assert.equal(await run(), 0);
  const held = holdLock(versionsFolder(newPath), 'supervisor');
  assert.equal(await run('--old'), 1);
  assert.match(text(), /Nightdokk is running/);
  assert.ok(!isOpen());
  held.release();

  assert.equal(await run('--old'), 0);
  assert.equal(steps.at(-1), `${folder} start ${databasePath}`);
  assert.ok(isOpen());
  assert.ok(text().includes(`What happened in the new server stays in ${newPath}. An agent that still works`));
  assert.match(text(), /Remote access and its devices are again as they were before the move/);

  rmSync(folder, { recursive: true });
  assert.equal(await run('--old'), 1);
});

test('a new server that ends with an error names the way back', async (context) => {
  const found = world(context);
  installOldVersion(found);
  found.tools.start = async () => 3;
  assert.equal(await found.run(), 3);
  assert.match(found.text(), /Start it again: npm start\nIf it never starts:\nTo go on with the old version.*--old$/);
});

test('the id of an installation is the one that the Python server gives its containers', (context) => {
  assert.equal(instanceOf('/projects/dock/data/nightdokk.db'), '13ee3d3c-4b6b-5df2-bc35-e188b34ce6ba');
  assert.equal(instanceOf('/Users/Ольга/my dock (1)~+/data/nightdokk.db'), 'c3dcc0e4-b565-5d96-9b56-ce6bf49f1955');
  const { project, databasePath } = world(context);
  symlinkSync(databasePath, path.join(project, 'link.db'));
  assert.equal(instanceOf(path.join(project, 'link.db')), instanceOf(databasePath));
});

test('the command as a program asks Podman, installs and starts', (context) => {
  const { project, databasePath, newPath } = world(context);
  const bin = path.join(project, 'bin');
  mkdirSync(bin);
  write(project, {
    'bin/podman': '#!/bin/sh\necho "podman $1" >> calls\necho "[]"\nexit "${PODMAN_ENDS:-0}"\n',
    'bin/uv': '#!/bin/sh\nwhile [ "$1" != python ]; do shift; done\nshift\nexec python3 "$@"\n',
    'scripts/run.mjs': `
      import { appendFileSync } from 'node:fs';
      appendFileSync('calls', process.argv.slice(2).join(' ') + ' ' + process.env.NIGHTDOKK_DB_PATH + '\\n');
      if (process.argv[2] === process.env.FAILS) process.exit(1);
    `,
  });
  for (const name of ['podman', 'uv']) chmodSync(path.join(bin, name), 0o755);
  const run = (extra = {}, ...args) => {
    rmSync(path.join(project, 'calls'), { force: true });
    const inherited = Object.fromEntries(Object.entries(process.env).filter(([name]) => !name.startsWith('NIGHTDOKK_')));
    const env = { ...inherited, PATH: `${bin}${path.delimiter}${process.env.PATH}`, ...extra };
    const { status, stderr } = spawnSync(process.execPath, [SCRIPT, ...args], { cwd: project, encoding: 'utf8', env });
    const calls = path.join(project, 'calls');
    return { status, stderr, calls: existsSync(calls) ? readFileSync(calls, 'utf8') : '' };
  };

  const stopped = run({ PODMAN_ENDS: '125' });
  assert.deepEqual([stopped.status, stopped.calls], [1, 'podman ps\n']);
  const failed = run({ FAILS: 'setup' });
  assert.match(failed.stderr, /could not be installed\. Nothing was moved/);
  assert.equal(failed.calls, 'podman ps\nsetup undefined\n');
  const own = { NIGHTDOKK_DB_PATH: databasePath };
  assert.match(run(own).stderr, /works only with the normal folders/);

  const moved = run();
  assert.deepEqual([moved.status, moved.calls], [0, `podman ps\nsetup undefined\nstart ${newPath}\n`]);
});

test('a record of the move that is cut counts as no move', async (context) => {
  const { project, databasePath, run, isOpen, env } = world(context);
  assert.equal(await run(), 0);
  write(versionsFolder(databasePath), { 'moved.json': '' });
  assert.ok(isOpen());
  assert.match(startProblem(env, project), /To move to the new one: npm run move-server/);
  assert.equal(await run(), 0);
  assert.ok(!isOpen());
});
