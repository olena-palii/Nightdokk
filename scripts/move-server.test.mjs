import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, symlinkSync } from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { instanceOf, placesOf, runMove, startProblem } from './move-server.mjs';
import { holdLock, UpdateStore, versionsFolder } from './updates/store.mjs';
import { projectWithRemote, write } from './updates/testing.mjs';

const SCRIPT = path.resolve(import.meta.dirname, 'move-server.mjs');
const PYTHON_SQLITE = path.resolve(import.meta.dirname, '../backend/src/nightdokk/adapters/sqlite');
const SCHEMA = readFileSync(path.join(PYTHON_SQLITE, 'schema.sql'), 'utf8');
const COPY = 'before-the-new-server.db';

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
    isOpen: () => placesOf(env, project).moved === null,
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
  const backups = path.join(project, 'data/backups');
  assert.deepEqual(readdirSync(backups), [COPY]);
  assert.equal(statSync(path.join(backups, COPY)).mode & 0o777, 0o600);
  assert.equal(
    change(path.join(backups, COPY), (copy) => copy.prepare('SELECT title FROM sessions').get().title),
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
  const isThere = change(path.join(project, 'data/backups', COPY), (copy) =>
    copy.prepare("SELECT 1 FROM schema_migrations WHERE name = 'late.sql'").get(),
  );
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
  ['Node is too old', ({ tools }) => (tools.node = '24.9.1'), /needs Node 24\.12\.0 or newer, and this is 24\.9\.1/],
  ['Node is a version behind', ({ tools }) => (tools.node = '22.13.0'), /needs Node 24\.12\.0/],
  ['a file is named that is not needed', () => {}, /--to is only for/],
]) {
  test(`nothing is moved when ${name}`, async (context) => {
    const found = world(context);
    installOldVersion(found);
    prepare(found);
    const args = name.startsWith('a file') ? ['--to', 'x.db'] : [];
    assert.equal(await found.run(...args), 1);
    assert.match(found.text(), reason);
    assert.match(found.text(), /\nTo go on with the old version and your old data: npm run move-server -- --old$/);
    isUntouched(found);
  });
}

test('a newer Node is fine, and the copy goes where the setting says', async (context) => {
  const { project, tools, env, run } = world(context);
  tools.node = '26.0.0';
  env.NIGHTDOKK_BACKUP_DIR = '../copies';
  tools.start = async (_folder, _args, settings) => {
    assert.equal(settings.NIGHTDOKK_BACKUP_DIR, path.join(project, 'copies'));
    return 0;
  };
  assert.equal(await run(), 0);
  assert.deepEqual(readdirSync(path.join(project, 'copies')), [COPY]);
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
  write(project, { [`data/backups/${COPY}.pending`]: 'half a copy' });
  assert.equal(await run(), 0);
  assert.deepEqual(readdirSync(path.join(project, 'data/backups')), [COPY]);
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

test('with a database path of its own the setting names the old file until the move is done', async (context) => {
  const found = world(context);
  const { project, databasePath, env, run, steps, text } = found;
  env.NIGHTDOKK_DB_PATH = databasePath;
  const folder = installOldVersion(found);
  const other = path.join(project, 'data/other/new.db');
  const link = path.join(project, 'link.db');
  symlinkSync(databasePath, link);
  const linked = path.join(project, 'linked');
  symlinkSync(path.dirname(databasePath), linked);
  const foreign = path.join(project, 'foreign.db');
  write(project, { 'foreign.db': '' });
  for (const [args, reason] of [
    [[], /name a new file: npm run move-server -- --to <new file>/],
    [['--to'], /Name the new file/],
    [['--to', '--old'], /Name the new file/],
    [['--to', databasePath], /holds data of the old server/],
    [['--to', link], /holds data of the old server/],
    [['--to', path.join(project, 'data/new.db')], /is in the folder of your old data/],
    [['--to', path.join(linked, 'new.db')], /is in the folder of your old data/],
    [['--to', foreign], /exists already and is not a database of the new server/],
  ]) {
    assert.equal(await run(...args), 1);
    assert.match(text(), reason);
    isUntouched(found);
  }
  assert.match(
    startProblem(env, project),
    /To move to the new one: npm run move-server\nTo go on with the old version and your old data: npm run move-server -- --old$/,
  );

  assert.equal(await run('--to', other), 0);
  assert.equal(steps.at(-1), `${project} start ${other}`);
  assert.ok(text().endsWith(`From now on set NIGHTDOKK_DB_PATH to ${other}`));
  assert.equal(await run('--to', `${other}2`), 1);
  assert.ok(text().includes(`moved already, to ${other}. Leave out --to`));
  assert.equal(startProblem(env, project), `NIGHTDOKK_DB_PATH still names your old data. Set it to ${other}`);

  env.NIGHTDOKK_DB_PATH = other;
  assert.equal(startProblem(env, project), null);
  assert.equal(await run(), 0);
  assert.equal(steps.at(-1), `${project} start ${other}`);
  assert.equal(await run('--old'), 1);
  assert.match(text(), /If you changed NIGHTDOKK_DB_PATH for the move, set it back first/);
  env.NIGHTDOKK_DB_PATH = databasePath;
  assert.equal(await run('--old'), 0);
  assert.equal(steps.at(-1), `${folder} start ${databasePath}`);

  mkdirSync(path.dirname(other), { recursive: true });
  change(other, (database) =>
    database.exec("CREATE TABLE schema_migrations (name TEXT); INSERT INTO schema_migrations VALUES ('001_start.sql')"),
  );
  assert.equal(await run('--to', other), 0);
  assert.equal(steps.at(-1), `${project} start ${other}`);
  env.NIGHTDOKK_DB_PATH = other;
  assert.equal(await run('--to', other), 0);
  assert.equal(steps.at(-1), `${project} start ${other}`);
});

test('a setting that names no old data is refused together with a new file', async (context) => {
  const found = world(context);
  found.env.NIGHTDOKK_DB_PATH = path.join(found.project, 'data/mistyped.db');
  assert.equal(await found.run('--to', 'new.db'), 1);
  assert.match(found.text(), /no data of the old server in .*mistyped\.db/);
  assert.deepEqual(found.steps, []);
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
    'scripts/run.mjs': `
      import { appendFileSync } from 'node:fs';
      appendFileSync('calls', process.argv.slice(2).join(' ') + ' ' + process.env.NIGHTDOKK_DB_PATH + '\\n');
      if (process.argv[2] === process.env.FAILS) process.exit(1);
    `,
  });
  chmodSync(path.join(bin, 'podman'), 0o755);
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
  assert.match(run(own).stderr, /name a new file/);

  const moved = run();
  assert.deepEqual([moved.status, moved.calls], [0, `podman ps\nsetup undefined\nstart ${newPath}\n`]);
});

test('after the move the place of the project folder can change, and a record that is cut counts as no move', async (context) => {
  const found = world(context);
  const { project, databasePath, run, isOpen, env } = found;
  assert.equal(await run(), 0);
  const marker = path.join(versionsFolder(databasePath), 'moved.json');
  write(path.dirname(marker), { 'moved.json': JSON.stringify({ to: '/before/data/server/nightdokk.db' }) });
  assert.equal(placesOf(env, project).newPath, found.newPath);
  write(path.dirname(marker), { 'moved.json': '' });
  assert.ok(isOpen());
  assert.match(
    startProblem(env, project),
    /To move to the new one: npm run move-server\nTo go on with the old version and your old data: npm run move-server -- --old$/,
  );
  assert.equal(await run(), 0);
  assert.ok(!isOpen());
});

test('the way back works when the place of the new data is gone', async (context) => {
  const found = world(context);
  const { databasePath, env, run, steps } = found;
  const folder = installOldVersion(found);
  env.NIGHTDOKK_DB_PATH = databasePath;
  write(versionsFolder(databasePath), { 'moved.json': JSON.stringify({ to: '/dev/null/gone/new.db' }) });
  assert.equal(await run('--old'), 0);
  assert.deepEqual(steps, [`${folder} start ${databasePath}`]);
});

test('a new file in a place that cannot be used is not remembered', async (context) => {
  const found = world(context);
  found.env.NIGHTDOKK_DB_PATH = found.databasePath;
  assert.equal(await found.run('--to', '/dev/null/new.db'), 1);
  assert.match(found.text(), /mkdir '\/dev\/null'/);
  assert.ok(found.isOpen());
  const good = path.join(found.project, 'data/new/new.db');
  assert.equal(await found.run('--to', good), 0);
  assert.equal(found.steps.at(-1), `${found.project} start ${good}`);
});
